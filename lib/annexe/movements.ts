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
import * as F2033C2025 from '@kledg/law/F2033_2025_2033_c'
import * as F2033C2026 from '@kledg/law/F2033_2026_2033_c'
import * as F2054_2025 from '@kledg/law/F2050_2025_2054'
import * as F2054_2026 from '@kledg/law/F2050_2026_2054'
import * as F2055_2025 from '@kledg/law/F2050_2025_2055'
import * as F2055_2026 from '@kledg/law/F2050_2026_2055'
import * as F2033CForm from '@kledg/law/F2033_2033_c'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { money, UNIT, type Money } from '@kledg/law/valeurs'
import { lawEuros, wholeEuros } from '@/lib/liasse/cells'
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
   * the rounded lines, as `immobilisations` of the 2054 module,
   * `amortissementsTechniques` of the 2055 module and `immobilisations` of the
   * 2033-C module do. `amounts` keeps the cents of the
   * books for the checks and the annexe.
   */
  boxes: Record<C, number | null>
  /** Accounts read for the line (empty for totals). */
  accounts: string[]
}

// LAW-IN-KLEDG: the millésimes of the 2054-SD, 2055-SD and 2033-C-SD held (2025 and 2026), each to its module, for the scopes whose postes, columns and boxes differ by millésime; F2033_2033_c dispatches the totals of the 2033-C-SD
const F2054 = { 2025: { ColonneDuTableau: F2054_2025.ColonneDuTableau, PosteDuTableau: F2054_2025.PosteDuTableau, casesDesComposants: F2054_2025.casesDesComposants, caseDuPoste: F2054_2025.caseDuPoste, dontComposants: F2054_2025.dontComposants, immobilisations: F2054_2025.immobilisations }, 2026: { ColonneDuTableau: F2054_2026.ColonneDuTableau, PosteDuTableau: F2054_2026.PosteDuTableau, casesDesComposants: F2054_2026.casesDesComposants, caseDuPoste: F2054_2026.caseDuPoste, dontComposants: F2054_2026.dontComposants, immobilisations: F2054_2026.immobilisations } }
const F2055 = { 2025: { ColonneDuCadreA: F2055_2025.ColonneDuCadreA, PosteDuCadreA: F2055_2025.PosteDuCadreA, amortissementsTechniques: F2055_2025.amortissementsTechniques, caseDuPoste: F2055_2025.caseDuPoste }, 2026: { ColonneDuCadreA: F2055_2026.ColonneDuCadreA, PosteDuCadreA: F2055_2026.PosteDuCadreA, amortissementsTechniques: F2055_2026.amortissementsTechniques, caseDuPoste: F2055_2026.caseDuPoste } }
const F2033C = { 2025: { ColonneDuCadre: F2033C2025.ColonneDuCadre, PosteDesAmortissements: F2033C2025.PosteDesAmortissements, PosteDesImmobilisations: F2033C2025.PosteDesImmobilisations, caseDesAmortissements: F2033C2025.caseDesAmortissements, caseDesImmobilisations: F2033C2025.caseDesImmobilisations }, 2026: { ColonneDuCadre: F2033C2026.ColonneDuCadre, PosteDesAmortissements: F2033C2026.PosteDesAmortissements, PosteDesImmobilisations: F2033C2026.PosteDesImmobilisations, caseDesAmortissements: F2033C2026.caseDesAmortissements, caseDesImmobilisations: F2033C2026.caseDesImmobilisations } }

/** A table of fixed assets or depreciation whose boxes the modules give by line. */
type FixedAssetForm = '2054' | '2055' | '2033C-assets' | '2033C-depreciation'

