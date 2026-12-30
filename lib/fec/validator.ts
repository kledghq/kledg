/**
 * Checks a FEC against LPF art. A47 A-1 (see lib/fec/format.ts). Used on
 * every Kledg export (tests and the export report) and usable on any FEC.
 *
 * The rules come from @kledg/law, read at the closing date of the fiscal year
 * (the file name's date, or the latest EcritureDate of the file):
 * - the header and the fields of a line (`Lpf_a47_a_1.enTete`, `Lpf_a47_a_1.ligne`:
 *   required zones, dates AAAAMMJJ, numbers with a decimal comma and possibly
 *   signed, three digits at the start of CompteNum, the "Sens" values), with
 *   "Debit" and "Credit" or "Montant" and "Sens" (VII 2°);
 * - the entries the file holds and their order (`Lpf_a47_a_1.ecritures`: no closing
 *   of the income and expense accounts, chronological order of validation, a
 *   continuous numbering, opening entries on the first numbers);
 * - one convention for "Sens" in the whole file, D/C or +1/-1
 *   (`Lpf_a47_a_1.conventionDeSens`, X);
 * - each entry balanced on two lines at least (`Pcg_1031_1.ecriture`, PCG art.
 *   1031-1, through lib/accounting/entry-balance.ts);
 * - the chronological recording of L123-12 (`Ccom_l123_12.chronologie`), a warning;
 * - the file name (`Lpf_a47_a_1.nomDuFichier`).
 *
 * Errors make the file non-compliant; warnings point at what an auditor
 * would question (numbering that cannot be checked, lines without amount...).
 */

