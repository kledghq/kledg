/**
 * Archives of the ledger by closed period (CGI art. 286, I, 3° bis; CIBS
 * art. L216-40 from 2027-01-01; BOI-TVA-DECLA-30-10-30 § 220 to 260): "la
 * procédure d'archivage a pour objet de figer les données et de donner date
 * certaine aux données archivées", at most yearly or per fiscal year, in an
 * open format with a notice in French, its generation traced, kept six
 * years (LPF art. L102 B).
 *
 * An archive covers the validated entries dated in a closed period: from
 * the day after the previous archive of the year (or the first day of the
 * year) to the last closed day (period closing, PCG art. 1031-4) or the
 * last day of a closed year. It rests on the seal of that closing
 * (ledger_seals), made at the period closing or the year closing, or made
 * here when the closing predates the seals. The ZIP holds the FEC of the
 * period (LPF art. A47 A-1 layout), a notice in French and a manifest (JSON)
 * with the SHA-256 of each file, the hash of the entries of the period and
 * the seal; the row keeps the ZIP, its SHA-256 and the date of the database
 * clock. The table is append only (trigger of migration
 * 20270330090000_ledger_archives). Verifying an archive recomputes the
 * SHA-256 of the ZIP, the hash of the entries of the period from the books
 * and checks the seals of the year (verifyLedger).
 *
 * The obligation itself, its proof, the fine and the attestation model come
 * from @kledg/law through cash-register.ts. Retention comes from @kledg/law
 * (accountingRecordsRetention from the closing day of the year,
 * taxRecordsRetention from the last day of the period; the later of the two).
 */

import { createHash } from 'node:crypto'
import { accountingRecordsRetention, taxRecordsRetention } from '@kledg/law'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { dayToDate } from '@/lib/accounting/entry-date'
import { lockFiscalYearRow } from '@/lib/accounting/fiscal-year-closure/lock'
import { sealFiscalYearInTx, verificationProblems, verifyLedger } from '@/lib/accounting/integrity/ledger-integrity.service'
import { writeAuditLogInTx } from '@/lib/audit/in-transaction'
import { buildFec, fecEntriesOfYear, loadFecLedger } from '@/lib/fec/export'
import { fecFileName, normalizeSiren } from '@/lib/fec/format'
import { zipStore } from '@/lib/tax-audit/zip'
import { addIsoDays, calendarDayOf, formatIsoDateFr } from '@/lib/utils/date'
import { lawToday } from '@/lib/utils/law-format'
import { getDeployedVersion } from '@/lib/updates/version'
import { vatRegimeOn } from '@/lib/companies/vat-regime-on'
import { archiveLegalBasis, cashRegisterStatus, type CashRegisterStatus } from './cash-register'
import { attestationDraft } from './attestation-draft'

export const ARCHIVE_NOTICE_NAME = 'LISEZMOI.txt'
export const ARCHIVE_MANIFEST_NAME = 'manifeste.json'

export interface LedgerArchiveSummary {
  id: string
  fiscalYearId: string
  fiscalYear: number
  reason: 'period_lock' | 'closing'
  periodStart: string
  periodEnd: string
  entryCount: number
  fileName: string
  sha256: string
  sizeBytes: number
  keepUntil: string
  createdAt: string
}

/** The next period a fiscal year can archive, or why it cannot yet. */
export interface ArchivablePeriod {
  fiscalYearId: string
  fiscalYear: number
  reason: 'period_lock' | 'closing'
  periodStart: string
  periodEnd: string
}

export interface LedgerArchivesView {
  archives: LedgerArchiveSummary[]
  /** Closed periods not archived yet, oldest first. */
  archivable: ArchivablePeriod[]
  /** The obligation of CGI art. 286, I, 3° bis today for the company (cash-register.ts, from @kledg/law). */
  cashRegister: CashRegisterStatus
}

type FiscalYearRow = { id: string; year: number; startDate: Date; endDate: Date; isClosed: boolean; periodLockedThrough: Date | null }

