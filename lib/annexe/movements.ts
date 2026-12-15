/**
 * Movements of fixed assets and depreciation over a fiscal year, read from
 * the validated entries of the year (pure module, amounts in cents).
 *
 * The year's entries hold the whole story of an account: the opening
 * entry (journal AN, or RAN / OU from an imported FEC) gives the value at
 * the start, the other entries the movements, so the value at the end is
 * the balance the balance sheet shows (PCG art. 832-1: "le montant brut à
 * la clôture de l'exercice est la somme algébrique des colonnes
 * précédentes"). The closing entry (CL) never touches classes 1 to 5.
 *
 * Classification of a movement on a gross account (20 to 27), following
 * the columns of 2054-SD and of the table of PCG art. 832-2:
 * - debit in an entry that credits an écart de réévaluation (105): increase
 *   from a revaluation;
 * - other debit: acquisition, creation, contribution or transfer in;
 * - credit in an entry that debits another gross fixed asset account:
 *   transfer from one line to another (virement de poste à poste, an asset
 *   in progress put in service);
 * - other credit: disposal or retirement (cession, mise hors service).
 * On a depreciation account (28): credit, allowance of the year; debit,
 * depreciation of items that left the assets, or a reversal.
 *
 * An entry and its contre-passation, both in the year, cancel out and are
 * left out, so a mistaken acquisition reversed is not shown as a disposal.
 */

import { formHeading, isOtherMillesime, nearestHeldMillesime } from '@/lib/forms/millesime'
import { fixedAssetFormBoxes, form2033CDepreciation, form2033CFixedAssets, form2054FixedAssets, form2055Depreciation, type FixedAssetForm, type PartsOfBoxes, type T2054_COMPONENTS } from '@kledg/law'
import { wholeEuros } from '@/lib/liasse/cells'
import { liasseMillesimeOf } from '@/lib/corporate-tax/rules'
import {
  isDepreciationAccount,
  isGrossFixedAssetAccount,
  lineOf,
  type AssetColumn,
  type DepreciationColumn,
  type FormEntryDef,
  type SimplifiedAssetColumn,
} from './fixed-asset-forms'

export interface LedgerLine {
  entryId: string
  /** The entry this one reverses (contre-passation), if any. */
  reversalOfId: string | null
  /** The entry is an opening entry (à-nouveaux). */
  opening: boolean
  code: string
  debitCents: number
  creditCents: number
}

export interface AssetAccountMovement {
  code: string
  openingCents: number
  revaluationCents: number
  increaseCents: number
  transferOutCents: number
  disposalCents: number
  closingCents: number
}

export interface DepreciationAccountMovement {
  code: string
  openingCents: number
  allowanceCents: number
  decreaseCents: number
  closingCents: number
}

/** Entries cancelled by a contre-passation of the same year, and those reversals. */
export function cancelledEntries(lines: readonly LedgerLine[]): Set<string> {
  const ids = new Set(lines.map((l) => l.entryId))
  const cancelled = new Set<string>()
  for (const l of lines) {
    if (l.reversalOfId && ids.has(l.reversalOfId)) {
      cancelled.add(l.entryId)
      cancelled.add(l.reversalOfId)
    }
  }
  return cancelled
}

