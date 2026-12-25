/**
 * The fixed asset report of a fiscal year (pure module, amounts in cents):
 * forms 2054-SD and 2055-SD (régime réel normal), 2033-C-SD cadres I and II
 * (régime simplifié), the tables of PCG art. 832-1 and 832-2 for the
 * annexe, and the checks that tie them to the balance sheet and to the
 * fixed asset register.
 *
 * Figures come from the validated entries of the year (movements.ts), so
 * the gross values at the end equal the balances of the balance sheet. The
 * checks say where the books and the register (registre des immobilisations,
 * lib/fixed-assets) disagree, line by line, without choosing for the user:
 * - gross value at the end of the 2054 against the "Actif immobilisé" brut
 *   of the balance sheet (box BJ of 2050);
 * - depreciation at the end of the 2055 plus the impairments (29) against
 *   its "Amortissements, dépréciations" column (box BK);
 * - acquisitions, disposals and gross values of the register against the
 *   2054 lines, depreciation of the year and accumulated against the 2055.
 */

import { formHeading, isOtherMillesime, nearestHeldMillesime } from '@/lib/forms/millesime'
import { formatCentsFr } from '@/lib/utils/money'
import { computeDisposal, isParticipationAccount, DISPOSAL_KIND_LABELS, type DisposalKind, type ProfitTaxationKind } from '@/lib/fixed-assets/disposal'
import {
  FORM_2033C_ASSETS,
  FORM_2033C_DEPRECIATION,
  FORM_2054,
  FORM_2055,
  lineOf,
  type AssetColumn,
  type DepreciationColumn,
  type SimplifiedAssetColumn,
} from './fixed-asset-forms'
import { lawEuros, wholeEuros } from '@/lib/liasse/cells'
import { tableauDesAmortissements, tableauDesImmobilisations, type Ligne, type Mouvements } from '@kledg/law/Pcg_832_1'
import { augmentationsDesImmobilisations, diminutionsDesAmortissements, diminutionsDesImmobilisations, dotationsAuxAmortissements } from '@kledg/law/Pcg_832_2'
import * as Cgi219 from '@kledg/law/Cgi_219'
import { UNIT, cents, date, percentOf, textInForce, money } from '@kledg/law/valeurs'
import * as F2033C2025 from '@kledg/law/F2033_2025_2033_c'
import * as F2033C2026 from '@kledg/law/F2033_2026_2033_c'
import * as F2059A2025 from '@kledg/law/F2050_2025_2059_a'
import * as F2059A2026 from '@kledg/law/F2050_2026_2059_a'
import { liasseMillesimeOf } from '@/lib/corporate-tax/rules'
import { LIASSE_GRIDS, OTHER_GAIN_ROWS, centsAt, type LiasseAnswers } from '@/lib/liasse/answers'
import { accountMovements, amountOf, depreciationRows, fixedAssetFormsNotice, form2033cRows, form2054Components, form2054Rows, type FormRow, type LedgerLine } from './movements'

export interface RegisterAsset {
  id: string
  label: string
  assetAccountCode: string
  depreciationAccountCode: string
  grossCents: number
  acquisitionDate: string
  disposalDate: string | null
  /** Depreciation accumulated at the start of the year (the day before) and at its end, from the plan and the records. */
  depreciationAtStartCents: number
  depreciationAtEndCents: number
  /** The exit recorded on the asset (record-disposal.service.ts); null without one. */
  disposal?: { kind: DisposalKind; priceCents: number; depreciable: boolean; taxation: ProfitTaxationKind } | null
}

/**
 * One asset that left in the year: a line of 2033-C-SD cadre III and of
 * 2059-A-SD (columns 1 to 10). Depreciation runs to the day of exit.
 */
export interface DisposalRow {
  fixedAssetId: string
  label: string
  kind: DisposalKind
  kindLabel: string
  acquisitionDate: string
  disposalDate: string
  assetAccountCode: string
  grossCents: number
  depreciationCents: number
  residualCents: number
  priceCents: number
  gainCents: number
  /** Null when the taxation of the profits (IS or IR) is unknown. */
  shortTermCents: number | null
  longTermCents: number | null
  /**
   * Column 10 of 2059-A-SD the long term goes to: at the impôt sur les
   * sociétés, the rate of the titres de participation (CGI art. 219, I, a
   * quinquies, Cgi_219.tauxPlusValueLongTerme: 0 %); "15 % ou 12,80 %" at the
   * impôt sur le revenu (CGI art. 39 quindecies, I, 1); null when the
   * taxation is unknown.
   */
  longTermRate: '0' | '15' | '19' | null
  /** The line as the forms take it, in whole euros (disposalEuros). */
  euros: DisposalEuros
}

