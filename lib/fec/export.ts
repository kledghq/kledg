/**
 * FEC export (LPF art. A47 A-1, BOI-CF-IOR-60-40-20), see lib/fec/format.ts.
 *
 * - One file per fiscal year: all the validated entries of the year
 *   ("l'ensemble des écritures comptables passées au titre de l'exercice",
 *   BOFiP § 20), drafts excluded (they are not entries yet).
 * - Opening entries (à-nouveaux, journals AN/RAN/OU) come first (BOFiP § 50
 *   and § 100), then the entries in validation order (validation day, then
 *   instant). Kledg assigns numbers at validation, so validation order is
 *   number order for its own numbers (BOFiP § 40: "numérotées
 *   chronologiquement de manière croissante, sans rupture ni inversion");
 *   the number only breaks ties, so an imported reference that is not a
 *   counter keeps its place in time (#270).
 * - The file holds the entries "après opérations d'inventaire, hors
 *   écritures de centralisation et hors écritures de solde des comptes de
 *   charges et de produits" (LPF art. A47 A-1, VII, 1°): the closing entry
 *   of the closing (journal CL, classes 6 and 7 to 120 or 129) is left out,
 *   so the classes 6 and 7 of the file still give the result of the year.
 *   It is the last entry validated in the year, so leaving it out opens no
 *   gap in the numbering. Inventory entries (depreciation, provisions) stay.
 * - One record per entry line; amounts from Decimal(15, 2) as exact cents.
 * - PieceRef falls back to the entry number and EcritureLib to the entry
 *   description, then the account label, so no mandatory field is blank.
 *   The entry number is not a piece reference (R123-174, al. 2, Ccom_r123_174.mentions
 *   of @kledg/law): the export counts the entries without one and the
 *   compliance report warns about them, so the fallback hides nothing.
 * - Drafts left in the year are counted: the export report warns that the
 *   file is not the final book of the year while they remain (the FEC holds
 *   "l'ensemble des données comptables", BOFiP § 20; a draft is not yet an
 *   entry, PCG art. 1031-3).
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { fecDateOf, parisDayOf } from '@/lib/accounting/entry-date'
import { calendarDayOf, formatIsoDateFr } from '@/lib/utils/date'
import * as Lpf_a47_a_1 from '@kledg/law/Lpf_a47_a_1'
import { FEC_DEBIT_CREDIT, fecEcritures, fecFields, isFecNumber } from './law'
import * as Ccom_r123_174 from '@kledg/law/Ccom_r123_174'
import * as Pcg_1031_3 from '@kledg/law/Pcg_1031_3'
import { date, textInForce, UNIT } from '@kledg/law/valeurs'
import { centsToDecimal, parseCents, unsignedSides } from '@/lib/utils/money'
import { sequentialPartOf } from '@/lib/accounting/services/generate-next-entry-number.service'
import { CLOSING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import {
  FEC_FIELDS,
  FEC_CHARACTER_SET,
  FEC_LINE_END,
  fecCharacterSetAllowed,
  fecFileName,
  isOpeningJournal,
  normalizeSiren,
  sanitizeFecField,
  type FecField,
  type FecRecord,
} from './format'

type Amount = { toString(): string }

export interface FecLedgerLine {
  accountCode: string
  accountLabel: string
  auxiliaryAccountNumber: string | null
  auxiliaryAccountLabel: string | null
  description: string | null
  debit: Amount
  credit: Amount
  letteringCode: string | null
  letteringDate: Date | null
  currencyAmount: Amount | null
  currencyCode: string | null
}

export interface FecLedgerEntry {
  journalCode: string
  journalLabel: string
  entryNumber: string
  date: Date
  reference: string | null
  pieceDate: Date | null
  description: string | null
  validatedAt: Date | null
  lines: FecLedgerLine[]
}

function cents(value: Amount): number {
  const parsed = parseCents(value.toString())
  if (parsed === null) throw new ValidationError(`Montant invalide dans le grand livre : ${value.toString()}`)
  return parsed
}

/** FEC ValidDate: the day (in France) the entry was validated. */
function validDateOf(entry: Pick<FecLedgerEntry, 'validatedAt' | 'date'>): string {
  return entry.validatedAt ? parisDayOf(entry.validatedAt).replace(/-/g, '') : fecDateOf(entry.date)
}

