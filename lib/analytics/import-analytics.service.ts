/**
 * Import of analytic tags from a CSV file (#197, docs/analytique.md#import-dun-fichier):
 * a company keeping its analytics in a spreadsheet tags many existing lines
 * at once. The file format is read by import-csv.ts; this service resolves
 * each row (entry of the chosen fiscal year, line of the account, axis and
 * tag by name) and applies the shares with the rules of
 * set-entry-analytics.service.ts (planEntryAllocations), so a file can do
 * nothing a user could not do on the entry page.
 *
 * Invariants owned here:
 * - the preview never writes; the import parses the same file again and
 *   plans it again inside its transaction, under the locks, so nothing from
 *   the preview is trusted;
 * - all or nothing: one refused row refuses the whole file, and every entry,
 *   tag created and audit row of a file commits in one transaction (bounded
 *   by MAX_ANALYTIC_IMPORT_ROWS);
 * - axes are never created by a file; missing tags only on request, with the
 *   right to manage the ledger (checked by the route), under the axes lock
 *   of the company (`kledg:analytic-axes:<company>`), within
 *   MAX_TAGS_PER_AXIS;
 * - each entry changed gets its ANALYTIC_ALLOCATIONS_UPDATE audit row, with
 *   the file as its origin, like a change made on its page; a closed fiscal
 *   year is refused (PCG art. 1031-4) by the service and by the database.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { AccountingError, ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLogsInTx } from '@/lib/audit/in-transaction'
import { FRENCH_ERRORS } from '@/lib/api/zod-fields'
import { formatCentsFr, parseCents } from '@/lib/utils/money'
import { plural, pluralWord } from '@/lib/utils/plural'
import { ANALYTIC_CHANGE_ACTION, isAnalyticAccount, lineAmountCents, MAX_TAGS_PER_AXIS, type ShareInput } from './allocations'
import { assertAnalyticImportSize, parseAnalyticImport, type AnalyticImportRow } from './import-csv'
import {
  allocationAudit,
  closedYearMessage,
  emptyAllocationPlan,
  ENTRY_SELECT,
  planEntryAllocations,
  writeAllocationPlanInTx,
  type AnalyticLookups,
  type EntryAllocationPlan,
  type EntryRow,
} from './set-entry-analytics.service'

type Db = Parameters<Parameters<typeof prisma.$transaction>[0]>[0] | typeof prisma

const FISCAL_YEAR_REQUIRED = "Choisissez l'exercice des écritures du fichier."

/**
 * Multipart form of POST /api/analytics/import: companyId (read by the
 * route's resolver), fiscalYearId (the entry numbers of the file are those
 * of this fiscal year), file, mode ("preview" or "import"),
 * createMissingTags ("true": tags the file names and the axis lacks are
 * created; needs ledger:manage).
 */
export const AnalyticImportFormSchema = z.object({
  fiscalYearId: z.string({ error: FISCAL_YEAR_REQUIRED }).min(1, FISCAL_YEAR_REQUIRED).max(64),
  file: z.instanceof(File, { error: 'Aucun fichier reçu.' }),
  mode: z.unknown().optional().transform((value): 'preview' | 'import' => (value === 'import' ? 'import' : 'preview')),
  createMissingTags: z.unknown().optional().transform((value) => value === 'true'),
})

/**
 * Validates the fields of the import form (French 400 otherwise) and reads
 * the file, refused before reading when larger than MAX_ANALYTIC_IMPORT_BYTES
 * (import-csv.ts).
 */
export async function readAnalyticImportForm(form: FormData): Promise<{ mode: 'preview' | 'import'; input: AnalyticImportInput }> {
  const parsed = AnalyticImportFormSchema.safeParse(Object.fromEntries(form.entries()), { error: FRENCH_ERRORS })
  if (!parsed.success) throw new ValidationError(parsed.error.issues.map((issue) => issue.message).join(' '))
  const { fiscalYearId, file, mode, createMissingTags } = parsed.data
  assertAnalyticImportSize(file.size)
  return { mode, input: { fiscalYearId, fileName: file.name.slice(0, 200), bytes: new Uint8Array(await file.arrayBuffer()), createMissingTags } }
}

