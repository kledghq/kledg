/**
 * CSV file of analytic tags (#197, docs/analytique.md#import-dun-fichier):
 * one row per share of an income or expense line on one axis.
 *
 *   Écriture;Compte;Axe;Étiquette;Pourcentage
 *   42;606400;Projet;Chantier Lyon;60
 *   42;606400;Projet;Chantier Paris;40
 *
 * - Headers are French, matched without case, accents or punctuation
 *   ("N° écriture", "Pourcentage (%)"); unknown columns are ignored.
 *   `Montant` (euros) replaces or completes `Pourcentage`, each row filling
 *   one of the two. `Libellé` and `Montant ligne` are optional: they pick
 *   the line when an entry has several lines on the account.
 * - The separator is the one the header uses most: `;`, tab or `,` (with
 *   `,`, a decimal comma must be quoted, as spreadsheets do).
 * - UTF-8 with or without a byte order mark; Windows-1252 (Excel's
 *   "CSV (séparateur : point-virgule)") is read too.
 * - Numbers in French ("1 234,56", "33,33 %") or with a decimal point, two
 *   decimals at most.
 *
 * Bounded before parsing (docs/conventions.md#security): the file size by
 * the service, the rows and cells by assertCsvWithinLimits, then each cell.
 * This module only reads the file: which entry, line, axis and tag a row
 * targets is resolved by import-analytics.service.ts.
 */

import Papa from 'papaparse'
import { ValidationError } from '@/lib/accounting/errors'
import { assertCsvWithinLimits } from '@/lib/api/files'
import { decodeText, looksBinary } from '@/lib/banking/import/encoding'
import { normalizeHeader } from '@/lib/banking/import/tabular'
import { AMOUNT_ERRORS, parseAmount } from '@/lib/utils/money'
import { ANALYTIC_NAME_MAX } from './allocations'

/** Rows of a file (header excluded): all of them are applied in one transaction, so the import stays all or nothing. */
export const MAX_ANALYTIC_IMPORT_ROWS = 5_000
/** About 400 bytes a row: far above what 5,000 rows need. */
export const MAX_ANALYTIC_IMPORT_BYTES = 2 * 1024 * 1024
/** Longest cell kept: entry numbers, account codes and names are far shorter. */
const MAX_CELL_LENGTH = 200

/** The header of the documented format, shown in messages. */
export const ANALYTIC_IMPORT_HEADER = 'Écriture;Compte;Axe;Étiquette;Pourcentage'

type Column = 'entry' | 'account' | 'axis' | 'tag' | 'percent' | 'amount' | 'lineLabel' | 'lineAmount'

/** Header names (normalized: lowercase, no accents, words separated by one space). */
const HEADERS: Record<Column, string[]> = {
  entry: ['ecriture', 'n ecriture', 'no ecriture', 'numero ecriture', 'numero d ecriture', 'numero de l ecriture', 'ecriturenum'],
  account: ['compte', 'n compte', 'no compte', 'numero de compte', 'numero compte', 'comptenum'],
  axis: ['axe', 'axe analytique'],
  tag: ['etiquette', 'etiquette analytique'],
  percent: ['pourcentage', 'pourcentage de la ligne', 'part en pourcentage'],
  amount: ['montant', 'montant de la part', 'part en euros', 'montant eur', 'montant en euros'],
  lineLabel: ['libelle', 'libelle ligne', 'libelle de la ligne'],
  lineAmount: ['montant ligne', 'montant de la ligne'],
}

const LABELS: Record<Column, string> = {
  entry: 'Écriture',
  account: 'Compte',
  axis: 'Axe',
  tag: 'Étiquette',
  percent: 'Pourcentage',
  amount: 'Montant',
  lineLabel: 'Libellé',
  lineAmount: 'Montant ligne',
}

export interface AnalyticImportRow {
  /** Record number in the file, the header being 1 (the line number unless a cell holds a line break). */
  line: number
  entryNumber: string
  accountCode: string
  axisName: string
  tagName: string
  /** Share in percent of the line (two decimals at most)... */
  percent?: number
  /** ...or in cents, a positive part of the line whatever its side. */
  amountCents?: number
  /** Description of the line, to choose among several lines on the account. */
  lineLabel?: string
  /** Amount of the line in cents (unsigned), same purpose. */
  lineAmountCents?: number
  /** Why the row cannot be read; the other fields may then be partial. */
  error?: string
}

