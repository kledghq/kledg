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
 * and the share of it deducted at the reference proportion. After a change
 * of use (L223-32 to L223-34) the year of taking into account gets no
 * tolerance (L223-31) and becomes the reference of the later years
 * (L223-34, @kledg/law `changeOfUseYearDeduction`). A "réaffectation"
 * (L223-35: sale, loss of the investment-good status, transfer between
 * sectors, deemed supply, broken link) ends the period at the end of its
 * year (L223-37) and leaves a residual tax (L223-29) that the seller
 * deducts, loses, deducts over a new period or passes to the buyer
 * (L223-38 to L223-42): @kledg/law `residualTaxOnExit`, called by
 * residualTaxOnExit below. The texts Kledg holds say nothing of assets
 * whose period began before 2027: the regime of the year computed is
 * applied to them.
 *
 * Changes of use while the asset stays (art. 207, III, 1, 3° and 4°: the
 * rules change the coefficient d'admission, or the asset starts or stops
 * being used for operations with a right to deduct) are computed by
 * changeOfUseVatRegularisation; the reference coefficient then takes the
 * new value (art. 207, V, 2, 2°). From 2027 the residual tax of the change
 * is deductible at the new share (CIBS art. L223-34, @kledg/law
 * `changeOfUseResidualTax`).
 *
 * The first year of the period is left to the regularisation of the
 * coefficient of that year (art. 206, V, 2; lib/vat-deduction/rules.ts),
 * whose definitive coefficient is the reference to record on the asset.
 */

import * as Cgian2207 from '@kledg/law/Cgian2_207'
import * as CibsL22324 from '@kledg/law/Cibs_l223_24'
import * as CibsL22325 from '@kledg/law/Cibs_l223_25'
import * as CibsL22326 from '@kledg/law/Cibs_l223_26'
import * as CibsL22327 from '@kledg/law/Cibs_l223_27'
import * as CibsL22328 from '@kledg/law/Cibs_l223_28'
import * as CibsL22329 from '@kledg/law/Cibs_l223_29'
import * as CibsL22331 from '@kledg/law/Cibs_l223_31'
import * as CibsL22332 from '@kledg/law/Cibs_l223_32'
import * as CibsL22333 from '@kledg/law/Cibs_l223_33'
import * as CibsL22334 from '@kledg/law/Cibs_l223_34'
import * as CibsL22335 from '@kledg/law/Cibs_l223_35'
import * as CibsL22336 from '@kledg/law/Cibs_l223_36'
import * as CibsL22337 from '@kledg/law/Cibs_l223_37'
import * as CibsL22338 from '@kledg/law/Cibs_l223_38'
import * as CibsL22339 from '@kledg/law/Cibs_l223_39'
import * as CibsL22340 from '@kledg/law/Cibs_l223_40'
import * as CibsL22341 from '@kledg/law/Cibs_l223_41'
import * as CibsL22342 from '@kledg/law/Cibs_l223_42'
import * as CibsL2265 from '@kledg/law/Cibs_l226_5'
import * as CibsL23131 from '@kledg/law/Cibs_l231_31'
import { Decimal, UNIT, cents, date, int, integer, isoDate, money, textInForce, type Versioned } from '@kledg/law/valeurs'
import { ValidationError } from '@/lib/accounting/errors'
import { chartAccount, listedAccount } from '@/lib/accounting/pcg-labels'
import { vatAccount } from '@/lib/invoices/law-accounts'
import { deductibleAtPercent, deductionPercent } from './rules'

/** Coefficients of a good, in whole percents (each already rounded up, CGI ann. II art. 206, V, 2). */
export interface Coefficients {
  liabilityPercent: number
  taxationPercent: number
  admissionPercent: number
}

/** The reallocation of CIBS art. L223-35 that the residual tax reads. */
type InvestmentGoodExit =
  | { kind: 'sale'; rightToDeduct: boolean; buyerHoldsAsInvestmentGood?: boolean }
  | { kind: 'no_longer_investment_good' }
  | { kind: 'sector_transfer'; newUseStart?: string }
  | { kind: 'deemed_supply'; newUseStart?: string }
  | { kind: 'link_broken' }