/** A disposal in whole euros, as a line of 2033-C-SD cadre III or 2059-A-SD takes it. */
export interface DisposalEuros {
  gross: number
  /** Column 3 of 2059-A-SD, typed by the user; null for an asset that was not revalued. */
  revaluedNet: number | null
  depreciation: number
  /** Column 5 of 2059-A-SD, typed by the user; 0 without one. */
  otherDepreciation: number
  residual: number
  price: number
  gain: number
  shortTerm: number | null
  longTerm: number | null
}

/**
 * The columns of a disposal in whole euros (notice 2032-NOT-SD, "Les
 * arrondis fiscaux"): original value, depreciation and price rounded, the
 * residual value and the gain or loss computed from the rounded columns
 * (`plusEtMoinsValues` of the 2059-A module and `plusValues` of the 2033-C
 * module), the short term taking
 * what the rounded long term leaves so the two add up to the gain.
 *
 * Residual value, column 6 of 2059-A-SD: "la valeur nette réévaluée de la
 * colonne 3 lorsqu'elle est servie, sinon la valeur d'origine de la colonne
 * 2, moins les amortissements des colonnes 4 et 5". Columns 3 (revalued net
 * value) and 5 (other depreciation) are typed by the user: Kledg holds
 * neither.
 */
export function disposalEuros(r: {
  grossCents: number
  depreciationCents: number
  priceCents: number
  shortTermCents: number | null
  longTermCents: number | null
  revaluedNetValueCents?: number
  otherDepreciationCents?: number
}, asOf: string): DisposalEuros {
  const gross = wholeEuros(r.grossCents, asOf)
  const revalued = wholeEuros(r.revaluedNetValueCents ?? 0, asOf)
  const depreciation = wholeEuros(r.depreciationCents, asOf)
  const otherDepreciation = wholeEuros(r.otherDepreciationCents ?? 0, asOf)
  const residual = (revalued === 0 ? gross : revalued) - depreciation - otherDepreciation
  const price = wholeEuros(r.priceCents, asOf)
  const gain = price - residual
  // A result wholly long term stays wholly long term once rounded: the short term would otherwise keep the rounding gap
  const longTerm = r.longTermCents === null || r.shortTermCents === null ? null : r.shortTermCents === 0 ? gain : wholeEuros(r.longTermCents, asOf)
  return { gross, revaluedNet: revalued === 0 ? null : revalued, depreciation, otherDepreciation, residual, price, gain, shortTerm: longTerm === null ? null : gain - longTerm, longTerm }
}

/** One of the lines 13 to 20 of 2059-A-SD ("II - Autres éléments"), in whole euros, as typed. */
export interface OtherGainItem {
  line: string
  label: string
  shortTerm: number
  longTerm19: number
  longTerm15: number
  longTerm0: number
  taxableAt19: number
}

/**
 * 2059-A-SD beyond the lines of the assets: the typed lines 13 to 20 and the
 * three results of the form, "CADRE A : plus ou moins-value nette à court
 * terme (total algébrique des lignes 1 à 20 de la colonne 9)", "CADRE B :
 * plus ou moins-value nette à long terme (total algébrique des lignes 1 à 20
 * de la colonne 10)" with its split by rate, "CADRE C : autres plus-values
 * taxables à 19 % (colonne 11)". Cadres A and B are null when the taxation
 * of the profits is unknown.
 */
export interface Form2059A {
  otherItems: OtherGainItem[]
  cadreA: number | null
  cadreB: { at19: number; at15: number; at0: number; total: number } | null
  cadreC: number
}

/**
 * What the year carries to 2059-C-SD cadre I (impôt sur le revenu only): a
 * net long-term loss is not deducted from the profit, it sets off against
 * the net long-term gains of the ten following years (CGI art. 39
 * quindecies, I, 2, https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000036428314),
 * so it opens the line "Moins-values nettes N", column 1; a net gain is the
 * "Rappel de la plus-value de l'exercice relevant du taux de 15 % ou de
 * 12,8 %" at the top of the table. Whole euros.
 */
export interface Form2059C {
  yearGain: number
  yearLoss: number
}

/** A total box of 2033-C-SD cadre III; null when Kledg does not follow it. */
export interface DisposalTotal {
  box: string
  label: string
  cents: number | null
  /** The box in whole euros: the total of the rounded lines. */
  euros: number | null
  note?: string
}

