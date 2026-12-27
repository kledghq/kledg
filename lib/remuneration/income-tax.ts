/**
 * Income tax of the household (impôt sur le revenu), on plain values, for
 * the remuneration simulator (docs/remuneration-dividendes.md), from the
 * rules of @kledg/law (named imports: the page imports this module too).
 * The tax on the incomes of a year is computed the year after: `taxDay`
 * gives the day whose versions are read (each version of CGI art. 197
 * holds the scale of the incomes of the year before).
 *
 * - CGI art. 194 (Cgi_194.quotientFamilial): the parts of quotient familial from
 *   the family situation and the children, joint taxation for a married or
 *   PACS couple.
 * - CGI art. 197, I (Cgi_197.impotBareme): scale per part, cap of the quotient
 *   familial, décote.
 * - CGI art. 83, 3° (Cgi_83.deductionForfaitaire): salaries (and, through art.
 *   62, the pay of a majority gérant) after the 10 % deduction for
 *   professional expenses, within its minimum and maximum.
 * - CGI art. 1657, 1 (Cgi_1657.arrondiCotisation): the base rounded to the nearest
 *   euro, 0,50 € counted as 1.
 * - CGI art. 223 sexies (Cgi_223_sexies.contributionHautsRevenus): the contribution
 *   exceptionnelle sur les hauts revenus on the revenu fiscal de référence,
 *   with the smoothing of an exceptional income (II, 1) when the reference
 *   incomes of the two previous years are given.
 * - CGI art. 224 (Cgi_224.contributionDifferentielle): the contribution
 *   différentielle sur les hauts revenus, from the incomes of 2025.
 *
 * - CGI art. 197 A, a (Cgi_197_a.impotMinimum): a director not domiciled in
 *   France pays the higher of the scale and the minimum tax of 20 % (30 %
 *   above the second bracket) on the income of French source; the
 *   withholding of CGI art. 182 A on the pay (Cgi_182_a.retenue, yearly
 *   tariff, with the threshold of CGI art. 1671 A) is set off against it (182 A, V).
 *
 * Not modelled: reductions and credits, the half parts of CGI art. 195, the
 * special caps of art. 197, I, 2, the change of family situation of 223
 * sexies, II, 2 and the exceptional income of art. 224, II, ninth paragraph
 * (counted for a quarter).
 */

import * as Cgi_182_a from '@kledg/law/Cgi_182_a'
import * as Cgi_197_a from '@kledg/law/Cgi_197_a'
import * as Cgi_223_sexies from '@kledg/law/Cgi_223_sexies'
import * as Cgi_224 from '@kledg/law/Cgi_224'
import * as Cgi_194 from '@kledg/law/Cgi_194'
import * as Cgi_197 from '@kledg/law/Cgi_197'
import * as Cgi_83 from '@kledg/law/Cgi_83'
import { UNIT, Decimal, cents, date, decimal, decimalOf, integer, money, textInForce } from '@kledg/law/valeurs'
import { heldScope } from '@/lib/law/held'
import type { FamilySituation } from './schemas'
import { LawNotHeldError, roundTaxToEuro } from '@/lib/corporate-tax/rules'
import { withholdingPaymentOf } from '@/lib/invoices/non-resident-withholding'
import { RULES_YEAR } from './rules'
import { bpRound } from '@/lib/law/numbers'

/** a x b / c rounded half away from zero (BigInt, exact for any amount). */
export function mulDiv(a: number, b: number, c: number): number {
  const n = BigInt(a) * BigInt(b)
  const d = BigInt(c)
  const negative = n < BigInt(0) !== d < BigInt(0)
  const absN = n < BigInt(0) ? -n : n
  const absD = d < BigInt(0) ? -d : d
  const q = (absN * BigInt(2) + absD) / (absD * BigInt(2))
  return Number(negative ? -q : q)
}

/** A rate in basis points of an amount, rounded to the cent. */
export const rate = (cents: number, bp: number) => mulDiv(cents, bp, 10_000)

/** The day the tax on the incomes of `incomeYear` is computed: the end of the year after, whose versions hold its scale and amounts. */
export const taxDay = (incomeYear: number) => `${incomeYear + 1}-12-31`

/** The year of the incomes whose scale the version of CGI art. 197 in force on `asOf` holds: the year before the version took effect. */
export function scaleIncomeYear(asOf: string): number | null {
  const version = textInForce(Cgi_197, asOf)?.version
  const from = version ? /(\d{4})_\d{2}_\d{2}$/.exec(version) : null
  return from ? Number(from[1]) - 1 : null
}

