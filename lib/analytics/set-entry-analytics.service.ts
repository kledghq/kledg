/**
 * Analytic tags of the lines of an entry (#197, docs/analytique.md): which
 * share of each income or expense line goes to which tag, axis by axis.
 *
 * Tags are kept outside the ledger, so they may change on a validated
 * entry: validation freezes the entry (PCG art. 1031-3, "interdit toute
 * modification ou suppression de l'enregistrement"; BOI-BIC-DECLA-30-10-20-40
 * §100) and a tag changes neither its accounts, its amounts, its number nor
 * its content hash. Two rules keep the analytic data as reliable as the
 * books it splits:
 * - every change is written to the audit log in its own transaction, with
 *   the shares before and after: the administration may ask for the
 *   analytic accounts when the company keeps them (BOI-BIC-DECLA-30-10-20-40
 *   §230), and the log shows how they came to be;
 * - once the fiscal year of the entry is closed, its tags no longer change
 *   (PCG art. 1031-4, the database trigger of the migration
 *   20270103090000_analytic_tags repeats it).
 *
 * The shares of a line on one axis add up to its amount (allocations.ts).
 */

import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLogInTx } from '@/lib/audit/in-transaction'
import { centsToDecimal, formatCentsFr, parseCents } from '@/lib/utils/money'
import { isAnalyticAccount, lineAmountCents, MAX_SHARES_PER_AXIS, sharesInCents, type ShareInput } from './allocations'
import { listAnalyticAxes, type AnalyticAxisView } from './manage-analytics.service'
import { ANALYTIC_CHANGE_ACTION, KEY_NOT_FOUND, keyToShares } from './allocations'
import type { AnalyticSource } from './rule-analytics'

type Db = Prisma.TransactionClient

export { ANALYTIC_CHANGE_ACTION } from './allocations'
const ENTRY_NOT_FOUND = 'Écriture introuvable'
const MAX_HISTORY = 20
/** Shares (or keys) of one request, all lines and axes together. */
export const MAX_SHARES_PER_REQUEST = 5_000

const ShareSchema = z.object({
  tagId: z.string({ error: "L'étiquette est requise" }).min(1, "L'étiquette est requise").max(64),
  amountCents: z.number({ error: 'Montant invalide' }).int('Montant en centimes attendu').optional(),
  percent: z.number({ error: 'Pourcentage invalide' }).optional(),
})

/** Body of PUT /api/entries/[id]/analytics: the lines and axes given are replaced, the others kept. */
export const SetEntryAnalyticsBodySchema = z.object({
  lines: z
    .array(
      z.object({
        lineId: z.string({ error: 'La ligne est requise' }).min(1).max(64),
        axes: z
          .array(
            z
              .object({
                axisId: z.string({ error: "L'axe est requis" }).min(1).max(64),
                /** Empty: the line is no longer tagged on this axis. */
                shares: z
                  .array(ShareSchema, { error: 'Parts invalides' })
                  .max(MAX_SHARES_PER_AXIS, `${MAX_SHARES_PER_AXIS} étiquettes au maximum par ligne et par axe`)
                  .optional(),
                /** Instead of shares: the split of an allocation key of the axis (#197 phase 2). */
                keyId: z.string({ error: 'Clé invalide' }).min(1).max(64).optional(),
              })
              .refine((a) => (a.shares === undefined) !== (a.keyId === undefined), {
                error: 'Pour chaque axe, donnez les parts ou une clé de répartition (une des deux).',
              }),
            { error: 'Axes invalides' },
          )
          .max(20),
      }),
      { error: 'Lignes invalides' },
    )
    .min(1, 'Indiquez au moins une ligne')
    .max(500)
    // The per line bounds allow 200,000 shares; no entry needs that many, and
    // each one costs a lookup inside the entry's lock
    .refine((lines) => lines.reduce((n, l) => n + l.axes.reduce((m, a) => m + (a.shares?.length ?? 1), 0), 0) <= MAX_SHARES_PER_REQUEST, {
      error: `${MAX_SHARES_PER_REQUEST} parts au maximum par enregistrement`,
    }),
})
export type SetEntryAnalyticsInput = z.infer<typeof SetEntryAnalyticsBodySchema>

/**
 * One axis of a line written with its entry (entry form, POST and PATCH
 * /api/entries, MCP entry tools): the whole line to one tag, or the split of
 * an allocation key; neither removes the line's tags on the axis. Splits
 * between several tags by hand stay on PUT /api/entries/[id]/analytics.
 */
