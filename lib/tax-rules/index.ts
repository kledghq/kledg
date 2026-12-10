/**
 * Tax rules written in Catala next to the law text (lib/tax-rules/catala)
 * and compiled to TypeScript (lib/tax-rules/generated) by the TypeScript
 * backend of the Catala fork, https://github.com/kledghq/catala (branch
 * typescript-backend). Regenerate with scripts/tax-rules/generate.sh; never
 * edit generated/ or runtime/ by hand (the manifest test fails).
 *
 * This file is the typed API Kledg uses: amounts in cents as plain numbers
 * (Kledg's convention), converted to the exact integers of the generated
 * code. Pure, no imports outside lib/tax-rules.
 *
 * - franchiseEligibility: franchise en base de TVA from 2027-01-01 (CIBS
 *   art. L233-3, L233-9, L233-10);
 * - ca3Periodicity: monthly or quarterly CA3 from 2027-01-01 (CGI art. 287,
 *   3 and 3 bis);
 * - corporateTax: IS at the rates of CGI art. 219, I.
 */

import * as R from './runtime'
import * as Franchise from './generated/Franchise_tva'
import * as Ca3 from './generated/Periodicite_ca3'
import * as Is from './generated/Taux_is'

export { CatalaError } from './runtime'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'

export interface LawSource {
  label: string
  url: string
}

function money(cents: number, name: string): R.Money {
  if (!Number.isSafeInteger(cents)) throw new RangeError(`${name} must be a whole number of cents, got ${cents}`)
  return BigInt(cents)
}

function count(n: number, name: string): R.Integer {
  if (!Number.isSafeInteger(n) || n <= 0) throw new RangeError(`${name} must be a positive whole number, got ${n}`)
  return BigInt(n)
}

function cents(m: R.Money): number {
  const n = Number(m)
  if (!Number.isSafeInteger(n)) throw new RangeError(`Amount out of the safe integer range: ${m.toString()} cents`)
  return n
}

// Franchise en base de TVA (CIBS, from 2027-01-01)

export type FranchiseActivity = 'general' | 'lawyer_author_performer'

/**
 * Turnover of an evaluation period, cents. For the general activity: all
 * operations and, among them, services other than sales to consume on the
 * spot and lodging (L233-9). For avocats, auteurs and artistes-interprètes:
 * "opérations métiers" (L233-11) and the other operations (L233-10).
 */
export type FranchiseTurnover =
  | { allCents: number; servicesCents: number }
  | { professionalCents: number; otherCents: number }

export interface FranchiseInput {
  activity: FranchiseActivity
  previousYear: FranchiseTurnover
  /** From 1 January of the current year up to the day of the check. */
  currentYear: FranchiseTurnover
  /** Rattachée au territoire métropolitain (L233-3, 1°); default true. */
  metropolitan?: boolean
  /** Renonciation à la franchise (L233-3, 3°, L233-6); default false. */
  waived?: boolean
}

export interface CeilingPair {
  previousYearCents: number
  currentYearCents: number
}

export interface FranchiseResult {
  eligible: boolean
  /** A previous-year ceiling is exceeded: the franchise ended on 1 January. */
  exceededPreviousYear: boolean
  /** A current-year ceiling is exceeded: the franchise ends on the day of the excess. */
  exceededCurrentYear: boolean
  /** All operations (L233-9) or opérations métiers (L233-10). */
  mainCeiling: CeilingPair
  /** Services (L233-9) or other operations (L233-10). */
  secondaryCeiling: CeilingPair
  sources: LawSource[]
}

const FRANCHISE_SOURCES: LawSource[] = [
  { label: 'CIBS, art. L233-3', url: `${LEGIFRANCE}LEGIARTI000054524584` },
  { label: 'CIBS, art. L233-9', url: `${LEGIFRANCE}LEGIARTI000054524566` },
  { label: 'CIBS, art. L233-10', url: `${LEGIFRANCE}LEGIARTI000054524564` },
]

function franchiseTurnover(t: FranchiseTurnover, name: string): Franchise.ChiffreAffaires {
  const zero = BigInt(0)
  if ('allCents' in t) {
    return { toutesOperations: money(t.allCents, `${name}.allCents`), prestationsDeServices: money(t.servicesCents, `${name}.servicesCents`), operationsMetiers: zero, autresOperations: zero }
  }
  const professional = money(t.professionalCents, `${name}.professionalCents`)
  const other = money(t.otherCents, `${name}.otherCents`)
  return { toutesOperations: professional + other, prestationsDeServices: zero, operationsMetiers: professional, autresOperations: other }
}

/** Whether a company is an entreprise franchisée (CIBS art. L233-3), from 2027-01-01. */
export function franchiseEligibility(input: FranchiseInput): FranchiseResult {
  const general = input.activity === 'general'
  for (const [name, t] of [['previousYear', input.previousYear], ['currentYear', input.currentYear]] as const) {
    if (general !== 'allCents' in t) throw new TypeError(`${name}: the turnover split does not match the activity ${input.activity}`)
  }
  const r = Franchise.entrepriseFranchisee({
    activiteIn: general ? Franchise.Activite.Generale(null) : Franchise.Activite.AvocatAuteurArtisteInterprete(null),
    rattachementMetropolitainIn: input.metropolitan ?? true,
    renonciationIn: input.waived ?? false,
    chiffreAffairesAnneePrecedenteIn: franchiseTurnover(input.previousYear, 'previousYear'),
    chiffreAffairesAnneeEnCoursIn: franchiseTurnover(input.currentYear, 'currentYear'),
  })
  const pair = (p: Franchise.Plafond): CeilingPair => ({ previousYearCents: cents(p.anneeCivilePrecedente), currentYearCents: cents(p.anneeEnCours) })
  return {
    eligible: r.franchisee,
    exceededPreviousYear: r.depassementAnneePrecedente,
    exceededCurrentYear: r.depassementAnneeEnCours,
    mainCeiling: pair(r.plafondPrincipal),
    secondaryCeiling: pair(r.plafondSecondaire),
    sources: FRANCHISE_SOURCES,
  }
}