import * as Ccom_l123_12 from '@kledg/law/Ccom_l123_12'
import * as Lpf_a47_a_1 from '@kledg/law/Lpf_a47_a_1'
import { date, optional, textInForce } from '@kledg/law/valeurs'
import { FEC_CRLF, FEC_REGIME, FEC_ZONE_SEPARATORS, fecEcritures, fecFieldName, fecFileNameOf, fecFields, fecHeaderNames, fecLineZones, fecNumberParts, fecPresentation, fecSens, isFecDate, type FecPresentation } from './law'
import { centsToFecAmount } from '@/lib/utils/money'
import { entryBalance } from '@/lib/accounting/entry-balance'
import { isProvisionalEntryNumber } from '@/lib/accounting/services/generate-next-entry-number.service'
import { CLOSING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { FEC_FILE_NAME, isOpeningJournal, type FecField } from './format'

export interface FecIssue {
  /** 1-based line of the file (the header is line 1), null for the whole file. */
  line: number | null
  field?: FecField | string
  message: string
}

export interface FecValidationReport {
  valid: boolean
  errors: FecIssue[]
  warnings: FecIssue[]
  stats: {
    records: number
    entries: number
    totalDebit: string
    totalCredit: string
    separator: 'tab' | 'pipe' | null
    /**
     * How the entry numbers read (see checkNumbering): one sequence for all
     * journals, one per journal, ambiguous (the file does not tell), or
     * unchecked (no number follows a counter).
     */
    numbering: FecNumbering
    /** The sequences found, one per shape of number. */
    sequences: FecSequence[]
    /** Entries whose number follows no counter ("TEST-T2" beside 1, 2, 3): their continuity is not checked. */
    references: number
  }
}

export type FecNumbering = 'global' | 'journal' | 'ambiguous' | 'unchecked'

export interface FecSequence {
  /** One number of the sequence, as in the file. */
  example: string
  reading: Exclude<FecNumbering, 'unchecked'>
  entries: number
  journals: string[]
}

export interface FecValidationOptions {
  /** File name to check against "SirenFECAAAAMMJJ". */
  fileName?: string
  /** Expected closing date (AAAAMMJJ) in the file name. */
  closingDate?: string
}

const MAX_ISSUES = 500

/** "20251231" -> "2025-12-31". */
const isoOfFecDate = (value: string) => `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`

/**
 * Cents of a FEC number (XII 2°, Lpf_a47_a_1.valeurNumerique of @kledg/law:
 * "1234,56", signed by its first or last character: "-3", "3-"); null when
 * it is not a FEC number or its value goes beyond the cent, which Kledg
 * cannot hold (a product limit, not the text's), or past a safe integer.
 * Read once the article is known in force on `asOf`.
 */
function fecCents(value: string, asOf: string): bigint | null {
  const parts = fecNumberParts(value)
  if (!parts) return null
  const c = optional(Lpf_a47_a_1.valeurNumerique({ dateAppreciationIn: date(asOf), ...parts }).montantAuCentime)
  return c !== null && c <= BigInt(Number.MAX_SAFE_INTEGER) && c >= -BigInt(Number.MAX_SAFE_INTEGER) ? c : null
}

/** Splits a FEC into records (CR, LF or CR/LF), dropping the trailing empty record. */
export function fecRows(content: string): string[] {
  const rows = content.replace(/^﻿/, '').split(/\r\n|\n|\r/)
  while (rows.length > 0 && rows[rows.length - 1] === '') rows.pop()
  return rows
}

/** The closing date the file is read at: given, else the file name's, else its latest EcritureDate. */
function closingDayOf(rows: string[], separator: string, options: FecValidationOptions): string | null {
  const given = options.closingDate ?? (options.fileName ? FEC_FILE_NAME.exec(options.fileName)?.[2] : undefined)
  if (given && isFecDate(given)) return isoOfFecDate(given)
  let latest: string | null = null
  for (let i = 1; i < rows.length; i++) {
    // EcritureDate is the fourth field in both presentations (VII 1° and 2°)
    const value = rows[i].split(separator)[3]?.trim() ?? ''
    if (isFecDate(value) && (latest === null || value > latest)) latest = value
  }
  return latest ? isoOfFecDate(latest) : null
}

/**
 * The zone separators of VI 1° c (a tab or "|", as
 * `Lpf_a47_a_1.separateurs` admits them), read on the closing date given, else
 * today: the closing date read from the lines needs the separator first.
 * None on a day @kledg/law holds no version of the article.
 */
function fecSeparators(options: FecValidationOptions): readonly string[] {
  const given = options.closingDate ?? (options.fileName ? FEC_FILE_NAME.exec(options.fileName)?.[2] : undefined)
  const asOf = given && isFecDate(given) ? isoOfFecDate(given) : new Date().toISOString().slice(0, 10)
  if (!textInForce(Lpf_a47_a_1, asOf)) return []
  const day = date(asOf)
  return FEC_ZONE_SEPARATORS.filter(([, zone]) => Lpf_a47_a_1.separateurs({ dateAppreciationIn: day, separateurDEnregistrementIn: FEC_CRLF, separateurDeZoneIn: zone }).zoneAdmise).map(([c]) => c)
}

const MALFORMED_DATE = (field: string, value: string) => `${field} « ${value} » : date attendue au format AAAAMMJJ`
const MALFORMED_NUMBER = (field: string, value: string) =>
  `${field} « ${value} » : montant attendu en mode décimal, virgule comme séparateur décimal, sans séparateur de milliers`

export function validateFec(content: string, options: FecValidationOptions = {}): FecValidationReport {
  const errors: FecIssue[] = []
  const warnings: FecIssue[] = []
  const error = (line: number | null, message: string, field?: FecField | string) => {
    if (errors.length < MAX_ISSUES) errors.push({ line, field, message })
  }
  const warn = (line: number | null, message: string, field?: FecField | string) => {
    if (warnings.length < MAX_ISSUES) warnings.push({ line, field, message })
  }
  const stats: FecValidationReport['stats'] = {
    records: 0,
    entries: 0,
    totalDebit: '0,00',
    totalCredit: '0,00',
    separator: null,
    numbering: 'unchecked',
    sequences: [],
    references: 0,
  }
  const done = (): FecValidationReport => ({ valid: errors.length === 0, errors, warnings, stats })

  if (content.startsWith('﻿')) warn(1, "Le fichier commence par une marque d'ordre des octets (BOM) UTF-8")
  const rows = fecRows(content)
  if (rows.length === 0) {
    error(null, 'Fichier vide')
    return done()
  }

  // Header: the field names, in order, separated by tabs or "|" (VI 1° c)
  const header = rows[0]
  const separator = fecSeparators(options).find((candidate) => header.includes(candidate)) ?? null
  stats.separator = separator === '\t' ? 'tab' : separator === '|' ? 'pipe' : null
  if (!separator) {
    const named = fecSeparators(options).map((c) => (c === '\t' ? 'tabulation' : `« ${c} »`))
    error(1, `Séparateur de zones absent\u00a0: ${named.join(' ou ')} obligatoire (art. A47 A-1)`)
    return done()
  }
  const names = header.split(separator).map((n) => n.trim())
  let asOf = closingDayOf(rows, separator, options)
  if (!asOf) {
    // Nothing gives the closing date (dates unreadable): the file is read under the text in force today
    asOf = new Date().toISOString().slice(0, 10)
    warn(null, "Date de clôture introuvable (nom du fichier absent, dates d'écriture illisibles)\u00a0: le fichier est vérifié selon le texte en vigueur aujourd'hui")
  }

  if (options.fileName !== undefined) {
    const m = FEC_FILE_NAME.exec(options.fileName)
    if (!m) {
      error(null, `Nom de fichier « ${options.fileName} » non conforme : attendu SirenFECAAAAMMJJ (ex. 123456789FEC20251231.txt)`)
    } else if (!isFecDate(m[2])) {
      error(null, `Nom de fichier : la date de clôture ${m[2]} n'est pas une date AAAAMMJJ valide`)
    } else if (options.closingDate && m[2] !== options.closingDate) {
      error(null, `Nom de fichier : la date ${m[2]} n'est pas la date de clôture de l'exercice (${options.closingDate})`)
    } else {
      // SirenFECAAAAMMJJ, the date Lpf_a47_a_1.nomDuFichier gives (IX)
      const closing = isoOfFecDate(m[2])
      const expected = textInForce(Lpf_a47_a_1, closing) ? fecFileNameOf(m[1], Lpf_a47_a_1.nomDuFichier({ dateAppreciationIn: date(closing) })) : null
      if (expected !== null && !options.fileName.startsWith(expected)) {
        error(null, `Nom de fichier « ${options.fileName} » non conforme : attendu ${expected} (art. A47 A-1, IX)`)
      }
    }
  }

  // "Debit" and "Credit", or "Montant" and "Sens" (VII 2°)
  const presentation: FecPresentation = !names.includes('Debit') && names.includes('Montant') && names.includes('Sens') ? 'amountDirection' : 'debitCredit'
  if (!textInForce(Lpf_a47_a_1, asOf)) {
    error(null, `Kledg ne connaît pas la version de l'article A47 A-1 du LPF en vigueur le ${asOf.split('-').reverse().join('/')} : le fichier ne peut pas être vérifié`)
    return done()
  }
  const lawDay = date(asOf)
  const read = { dateAppreciationIn: lawDay, regimeIn: FEC_REGIME, presentationIn: fecPresentation(presentation) }
  const champs = Lpf_a47_a_1.champs(read)
  const spec = { fields: fecFields(champs) }
  const headerCheck = Lpf_a47_a_1.enTete({ ...read, nomsIn: fecHeaderNames(names) })
  if (!headerCheck.conforme || names.length < spec.fields.length) {
    const expected = spec.fields.map((f) => f.name)
    error(1, `En-tête non conforme : attendu les ${expected.length} zones ${expected.join(', ')} dans cet ordre, trouvé ${names.join(', ')}`)
    return done()
  }
  if (rows.length < 2) warn(null, 'Aucune écriture dans le fichier')
  const rankOf = (name: string) => names.indexOf(name)
  const at = (values: string[], name: string) => {
    const i = rankOf(name)
    return i < 0 ? '' : (values[i] ?? '').trim()
  }

  interface EntryAcc {
    firstLine: number
    journal: string
    number: string
    date: string
    validDate: string
    dates: Set<string>
    lines: Array<{ debitCents: number; creditCents: number }>
  }
  const entries = new Map<string, EntryAcc>()
  const order: EntryAcc[] = []
  let totalDebit = BigInt(0)
  let totalCredit = BigInt(0)
  const directions: string[] = []

  for (let i = 1; i < rows.length; i++) {
    const lineNo = i + 1
    const values = rows[i].split(separator)
    if (values.length !== names.length) {
      error(lineNo, `${values.length} zones au lieu de ${names.length} (séparateur dans un libellé ?)`)
      continue
    }
    stats.records++

    const lineErrors = Lpf_a47_a_1.ligne({ ...read, ...fecLineZones(champs, values) }).erreurs.map((e) => ({ rank: Number(e.rang), field: fecFieldName(e.champ), kind: e.nature.tag }))
    {
      for (const e of lineErrors) {
        const value = (values[e.rank - 1] ?? '').trim()
        const type = spec.fields[e.rank - 1]?.type
        if (e.kind === 'ZoneManquante' || e.kind === 'ZoneABlanc') error(lineNo, `Zone ${e.field} obligatoire non renseignée`, e.field)
        else if (e.kind === 'ValeurMalFormee') error(lineNo, type === 'date' ? MALFORMED_DATE(e.field, value) : MALFORMED_NUMBER(e.field, value), e.field)
        else if (e.kind === 'CompteHorsPlan') {
          error(lineNo, `CompteNum « ${value} » : les trois premiers caractères du numéro de compte sont des chiffres (art. A47 A-1, VII 1°)`, e.field)
        } else error(lineNo, `Sens « ${value} » : D, C, +1 ou -1 attendu (art. A47 A-1, X)`, e.field)
      }
    }

    // Zones filled together (VII 1°, informations 7-8, 14-15, 17-18: @kledg/law Lpf_a47_a_1.zonesLiees)
    const filled = (field: string) => at(values, field) !== ''
    const paired = Lpf_a47_a_1.zonesLiees({
      dateAppreciationIn: lawDay,
      zonesIn: {
        compAuxNum: filled('CompAuxNum'),
        compAuxLib: filled('CompAuxLib'),
        ecritureLet: filled('EcritureLet'),
        dateLet: filled('DateLet'),
        montantdevise: filled('Montantdevise'),
        idevise: filled('Idevise'),
      },
    })
    {
      const unpaired = new Set(paired.zonesSeules.map(fecFieldName))
      if (unpaired.has('DateLet')) warn(lineNo, 'DateLet renseignée sans EcritureLet', 'DateLet')
      if (unpaired.has('EcritureLet')) warn(lineNo, 'EcritureLet renseignée sans DateLet', 'EcritureLet')
      if (unpaired.has('CompAuxNum') || unpaired.has('CompAuxLib')) warn(lineNo, 'CompAuxNum et CompAuxLib doivent être renseignés ensemble', 'CompAuxNum')
      if (unpaired.has('Montantdevise')) warn(lineNo, 'Montantdevise renseigné sans Idevise', 'Idevise')
      if (unpaired.has('Idevise')) warn(lineNo, 'Idevise renseignée sans Montantdevise', 'Montantdevise')
    }

    // Amounts: signed numbers are allowed (XII 2°); Kledg reads them to the cent
    let debit: bigint | null = null
    let credit: bigint | null = null
    const amountFields = presentation === 'debitCredit' ? (['Debit', 'Credit'] as const) : (['Montant'] as const)
    let readable = true
    for (const field of amountFields) {
      const value = at(values, field)
      if (value === '') continue
      const cents = fecCents(value, asOf)
      if (cents === null) {
        readable = false
        if (!lineErrors.some((e) => e.field === field)) {
          error(lineNo, `${field} « ${value} » : montant au centime d'euro attendu (deux décimales au plus)`, field)
        }
        continue
      }
      if (field === 'Credit') credit = cents
      else debit = cents
    }
    if (presentation === 'amountDirection' && readable && debit !== null) {
      const sens = at(values, 'Sens')
      directions.push(sens)
      // The side of the Sens value (X): D or +1 debit, C or -1 credit (Lpf_a47_a_1.sensDuMontant)
      const cote = optional(Lpf_a47_a_1.sensDuMontant({ dateAppreciationIn: lawDay, valeurIn: fecSens(sens.trim()) }).cote)
      const side = cote === null ? null : cote.tag === 'AuDebit' ? 'debit' : 'credit'
      if (side === 'credit') {
        credit = debit
        debit = BigInt(0)
      } else if (side === 'debit') {
        credit = BigInt(0)
      } else {
        debit = null
      }
    }
    if (debit !== null && credit !== null) {
      if (debit !== BigInt(0) && credit !== BigInt(0)) {
        error(lineNo, 'Débit et crédit renseignés sur la même ligne : une ligne est soit au débit, soit au crédit')
      } else if (debit === BigInt(0) && credit === BigInt(0)) {
        warn(lineNo, 'Ligne sans montant (débit et crédit nuls)')
      }
    }

    const journal = at(values, 'JournalCode')
    const number = at(values, 'EcritureNum')
    const key = `${journal}\u0000${number}`
    let entry = entries.get(key)
    if (!entry) {
      entry = {
        firstLine: lineNo,
        journal,
        number,
        date: at(values, 'EcritureDate'),
        validDate: at(values, 'ValidDate'),
        dates: new Set(),
        lines: [],
      }
      entries.set(key, entry)
      order.push(entry)
    }
    entry.dates.add(at(values, 'EcritureDate'))
    entry.lines.push({ debitCents: Number(debit ?? BigInt(0)), creditCents: Number(credit ?? BigInt(0)) })
    totalDebit += debit ?? BigInt(0)
    totalCredit += credit ?? BigInt(0)
  }

  stats.entries = entries.size
  stats.totalDebit = centsToFecAmount(totalDebit)
  stats.totalCredit = centsToFecAmount(totalCredit)

  // One convention for the "Sens" of the whole file: D and C, or +1 and -1 (X)
  if (directions.length > 0) {
    const convention = Lpf_a47_a_1.conventionDeSens({ dateAppreciationIn: lawDay, valeursIn: directions.map((v) => fecSens(v.trim())) })
    if (!convention.conforme && convention.lettres && convention.chiffres) {
      error(null, 'Sens : le fichier mêle D/C et +1/-1, une seule de ces deux conventions est admise (art. A47 A-1, X)', 'Sens')
    }
  }

  for (const entry of order) {
    const name = `Écriture ${entry.journal} n° ${entry.number}`
    // Double entry: debits equal credits, on two lines at least (PCG art. 1031-1)
    const balance = entryBalance(entry.lines)
    if (balance.tooLarge) {
      error(entry.firstLine, `${name} : montants trop élevés pour vérifier l'équilibre (débit ${centsToFecAmount(balance.totalDebitCents)}, crédit ${centsToFecAmount(balance.totalCreditCents)})`)
    } else if (!balance.sidesEqual) {
      error(
        entry.firstLine,
        `${name} non équilibrée : débit ${centsToFecAmount(balance.totalDebitCents)}, crédit ${centsToFecAmount(balance.totalCreditCents)}`,
      )
    }
    if (!balance.atLeastTwoLines) error(entry.firstLine, `${name} : une seule ligne (partie double)`)
    if (entry.dates.size > 1) error(entry.firstLine, `${name} : plusieurs dates d'écriture (${[...entry.dates].join(', ')})`)
  }
  // The file adds up its entries: its debits equal its credits too (PCG art. 1031-1), compared in BigInt so that totals
  // above 2^53 cents are compared exactly
  if (totalDebit !== totalCredit) {
    error(null, `Fichier non équilibré : total débit ${stats.totalDebit}, total crédit ${stats.totalCredit}`)
  }

  // Opening entries (à-nouveaux) first (BOI-CF-IOR-60-40-20 § 100)
  const firstOther = order.findIndex((e) => !isOpeningJournal(e.journal))
  const lateOpening = firstOther >= 0 ? order.slice(firstOther).find((e) => isOpeningJournal(e.journal)) : undefined
  if (lateOpening) {
    warn(lateOpening.firstLine, `Écriture d'à-nouveaux ${lateOpening.journal} n° ${lateOpening.number} après d'autres écritures : les à-nouveaux sont en principe les premières écritures`)
  }

  const groups = checkNumbering(asOf, order, stats, error, warn)
  checkChronology(asOf, order, groups, error, warn)
  return done()
}

interface NumberedEntry {
  journal: string
  number: string
  firstLine: number
  /** EcritureDate of the first record of the entry. */
  date: string
  /** ValidDate of the first record of the entry. */
  validDate: string
}

interface CounterMember {
  entry: NumberedEntry
  seq: number
}

/** The counter of an entry number: its last group of digits, and the shape of the rest. */
export interface EntryCounter {
  /** The number with its counter as "#" and a leading journal code left out ("#", "2025-#", "TEST-T#"). */
  pattern: string
  seq: number
}

/** Longer groups of digits are not counters (timestamps, "TR-1732000000000"). */
const MAX_COUNTER_DIGITS = 9

/**
 * The counter of an entry number, or null when it has none (no digits, a
 * provisional draft number, a timestamp). A leading journal code is left out
 * of the pattern ("VT-12" in journal VT reads "#", 12): "VT-12" and "AC-12"
 * may then be one counter per journal, and "OD-42", "VT-43" one counter for
 * all journals, as Kledg numbered them.
 */
export function entryCounterOf(journal: string, entryNumber: string): EntryCounter | null {
  const value = entryNumber.trim()
  if (isProvisionalEntryNumber(value)) return null
  const m = /^(.*?)(\d+)(\D*)$/.exec(value)
  if (!m) return null
  const digits = m[2].replace(/^0+(?=\d)/, '')
  if (digits.length > MAX_COUNTER_DIGITS) return null
  let prefix = m[1]
  const code = journal.trim().toUpperCase()
  const rest = prefix.slice(code.length)
  if (code !== '' && prefix.toUpperCase().startsWith(code) && !/^[A-Za-z]/.test(rest)) prefix = rest.replace(/^[-_/. ]/, '')
  return { pattern: `${prefix}#${m[3]}`, seq: Number(digits) }
}

/** The pairs of consecutive numbers with numbers missing between them. */
function gapsOf(seqs: number[]): Array<[number, number]> {
  const sorted = [...new Set(seqs)].sort((a, b) => a - b)
  const gaps: Array<[number, number]> = []
  for (let k = 1; k < sorted.length; k++) if (sorted[k] !== sorted[k - 1] + 1) gaps.push([sorted[k - 1], sorted[k]])
  return gaps
}

/** Numbers given to more than one entry, with those entries. */
function duplicatesOf(members: CounterMember[]): Map<number, CounterMember[]> {
  const bySeq = new Map<number, CounterMember[]>()
  for (const m of members) {
    const list = bySeq.get(m.seq)
    if (list) list.push(m)
    else bySeq.set(m.seq, [m])
  }
  return new Map([...bySeq].filter(([, list]) => list.length > 1))
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const k = key(item)
    const list = map.get(k)
    if (list) list.push(item)
    else map.set(k, [item])
  }
  return map
}

