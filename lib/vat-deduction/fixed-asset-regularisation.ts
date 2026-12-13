/**
 * Regularisations of the VAT deducted on fixed assets (pure, server side:
 * the rules are those of @kledg/law). Amounts in cents, coefficients in
 * whole percents, days as yyyy-mm-dd.
 *
 * Until 2026-12-31, CGI ann. II art. 207
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000046086720):
 * - II: "une régularisation de la taxe initialement déduite est opérée
 *   chaque année pendant cinq ans, dont celle au cours de laquelle ils ont
 *   été acquis", by twentieths over twenty years for a building; each year
 *   "le cinquième du produit de la taxe initiale par la différence entre
 *   le coefficient de déduction de l'année et le coefficient de déduction
 *   de référence", and none when the products of the coefficients
 *   d'assujettissement and de taxation differ by a tenth or less (II, 4);
 *   to make "avant le 25 avril de l'année suivante";
 * - III: on a sale, a contribution or a change of use, one regularisation
 *   equal to the sum of those of the years left, the coefficient de
 *   taxation taken as zero for a sale without VAT (1°), the coefficient de
 *   déduction as one for a sale with VAT (2°), the coefficient
 *   d'assujettissement as zero when the asset leaves taxable operations
 *   (5°); none for an asset stolen or destroyed with proof, nor for a
 *   transfer under CGI art. 257 bis (III, 4).
 *
 * From 2027-01-01, CIBS art. L223-24 to L223-26 and L231-31
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525109):
 * each of the five calendar years from the first use (twenty for a
 * building) is allocated 20 % of the VAT (5 %), deductible in the
 * proportion of that year; the amount of a later year "est réputé être
 * identique à celui de cette première année lorsque l'écart dans la
 * proportion de taxe déductible entre ces deux années n'excède pas 10 %"
 * (L223-26). Kledg shows the gap between the VAT deductible for the year
 * and the share of it deducted at the reference proportion. An exit is a
 * "réaffectation" (L223-35) that ends the period at the end of its year
 * (L223-37): the residual tax, the amounts allocated to the following years
 * (L223-29), is computed by residualTaxOnExit below.
 * The texts Kledg holds say nothing of assets whose period began before
 * 2027: the regime of the year computed is applied to them.
 *
 * Changes of use while the asset stays (art. 207, III, 1, 3° and 4°: the
 * rules change the coefficient d'admission, or the asset starts or stops
 * being used for operations with a right to deduct) are computed by
 * changeOfUseVatRegularisation; the reference coefficient then takes the
 * new value (art. 207, V, 2, 2°).
 *
 * The first year of the period is left to the regularisation of the
 * coefficient of that year (art. 206, V, 2; lib/vat-deduction/rules.ts),
 * whose definitive coefficient is the reference to record on the asset.
 */

import { annualVatRegularisation, globalVatRegularisation, investmentGoodYearlyDeduction, regularisationPeriod, type Coefficients } from '@kledg/law'
import { ValidationError } from '@/lib/accounting/errors'
import { deductibleAtPercent, deductionPercent } from './rules'

/**
 * First day of the regime of the code des impositions sur les biens et
 * services (ordonnance n° 2025-1247, art. 49). Kledg reads the regime of a
 * year from @kledg/law (cibsRegimeOn below); this day is kept for
 * lib/fixed-assets/record-disposal.service.ts, which still imports it.
 */
export const INVESTMENT_GOODS_REGIME_START = '2027-01-01'

/**
 * The deduction period of an investment good from 2027 (CIBS art. L223-25,
 * @kledg/law `investmentGoodYearlyDeduction`): null when that rule does not
 * apply on `asOf`, the year being under CGI ann. II art. 207.
 */
function cibsPeriodOn(asOf: string, immovable: boolean, firstYear: number): { lastYear: number } | null {
  const rule = investmentGoodYearlyDeduction({ asOf, vatCents: 0, immovable, firstYear, deductiblePercent: 100 })
  return rule.applicable ? { lastYear: rule.lastYear } : null
}

export type FixedAssetVatRegime = 'cgi-ann2-207' | 'cibs-l223-25'

export interface VatFollowedAsset {
  /** Account of the asset: a building (211 to 214) regularises over twenty years. */
  assetAccountCode: string
  /** yyyy-mm-dd */
  acquisitionDate: string
  /** First use (the start of depreciation), yyyy-mm-dd: the first year of the period from 2027. */
  inServiceDate: string
  /** VAT borne on the acquisition. */
  initialVatCents: number
  /** Reference coefficients; null reads as 100. */
  liabilityPercent: number | null
  taxationPercent: number | null
  admissionPercent: number | null
  /** Day of exit, when recorded. */
  disposalDate?: string | null
}

