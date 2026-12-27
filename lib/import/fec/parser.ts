/**
 * FEC file parser.
 *
 * Reads files written by Kledg or by other software (LPF art. A47 A-1, see
 * lib/fec/format.ts):
 * - encoding: UTF-8 (with or without BOM) or ISO 8859-15 (detected: bytes
 *   that are not valid UTF-8 are read as ISO 8859-15), the two character sets
 *   the text allows besides ASCII;
 * - separator: tabulation or "|" (the two allowed), ";" tolerated;
 * - records separated by CR/LF, LF or CR;
 * - field names matched without regard to case ("MontantDevise"), values
 *   trimmed and unquoted;
 * - the "Montant" + "Sens" layout some software writes instead of
 *   "Debit" + "Credit" is converted.
 *
 * Amounts and dates are parsed later (plan.ts), entry by entry, so that a bad
 * value refuses its entry with a precise message.
 *
 * Bounded whatever the file holds: the records are counted on the text
 * before anything is split (MAX_FEC_LINES), and only the first
 * MAX_FEC_PARSE_ERRORS unreadable records are kept, with their total count.
 */

import type { FECColumnMapping } from '@/lib/import/types'
import type { FECLine } from '@/lib/import/fec/types'
import { ValidationError } from '@/lib/accounting/errors'
import { FEC_FIELDS, fecCharacterSetAllowed } from '@/lib/fec/format'
import * as Lpf_a47_a_1 from '@kledg/law/Lpf_a47_a_1'
import { date, optional, textInForce } from '@kledg/law/valeurs'
import { FEC_CRLF, FEC_REGIME, FEC_ZONE_SEPARATORS, fecHeaderNames, fecPresentation, fecSens, isFecDate, isFecNumber, type FecPresentation } from '@/lib/fec/law'
import { parseAmount } from '@/lib/utils/money'
import { isIsoDate } from '@/lib/utils/date'

export type FecEncoding = 'UTF-8' | 'ISO-8859-15'

/**
 * Most records a FEC may hold. An upload is 20 MB at most (lib/api/files.ts)
 * and a real FEC record is 100 to 200 bytes, so no genuine file reaches it;
 * a file of empty or one-character lines would otherwise build millions of
 * objects.
 */
export const MAX_FEC_LINES = 200_000

/** Unreadable records reported in detail; the others are only counted. */
export const MAX_FEC_PARSE_ERRORS = 1_000

/** The character sets Kledg can decode, in the order it tries them (ASCII is read as either). */
const DECODERS: ReadonlyArray<{ characterSet: 'utf8' | 'iso8859-15'; encoding: FecEncoding; label: string }> = [
  { characterSet: 'utf8', encoding: 'UTF-8', label: 'utf-8' },
  { characterSet: 'iso8859-15', encoding: 'ISO-8859-15', label: 'iso-8859-15' },
]

/**
 * Decodes FEC bytes in the first character set a FEC may use on `asOf`
 * (LPF art. A47 A-1, XII 1°, @kledg/law Lpf_a47_a_1.codageDesCaracteres; today by
 * default) that reads them: UTF-8 when valid (BOM removed), ISO 8859-15
 * otherwise.
 */
export function decodeFecBytes(bytes: Uint8Array, asOf: string = new Date().toISOString().slice(0, 10)): { text: string; encoding: FecEncoding } {
  const allowed = DECODERS.filter((d) => fecCharacterSetAllowed(d.characterSet, asOf) === true)
  if (allowed.length === 0) throw new ValidationError(`Kledg ne connaît pas les jeux de caractères admis pour un FEC le ${asOf} (LPF, art. A47 A-1, XII) : le fichier ne peut pas être lu.`)
  for (const [i, d] of allowed.entries()) {
    try {
      // The last decoder reads any byte (ISO 8859-15); a stricter one fails on bytes it does not know
      const text = new TextDecoder(d.label, { fatal: i < allowed.length - 1 }).decode(bytes)
      return { text: text.replace(/^\uFEFF/, ''), encoding: d.encoding }
    } catch {
      continue
    }
  }
  throw new ValidationError('Fichier FEC illisible : jeu de caractères inconnu.')
}