export interface AnalyticImportInput {
  fiscalYearId: string
  fileName: string
  bytes: Uint8Array
  createMissingTags: boolean
}

export interface AnalyticImportRowResult {
  line: number
  entryNumber: string
  accountCode: string
  axis: string
  tag: string
  percent?: number
  amountCents?: number
  status: 'ok' | 'error'
  /** French reason of a refused row. */
  message?: string
  /** The tag does not exist yet: the import creates it. */
  createsTag?: boolean
  /** The line already has exactly these shares on the axis: nothing to write. */
  unchanged?: boolean
}

export interface AnalyticImportResult {
  fileName: string
  fiscalYear: { id: string; year: number }
  /** False for a preview; true once the import is written. */
  applied: boolean
  rows: AnalyticImportRowResult[]
  totals: {
    rows: number
    refused: number
    /** Entry lines whose shares change on at least one axis. */
    linesTagged: number
    entries: number
    /** Lines and axes already tagged as the file says. */
    unchanged: number
    tagsToCreate: number
  }
  tagsToCreate: Array<{ axis: string; name: string }>
}

const nameKey = (name: string) => name.normalize('NFC').toLocaleLowerCase('fr-FR')
const cents = (value: { toString(): string }) => parseCents(value.toString()) ?? 0
const NEW_TAG_PREFIX = 'new:'

interface Group {
  entry: EntryRow
  lineId: string
  axisId: string
  rows: AnalyticImportRowResult[]
  shares: ShareInput[]
}

interface Planned {
  rows: AnalyticImportRowResult[]
  /** Planned changes per entry id. */
  plans: Map<string, { entry: EntryRow; plan: EntryAllocationPlan }>
  /** Tags to create, by their temporary id. */
  newTags: Map<string, { axisId: string; axisName: string; name: string }>
  /** Temporary id of the tag each row creates. */
  newTagOfRow: Map<AnalyticImportRowResult, string>
  unchanged: number
}

/** The line of an entry a row targets, or the French reason it cannot be told. */
function findLine(entry: EntryRow, row: AnalyticImportRow): { lineId: string } | { error: string } {
  const where = `L'écriture ${entry.entryNumber}`
  if (!isAnalyticAccount(row.accountCode)) {
    return { error: `Le compte ${row.accountCode} n'est ni une charge (classe 6) ni un produit (classe 7) : seules ces lignes reçoivent des étiquettes.` }
  }
  let candidates = entry.lines.filter((l) => l.account.code === row.accountCode)
  if (candidates.length === 0) {
    const accounts = [...new Set(entry.lines.filter((l) => isAnalyticAccount(l.account.code)).map((l) => l.account.code))]
    return {
      error: `${where} n'a pas de ligne sur le compte ${row.accountCode}${accounts.length > 0 ? ` (charges et produits : ${accounts.join(', ')})` : ''}.`,
    }
  }
  const several = candidates.length > 1
  if (row.lineLabel !== undefined) {
    const label = nameKey(row.lineLabel)
    candidates = candidates.filter((l) => nameKey((l.description ?? '').trim()) === label)
    if (candidates.length === 0) return { error: `${where} n'a pas de ligne sur le compte ${row.accountCode} avec le libellé « ${row.lineLabel} ».` }
  }
  if (row.lineAmountCents !== undefined) {
    candidates = candidates.filter((l) => Math.abs(lineAmountCents(cents(l.debit), cents(l.credit))) === row.lineAmountCents)
    if (candidates.length === 0) {
      return { error: `${where} n'a pas de ligne sur le compte ${row.accountCode} de ${formatCentsFr(row.lineAmountCents)}${row.lineLabel !== undefined ? ' avec ce libellé' : ''}.` }
    }
  }
  if (candidates.length > 1) {
    return {
      error: several && row.lineLabel === undefined && row.lineAmountCents === undefined
        ? `${where} a ${candidates.length} lignes sur le compte ${row.accountCode} : ajoutez la colonne « Libellé » ou « Montant ligne » pour choisir la ligne.`
        : `${where} a encore ${candidates.length} lignes sur le compte ${row.accountCode} avec ce libellé et ce montant : le fichier ne peut pas choisir entre elles, étiquetez-les depuis la page de l'écriture.`,
    }
  }
  return { lineId: candidates[0].id }
}

