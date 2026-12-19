/**
 * Checks a FEC against LPF art. A47 A-1 and BOI-CF-IOR-60-40-20 (see
 * lib/fec/format.ts for the rules and sources). Used on every Kledg export
 * (tests and the export report) and usable on any FEC.
 *
 * Errors make the file non-compliant; warnings point at what an auditor
 * would question (numbering that cannot be checked, lines without amount...).
 */

import { centsToFecAmount } from '@/lib/utils/money'
import { isProvisionalEntryNumber } from '@/lib/accounting/services/generate-next-entry-number.service'
import { FEC_FIELDS, FEC_FILE_NAME, FEC_REQUIRED_FIELDS, isOpeningJournal, type FecField, type FecRecord } from './format'

export interface FecIssue {
  /** 1-based line of the file (the header is line 1), null for the whole file. */
  line: number | null
  field?: FecField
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
const AMOUNT = /^-?\d+(,\d{1,2})?$/

function isFecDate(value: string): boolean {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(value)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (y < 1900 || mo < 1 || mo > 12 || d < 1) return false
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate()
}

/** Cents of a FEC amount ("1234,56", "-3", "0,5"). */
function fecCents(value: string): bigint {
  const negative = value.startsWith('-')
  const [integer, fraction = ''] = value.replace('-', '').split(',')
  const cents = BigInt(integer) * BigInt(100) + BigInt(fraction.padEnd(2, '0') || '0')
  return negative ? -cents : cents
}

/** Splits a FEC into records (CR, LF or CR/LF), dropping the trailing empty record. */
export function fecRows(content: string): string[] {
  const rows = content.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)
  while (rows.length > 0 && rows[rows.length - 1] === '') rows.pop()
  return rows
}