export interface ParsedAnalyticImport {
  delimiter: ';' | ',' | '\t'
  rows: AnalyticImportRow[]
}

/** Separator the header uses most, outside quotes; `;` wins ties (the French default). */
function detectDelimiter(text: string): ParsedAnalyticImport['delimiter'] {
  const counts = { ';': 0, '\t': 0, ',': 0 }
  let quoted = false
  for (let i = 0; i < text.length && i < 64 * 1024; i++) {
    const c = text[i]
    if (c === '"') quoted = !quoted
    else if (!quoted && (c === '\n' || c === '\r')) {
      if (counts[';'] + counts['\t'] + counts[','] > 0) break
    } else if (!quoted && c in counts) counts[c as keyof typeof counts]++
  }
  if (counts[';'] >= counts['\t'] && counts[';'] >= counts[',']) return ';'
  return counts['\t'] >= counts[','] ? '\t' : ','
}

function mapColumns(header: string[]): Partial<Record<Column, number>> {
  const mapping: Partial<Record<Column, number>> = {}
  header.forEach((raw, index) => {
    const trimmed = raw.trim()
    const name = trimmed === '%' ? 'pourcentage' : normalizeHeader(trimmed)
    const column = (Object.keys(HEADERS) as Column[]).find((c) => HEADERS[c].includes(name))
    if (!column) return
    if (mapping[column] !== undefined) throw new ValidationError(`La colonne « ${LABELS[column]} » apparaît deux fois dans l'en-tête.`)
    mapping[column] = index
  })
  const missing = (['entry', 'account', 'axis', 'tag'] as const).filter((c) => mapping[c] === undefined).map((c) => `« ${LABELS[c]} »`)
  if (mapping.percent === undefined && mapping.amount === undefined) missing.push('« Pourcentage » ou « Montant »')
  if (missing.length > 0) {
    throw new ValidationError(
      `${missing.length > 1 ? 'Colonnes manquantes' : 'Colonne manquante'} : ${missing.join(', ')}. La première ligne du fichier est l'en-tête, par exemple ${ANALYTIC_IMPORT_HEADER}.`,
    )
  }
  return mapping
}

/** A share in percent ("33,33", "33.33 %"), or the French message. */
function readPercent(value: string): { percent: number } | { error: string } {
  const parsed = parseAmount(value.replace(/%\s*$/, ''))
  // parseAmount reads two decimals at most: its cents are hundredths of a percent
  if (!parsed.ok || parsed.cents === null) return { error: `Pourcentage illisible « ${value} » (exemple : 33,33).` }
  if (parsed.cents <= 0 || parsed.cents > 10_000) return { error: `Le pourcentage « ${value} » doit être compris entre 0 et 100.` }
  return { percent: parsed.cents / 100 }
}

/** A share in euros, or the French message. */
function readAmount(value: string, what: string, options: { allowNegative?: boolean } = {}): { cents: number } | { error: string } {
  const parsed = parseAmount(value, { allowNegative: options.allowNegative })
  if (!parsed.ok || parsed.cents === null) {
    if (!parsed.ok && parsed.error === AMOUNT_ERRORS.negative) {
      return { error: `Montant « ${value} » négatif : une part se donne en positif, quel que soit le sens de la ligne.` }
    }
    return { error: `${what} illisible « ${value} » (exemple : 1 234,56).` }
  }
  return { cents: parsed.cents }
}