/** Land and buildings (211 to 214): "immeubles immobilisés", twentieths over twenty years. */
export function isImmovableAccount(code: string): boolean {
  return /^21[1-4]/.test(code)
}

export function referenceCoefficients(asset: Pick<VatFollowedAsset, 'liabilityPercent' | 'taxationPercent' | 'admissionPercent'>): Coefficients {
  return { liabilityPercent: asset.liabilityPercent ?? 100, taxationPercent: asset.taxationPercent ?? 100, admissionPercent: asset.admissionPercent ?? 100 }
}

const yearOf = (day: string) => Number(day.slice(0, 4))

/** First and last calendar years of the period of the asset under the regime of `year`. */
export function regularisationYears(asset: VatFollowedAsset, year: number): { regime: FixedAssetVatRegime; firstYear: number; lastYear: number; years: number } {
  const immovable = isImmovableAccount(asset.assetAccountCode)
  const cibs = cibsPeriodOn(`${year}-12-31`, immovable, yearOf(asset.inServiceDate))
  if (cibs) {
    const firstYear = yearOf(asset.inServiceDate)
    return { regime: 'cibs-l223-25', firstYear, lastYear: cibs.lastYear, years: cibs.lastYear - firstYear + 1 }
  }
  const period = regularisationPeriod({ asOf: `${year}-12-31`, asset: immovable ? 'immovable' : 'movable' })
  if (!period.applicable) throw new ValidationError(`Kledg ne connaît pas la période de régularisation de la TVA des immobilisations de ${year} (CGI, ann. II, art. 207).`)
  const years = period.years
  const firstYear = yearOf(asset.acquisitionDate)
  return { regime: 'cgi-ann2-207', firstYear, lastYear: firstYear + years - 1, years }
}

export interface YearlyVatRegularisation {
  regime: FixedAssetVatRegime
  firstYear: number
  lastYear: number
  referenceDeductionPercent: number
  yearDeductionPercent: number
  /** False within the tolerance of a tenth (10 points from 2027), or when the reference coefficient d'assujettissement is nil. */
  due: boolean
  /** Positive: more VAT to deduct; negative: VAT to pay back. */
  regularisationCents: number
  /** From 2027: VAT deductible for the year on its 20 % (or 5 %) of the VAT. */
  deductibleCents: number | null
  /** Last day to make it (art. 207, II, 4); null from 2027, where Kledg holds no text for the day. */
  deadline: string | null
  sources: Array<{ label: string; url: string }>
}

/**
 * The regularisation of `year` for one asset, from the coefficients
 * d'assujettissement and de taxation of the year (the coefficient
 * d'admission stays the asset's). Null outside the period, in its first
 * year, and after the year of the exit of the asset.
 */
export function yearlyVatRegularisation(asset: VatFollowedAsset, year: number, yearCoefficients: { liabilityPercent: number; taxationPercent: number }): YearlyVatRegularisation | null {
  const { regime, firstYear, lastYear } = regularisationYears(asset, year)
  if (asset.initialVatCents <= 0 || year <= firstYear || year > lastYear) return null
  if (asset.disposalDate && yearOf(asset.disposalDate) < year) return null
  const reference = referenceCoefficients(asset)
  const ofYear: Coefficients = { ...yearCoefficients, admissionPercent: reference.admissionPercent }
  const yearEnd = `${year}-12-31`
  const referenceDeductionPercent = deductionPercent(yearEnd, reference.liabilityPercent, reference.taxationPercent, reference.admissionPercent)
  const yearDeductionPercent = deductionPercent(yearEnd, ofYear.liabilityPercent, ofYear.taxationPercent, ofYear.admissionPercent)
  const immovable = isImmovableAccount(asset.assetAccountCode)

  if (regime === 'cibs-l223-25') {
    const rule = investmentGoodYearlyDeduction({
      asOf: `${year}-12-31`,
      vatCents: asset.initialVatCents,
      immovable,
      firstYear,
      deductiblePercent: yearDeductionPercent,
      firstYearDeductiblePercent: referenceDeductionPercent,
    })
    if (!rule.applicable || !rule.inPeriod) return null
    const regularisationCents = rule.deemedIdentical ? 0 : rule.deductibleCents - deductibleAtPercent(yearEnd, rule.allocatedCents, referenceDeductionPercent)
    return {
      regime,
      firstYear,
      lastYear: rule.lastYear,
      referenceDeductionPercent,
      yearDeductionPercent,
      due: regularisationCents !== 0,
      regularisationCents,
      deductibleCents: rule.deductibleCents,
      deadline: null,
      sources: rule.sources,
    }
  }
  const rule = annualVatRegularisation({ asOf: `${year}-12-31`, asset: immovable ? 'immovable' : 'movable', initialVatCents: asset.initialVatCents, year: ofYear, reference })
  if (!rule.applicable) return null
  return {
    regime,
    firstYear,
    lastYear,
    referenceDeductionPercent: rule.referenceDeductionPercent,
    yearDeductionPercent: rule.yearDeductionPercent,
    due: rule.due,
    regularisationCents: rule.due ? rule.regularisationCents : 0,
    deductibleCents: null,
    deadline: rule.deadline,
    sources: rule.sources,
  }
}