export const EntryLineAnalyticSchema = z
  .object({
    axisId: z.string({ error: "L'axe est requis" }).min(1, "L'axe est requis").max(64),
    tagId: z.string({ error: 'Étiquette invalide' }).min(1).max(64).nullish(),
    keyId: z.string({ error: 'Clé invalide' }).min(1).max(64).nullish(),
  })
  .refine((a) => !(a.tagId && a.keyId), { error: 'Pour chaque axe, donnez une étiquette ou une clé de répartition, pas les deux.' })
export type EntryLineAnalyticInput = z.infer<typeof EntryLineAnalyticSchema>

/** At most one choice per axis, and no more axes than a company may have. */
export const EntryLineAnalyticsSchema = z.array(EntryLineAnalyticSchema, { error: 'Étiquettes analytiques invalides' }).max(20, '20 axes au maximum par ligne')

/**
 * The tags given with the lines of an entry, as the input of
 * setEntryAnalyticsInTx: `lineIds` are the ids of the lines written, in the
 * order of `lines`. Null when no line has any.
 */
export function entryLinesAnalyticsInput(lineIds: string[], lines: Array<{ analytics?: EntryLineAnalyticInput[] | null }>): SetEntryAnalyticsInput | null {
  const out: SetEntryAnalyticsInput['lines'] = []
  lines.forEach((line, i) => {
    if (!line.analytics?.length) return
    out.push({
      lineId: lineIds[i],
      axes: line.analytics.map((a) =>
        a.keyId ? { axisId: a.axisId, keyId: a.keyId } : { axisId: a.axisId, shares: a.tagId ? [{ tagId: a.tagId, percent: 100 }] : [] },
      ),
    })
  })
  return out.length > 0 ? { lines: out } : null
}

/** Whether lines of an entry carry analytic tags (the caller then needs entries:update). */
export const linesHaveAnalytics = (lines: Array<{ analytics?: unknown[] | null }> | null | undefined) => (lines ?? []).some((l) => (l.analytics?.length ?? 0) > 0)

export interface LineAllocationView {
  axisId: string
  tagId: string
  tagName: string
  amountCents: number
}

export interface EntryAnalyticsLine {
  id: string
  accountCode: string
  accountLabel: string
  description: string | null
  /** Debit minus credit, in cents. */
  amountCents: number
  /** Class 6 or 7: the line can be tagged. */
  eligible: boolean
  allocations: LineAllocationView[]
}

export interface AnalyticHistoryItem {
  at: string
  by: string | null
  /** Set when an assignment rule, an invoice or an expense report tagged the entry it created. */
  source?: AnalyticSource
  /** Per line and axis, the tags before and after (names as they were then). */
  changes: AllocationChange[]
}

interface ShareRecord {
  tagId: string
  tagName: string
  amountCents: number
}

interface AllocationChange {
  lineId: string
  accountCode: string
  axisId: string
  axisName: string
  /** The key applied, when the shares came from one. */
  keyName?: string
  before: ShareRecord[]
  after: ShareRecord[]
}

export interface EntryAnalytics {
  entryId: string
  entryNumber: string
  status: string
  /** False once the fiscal year of the entry is closed. */
  editable: boolean
  axes: AnalyticAxisView[]
  lines: EntryAnalyticsLine[]
  history: AnalyticHistoryItem[]
}

const cents = (value: Prisma.Decimal | string | number) => parseCents(value.toString()) ?? 0