/**
 * Resolves and checks every row of a file against the books, without
 * writing: the same plan for the preview and, inside the transaction, for
 * the import.
 */
async function planImport(db: Db, companyId: string, fiscalYear: { id: string; year: number }, parsedRows: AnalyticImportRow[], createMissingTags: boolean): Promise<Planned> {
  const numbers = [...new Set(parsedRows.filter((r) => !r.error).map((r) => r.entryNumber))]
  // One after the other: inside the import's transaction, the client runs one query at a time
  const entries = numbers.length > 0 ? await db.accountingEntry.findMany({ where: { companyId, fiscalYearId: fiscalYear.id, entryNumber: { in: numbers } }, select: ENTRY_SELECT }) : []
  const axes = await db.analyticAxis.findMany({
    where: { companyId },
    select: { id: true, name: true, archivedAt: true, tags: { select: { id: true, axisId: true, name: true, archivedAt: true } } },
  })
  const entryByNumber = new Map(entries.map((e) => [e.entryNumber, e]))
  const axisByName = new Map(axes.map((a) => [nameKey(a.name), a]))
  const tagByName = new Map(axes.flatMap((a) => a.tags.map((t) => [`${a.id}|${nameKey(t.name)}`, t] as const)))
  const lookups: AnalyticLookups = {
    tagById: new Map(axes.flatMap((a) => a.tags.map((t) => [t.id, t] as const))),
    axisById: new Map(axes.map((a) => [a.id, a])),
    keyById: new Map(),
  }
  const newTags: Planned['newTags'] = new Map()
  const newTagCount = new Map<string, number>()
  const newTagOfRow: Planned['newTagOfRow'] = new Map()
  const groups = new Map<string, Group>()
  const rows: AnalyticImportRowResult[] = []

  for (const parsed of parsedRows) {
    const row: AnalyticImportRowResult = {
      line: parsed.line,
      entryNumber: parsed.entryNumber,
      accountCode: parsed.accountCode,
      axis: parsed.axisName,
      tag: parsed.tagName,
      ...(parsed.percent !== undefined && { percent: parsed.percent }),
      ...(parsed.amountCents !== undefined && { amountCents: parsed.amountCents }),
      status: 'ok',
    }
    rows.push(row)
    const refuse = (message: string) => {
      row.status = 'error'
      row.message = message
    }
    if (parsed.error) {
      refuse(parsed.error)
      continue
    }
    const entry = entryByNumber.get(parsed.entryNumber)
    if (!entry) {
      refuse(`Écriture ${parsed.entryNumber} introuvable dans l'exercice ${fiscalYear.year}.`)
      continue
    }
    const axis = axisByName.get(nameKey(parsed.axisName))
    if (!axis) {
      refuse(`Axe « ${parsed.axisName} » introuvable : créez-le d'abord dans Axes analytiques, un import ne crée pas d'axe.`)
      continue
    }
    const line = findLine(entry, parsed)
    if ('error' in line) {
      refuse(line.error)
      continue
    }
    const key = `${line.lineId}|${axis.id}`
    const group = groups.get(key) ?? { entry, lineId: line.lineId, axisId: axis.id, rows: [], shares: [] }
    groups.set(key, group)
    group.rows.push(row)

    let tagId = tagByName.get(`${axis.id}|${nameKey(parsed.tagName)}`)?.id
    if (!tagId) {
      if (!createMissingTags) {
        refuse(`Étiquette « ${parsed.tagName} » introuvable sur l'axe « ${axis.name} »\u00a0: créez-la, ou cochez « Créer les étiquettes manquantes ».`)
        continue
      }
      if (axis.archivedAt) {
        refuse(`L'axe « ${axis.name} » est archivé\u00a0: rétablissez-le pour y créer l'étiquette « ${parsed.tagName} ».`)
        continue
      }
      const count = newTagCount.get(axis.id) ?? 0
      if (axis.tags.length + count >= MAX_TAGS_PER_AXIS) {
        refuse(`${MAX_TAGS_PER_AXIS} étiquettes au maximum par axe\u00a0: l'étiquette « ${parsed.tagName} » ne peut pas être créée sur l'axe « ${axis.name} ».`)
        continue
      }
      tagId = `${NEW_TAG_PREFIX}${axis.id}:${count}`
      const tag = { id: tagId, axisId: axis.id, name: parsed.tagName, archivedAt: null }
      newTagCount.set(axis.id, count + 1)
      newTags.set(tagId, { axisId: axis.id, axisName: axis.name, name: parsed.tagName })
      tagByName.set(`${axis.id}|${nameKey(parsed.tagName)}`, tag)
      lookups.tagById.set(tagId, tag)
    }
    if (tagId.startsWith(NEW_TAG_PREFIX)) {
      row.createsTag = true
      newTagOfRow.set(row, tagId)
    }
    group.shares.push({ tagId, ...(parsed.percent !== undefined ? { percent: parsed.percent } : { amountCents: parsed.amountCents }) })
  }

  // Rows of one line and axis make one split: refused together
  const plans: Planned['plans'] = new Map()
  let unchanged = 0
  for (const group of groups.values()) {
    const refused = group.rows.find((r) => r.status === 'error')
    if (refused) {
      for (const row of group.rows) {
        if (row.status === 'error') continue
        row.status = 'error'
        row.message = `Refusée avec la ligne ${refused.line} du fichier, qui répartit la même ligne d'écriture sur le même axe.`
      }
      continue
    }
    const entryPlan = plans.get(group.entry.id) ?? { entry: group.entry, plan: emptyAllocationPlan() }
    const before = entryPlan.plan.changes.length
    try {
      planEntryAllocations(companyId, group.entry, [{ lineId: group.lineId, axes: [{ axisId: group.axisId, shares: group.shares }] }], lookups, entryPlan.plan)
    } catch (error) {
      if (!(error instanceof AccountingError)) throw error
      for (const row of group.rows) {
        row.status = 'error'
        row.message = `Écriture ${group.entry.entryNumber}, ${lowerFirst(error.message)}`
      }
      continue
    }
    if (entryPlan.plan.changes.length === before) {
      unchanged++
      for (const row of group.rows) row.unchanged = true
    } else plans.set(group.entry.id, entryPlan)
  }
  return { rows, plans, newTags, newTagOfRow, unchanged }
}