/**
 * The year of the incomes whose scale the simulator applies for the incomes
 * of `incomeYear` (RULES_YEAR by default): the last scale voted
 * (Cgi_197), null when none is held. Pure, client-safe.
 */
export function appliedScaleIncomeYear(incomeYear: number = RULES_YEAR): number | null {
  const year = scaleIncomeYear(taxDay(incomeYear))
  return year === null ? null : Math.min(year, incomeYear)
}

/** Taxable salary after the 10 % deduction for professional expenses (CGI art. 83, 3°), within its minimum and maximum. */
export function salaryAfterDeduction(taxableSalaryCents: number, asOf: string): number {
  if (taxableSalaryCents <= 0) return 0
  return heldScope(Cgi_83, 'la déduction forfaitaire pour frais professionnels (CGI, art. 83, 3°)', asOf, () => cents(Cgi_83.deductionForfaitaire({ dateAppreciationIn: date(asOf), revenuBrutIn: money(taxableSalaryCents, 'payCents') }).revenuNet))
}

export interface IncomeTaxResult {
  /** Revenu net imposable, rounded to the nearest euro as the scale is applied (CGI art. 1657, 1). */
  taxableIncomeCents: number
  /** Tax by the scale with the cap of the quotient familial. */
  grossTaxCents: number
  decoteCents: number
  /** Tax due by the scale (before the PFU, which is added apart). */
  taxCents: number
  /** Highest rate of the scale reached per part, in basis points. */
  marginalRateBp: number
  capped: boolean
}

/** Income tax of a household on its net taxable income (scale, quotient familial cap, décote; CGI art. 197, I). */
export function incomeTax(netTaxableIncomeCents: number, household: Household, asOf: string): IncomeTaxResult {
  // CGI art. 1657, 1: rounded to the nearest euro, the half counted as 1; a negative income is nil (art. 1724, used before 2023, takes no negative amount)
  const income = roundTaxToEuro(Math.max(netTaxableIncomeCents, 0), asOf)
  const quarters = household.parts * 4
  if (!Number.isSafeInteger(quarters) || quarters < (household.joint ? 8 : 4)) {
    throw new RangeError(`parts must be a multiple of 0.25, at least ${household.joint ? 2 : 1}, got ${household.parts}`)
  }
  const r = heldScope(Cgi_197, 'le barème de l’impôt sur le revenu (CGI, art. 197)', asOf, () =>
    Cgi_197.impotBareme({ dateAppreciationIn: date(asOf), revenuImposableIn: money(income, 'taxableIncomeCents'), nombrePartsIn: new Decimal(BigInt(quarters), BigInt(4)), impositionCommuneIn: household.joint }),
  )
  return {
    taxableIncomeCents: income,
    grossTaxCents: cents(r.impotBrut),
    decoteCents: cents(r.decote),
    taxCents: cents(r.impot),
    marginalRateBp: bpRound(r.tauxMarginal),
    capped: r.plafonnementApplique,
  }
}

/** Income tax of a director not domiciled in France (CGI art. 197 A), with the withholding on the pay set off (182 A, V). */
export interface NonResidentTaxResult {
  /** 182 A withholding on the yearly pay after the deduction for professional expenses, 0 when nothing is withheld. */
  withholdingCents: number
  /** 20 % of the income up to the upper limit of the second bracket, 30 % above. */
  minimumTaxCents: number
  /** The higher of the scale tax and the minimum. */
  taxCents: number
  /** Tax left after the withholding. */
  dueCents: number
  /** The minimum is above the scale. */
  minimumApplied: boolean
}

/**
 * The withholding of CGI art. 182 A on a year's pay of a director not domiciled in France, `payAfterDeductionCents`
 * being the taxable pay after the deduction for professional expenses (182 A, II); the yearly tariff of the year of
 * the pay (`incomeYear`), paid on its last day. 0 under the first limit or within the 8 € threshold of CGI art. 1671 A.
 */