export type DisposalVatEvent = 'sale_with_vat' | 'sale_without_vat' | 'no_longer_taxable'

export interface DisposalVatRegularisation {
  event: DisposalVatEvent
  /** Years after the year of the exit until the end of the period. */
  remainingYears: number
  /** Positive: more VAT to deduct; negative: VAT to pay back. */
  regularisationCents: number
  /** VAT the seller may state on the attestation given to the buyer (art. 207, III, 3); 0 outside a sale without VAT. */
  certificateVatCents: number
  sources: Array<{ label: string; url: string }>
}

/**
 * The global regularisation of art. 207, III for an exit on `disposalDate`
 * (until 2026-12-31). Null when the exit is from 2027 (CIBS, not computed),
 * the VAT borne is unknown, or the period is over.
 */
export function disposalVatRegularisation(asset: VatFollowedAsset, disposalDate: string, event: DisposalVatEvent): DisposalVatRegularisation | null {
  if (asset.initialVatCents <= 0) return null
  const { regime, firstYear, lastYear } = regularisationYears(asset, yearOf(disposalDate))
  if (regime === 'cibs-l223-25') return null
  if (yearOf(disposalDate) >= lastYear) return null
  const rule = globalVatRegularisation({
    asOf: disposalDate,
    asset: isImmovableAccount(asset.assetAccountCode) ? 'immovable' : 'movable',
    initialVatCents: asset.initialVatCents,
    firstYear,
    event: { kind: event },
    reference: referenceCoefficients(asset),
  })
  if (!rule.applicable) return null
  return { event, remainingYears: rule.remainingYears, regularisationCents: rule.regularisationCents, certificateVatCents: rule.certificateVatCents, sources: rule.sources }
}

/**
 * A change of use of an asset that stays in the books (CGI ann. II art.
 * 207, III, 1): the rules change its coefficient d'admission (3°), or it
 * starts or stops being used for operations with a right to deduct, its
 * coefficient de taxation taking a new value (4°).
 */
export type ChangeOfUseKind = 'admission_change' | 'taxation_change'

export interface ChangeOfUseVatRegularisation {
  kind: ChangeOfUseKind
  /** The reference coefficient the change replaces, and its new value (art. 207, V, 2, 2°). */
  previousPercent: number
  newPercent: number
  /** Years after the year of the change until the end of the period. */
  remainingYears: number
  /** Positive: more VAT to deduct; negative: VAT to pay back. */
  regularisationCents: number
  sources: Array<{ label: string; url: string }>
}

/**
 * The global regularisation of art. 207, III, 1, 3° or 4° for a change of
 * use on `date` (until 2026-12-31): the sum of the yearly regularisations
 * of the years left, the coefficient d'admission (3°) or de taxation (4°)
 * taken at its new value (III, 2, 3° and 4°). Null from 2027 (CIBS art.
 * L223-34: no global regularisation, each year left is computed with the
 * new use), when the VAT borne is unknown, or the period is over.
 */
export function changeOfUseVatRegularisation(asset: VatFollowedAsset, date: string, kind: ChangeOfUseKind, newPercent: number): ChangeOfUseVatRegularisation | null {
  if (date >= INVESTMENT_GOODS_REGIME_START || asset.initialVatCents <= 0) return null
  const { firstYear, lastYear } = regularisationYears(asset, yearOf(date))
  if (yearOf(date) < firstYear || yearOf(date) >= lastYear) return null
  const reference = referenceCoefficients(asset)
  const rule = globalVatRegularisation({
    asOf: date,
    asset: isImmovableAccount(asset.assetAccountCode) ? 'immovable' : 'movable',
    initialVatCents: asset.initialVatCents,
    firstYear,
    event: { kind, newPercent },
    reference,
  })
  if (!rule.applicable) return null
  return {
    kind,
    previousPercent: kind === 'admission_change' ? reference.admissionPercent : reference.taxationPercent,
    newPercent,
    remainingYears: rule.remainingYears,
    regularisationCents: rule.regularisationCents,
    sources: rule.sources,
  }
}

