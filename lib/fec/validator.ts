/**
 * Checks a FEC against LPF art. A47 A-1 (see lib/fec/format.ts). Used on
 * every Kledg export (tests and the export report) and usable on any FEC.
 *
 * The rules come from @kledg/law, read at the closing date of the fiscal year
 * (the file name's date, or the latest EcritureDate of the file):
 * - the header and the fields of a line (`fecHeaderErrors`, `fecLineErrors`:
 *   required zones, dates AAAAMMJJ, numbers with a decimal comma and possibly
 *   signed, three digits at the start of CompteNum, the "Sens" values), with
 *   "Debit" and "Credit" or "Montant" and "Sens" (VII 2°);
 * - the entries the file holds and their order (`fecEntryOrder`: no closing
 *   of the income and expense accounts, chronological order of validation, a
 *   continuous numbering, opening entries on the first numbers);
 * - one convention for "Sens" in the whole file, D/C or +1/-1
 *   (`fecDirectionConvention`, X);
 * - each entry balanced on two lines at least (`entryIsBalanced`, PCG art.
 *   1031-1, through lib/accounting/entry-balance.ts);
 * - the chronological recording of L123-12 (`recordingChronology`), a warning;
 * - the file name (`fecFileName`).
 *
 * Errors make the file non-compliant; warnings point at what an auditor
 * would question (numbering that cannot be checked, lines without amount...).
 */