const lowerFirst = (message: string) => message.charAt(0).toLowerCase() + message.slice(1)

function resultOf(fileName: string, fiscalYear: { id: string; year: number }, planned: Planned, applied: boolean): AnalyticImportResult {
  const refused = planned.rows.filter((r) => r.status === 'error').length
  // A tag is created only for rows that are not refused
  const needed = new Set(planned.rows.filter((r) => r.status === 'ok').flatMap((r) => planned.newTagOfRow.get(r) ?? []))
  const tagsToCreate = [...planned.newTags].filter(([tempId]) => needed.has(tempId)).map(([, tag]) => tag)
  const lines = new Set([...planned.plans.values()].flatMap((p) => p.plan.changes.map((c) => c.lineId)))
  return {
    fileName,
    fiscalYear,
    applied,
    rows: planned.rows,
    totals: {
      rows: planned.rows.length,
      refused,
      linesTagged: lines.size,
      entries: planned.plans.size,
      unchanged: planned.unchanged,
      tagsToCreate: tagsToCreate.length,
    },
    tagsToCreate: tagsToCreate.map((t) => ({ axis: t.axisName, name: t.name })),
  }
}

async function findFiscalYear(db: Db, companyId: string, fiscalYearId: string) {
  const fiscalYear = await db.fiscalYear.findFirst({ where: { id: fiscalYearId, companyId }, select: { id: true, year: true, isClosed: true } })
  if (!fiscalYear) throw new NotFoundError('Exercice introuvable')
  // Tags of a closed year no longer change (PCG art. 1031-4)
  if (fiscalYear.isClosed) throw new ConflictError(closedYearMessage(fiscalYear.year))
  return { id: fiscalYear.id, year: fiscalYear.year }
}