/** Movements of every gross fixed asset account and depreciation account found in `lines`. */
export function accountMovements(lines: readonly LedgerLine[]): { assets: AssetAccountMovement[]; depreciation: DepreciationAccountMovement[] } {
  const cancelled = cancelledEntries(lines)
  const byEntry = new Map<string, LedgerLine[]>()
  for (const l of lines) byEntry.set(l.entryId, [...(byEntry.get(l.entryId) ?? []), l])

  const assets = new Map<string, AssetAccountMovement>()
  const depreciation = new Map<string, DepreciationAccountMovement>()
  for (const l of lines) {
    if (cancelled.has(l.entryId)) continue
    if (isGrossFixedAssetAccount(l.code)) {
      const m = assets.get(l.code) ?? { code: l.code, openingCents: 0, revaluationCents: 0, increaseCents: 0, transferOutCents: 0, disposalCents: 0, closingCents: 0 }
      const siblings = byEntry.get(l.entryId) ?? []
      if (l.opening) {
        m.openingCents += l.debitCents - l.creditCents
      } else {
        if (l.debitCents > 0) {
          const revalued = siblings.some((o) => o.code.startsWith('105') && o.creditCents > 0)
          if (revalued) m.revaluationCents += l.debitCents
          else m.increaseCents += l.debitCents
        }
        if (l.creditCents > 0) {
          const transfer = siblings.some((o) => o !== l && o.code !== l.code && isGrossFixedAssetAccount(o.code) && o.debitCents > 0)
          if (transfer) m.transferOutCents += l.creditCents
          else m.disposalCents += l.creditCents
        }
      }
      m.closingCents = m.openingCents + m.revaluationCents + m.increaseCents - m.transferOutCents - m.disposalCents
      assets.set(l.code, m)
    } else if (isDepreciationAccount(l.code)) {
      const m = depreciation.get(l.code) ?? { code: l.code, openingCents: 0, allowanceCents: 0, decreaseCents: 0, closingCents: 0 }
      if (l.opening) m.openingCents += l.creditCents - l.debitCents
      else {
        m.allowanceCents += l.creditCents
        m.decreaseCents += l.debitCents
      }
      m.closingCents = m.openingCents + m.allowanceCents - m.decreaseCents
      depreciation.set(l.code, m)
    }
  }
  const byCode = <T extends { code: string }>(map: Map<string, T>) => [...map.values()].sort((x, y) => x.code.localeCompare(y.code))
  return { assets: byCode(assets), depreciation: byCode(depreciation) }
}

export interface FormRow<C extends string> {
  id: string
  label: string
  isTotal: boolean
  /** Box code of each column on the official form. */
  codes: Partial<Record<C, string>>
  amounts: Record<C, number | null>
  /**
   * The boxes of the form, in whole euros (notice 2032-NOT-SD, "Les arrondis
   * fiscaux": 0,50 counts for 1): the movement columns of a line rounded, its
   * amount at the end computed from the rounded columns, and a total adding
   * the rounded lines, as form2054FixedAssets, form2055Depreciation and
   * form2033CFixedAssets of @kledg/law do. `amounts` keeps the cents of the
   * books for the checks and the annexe.
   */
  boxes: Record<C, number | null>
  /** Accounts read for the line (empty for totals). */
  accounts: string[]
}

/**
 * The box of each line and column of a table (@kledg/law
 * `fixedAssetFormBoxes`), for the millésime of the closing `asOf`, the
 * nearest one held otherwise (formMillesime), by the line ids of
 * fixed-asset-forms.ts.
 */
function formBoxes<C extends string>(table: FixedAssetForm, asOf: string): (lineId: string) => Partial<Record<C, string>> {
  const { millesime } = formMillesime(asOf, (m) => fixedAssetFormBoxes({ millesime: m, table }).available)
  const law = fixedAssetFormBoxes({ millesime, table })
  if (!law.available) throw new Error(`Kledg ne connaît pas les cases du tableau ${table} (millésime ${millesime}).`)
  const byLine = new Map(law.lines.map((l) => [l.line, l.boxes as Partial<Record<C, string>>]))
  return (lineId) => {
    const boxes = byLine.get(lineId)
    if (!boxes) throw new Error(`Ligne ${lineId} absente du tableau ${table} (millésime ${millesime}).`)
    return boxes
  }
}