export function validateFec(content: string, options: FecValidationOptions = {}): FecValidationReport {
  const errors: FecIssue[] = []
  const warnings: FecIssue[] = []
  const error = (line: number | null, message: string, field?: FecField) => {
    if (errors.length < MAX_ISSUES) errors.push({ line, field, message })
  }
  const warn = (line: number | null, message: string, field?: FecField) => {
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

  if (options.fileName !== undefined) {
    const m = FEC_FILE_NAME.exec(options.fileName)
    if (!m) {
      error(null, `Nom de fichier « ${options.fileName} » non conforme : attendu SirenFECAAAAMMJJ (ex. 123456789FEC20251231.txt)`)
    } else if (!isFecDate(m[2])) {
      error(null, `Nom de fichier : la date de clôture ${m[2]} n'est pas une date AAAAMMJJ valide`)
    } else if (options.closingDate && m[2] !== options.closingDate) {
      error(null, `Nom de fichier : la date ${m[2]} n'est pas la date de clôture de l'exercice (${options.closingDate})`)
    }
  }

  if (content.startsWith('\uFEFF')) warn(1, "Le fichier commence par une marque d'ordre des octets (BOM) UTF-8")
  const rows = fecRows(content)
  if (rows.length === 0) {
    error(null, 'Fichier vide')
    return done()
  }

  // Header: the field names, in order, separated by tabs or "|"
  const header = rows[0]
  const separator = header.includes('\t') ? '\t' : header.includes('|') ? '|' : null
  stats.separator = separator === '\t' ? 'tab' : separator === '|' ? 'pipe' : null
  if (!separator) {
    error(1, "Séparateur de zones absent : tabulation ou « | » obligatoire (art. A47 A-1)")
    return done()
  }
  const names = header.split(separator).map((n) => n.trim())
  const headerOk = names.length === FEC_FIELDS.length && FEC_FIELDS.every((f, i) => names[i] === f)
  if (!headerOk) {
    error(1, `En-tête non conforme : attendu les 18 zones ${FEC_FIELDS.join(', ')} dans cet ordre, trouvé ${names.join(', ')}`)
    return done()
  }
  if (rows.length < 2) warn(null, 'Aucune écriture dans le fichier')

  interface EntryAcc {
    firstLine: number
    journal: string
    number: string
    date: string
    validDate: string
    dates: Set<string>
    debit: bigint
    credit: bigint
    lines: number
  }
  const entries = new Map<string, EntryAcc>()
  const order: EntryAcc[] = []
  let totalDebit = BigInt(0)
  let totalCredit = BigInt(0)

  for (let i = 1; i < rows.length; i++) {
    const lineNo = i + 1
    const values = rows[i].split(separator)
    if (values.length !== FEC_FIELDS.length) {
      error(lineNo, `${values.length} zones au lieu de 18 (séparateur dans un libellé ?)`)
      continue
    }
    stats.records++
    const record = Object.fromEntries(FEC_FIELDS.map((f, k) => [f, values[k]])) as FecRecord

    for (const field of FEC_REQUIRED_FIELDS) {
      if (record[field].trim() === '') error(lineNo, `Zone ${field} obligatoire non renseignée`, field)
    }
    for (const field of ['EcritureDate', 'PieceDate', 'ValidDate'] as const) {
      if (record[field] !== '' && !isFecDate(record[field])) {
        error(lineNo, `${field} « ${record[field]} » : date attendue au format AAAAMMJJ`, field)
      }
    }
    if (record.DateLet !== '' && !isFecDate(record.DateLet)) {
      error(lineNo, `DateLet « ${record.DateLet} » : date attendue au format AAAAMMJJ`, 'DateLet')
    }
    if (record.DateLet !== '' && record.EcritureLet === '') warn(lineNo, 'DateLet renseignée sans EcritureLet', 'DateLet')
    if (record.EcritureLet !== '' && record.DateLet === '') warn(lineNo, 'EcritureLet renseignée sans DateLet', 'EcritureLet')
    if ((record.CompAuxNum === '') !== (record.CompAuxLib === '')) {
      warn(lineNo, 'CompAuxNum et CompAuxLib doivent être renseignés ensemble', 'CompAuxNum')
    }

    let debit: bigint | null = null
    let credit: bigint | null = null
    for (const field of ['Debit', 'Credit'] as const) {
      const value = record[field]
      if (value === '') continue
      if (!AMOUNT.test(value)) {
        error(
          lineNo,
          `${field} « ${value} » : montant attendu en mode décimal, virgule comme séparateur décimal, sans séparateur de milliers`,
          field,
        )
        continue
      }
      if (field === 'Debit') debit = fecCents(value)
      else credit = fecCents(value)
    }
    if (record.Montantdevise !== '') {
      if (!AMOUNT.test(record.Montantdevise)) {
        error(lineNo, `Montantdevise « ${record.Montantdevise} » : montant décimal à virgule attendu`, 'Montantdevise')
      }
      if (record.Idevise.trim() === '') warn(lineNo, 'Montantdevise renseigné sans Idevise', 'Idevise')
    }
    if (debit !== null && credit !== null) {
      if (debit < BigInt(0) || credit < BigInt(0)) {
        error(lineNo, 'Montant négatif : les montants sont positifs, le sens (débit ou crédit) porte le signe')
      } else if (debit !== BigInt(0) && credit !== BigInt(0)) {
        error(lineNo, 'Débit et crédit renseignés sur la même ligne : une ligne est soit au débit, soit au crédit')
      } else if (debit === BigInt(0) && credit === BigInt(0)) {
        warn(lineNo, 'Ligne sans montant (débit et crédit nuls)')
      }
    }

    const key = `${record.JournalCode}\u0000${record.EcritureNum}`
    let entry = entries.get(key)
    if (!entry) {
      entry = {
        firstLine: lineNo,
        journal: record.JournalCode,
        number: record.EcritureNum,
        date: record.EcritureDate,
        validDate: record.ValidDate,
        dates: new Set(),
        debit: BigInt(0),
        credit: BigInt(0),
        lines: 0,
      }
      entries.set(key, entry)
      order.push(entry)
    }
    entry.dates.add(record.EcritureDate)
    entry.lines++
    entry.debit += debit ?? BigInt(0)
    entry.credit += credit ?? BigInt(0)
    totalDebit += debit ?? BigInt(0)
    totalCredit += credit ?? BigInt(0)
  }

  stats.entries = entries.size
  stats.totalDebit = centsToFecAmount(totalDebit)
  stats.totalCredit = centsToFecAmount(totalCredit)

  for (const entry of order) {
    const name = `Écriture ${entry.journal} n° ${entry.number}`
    if (entry.debit !== entry.credit) {
      error(
        entry.firstLine,
        `${name} non équilibrée : débit ${centsToFecAmount(entry.debit)}, crédit ${centsToFecAmount(entry.credit)}`,
      )
    }
    if (entry.lines < 2) error(entry.firstLine, `${name} : une seule ligne (partie double)`)
    if (entry.dates.size > 1) error(entry.firstLine, `${name} : plusieurs dates d'écriture (${[...entry.dates].join(', ')})`)
  }
  if (totalDebit !== totalCredit) {
    error(null, `Fichier non équilibré : total débit ${stats.totalDebit}, total crédit ${stats.totalCredit}`)
  }

  // Opening entries (à-nouveaux) first (BOI-CF-IOR-60-40-20 § 100)
  const firstOther = order.findIndex((e) => !isOpeningJournal(e.journal))
  const lateOpening = firstOther >= 0 ? order.slice(firstOther).find((e) => isOpeningJournal(e.journal)) : undefined
  if (lateOpening) {
    warn(lateOpening.firstLine, `Écriture d'à-nouveaux ${lateOpening.journal} n° ${lateOpening.number} après d'autres écritures : les à-nouveaux sont en principe les premières écritures`)
  }

  const groups = checkNumbering(order, stats, error, warn)
  checkChronology(order, groups, warn)
  return done()
}

interface NumberedEntry {
  journal: string
  number: string
  firstLine: number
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
    if (reading === 'global') {
      for (const [a, b] of globalGaps) error(null, `Numérotation${scope} non continue : rupture entre ${a} et ${b}`)
      for (const text of repeated(duplicates)) error(null, `Numérotation${scope} : ${text} est attribué à plusieurs écritures`)
      groups.push(members)
    } else if (reading === 'journal') {
      for (const j of perJournal) {
        for (const [a, b] of j.gaps) error(null, `Numérotation du journal ${j.journal}${scope} non continue : rupture entre ${a} et ${b}`)
        for (const text of repeated(j.duplicates)) error(null, `Numérotation du journal ${j.journal}${scope} : ${text} est attribué à plusieurs écritures`)
      }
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
 * Validation chronology (ValidDate), checked apart from the numbering: the
 * file lists the entries in validation order (opening entries first, BOFiP
 * § 100) and, within a sequence, a later number is never validated before
 * an earlier one (numbering "croissante dans le temps", BOFiP § 100; "sans
 * rupture ni inversion", § 40). Opening entries are left aside: they may be
 * validated after the year has begun (BOFiP § 110).
 */
function checkChronology(
  order: NumberedEntry[],
  groups: CounterGroup[],
  warn: (line: number | null, message: string) => void,
): void {
  const dated = (e: NumberedEntry) => !isOpeningJournal(e.journal) && isFecDate(e.validDate)
  const placeOf = new Map<NumberedEntry, { group: number; seq: number }>()
  groups.forEach((group, g) => group.forEach((m) => placeOf.set(m.entry, { group: g, seq: m.seq })))

  let previous: NumberedEntry | null = null
  for (const entry of order) {
    if (!dated(entry)) continue
    if (previous && entry.validDate < previous.validDate) {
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