// CA3 periodicity (CGI art. 287, from 2027-01-01)

export interface Ca3PeriodicityInput {
  /** Chiffre d'affaires majoré des acquisitions taxables of the previous calendar year, cents (HT). */
  previousYearCents: number
  /** The same, from 1 January to the end of the month considered. */
  currentYearCents: number
  /** Option for monthly returns in force (287, 3 bis); default false. */
  monthlyOption?: boolean
}

export interface Ca3PeriodicityResult {
  periodicity: 'monthly' | 'quarterly'
  /** The thresholds of 287, 3, a and b are met (quarterly unless the monthly option is taken). */
  quarterlyConditionsMet: boolean
  /** The current-year threshold is exceeded: monthly from the first day of the month of the excess. */
  exceededCurrentYear: boolean
  thresholds: CeilingPair
  source: LawSource
}

/** Monthly or quarterly CA3 for the operations whose VAT is exigible from 2027-01-01. */
export function ca3Periodicity(input: Ca3PeriodicityInput): Ca3PeriodicityResult {
  const r = Ca3.periodiciteCA3({
    chiffreAffairesAnneePrecedenteIn: money(input.previousYearCents, 'previousYearCents'),
    chiffreAffairesAnneeEnCoursIn: money(input.currentYearCents, 'currentYearCents'),
    optionMensuelleIn: input.monthlyOption ?? false,
  })
  return {
    periodicity: r.periodicite.tag === 'Mensuelle' ? 'monthly' : 'quarterly',
    quarterlyConditionsMet: r.conditionsTrimestriellesRemplies,
    exceededCurrentYear: r.depassementEnCoursDAnnee,
    thresholds: { previousYearCents: cents(r.seuilAnneePrecedente), currentYearCents: cents(r.seuilAnneeEnCours) },
    source: { label: 'CGI, art. 287, 3 et 3 bis', url: `${LEGIFRANCE}LEGIARTI000051190827` },
  }
}

// Impôt sur les sociétés (CGI art. 219, I)

/** Whole calendar months when the exercice runs from a 1st to a month end, else days. */
export type ExerciceLength = { months: number } | { days: number }

export interface CorporateTaxInput {
  taxableProfitCents: number
  /** Chiffre d'affaires of the exercice (sum of the group for a parent company). */
  turnoverCents: number
  length: ExerciceLength
  capitalFullyPaidUp: boolean
  /** Held continuously for 75 % at least by natural persons (directly or through a company meeting the same conditions). */
  heldByNaturalPersons75: boolean
}

export interface CorporateTaxResult {
  /** Taxable profit rounded to the euro (0 for a loss). */
  roundedProfitCents: number
  turnoverTwelveMonthsCents: number
  reducedRateApplies: boolean
  reducedRateCeilingCents: number
  reducedBaseCents: number
  normalBaseCents: number
  reducedTaxCents: number
  normalTaxCents: number
  taxCents: number
  sources: LawSource[]
}

/** IS at 15 % (up to 42 500 € per twelve months, eligible SMEs) and 25 %, each rounded to the euro. */
export function corporateTax(input: CorporateTaxInput): CorporateTaxResult {
  const length = 'months' in input.length ? Is.DureeExercice.MoisEntiers(count(input.length.months, 'length.months')) : Is.DureeExercice.Jours(count(input.length.days, 'length.days'))
  const r = Is.impotSurLesSocietes({
    beneficeImposableIn: money(input.taxableProfitCents, 'taxableProfitCents'),
    chiffreAffairesIn: money(input.turnoverCents, 'turnoverCents'),
    dureeExerciceIn: length,
    capitalEntierementLibereIn: input.capitalFullyPaidUp,
    detentionPersonnesPhysiquesIn: input.heldByNaturalPersons75,
  })
  return {
    roundedProfitCents: cents(r.beneficeArrondi),
    turnoverTwelveMonthsCents: cents(r.chiffreAffairesDouzeMois),
    reducedRateApplies: r.tauxReduitApplicable,
    reducedRateCeilingCents: cents(r.plafondTauxReduit),
    reducedBaseCents: cents(r.baseTauxReduit),
    normalBaseCents: cents(r.baseTauxNormal),
    reducedTaxCents: cents(r.impotTauxReduit),
    normalTaxCents: cents(r.impotTauxNormal),
    taxCents: cents(r.impot),
    sources: [
      { label: 'CGI, art. 219, I', url: `${LEGIFRANCE}LEGIARTI000053542939` },
      { label: 'CGI, art. 1657, 1', url: `${LEGIFRANCE}LEGIARTI000051219510` },
    ],
  }
}