/** A parsed record with its line number in the file (header = line 1). */
export interface ParsedFecLine extends FECLine {
  lineNumber: number
}

export interface ParsedFecFile {
  lines: ParsedFecLine[]
  separator: 'tab' | 'pipe' | 'semicolon'
  /** Records that could not be read (wrong number of fields...), the first MAX_FEC_PARSE_ERRORS only. */
  errors: Array<{ line: number; message: string }>
  /** Every record that could not be read, including those beyond `errors`. */
  errorCount: number
  warnings: string[]
}

const CANONICAL = new Map<string, keyof FECLine>(FEC_FIELDS.map((f) => [f.toLowerCase(), f as keyof FECLine]))

function unquote(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/""/g, '"').trim()
  }
  return trimmed
}

/** Sens values Kledg tolerates beyond those of the article: Débit / Crédit spelled out, and 1. */
const TOLERATED_SENSE: Record<string, 'debit' | 'credit'> = { DEBIT: 'debit', DÉBIT: 'debit', '1': 'debit', CREDIT: 'credit', CRÉDIT: 'credit' }

/**
 * Converts a "Montant" + "Sens" pair to Debit / Credit. Sens: D / C or
 * +1 / -1 (art. A47 A-1, X, Lpf_a47_a_1.sensDuMontant of @kledg/law read on `asOf`),
 * Débit / Crédit and 1 tolerated. Returns null when the sense is unknown.
 */
function amountWithSense(amount: string, sense: string, asOf: string): { Debit: string; Credit: string } | null {
  const cote = textInForce(Lpf_a47_a_1, asOf) ? optional(Lpf_a47_a_1.sensDuMontant({ dateAppreciationIn: date(asOf), valeurIn: fecSens(sense.trim()) }).cote) : null
  const lawSide = cote === null ? null : cote.tag === 'AuDebit' ? 'debit' : 'credit'
  const side = lawSide ?? TOLERATED_SENSE[sense.trim().toUpperCase()] ?? null
  if (side === 'debit') return { Debit: amount, Credit: '0' }
  if (side === 'credit') return { Debit: '0', Credit: amount }
  return null
}

/** Refuses, before any split, a text with more than MAX_FEC_LINES records (CR/LF, LF or CR). */
function assertFecWithinLimits(content: string): void {
  let records = 1
  for (let i = 0; i < content.length; i++) {
    const c = content.charCodeAt(i)
    if (c === 10 || (c === 13 && content.charCodeAt(i + 1) !== 10)) records++
  }
  // The header and a final line break are not records
  if (records > MAX_FEC_LINES + 2) {
    throw new ValidationError(
      `Fichier FEC trop long\u00a0: ${MAX_FEC_LINES.toLocaleString('fr-FR')} lignes au plus. Découpez-le en plusieurs fichiers (par période).`,
    )
  }
}

/** Today in yyyy-mm-dd, the day the article is read on before the dates of the file are known. */
const today = () => new Date().toISOString().slice(0, 10)

/** "20251231" -> "2025-12-31". */
const isoOfFecDate = (value: string) => `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`

/**
 * Parses a FEC (already decoded). Throws a ValidationError when the file
 * cannot be read at all (no header, unknown separator, missing fields) or
 * is longer than MAX_FEC_LINES.
 */