function rows<C extends string>(
  form: readonly FormEntryDef<C>[],
  table: FixedAssetForm,
  columns: readonly C[],
  amountsByAccount: Array<{ code: string; amounts: Partial<Record<C, number>> }>,
  /** The amount at the end from the rounded columns of a line. */
  closingOf: (box: (column: C) => number) => number,
  /** The closing day: the rounding of CGI art. 1649 undecies in force then. */
  asOf: string,
  nullColumns: readonly C[] = [],
): FormRow<C>[] {
  const empty = () => Object.fromEntries(columns.map((c) => [c, nullColumns.includes(c) ? null : 0])) as Record<C, number | null>
  const codesOf = formBoxes<C>(table, asOf)
  const lineRows = new Map<string, FormRow<C>>()
  for (const entry of form) {
    if (entry.kind === 'line') lineRows.set(entry.id, { id: entry.id, label: entry.label, isTotal: false, codes: codesOf(entry.id), amounts: empty(), boxes: empty(), accounts: [] })
  }
  for (const account of amountsByAccount) {
    const def = lineOf(form, account.code)
    if (!def) continue
    const row = lineRows.get(def.id)!
    row.accounts.push(account.code)
    for (const c of columns) {
      if (nullColumns.includes(c)) continue
      row.amounts[c] = (row.amounts[c] ?? 0) + (account.amounts[c] ?? 0)
    }
  }
  for (const row of lineRows.values()) {
    for (const c of columns) {
      if (nullColumns.includes(c) || c === ('closing' as C)) continue
      row.boxes[c] = wholeEuros(row.amounts[c] ?? 0, asOf)
    }
    row.boxes['closing' as C] = closingOf((column) => row.boxes[column] ?? 0)
  }
  return form.map((entry) => {
    if (entry.kind === 'line') return lineRows.get(entry.id)!
    const amounts = empty()
    const boxes = empty()
    for (const id of entry.of) {
      const part = lineRows.get(id)
      if (!part) continue
      for (const c of columns) {
        if (nullColumns.includes(c)) continue
        amounts[c] = (amounts[c] ?? 0) + (part.amounts[c] ?? 0)
        boxes[c] = (boxes[c] ?? 0) + (part.boxes[c] ?? 0)
      }
    }
    return { id: entry.id, label: entry.label, isTotal: true, codes: codesOf(entry.id), amounts, boxes, accounts: [] }
  })
}

const COLUMNS_2054: readonly AssetColumn[] = ['opening', 'revaluation', 'increase', 'transferOut', 'disposal', 'closing', 'origin']
const COLUMNS_DEPRECIATION: readonly DepreciationColumn[] = ['opening', 'allowance', 'decrease', 'closing']
const COLUMNS_2033C: readonly SimplifiedAssetColumn[] = ['opening', 'increase', 'decrease', 'closing']

/**
 * Rows of 2054-SD. The original value of revalued items (cadre B, column 4)
 * is not in the books: Kledg does not follow a legal revaluation item by
 * item. `originCents` is what the user typed by line (lib/liasse/answers.ts,
 * grid origin2054); without it the column stays empty (null).
 */
export function form2054Rows(form: readonly FormEntryDef<AssetColumn>[], assets: readonly AssetAccountMovement[], asOf: string, originCents?: Readonly<Record<string, number>> | null): FormRow<AssetColumn>[] {
  const built = rows(
    form,
    '2054',
    COLUMNS_2054,
    assets.map((m) => ({
      code: m.code,
      amounts: { opening: m.openingCents, revaluation: m.revaluationCents, increase: m.increaseCents, transferOut: m.transferOutCents, disposal: m.disposalCents, closing: m.closingCents },
    })),
    (box) => box('opening') + box('revaluation') + box('increase') - box('transferOut') - box('disposal'),
    asOf,
    ['origin'],
  )
  const withOrigin = !!originCents && Object.keys(originCents).length > 0
  const byId = new Map(built.map((r) => [r.id, r]))
  if (withOrigin) {
    for (const entry of form) {
      const target = byId.get(entry.id)!
      const parts = entry.kind === 'line' ? [entry.id] : entry.of
      // A line: the typed amount rounded; a total: its lines (form2054FixedAssets below)
      target.amounts.origin = parts.reduce((sum, id) => sum + (originCents[id] ?? 0), 0)
      if (entry.kind === 'line') target.boxes.origin = wholeEuros(originCents[entry.id] ?? 0, asOf)
    }
  }
  // The end of each line and the totals, from the rounded boxes of the lines (form2054FixedAssets of @kledg/law)
  const law = form2054FixedAssets({ millesime: formMillesime(asOf, held2054).millesime, boxes: lineBoxes2054(built) })
  if (!law.available) throw new Error(`Kledg ne connaît pas les règles du formulaire 2054-SD (millésime ${law.millesime}).`)
  const lines = law.lines as Record<string, number>
  for (const row of built) {
    for (const c of COLUMNS_2054) {
      if (row.isTotal ? c === 'origin' && !withOrigin : c !== 'closing') continue
      const code = row.codes[c]
      if (code) row.boxes[c] = lines[code] ?? null
    }
  }
  return built
}

