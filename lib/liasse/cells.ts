/**
 * The cells of a table of the liasse fiscale (pure, usable by the client):
 * each box of an official form is either computed from the validated
 * entries or a record Kledg holds (with its box code and where it comes
 * from), or listed as to fill by hand with the reason. Kledg never puts a
 * value in a box the books do not give: what they do not say is flagged,
 * not guessed (docs/liasse-fiscale.md).
 */

import * as Cgi_1649_undecies from '@kledg/law/Cgi_1649_undecies'
import { cents as centsOf, date, money, textInForce, cents, type Money } from '@kledg/law/valeurs'

/**
 * What a cell holds: an amount in whole euros, a count, a percentage in
 * hundredths, a number of months, a yes or no, a text.
 *
 * Amounts are whole euros, as the tables take them (notice 2032-NOT-SD,
 * "Les arrondis fiscaux": every amount is rounded to the nearest euro, 0,50
 * counting for 1; CGI art. 1649 undecies,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006306979).
 * A total adds the rounded amounts of its lines, never the cents: the
 * tables carry no cents, totals included, so a total is the sum of the
 * boxes printed above it. The builders take the totals of the forms from
 * the compiled form modules of @kledg/law (lawModule).
 */
export type CellValue =
  | { kind: 'amount'; euros: number }
  | { kind: 'count'; value: number }
  | { kind: 'percent'; hundredths: number }
  | { kind: 'months'; value: number }
  | { kind: 'flag'; value: boolean }
  | { kind: 'text'; value: string }

/**
 * Where a computed value comes from: the validated entries of the year
 * (books), a record of the company (company information, shareholders,
 * provisions register, group), the impôt sur les sociétés worksheet, or an
 * answer the user gave (annexe, approval). "manual": nothing in Kledg says it.
 */
export type CellSource = 'books' | 'record' | 'worksheet' | 'answer' | 'manual'

export interface LiasseCell {
  /** Box code printed on the form; null when the form prints none (2065-SD, identification). */
  box: string | null
  /** Column of a grid row, or the label of a field. */
  label: string
  /** Null: to fill by hand. */
  value: CellValue | null
  source: CellSource
  /** Accounts read (books). */
  accounts?: string[]
  /** Why a cell is to fill by hand, or the assumption behind a computed one (French). */
  note?: string
  /**
   * A computed total that adds cells to fill by hand: the value covers the
   * computed cells only, and these boxes are still to add.
   */
  pending?: string[]
  /** A figure of the books that helps fill a cell by hand (never the answer itself). */
  hint?: CellValue
}

export interface LiasseRow {
  id: string
  label: string
  total?: boolean
  cells: LiasseCell[]
}

export interface LiasseSection {
  id: string
  title: string
  /** Column headings of a grid; null for a list of fields (one cell per row). */
  columns: string[] | null
  rows: LiasseRow[]
  note?: string
}

export interface LiasseCheck {
  id: string
  label: string
  ok: boolean
  /** French explanation when it differs, or when it cannot be checked. */
  message: string | null
}

export interface LiasseForm {
  /** "2033-D", "2065"... */
  id: string
  /** Official number, "2033-D-SD". */
  number: string
  title: string
  sections: LiasseSection[]
  checks: LiasseCheck[]
  warnings: string[]
  /** Whether the form is to file, and why not (below a threshold, nothing to declare: "Néant"). */
  required: { value: boolean; reason: string | null }
}

/**
 * The compiled module of a table of the liasse for the millésime of the
 * liasse (each builder takes it: `liasseMillesimeOf` of the closing, the
 * nearest one held), from the millésime-to-module map of the builder; throws
 * when no module is held for it, so a total is never computed locally. The
 * box codes of the builders are those of the 2026 forms, and of the 2025
 * forms where they differ.
 */
export function lawModule<M>(modules: Readonly<Record<number, M>>, millesime: number, form: string): M {
  const m = modules[millesime]
  if (!m) throw new Error(`Kledg ne connaît pas les règles du formulaire ${form} (millésime ${millesime}).`)
  return m
}

/** A box a table module computes, in whole euros (the scopes add the amounts rounded to the euro). */
export const lawEuros = (m: Money): number => cents(m) / 100

/** The beginnings of an account number, as the scopes that place an account take them ('6061': 6, 60, 606, 6061). */
export function accountStarts(account: string): bigint[] {
  if (!/^[1-9]\d{0,17}$/.test(account)) throw new RangeError(`account must be an account number (digits, not starting with 0), got ${account}`)
  return Array.from({ length: account.length }, (_, k) => BigInt(account.slice(0, k + 1)))
}