/** What importing the file would do, row by row. Never writes. */
export async function previewAnalyticImport(companyId: string, input: AnalyticImportInput): Promise<AnalyticImportResult> {
  const fiscalYear = await findFiscalYear(prisma, companyId, input.fiscalYearId)
  const { rows } = parseAnalyticImport(input.bytes)
  const planned = await planImport(prisma, companyId, fiscalYear, rows, input.createMissingTags)
  return resultOf(input.fileName, fiscalYear, planned, false)
}

/**
 * Imports the file: plans it again under the locks and writes everything in
 * one transaction, or nothing when a row is refused (400 with the refused
 * rows in `details`).
 */
export async function importAnalytics(companyId: string, input: AnalyticImportInput): Promise<AnalyticImportResult> {
  const { rows: parsedRows } = parseAnalyticImport(input.bytes)
  return prisma.$transaction(
    async (tx) => {
      // Axes and tags stay as planned (names, archiving, counts) until the commit
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:analytic-axes:${companyId}`}))`
      const fiscalYear = await findFiscalYear(tx, companyId, input.fiscalYearId)
      const numbers = [...new Set(parsedRows.filter((r) => !r.error).map((r) => r.entryNumber))]
      // Like setEntryAnalytics, one change of an entry's tags at a time; in id order, so two imports never deadlock
      if (numbers.length > 0) {
        await tx.$queryRaw`SELECT "id" FROM "accounting_entries" WHERE "companyId" = ${companyId} AND "fiscalYearId" = ${fiscalYear.id} AND "entryNumber" = ANY(${numbers}) ORDER BY "id" FOR UPDATE`
      }
      const planned = await planImport(tx, companyId, fiscalYear, parsedRows, input.createMissingTags)
      const result = resultOf(input.fileName, fiscalYear, planned, true)
      if (result.totals.refused > 0) {
        throw new ValidationError(
          `${plural(result.totals.refused, 'ligne')} du fichier ${pluralWord(result.totals.refused, 'est refusée', 'sont refusées')} : rien n'a été importé. Corrigez le fichier puis relancez l'aperçu.`,
        ).withDetails({ rows: result.rows.filter((r) => r.status === 'error').slice(0, 50) })
      }

      const events: Parameters<typeof writeAuditLogsInTx>[1] = []
      // Tags first: the allocations point to them
      const realId = new Map<string, string>()
      for (const [tempId, tag] of planned.newTags) {
        const created = await tx.analyticTag.create({ data: { companyId, axisId: tag.axisId, name: tag.name }, select: { id: true } })
        realId.set(tempId, created.id)
        events.push({ level: 'info', message: `Analytic tag created: ${tag.name}`, action: 'ANALYTIC_TAG_CREATE', companyId, metadata: { axisId: tag.axisId, tagId: created.id, source: { kind: 'import', fileName: input.fileName } } })
      }
      const tagId = (id: string) => realId.get(id) ?? id
      const merged = emptyAllocationPlan()
      for (const { entry, plan } of planned.plans.values()) {
        const changes = plan.changes.map((c) => ({ ...c, after: c.after.map((s) => ({ ...s, tagId: tagId(s.tagId) })) }))
        merged.deletes.push(...plan.deletes)
        merged.creates.push(...plan.creates.map((c) => ({ ...c, tagId: tagId(c.tagId) })))
        const audit = allocationAudit(entry, changes, { kind: 'import', fileName: input.fileName })
        events.push({ level: 'info', message: audit.message, action: ANALYTIC_CHANGE_ACTION, companyId, metadata: audit.metadata })
      }
      await writeAllocationPlanInTx(tx, companyId, merged)
      events.push({
        level: 'info',
        message: `Analytic tags imported from ${input.fileName}`,
        action: 'ANALYTIC_IMPORT',
        companyId,
        metadata: { fiscalYearId: fiscalYear.id, fileName: input.fileName, ...result.totals },
      })
      // In the transaction: the tags and their trace commit together
      await writeAuditLogsInTx(tx, events)
      return result
    },
    { maxWait: 10_000, timeout: 60_000 },
  )
}