/** The line ids of fixed-asset-forms.ts, by the postes of the modules. */
const POSTE_IDS: Record<string, string> = {
  FraisDEtablissement: 'establishment', AutresIncorporelles: 'otherIntangible', FondsCommercial: 'goodwill', Terrains: 'land',
  ConstructionsSurSolPropre: 'buildingsOwn', ConstructionsSurSolDAutrui: 'buildingsOther', Constructions: 'buildings',
  AmenagementsDesConstructions: 'buildingFixtures', InstallationsTechniques: 'equipment', AmenagementsDivers: 'generalFixtures',
  MaterielDeTransport: 'transport', MaterielDeBureau: 'office', AutresCorporelles: 'otherTangible', CorporellesEnCours: 'inProgress',
  AvancesEtAcomptes: 'advances', TotalCorporelles: 'tangibleTotal', TotalIncorporelles: 'intangibleTotal', MiseEnEquivalence: 'equityMethod',
  AutresParticipations: 'otherParticipations', AutresTitres: 'otherSecurities', PretsEtAutres: 'loans', TotalFinancieres: 'financialTotal',
  TotalGeneral: 'grandTotal', Financieres: 'financial',
}
/** The column ids of fixed-asset-forms.ts, by the columns of the modules. */
const COLUMN_IDS: Record<string, string> = {
  Debut: 'opening', Reevaluations: 'revaluation', Augmentations: 'increase', Virements: 'transferOut', Cessions: 'disposal',
  Fin: 'closing', ValeurDOrigine: 'origin', Dotations: 'allowance', Diminutions: 'decrease',
}

/** The boxes of each poste and column of a table, by line and column id; `increase` renamed for 2033-C cadre II, whose second column is the allowances. */
function tableLines<P, C extends { tag: string }>(
  postes: Readonly<Record<string, (v: typeof UNIT) => P>>,
  colonnes: Readonly<Record<string, (v: typeof UNIT) => C>>,
  posteTag: (p: P) => string,
  boxOf: (p: P, c: C) => string,
  renameIncrease?: string,
): Map<string, Record<string, string>> {
  return new Map(
    Object.values(postes).map((make) => {
      const poste = make(UNIT)
      const boxes: Record<string, string> = {}
      for (const makeColumn of Object.values(colonnes)) {
        const column = makeColumn(UNIT)
        const id = COLUMN_IDS[column.tag]!
        boxes[id === 'increase' && renameIncrease ? renameIncrease : id] = boxOf(poste, column)
      }
      return [POSTE_IDS[posteTag(poste)]!, boxes]
    }),
  )
}

/** The box of each line and column of a table, from the modules (`caseDuPoste`, `caseDesImmobilisations`, `caseDesAmortissements`), « Ø » written 0. */
function fixedAssetFormBoxes(millesime: number, table: FixedAssetForm): Map<string, Record<string, string>> | null {
  const caseOf = (c: { tag: string }) => c.tag.replace(/^Case/, '')
  const pad = (n: bigint) => String(n).padStart(3, '0')
  const tag = (p: { tag: string }) => p.tag
  if (table === '2054') {
    const m = F2054[millesime as keyof typeof F2054]
    return m ? tableLines(m.PosteDuTableau, m.ColonneDuTableau, tag, (p, c) => caseOf(m.caseDuPoste({ posteIn: p, colonneIn: c }).case__1)) : null
  }
  if (table === '2055') {
    const m = F2055[millesime as keyof typeof F2055]
    return m ? tableLines(m.PosteDuCadreA, m.ColonneDuCadreA, tag, (p, c) => caseOf(m.caseDuPoste({ posteIn: p, colonneIn: c }).case__1)) : null
  }
  const m = F2033C[millesime as keyof typeof F2033C]
  if (!m) return null
  if (table === '2033C-assets') return tableLines(m.PosteDesImmobilisations, m.ColonneDuCadre, tag, (p, c) => pad(m.caseDesImmobilisations({ posteIn: p, colonneIn: c }).code))
  return tableLines(m.PosteDesAmortissements, m.ColonneDuCadre, tag, (p, c) => pad(m.caseDesAmortissements({ posteIn: p, colonneIn: c }).code), 'allowance')
}

/**
 * The box of each line and column of a table (`fixedAssetFormBoxes`), for
 * the millésime of the closing `asOf`, the nearest one held otherwise
 * (formMillesime), by the line ids of fixed-asset-forms.ts.
 */