/**
 * Order of the file: opening entries first, then validation order: the
 * validation day (ValidDate), then the validation instant. The entry number
 * only breaks ties (entries validated together, imported entries that carry
 * a validation day only), and journal and raw number after it for imported
 * per-journal numbering. Never the last digits of the number alone: a
 * reference such as "TEST-T2" validated last would land next to entry 2
 * (#270). Lpf_a47_a_1.ecritures of @kledg/law checks the order
 * (validator.ts, VII 1° and 3°).
 */
export function sortFecEntries<T extends Pick<FecLedgerEntry, 'journalCode' | 'entryNumber' | 'validatedAt' | 'date'>>(entries: T[]): T[] {
  const seq = (n: string) => sequentialPartOf(n) ?? Number.MAX_SAFE_INTEGER
  const keyed = entries.map((entry) => ({
    entry,
    opening: isOpeningJournal(entry.journalCode),
    day: validDateOf(entry),
    instant: entry.validatedAt?.getTime() ?? Number.MAX_SAFE_INTEGER,
    seq: seq(entry.entryNumber),
  }))
  keyed.sort(
    (a, b) =>
      Number(b.opening) - Number(a.opening) ||
      a.day.localeCompare(b.day) ||
      a.instant - b.instant ||
      a.seq - b.seq ||
      a.entry.journalCode.localeCompare(b.entry.journalCode) ||
      a.entry.entryNumber.localeCompare(b.entry.entryNumber),
  )
  return keyed.map((k) => k.entry)
}

/**
 * The entries a FEC holds (Lpf_a47_a_1.ecritures of @kledg/law, LPF art. A47 A-1,
 * VII, 1°: "hors écritures de centralisation et hors écritures de solde des
 * comptes de charges et de produits"): all of them but the closing entry
 * that brings the accounts of classes 6 and 7 to the result (journal CL).
 * Kledg writes no centralisation entry. `closingDay`: the closing date of
 * the fiscal year (yyyy-mm-dd).
 */
export function fecEntriesOfYear<T extends Pick<FecLedgerEntry, 'journalCode' | 'entryNumber' | 'date' | 'validatedAt'>>(
  entries: T[],
  closingDay: string,
): T[] {
  if (!textInForce(Lpf_a47_a_1, closingDay)) {
    throw new ValidationError(`Kledg ne connaît pas la version de l'article A47 A-1 du LPF en vigueur le ${formatIsoDateFr(closingDay)} : le FEC ne peut pas être produit.`)
  }
  const order = Lpf_a47_a_1.ecritures({
    dateAppreciationIn: date(closingDay),
    ecrituresIn: fecEcritures(
      entries.map((entry) => ({
        number: sequentialPartOf(entry.entryNumber) ?? 0,
        validatedOn: entry.validatedAt ? parisDayOf(entry.validatedAt) : (calendarDayOf(entry.date) ?? closingDay),
        opening: isOpeningJournal(entry.journalCode),
        incomeExpenseClosing: entry.journalCode.trim().toUpperCase() === CLOSING_JOURNAL.code,
      })),
    ),
  })
  const excluded = new Set(order.exclues.map((rank) => Number(rank) - 1))
  return entries.filter((_, index) => !excluded.has(index))
}

/**
 * Entries without the reference of their supporting document (R123-174,
 * al. 2, Ccom_r123_174.mentions of @kledg/law): the FEC writes their number in
 * PieceRef, which is not a piece reference.
 */
export function entriesWithoutPieceReference(entries: Pick<FecLedgerEntry, 'reference'>[], closingDay: string): number {
  return entries.filter((entry) => {
    if (Ccom_r123_174.texteApplicable({ dateAppreciationIn: date(closingDay) }).texte.tag === 'AucunTexte') return false
    const r = Ccom_r123_174.mentions({
      dateAppreciationIn: date(closingDay),
      origineIn: true,
      libelleIn: true,
      imputationIn: true,
      referenceDeLaPieceIn: sanitizeFecField(entry.reference) !== '',
    })
    return r.manquantes.some((m) => m.tag === 'ReferenceDeLaPiece')
  }).length
}

