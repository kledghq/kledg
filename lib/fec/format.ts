/**
 * Fichier des Écritures Comptables (FEC): format shared by the export, the
 * validator and the import.
 *
 * Source: Livre des procédures fiscales, art. A47 A-1 (arrêté du 29 juillet
 * 2013), https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000027804775
 * and BOFiP BOI-CF-IOR-60-40-20,
 * https://bofip.impots.gouv.fr/bofip/9028-PGP.html/identifiant=BOI-CF-IOR-60-40-20-20131213
 *
 * - Flat file, one record per entry line, records separated by CR/LF; the
 *   first record holds the field names.
 * - "Les zones sont obligatoirement séparées par une tabulation ou le
 *   caractère « | »". Kledg writes tabulations.
 * - Dates "au format AAAAMMJJ sans séparateur".
 * - Amounts in decimal mode with a comma as decimal separator and no
 *   thousands separator.
 * - Character set: those of XII 1° (Lpf_a47_a_1.codageDesCaracteres of @kledg/law: ASCII,
 *   ISO 8859-15 or UTF-8). Kledg writes UTF-8 (no BOM).
 * - File name "SirenFECAAAAMMJJ", AAAAMMJJ being the closing date of the
 *   fiscal year.
 */

import * as Ccom_r123_221 from '@kledg/law/Ccom_r123_221'
import * as Lpf_a47_a_1 from '@kledg/law/Lpf_a47_a_1'
import { date, integer, textInForce } from '@kledg/law/valeurs'
import { fecFileNameOf, fecJeu, type FecCharacterSet } from './law'

/** The character set Kledg writes the FEC in: UTF-8, without BOM. */
export const FEC_CHARACTER_SET: FecCharacterSet = 'utf8'

/**
 * Whether the FEC may be encoded in `characterSet` (LPF art. A47 A-1, XII 1°,
 * Lpf_a47_a_1.codageDesCaracteres of @kledg/law) on `asOf`, the day the
 * file is handed over; null when Kledg holds no version of the article for
 * that day.
 */
export function fecCharacterSetAllowed(characterSet: FecCharacterSet, asOf: string): boolean | null {
  if (!textInForce(Lpf_a47_a_1, asOf)) return null
  return Lpf_a47_a_1.codageDesCaracteres({ dateAppreciationIn: date(asOf), jeuIn: fecJeu(characterSet) }).admis
}

/**
 * The 18 fields of a Kledg FEC record (the record shape). The header and
 * its order come from Lpf_a47_a_1.champs of @kledg/law (export.ts, validator.ts).
 */
export const FEC_FIELDS = [
  'JournalCode',
  'JournalLib',
  'EcritureNum',
  'EcritureDate',
  'CompteNum',
  'CompteLib',
  'CompAuxNum',
  'CompAuxLib',
  'PieceRef',
  'PieceDate',
  'EcritureLib',
  'Debit',
  'Credit',
  'EcritureLet',
  'DateLet',
  'ValidDate',
  'Montantdevise',
  'Idevise',
] as const

export type FecField = (typeof FEC_FIELDS)[number]
export type FecRecord = Record<FecField, string>

// The zone separator is checked with Lpf_a47_a_1.separateurs of @kledg/law (export.ts).
// Kledg ends each record with CR/LF; fecLayout (export.ts) checks with
// Lpf_a47_a_1.separateurs of @kledg/law (LPF art. A47 A-1, VI 1° a) that the
// article allows it on the closing day.
export const FEC_LINE_END = '\r\n'

/** Journals holding the opening entries (écritures d'à-nouveaux). */
const OPENING_JOURNAL_CODES = new Set(['AN', 'RAN', 'OU'])

/** Whether a journal holds opening entries (à-nouveaux): Kledg uses AN, its closing uses OU. */
export function isOpeningJournal(code: string): boolean {
  return OPENING_JOURNAL_CODES.has(code.trim().toUpperCase())
}

/**
 * Text fields must not contain the separators (tab, "|") nor line breaks:
 * they are replaced by a space and runs of spaces collapsed.
 */
export function sanitizeFecField(value: string | null | undefined): string {
  if (!value) return ''
  return value
    .replace(/[\t\r\n|\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
}

/**
 * "123 456 789" -> "123456789"; null unless it has the form of a SIREN
 * (C. com. art. R123-221, Ccom_r123_221.formeDuNumero of @kledg/law: nine digits) on
 * `asOf` (today by default).
 */
export function normalizeSiren(siren: string | null | undefined, asOf: string = new Date().toISOString().slice(0, 10)): string | null {
  const digits = (siren ?? '').replace(/\s/g, '')
  if (digits === '') return null
  if (!textInForce(Ccom_r123_221, asOf)) return null
  const law = Ccom_r123_221.formeDuNumero({ dateAppreciationIn: date(asOf), seulementDesChiffresIn: /^\d+$/.test(digits), nombreDeChiffresIn: integer(digits.length), complementSeulementDesChiffresIn: true, chiffresDuComplementIn: integer(0) })
  return law.sirenConforme ? digits : null
}

/**
 * File name "SirenFECAAAAMMJJ.txt" (closing date of the fiscal year,
 * AAAAMMJJ): Lpf_a47_a_1.nomDuFichier of @kledg/law (art. A47 A-1, IX), with the ".txt"
 * of a flat file.
 */
export function fecFileName(siren: string, closingDateAaaammjj: string): string {
  const closing = `${closingDateAaaammjj.slice(0, 4)}-${closingDateAaaammjj.slice(4, 6)}-${closingDateAaaammjj.slice(6, 8)}`
  if (!textInForce(Lpf_a47_a_1, closing)) throw new RangeError(`no version of LPF art. A47 A-1 on ${closing}`)
  return `${fecFileNameOf(siren, Lpf_a47_a_1.nomDuFichier({ dateAppreciationIn: date(closing) }))}.txt`
}

/** Matches a FEC file name, with or without extension. */
export const FEC_FILE_NAME = /^(\d{9})FEC(\d{8})(?:\.[A-Za-z0-9]+)?$/