/** The closed period after `lastArchivedThrough`, or null when nothing closed is left to archive. */
export function nextArchivablePeriod(fy: { startDate: string; endDate: string; isClosed: boolean; periodLockedThrough: string | null }, lastArchivedThrough: string | null): { reason: 'period_lock' | 'closing'; periodStart: string; periodEnd: string } | null {
  const closedThrough = fy.isClosed ? fy.endDate : fy.periodLockedThrough
  if (!closedThrough) return null
  const periodStart = lastArchivedThrough ? addIsoDays(lastArchivedThrough, 1) : fy.startDate
  if (periodStart > closedThrough) return null
  return { reason: fy.isClosed ? 'closing' : 'period_lock', periodStart, periodEnd: closedThrough }
}

/** The later of the two retention ends (C. com. L123-22 from the closing day; LPF L102 B from the last day of the period). */
export function archiveKeepUntil(closingDay: string, periodEnd: string): string {
  const books = accountingRecordsRetention({ asOf: closingDay })
  const tax = taxRecordsRetention({ asOf: periodEnd })
  if (!books.applicable || !tax.applicable) {
    throw new ValidationError(`Kledg ne connaît pas la durée de conservation en vigueur au ${formatIsoDateFr(books.applicable ? periodEnd : closingDay)} : l'archive ne peut pas être produite.`)
  }
  return books.keepUntil > tax.keepUntil ? books.keepUntil : tax.keepUntil
}

function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex')
}

type Db = Pick<typeof prisma, '$queryRaw'>

/** SHA-256 of "id:contentHash" of the validated entries dated in the period, in number order (one per line). */
async function entriesHashOf(db: Db, fiscalYearId: string, periodStart: string, periodEnd: string): Promise<{ count: number; hash: string }> {
  const [row] = await db.$queryRaw<Array<{ count: number; hash: string }>>`
    SELECT count(*)::integer AS count,
      encode(sha256(convert_to(coalesce(string_agg(e."id" || ':' || coalesce(e."contentHash", ''), E'\n' ORDER BY e."entryNumber", e."id"), ''), 'UTF8')), 'hex') AS hash
    FROM "accounting_entries" e
    WHERE e."fiscalYearId" = ${fiscalYearId} AND e."status" = 'validated'
      AND e."date" >= ${dayToDate(periodStart)} AND e."date" <= ${dayToDate(periodEnd)}`
  return row
}

/** The notice in French joined to the archive (BOI-TVA-DECLA-30-10-30 § 230). */
export function archiveNotice(input: {
  companyName: string
  siren: string
  fiscalYear: number
  periodStart: string
  periodEnd: string
  fecName: string
  entryCount: number
  keepUntil: string
}): string {
  return [
    `Archive du grand livre de ${input.companyName} (SIREN ${input.siren})`,
    `Exercice ${input.fiscalYear}, période du ${formatIsoDateFr(input.periodStart)} au ${formatIsoDateFr(input.periodEnd)}`,
    '',
    `Cette archive fige les écritures validées datées dans la période close, en application des textes suivants : ${archiveLegalBasis(input.periodEnd).map((source) => source.label).join(' ; ')}. Elle a été produite par Kledg, logiciel de comptabilité libre.`,
    '',
    'Contenu',
    `- ${input.fecName} : les ${input.entryCount} écritures de la période au format du fichier des écritures comptables (LPF, art. A47 A-1), texte, une ligne par ligne d'écriture, champs séparés par une tabulation ou une barre verticale selon la version de l'article, montants avec une virgule décimale. Le fichier ne contient que les écritures de la période : les à-nouveaux n'y figurent que pour la première période de l'exercice.`,
    `- ${ARCHIVE_MANIFEST_NAME} : manifeste (JSON) donnant l'empreinte SHA-256 de chaque fichier, le nombre et l'empreinte des écritures de la période, l'empreinte du scellement du grand livre sur lequel l'archive repose et la date de sa production, prise sur l'horloge de la base de données.`,
    `- ${ARCHIVE_NOTICE_NAME} : la présente notice.`,
    '',
    'Contrôle',
    "- L'empreinte SHA-256 de l'archive entière est conservée par Kledg avec l'archive ; une archive ne s'y modifie ni ne s'y supprime.",
    "- L'empreinte des écritures est le SHA-256 des lignes « identifiant:empreinte de l'écriture » des écritures validées de la période, dans l'ordre de leur numéro ; chaque écriture validée porte dans Kledg l'empreinte SHA-256 de son contenu.",
    "- Le scellement est l'empreinte chaînée de toutes les écritures validées de l'exercice au moment de la clôture de la période ou de l'exercice.",
    "- Kledg vérifie à la demande l'empreinte de l'archive, celle des écritures de la période et les scellements de l'exercice.",
    '',
    `Conservation : jusqu'au ${formatIsoDateFr(input.keepUntil)} au moins (LPF, art. L102 B ; Code de commerce, art. L123-22).`,
    '',
  ].join('\r\n')
}