/**
 * What becomes of the residual tax: fully deductible now (CIBS art. L223-41),
 * not deductible (art. L223-42), deductible within a new deduction period
 * (art. L223-39, 1°), passed to the buyer (art. L223-39, 2° and L223-40),
 * deductible under the rules of goods other than investment goods (art.
 * L223-38).
 */
export type ResidualTaxTreatment = 'fully_deductible' | 'not_deductible' | 'new_period' | 'transferred_to_buyer' | 'as_other_goods'

/** The change of use of CIBS art. L223-32 (1° and 2°) and L223-33 (first paragraph) that Kledg records. */
export type ChangeOfUseEvent = 'start_deductible_use' | 'end_deductible_use' | 'exclusion_rules_change'

type Source = { label: string; url: string }

/** A whole percent as a Catala decimal. */
function share(percent: number): Decimal {
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) throw new RangeError(`A share must be a whole percent between 0 and 100, got ${percent}`)
  return new Decimal(BigInt(percent), BigInt(100))
}
/** A Catala share as a whole percent, rounded down. */
const wholePercent = (d: Decimal): number => Number((d.num * BigInt(100)) / d.den)

/** The text of `module` in force on `day` under `label`, none when it holds no version with a page then. */
function sourceOn<Tag extends string>(label: string, module: Versioned<Tag>, day: string): Source[] {
  const url = textInForce(module, day)?.text?.url
  return url ? [{ label, url }] : []
}

/** A regularisation is the right found corrected by the amounts found before (CIBS art. L226-5); the asset is in use. */
function regularisationOn(day: string, rightCents: number, beforeCents: number): number {
  return cents(CibsL2265.montantRegularisation({ dateAppreciationIn: date(day), bienUtiliseIn: true, droitDetermineIn: money(rightCents), montantsAnterieursIn: [money(beforeCents)] }).montant)
}

/**
 * The deduction period of an investment good from 2027 (CIBS art. L223-24
 * and L223-25): null when that rule does not apply on `asOf`, the year being
 * under CGI ann. II art. 207.
 */
function cibsPeriodOn(asOf: string, immovable: boolean, firstYear: number): { lastYear: number } | null {
  if (!textInForce(CibsL22325, asOf)) return null
  const period = CibsL22324.periodeDeduction({ dateAppreciationIn: date(asOf), anneeDebutIn: integer(firstYear, 'firstYear'), immeubleIn: immovable, anneeIn: integer(yearOf(asOf)) })
  return { lastYear: int(period.derniereAnnee) }
}

/** The nature of the asset under CGI ann. II art. 207, II, 1. */
const natureOf = (immovable: boolean) => (immovable ? Cgian2207.NatureBien.Immeuble(UNIT) : Cgian2207.NatureBien.BienMeuble(UNIT))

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
  /** Day of the last change of use regularised from 2027 (CIBS art. L223-32 to L223-34), when recorded. */
  changeOfUseDate?: string | null
}