export function parseFecFile(content: string, columnMapping?: FECColumnMapping): ParsedFecFile {
  assertFecWithinLimits(content)
  const rows = content.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)
  const firstIndex = rows.findIndex((r) => r.trim() !== '')
  if (firstIndex < 0) throw new ValidationError('Fichier FEC vide')
  const headerRow = rows[firstIndex]

  // The separators of the article (VI 1° c: a tab or "|", which Lpf_a47_a_1.separateurs admits), ";" tolerated
  const readDay = today()
  if (!textInForce(Lpf_a47_a_1, readDay)) throw new ValidationError("Kledg ne connaît pas la version de l'article A47 A-1 du LPF en vigueur aujourd'hui : le FEC ne peut pas être lu.")
  const separators = FEC_ZONE_SEPARATORS.filter(([, zone]) => Lpf_a47_a_1.separateurs({ dateAppreciationIn: date(readDay), separateurDEnregistrementIn: FEC_CRLF, separateurDeZoneIn: zone }).zoneAdmise).map(([c]) => c)
  const separatorChar = separators.find((candidate) => headerRow.includes(candidate)) ?? (headerRow.includes(';') ? ';' : null)
  if (!separatorChar) {
    throw new ValidationError("Fichier FEC illisible : l'en-tête doit séparer les zones par une tabulation ou « | » (art. A47 A-1 du LPF)")
  }
  const separator = separatorChar === '\t' ? 'tab' : separatorChar === '|' ? 'pipe' : 'semicolon'
  const warnings: string[] = []
  if (separator === 'semicolon') warnings.push('Séparateur « ; » : le format officiel impose la tabulation ou « | ». Fichier lu quand même.')

  const header = headerRow.split(separatorChar).map(unquote)
  // Column of each FEC field: the user's mapping, else the header name (any case)
  const columnOf = new Map<string, number>()
  if (columnMapping) {
    for (const [field, column] of Object.entries(columnMapping)) {
      if (!column) continue
      const index = header.indexOf(column)
      if (index >= 0) columnOf.set(field, index)
    }
  } else {
    header.forEach((name, index) => {
      const canonical = CANONICAL.get(name.toLowerCase())
      if (canonical && !columnOf.has(canonical)) columnOf.set(canonical, index)
    })
  }
  const montantIndex = header.findIndex((n) => n.toLowerCase() === 'montant')
  const sensIndex = header.findIndex((n) => n.toLowerCase() === 'sens')
  const withSense = !columnOf.has('Debit') && !columnOf.has('Credit') && montantIndex >= 0 && sensIndex >= 0
  if (withSense) warnings.push('Montants lus dans les zones « Montant » et « Sens ».')

  // Tolerant import: the zones Kledg needs to rebuild the entries; the official header is checked below (Lpf_a47_a_1.enTete)
  const required = ['JournalCode', 'EcritureNum', 'EcritureDate', 'CompteNum', ...(withSense ? [] : ['Debit', 'Credit'])]
  const missing = required.filter((f) => !columnOf.has(f))
  if (missing.length > 0) {
    throw new ValidationError(`Fichier FEC incomplet : zones absentes de l'en-tête : ${missing.join(', ')}`)
  }

  const lines: ParsedFecLine[] = []
  const directions: string[] = []
  const errors: ParsedFecFile['errors'] = []
  let errorCount = 0
  const reject = (line: number, message: () => string) => {
    errorCount++
    if (errors.length < MAX_FEC_PARSE_ERRORS) errors.push({ line, message: message() })
  }
  for (let i = firstIndex + 1; i < rows.length; i++) {
    const raw = rows[i]
    if (raw.trim() === '') continue
    const lineNumber = i + 1
    const values = raw.split(separatorChar)
    if (values.length !== header.length) {
      reject(lineNumber, () => `${values.length} zones au lieu de ${header.length} (séparateur dans un libellé ?)`)
      continue
    }
    const get = (field: string): string => {
      const index = columnOf.get(field)
      return index === undefined ? '' : unquote(values[index] ?? '')
    }
    const line: ParsedFecLine = {
      lineNumber,
      JournalCode: get('JournalCode'),
      JournalLib: get('JournalLib'),
      EcritureNum: get('EcritureNum'),
      EcritureDate: get('EcritureDate'),
      CompteNum: get('CompteNum'),
      CompteLib: get('CompteLib'),
      CompAuxNum: get('CompAuxNum'),
      CompAuxLib: get('CompAuxLib'),
      PieceRef: get('PieceRef'),
      PieceDate: get('PieceDate'),
      EcritureLib: get('EcritureLib'),
      Debit: get('Debit'),
      Credit: get('Credit'),
      EcritureLet: get('EcritureLet'),
      DateLet: get('DateLet'),
      ValidDate: get('ValidDate'),
      Montantdevise: get('Montantdevise'),
      Idevise: get('Idevise'),
    }
    if (withSense) {
      directions.push(unquote(values[sensIndex] ?? ''))
      const entryDate = line.EcritureDate
      const converted = amountWithSense(unquote(values[montantIndex] ?? ''), unquote(values[sensIndex] ?? ''), isFecDate(entryDate) ? isoOfFecDate(entryDate) : today())
      if (!converted) {
        reject(lineNumber, () => `Sens « ${unquote(values[sensIndex] ?? '')} » inconnu (attendu D ou C)`)
        continue
      }
      line.Debit = converted.Debit
      line.Credit = converted.Credit
    }
    lines.push(line)
  }

  // The article is read on the latest date of the file (the closing date), else today
  const asOf = lines.reduce<string | null>((max, l) => (isFecDate(l.EcritureDate) && (max === null || l.EcritureDate > max) ? l.EcritureDate : max), null)
  const readOn = asOf ? isoOfFecDate(asOf) : today()
  if (!columnMapping) {
    const presentation: FecPresentation = withSense ? 'amountDirection' : 'debitCredit'
    const headerCheck = textInForce(Lpf_a47_a_1, readOn) ? Lpf_a47_a_1.enTete({ dateAppreciationIn: date(readOn), regimeIn: FEC_REGIME, presentationIn: fecPresentation(presentation), nomsIn: fecHeaderNames(header) }) : null
    if (headerCheck && !headerCheck.conforme) {
      warnings.push("En-tête différent de celui de l'article A47 A-1 du LPF (zones ou ordre) : fichier lu d'après le nom des zones.")
    }
  }
  if (directions.length > 0) {
    const convention = textInForce(Lpf_a47_a_1, readOn) ? Lpf_a47_a_1.conventionDeSens({ dateAppreciationIn: date(readOn), valeursIn: directions.map((v) => fecSens(v.trim())) }) : null
    if (convention && !convention.conforme) {
      warnings.push("Zone « Sens » : le fichier ne s'en tient pas à une seule convention, D et C ou +1 et -1 (art. A47 A-1, X). Fichier lu quand même.")
    }
  }
  return { lines, separator, errors, errorCount, warnings }
}