/** The latest entry date of the ledger (yyyy-mm-dd), null when it is empty. */
function latestDayOf(entries: FecLedgerEntry[]): string | null {
  return entries.reduce<string | null>((max, e) => {
    const day = calendarDayOf(e.date)
    return day && (max === null || day > max) ? day : max
  }, null)
}

/**
 * Cents as XII 2° of LPF art. A47 A-1 writes a number: the decimal separator
 * (a comma), no thousands separator; checked with isFecNumber
 * (lib/fec/law.ts).
 */
function fecAmount(cents: number | bigint, decimalSeparator: string): string {
  const value = centsToDecimal(cents).replace('.', decimalSeparator)
  if (!isFecNumber(value)) throw new Error(`Amount ${value} is not a number of LPF art. A47 A-1, XII 2°`)
  return value
}

/**
 * FEC records of the entries (one per line), in file order. Amounts use the
 * decimal separator of the closing day's layout (fecLayout), the latest
 * entry date by default.
 */
export function fecRecords(entries: FecLedgerEntry[], decimalSeparator: string = fecLayout(latestDayOf(entries) ?? parisDayOf(new Date())).decimalSeparator): FecRecord[] {
  const records: FecRecord[] = []
  for (const entry of sortFecEntries(entries)) {
    const entryDate = fecDateOf(entry.date)
    const pieceDate = entry.pieceDate ? fecDateOf(entry.pieceDate) : entryDate
    const validDate = validDateOf(entry)
    for (const line of entry.lines) {
      // Lines recorded before amounts had to be positive: the side carries the sign (#146)
      const sides = unsignedSides(cents(line.debit), cents(line.credit))
      records.push({
        JournalCode: sanitizeFecField(entry.journalCode),
        JournalLib: sanitizeFecField(entry.journalLabel),
        EcritureNum: sanitizeFecField(entry.entryNumber),
        EcritureDate: entryDate,
        CompteNum: sanitizeFecField(line.accountCode),
        CompteLib: sanitizeFecField(line.accountLabel),
        CompAuxNum: sanitizeFecField(line.auxiliaryAccountNumber),
        CompAuxLib: sanitizeFecField(line.auxiliaryAccountLabel),
        PieceRef: sanitizeFecField(entry.reference) || sanitizeFecField(entry.entryNumber),
        PieceDate: pieceDate,
        EcritureLib:
          sanitizeFecField(line.description) ||
          sanitizeFecField(entry.description) ||
          sanitizeFecField(line.accountLabel),
        Debit: fecAmount(sides.debitCents, decimalSeparator),
        Credit: fecAmount(sides.creditCents, decimalSeparator),
        EcritureLet: sanitizeFecField(line.letteringCode),
        DateLet: line.letteringDate ? fecDateOf(line.letteringDate) : '',
        ValidDate: validDate,
        Montantdevise: line.currencyAmount === null ? '' : fecAmount(cents(line.currencyAmount), decimalSeparator),
        Idevise: sanitizeFecField(line.currencyCode),
      })
    }
  }
  return records
}

/**
 * The fields of the file, in order, and the separators, as LPF art.
 * A47 A-1 sets them at the closing date (Lpf_a47_a_1.champs of @kledg/law,
 * accounts kept under commercial law, "Debit" and "Credit"). Kledg writes
 * the first zone separator the article allows, the tabulation, and ends each
 * record with CR/LF (FEC_LINE_END), both checked with Lpf_a47_a_1.separateurs (VI 1°).
 * The decimal separator is the comma (XII 2°).
 */