/** Whether the rules of the investment goods of the CIBS (art. L223-24 and following) apply on `asOf`, from @kledg/law: true from 2027-01-01. */
export function cibsInvestmentGoodsOn(asOf: string): boolean {
  return textInForce(CibsL22325, asOf) !== null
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
  if (!textInForce(Cgian2207, `${year}-12-31`)) throw new ValidationError(`Kledg ne connaît pas la période de régularisation de la TVA des immobilisations de ${year} (CGI, ann. II, art. 207).`)
  const years = int(Cgian2207.periodeRegularisation({ dateAppreciationIn: date(`${year}-12-31`), natureIn: natureOf(immovable) }).duree)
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
export function yearlyVatRegularisation(
  asset: VatFollowedAsset,
  year: number,
  yearCoefficients: { liabilityPercent: number; taxationPercent: number },
  /** After a change of use (CIBS): the deduction percent of the year of taking into account, the year after the change, when `year` is later. */
  takingIntoAccountDeductionPercent?: number | null,
): YearlyVatRegularisation | null {
  const { regime, firstYear, lastYear } = regularisationYears(asset, year)
  if (asset.initialVatCents <= 0 || year <= firstYear || year > lastYear) return null
  if (asset.disposalDate && yearOf(asset.disposalDate) < year) return null
  const reference = referenceCoefficients(asset)
  const ofYear: Coefficients = { ...yearCoefficients, admissionPercent: reference.admissionPercent }
  const yearEnd = `${year}-12-31`
  const referenceDeductionPercent = deductionPercent(yearEnd, reference.liabilityPercent, reference.taxationPercent, reference.admissionPercent)
  const yearDeductionPercent = deductionPercent(yearEnd, ofYear.liabilityPercent, ofYear.taxationPercent, ofYear.admissionPercent)
  const immovable = isImmovableAccount(asset.assetAccountCode)

  const changeYear = asset.changeOfUseDate ? yearOf(asset.changeOfUseDate) : null
  if (regime === 'cibs-l223-25' && asset.changeOfUseDate && changeYear !== null && year > changeYear) {
    // After a change of use (CIBS art. L223-34): the year of taking into account is deducted at its own share,
    // without the tolerance (art. L223-31); a later year keeps that share when the gap is 10 points or less
    const takingIntoAccountYear = changeYear + 1
    const takingPercent = year === takingIntoAccountYear ? yearDeductionPercent : takingIntoAccountDeductionPercent
    if (takingPercent === null || takingPercent === undefined) return null
    const changeDay = asset.changeOfUseDate
    if (!textInForce(CibsL22334, changeDay) || !textInForce(CibsL22325, yearEnd)) return null
    const rule = CibsL22334.taxeDeductibleAnneeRestante({
      dateAppreciationIn: date(changeDay),
      taxeIn: money(asset.initialVatCents, 'initialVatCents'),
      immeubleIn: immovable,
      anneeDebutIn: integer(firstYear, 'firstYear'),
      anneeIn: integer(year, 'year'),
      proportionAnneeDePriseEnCompteIn: share(takingPercent),
      proportionAnneeIn: share(yearDeductionPercent),
    })
    if (!rule.anneeRestante) return null
    const allocatedCents = cents(CibsL22325.taxeDeductibleAnnee({ dateAppreciationIn: date(yearEnd), taxeIn: money(asset.initialVatCents), immeubleIn: immovable, proportionDeductibleIn: share(100) }).montantImpute)
    const deductibleCents = cents(rule.taxeDeductible)
    const regularisationCents = deductibleCents - deductibleAtPercent(yearEnd, allocatedCents, referenceDeductionPercent)
    return {
      regime,
      firstYear,
      lastYear,
      referenceDeductionPercent,
      yearDeductionPercent,
      due: regularisationCents !== 0,
      regularisationCents,
      deductibleCents,
      deadline: null,
      sources: [
        ...sourceOn('CIBS, art. L223-34', CibsL22334, changeDay),
        ...sourceOn('CIBS, art. L223-25', CibsL22325, changeDay),
        ...sourceOn('CIBS, art. L223-26', CibsL22326, changeDay),
        ...sourceOn('CIBS, art. L223-31', CibsL22331, changeDay),
      ],
    }
  }
  if (regime === 'cibs-l223-25') {
    // The share of the first year is kept when the gap is 10 points or less (art. L223-26), the year's VAT being 20 % (5 %) of it (art. L223-25)
    const asOf = date(yearEnd)
    const period = CibsL22324.periodeDeduction({ dateAppreciationIn: asOf, anneeDebutIn: integer(firstYear, 'firstYear'), immeubleIn: immovable, anneeIn: integer(year) })
    if (!period.dansLaPeriode) return null
    const kept = CibsL22326.proportionRetenue({ dateAppreciationIn: asOf, proportionPremiereAnneeIn: share(referenceDeductionPercent), proportionAnneeIn: share(yearDeductionPercent), anneeDePriseEnCompteIn: false })
    const rule = CibsL22325.taxeDeductibleAnnee({ dateAppreciationIn: asOf, taxeIn: money(asset.initialVatCents, 'initialVatCents'), immeubleIn: immovable, proportionDeductibleIn: kept.proportionRetenue })
    const deductibleCents = cents(rule.taxeDeductible)
    const regularisationCents = kept.reputeeIdentique ? 0 : deductibleCents - deductibleAtPercent(yearEnd, cents(rule.montantImpute), referenceDeductionPercent)
    return {
      regime,
      firstYear,
      lastYear: int(period.derniereAnnee),
      referenceDeductionPercent,
      yearDeductionPercent,
      due: regularisationCents !== 0,
      regularisationCents,
      deductibleCents,
      deadline: null,
      sources: [
        ...sourceOn('CIBS, art. L223-24', CibsL22324, yearEnd),
        ...sourceOn('CIBS, art. L223-25', CibsL22325, yearEnd),
        ...sourceOn('CIBS, art. L223-26', CibsL22326, yearEnd),
        ...(immovable ? sourceOn('CIBS, art. L231-31', CibsL23131, yearEnd) : []),
      ],
    }
  }
  if (!textInForce(Cgian2207, yearEnd)) return null
  const rule = Cgian2207.regularisationAnnuelle({
    dateAppreciationIn: date(yearEnd),
    natureIn: natureOf(immovable),
    taxeInitialeIn: money(asset.initialVatCents, 'initialVatCents'),
    assujettissementAnneeIn: share(ofYear.liabilityPercent),
    taxationAnneeIn: share(ofYear.taxationPercent),
    admissionAnneeIn: share(ofYear.admissionPercent),
    assujettissementReferenceIn: share(reference.liabilityPercent),
    taxationReferenceIn: share(reference.taxationPercent),
    admissionReferenceIn: share(reference.admissionPercent),
    membreAssujettiUniqueAvecOptionIn: false,
  })
  return {
    regime,
    firstYear,
    lastYear,
    referenceDeductionPercent: wholePercent(rule.coefficientReference),
    yearDeductionPercent: wholePercent(rule.coefficientAnnee),
    due: rule.regularisationDue,
    regularisationCents: rule.regularisationDue ? cents(rule.regularisation) : 0,
    deductibleCents: null,
    deadline: isoDate(rule.dateLimite),
    sources: sourceOn('CGI, ann. II, art. 207, II', Cgian2207, yearEnd),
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
 * the VAT borne is unknown, or the period is over. `exempted`: a transfer of
 * a universality of CGI art. 257 bis (Cibs_l211_108.transmissionActivite, Cgi_257_bis.transmissionUniversalite of @kledg/law), for
 * which art. 207, III, 4 makes no regularisation.
 */
export function disposalVatRegularisation(asset: VatFollowedAsset, disposalDate: string, event: DisposalVatEvent, exempted = false): DisposalVatRegularisation | null {
  if (asset.initialVatCents <= 0) return null
  const { regime, firstYear, lastYear } = regularisationYears(asset, yearOf(disposalDate))
  if (regime === 'cibs-l223-25') return null
  if (yearOf(disposalDate) >= lastYear) return null
  if (!textInForce(Cgian2207, disposalDate)) return null
  const E = Cgian2207.Evenement
  const rule = globalRegularisation(asset, disposalDate, firstYear, event === 'sale_with_vat' ? E.CessionSoumise(UNIT) : event === 'sale_without_vat' ? E.CessionNonSoumise(UNIT) : E.CessationOperationsImposables(UNIT), exempted)
  return { event, remainingYears: int(rule.anneesRestantes), regularisationCents: cents(rule.regularisation), certificateVatCents: cents(rule.taxeAttestation), sources: sourceOn('CGI, ann. II, art. 207, III', Cgian2207, disposalDate) }
}

/** The global regularisation of CGI ann. II art. 207, III for an event on `day`, the text being in force then. */
function globalRegularisation(asset: VatFollowedAsset, day: string, firstYear: number, event: Cgian2207.Evenement, exempted: boolean) {
  const reference = referenceCoefficients(asset)
  return Cgian2207.regularisationGlobale({
    dateAppreciationIn: date(day),
    natureIn: natureOf(isImmovableAccount(asset.assetAccountCode)),
    taxeInitialeIn: money(asset.initialVatCents, 'initialVatCents'),
    anneeDebutIn: integer(firstYear, 'firstYear'),
    evenementIn: event,
    assujettissementReferenceIn: share(reference.liabilityPercent),
    taxationReferenceIn: share(reference.taxationPercent),
    admissionReferenceIn: share(reference.admissionPercent),
    dispenseIn: exempted,
  })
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
export function changeOfUseVatRegularisation(asset: VatFollowedAsset, day: string, kind: ChangeOfUseKind, newPercent: number): ChangeOfUseVatRegularisation | null {
  if (cibsInvestmentGoodsOn(day) || asset.initialVatCents <= 0) return null
  const { firstYear, lastYear } = regularisationYears(asset, yearOf(day))
  if (yearOf(day) < firstYear || yearOf(day) >= lastYear) return null
  const reference = referenceCoefficients(asset)
  if (!textInForce(Cgian2207, day)) return null
  const E = Cgian2207.Evenement
  const rule = globalRegularisation(asset, day, firstYear, kind === 'admission_change' ? E.ModificationAdmission(share(newPercent)) : E.ModificationTaxation(share(newPercent)), false)
  return {
    kind,
    previousPercent: kind === 'admission_change' ? reference.admissionPercent : reference.taxationPercent,
    newPercent,
    remainingYears: int(rule.anneesRestantes),
    regularisationCents: cents(rule.regularisation),
    sources: sourceOn('CGI, ann. II, art. 207, III', Cgian2207, day),
  }
}

/**
 * A reallocation of an investment good on its exit from the books, from
 * 2027 (CIBS art. L223-35): a sale (4°), with or without a right to deduct
 * (art. L223-41: a sale subject to VAT, or exempt with a right to deduct
 * such as an export or an intra-EU supply), the buyer holding the good as
 * an investment good or not (art. L223-39, 2°, b); a good that no longer
 * qualifies as an investment good (1°, art. L223-38); a broken link with
 * the taxed operations (5°, art. L223-42, 2°). A destruction "qui n'est pas
 * étrangère à l'exercice des activités économiques", or a theft, does not
 * break that link (art. L221-17).
 */
export type ExitReallocation =
  | { kind: 'sale'; rightToDeduct: boolean; buyerHoldsAsInvestmentGood: boolean }
  | { kind: 'no_longer_investment_good' }
  | { kind: 'link_broken' }

export interface ResidualTaxOnExit {
  reallocation: ExitReallocation['kind']
  /** What becomes of the residual tax (@kledg/law): fully deductible, not deductible, passed to the buyer, deductible as other goods, or over a new period. */
  treatment: ResidualTaxTreatment
  /** Calendar years after the year of the exit until the end of the period. */
  remainingYears: number
  /** The residual tax: the amounts allocated to those years (art. L223-29 and L223-25). */
  residualCents: number
  /** The part of it the company deducts now; null when it is deducted under the rules of other goods (art. L223-38) or over a new period (art. L223-39, 1°). */
  deductibleCents: number | null
  /** The part of it deducted when the asset was acquired, at the reference proportion. */
  alreadyDeductedCents: number
  /** Positive: more VAT to deduct; negative: VAT to pay back; null when deductibleCents is. */
  regularisationCents: number | null
  /** Residual tax deemed borne by the buyer (art. L223-39, 2° and L223-40); 0 when nothing passes. */
  transferredCents: number
  /** First year of a new deduction period (art. L223-39, 1°); null without one. */
  newPeriodFirstYear: number | null
  sources: Array<{ label: string; url: string }>
}

const lawExit = (exit: ExitReallocation | { kind: 'sector_transfer' | 'deemed_supply'; newUseStart?: string }): InvestmentGoodExit =>
  exit.kind === 'sale' ? { kind: 'sale', rightToDeduct: exit.rightToDeduct, buyerHoldsAsInvestmentGood: exit.buyerHoldsAsInvestmentGood } : exit

/**
 * The residual tax of a reallocation from 2027-01-01, a "réaffectation" of
 * CIBS art. L223-35 that ends the deduction period at the end of its year
 * (art. L223-37), from the modules of art. L223-27 to L223-29 and
 * L223-35 to L223-42 of @kledg/law. Null before 2027, when the VAT borne is
 * unknown, or out of scope (exit in the last calendar year of the period,
 * art. L223-27).
 *
 * The regularisation is the deductible residual tax less what was deducted
 * of it at the acquisition (art. L224-9, 3° and L226-5: the amount found,
 * "corrigé [...] des montants positifs ou négatifs constatés
 * antérieurement"). Reading kept: the acquisition deducted each year's
 * share at the reference proportion recorded on the asset.
 */
export function residualTaxOnExit(asset: VatFollowedAsset, day: string, exit: ExitReallocation | { kind: 'sector_transfer' | 'deemed_supply'; newUseStart?: string }): ResidualTaxOnExit | null {
  if (asset.initialVatCents <= 0 || !textInForce(CibsL22329, day)) return null
  const reference = referenceCoefficients(asset)
  const referenceDeductionPercent = deductionPercent(day, reference.liabilityPercent, reference.taxationPercent, reference.admissionPercent)
  const good = lawExit(exit)
  const asOf = date(day)
  const immovable = isImmovableAccount(asset.assetAccountCode)
  const vat = money(asset.initialVatCents, 'initialVatCents')
  const E = CibsL22335.Evenement
  const event = { sale: E.TransmissionOnereuse, no_longer_investment_good: E.PerteQualification, sector_transfer: E.TransfertEntreSecteurs, deemed_supply: E.OperationAssimilee, link_broken: E.RuptureDuLien }[good.kind](UNIT)
  const sale = good.kind === 'sale' ? good : null
  const rightToDeduct = sale?.rightToDeduct ?? false
  const buyerHolds = sale?.buyerHoldsAsInvestmentGood ?? false
  const newUseStart = (good.kind === 'sector_transfer' || good.kind === 'deemed_supply') && good.newUseStart ? date(good.newUseStart) : asOf

  const r = CibsL22329.taxeResiduelle({ dateAppreciationIn: asOf, taxeIn: vat, immeubleIn: immovable, anneeDebutIn: integer(yearOf(asset.inServiceDate), 'firstYear') })
  if (!r.dansLeChamp) return null
  const full = CibsL22341.reaffectationOuvrantDroit({ dateAppreciationIn: asOf, evenementIn: event, operationOuvrantDroitADeductionIn: rightToDeduct, taxeResiduelleIn: r.taxeResiduelle })
  const period = CibsL22339.nouvellePeriode({ dateAppreciationIn: asOf, evenementIn: event, operationOuvrantDroitADeductionIn: rightToDeduct, destinataireBienDInvestissementIn: buyerHolds, debutNouvelleUtilisationIn: newUseStart })
  const lost = CibsL22338.perteQualification({ dateAppreciationIn: asOf, evenementIn: event })
  const none = CibsL22342.taxeResiduelleNonDeductible({ dateAppreciationIn: asOf, evenementIn: event, operationOuvrantDroitADeductionIn: rightToDeduct, destinataireBienDInvestissementIn: buyerHolds })
  const treatment: ResidualTaxTreatment = full.integralementDeductible
    ? 'fully_deductible'
    : period.transfertAuDestinataire
      ? 'transferred_to_buyer'
      : period.nouvellePeriode
        ? 'new_period'
        : lost.deductibleCommeAutresBiens
          ? 'as_other_goods'
          : 'not_deductible'
  if (treatment === 'not_deductible' && !none.nonDeductible) throw new Error('CIBS art. L223-42: the reallocation falls under no article')
  const deductibleCents = treatment === 'fully_deductible' ? cents(full.taxeDeductible) : treatment === 'not_deductible' || treatment === 'transferred_to_buyer' ? 0 : null
  // The buyer's share (art. L223-40); Kledg records no first use by the buyer
  const transferredCents =
    treatment === 'transferred_to_buyer'
      ? cents(
          CibsL22340.taxeResiduelleDuDestinataire({ dateAppreciationIn: asOf, conditionsRempliesIn: true, taxeResiduelleIn: r.taxeResiduelle, immeubleIn: immovable, anneeDebutUtilisationIn: integer(0), perteQualificationAvantUtilisationIn: false })
            .taxeSupporteeParLeDestinataire,
        )
      : 0
  const remainingYears = int(r.anneesRestantes)
  const alreadyDeductedCents = cents(CibsL22325.taxeDeductibleAnnee({ dateAppreciationIn: asOf, taxeIn: vat, immeubleIn: immovable, proportionDeductibleIn: share(referenceDeductionPercent) }).taxeDeductible) * remainingYears

  const at = (label: string, module: Versioned<string>) => sourceOn(label, module, day)
  const treatmentSources: Record<ResidualTaxTreatment, Source[]> = {
    fully_deductible: at('CIBS, art. L223-41', CibsL22341),
    not_deductible: at('CIBS, art. L223-42', CibsL22342),
    new_period: at('CIBS, art. L223-39', CibsL22339),
    transferred_to_buyer: [...at('CIBS, art. L223-39', CibsL22339), ...at('CIBS, art. L223-40', CibsL22340)],
    as_other_goods: at('CIBS, art. L223-38', CibsL22338),
  }
  return {
    reallocation: exit.kind as ExitReallocation['kind'],
    treatment,
    remainingYears,
    residualCents: cents(r.taxeResiduelle),
    deductibleCents,
    alreadyDeductedCents,
    regularisationCents: deductibleCents === null ? null : regularisationOn(day, deductibleCents, alreadyDeductedCents),
    transferredCents,
    newPeriodFirstYear: period.nouvellePeriode ? int(period.anneeDebut) : null,
    sources: [
      ...at('CIBS, art. L223-27', CibsL22327),
      ...at('CIBS, art. L223-28', CibsL22328),
      ...at('CIBS, art. L223-29', CibsL22329),
      ...at('CIBS, art. L223-25', CibsL22325),
      ...at('CIBS, art. L223-35', CibsL22335),
      ...(good.kind === 'sector_transfer' ? at('CIBS, art. L223-36', CibsL22336) : []),
      ...at('CIBS, art. L223-37', CibsL22337),
      ...treatmentSources[treatment],
      ...(deductibleCents !== null ? at('CIBS, art. L226-5', CibsL2265) : []),
    ],
  }
}

/** A change of use from 2027 (CIBS art. L223-32 and L223-33), as Kledg records it: the coefficient d'admission changed by the rules, or the coefficient de taxation. */
export interface CibsChangeOfUse {
  event: ChangeOfUseEvent
  previousDeductionPercent: number
  newDeductionPercent: number
  remainingYears: number
  residualCents: number
  /** Residual tax deductible with the new use (art. L223-34). */
  deductibleCents: number
  /** Positive: more VAT to deduct; negative: VAT to pay back. */
  regularisationCents: number
  sources: Array<{ label: string; url: string }>
}

/**
 * The regularisation of a change of use on `date`, from 2027 (CIBS art.
 * L223-32 to L223-34, the modules of @kledg/law): the residual
 * tax deductible at the new share of deductible VAT, less what was deducted
 * of it at the reference share. A new coefficient d'admission is a change
 * of the rules excluding the right to deduct (art. L223-33, first
 * paragraph); a new coefficient de taxation means the asset starts (higher)
 * or stops (lower) being used for operations with a right to deduct (art.
 * L223-32, 1° and 2°). Null before 2027, when the VAT borne is unknown, the
 * share does not change, or the change is out of scope (last year of the
 * period, art. L223-27).
 */
export function cibsChangeOfUseRegularisation(asset: VatFollowedAsset, day: string, kind: ChangeOfUseKind, newPercent: number): CibsChangeOfUse | null {
  if (!cibsInvestmentGoodsOn(day) || asset.initialVatCents <= 0 || !textInForce(CibsL22334, day)) return null
  const reference = referenceCoefficients(asset)
  const after = kind === 'admission_change' ? { ...reference, admissionPercent: newPercent } : { ...reference, taxationPercent: newPercent }
  const previousDeductionPercent = deductionPercent(day, reference.liabilityPercent, reference.taxationPercent, reference.admissionPercent)
  const newDeductionPercent = deductionPercent(day, after.liabilityPercent, after.taxationPercent, after.admissionPercent)
  const event: ChangeOfUseEvent = kind === 'admission_change' ? 'exclusion_rules_change' : newPercent > reference.taxationPercent ? 'start_deductible_use' : 'end_deductible_use'
  if (kind === 'taxation_change' && newPercent === reference.taxationPercent) return null
  const asOf = date(day)
  const assimilated = CibsL22333.evenementAssimile({ dateAppreciationIn: asOf, evolutionDesExclusionsIn: event === 'exclusion_rules_change', debutOuFinDeRegimeParticulierIn: false })
  const U = CibsL22332.Evenement
  const use = CibsL22332.modificationUtilisation({
    dateAppreciationIn: asOf,
    evenementIn: event === 'start_deductible_use' ? U.DebutUtilisationOuvrantDroit(UNIT) : event === 'end_deductible_use' ? U.FinUtilisationOuvrantDroit(UNIT) : assimilated.assimile ? U.EvenementAssimile(UNIT) : U.AutreEvenement(UNIT),
    ruptureDuLienIn: false,
  })
  if (!use.modification) throw new Error(`CIBS art. L223-32: ${event} is not a change of use`)
  const base = { dateAppreciationIn: asOf, taxeIn: money(asset.initialVatCents, 'initialVatCents'), immeubleIn: isImmovableAccount(asset.assetAccountCode), anneeDebutIn: integer(yearOf(asset.inServiceDate), 'firstYear') }
  const r = CibsL22334.taxeResiduelleDeductible({ ...base, proportionNouvelleIn: share(newDeductionPercent) })
  if (!r.dansLeChamp) return null
  const before = CibsL22334.taxeResiduelleDeductible({ ...base, proportionNouvelleIn: share(previousDeductionPercent) })
  const deductibleCents = cents(r.taxeResiduelleDeductible)
  const at = (label: string, module: Versioned<string>) => sourceOn(label, module, day)
  return {
    event,
    previousDeductionPercent,
    newDeductionPercent,
    remainingYears: int(r.anneesRestantes),
    residualCents: cents(r.taxeResiduelle),
    deductibleCents,
    regularisationCents: regularisationOn(day, deductibleCents, cents(before.taxeResiduelleDeductible)),
    sources: [
      ...at('CIBS, art. L223-27', CibsL22327),
      ...at('CIBS, art. L223-28', CibsL22328),
      ...at('CIBS, art. L223-29', CibsL22329),
      ...at('CIBS, art. L223-25', CibsL22325),
      ...at('CIBS, art. L223-32', CibsL22332),
      ...(event === 'exclusion_rules_change' ? at('CIBS, art. L223-33', CibsL22333) : []),
      ...at('CIBS, art. L223-34', CibsL22334),
      ...at('CIBS, art. L226-5', CibsL2265),
    ],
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
  vat: chartAccount(vatSubdivision('DeductibleSurImmobilisations')),
  income: listedAccount('758'),
  charge: listedAccount('6352'),
} as const

/** The subdivision of the list `Pcg_1214_44.compteDeTaxe` names (PCG art. 1214-44 and art. 1121-1, `vatAccount`); throws when there is none (a bug). */
function vatSubdivision(taxe: 'DeductibleSurImmobilisations'): { number: string; label: string } {
  const { root, label } = vatAccount(taxe)
  return { number: root, label }
}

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