function readRow(cells: string[], mapping: Partial<Record<Column, number>>, line: number): AnalyticImportRow {
  const cell = (column: Column) => (mapping[column] === undefined ? '' : (cells[mapping[column]!] ?? '').trim())
  const row: AnalyticImportRow = { line, entryNumber: cell('entry'), accountCode: cell('account'), axisName: cell('axis'), tagName: cell('tag') }
  const fail = (error: string) => ({ ...row, error })

  if (cells.some((c) => c.length > MAX_CELL_LENGTH)) return fail(`Une cellule dépasse ${MAX_CELL_LENGTH} caractères.`)
  if (!row.entryNumber) return fail("Numéro d'écriture manquant.")
  if (!row.accountCode) return fail('Compte manquant.')
  if (!row.axisName) return fail('Axe manquant.')
  if (!row.tagName) return fail('Étiquette manquante.')
  if (row.tagName.length > ANALYTIC_NAME_MAX) return fail(`Nom d'étiquette trop long (${ANALYTIC_NAME_MAX} caractères au plus).`)

  const percent = cell('percent')
  const amount = cell('amount')
  if (percent && amount) return fail('Indiquez le pourcentage ou le montant de la part, pas les deux.')
  if (!percent && !amount) return fail(`Part manquante : indiquez ${mapping.percent === undefined ? 'le montant' : mapping.amount === undefined ? 'le pourcentage' : 'le pourcentage ou le montant'}.`)
  if (percent) {
    const read = readPercent(percent)
    if ('error' in read) return fail(read.error)
    row.percent = read.percent
  } else {
    const read = readAmount(amount, 'Montant')
    if ('error' in read) return fail(read.error)
    if (read.cents === 0) return fail('Une part de 0,00 € ne répartit rien.')
    row.amountCents = read.cents
  }

  const label = cell('lineLabel')
  if (label) row.lineLabel = label
  const lineAmount = cell('lineAmount')
  if (lineAmount) {
    const read = readAmount(lineAmount, 'Montant de la ligne', { allowNegative: true })
    if ('error' in read) return fail(read.error)
    row.lineAmountCents = Math.abs(read.cents)
  }
  return row
}

/** Reads the text of a CSV file of tags. Throws a French ValidationError when the file as a whole is unusable. */
export function parseAnalyticImportText(text: string): ParsedAnalyticImport {
  const content = text.replace(/^﻿/, '').trimEnd()
  if (!content.trim()) throw new ValidationError(`Le fichier est vide. La première ligne est l'en-tête, par exemple ${ANALYTIC_IMPORT_HEADER}.`)
  // Before Papa Parse builds every row in memory
  assertCsvWithinLimits(content, MAX_ANALYTIC_IMPORT_ROWS)
  const delimiter = detectDelimiter(content)
  const parsed = Papa.parse<string[]>(content, { delimiter, skipEmptyLines: false })
  const quoteError = parsed.errors.find((e) => e.type === 'Quotes')
  if (quoteError) {
    const line = typeof quoteError.row === 'number' ? quoteError.row + 1 : null
    throw new ValidationError(`Fichier CSV illisible${line ? ` à la ligne ${line}` : ''} : un guillemet n'est pas refermé.`)
  }
  const records = parsed.data
  const headerIndex = records.findIndex((r) => r.some((c) => c.trim() !== ''))
  const mapping = mapColumns(records[headerIndex])
  const rows: AnalyticImportRow[] = []
  for (let i = headerIndex + 1; i < records.length; i++) {
    const cells = records[i]
    if (cells.every((c) => c.trim() === '')) continue
    rows.push(readRow(cells, mapping, i + 1))
  }
  if (rows.length === 0) throw new ValidationError("Le fichier n'a que son en-tête : ajoutez une ligne par étiquette à donner.")
  if (rows.length > MAX_ANALYTIC_IMPORT_ROWS) {
    throw new ValidationError(`Fichier trop long : ${MAX_ANALYTIC_IMPORT_ROWS.toLocaleString('fr-FR')} lignes au plus. Découpez-le en plusieurs fichiers.`)
  }
  return { delimiter, rows }
}

/** Refuses a file over MAX_ANALYTIC_IMPORT_BYTES, before it is read. */
export function assertAnalyticImportSize(bytes: number): void {
  if (bytes > MAX_ANALYTIC_IMPORT_BYTES) {
    throw new ValidationError(`Fichier trop volumineux (maximum ${MAX_ANALYTIC_IMPORT_BYTES / 1024 / 1024} Mo). Découpez-le en plusieurs fichiers.`)
  }
}

/** Reads an uploaded CSV file of tags (bytes as received). */
export function parseAnalyticImport(bytes: Uint8Array): ParsedAnalyticImport {
  assertAnalyticImportSize(bytes.length)
  if (looksBinary(bytes)) throw new ValidationError("Ce fichier n'est pas un fichier CSV : enregistrez la feuille au format CSV (séparateur point-virgule).")
  return parseAnalyticImportText(decodeText(bytes).text)
}