/** CIBS art. L223-35 to L223-42 (version of 2027-01-01). */
const CIBS_REALLOCATION_SOURCES = [
  { label: 'CIBS, art. L223-29 (taxe résiduelle)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525097' },
  { label: 'CIBS, art. L223-35 (réaffectation)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525081' },
  { label: 'CIBS, art. L223-39 et L223-40 (transfert du droit à déduction)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525073' },
  { label: 'CIBS, art. L223-41 (opération ouvrant droit à déduction)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525069' },
  { label: 'CIBS, art. L223-42 (taxe résiduelle non déductible)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525067' },
]

export interface ResidualTaxOnExit {
  event: DisposalVatEvent
  /** Calendar years after the year of the exit until the end of the period. */
  remainingYears: number
  /** The residual tax: the amounts allocated to those years (art. L223-29 and L223-25). */
  residualCents: number
  /** The part of it the company may deduct (art. L223-41), 0 when it is not deductible (art. L223-42). */
  deductibleCents: number
  /** The part of it deducted when the asset was acquired, at the reference proportion. */
  alreadyDeductedCents: number
  /** Positive: more VAT to deduct; negative: VAT to pay back. */
  regularisationCents: number
  /** Residual tax whose right to deduct passes to a buyer for whom the asset is an investment good (art. L223-39, 2° and L223-40); 0 outside a sale without VAT. */
  transferableCents: number
  sources: Array<{ label: string; url: string }>
}

/**
 * The residual tax of an exit from 2027-01-01, a "réaffectation" of CIBS
 * art. L223-35 that ends the deduction period at the end of its year (art.
 * L223-37). Null before 2027, when the VAT borne is unknown, or when the
 * exit falls in the last calendar year of the period (art. L223-27, second
 * paragraph: the rules do not apply).
 *
 * - The residual tax is "le montant imputé au titre de l'année de prise en
 *   compte et, le cas échéant, au titre des années ultérieures de la période
 *   de déduction" (art. L223-29), the year of taking into account being
 *   "la première année civile qui débute postérieurement à cet évènement"
 *   (art. L223-28): 20 % of the VAT (5 % for a building, art. L223-25) for
 *   each calendar year after the year of the exit. The year of the exit and
 *   the years before are untouched (art. L223-30).
 * - A sale that opens a right to deduct (a sale subject to VAT): "la taxe
 *   résiduelle est intégralement déductible" (art. L223-41).
 * - A sale that opens none: the residual tax is not deductible (art.
 *   L223-42, 1°), or, when the buyer is a taxable person for whom the asset
 *   is an investment good, "réputée, à la place, être supportée par le
 *   destinataire" (art. L223-39, 2° and L223-40): either way the seller
 *   deducts none of it.
 * - An asset that leaves the economic activity without a sale (scrap): read
 *   as "la rupture du lien direct et immédiat avec les opérations d'aval"
 *   (art. L223-35, 5°), not deductible (art. L223-42, 2°). The caller says
 *   that a destruction "qui n'est pas étrangère à l'exercice des activités
 *   économiques" or a theft does not break that link (art. L221-17).
 *
 * The regularisation is the deductible residual tax less what was deducted
 * of it at the acquisition (art. L224-9, 3° and L226-5: the amount found,
 * "corrigé [...] des montants positifs ou négatifs constatés
 * antérieurement"). Reading kept: the acquisition deducted each year's
 * share at the reference proportion recorded on the asset.
 */
