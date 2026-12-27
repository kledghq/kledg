/**
 * Plans a FEC import without touching the database: groups the lines into
 * entries, assigns each entry to a fiscal year, checks every entry and lists
 * what will be created. Pure, so every rule is unit tested.
 *
 * Rules (French messages for the user):
 * - an entry is the set of lines sharing JournalCode and EcritureNum within a
 *   fiscal year (numbering may be global or per journal, BOI-CF-IOR-60-40-20
 *   § 100); its lines may be anywhere in the file;
 * - an entry is refused, never imported partially, when a date or an amount
 *   is unreadable, a line has both debit and credit, it has fewer than two
 *   lines with an amount, it does not balance to the cent, its fiscal year is
 *   closed (lib/accounting/entry-guards.ts), or its number already exists in
 *   that fiscal year;
 * - lines with a zero amount carry nothing and are skipped (reported);
 * - auxiliary accounts (CompAuxNum/CompAuxLib), lettrage (EcritureLet,
 *   DateLet), validation date, document reference and date, and foreign
 *   currency amounts are kept;
 * - a file spread over more than MAX_FEC_FISCAL_YEARS fiscal years is
 *   refused as a whole (a FEC covers one fiscal year, LPF art. A47 A-1).
 */

import { centsToFecAmount, unsignedSides } from '@/lib/utils/money'
import { isDayWithin, type CalendarDay } from '@/lib/accounting/entry-date'
import { addIsoDays, formatIsoDateFr, lastDayOfMonth } from '@/lib/utils/date'
import { isFiscalYearClosed, fiscalYearDays, type GuardedFiscalYear } from '@/lib/accounting/entry-guards'
import { parseFecAmount, parseFecDay, type ParsedFecLine } from './parser'
import type { RefusedFecEntry } from './types'
import { plural, pluralWord } from '@/lib/utils/plural'
import { ValidationError } from '@/lib/accounting/errors'
import { fiscalYearInventoryNotice } from '@/lib/accounting/fiscal-year-duration'
import { validateAccountingEntry } from '@/lib/accounting/validator'
import { sequentialPartOf } from '@/lib/accounting/services/generate-next-entry-number.service'
import { isOpeningJournal } from '@/lib/fec/format'
import { CLOSING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import * as Lpf_a47_a_1 from '@kledg/law/Lpf_a47_a_1'
import { date, textInForce } from '@kledg/law/valeurs'
import { FEC_REGIME, fecEcritures, fecLineZones, fecPresentation } from '@/lib/fec/law'
import { entryBalance } from '@/lib/accounting/entry-balance'

/**
 * Most fiscal years one file may create or fill. A FEC covers one fiscal
 * year; a history of several years in one file stays far below this.
 */
export const MAX_FEC_FISCAL_YEARS = 50

export interface PlanContext {
  closingMonth: number
  closingDay: number
  foundationDay: CalendarDay | null
  fiscalYears: GuardedFiscalYear[]
  /** Entry numbers already used, by fiscal year id. */
  existingNumbers: Map<string, Set<string>>
  cleanEntryNumbers?: boolean
}

export interface PlannedFiscalYear {
  year: number
  start: CalendarDay
  end: CalendarDay
  /** Set when the fiscal year exists. */
  id?: string
}

export interface PlannedLine {
  lineNumber: number
  accountCode: string
  accountLabel: string
  auxiliaryAccountNumber: string | null
  auxiliaryAccountLabel: string | null
  description: string | null
  debitCents: number
  creditCents: number
  letteringCode: string | null
  letteringDay: CalendarDay | null
  currencyAmountCents: number | null
  currencyCode: string | null
}

export interface PlannedEntry {
  label: string
  firstLine: number
  fiscalYear: number
  journalCode: string
  journalLabel: string
  entryNumber: string
  day: CalendarDay
  reference: string | null
  pieceDay: CalendarDay | null
  validDay: CalendarDay
  description: string | null
  lines: PlannedLine[]
}

export interface FecImportPlan {
  fiscalYears: PlannedFiscalYear[]
  entries: PlannedEntry[]
  refused: RefusedFecEntry[]
  warnings: string[]
  /** Journal code -> label (first JournalLib met). */
  journals: Map<string, string>
  /** Fiscal year -> account code -> label (first CompteLib met). */
  accounts: Map<number, Map<string, string>>
}

const text = (value: string | undefined | null): string | null => {
  const trimmed = (value ?? '').trim()
  return trimmed ? trimmed : null
}

function isoOf(y: number, m: number, d: number): CalendarDay {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function closingDayOf(year: number, month: number, day: number): CalendarDay {
  return isoOf(year, month, Math.min(day, lastDayOfMonth(year, month)))
}

/**
 * Standard fiscal year containing a day, from the company closing date. The
 * year number is the closing year (01/10/2024 to 30/09/2025 is 2025).
 */
export function standardFiscalYear(
  day: CalendarDay,
  closingMonth: number,
  closingDay: number,
  foundationDay: CalendarDay | null = null,
): PlannedFiscalYear {
  const year = Number(day.slice(0, 4))
  const closingThisYear = closingDayOf(year, closingMonth, closingDay)
  const key = day <= closingThisYear ? year : year + 1
  const end = closingDayOf(key, closingMonth, closingDay)
  let start = addIsoDays(closingDayOf(key - 1, closingMonth, closingDay), 1)
  if (foundationDay && foundationDay > start && foundationDay <= end) start = foundationDay
  return { year: key, start, end }
}

/**
 * "001" -> "1", "OD-007" -> "OD-7": the last run of digits loses its leading
 * zeros. One backward scan, linear in the length: the former regex
 * /(\d+)(?!.*\d)/ was quadratic on a crafted EcritureNum such as "1a" repeated
 * (KLEDG-SEC-004). Zeros are stripped as text, so a long run keeps its digits
 * instead of turning into a float ("1e+21").
 */
export function cleanEntryNumber(entryNumber: string): string {
  const trimmed = entryNumber.trim()
  let end = trimmed.length
  while (end > 0 && !isAsciiDigit(trimmed.charCodeAt(end - 1))) end--
  if (end === 0) return trimmed
  let start = end
  while (start > 0 && isAsciiDigit(trimmed.charCodeAt(start - 1))) start--
  let firstSignificant = start
  while (firstSignificant < end - 1 && trimmed.charCodeAt(firstSignificant) === 48) firstSignificant++
  return trimmed.slice(0, start) + trimmed.slice(firstSignificant, end) + trimmed.slice(end)
}

const isAsciiDigit = (code: number) => code >= 48 && code <= 57

/** Whether the first three characters of an account number are digits (Lpf_a47_a_1.ligne of @kledg/law, information 5). */
function accountStartsWithDigits(asOf: CalendarDay, accountCode: string): boolean {
  if (!textInForce(Lpf_a47_a_1, asOf)) return true
  const read = { dateAppreciationIn: date(asOf), regimeIn: FEC_REGIME, presentationIn: fecPresentation() }
  const check = Lpf_a47_a_1.ligne({ ...read, ...fecLineZones(Lpf_a47_a_1.champs(read), ['', '', '', '', accountCode]) })
  return !check.erreurs.some((e) => e.nature.tag === 'CompteHorsPlan')
}

/**
 * Warnings on the numbering of the entries of each fiscal year of the file
 * (Lpf_a47_a_1.ecritures of @kledg/law, LPF art. A47 A-1): gaps in the sequence and
 * opening entries that do not carry the first numbers. The file keeps its
 * numbers (they are the history of the books): they are reported, not changed.
 */
function numberingWarnings(entries: PlannedEntry[], fiscalYears: Map<number, PlannedFiscalYear>, perJournalYears: Set<number>): string[] {
  const warnings: string[] = []
  const groups = new Map<string, PlannedEntry[]>()
  for (const e of entries) {
    const key = perJournalYears.has(e.fiscalYear) ? `${e.fiscalYear}\u0000${e.journalCode}` : `${e.fiscalYear}\u0000`
    const list = groups.get(key) ?? []
    list.push(e)
    groups.set(key, list)
  }
  for (const [key, list] of groups) {
    const [year, journal] = key.split('\u0000')
    const fy = fiscalYears.get(Number(year))
    if (!fy) continue
    const numbered = list.map((e) => ({ e, seq: sequentialPartOf(e.entryNumber) }))
    if (numbered.some((x) => x.seq === null)) continue
    const scope = journal ? ` (journal ${journal})` : ''
    if (!textInForce(Lpf_a47_a_1, fy.end)) continue
    const order = Lpf_a47_a_1.ecritures({
      dateAppreciationIn: date(fy.end),
      ecrituresIn: fecEcritures(
        numbered.map(({ e, seq }) => ({
          number: seq as number,
          validatedOn: e.validDay,
          opening: isOpeningJournal(e.journalCode),
          incomeExpenseClosing: e.journalCode.toUpperCase() === CLOSING_JOURNAL.code,
        })),
      ),
    })
    const check = { sequenceBreaks: order.rupturesDeSequence.map(Number), misnumberedOpenings: order.reprisesMalNumerotees.map(Number) }
    if (check.sequenceBreaks.length > 0) {
      const shown = check.sequenceBreaks.slice(0, 5).map((n) => `après le n° ${n}`).join(', ')
      warnings.push(`Exercice ${year}${scope}\u00a0: numérotation non continue (${shown}${check.sequenceBreaks.length > 5 ? '...' : ''})\u00a0; le FEC de l'exercice sera signalé non conforme (art. A47 A-1 du LPF, « séquence continue »).`)
    }
    if (check.misnumberedOpenings.length > 0) {
      warnings.push(`Exercice ${year}${scope}\u00a0: les à-nouveaux (n° ${check.misnumberedOpenings.join(', ')}) ne portent pas les premiers numéros (art. A47 A-1 du LPF, VII 3°).`)
    }
  }
  return warnings
}

interface Group {
  journalCode: string
  number: string
  fiscalYear: PlannedFiscalYear | null
  lines: ParsedFecLine[]
  invalidDate: string | null
}

export function planFecImport(lines: ParsedFecLine[], ctx: PlanContext): FecImportPlan {
  const refused: RefusedFecEntry[] = []
  const warnings: string[] = []
  const journals = new Map<string, string>()
  const accounts = new Map<number, Map<string, string>>()
  const fiscalYears = new Map<number, PlannedFiscalYear & { isClosed?: boolean }>()
  const existingByYear = new Map(ctx.fiscalYears.map((fy) => [fy.year, fy]))

  const fiscalYearOf = (day: CalendarDay): (PlannedFiscalYear & { isClosed?: boolean }) | { conflict: string } => {
    const existing = ctx.fiscalYears.find((fy) => {
      const { start, end } = fiscalYearDays(fy)
      return isDayWithin(day, start, end)
    })
    if (existing) {
      const { start, end } = fiscalYearDays(existing)
      return { year: existing.year, start, end, id: existing.id, isClosed: isFiscalYearClosed(existing) }
    }
    const planned = standardFiscalYear(day, ctx.closingMonth, ctx.closingDay, ctx.foundationDay)
    const sameYear = existingByYear.get(planned.year)
    if (sameYear) {
      const { start, end } = fiscalYearDays(sameYear)
      return {
        conflict: `le ${formatIsoDateFr(day)} n'appartient à aucun exercice : l'exercice ${planned.year} existe déjà, du ${formatIsoDateFr(start)} au ${formatIsoDateFr(end)}`,
      }
    }
    // A new fiscal year must not overlap an existing one
    for (const fy of ctx.fiscalYears) {
      const { start, end } = fiscalYearDays(fy)
      if (start <= planned.end && end >= planned.start) {
        if (end < day && end >= planned.start) planned.start = addIsoDays(end, 1)
        if (start > day && start <= planned.end) {
          planned.end = addIsoDays(start, -1)
        }
      }
    }
    return planned
  }

  // 1. Group lines into entries (journal, number, fiscal year)
  const groups = new Map<string, Group>()
  for (const line of lines) {
    const journalCode = line.JournalCode.trim()
    const number = ctx.cleanEntryNumbers ? cleanEntryNumber(line.EcritureNum) : line.EcritureNum.trim()
    const day = parseFecDay(line.EcritureDate)
    let fiscalYear: PlannedFiscalYear | null = null
    let invalidDate: string | null = null
    let yearKey = 'invalid'
    if (!day) {
      invalidDate = `date d'écriture « ${line.EcritureDate} » invalide (format AAAAMMJJ attendu)`
    } else {
      const found = fiscalYearOf(day)
      if ('conflict' in found) {
        invalidDate = found.conflict
        yearKey = `conflict:${day}`
      } else {
        const known = fiscalYears.get(found.year)
        fiscalYear = known ?? found
        if (!known) {
          if (fiscalYears.size >= MAX_FEC_FISCAL_YEARS) {
            throw new ValidationError(
              `Fichier FEC sur plus de ${MAX_FEC_FISCAL_YEARS} exercices\u00a0: vérifiez les dates d'écriture (EcritureDate) ou découpez le fichier par exercice.`,
            )
          }
          fiscalYears.set(found.year, found)
        }
        yearKey = String(found.year)
      }
    }
    const key = `${yearKey}\u0000${journalCode}\u0000${number}`
    let group = groups.get(key)
    if (!group) {
      group = { journalCode, number, fiscalYear, lines: [], invalidDate }
      groups.set(key, group)
    }
    group.lines.push(line)
    if (journalCode && !journals.has(journalCode)) journals.set(journalCode, text(line.JournalLib) ?? journalCode)
  }

  // 2. Per-journal numbering: a number used by two journals of a fiscal year
  // is kept unique by prefixing the journal code ("VT-12").
  const journalsByNumber = new Map<string, Set<string>>()
  for (const g of groups.values()) {
    if (!g.fiscalYear) continue
    const k = `${g.fiscalYear.year}\u0000${g.number}`
    const set = journalsByNumber.get(k) ?? new Set<string>()
    set.add(g.journalCode)
    journalsByNumber.set(k, set)
  }
  const perJournalYears = new Set<number>()
  for (const [k, set] of journalsByNumber) if (set.size > 1) perJournalYears.add(Number(k.split('\u0000')[0]))
  for (const year of [...perJournalYears].sort()) {
    warnings.push(
      `Exercice ${year} : numérotation par journal (un même numéro dans plusieurs journaux). Les numéros sont importés préfixés par le code journal (ex. « VT-12 »).`,
    )
  }

  // 3. Check each entry
  const entries: PlannedEntry[] = []
  const usedNumbers = new Map<number, Set<string>>()
  let zeroLines = 0
  for (const g of groups.values()) {
    // A loop, not Math.min(...lines): an entry may hold more lines than the call stack takes arguments
    let firstLine = g.lines[0].lineNumber
    for (const l of g.lines) if (l.lineNumber < firstLine) firstLine = l.lineNumber
    const label = `${g.journalCode || '(sans journal)'} n° ${g.number || '(sans numéro)'}`
    const refuse = (reason: string) => refused.push({ entry: label, line: firstLine, reason })

    if (!g.journalCode) { refuse('code journal (JournalCode) absent'); continue }
    if (!g.number) { refuse("numéro d'écriture (EcritureNum) absent"); continue }
    if (g.invalidDate || !g.fiscalYear) { refuse(g.invalidDate ?? 'date invalide'); continue }
    const fy = g.fiscalYear as PlannedFiscalYear & { isClosed?: boolean }
    if (fy.isClosed) { refuse(`l'exercice ${fy.year} est clôturé : aucune écriture ne peut y être importée`); continue }

    const entryNumber = perJournalYears.has(fy.year) ? `${g.journalCode}-${g.number}` : g.number
    const existing = fy.id ? ctx.existingNumbers.get(fy.id) : undefined
    if (existing?.has(entryNumber)) {
      refuse(`le n° ${entryNumber} existe déjà dans l'exercice ${fy.year} (fichier déjà importé ?)`)
      continue
    }
    const used = usedNumbers.get(fy.year) ?? new Set<string>()
    usedNumbers.set(fy.year, used)

    const problems: string[] = []
    const planned: PlannedLine[] = []
    for (const line of g.lines) {
      const rawDebit = parseFecAmount(line.Debit)
      const rawCredit = parseFecAmount(line.Credit)
      if (rawDebit === null) problems.push(`ligne ${line.lineNumber} : débit « ${line.Debit} » illisible`)
      if (rawCredit === null) problems.push(`ligne ${line.lineNumber} : crédit « ${line.Credit} » illisible`)
      if (rawDebit === null || rawCredit === null) continue
      // A negative amount moves to the other side: amounts are positive in the books (#146)
      const { debitCents: debit, creditCents: credit } = unsignedSides(rawDebit, rawCredit)
      const accountCode = line.CompteNum.trim()
      if (!accountCode) { problems.push(`ligne ${line.lineNumber} : numéro de compte (CompteNum) absent`); continue }
      // The first three characters of CompteNum are digits (LPF art. A47 A-1, VII 1°, information 5)
      if (!accountStartsWithDigits(fy.end, accountCode)) {
        problems.push(`ligne ${line.lineNumber} : numéro de compte « ${accountCode} » dont les trois premiers caractères ne sont pas des chiffres (art. A47 A-1 du LPF)`)
        continue
      }
      if (debit !== 0 && credit !== 0) {
        problems.push(`ligne ${line.lineNumber} : débit et crédit renseignés sur la même ligne`)
        continue
      }
      if (debit === 0 && credit === 0) { zeroLines++; continue }

      const letteringDay = text(line.DateLet) ? parseFecDay(line.DateLet) : null
      if (text(line.DateLet) && !letteringDay) warnings.push(`Ligne ${line.lineNumber} : DateLet « ${line.DateLet} » invalide, ignorée`)
      let currencyAmountCents: number | null = null
      if (text(line.Montantdevise)) {
        currencyAmountCents = parseFecAmount(line.Montantdevise)
        if (currencyAmountCents === null) warnings.push(`Ligne ${line.lineNumber} : Montantdevise « ${line.Montantdevise} » illisible, ignoré`)
      }
      planned.push({
        lineNumber: line.lineNumber,
        accountCode,
        accountLabel: text(line.CompteLib) ?? accountCode,
        auxiliaryAccountNumber: text(line.CompAuxNum),
        auxiliaryAccountLabel: text(line.CompAuxLib),
        description: text(line.EcritureLib),
        debitCents: debit,
        creditCents: credit,
        letteringCode: text(line.EcritureLet),
        letteringDay,
        currencyAmountCents,
        currencyCode: currencyAmountCents === null ? null : text(line.Idevise),
      })
    }
    if (problems.length > 0) { refuse(problems.join(' ; ')); continue }
    // Double entry: two lines at least with an amount, debits equal credits (Pcg_1031_1.ecriture, PCG art. 1031-1)
    const balance = entryBalance(planned)
    if (!balance.atLeastTwoLines) { refuse('moins de deux lignes avec un montant (partie double)'); continue }
    if (balance.tooLarge) { refuse(`montants trop élevés pour vérifier l'équilibre : débit ${centsToFecAmount(balance.totalDebitCents)}, crédit ${centsToFecAmount(balance.totalCreditCents)}`); continue }
    if (!balance.sidesEqual) {
      refuse(`écriture non équilibrée : débit ${centsToFecAmount(balance.totalDebitCents)}, crédit ${centsToFecAmount(balance.totalCreditCents)}`)
      continue
    }
    // The checks of an entry written in Kledg (lib/accounting/validator.ts), as for any validation
    const checked = validateAccountingEntry({
      date: new Date(`${parseFecDay(g.lines[0].EcritureDate)}T00:00:00Z`),
      lines: planned.map((l) => ({ accountId: l.accountCode, debit: l.debitCents / 100, credit: l.creditCents / 100 })),
    })
    if (!checked.valid) { refuse(checked.errors.join(' ; ')); continue }
    if (used.has(entryNumber)) { refuse(`n° ${entryNumber} en double dans l'exercice ${fy.year}`); continue }
    used.add(entryNumber)

    const first = g.lines[0]
    const day = parseFecDay(first.EcritureDate) as CalendarDay
    const dates = new Set(g.lines.map((l) => parseFecDay(l.EcritureDate)))
    if (dates.size > 1) warnings.push(`Écriture ${label} : plusieurs dates d'écriture, la première (${formatIsoDateFr(day)}) est retenue`)
    const references = new Set(g.lines.map((l) => text(l.PieceRef)).filter(Boolean))
    if (references.size > 1) warnings.push(`Écriture ${label} : plusieurs références de pièce, la première est retenue`)

    const pieceDay = text(first.PieceDate) ? parseFecDay(first.PieceDate) : null
    if (text(first.PieceDate) && !pieceDay) warnings.push(`Écriture ${label} : PieceDate « ${first.PieceDate} » invalide, date d'écriture retenue`)
    const validDay = text(first.ValidDate) ? parseFecDay(first.ValidDate) : null
    if (text(first.ValidDate) && !validDay) warnings.push(`Écriture ${label} : ValidDate « ${first.ValidDate} » invalide, date d'écriture retenue`)

    const yearAccounts = accounts.get(fy.year) ?? new Map<string, string>()
    accounts.set(fy.year, yearAccounts)
    for (const l of planned) if (!yearAccounts.has(l.accountCode)) yearAccounts.set(l.accountCode, l.accountLabel)

    entries.push({
      label,
      firstLine,
      fiscalYear: fy.year,
      journalCode: g.journalCode,
      journalLabel: journals.get(g.journalCode) ?? g.journalCode,
      entryNumber,
      day,
      reference: [...references][0] ?? null,
      pieceDay,
      validDay: validDay ?? day,
      description: text(first.EcritureLib),
      lines: planned,
    })
  }
  if (zeroLines > 0) warnings.push(`${plural(zeroLines, 'ligne')} sans montant (débit et crédit nuls) ${pluralWord(zeroLines, 'ignorée', 'ignorées')}`)

  refused.sort((a, b) => a.line - b.line)
  entries.sort((a, b) => a.firstLine - b.firstLine)
  warnings.push(...numberingWarnings(entries, fiscalYears, perJournalYears))
  // Fiscal years to create longer than twelve months: the interim inventory of L123-12 (GAPS 116)
  for (const fy of [...fiscalYears.values()].sort((a, b) => a.year - b.year)) {
    if (fy.id) continue
    const notice = fiscalYearInventoryNotice(fy.start, fy.end)
    if (notice) warnings.push(`Exercice ${fy.year}\u00a0: ${notice}`)
  }
  return {
    fiscalYears: [...fiscalYears.values()]
      .map(({ year, start, end, id }) => ({ year, start, end, ...(id ? { id } : {}) }))
      .sort((a, b) => a.year - b.year),
    entries,
    refused,
    warnings,
    journals,
    accounts,
  }
}