const ENTRY_SELECT = {
  id: true,
  entryNumber: true,
  status: true,
  fiscalYear: { select: { year: true, isClosed: true } },
  lines: {
    select: {
      id: true,
      debit: true,
      credit: true,
      description: true,
      account: { select: { code: true, label: true } },
      allocations: { select: { axisId: true, tagId: true, amount: true, tag: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.AccountingEntrySelect

type EntryRow = Prisma.AccountingEntryGetPayload<{ select: typeof ENTRY_SELECT }>

async function loadEntry(db: Db | typeof prisma, companyId: string, entryId: string): Promise<EntryRow> {
  const entry = await db.accountingEntry.findFirst({ where: { id: entryId, companyId }, select: ENTRY_SELECT })
  if (!entry) throw new NotFoundError(ENTRY_NOT_FOUND)
  return entry
}

function linesOf(entry: EntryRow): EntryAnalyticsLine[] {
  return entry.lines.map((line) => ({
    id: line.id,
    accountCode: line.account.code,
    accountLabel: line.account.label,
    description: line.description,
    amountCents: lineAmountCents(cents(line.debit), cents(line.credit)),
    eligible: isAnalyticAccount(line.account.code),
    allocations: line.allocations.map((a) => ({ axisId: a.axisId, tagId: a.tagId, tagName: a.tag.name, amountCents: cents(a.amount) })),
  }))
}

async function historyOf(companyId: string, entryId: string): Promise<AnalyticHistoryItem[]> {
  const rows = await prisma.auditLog.findMany({
    where: { companyId, action: ANALYTIC_CHANGE_ACTION, metadata: { path: ['entryId'], equals: entryId } },
    select: { createdAt: true, userId: true, metadata: true },
    orderBy: { createdAt: 'desc' },
    take: MAX_HISTORY,
  })
  return rows.map((r) => {
    const metadata = r.metadata as { changes?: AllocationChange[]; source?: AnalyticHistoryItem['source'] } | null
    return {
      at: r.createdAt.toISOString(),
      by: r.userId,
      ...(metadata?.source && { source: metadata.source }),
      changes: (metadata?.changes ?? []).slice(0, 50),
    }
  })
}

/** The lines of an entry with their tags, the axes to choose from and the last changes. */
export async function getEntryAnalytics(companyId: string, entryId: string): Promise<EntryAnalytics> {
  const entry = await loadEntry(prisma, companyId, entryId)
  const [axes, history] = await Promise.all([listAnalyticAxes(companyId), historyOf(companyId, entryId)])
  return {
    entryId: entry.id,
    entryNumber: entry.entryNumber,
    status: entry.status,
    editable: !entry.fiscalYear.isClosed,
    axes,
    lines: linesOf(entry),
    history,
  }
}

export function closedYearMessage(year: number): string {
  return `L'exercice ${year} est clôturé : les étiquettes analytiques de ses écritures ne changent plus (PCG art. 1031-4).`
}

const sameShares = (a: ShareRecord[], b: ShareRecord[]) =>
  a.length === b.length && a.every((s, i) => s.tagId === b[i].tagId && s.amountCents === b[i].amountCents)

/**
 * Replaces the shares of the given lines on the given axes (an empty list
 * removes the line's tags on that axis); other lines and axes are kept.
 * Answers the entry's analytics as saved.
 */
export async function setEntryAnalytics(companyId: string, entryId: string, input: SetEntryAnalyticsInput): Promise<EntryAnalytics> {
  await prisma.$transaction((tx) => setEntryAnalyticsInTx(tx, companyId, entryId, input), { maxWait: 10_000, timeout: 30_000 })
  return getEntryAnalytics(companyId, entryId)
}

/**
 * setEntryAnalytics inside the caller's transaction: the entry form and the
 * MCP entry tools tag the lines in the transaction that creates or edits
 * the entry, with the same checks and the same audit row.
 */
export async function setEntryAnalyticsInTx(tx: Db, companyId: string, entryId: string, input: SetEntryAnalyticsInput): Promise<void> {
  // One change of an entry's tags at a time: the "before" of the log is the state replaced
  await tx.$queryRaw`SELECT "id" FROM "accounting_entries" WHERE "id" = ${entryId} AND "companyId" = ${companyId} FOR UPDATE`
  const entry = await loadEntry(tx, companyId, entryId)
  if (entry.fiscalYear.isClosed) throw new ConflictError(closedYearMessage(entry.fiscalYear.year))

  const lineIds = new Set<string>()
  for (const line of input.lines) {
    if (lineIds.has(line.lineId)) throw new ValidationError('Une ligne apparaît deux fois.')
    lineIds.add(line.lineId)
  }
  const tagIds = new Set(input.lines.flatMap((l) => l.axes.flatMap((a) => (a.shares ?? []).map((s) => s.tagId))))
  const axisIds = [...new Set(input.lines.flatMap((l) => l.axes.map((a) => a.axisId)))]
  const keyIds = [...new Set(input.lines.flatMap((l) => l.axes.flatMap((a) => (a.keyId ? [a.keyId] : []))))]
  const keys = keyIds.length
    ? await tx.analyticKey.findMany({
        where: { id: { in: keyIds }, companyId },
        select: { id: true, axisId: true, name: true, archivedAt: true, shares: { select: { tagId: true, basisPoints: true }, orderBy: { basisPoints: 'desc' } } },
      })
    : []
  const keyById = new Map(keys.map((k) => [k.id, k]))
  for (const key of keys) for (const share of key.shares) tagIds.add(share.tagId)
  const [tags, axes] = await Promise.all([
    tx.analyticTag.findMany({ where: { id: { in: [...tagIds] }, companyId }, select: { id: true, axisId: true, name: true, archivedAt: true } }),
    tx.analyticAxis.findMany({ where: { id: { in: axisIds }, companyId }, select: { id: true, name: true, archivedAt: true } }),
  ])
  const tagById = new Map(tags.map((t) => [t.id, t]))
  const axisById = new Map(axes.map((a) => [a.id, a]))
  const lineById = new Map(entry.lines.map((l, i) => [l.id, { row: l, n: i + 1 }]))

  const changes: AllocationChange[] = []
  const deletes: Array<{ entryLineId: string; axisId: string }> = []
  const creates: Prisma.EntryLineAllocationCreateManyInput[] = []

  for (const lineInput of input.lines) {
    const found = lineById.get(lineInput.lineId)
    if (!found) throw new ValidationError(`La ligne ${lineInput.lineId} n'est pas une ligne de cette écriture.`)
    const { row, n } = found
    const where = `Ligne ${n} (${row.account.code})`
    if (!isAnalyticAccount(row.account.code)) {
      throw new ValidationError(`${where} : seules les lignes de charges (classe 6) et de produits (classe 7) reçoivent des étiquettes.`)
    }
    const amount = lineAmountCents(cents(row.debit), cents(row.credit))
    const seenAxes = new Set<string>()
    for (const axisInput of lineInput.axes) {
      const axis = axisById.get(axisInput.axisId)
      if (!axis) throw new NotFoundError('Axe analytique introuvable')
      if (seenAxes.has(axis.id)) throw new ValidationError(`${where} : l'axe « ${axis.name} » apparaît deux fois.`)
      seenAxes.add(axis.id)

      const current = row.allocations.filter((a) => a.axisId === axis.id)
      const before = current.map((a) => ({ tagId: a.tagId, tagName: a.tag.name, amountCents: cents(a.amount) }))
      const currentTags = new Set(current.map((a) => a.tagId))
      let shares: ShareInput[] = axisInput.shares ?? []
      let keyName: string | undefined
      if (axisInput.keyId) {
        const key = keyById.get(axisInput.keyId)
        if (!key) throw new NotFoundError(KEY_NOT_FOUND)
        if (key.axisId !== axis.id) throw new ValidationError(`${where} : la clé « ${key.name} » n'est pas de l'axe « ${axis.name} ».`)
        if (key.archivedAt) throw new ConflictError(`${where} : la clé « ${key.name} » est archivée.`)
        shares = keyToShares(key)
        keyName = key.name
      }
      for (const share of shares) {
        const tag = tagById.get(share.tagId)
        if (!tag) throw new NotFoundError('Étiquette introuvable')
        if (tag.axisId !== axis.id) throw new ValidationError(`${where} : l'étiquette « ${tag.name} » n'est pas de l'axe « ${axis.name} ».`)
        // An archived tag or axis keeps the lines it has, and takes no new one
        if (!currentTags.has(tag.id) && (tag.archivedAt || axis.archivedAt)) {
          throw new ConflictError(`${where} : l'étiquette « ${tag.name} » est archivée, elle ne reçoit plus de nouvelle ligne.`)
        }
      }
      const split = sharesInCents(amount, shares)
      if ('error' in split) {
        const detail = split.mismatch ? `${split.error} (${formatCentsFr(Math.abs(amount))})` : split.error
        throw new ValidationError(`${where}, axe « ${axis.name} » : ${detail}.`)
      }
      const after = shares.map((s, i) => ({ tagId: s.tagId, tagName: tagById.get(s.tagId)!.name, amountCents: split.cents[i] }))
      if (sameShares(before, after)) continue
      changes.push({ lineId: row.id, accountCode: row.account.code, axisId: axis.id, axisName: axis.name, ...(keyName && { keyName }), before, after })
      deletes.push({ entryLineId: row.id, axisId: axis.id })
      for (const share of after) {
        creates.push({ companyId, entryLineId: row.id, axisId: axis.id, tagId: share.tagId, amount: new Prisma.Decimal(centsToDecimal(share.amountCents)) })
      }
    }
  }
  if (changes.length === 0) return

  await tx.entryLineAllocation.deleteMany({ where: { companyId, OR: deletes } })
  if (creates.length > 0) await tx.entryLineAllocation.createMany({ data: creates })
  // In the transaction: the change and its trace commit together
  await writeAuditLogInTx(tx, 'info', `Analytic tags changed on entry ${entry.entryNumber}`, {
    action: ANALYTIC_CHANGE_ACTION,
    companyId,
    metadata: { entryId: entry.id, entryNumber: entry.entryNumber, status: entry.status, changes } as unknown as Record<string, unknown>,
  })
}