function formBoxes<C extends string>(table: FixedAssetForm, asOf: string): (lineId: string) => Partial<Record<C, string>> {
  const { millesime } = formMillesime(asOf, (m) => fixedAssetFormBoxes(m, table) !== null)
  const byLine = fixedAssetFormBoxes(millesime, table)
  if (!byLine) throw new Error(`Kledg ne connaît pas les cases du tableau ${table} (millésime ${millesime}).`)
  return (lineId) => {
    const boxes = byLine.get(lineId)
    if (!boxes) throw new Error(`Ligne ${lineId} absente du tableau ${table} (millésime ${millesime}).`)
    return boxes as Partial<Record<C, string>>
  }
}

/** A box of a row in cents of whole euros, as the scopes take it (zero when empty). */
const boxMoney = <C extends string>(row: FormRow<C>, column: C): Money => money((row.boxes[column] ?? 0) * 100)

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
      // A line: the typed amount rounded; a total: its lines (`immobilisations` below)
      target.amounts.origin = parts.reduce((sum, id) => sum + (originCents[id] ?? 0), 0)
      if (entry.kind === 'line') target.boxes.origin = wholeEuros(originCents[entry.id] ?? 0, asOf)
    }
  }
  // The end of each line and the totals, from the rounded boxes of the lines (`immobilisations` of the 2054 module)
  const lines = law2054(form, built, formMillesime(asOf, held2054).millesime)
  for (const row of built) {
    for (const c of COLUMNS_2054) {
      if (row.isTotal ? c === 'origin' && !withOrigin : c !== 'closing') continue
      const code = row.codes[c]
      if (code) row.boxes[c] = lines[code] ?? null
    }
  }
  return built
}

/** The lines of a rubrique of a table, in the order of the form. */
const rubriqueRows = <C extends string>(form: readonly FormEntryDef<C>[], built: readonly FormRow<C>[], rubrique: 'intangible' | 'tangible' | 'financial') =>
  form.filter((e) => e.kind === 'line' && e.rubrique === rubrique).map((e) => built.find((r) => r.id === e.id)!)

/** Writes the totals of a group of columns under the boxes of a total row. */
const totalBoxes = <C extends string>(row: FormRow<C> | undefined, totals: Partial<Record<C, Money>>): Record<string, number> =>
  Object.fromEntries(
    Object.entries(totals)
      .filter(([column]) => row?.codes[column as C])
      .map(([column, total]) => [row!.codes[column as C]!, lawEuros(total as Money)]),
  )

/**
 * 2054-SD by `immobilisations` of the 2054 module, from the rounded boxes
 * of the lines (the origin column too; the end of a line is computed): the
 * end of each line and the totals III, IV and général, in whole euros, by box.
 */