const entryName = (e: NumberedEntry) => `${e.journal} n° ${e.number}`
const listed = (items: string[], max = 5) => (items.length > max ? `${items.slice(0, max).join(', ')}, etc.` : items.join(', '))
const between = (gaps: Array<[number, number]>) => listed(gaps.map(([a, b]) => `entre ${a} et ${b}`))
const dayOf = (fecDate: string) => `${fecDate.slice(6, 8)}/${fecDate.slice(4, 6)}/${fecDate.slice(0, 4)}`

/** A run of numbers that must follow each other in time: a whole sequence, or the part of one journal. */
export type CounterGroup = CounterMember[]

/**
 * EcritureNum: "le numéro sur une séquence continue de l'écriture comptable"
 * (A47 A-1), numbering "croissante dans le temps et [sans] rupture", either
 * one sequence for all journals or one per journal (BOI-CF-IOR-60-40-20
 * § 100). The file says neither which one applies nor which part of a
 * number is the counter, so:
 *
 * - The counter is the last group of digits; numbers of the same shape
 *   ("#", "2025-#", a leading journal code left out) form one sequence. A
 *   shape used by a single entry beside a sequence is a reference, not a
 *   counter ("TEST-T2" beside 1, 2, 3): it is reported as unchecked, never
 *   read as number 2 of the sequence.
 * - A sequence is read as one counter for all journals when no number
 *   repeats across journals, as one counter per journal when the same number
 *   appears in several journals; when both readings explain the numbers
 *   equally, or the per-journal reading is the only continuous one without
 *   any shared number to confirm it (each side of every gap in a journal
 *   with entries of its own), the sequence is reported as ambiguous rather
 *   than as gaps.
 *
 * Returns the groups whose numbers must grow with the validation date.
 */