function summaryOf(row: {
  id: string
  fiscalYearId: string
  fiscalYear: { year: number }
  reason: string
  periodStart: Date
  periodEnd: Date
  entryCount: number
  fileName: string
  sha256: string
  sizeBytes: number
  keepUntil: Date
  createdAt: Date
}): LedgerArchiveSummary {
  return {
    id: row.id,
    fiscalYearId: row.fiscalYearId,
    fiscalYear: row.fiscalYear.year,
    reason: row.reason === 'closing' ? 'closing' : 'period_lock',
    periodStart: calendarDayOf(row.periodStart)!,
    periodEnd: calendarDayOf(row.periodEnd)!,
    entryCount: row.entryCount,
    fileName: row.fileName,
    sha256: row.sha256,
    sizeBytes: row.sizeBytes,
    keepUntil: calendarDayOf(row.keepUntil)!,
    createdAt: row.createdAt.toISOString(),
  }
}

const SUMMARY_SELECT = {
  id: true,
  fiscalYearId: true,
  fiscalYear: { select: { year: true } },
  reason: true,
  periodStart: true,
  periodEnd: true,
  entryCount: true,
  fileName: true,
  sha256: true,
  sizeBytes: true,
  keepUntil: true,
  createdAt: true,
} as const

function dayOfYear(fy: FiscalYearRow) {
  return {
    startDate: calendarDayOf(fy.startDate)!,
    endDate: calendarDayOf(fy.endDate)!,
    isClosed: fy.isClosed,
    periodLockedThrough: calendarDayOf(fy.periodLockedThrough),
  }
}

/** Archives of the company, newest first, and the closed periods left to archive. */
export async function listLedgerArchives(companyId: string, now: Date = new Date()): Promise<LedgerArchivesView> {
  const today = lawToday(now)
  const [rows, years, regime] = await Promise.all([
    prisma.ledgerArchive.findMany({ where: { companyId }, select: SUMMARY_SELECT, orderBy: [{ periodEnd: 'desc' }, { createdAt: 'desc' }] }),
    prisma.fiscalYear.findMany({
      where: { companyId },
      select: { id: true, year: true, startDate: true, endDate: true, isClosed: true, periodLockedThrough: true },
      orderBy: { startDate: 'asc' },
    }),
    vatRegimeOn(companyId, today),
  ])
  const archives = rows.map(summaryOf)
  const archivable: ArchivablePeriod[] = []
  for (const fy of years) {
    const last = archives.filter((a) => a.fiscalYearId === fy.id).reduce<string | null>((max, a) => (max && max > a.periodEnd ? max : a.periodEnd), null)
    const next = nextArchivablePeriod(dayOfYear(fy), last)
    if (next) archivable.push({ fiscalYearId: fy.id, fiscalYear: fy.year, ...next })
  }
  return { archives, archivable, cashRegister: cashRegisterStatus({ asOf: today, franchise: regime.franchise }) }
}

/**
 * Archives the next closed period of a fiscal year (see the header). Refused
 * when nothing closed is left to archive. One transaction: the seal (when
 * made here), the archive and its audit row commit together.
 */