/** The boxes of the lines of 2054-SD (not the totals nor the end of a line), in cents of whole euros, as form2054FixedAssets takes them. */
function lineBoxes2054(rows2054: readonly FormRow<AssetColumn>[]): Record<string, number> {
  const boxes: Record<string, number> = {}
  for (const row of rows2054) {
    if (row.isTotal) continue
    for (const c of COLUMNS_2054) {
      const code = row.codes[c]
      const box = row.boxes[c]
      if (c !== 'closing' && code && box !== null) boxes[code] = box * 100
    }
  }
  return boxes
}

/**
 * The « dont composants » boxes of 2054-SD cadre A (L9, M1, M2, M3, typed by
 * the user, in cents): each rounded to the euro and checked against the
 * gross value at the opening of its line (form2054FixedAssets of @kledg/law,
 * option `components`, T2054_COMPONENTS).
 */
export function form2054Components(rows2054: readonly FormRow<AssetColumn>[], asOf: string, componentsCents: Readonly<Record<string, number>>): PartsOfBoxes<keyof typeof T2054_COMPONENTS> {
  const law = form2054FixedAssets({ millesime: formMillesime(asOf, held2054).millesime, boxes: lineBoxes2054(rows2054), components: componentsCents })
  if (!law.available || !law.components) throw new Error(`Kledg ne connaît pas les règles du formulaire 2054-SD (millésime ${law.millesime}).`)
  return law.components
}

const held2054 = (millesime: number) => form2054FixedAssets({ millesime, boxes: {} }).available
const held2033C = (millesime: number) => form2033CFixedAssets({ millesime, openingCents: [], increasesCents: [], decreasesCents: [] }).available

/**
 * The millésime of the forms of a closing (liasseMillesimeOf) when
 * @kledg/law holds the form, else the nearest one it holds (as the
 * disposals of fixed-asset-report.ts); `notice` says so.
 */
function formMillesime(asOf: string, held: (millesime: number) => boolean): { millesime: number; notice: string | null } {
  const wanted = liasseMillesimeOf(asOf)
  const choice = nearestHeldMillesime(wanted, held)
  if (!choice) return { millesime: wanted, notice: null }
  return { millesime: choice.millesime, notice: isOtherMillesime(choice) ? `${formHeading('2054-SD et 2033-C-SD', choice, 'Formulaires')}\u00a0: les totaux des immobilisations suivent ceux du millésime ${choice.millesime}.` : null }
}

/** Why the totals of 2054-SD and 2033-C-SD follow another millésime than the closing's; null when they follow its own. */
export function fixedAssetFormsNotice(asOf: string): string | null {
  return formMillesime(asOf, held2054).notice
}

/**
 * Rows of 2055-SD cadre A or 2033-C-SD cadre II. The boxes of the lines are
 * the rounded amounts; the end of each 2055 line and the totals of both
 * forms come from those boxes through @kledg/law (form2055Depreciation,
 * form2033CDepreciation), the forms of the closing's millésime.
 */