function checkNumbering(
  asOf: string,
  order: NumberedEntry[],
  stats: FecValidationReport['stats'],
  error: (line: number | null, message: string) => void,
  warn: (line: number | null, message: string) => void,
): CounterGroup[] {
  if (order.length === 0) return []
  const outside: NumberedEntry[] = []
  const counted: Array<CounterMember & { pattern: string }> = []
  for (const entry of order) {
    const counter = entryCounterOf(entry.journal, entry.number)
    if (counter) counted.push({ entry, ...counter })
    else outside.push(entry)
  }
  const families = [...groupBy(counted, (m) => m.pattern).values()]
  const sequences = families.length === 1 ? families : families.filter((f) => f.length > 1)
  for (const family of families) if (!sequences.includes(family)) outside.push(family[0].entry)
  outside.sort((a, b) => a.firstLine - b.firstLine)

  if (outside.length === 1) {
    warn(
      outside[0].firstLine,
      `Numéro d'écriture ${entryName(outside[0])} hors séquence : il ne suit aucun compteur du fichier, sa continuité n'a pas pu être vérifiée`,
    )
  } else if (outside.length > 1) {
    warn(
      null,
      `${outside.length} numéros d'écriture hors séquence (${listed(outside.map(entryName))}) : ils ne suivent aucun compteur du fichier, leur continuité n'a pas pu être vérifiée`,
    )
  }
  stats.references = outside.length
  if (sequences.length === 0) return []

  const groups: CounterGroup[] = []
  const readings = new Set<FecNumbering>()
  for (const family of sequences) {
    const members: CounterMember[] = family.map(({ entry, seq }) => ({ entry, seq }))
    const scope = sequences.length > 1 ? ` des numéros du type « ${members[0].entry.number} »` : ''
    const byJournal = groupBy(members, (m) => m.entry.journal)
    const duplicates = duplicatesOf(members)
    const collision = [...duplicates.values()].some((list) => new Set(list.map((m) => m.entry.journal)).size > 1)
    const globalGaps = gapsOf(members.map((m) => m.seq))
    const perJournal = [...byJournal].map(([journal, list]) => ({
      journal,
      list,
      gaps: gapsOf(list.map((m) => m.seq)),
      duplicates: duplicatesOf(list),
    }))
    const globalCount = duplicates.size + globalGaps.length
    const journalCount = perJournal.reduce((n, j) => n + j.gaps.length + j.duplicates.size, 0)

    // Without a shared number, only journals with runs of their own (two entries or more on each side of every gap) hint at counters per journal
    const journalOf = new Map(members.map((m) => [m.seq, m.entry.journal]))
    const ownRuns = globalGaps.every((gap) => gap.every((seq) => (byJournal.get(journalOf.get(seq) ?? '')?.length ?? 0) > 1))
    let reading: 'global' | 'journal' | 'ambiguous'
    if (!collision) reading = globalCount === 0 || journalCount > 0 || !ownRuns ? 'global' : 'ambiguous'
    else reading = journalCount < globalCount ? 'journal' : globalCount < journalCount ? 'global' : 'ambiguous'
    readings.add(reading)
    stats.sequences.push({ example: members[0].entry.number, reading, entries: members.length, journals: [...byJournal.keys()] })

    const repeated = (dups: Map<number, CounterMember[]>) =>
      [...dups].map(([seq, list]) => `le n° ${seq} (${list.map((m) => entryName(m.entry)).join(', ')})`)
    // The breaks and the opening entries of each counter are decided by Lpf_a47_a_1.ecritures of @kledg/law
    const report = (counter: CounterMember[], name: string) => {
      const breaks = counterBreaks(asOf, counter)
      if (!breaks) return
      for (const [a, b] of breaks.gaps) error(null, `Numérotation${name} non continue : rupture entre ${a} et ${b}`)
      for (const text of repeated(breaks.duplicates)) error(null, `Numérotation${name} : ${text} est attribué à plusieurs écritures`)
      for (const e of breaks.openings) {
        error(e.firstLine, `Écriture d'à-nouveaux ${entryName(e)} : les à-nouveaux portent les premiers numéros du fichier (art. A47 A-1, VII 3°)`)
      }
    }
    if (reading === 'global') {
      report(members, scope)
      groups.push(members)
    } else if (reading === 'journal') {
      for (const j of perJournal) report(j.list, ` du journal ${j.journal}${scope}`)
      groups.push(...perJournal.map((j) => j.list))
    } else if (!collision) {
      warn(
        null,
        `Numérotation${scope} ambiguë : continue dans chaque journal (${listed([...byJournal.keys()])}), elle présente des ruptures si elle est commune à tous les journaux (${between(globalGaps)}). Aucun numéro n'étant repris d'un journal à l'autre, le fichier ne dit pas laquelle s'applique : justifiez le mode de numérotation retenu.`,
      )
      groups.push(...perJournal.map((j) => j.list))
    } else {
      const asOne = [...repeated(duplicates).map((t) => `${t} attribué plusieurs fois`), ...(globalGaps.length > 0 ? [`des ruptures ${between(globalGaps)}`] : [])]
      const asJournals = perJournal
        .filter((j) => j.gaps.length > 0 || j.duplicates.size > 0)
        .map((j) => `${j.journal} : ${listed([...j.gaps.map(([a, b]) => `rupture entre ${a} et ${b}`), ...repeated(j.duplicates).map((t) => `${t} attribué plusieurs fois`)])}`)
      error(
        null,
        `Numérotation${scope} ambiguë et non continue : commune à tous les journaux, elle présente ${listed(asOne)} ; propre à chaque journal, elle présente ${listed(asJournals)}. Vérifiez les numéros de ces écritures.`,
      )
      groups.push(...perJournal.map((j) => j.list))
    }
  }
  stats.numbering = readings.has('ambiguous') ? 'ambiguous' : readings.has('journal') ? 'journal' : 'global'
  return groups
}