export function fecLayout(closingDay: string): { fields: FecField[]; separator: string; recordSeparator: string; decimalSeparator: string } {
  if (!textInForce(Lpf_a47_a_1, closingDay)) {
    throw new ValidationError(`Kledg ne connaît pas la version de l'article A47 A-1 du LPF en vigueur le ${formatIsoDateFr(closingDay)} : le FEC ne peut pas être produit.`)
  }
  const lawDay = date(closingDay)
  const fields = fecFields(Lpf_a47_a_1.champs({ dateAppreciationIn: lawDay, ...FEC_DEBIT_CREDIT })).map((f) => {
    if (!(FEC_FIELDS as readonly string[]).includes(f.name)) throw new ValidationError(`Zone ${f.name} du FEC inconnue de Kledg.`)
    return f.name as FecField
  })
  // A tab between zones, CR/LF between records (FEC_LINE_END)
  const separator = '\t'
  const allowed = Lpf_a47_a_1.separateurs({
    dateAppreciationIn: lawDay,
    separateurDEnregistrementIn: Lpf_a47_a_1.SeparateurDEnregistrement.RetourChariotEtFinDeLigne(UNIT),
    separateurDeZoneIn: Lpf_a47_a_1.SeparateurDeZone.Tabulation(UNIT),
  })
  if (!allowed.enregistrementAdmis || !allowed.zoneAdmise) {
    throw new ValidationError(`Les séparateurs du FEC de Kledg ne sont pas ceux de l'article A47 A-1 du LPF en vigueur le ${formatIsoDateFr(closingDay)} : le FEC ne peut pas être produit.`)
  }
  return { fields, separator, recordSeparator: FEC_LINE_END, decimalSeparator: ',' }
}

/** The fields of the file, in order, at the closing date (fecLayout). */
export function fecHeaderFields(closingDay: string): FecField[] {
  return fecLayout(closingDay).fields
}

/**
 * The FEC file content: header record, then one record per line, CR/LF after
 * each record. `closingDay` (yyyy-mm-dd): the closing date of the fiscal
 * year, the latest entry date by default.
 */
export function buildFec(entries: FecLedgerEntry[], closingDay?: string): string {
  const { fields, separator, recordSeparator, decimalSeparator } = fecLayout(closingDay ?? latestDayOf(entries) ?? parisDayOf(new Date()))
  // The file is handed over today, in UTF-8 (XII 1°)
  const handedOver = parisDayOf(new Date())
  if (fecCharacterSetAllowed(FEC_CHARACTER_SET, handedOver) !== true) {
    throw new ValidationError(`Kledg ne sait pas si le FEC peut être remis en UTF-8 le ${formatIsoDateFr(handedOver)} (LPF, art. A47 A-1, XII) : le FEC ne peut pas être produit.`)
  }
  const rows = [fields.join(separator)]
  for (const record of fecRecords(entries, decimalSeparator)) rows.push(fields.map((f) => record[f]).join(separator))
  return rows.join(recordSeparator) + recordSeparator
}

interface FecLineRow {
  entryId: string
  entryNumber: string
  date: Date
  reference: string | null
  pieceDate: Date | null
  entryDescription: string | null
  validatedAt: Date | null
  status: string
  journalCode: string
  journalLabel: string
  accountCode: string
  accountLabel: string
  auxiliaryAccountNumber: string | null
  auxiliaryAccountLabel: string | null
  description: string | null
  debit: string
  credit: string
  letteringCode: string | null
  letteringDate: Date | null
  currencyAmount: string | null
  currencyCode: string | null
}

/**
 * Final entries of a fiscal year, as the FEC needs them: a validated entry
 * is final (PCG art. 1031-3, Pcg_1031_3.caractereDefinitif of @kledg/law), a draft is not
 * an entry yet and is only counted. One flat query
 * (no nested relation loading, whose IN lists exceed the bind parameter limit
 * on a year of tens of thousands of lines). Amounts are read as text: the
 * exact Decimal(15, 2) value, converted to cents by fecRecords. Lines keep
 * their creation order within the entry.
 */