export function nonResidentPayWithholding(payAfterDeductionCents: number, incomeYear: number): number {
  const asOf = `${incomeYear}-12-31`
  const what = 'la retenue à la source sur les salaires des non-résidents (CGI, art. 182 A)'
  const r = heldScope(Cgi_182_a, what, asOf, () =>
    Cgi_182_a.retenue({
      dateAppreciationIn: date(asOf),
      baseIn: money(Math.max(payAfterDeductionCents, 0), 'payAfterDeductionCents'),
      periodeIn: Cgi_182_a.Periode.Annee(UNIT),
      nombreDePeriodesIn: integer(1),
      sommesDeSourceFrancaiseIn: true,
      beneficiaireNonDomicilieIn: true,
      salairesDeLArticle182ABisIn: false,
      gainDuIvDeLArticle163BisHIn: false,
      outreMerIn: false,
    }),
  )
  if (!r.applicable) throw new LawNotHeldError(what, asOf)
  return withholdingPaymentOf(asOf, r.dansLeChamp, cents(r.retenue)).withheld ? cents(r.retenue) : 0
}

/** The income tax of a director not domiciled in France on `scale` (incomeTax of the income of French source): the minimum tax of CGI art. 197 A, a, less the withholdings. */
export function nonResidentIncomeTax(scale: IncomeTaxResult, withholdingCents: number, asOf: string): NonResidentTaxResult {
  const what = 'l’impôt minimum des non-résidents (CGI, art. 197 A)'
  const r = heldScope(Cgi_197_a, what, asOf, () =>
    Cgi_197_a.impotMinimum({
      dateAppreciationIn: date(asOf),
      revenuNetImposableIn: money(scale.taxableIncomeCents, 'taxableIncomeCents'),
      outreMerIn: false,
      tauxMondialJustifieIn: false,
      tauxMondialIn: decimal(0),
      impotBaremeIn: money(scale.taxCents, 'scaleTaxCents'),
      retenuesIn: money(withholdingCents, 'withholdingCents'),
    }),
  )
  if (!r.applicable) throw new LawNotHeldError(what, asOf)
  const taxCents = cents(r.impot)
  return { withholdingCents, minimumTaxCents: cents(r.impotMinimum), taxCents, dueCents: cents(r.resteDu), minimumApplied: taxCents > scale.taxCents }
}

/** Family of the household as the simulator takes it (CGI art. 6 and 194 to 196 B). */
export interface HouseholdInputs {
  familySituation?: FamilySituation
  children?: number
  alternatingChildren?: number
  livesAlone?: boolean
  /** Parts typed in a scenario saved before the family situation was asked. */
  householdParts?: number
  dependents?: number
}

export interface Household {
  situation: FamilySituation
  mainChildren: number
  alternatingChildren: number
  livesAlone: boolean
  /** Parts of quotient familial (CGI art. 194, from @kledg/law). */
  parts: number
  /** Married or PACS partners taxed jointly. */
  joint: boolean
  /** Persons in charge for the contribution différentielle (CGI art. 224, III, 2°): the number typed, else the children. */
  dependents: number
  /** The situation was read back from the parts of an older scenario: the page asks to check it. */
  fromSavedParts: boolean
}

/** Kledg's family situations as CGI art. 194 names them. */
const FAMILY_SITUATION: Record<FamilySituation, (v: typeof UNIT) => Cgi_194.SituationFamille> = { single: Cgi_194.SituationFamille.Celibataire, married: Cgi_194.SituationFamille.Marie, widowed: Cgi_194.SituationFamille.Veuf }

/**
 * The household of a simulation: its parts by CGI art. 194 on `asOf`. A scenario saved with parts only (before the
 * family situation was asked) is read as a couple from two parts and its extra parts as children; the simulation
 * says so.
 */
export function householdOf(inputs: HouseholdInputs, asOf: string): Household {
  const fromSavedParts = inputs.familySituation === undefined && inputs.householdParts !== undefined
  const situation: FamilySituation = inputs.familySituation ?? (fromSavedParts && (inputs.householdParts ?? 1) >= 2 ? 'married' : 'single')
  const mainChildren = inputs.children ?? (fromSavedParts ? childrenFromSavedParts(inputs.householdParts ?? 1) : 0)
  const alternatingChildren = inputs.alternatingChildren ?? 0
  const livesAlone = situation !== 'married' && (inputs.livesAlone ?? false)
  const q = heldScope(Cgi_194, 'le quotient familial (CGI, art. 194)', asOf, () =>
    Cgi_194.quotientFamilial({
      dateAppreciationIn: date(asOf),
      situationIn: FAMILY_SITUATION[situation](UNIT),
      enfantsChargePrincipaleIn: integer(mainChildren, 'mainChildren'),
      enfantsResidenceAlterneeIn: integer(alternatingChildren, 'alternatingChildren'),
      vitSeulIn: livesAlone,
    }),
  )
  return { situation, mainChildren, alternatingChildren, livesAlone, parts: decimalOf(q.parts), joint: situation === 'married', dependents: inputs.dependents ?? mainChildren + alternatingChildren, fromSavedParts }
}