/**
 * Cents to the nearest euro, half a euro counting for one; a negative amount
 * rounds like its absolute value (-2,50 gives -3): CGI art. 1649 undecies,
 * `Cgi_1649_undecies.arrondiDeLaBase` of @kledg/law; notice 2032-NOT-SD 2026, "Les arrondis
 * fiscaux". `asOf`: the closing day (`liasseDay` for a builder that knows
 * the millésime only). Throws when the law holds no text for the day.
 */
export function wholeEuros(cents: number, asOf: string): number {
  if (textInForce(Cgi_1649_undecies, asOf) === null) throw new Error(`Kledg ne connaît pas la règle d’arrondi des bases d’imposition (CGI, art. 1649 undecies) en vigueur le ${asOf}.`)
  const euros = centsOf(Cgi_1649_undecies.arrondiDeLaBase({ dateAppreciationIn: date(asOf), montantIn: money(cents) }).montantArrondi) / 100
  return euros === 0 ? 0 : euros
}

/** The first closing day a liasse of `millesime` covers (31 December of the year before, as `liasseMillesimeOf`): the day its amounts are rounded at. */
export const liasseDay = (millesime: number): string => `${millesime - 1}-12-31`

/** An amount of the books (cents), rounded to the euro for its box. */
export const amount = (cents: number, asOf: string): CellValue => ({ kind: 'amount', euros: wholeEuros(cents, asOf) })
/** An amount already in whole euros: a total or a difference of rounded boxes. */
export const eurosAmount = (euros: number): CellValue => ({ kind: 'amount', euros })
export const count = (value: number): CellValue => ({ kind: 'count', value })
export const text = (value: string): CellValue => ({ kind: 'text', value })
export const flag = (value: boolean): CellValue => ({ kind: 'flag', value })
export const percent = (hundredths: number): CellValue => ({ kind: 'percent', hundredths })
export const months = (value: number): CellValue => ({ kind: 'months', value })

/** A computed cell. */
export function cell(
  box: string | null,
  label: string,
  value: CellValue,
  source: Exclude<CellSource, 'manual'>,
  extra: Partial<Pick<LiasseCell, 'accounts' | 'note' | 'pending'>> = {},
): LiasseCell {
  return { box, label, value, source, ...extra }
}

/** A cell to fill by hand, with the reason and, when the books help, a figure to start from. */
export function manual(box: string | null, label: string, note: string, hint?: CellValue): LiasseCell {
  return { box, label, value: null, source: 'manual', note, ...(hint ? { hint } : {}) }
}

/** A row holding one field, labelled like its cell. */
export function field(id: string, c: LiasseCell): LiasseRow {
  return { id, label: c.label, cells: [c] }
}

/**
 * The sum of amount cells, in whole euros: the rounded lines are added, not
 * their cents. Cells to fill by hand count as zero and are listed in
 * `pending`, so a total never hides a box still empty.
 */
export function sumCells(box: string | null, label: string, parts: readonly LiasseCell[], source: Exclude<CellSource, 'manual'> = 'books'): LiasseCell {
  let euros = 0
  const pending: string[] = []
  for (const p of parts) {
    if (p.value?.kind === 'amount') euros += p.value.euros
    else if (p.value === null) pending.push(p.box ?? p.label)
    pending.push(...(p.pending ?? []))
  }
  return { box, label, value: eurosAmount(euros), source, ...(pending.length > 0 ? { pending } : {}) }
}

/** The whole euros of an amount cell; null when it holds no amount. */
export const eurosOf = (c: LiasseCell | undefined): number | null => (c?.value?.kind === 'amount' ? c.value.euros : null)

/** Every cell of a form, in order. */
export function cellsOf(form: LiasseForm): Array<{ section: LiasseSection; row: LiasseRow; cell: LiasseCell }> {
  return form.sections.flatMap((section) => section.rows.flatMap((row) => row.cells.map((c) => ({ section, row, cell: c }))))
}

/** The cell carrying a box code, searched through the form. */
export function cellByBox(form: LiasseForm, box: string): LiasseCell | undefined {
  return cellsOf(form).find((x) => x.cell.box === box)?.cell
}

export function check(id: string, label: string, ok: boolean, message: string | null): LiasseCheck {
  return { id, label, ok, message: ok ? null : message }
}

/** Counts of a form: cells computed and cells to fill by hand. */
export function coverageOf(form: LiasseForm): { computed: number; manual: number } {
  const all = cellsOf(form)
  const manualCells = all.filter((x) => x.cell.value === null).length
  return { computed: all.length - manualCells, manual: manualCells }
}