export interface DisposalReport {
  rows: DisposalRow[]
  /** Box totals of 2033-C-SD cadre III (form n° 2033-SD 2026). */
  form2033c: DisposalTotal[]
  /** Net short-term and long-term results of the assets that left (lines 1 to 12), in cents. */
  netShortTermCents: number | null
  netLongTermCents: number | null
  /** Lines 13 to 20 and cadres A, B and C of 2059-A-SD, in whole euros. */
  form2059a: Form2059A
  /** Line N of 2059-C-SD cadre I; null when the profits are not taxed at the impôt sur le revenu. */
  form2059c: Form2059C | null
  /** The forms of the closing's millésime are not held by @kledg/law: the totals follow the nearest (French). */
  notice: string | null
}

export interface FixedAssetReportInput {
  fiscalYear: { id: string; year: number; startDate: string; endDate: string }
  lines: readonly LedgerLine[]
  /** Balance of the impairment accounts (29) at the end of the year, credit positive. */
  impairmentCents: number
  /** "Actif immobilisé" of the complete balance sheet: brut and amortissements columns; null when the layout has no BJ line. */
  balanceSheet: { grossCents: number; depreciationCents: number } | null
  register: readonly RegisterAsset[]
  /** Draft entries of the year on class 2 accounts: not in the figures until validated. */
  draftEntries: number
  /** What the user typed for the liasse (lib/liasse/answers.ts): 2054 column 4 and components, 2059-A columns 3 and 5 and lines 13 to 20. */
  answers?: LiasseAnswers
}

export interface ReportCheck {
  id: string
  label: string
  /** What the books say (the forms). */
  booksCents: number
  /** What the other source says. */
  otherCents: number
  ok: boolean
  /** French explanation when it differs. */
  message: string | null
}

export interface FixedAssetReport {
  fiscalYear: FixedAssetReportInput['fiscalYear']
  form2054: FormRow<AssetColumn>[]
  /** "Dont composants" of 2054-SD cadre A (boxes L9, M1, M2, M3), in whole euros; null: not typed. */
  components2054: Array<{ box: string; label: string; euros: number | null }>
  form2055: FormRow<DepreciationColumn>[]
  form2033c: { assets: FormRow<SimplifiedAssetColumn>[]; depreciation: FormRow<DepreciationColumn>[] }
  /** Totals by rubrique for the annexe (PCG art. 832-1, `Pcg_832_1.tableauDesImmobilisations`). */
  rubriques: Array<{ rubrique: 'intangible' | 'tangible' | 'financial'; label: string; openingCents: number; increaseCents: number; decreaseCents: number; closingCents: number }>
  /** Total of the table of the fixed assets of the annexe (`Pcg_832_1.tableauDesImmobilisations`). */
  rubriquesTotal: TableRow
  /** Total of the table of the depreciation of the annexe (PCG art. 832-1, `Pcg_832_1.tableauDesAmortissements`). */
  depreciationTotal: TableRow
  impairmentCents: number
  disposals: DisposalReport
  checks: ReportCheck[]
  warnings: string[]
}

const NOT_FOLLOWED_LONG_TERM_IS =
  "À l'impôt sur les sociétés, le long terme ne vise que les titres de participation (CGI art. 219, I, a quinquies) : une cession des comptes 261 ou 266 détenue deux ans est suivie à part, au taux de 0 % avec une quote-part de frais de 12 %."
const NOT_FOLLOWED_REGULARISATION =
  'Régularisations (provision spéciale de réévaluation, amortissements exclus des charges déductibles ou irrégulièrement différés) : Kledg ne les suit pas, à ajouter à la main le cas échéant.'

/**
 * The column of 2059-A-SD of a long-term gain at the impôt sur les sociétés:
 * the rate of the titres de participation (Cgi_219.tauxPlusValueLongTerme,
 * the only long-term gains Kledg follows at the IS).
 */
function isLongTermColumn(asOf: string): '0' | '19' {
  if (!textInForce(Cgi219, asOf)) throw new Error(`Kledg ne connaît pas le taux des plus-values à long terme (CGI art. 219, I, a quinquies) en vigueur le ${asOf}.`)
  const rateBp = Math.round(percentOf(Cgi219.tauxPlusValueLongTerme({ dateAppreciationIn: date(asOf), natureIn: Cgi219.NatureGain.TitresDeParticipation(UNIT) }).taux) * 100)
  if (rateBp === 0) return '0'
  if (rateBp === 1_900) return '19'
  throw new Error(`Le taux des plus-values à long terme des titres de participation (${rateBp / 100} %) n'a pas de colonne sur le 2059-A-SD.`)
}

// LAW-IN-KLEDG: the millésimes of the 2033-C-SD and 2059-A-SD held (2025 and 2026), each to its module
const F2033C = { 2025: { plusValues: F2033C2025.plusValues }, 2026: { plusValues: F2033C2026.plusValues } }
const F2059A = { 2025: { plusEtMoinsValues: F2059A2025.plusEtMoinsValues }, 2026: { plusEtMoinsValues: F2059A2026.plusEtMoinsValues } }