function law2054(form: readonly FormEntryDef<AssetColumn>[], built: readonly FormRow<AssetColumn>[], millesime: number): Record<string, number> {
  const m = F2054[millesime as keyof typeof F2054]
  if (!m) throw new Error(`Kledg ne connaît pas les règles du formulaire 2054-SD (millésime ${millesime}).`)
  const [intangible, tangible, financial] = (['intangible', 'tangible', 'financial'] as const).map((r) => rubriqueRows(form, built, r))
  const col = (rows: readonly FormRow<AssetColumn>[], c: AssetColumn) => rows.map((r) => boxMoney(r, c))
  const r = m.immobilisations({
    incorporellesDebutIn: col(intangible, 'opening'),
    incorporellesReevaluationsIn: col(intangible, 'revaluation'),
    incorporellesAcquisitionsIn: col(intangible, 'increase'),
    incorporellesVirementsIn: col(intangible, 'transferOut'),
    incorporellesCessionsIn: col(intangible, 'disposal'),
    incorporellesOrigineIn: col(intangible, 'origin'),
    corporellesDebutIn: col(tangible, 'opening'),
    corporellesReevaluationsIn: col(tangible, 'revaluation'),
    corporellesAcquisitionsIn: col(tangible, 'increase'),
    corporellesVirementsIn: col(tangible, 'transferOut'),
    corporellesCessionsIn: col(tangible, 'disposal'),
    corporellesOrigineIn: col(tangible, 'origin'),
    financieresDebutIn: col(financial, 'opening'),
    financieresReevaluationsIn: col(financial, 'revaluation'),
    financieresAcquisitionsIn: col(financial, 'increase'),
    financieresVirementsIn: col(financial, 'transferOut'),
    financieresCessionsIn: col(financial, 'disposal'),
    financieresOrigineIn: col(financial, 'origin'),
  })
  const out: Record<string, number> = {}
  const closings = (rows: readonly FormRow<AssetColumn>[], fin: readonly Money[]) => rows.forEach((row, i) => row.codes.closing && (out[row.codes.closing] = lawEuros(fin[i] ?? money(0))))
  closings(intangible, r.incorporelles.fin)
  closings(tangible, r.corporelles.fin)
  closings(financial, r.financieres.fin)
  const totals = (t: typeof r.corporelles) => ({ opening: t.totalDebut, revaluation: t.totalReevaluations, increase: t.totalAcquisitions, transferOut: t.totalVirements, disposal: t.totalCessions, closing: t.totalFin, origin: t.totalOrigine })
  const totalRow = (id: string) => built.find((x) => x.id === id)
  Object.assign(out, totalBoxes(totalRow('tangibleTotal'), totals(r.corporelles)), totalBoxes(totalRow('financialTotal'), totals(r.financieres)))
  Object.assign(out, totalBoxes(totalRow('grandTotal'), { opening: r.ligne0g, revaluation: r.ligne0h, increase: r.ligne0j, transferOut: r.ligneI4, disposal: r.ligne0k, closing: r.ligne0l, origin: r.ligne0m }))
  return out
}

/** A « dont composants » box, rounded to the euro, and whether it fits in the gross value at the opening of its line. */
export interface ComponentParts {
  lines: Partial<Record<string, number>>
  parts: Array<{ box: string; amount: number; partOf: string[]; partOfAmount: number; within: boolean }>
  allWithin: boolean
}

/**
 * The « dont composants » boxes of 2054-SD cadre A (L9, M1, M2, M3, typed by
 * the user, in cents): each rounded to the euro and checked against the
 * gross value at the opening of its line (`dontComposants` of the 2054
 * module, on the boxes of `casesDesComposants`).
 */
export function form2054Components(rows2054: readonly FormRow<AssetColumn>[], asOf: string, componentsCents: Readonly<Record<string, number>>): ComponentParts {
  const millesime = formMillesime(asOf, held2054).millesime
  const m = F2054[millesime as keyof typeof F2054]
  if (!m) throw new Error(`Kledg ne connaît pas les règles du formulaire 2054-SD (millésime ${millesime}).`)
  // Each « dont composants » box and the box of the line it is part of (L9 in KJ, M1 in KM...): `casesDesComposants` of the module
  const lineOf: Record<string, string> = Object.fromEntries(m.casesDesComposants({}).composants.map((c) => [c.caseDuRenvoi.tag.replace(/^Ligne/, ''), c.caseDuTableau.tag.replace(/^Case/, '')]))
  for (const box of Object.keys(componentsCents)) if (!(box in lineOf)) throw new RangeError(`2054-SD (composants): unknown box ${box}`)
  const opening = (box: string) => {
    const row = rows2054.find((r) => !r.isTotal && r.codes.opening === box)
    return money((row?.boxes.opening ?? 0) * 100)
  }
  const part = (box: string) => money(componentsCents[box] ?? 0, `2054-SD ${box}`)
  // The input of a box: 'L9' to 'ligneL9In', 'KJ' to 'ligneKjIn'
  const inputOf = (box: string) => `ligne${box.charAt(0).toUpperCase()}${box.slice(1).toLowerCase()}In`
  const input = Object.fromEntries(Object.entries(lineOf).flatMap(([box, line]) => [[inputOf(box), part(box)], [inputOf(line), opening(line)]]))
  const r = m.dontComposants(input as never)
  const parts = r.renvois.map((p) => {
    const box = p.caseDuRenvoi.tag.replace(/^Ligne/, '')
    return { box, amount: lawEuros(p.montant), partOf: [lineOf[box] ?? ''], partOfAmount: lawEuros(p.montantDeLaCase), within: p.comprise }
  })
  return { lines: Object.fromEntries(parts.map((p) => [p.box, p.amount])), parts, allWithin: r.renvoisCompris }
}