export async function archiveLedgerPeriod(companyId: string, fiscalYearId: string, userId: string | null): Promise<LedgerArchiveSummary> {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { name: true, siren: true } })
  if (!company) throw new NotFoundError('Société introuvable')
  const siren = normalizeSiren(company.siren)
  if (!siren) throw new ValidationError("Le SIREN de la société (9 chiffres) est requis pour nommer le FEC de l'archive : renseignez-le dans les paramètres.")

  const id = await prisma.$transaction(
    async (tx) => {
      // Same row lock as the period closing and the year closing: the closed day cannot move while archiving.
      const locked = await lockFiscalYearRow(tx, fiscalYearId, companyId)
      const fy = locked
        ? await tx.fiscalYear.findFirst({
            where: { id: fiscalYearId, companyId },
            select: { id: true, year: true, startDate: true, endDate: true, isClosed: true, periodLockedThrough: true },
          })
        : null
      if (!fy) throw new NotFoundError('Exercice introuvable pour cette société.')
      const last = await tx.ledgerArchive.findFirst({ where: { fiscalYearId: fy.id }, orderBy: { periodEnd: 'desc' }, select: { periodEnd: true } })
      const lastDay = calendarDayOf(last?.periodEnd ?? null)
      const period = nextArchivablePeriod(dayOfYear(fy), lastDay)
      if (!period) {
        throw new ConflictError(
          lastDay
            ? `L'exercice ${fy.year} est archivé jusqu'au ${formatIsoDateFr(lastDay)} : clôturez la période suivante avant de l'archiver.`
            : `Aucune période de l'exercice ${fy.year} n'est clôturée : une archive fige une période close (clôture des périodes ou de l'exercice).`,
        )
      }
      const closingDay = calendarDayOf(fy.endDate)!
      const keepUntil = archiveKeepUntil(closingDay, period.periodEnd)

      // The seal of the closing the archive rests on: made by the period closing or the year closing, or here.
      const existing = await tx.ledgerSeal.findFirst({
        where: period.reason === 'closing' ? { fiscalYearId: fy.id, reason: 'closing' } : { fiscalYearId: fy.id, reason: 'period_lock', throughDay: dayToDate(period.periodEnd) },
        orderBy: { createdAt: 'desc' },
        select: { id: true, sealHash: true },
      })
      const seal =
        existing ??
        (await sealFiscalYearInTx(tx, {
          companyId,
          fiscalYearId: fy.id,
          reason: period.reason,
          throughDay: period.reason === 'period_lock' ? dayToDate(period.periodEnd) : null,
          userId,
        }))

      const { entries } = await loadFecLedger(companyId, fy.id)
      const inPeriod = fecEntriesOfYear(entries, closingDay).filter((e) => {
        const day = calendarDayOf(e.date)
        return day !== null && day >= period.periodStart && day <= period.periodEnd
      })
      const fecName = fecFileName(siren, period.periodEnd.replace(/-/g, ''))
      const fec = new TextEncoder().encode(buildFec(inPeriod, closingDay))
      const hashed = await entriesHashOf(tx, fy.id, period.periodStart, period.periodEnd)
      const [{ now }] = await tx.$queryRaw<Array<{ now: Date }>>`SELECT now() AS now`

      const notice = new TextEncoder().encode(
        archiveNotice({ companyName: company.name, siren, fiscalYear: fy.year, periodStart: period.periodStart, periodEnd: period.periodEnd, fecName, entryCount: hashed.count, keepUntil }),
      )
      const manifest = new TextEncoder().encode(
        JSON.stringify(
          {
            format: 'kledg-ledger-archive/1',
            legalBasis: archiveLegalBasis(period.periodEnd).map((source) => source.label),
            company: { name: company.name, siren },
            fiscalYear: { year: fy.year, start: calendarDayOf(fy.startDate), end: closingDay },
            period: { start: period.periodStart, end: period.periodEnd, closedBy: period.reason },
            entries: { count: hashed.count, sha256: hashed.hash, order: 'entryNumber' },
            seal: { id: seal.id, sha256: seal.sealHash },
            files: [
              { name: fecName, sha256: sha256Hex(fec), bytes: fec.byteLength },
              { name: ARCHIVE_NOTICE_NAME, sha256: sha256Hex(notice), bytes: notice.byteLength },
            ],
            keepUntil,
            createdAt: now.toISOString(),
          },
          null,
          2,
        ),
      )
      const zip = zipStore(
        [
          { name: fecName, data: fec, date: now },
          { name: ARCHIVE_NOTICE_NAME, data: notice, date: now },
          { name: ARCHIVE_MANIFEST_NAME, data: manifest, date: now },
        ],
        now,
      )
      const fileName = `${siren}_archive_${period.periodStart.replace(/-/g, '')}_${period.periodEnd.replace(/-/g, '')}.zip`
      const created = await tx.ledgerArchive.create({
        data: {
          companyId,
          fiscalYearId: fy.id,
          sealId: seal.id,
          reason: period.reason,
          periodStart: dayToDate(period.periodStart),
          periodEnd: dayToDate(period.periodEnd),
          entryCount: hashed.count,
          entriesHash: hashed.hash,
          sealHash: seal.sealHash,
          fileName,
          sha256: sha256Hex(zip),
          sizeBytes: zip.byteLength,
          content: Buffer.from(zip),
          keepUntil: dayToDate(keepUntil),
          createdById: userId,
          createdAt: now,
        },
        select: { id: true },
      })
      await writeAuditLogInTx(tx, 'info', `Ledger archived from ${period.periodStart} to ${period.periodEnd}`, {
        action: 'LEDGER_ARCHIVED',
        companyId,
        metadata: { fiscalYearId: fy.id, archiveId: created.id, periodStart: period.periodStart, periodEnd: period.periodEnd, entries: hashed.count },
      })
      return created.id
    },
    { timeout: 60_000 },
  )
  const row = await prisma.ledgerArchive.findUniqueOrThrow({ where: { id }, select: SUMMARY_SELECT })
  return summaryOf(row)
}