/**
 * The millésime of the forms of a closing (liasseMillesimeOf) when Kledg
 * holds the 2059-A-SD, else the nearest one it holds; `notice` says so.
 */
function gainsMillesime(asOf: string): { millesime: number; notice: string | null } {
  const wanted = liasseMillesimeOf(asOf)
  const choice = nearestHeldMillesime(wanted, (m) => m in F2059A && m in F2033C)
  if (!choice) throw new Error(`Kledg ne connaît pas les règles du formulaire 2059-A-SD (millésime ${wanted}).`)
  return { millesime: choice.millesime, notice: isOtherMillesime(choice) ? `${formHeading('2059-A-SD et 2033-C-SD', choice, 'Formulaires')}\u00a0: les totaux des cessions suivent ceux du millésime ${choice.millesime}.` : null }
}

/** Rows and totals of the disposals of the year (2033-C-SD cadre III, 2059-A-SD). */
export function disposalReport(register: readonly RegisterAsset[], inYear: (day: string | null) => boolean, asOf: string, answers: LiasseAnswers = {}): DisposalReport {
  const rows: DisposalRow[] = []
  for (const asset of register) {
    if (!asset.disposal || !inYear(asset.disposalDate)) continue
    const { kind, priceCents, depreciable, taxation } = asset.disposal
    const revaluedNetValueCents = centsAt(answers, 'disposals2059A', asset.id, 'revaluedNetValue')
    const otherDepreciationCents = centsAt(answers, 'disposals2059A', asset.id, 'otherDepreciation')
    // The gain of the form: the revalued net value stands for the original value, the other depreciation adds to the one deducted
    const result = computeDisposal({
      grossCents: revaluedNetValueCents > 0 ? revaluedNetValueCents : asset.grossCents,
      depreciationCents: asset.depreciationAtEndCents + otherDepreciationCents,
      priceCents,
      acquisitionDate: asset.acquisitionDate,
      disposalDate: asset.disposalDate as string,
      depreciable,
      taxation,
      participation: isParticipationAccount(asset.assetAccountCode),
    })
    rows.push({
      fixedAssetId: asset.id,
      label: asset.label,
      kind,
      kindLabel: DISPOSAL_KIND_LABELS[kind],
      acquisitionDate: asset.acquisitionDate,
      disposalDate: asset.disposalDate as string,
      assetAccountCode: asset.assetAccountCode,
      grossCents: asset.grossCents,
      depreciationCents: asset.depreciationAtEndCents,
      residualCents: result.netBookValueCents,
      priceCents,
      gainCents: result.gainCents,
      shortTermCents: result.shortTermCents,
      longTermCents: result.longTermCents,
      longTermRate: taxation === 'IS' ? isLongTermColumn(asOf) : taxation === 'IR' ? '15' : null,
      euros: disposalEuros({ grossCents: asset.grossCents, depreciationCents: asset.depreciationAtEndCents, priceCents, shortTermCents: result.shortTermCents, longTermCents: result.longTermCents, revaluedNetValueCents, otherDepreciationCents }, asOf),
    })
  }
  rows.sort((a, b) => a.disposalDate.localeCompare(b.disposalDate) || a.label.localeCompare(b.label))
  const sum = (pick: (r: DisposalRow) => number) => rows.reduce((t, r) => t + pick(r), 0)
  const known = rows.every((r) => r.shortTermCents !== null)
  const sumKnown = (pick: (r: DisposalRow) => number | null) => (known ? rows.reduce((t, r) => t + (pick(r) ?? 0), 0) : null)
  const sumEuros = (pick: (e: DisposalEuros) => number | null) => rows.reduce((t, r) => t + (pick(r.euros) ?? 0), 0)
  const shortTermEuros = known ? sumEuros((e) => e.shortTerm) : null
  const longTermEuros = known ? sumEuros((e) => e.longTerm) : null
  const unknownNote = known ? undefined : "Le régime d'imposition des bénéfices n'est pas renseigné : Kledg ne sépare pas le court et le long terme."
  const taxations = new Set(rows.map((r) => register.find((a) => a.id === r.fixedAssetId)?.disposal?.taxation))
  const income = taxations.has('IR')
  const shortTerm = sumKnown((r) => r.shortTermCents)
  const longTerm = sumKnown((r) => r.longTermCents)
  // Columns of the IS long-term rates: not filled under IR (notice 2033-NOT-SD, cadre III)
  const isOnly = (box: string, label: string): DisposalTotal => ({
    box,
    label,
    cents: null,
    euros: null,
    note: income ? "Colonne à ne pas servir à l'impôt sur le revenu (notice 2033-NOT-SD, cadre III)." : NOT_FOLLOWED_LONG_TERM_IS,
  })
  // Box totals of 2033-C-SD cadre III: `plusValues` of the 2033-C module, on the lines in whole euros
  const { millesime, notice } = gainsMillesime(asOf)
  const inEuros = (value: number | null) => money((value ?? 0) * 100)
  const column = (pick: (r: DisposalRow) => number | null) => rows.map((r) => inEuros(pick(r)))
  const longTermAt = (rate: DisposalRow['longTermRate']) => column((r) => (r.longTermRate === rate ? r.euros.longTerm : 0))
  const g33 = F2033C[millesime as keyof typeof F2033C].plusValues({
    valeursDActifIn: column((r) => r.euros.gross),
    amortissementsIn: column((r) => r.euros.depreciation),
    prixDeCessionIn: column((r) => r.euros.price),
    courtTermeIn: column((r) => r.euros.shortTerm),
    longTerme19In: longTermAt('19'),
    longTerme15In: longTermAt('15'),
    longTerme0In: longTermAt('0'),
    ligne590In: money(0),
    ligne594In: money(0),
    ligne595In: money(0),
  })
  const box = { '578': lawEuros(g33.ligne578), '580': lawEuros(g33.ligne580), '582': lawEuros(g33.ligne582), '584': lawEuros(g33.ligne584), '586': lawEuros(g33.ligne586), '587': lawEuros(g33.ligne587), '596': lawEuros(g33.ligne596) }
  const form2033c: DisposalTotal[] = [
    { box: '578', label: "Valeur d'actif", cents: sum((r) => r.grossCents), euros: box['578'] },
    { box: '580', label: 'Amortissements', cents: sum((r) => r.depreciationCents), euros: box['580'] },
    { box: '582', label: 'Valeur résiduelle', cents: sum((r) => r.residualCents), euros: box['582'] },
    { box: '584', label: 'Prix de cession', cents: sum((r) => r.priceCents), euros: box['584'] },
    { box: '586', label: 'Plus ou moins-values à court terme', cents: shortTerm, euros: shortTermEuros === null ? null : box['586'], note: unknownNote },
    isOnly('581', 'Long terme à 19 %'),
    {
      box: '587',
      label: 'Long terme à 15 % ou 12,8 %',
      cents: income ? longTerm : null,
      euros: income && longTermEuros !== null ? box['587'] : null,
      note: income ? unknownNote : NOT_FOLLOWED_LONG_TERM_IS,
    },
    isOnly('589', 'Long terme à 0 %'),
    { box: '590', label: 'Régularisations, court terme', cents: null, euros: null, note: NOT_FOLLOWED_REGULARISATION },
    { box: '596', label: 'Total court terme', cents: shortTerm, euros: shortTermEuros === null ? null : box['596'], note: 'Plus les régularisations (590) éventuelles.' },
  ]
  const otherItems: OtherGainItem[] = OTHER_GAIN_ROWS.map((r) => {
    const euros = (column: string) => wholeEuros(centsAt(answers, 'otherItems2059A', r.id, column), asOf)
    return { line: r.id, label: r.label, shortTerm: euros('shortTerm'), longTerm19: euros('longTerm19'), longTerm15: euros('longTerm15'), longTerm0: euros('longTerm0'), taxableAt19: euros('taxableAt19') }
  })
  // Cadres A, B and C of 2059-A-SD: `plusEtMoinsValues` of the 2059-A module, on the lines in whole euros
  const other = (pick: (i: OtherGainItem) => number) => otherItems.map((i) => inEuros(pick(i)))
  const g59 = F2059A[millesime as keyof typeof F2059A].plusEtMoinsValues({
    valeursDOrigineIn: column((r) => r.euros.gross),
    valeursNettesReevalueesIn: column((r) => r.euros.revaluedNet),
    amortissementsEnFranchiseIn: column((r) => r.euros.depreciation),
    autresAmortissementsIn: column((r) => r.euros.otherDepreciation),
    prixDeVenteIn: column((r) => r.euros.price),
    courtTermeIn: column((r) => r.euros.shortTerm),
    longTerme19In: longTermAt('19'),
    longTerme15In: longTermAt('15'),
    longTerme0In: longTermAt('0'),
    taxablesA19In: column(() => 0),
    autresCourtTermeIn: other((i) => i.shortTerm),
    autresLongTerme19In: other((i) => i.longTerm19),
    autresLongTerme15In: other((i) => i.longTerm15),
    autresLongTerme0In: other((i) => i.longTerm0),
    autresTaxablesA19In: other((i) => i.taxableAt19),
  })
  const gains2059 = { netShortTerm: lawEuros(g59.cadreA), otherTaxableAt19: lawEuros(g59.cadreC) }
  const [at19, at15, at0, total] = [lawEuros(g59.cadreB19), lawEuros(g59.cadreB15), lawEuros(g59.cadreB0), lawEuros(g59.cadreB)]
  const form2059a: Form2059A = {
    otherItems,
    cadreA: shortTermEuros === null ? null : gains2059.netShortTerm,
    cadreB: known ? { at19, at15, at0, total } : null,
    cadreC: gains2059.otherTaxableAt19,
  }
  const form2059c: Form2059C | null = known && income && !taxations.has('IS') ? { yearGain: Math.max(at15, 0), yearLoss: Math.max(-at15, 0) } : null
  return { rows, form2033c, netShortTermCents: shortTerm, netLongTermCents: longTerm, form2059a, form2059c, notice }
}