const held2054 = (millesime: number) => millesime in F2054
const held2033C = (millesime: number) => holdsMillesime(F2033CForm, millesime)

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
 * forms come from those boxes through the modules (`amortissementsTechniques`
 * of the 2055 module, `amortissements` of the 2033-C module), the forms of
 * the closing's millésime.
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
  const col = (rows: readonly FormRow<DepreciationColumn>[], c: DepreciationColumn) => rows.map((r) => boxMoney(r, c))
  const totalRow = (id: string) => built.find((x) => x.id === id)
  let lines: Record<string, number>
  if (kind === '2055') {
    const millesime = formMillesime(asOf, held2055).millesime
    const m = F2055[millesime as keyof typeof F2055]
    if (!m) throw new Error(`Kledg ne connaît pas les règles du formulaire 2055-SD (millésime ${millesime}).`)
    const [intangible, tangible] = (['intangible', 'tangible'] as const).map((r) => rubriqueRows(form, built, r))
    const r = m.amortissementsTechniques({
      incorporellesDebutIn: col(intangible, 'opening'),
      incorporellesDotationsIn: col(intangible, 'allowance'),
      incorporellesDiminutionsIn: col(intangible, 'decrease'),
      corporellesDebutIn: col(tangible, 'opening'),
      corporellesDotationsIn: col(tangible, 'allowance'),
      corporellesDiminutionsIn: col(tangible, 'decrease'),
    })
    lines = {}
    intangible.forEach((row, i) => row.codes.closing && (lines[row.codes.closing] = lawEuros(r.incorporelles.fin[i] ?? money(0))))
    tangible.forEach((row, i) => row.codes.closing && (lines[row.codes.closing] = lawEuros(r.corporelles.fin[i] ?? money(0))))
    const totals = (t: typeof r.corporelles) => ({ opening: t.totalDebut, allowance: t.totalDotations, decrease: t.totalDiminutions, closing: t.totalFin })
    Object.assign(lines, totalBoxes(totalRow('intangibleTotal'), totals(r.incorporelles)), totalBoxes(totalRow('tangibleTotal'), totals(r.corporelles)))
    Object.assign(lines, totalBoxes(totalRow('grandTotal'), { opening: r.ligne0n, allowance: r.ligne0p, decrease: r.ligne0q, closing: r.ligne0r }))
  } else {
    const millesime = formMillesime(asOf, held2033CDepreciation).millesime
    const r = F2033CForm.amortissements({ millesimeIn: millesimeIn(F2033CForm, millesime, '2033-C-SD'), debutIn: col(lineRows, 'opening'), augmentationsIn: col(lineRows, 'allowance'), diminutionsIn: col(lineRows, 'decrease') })
    lines = totalBoxes(totalRow('grandTotal'), { opening: r.totalDebut, allowance: r.totalAugmentations, decrease: r.totalDiminutions, closing: r.totalFin })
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

const held2055 = (millesime: number) => millesime in F2055
const held2033CDepreciation = (millesime: number) => holdsMillesime(F2033CForm, millesime)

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
  // Totals 490 to 496 from the rounded lines (`immobilisations` of the 2033-C module)
  const lines = built.filter((r) => !r.isTotal)
  const col = (c: SimplifiedAssetColumn) => lines.map((r) => boxMoney(r, c))
  const millesime = formMillesime(asOf, held2033C).millesime
  const r = F2033CForm.immobilisations({ millesimeIn: millesimeIn(F2033CForm, millesime, '2033-C-SD'), debutIn: col('opening'), augmentationsIn: col('increase'), diminutionsIn: col('decrease') })
  const totals = totalBoxes(built.find((x) => x.isTotal), { opening: r.totalDebut, increase: r.totalAugmentations, decrease: r.totalDiminutions, closing: r.totalFin }) as Record<string, number>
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