/**
 * A FEC date as a calendar day "yyyy-mm-dd": AAAAMMJJ (the official format),
 * also yyyy-mm-dd and dd/mm/yyyy written by some software. Null if invalid.
 */
export function parseFecDay(value: string | undefined | null): string | null {
  const s = (value ?? '').trim()
  // The official format AAAAMMJJ (isFecDate, art. A47 A-1, XII 4°)
  if (isFecDate(s)) return isoOfFecDate(s)
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  let y: number, mo: number, d: number
  if (m) {
    ;[y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  } else {
    m = /^(\d{2})[/.-](\d{2})[/.-](\d{4})$/.exec(s)
    if (!m) return null
    ;[d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])]
  }
  const day = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return isIsoDate(day) ? day : null
}

/**
 * A FEC amount in cents. The official format is "1234,56" (decimal comma, no
 * thousands separator); "1234.56", "1 234,56", "1.234,56" and an empty value
 * (0) are tolerated. Null when unreadable or with more than two decimals.
 */
export function parseFecAmount(value: string | undefined | null): number | null {
  let s = (value ?? '').trim()
  if (s === '') return 0
  // A number signed by its last character, right of the decimals ("100,00-"), is a FEC number (art. A47 A-1, XII 2°)
  if (isFecNumber(s) && /[+-]$/.test(s)) s = `${s.slice(-1)}${s.slice(0, -1)}`
  const parsed = parseAmount(s, { allowNegative: true })
  if (!parsed.ok) return null
  return parsed.cents ?? 0
}