export function residualTaxOnExit(asset: VatFollowedAsset, disposalDate: string, event: DisposalVatEvent): ResidualTaxOnExit | null {
  if (disposalDate < INVESTMENT_GOODS_REGIME_START || asset.initialVatCents <= 0) return null
  const exitYear = yearOf(disposalDate)
  const { firstYear, lastYear } = regularisationYears(asset, exitYear)
  if (exitYear < firstYear || exitYear >= lastYear) return null
  const reference = referenceCoefficients(asset)
  const referenceDeductionPercent = deductionPercent(disposalDate, reference.liabilityPercent, reference.taxationPercent, reference.admissionPercent)
  // The amount allocated to one year of the period (20 % or 5 % of the VAT), from the rule of art. L223-25
  const year = investmentGoodYearlyDeduction({ asOf: `${exitYear + 1}-01-01`, vatCents: asset.initialVatCents, immovable: isImmovableAccount(asset.assetAccountCode), firstYear, deductiblePercent: 100 })
  if (!year.applicable || !year.inPeriod) return null
  const remainingYears = lastYear - exitYear
  const residualCents = year.allocatedCents * remainingYears
  const deductibleCents = event === 'sale_with_vat' ? residualCents : 0
  const alreadyDeductedCents = deductibleAtPercent(disposalDate, residualCents, referenceDeductionPercent)
  return {
    event,
    remainingYears,
    residualCents,
    deductibleCents,
    alreadyDeductedCents,
    regularisationCents: deductibleCents - alreadyDeductedCents,
    transferableCents: event === 'sale_without_vat' ? residualCents : 0,
    sources: [...year.sources, ...CIBS_REALLOCATION_SOURCES],
  }
}

/**
 * Accounts of the draft that books a regularisation of the VAT deducted on
 * a fixed asset. The PCG names the VAT account only: "44562 TVA sur
 * immobilisations" is a subdivision of 4456 (art. 1214-44). It gives no
 * rule for the counterpart: Kledg takes 6352 "Taxe sur le chiffre
 * d'affaires non récupérables" (list of accounts, art. 1121-1) for VAT paid
 * back and 758 for a complement of deduction, as the regularisation of the
 * coefficient does (prepare-regularisation.service.ts). They are defaults:
 * the accountant may move the amount, for instance to the asset itself
 * (CGI ann. II art. 209, II: the asset is recorded at its price less the
 * deduction, corrected by the regularisations of art. 207).
 */
export const FIXED_ASSET_VAT_ACCOUNTS = {
  vat: { code: '44562', label: 'TVA sur immobilisations' },
  income: { code: '758', label: 'Indemnités et autres produits' },
  charge: { code: '6352', label: "Taxe sur le chiffre d'affaires non récupérables" },
} as const

export interface VatRegularisationLine {
  code: string
  label: string
  debitCents: number
  creditCents: number
}

/**
 * Lines of the draft for a regularisation (positive: complement of
 * deduction, debit 44562 and credit 758; negative: VAT paid back, debit
 * 6352 and credit 44562); none for zero. The VAT return reads a debit of
 * 4456 under a reference "COEF-TVA-" as a complement (CA3 line 21, CA12
 * line 25) and a credit as VAT to pay back (CA3 line 15, CA12 line 18)
 * (lib/vat-returns/classify.ts).
 */
export function vatRegularisationLines(regularisationCents: number): VatRegularisationLine[] {
  const cents = Math.abs(regularisationCents)
  if (cents === 0) return []
  const A = FIXED_ASSET_VAT_ACCOUNTS
  return regularisationCents > 0
    ? [
        { ...A.vat, debitCents: cents, creditCents: 0 },
        { ...A.income, debitCents: 0, creditCents: cents },
      ]
    : [
        { ...A.charge, debitCents: cents, creditCents: 0 },
        { ...A.vat, debitCents: 0, creditCents: cents },
      ]
}

/** References of the drafts (prefix "COEF-TVA-", the regularisations of deducted VAT in the VAT return and in the VAT deducted of a year). */
export const fixedAssetVatYearReference = (year: number, sign: 'complement' | 'reversal') => `COEF-TVA-IMMO-${year}-${sign === 'complement' ? 'COMP' : 'REV'}`
export const fixedAssetVatExitReference = (fixedAssetId: string) => `COEF-TVA-SORTIE-${fixedAssetId.slice(-8)}`
export const fixedAssetVatChangeReference = (fixedAssetId: string, date: string) => `COEF-TVA-USAGE-${fixedAssetId.slice(-8)}-${date}`

/** Whether an exit on `disposalDate` falls inside the regularisation period of the asset, its last year excluded (nothing is left to regularise then). */
export function exitInsideVatPeriod(asset: Pick<VatFollowedAsset, 'assetAccountCode' | 'acquisitionDate' | 'inServiceDate'>, disposalDate: string): boolean {
  const { lastYear } = regularisationYears({ ...asset, initialVatCents: 0, liabilityPercent: null, taxationPercent: null, admissionPercent: null }, yearOf(disposalDate))
  return yearOf(disposalDate) < lastYear
}