/**
 * The breaks of one counter by Lpf_a47_a_1.ecritures of @kledg/law ("séquence
 * continue", information 3; opening entries on the first numbers, VII 3°):
 * the numbers missing, the numbers given twice and the opening entries that
 * do not carry the first numbers. Null when the law has no rule on the day.
 */
function counterBreaks(
  asOf: string,
  members: CounterMember[],
): { gaps: Array<[number, number]>; duplicates: Map<number, CounterMember[]>; openings: NumberedEntry[] } | null {
  if (!textInForce(Lpf_a47_a_1, asOf)) return null
  const check = Lpf_a47_a_1.ecritures({
    dateAppreciationIn: date(asOf),
    ecrituresIn: fecEcritures(
      members.map((m) => ({
        number: m.seq,
        validatedOn: isFecDate(m.entry.validDate) ? isoOfFecDate(m.entry.validDate) : asOf,
        opening: isOpeningJournal(m.entry.journal),
      })),
    ),
  })
  const sorted = [...new Set(members.map((m) => m.seq))].sort((a, b) => a - b)
  const repeated = duplicatesOf(members)
  const gaps: Array<[number, number]> = []
  const duplicates = new Map<number, CounterMember[]>()
  for (const n of new Set(check.rupturesDeSequence.map(Number))) {
    const list = repeated.get(n)
    if (list) duplicates.set(n, list)
    const next = sorted.find((seq) => seq > n)
    if (next !== undefined && next !== n + 1) gaps.push([n, next])
  }
  const misnumbered = new Set(check.reprisesMalNumerotees.map(Number))
  const openings = members.filter((m) => misnumbered.has(m.seq) && isOpeningJournal(m.entry.journal)).map((m) => m.entry)
  return { gaps, duplicates, openings }
}