import {
  fecDirectionConvention,
  fecDirectionSide,
  fecEntryOrder,
  fecFieldSpec,
  fecFileName as lawFecFileName,
  fecHeaderErrors,
  fecLineErrors,
  fecPairedFields,
  isFecDate,
  fecNumberValue,
  recordingChronology,
  type FecPresentation,
} from '@kledg/law'
import { centsToFecAmount } from '@/lib/utils/money'
import { entryBalance } from '@/lib/accounting/entry-balance'
import { sequentialPartOf } from '@/lib/accounting/services/generate-next-entry-number.service'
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
    numbering: 'global' | 'journal' | 'unchecked'
  }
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
 * Cents of a FEC number (XII 2°, fecNumberValue of @kledg/law: "1234,56",
 * signed by its first or last character: "-3", "3-"); null when it is not
 * a FEC number or its value goes beyond the cent, which Kledg cannot hold
 * (a product limit, not the text's).
 */
function fecCents(value: string, asOf: string): bigint | null {
  const read = fecNumberValue({ asOf, value })
  if (!read || !read.applicable || read.cents === null) return null
  return BigInt(read.cents)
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
 * The zone separators of VI 1° c (fecFieldSpec of @kledg/law), read on the
 * closing date given, else today: the closing date read from the lines needs
 * the separator first.
 */
function fecSeparators(options: FecValidationOptions): readonly string[] {
  const given = options.closingDate ?? (options.fileName ? FEC_FILE_NAME.exec(options.fileName)?.[2] : undefined)
  const asOf = given && isFecDate(given) ? isoOfFecDate(given) : new Date().toISOString().slice(0, 10)
  const spec = fecFieldSpec({ asOf })
  return spec.applicable ? spec.separators : []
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
  }
  const done = (): FecValidationReport => ({ valid: errors.length === 0, errors, warnings, stats })

  if (content.startsWith('﻿')) warn(1, "Le fichier commence par une marque d'ordre des octets (BOM) UTF-8")
  const rows = fecRows(content)
  if (rows.length === 0) {
    error(null, 'Fichier vide')
    return done()
  }

  // Header: the field names, in order, separated by tabs or "|" (VI 1° c, fecFieldSpec separators)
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
      const expected = lawFecFileName({ siren: m[1], closingDate: isoOfFecDate(m[2]) })
      if (expected.applicable && !options.fileName.startsWith(expected.fileName)) {
        error(null, `Nom de fichier « ${options.fileName} » non conforme : attendu ${expected.fileName} (art. A47 A-1, IX)`)
      }
    }
  }

  // "Debit" and "Credit", or "Montant" and "Sens" (VII 2°)
  const presentation: FecPresentation = !names.includes('Debit') && names.includes('Montant') && names.includes('Sens') ? 'amountDirection' : 'debitCredit'
  const spec = fecFieldSpec({ asOf, presentation })
  if (!spec.applicable) {
    error(null, `Kledg ne connaît pas la version de l'article A47 A-1 du LPF en vigueur le ${asOf.split('-').reverse().join('/')} : le fichier ne peut pas être vérifié`)
    return done()
  }
  const headerCheck = fecHeaderErrors({ asOf, presentation, header: names })
  if (!headerCheck.applicable || !headerCheck.conforming || names.length < spec.fields.length) {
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

    const lineCheck = fecLineErrors({ asOf, presentation, fields: values })
    if (lineCheck.applicable) {
      for (const e of lineCheck.errors) {
        const value = (values[e.rank - 1] ?? '').trim()
        const type = spec.fields[e.rank - 1]?.type
        if (e.kind === 'missingField' || e.kind === 'blank') error(lineNo, `Zone ${e.field} obligatoire non renseignée`, e.field)
        else if (e.kind === 'malformed') error(lineNo, type === 'date' ? MALFORMED_DATE(e.field, value) : MALFORMED_NUMBER(e.field, value), e.field)
        else if (e.kind === 'accountNotInChart') {
          error(lineNo, `CompteNum « ${value} » : les trois premiers caractères du numéro de compte sont des chiffres (art. A47 A-1, VII 1°)`, e.field)
        } else error(lineNo, `Sens « ${value} » : D, C, +1 ou -1 attendu (art. A47 A-1, X)`, e.field)
      }
    }

    // Zones filled together (VII 1°, informations 7-8, 14-15, 17-18: @kledg/law fecPairedFields)
    const filled = (field: string) => at(values, field) !== ''
    const paired = fecPairedFields({
      asOf,
      fields: {
        compAuxNum: filled('CompAuxNum'),
        compAuxLib: filled('CompAuxLib'),
        ecritureLet: filled('EcritureLet'),
        dateLet: filled('DateLet'),
        montantdevise: filled('Montantdevise'),
        idevise: filled('Idevise'),
      },
    })
    if (paired.applicable) {
      const unpaired = new Set(paired.unpaired)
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
        if (!lineCheck.applicable || !lineCheck.errors.some((e) => e.field === field)) {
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
      // The side of the Sens value (X): D or +1 debit, C or -1 credit (fecDirectionSide)
      const direction = fecDirectionSide({ asOf, value: sens })
      const side = direction.applicable ? direction.side : null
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
    const convention = fecDirectionConvention({ asOf, values: directions })
    if (convention.applicable && !convention.conforming && convention.letters && convention.digits) {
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

  checkEntryOrder(asOf, order, stats, error, warn)
  return done()
}

/**
 * The entries of the file and their order (VII 1° and 3°, information 3),
 * by @kledg/law: global numbering, or per journal when a number is used by
 * two journals; then the chronological recording of L123-12.
 */
function checkEntryOrder(
  asOf: string,
  order: Array<{ journal: string; number: string; firstLine: number; date: string; validDate: string }>,
  stats: FecValidationReport['stats'],
  error: (line: number | null, message: string) => void,
  warn: (line: number | null, message: string) => void,
): void {
  if (order.length === 0) return
  const sequences = order.map((e) => sequentialPartOf(e.number))
  if (sequences.some((s) => s === null) || order.some((e) => !isFecDate(e.validDate) || !isFecDate(e.date))) {
    warn(null, "Numéros d'écriture non numériques ou dates illisibles : l'ordre et la continuité de la numérotation n'ont pas pu être vérifiés")
    return
  }
  // Same sequence number in two journals ("1" and "1", or "VT-1" and "AC-1"): per-journal numbering
  const journalsByNumber = new Map<number, Set<string>>()
  order.forEach((e, i) => {
    const seq = sequences[i] as number
    const set = journalsByNumber.get(seq) ?? new Set<string>()
    set.add(e.journal)
    journalsByNumber.set(seq, set)
  })
  const perJournal = [...journalsByNumber.values()].some((s) => s.size > 1)
  stats.numbering = perJournal ? 'journal' : 'global'

  const groups = new Map<string, Array<{ seq: number; entry: (typeof order)[number] }>>()
  order.forEach((e, i) => {
    const key = perJournal ? e.journal : ''
    const list = groups.get(key) ?? []
    list.push({ seq: sequences[i] as number, entry: e })
    groups.set(key, list)
  })

  for (const [journal, list] of groups) {
    const scope = perJournal ? ` du journal ${journal}` : ''
    const check = fecEntryOrder({
      asOf,
      entries: list.map(({ seq, entry }) => ({
        number: seq,
        validatedOn: isoOfFecDate(entry.validDate),
        opening: isOpeningJournal(entry.journal),
        incomeExpenseClosing: entry.journal.trim().toUpperCase() === CLOSING_JOURNAL.code,
      })),
    })
    if (!check.applicable) return
    for (const i of check.excluded) {
      const e = list[i].entry
      error(e.firstLine, `Écriture ${e.journal} n° ${e.number} : écriture de solde des comptes de charges et de produits, hors du FEC (art. A47 A-1, VII 1°)`)
    }
    const sorted = [...new Set(list.map((x) => x.seq))].sort((a, b) => a - b)
    for (const n of check.sequenceBreaks) {
      const next = sorted.find((s) => s > n)
      if (next === undefined || next === n + 1) error(null, `Numérotation${scope} non continue : n° ${n} en double`)
      else error(null, `Numérotation${scope} non continue : rupture entre ${n} et ${next}`)
    }
    for (const n of check.misnumberedOpenings) {
      const e = list.find((x) => x.seq === n)?.entry
      error(e?.firstLine ?? null, `Écriture d'à-nouveaux${e ? ` ${e.journal}` : ''} n° ${e?.number ?? n} : les à-nouveaux portent les premiers numéros du fichier (art. A47 A-1, VII 3°)`)
    }
    for (const i of check.outOfValidationOrder) {
      const e = list[i].entry
      warn(e.firstLine, `Écriture ${e.journal} n° ${e.number} validée avant la précédente : le fichier suit l'ordre chronologique de validation (art. A47 A-1, VII 1°)`)
    }

    // Entries dated before the one numbered before them (L123-12, "enregistrés chronologiquement")
    const byNumber = list.filter((x) => !isOpeningJournal(x.entry.journal)).sort((a, b) => a.seq - b.seq)
    const chronology = recordingChronology({ asOf, dates: byNumber.map((x) => isoOfFecDate(x.entry.date)) })
    if (chronology.applicable && !chronology.chronological) {
      const shown = chronology.outOfOrder.slice(0, 5).map((i) => `n° ${byNumber[i].entry.number}`)
      const more = chronology.outOfOrder.length > shown.length ? ` et ${chronology.outOfOrder.length - shown.length} autre(s)` : ''
      warn(
        null,
        `Numérotation${scope} : ${chronology.outOfOrder.length} écriture(s) datée(s) avant celle qui la précède (${shown.join(', ')}${more}) : les écritures sont enregistrées chronologiquement (Code de commerce, art. L123-12)`,
      )
    }
  }
}