export function depreciationRows(form: readonly FormEntryDef<DepreciationColumn>[], accounts: readonly DepreciationAccountMovement[], asOf: string, kind: '2055' | '2033C'): FormRow<DepreciationColumn>[] {
  const built = rows(
    form,
    kind === '2055' ? '2055' : '2033C-depreciation',
    COLUMNS_DEPRECIATION,
    accounts.map((m) => ({ code: m.code, amounts: { opening: m.openingCents, allowance: m.allowanceCents, decrease: m.decreaseCents, closing: m.closingCents } })),
    (box) => box('opening') + box('allowance') - box('decrease'),
    asOf,
  )
  const lineRows = built.filter((r) => !r.isTotal)
  let lines: Record<string, number>
  if (kind === '2055') {
    const boxes: Record<string, number> = {}
    for (const row of lineRows) {
      for (const c of COLUMNS_DEPRECIATION) {
        const code = row.codes[c]
        const box = row.boxes[c]
        if (c !== 'closing' && code && box !== null) boxes[code] = box * 100
      }
    }
    const law = form2055Depreciation({ millesime: formMillesime(asOf, held2055).millesime, boxes })
    if (!law.available) throw new Error(`Kledg ne connaît pas les règles du formulaire 2055-SD (millésime ${law.millesime}).`)
    lines = law.lines as Record<string, number>
  } else {
    const cents = (c: DepreciationColumn) => lineRows.map((r) => (r.boxes[c] ?? 0) * 100)
    const law = form2033CDepreciation({ millesime: formMillesime(asOf, held2033CDepreciation).millesime, openingCents: cents('opening'), increasesCents: cents('allowance'), decreasesCents: cents('decrease') })
    if (!law.available) throw new Error(`Kledg ne connaît pas les règles du formulaire 2033-C-SD (millésime ${law.millesime}).`)
    lines = law.lines as Record<string, number>
  }
  for (const row of built) {
    for (const c of COLUMNS_DEPRECIATION) {
      // 2055: the end of each line and every total; 2033-C cadre II: the totals
      if (!row.isTotal && (kind === '2033C' || c !== 'closing')) continue
      const code = row.codes[c]
      if (code && code in lines) row.boxes[c] = lines[code]
    }
  }
  return built
}

const held2055 = (millesime: number) => form2055Depreciation({ millesime, boxes: {} }).available
const held2033CDepreciation = (millesime: number) => form2033CDepreciation({ millesime, openingCents: [], increasesCents: [], decreasesCents: [] }).available

/** Rows of 2033-C-SD cadre I: one increase column (revaluations included) and one decrease column (transfers included). */
export function form2033cRows(form: readonly FormEntryDef<SimplifiedAssetColumn>[], assets: readonly AssetAccountMovement[], asOf: string): FormRow<SimplifiedAssetColumn>[] {
  const built = rows(
    form,
    '2033C-assets',
    COLUMNS_2033C,
    assets.map((m) => ({
      code: m.code,
      amounts: { opening: m.openingCents, increase: m.revaluationCents + m.increaseCents, decrease: m.transferOutCents + m.disposalCents, closing: m.closingCents },
    })),
    (box) => box('opening') + box('increase') - box('decrease'),
    asOf,
  )
  // Totals 490 to 496 from the rounded lines (form2033CFixedAssets of @kledg/law)
  const lines = built.filter((r) => !r.isTotal)
  const cents = (c: SimplifiedAssetColumn) => lines.map((r) => (r.boxes[c] ?? 0) * 100)
  const law = form2033CFixedAssets({ millesime: formMillesime(asOf, held2033C).millesime, openingCents: cents('opening'), increasesCents: cents('increase'), decreasesCents: cents('decrease') })
  if (!law.available) throw new Error(`Kledg ne connaît pas les règles du formulaire 2033-C-SD (millésime ${law.millesime}).`)
  const totals = law.lines as Record<string, number>
  for (const row of built) {
    if (!row.isTotal) continue
    for (const c of COLUMNS_2033C) {
      const code = row.codes[c]
      if (code) row.boxes[c] = totals[code] ?? null
    }
  }
  return built
}

/** The amount of a row's column, 0 when absent. */
export function amountOf<C extends string>(rowsOfForm: readonly FormRow<C>[], id: string, column: C): number {
  return rowsOfForm.find((r) => r.id === id)?.amounts[column] ?? 0
}