const euro = formatCentsFr

function check(id: string, label: string, booksCents: number, otherCents: number, explain: (gap: number) => string): ReportCheck {
  const ok = booksCents === otherCents
  return { id, label, booksCents, otherCents, ok, message: ok ? null : explain(Math.abs(booksCents - otherCents)) }
}

/** A line of the tables of the annexe (PCG art. 832-1), in cents: opening, increases, decreases and "la somme algébrique des colonnes précédentes". */
export interface TableRow {
  openingCents: number
  increasesCents: number
  decreasesCents: number
  closingCents: number
}

const tableRow = (l: Ligne): TableRow => ({ openingCents: cents(l.ouverture), increasesCents: cents(l.augmentations), decreasesCents: cents(l.diminutions), closingCents: cents(l.cloture) })

/** The line of `Pcg_832_1.tableauDesImmobilisations` of each rubrique. */
const RUBRIQUE_LINES = { intangible: 'incorporelles', tangible: 'corporelles', financial: 'financieres' } as const

const RUBRIQUE_LABELS = { intangible: 'Immobilisations incorporelles', tangible: 'Immobilisations corporelles', financial: 'Immobilisations financières' } as const

export function buildFixedAssetReport(input: FixedAssetReportInput): FixedAssetReport {
  const { assets, depreciation } = accountMovements(input.lines)
  const answers = input.answers ?? {}
  const asOf = input.fiscalYear.endDate
  const originCents = Object.fromEntries(Object.entries(answers.origin2054 ?? {}).map(([line]) => [line, centsAt(answers, 'origin2054', line, 'origin')]))
  const form2054 = form2054Rows(FORM_2054, assets, asOf, originCents)
  // The « dont composants » typed, rounded and checked against the opening gross value of their line (`dontComposants` of the 2054 module, form2054Components)
  const componentRows = LIASSE_GRIDS.components2054.rows ?? []
  const typedComponents = Object.fromEntries(componentRows.filter((r) => answers.components2054?.[r.id]).map((r) => [r.id, centsAt(answers, 'components2054', r.id, 'components')]))
  const componentParts = Object.keys(typedComponents).length > 0 ? form2054Components(form2054, asOf, typedComponents) : null
  const components2054 = componentRows.map((r) => ({
    box: r.id,
    label: r.label,
    euros: r.id in typedComponents && componentParts ? (componentParts.lines[r.id as keyof typeof componentParts.lines] ?? null) : null,
  }))
  const form2055 = depreciationRows(FORM_2055, depreciation, asOf, '2055')
  const form2033c = { assets: form2033cRows(FORM_2033C_ASSETS, assets, asOf), depreciation: depreciationRows(FORM_2033C_DEPRECIATION, depreciation, asOf, '2033C') }
  const { startDate, endDate } = input.fiscalYear

  // The tables of the annexe (PCG art. 832-1 and 832-2) from `Pcg_832_1.tableauDesImmobilisations` and `tableauDesAmortissements`
  const assetMovements = (rubrique: 'intangible' | 'tangible' | 'financial'): Mouvements => {
    const lines = FORM_2054.filter((l) => l.kind === 'line' && l.rubrique === rubrique).map((l) => l.id)
    const sum = (column: AssetColumn) => lines.reduce((t, id) => t + amountOf(form2054, id, column), 0)
    return {
      ouverture: money(sum('opening')),
      // Kledg choice: the columns of the 2054 do not split the entries by origin (virements de l'actif circulant,
      // acquisitions, apports, créations of art. 832-2): the revaluations and the entries go in as acquisitions
      augmentations: augmentationsDesImmobilisations({ virementsDePosteAPosteIn: money(0), virementsProvenantDeLActifCirculantIn: money(0), acquisitionsIn: money(sum('revaluation') + sum('increase')), apportsIn: money(0), creationsIn: money(0) }).augmentationsDeLExercice,
      // Kledg choice: the 2054 column of the disposals also holds the scrapping and the transfers to the actif circulant
      diminutions: diminutionsDesImmobilisations({ virementsDePosteAPosteIn: money(sum('transferOut')), virementsADestinationDeLActifCirculantIn: money(0), cessionsIn: money(sum('disposal')), scissionsIn: money(0), misesHorsServiceIn: money(0) }).diminutionsDeLExercice,
    }
  }
  const assetTable = tableauDesImmobilisations({ immobilisationsIncorporellesIn: assetMovements('intangible'), immobilisationsCorporellesIn: assetMovements('tangible'), immobilisationsFinancieresIn: assetMovements('financial') })
  const rubriques = (['intangible', 'tangible', 'financial'] as const).map((rubrique) => {
    const row = tableRow(assetTable[RUBRIQUE_LINES[rubrique]])
    return { rubrique, label: RUBRIQUE_LABELS[rubrique], openingCents: row.openingCents, increaseCents: row.increasesCents, decreaseCents: row.decreasesCents, closingCents: row.closingCents }
  })
  const depreciationMovements = (rubrique: 'intangible' | 'tangible' | 'financial'): Mouvements => {
    const lines = FORM_2055.filter((l) => l.kind === 'line' && l.rubrique === rubrique).map((l) => l.id)
    const sum = (column: DepreciationColumn) => lines.reduce((t, id) => t + amountOf(form2055, id, column), 0)
    return {
      ouverture: money(sum('opening')),
      // Kledg choice: the books do not split the dotations by method (réévaluation, linéaire, autre, exceptionnel) nor the decreases by cause
      augmentations: dotationsAuxAmortissements({ complementsLiesAUneReevaluationIn: money(0), surElementsAmortisSelonLeModeLineaireIn: money(sum('allowance')), surElementsAmortisSelonUnAutreModeIn: money(0), dotationsExceptionnellesIn: money(0) }).dotationsDeLExercice,
      diminutions: diminutionsDesAmortissements({ elementsTransferesALActifCirculantIn: money(0), elementsCedesIn: money(sum('decrease')), elementsMisHorsServiceIn: money(0) }).diminutionsDeLExercice,
    }
  }
  const depreciationTotal = tableRow(tableauDesAmortissements({ immobilisationsIncorporellesIn: depreciationMovements('intangible'), immobilisationsCorporellesIn: depreciationMovements('tangible'), immobilisationsFinancieresIn: depreciationMovements('financial') }).total)

  const checks: ReportCheck[] = []
  const warnings: string[] = []
  const grossEnd = amountOf(form2054, 'grandTotal', 'closing')
  const depreciationEnd = amountOf(form2055, 'grandTotal', 'closing')

  if (input.balanceSheet) {
    checks.push(
      check('balance-sheet-gross', "Valeur brute à la fin (2054) et actif immobilisé brut du bilan", grossEnd, input.balanceSheet.grossCents, (gap) =>
        `L'actif immobilisé brut du bilan diffère de ${euro(gap)} : un compte de la classe 2 est rangé ailleurs dans la présentation du bilan, ou un compte du bilan n'est pas une immobilisation.`,
      ),
      check('balance-sheet-depreciation', 'Amortissements (2055) et dépréciations (29) à la fin, et colonne amortissements du bilan', depreciationEnd + input.impairmentCents, input.balanceSheet.depreciationCents, (gap) =>
        `La colonne amortissements et dépréciations du bilan diffère de ${euro(gap)} : vérifiez la présentation du bilan (comptes 28 et 29).`,
      ),
    )
  } else {
    warnings.push("Le bilan n'a pas de ligne « Actif immobilisé » (case BJ) : le rapprochement avec le bilan n'est pas fait.")
  }

  const inYear = (day: string | null) => day !== null && day >= startDate && day <= endDate
  const disposals = disposalReport(input.register, inYear, endDate, answers)
  if (disposals.notice) warnings.push(disposals.notice)
  for (const asset of input.register) {
    if (!asset.disposal && inYear(asset.disposalDate)) {
      warnings.push(`« ${asset.label} » est sortie le ${asset.disposalDate} sans que sa sortie soit enregistrée (nature, prix) : enregistrez-la depuis la page Immobilisations pour la reprendre dans les plus et moins-values.`)
    }
  }
  const presentAtEnd = (a: RegisterAsset) => a.acquisitionDate <= endDate && (a.disposalDate === null || a.disposalDate > endDate)
  if (input.register.length === 0) {
    warnings.push("Aucune immobilisation dans le registre : les tableaux viennent des seules écritures, sans contrôle par le registre.")
  } else {
    const registerBy2054 = new Map<string, { acquired: number; disposed: number; end: number }>()
    const registerBy2055 = new Map<string, { allowance: number; end: number }>()
    for (const asset of input.register) {
      const line = lineOf(FORM_2054, asset.assetAccountCode)
      if (line) {
        const r = registerBy2054.get(line.id) ?? { acquired: 0, disposed: 0, end: 0 }
        if (inYear(asset.acquisitionDate)) r.acquired += asset.grossCents
        if (inYear(asset.disposalDate)) r.disposed += asset.grossCents
        if (presentAtEnd(asset)) r.end += asset.grossCents
        registerBy2054.set(line.id, r)
      } else {
        warnings.push(`L'immobilisation « ${asset.label} » est rattachée au compte ${asset.assetAccountCode}, qui n'est pas un compte d'immobilisation (20 à 27).`)
      }
      const dLine = lineOf(FORM_2055, asset.depreciationAccountCode)
      if (dLine && asset.depreciationAccountCode.startsWith('28')) {
        const r = registerBy2055.get(dLine.id) ?? { allowance: 0, end: 0 }
        r.allowance += asset.depreciationAtEndCents - asset.depreciationAtStartCents
        // A disposed asset leaves the depreciation accounts with it
        if (presentAtEnd(asset)) r.end += asset.depreciationAtEndCents
        registerBy2055.set(dLine.id, r)
      }
    }
    for (const entry of FORM_2054) {
      if (entry.kind !== 'line') continue
      const r = registerBy2054.get(entry.id)
      if (!r) continue
      const books = (column: AssetColumn) => amountOf(form2054, entry.id, column)
      checks.push(
        check(`register-acquisitions-${entry.id}`, `${entry.label} : acquisitions du registre et augmentations`, books('increase') + books('revaluation'), r.acquired, (gap) =>
          `Les augmentations de l'exercice diffèrent de ${euro(gap)} des acquisitions du registre : une immobilisation acquise n'est pas au registre, ou une acquisition du registre n'est pas comptabilisée (les mises en service d'immobilisations en cours comptent aussi en augmentation).`,
        ),
        check(`register-disposals-${entry.id}`, `${entry.label} : sorties du registre et diminutions`, books('disposal') + books('transferOut'), r.disposed, (gap) =>
          `Les diminutions de l'exercice diffèrent de ${euro(gap)} des sorties du registre : renseignez la date de cession dans le registre, ou comptabilisez la sortie.`,
        ),
        check(`register-gross-${entry.id}`, `${entry.label} : valeur brute à la fin, registre et écritures`, books('closing'), r.end, (gap) =>
          `La valeur brute à la fin diffère de ${euro(gap)} de celle du registre.`,
        ),
      )
    }
    for (const entry of FORM_2055) {
      if (entry.kind !== 'line') continue
      const r = registerBy2055.get(entry.id)
      if (!r) continue
      checks.push(
        check(`register-allowance-${entry.id}`, `${entry.label} : dotations de l'exercice, registre et écritures`, amountOf(form2055, entry.id, 'allowance'), r.allowance, (gap) =>
          `Les dotations comptabilisées diffèrent de ${euro(gap)} du plan d'amortissement du registre : générez les dotations manquantes, ou corrigez le montant enregistré.`,
        ),
        check(`register-depreciation-${entry.id}`, `${entry.label} : amortissements cumulés à la fin, registre et écritures`, amountOf(form2055, entry.id, 'closing'), r.end, (gap) =>
          `Les amortissements cumulés diffèrent de ${euro(gap)} de ceux du registre.`,
        ),
      )
    }
  }
  for (const part of componentParts?.parts ?? []) {
    if (part.box in typedComponents && !part.within) warnings.push(`Les composants saisis en case ${part.box} (${part.amount} €) dépassent la valeur brute au début de l'exercice de leur ligne (case ${part.partOf.join(', ')}, ${part.partOfAmount} €) : corrigez la saisie.`)
  }
  if (input.draftEntries > 0) {
    warnings.push(`${input.draftEntries} écriture${input.draftEntries > 1 ? 's' : ''} en brouillon touche${input.draftEntries > 1 ? 'nt' : ''} les immobilisations : elles ne comptent qu'une fois validées.`)
  }
  // The totals of 2054-SD and 2033-C-SD follow the nearest millésime @kledg/law holds (movements.ts)
  const formsNotice = fixedAssetFormsNotice(asOf)
  if (formsNotice) warnings.push(formsNotice)
  return { fiscalYear: input.fiscalYear, form2054, components2054, form2055, form2033c, rubriques, rubriquesTotal: tableRow(assetTable.total), depreciationTotal, impairmentCents: input.impairmentCents, disposals, checks, warnings }
}