export async function loadFecLedger(
  companyId: string,
  fiscalYearId: string,
): Promise<{ entries: FecLedgerEntry[]; drafts: number }> {
  const rows = await prisma.$queryRaw<FecLineRow[]>`
    SELECT e."id" AS "entryId", e."entryNumber", e."date", e."reference", e."pieceDate",
           e."description" AS "entryDescription", e."validatedAt", e."status"::text AS "status",
           j."code" AS "journalCode", j."label" AS "journalLabel",
           a."code" AS "accountCode", a."label" AS "accountLabel",
           l."auxiliaryAccountNumber", l."auxiliaryAccountLabel", l."description",
           l."debit"::text AS debit, l."credit"::text AS credit,
           l."letteringCode", l."letteringDate", l."currencyAmount"::text AS "currencyAmount", l."currencyCode"
    FROM "accounting_entries" e
    JOIN "journals" j ON j."id" = e."journalId"
    JOIN "entry_lines" l ON l."accountingEntryId" = e."id"
    JOIN "accounts" a ON a."id" = l."accountId"
    WHERE e."companyId" = ${companyId} AND e."fiscalYearId" = ${fiscalYearId} AND e."status" IN ('validated', 'draft')
    ORDER BY e."id", l."createdAt", l."id"
  `
  const entries: FecLedgerEntry[] = []
  const draftIds = new Set<string>()
  let current: { id: string; entry: FecLedgerEntry } | null = null
  for (const row of rows) {
    if (!Pcg_1031_3.caractereDefinitif({ comptabiliteInformatiseeIn: true, valideIn: row.status === 'validated' }).definitif) {
      draftIds.add(row.entryId)
      continue
    }
    if (!current || current.id !== row.entryId) {
      current = {
        id: row.entryId,
        entry: {
          journalCode: row.journalCode,
          journalLabel: row.journalLabel,
          entryNumber: row.entryNumber,
          date: row.date,
          reference: row.reference,
          pieceDate: row.pieceDate,
          description: row.entryDescription,
          validatedAt: row.validatedAt,
          lines: [],
        },
      }
      entries.push(current.entry)
    }
    current.entry.lines.push({
      accountCode: row.accountCode,
      accountLabel: row.accountLabel,
      auxiliaryAccountNumber: row.auxiliaryAccountNumber,
      auxiliaryAccountLabel: row.auxiliaryAccountLabel,
      description: row.description,
      debit: row.debit,
      credit: row.credit,
      letteringCode: row.letteringCode,
      letteringDate: row.letteringDate,
      currencyAmount: row.currencyAmount,
      currencyCode: row.currencyCode,
    })
  }
  return { entries, drafts: draftIds.size }
}

export interface FecExport {
  fileName: string
  content: string
  entries: number
  lines: number
  /** Draft entries of the year, left out of the file. */
  drafts: number
  /** Entries without a piece reference, their number written in PieceRef (R123-174, al. 2). */
  withoutPieceReference: number
  /** The fiscal year exported. */
  fiscalYearId: string
}

/** FEC of a fiscal year: file name "SirenFECAAAAMMJJ.txt" and content. */
export async function exportFec(companyId: string, fiscalYearId: string): Promise<FecExport> {
  const [company, fiscalYear] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { siren: true } }),
    prisma.fiscalYear.findFirst({ where: { id: fiscalYearId, companyId }, select: { endDate: true } }),
  ])
  if (!company) throw new NotFoundError('Société introuvable')
  if (!fiscalYear) throw new NotFoundError('Exercice introuvable')
  const siren = normalizeSiren(company.siren)
  if (!siren) {
    throw new ValidationError('Le SIREN de la société (9 chiffres) est requis pour nommer le FEC : renseignez-le dans les paramètres.')
  }
  const closingDay = calendarDayOf(fiscalYear.endDate)
  if (!closingDay) throw new ValidationError("Date de clôture de l'exercice invalide")

  const loaded = await loadFecLedger(companyId, fiscalYearId)
  const ledger = fecEntriesOfYear(loaded.entries, closingDay)
  return {
    fileName: fecFileName(siren, closingDay.replace(/-/g, '')),
    content: buildFec(ledger, closingDay),
    entries: ledger.length,
    lines: ledger.reduce((n, e) => n + e.lines.length, 0),
    drafts: loaded.drafts,
    withoutPieceReference: entriesWithoutPieceReference(ledger, closingDay),
    fiscalYearId,
  }
}