/**
 * Validation chronology (ValidDate), checked apart from the numbering: the
 * file lists the entries in validation order (opening entries first, BOFiP
 * § 100) and, within a sequence, a later number is never validated before
 * an earlier one (numbering "croissante dans le temps", BOFiP § 100; "sans
 * rupture ni inversion", § 40). Opening entries are left aside: they may be
 * validated after the year has begun (BOFiP § 110).
 */
function checkChronology(
  asOf: string,
  order: NumberedEntry[],
  groups: CounterGroup[],
  error: (line: number | null, message: string) => void,
  warn: (line: number | null, message: string) => void,
): void {
  const dated = (e: NumberedEntry) => !isOpeningJournal(e.journal) && isFecDate(e.validDate)
  const placeOf = new Map<NumberedEntry, { group: number; seq: number }>()
  groups.forEach((group, g) => group.forEach((m) => placeOf.set(m.entry, { group: g, seq: m.seq })))

  // The entries the file must not hold and the order of validation, by Lpf_a47_a_1.ecritures of @kledg/law (VII 1°), on the
  // dated entries in file order (their positions stand for numbers: the numbering is checked counter by counter)
  const timeline = order.filter(dated)
  const check = textInForce(Lpf_a47_a_1, asOf)
    ? Lpf_a47_a_1.ecritures({
        dateAppreciationIn: date(asOf),
        ecrituresIn: fecEcritures(
          timeline.map((e, i) => ({
            number: i + 1,
            validatedOn: isoOfFecDate(e.validDate),
            incomeExpenseClosing: e.journal.trim().toUpperCase() === CLOSING_JOURNAL.code,
          })),
        ),
      })
    : null
  if (check) {
    for (const rank of check.exclues) {
      const e = timeline[Number(rank) - 1]
      error(e.firstLine, `Écriture ${entryName(e)} : écriture de solde des comptes de charges et de produits, hors du FEC (art. A47 A-1, VII 1°)`)
    }
  }
  const late = new Set(check ? check.horsOrdreDeValidation.map((rank) => timeline[Number(rank) - 1]) : [])

  let previous: NumberedEntry | null = null
  for (const entry of timeline) {
    if (previous && late.has(entry)) {
      warn(
        entry.firstLine,
        `Écriture ${entryName(entry)} (validée le ${dayOf(entry.validDate)}) classée après l'écriture ${entryName(previous)} (validée le ${dayOf(previous.validDate)}) : les écritures se suivent dans l'ordre de leur validation`,
      )
    } else if (previous && entry.validDate === previous.validDate) {
      const here = placeOf.get(entry)
      const before = placeOf.get(previous)
      if (here && before && here.group === before.group && here.seq < before.seq) {
        warn(
          entry.firstLine,
          `Écriture ${entryName(entry)} classée après l'écriture ${entryName(previous)}, validée le même jour : les écritures d'une même séquence se suivent dans l'ordre de leur numéro`,
        )
      }
    }
    previous = entry
  }

  for (const group of groups) {
    // Entries dated before the one numbered before them (C. com. L123-12, "enregistrés chronologiquement"), by @kledg/law
    const journals = new Set(group.map((m) => m.entry.journal))
    const scope = groups.length > 1 && journals.size === 1 ? ` du journal ${[...journals][0]}` : ''
    const byNumber = group.filter((m) => !isOpeningJournal(m.entry.journal) && isFecDate(m.entry.date)).sort((a, b) => a.seq - b.seq)
    const chronology = textInForce(Ccom_l123_12, asOf)
      ? Ccom_l123_12.chronologie({ dateAppreciationIn: date(asOf), datesIn: byNumber.map((m) => date(isoOfFecDate(m.entry.date))) })
      : null
    const outOfOrder = chronology ? chronology.ruptures.map((rank) => Number(rank) - 1) : []
    if (chronology && !chronology.chronologique) {
      const shown = outOfOrder.slice(0, 5).map((i) => `n° ${byNumber[i].entry.number}`)
      const more = outOfOrder.length > shown.length ? ` et ${outOfOrder.length - shown.length} autre(s)` : ''
      warn(
        null,
        `Numérotation${scope} : ${outOfOrder.length} écriture(s) datée(s) avant celle qui la précède (${shown.join(', ')}${more}) : les écritures sont enregistrées chronologiquement (Code de commerce, art. L123-12)`,
      )
    }

    const timeline = group.filter((m) => dated(m.entry)).sort((a, b) => a.seq - b.seq)
    for (let k = 1; k < timeline.length; k++) {
      const [earlier, later] = [timeline[k - 1].entry, timeline[k].entry]
      if (later.validDate < earlier.validDate) {
        warn(
          later.firstLine,
          `Numérotation non chronologique : l'écriture ${entryName(later)} a été validée le ${dayOf(later.validDate)}, avant l'écriture ${entryName(earlier)} (validée le ${dayOf(earlier.validDate)}) : les numéros croissent avec la date de validation`,
        )
      }
    }
  }
}