/** The ZIP of an archive, as stored. */
export async function readLedgerArchive(companyId: string, archiveId: string): Promise<{ fileName: string; content: Uint8Array }> {
  const row = await prisma.ledgerArchive.findFirst({ where: { id: archiveId, companyId }, select: { fileName: true, content: true } })
  if (!row) throw new NotFoundError('Archive introuvable')
  return { fileName: row.fileName, content: new Uint8Array(row.content) }
}

export interface LedgerArchiveVerification {
  archiveId: string
  /** The ZIP still has the SHA-256 recorded when it was made. */
  fileIntact: boolean
  /** The validated entries of the period still have the count and hash of the archive. */
  entriesMatch: boolean
  /** Problems of the ledger of the year (altered entries, broken seals). */
  ledgerProblems: string[]
  ok: boolean
}

/** Checks an archive against itself, the books and the seals of its year. */
export async function verifyLedgerArchive(companyId: string, archiveId: string): Promise<LedgerArchiveVerification> {
  const row = await prisma.ledgerArchive.findFirst({
    where: { id: archiveId, companyId },
    select: { id: true, fiscalYearId: true, periodStart: true, periodEnd: true, entryCount: true, entriesHash: true, sha256: true, content: true },
  })
  if (!row) throw new NotFoundError('Archive introuvable')
  const fileIntact = sha256Hex(new Uint8Array(row.content)) === row.sha256
  const now = await entriesHashOf(prisma, row.fiscalYearId, calendarDayOf(row.periodStart)!, calendarDayOf(row.periodEnd)!)
  const entriesMatch = now.count === row.entryCount && now.hash === row.entriesHash
  const ledgerProblems = verificationProblems(await verifyLedger(companyId, row.fiscalYearId))
  return { archiveId: row.id, fileIntact, entriesMatch, ledgerProblems, ok: fileIntact && entriesMatch && ledgerProblems.length === 0 }
}

/** The draft attestation for the company, with the version of the running instance (attestation-draft.ts). */
export async function attestationDraftOf(companyId: string, now: Date = new Date()): Promise<{ fileName: string; content: string }> {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { name: true } })
  if (!company) throw new NotFoundError('Société introuvable')
  const today = lawToday(now)
  return {
    fileName: `projet-attestation-editeur-kledg-${today}.txt`,
    content: attestationDraft({ version: getDeployedVersion().version, companyName: company.name, today }),
  }
}