/**
 * Contribution exceptionnelle sur les hauts revenus of a household (CGI art. 223 sexies) on its revenu fiscal de
 * référence, smoothed (II, 1) when the two previous years are given. To the cent.
 */
export function highIncomeContribution(referenceIncomeCents: number, joint: boolean, asOf: string, smoothing?: HighIncomeSmoothing) {
  const r = heldScope(Cgi_223_sexies, 'la contribution exceptionnelle sur les hauts revenus (CGI, art. 223 sexies)', asOf, () =>
    Cgi_223_sexies.contributionHautsRevenus({
      dateAppreciationIn: date(asOf),
      revenuFiscalDeReferenceIn: money(Math.max(referenceIncomeCents, 0), 'referenceIncomeCents'),
      impositionCommuneIn: joint,
      revenuAnneePrecedenteIn: money(smoothing?.previousYearCents ?? 0, 'previousYearCents'),
      revenuPenultiemeAnneeIn: money(smoothing?.yearBeforeCents ?? 0, 'yearBeforeCents'),
      passibleDeuxAnneesPrecedentesIn: smoothing?.liableBothYears ?? false,
    }),
  )
  return { contributionCents: cents(r.contribution), withoutSmoothingCents: cents(r.contributionSansLissage), smoothed: r.lissageApplicable }
}

/** Revenus fiscaux de référence of the two previous years (CGI art. 223 sexies, II). */
export interface HighIncomeSmoothing {
  previousYearCents: number
  yearBeforeCents: number
  /** Liable to the income tax both years for more than half of the income (II, 1, third paragraph). */
  liableBothYears: boolean
}

/** Children of a scenario saved with parts only: the parts above one (two for a couple) read back by CGI art. 194. */
function childrenFromSavedParts(parts: number): number {
  const extraQuarters = Math.max(Math.round(parts * 4) - (parts >= 2 ? 8 : 4), 0)
  return extraQuarters <= 4 ? Math.floor(extraQuarters / 2) : 2 + Math.floor((extraQuarters - 4) / 4)
}

export interface DifferentialContributionInput {
  /** Year of the incomes: the contribution applies from the incomes of 2025. */
  incomeYear: number
  /** Revenu fiscal de référence of the household (CGI art. 1417, IV, 1°). */
  referenceIncomeCents: number
  /** Items left out of the revenu de référence of art. 224, II: here the 40 % abatement on dividends (II, 1°). */
  excludedCents: number
  joint: boolean
  /** Income tax of the household (scale and flat rate of 12,8 %), III, 2°. */
  incomeTaxCents: number
  dependents: number
}

/**
 * Contribution différentielle sur les hauts revenus (CGI art. 224, @kledg/law Cgi_224.contributionDifferentielle):
 * 20 % of the revenu de référence above its threshold, within the décote of V, less the income tax, the
 * contribution of art. 223 sexies (without its smoothing), 1 500 € per dependant and 12 500 € for a couple. Nil
 * for the incomes before 2025, which it does not cover. To the cent.
 */
export function differentialContribution(input: DifferentialContributionInput): number {
  const asOf = `${input.incomeYear}-12-31`
  if (!textInForce(Cgi_224, asOf)) return 0
  const r = Cgi_224.contributionDifferentielle({
    dateAppreciationIn: date(asOf),
    revenuFiscalDeReferenceIn: money(Math.max(input.referenceIncomeCents, 0), 'referenceIncomeCents'),
    elementsExclusIn: money(Math.max(input.excludedCents, 0), 'excludedCents'),
    impositionCommuneIn: input.joint,
    personnesAChargeIn: integer(input.dependents, 'dependents'),
    impotSurLeRevenuIn: money(input.incomeTaxCents, 'incomeTaxCents'),
    avantagesReintegresIn: money(0),
    impositionsRetrancheesIn: money(0),
    prelevementsLiberatoiresIn: money(0),
  })
  return cents(r.contribution)
}
