/**
 * Law as code: rules written in Catala next to the text of the law
 * (lib/law/catala) and compiled to TypeScript (lib/law/generated) by the
 * TypeScript backend of the Catala fork, https://github.com/kledghq/catala
 * (branch typescript-backend). Regenerate with scripts/law/generate.sh; never
 * edit generated/ or runtime/ by hand (the manifest test fails). The whole
 * workflow: docs/law-as-code.md.
 *
 * This file is the typed API Kledg uses: amounts in cents as plain numbers
 * (Kledg's convention), dates as calendar days (yyyy-mm-dd). Every rule is
 * dated: `asOf` picks the version of the law in force, as the Catala rule
 * decides it (its TexteApplicable scope), and the result names that version.
 * Before the first version Kledg holds, the result is `{ applicable: false }`:
 * no guess.
 *
 * - franchiseEligibility: franchise en base de TVA (CGI 293 B from
 *   2025-03-01, CIBS L233-3, L233-9, L233-10 from 2027-01-01);
 * - ca3Periodicity: monthly or quarterly CA3 (CGI 287 in its 2025-2026 and
 *   2027 versions);
 * - corporateTax: IS at the rates of CGI art. 219, I (versions of 2023 and
 *   2026);
 * - maxPaymentDueDate: latest due date of the general rule of Code de
 *   commerce art. L441-10, I (versions of 2019 and 2027).
 */

import * as R from './runtime'
import * as FranchiseTva from './generated/Franchise_tva'
import * as Ca3 from './generated/Periodicite_ca3'
import * as Is from './generated/Taux_is'
import * as Payment from './generated/Delais_paiement'

export { CatalaError } from './runtime'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'

export interface LawSource {
  label: string
  url: string
}

/** No version of the law held by Kledg applies on `asOf`. */
export interface NoRule {
  applicable: false
  asOf: string
}

/** The version of the law that gave the result, and its articles. */
export interface Applicable {
  applicable: true
  asOf: string
  /** Version id, as the Catala rule names it (Texte enumeration). */
  version: string
  sources: LawSource[]
}

export type Dated<T> = NoRule | (Applicable & T)

function day(asOf: string): R.CDate {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(asOf)
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate()) return R.date(y, mo, d)
  }
  throw new RangeError(`asOf must be a calendar day yyyy-mm-dd, got ${asOf}`)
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

function optionalCents(o: R.Option<R.Money>): number | null {
  return o.tag === 'Present' ? cents(o.value) : null
}

const art = (label: string, id: string): LawSource => ({ label, url: `${LEGIFRANCE}${id}` })

// Franchise en base de TVA

export type FranchiseActivity = 'general' | 'lawyer_author_performer'

/**
 * Turnover of an evaluation period, cents. For the general activity: all
 * operations and, among them, services other than sales to consume on the
 * spot and lodging. For avocats, auteurs and artistes-interprètes: their
 * professional operations (293 B, I bis, B; L233-11) and the others.
 */
export type FranchiseTurnover =
  | { allCents: number; servicesCents: number }
  | { professionalCents: number; otherCents: number }

export interface FranchiseInput {
  /** The day of the check; its calendar year is the current year. */
  asOf: string
  activity: FranchiseActivity
  previousYear: FranchiseTurnover
  /** From 1 January of the current year up to `asOf`. */
  currentYear: FranchiseTurnover
  /** Established in France (293 B) or attached to metropolitan France (L233-3, 1°); default true. */
  eligibleTerritory?: boolean
  /** Option for paying VAT (293 F) or renonciation (L233-3, 3°); default false. */
  waived?: boolean
}

export interface CeilingPair {
  previousYearCents: number
  currentYearCents: number
}

export interface Franchise {
  eligible: boolean
  /** A previous-year ceiling is exceeded: the franchise ended on 1 January. */
  exceededPreviousYear: boolean
  /** A current-year ceiling is exceeded: the franchise ends on the day of the excess. */
  exceededCurrentYear: boolean
  /** All operations, or professional operations. */
  mainCeiling: CeilingPair
  /** Services, or other operations. */
  secondaryCeiling: CeilingPair
}

const FRANCHISE_SOURCES: Record<Exclude<FranchiseTva.Texte['tag'], 'AucunTexte'>, LawSource[]> = {
  Cgi293B: [art('CGI, art. 293 B, I, I bis et II', 'LEGIARTI000052488142')],
  Cibs: [art('CIBS, art. L233-3', 'LEGIARTI000054524584'), art('CIBS, art. L233-9', 'LEGIARTI000054524566'), art('CIBS, art. L233-10', 'LEGIARTI000054524564')],
}

function franchiseTurnover(t: FranchiseTurnover, name: string): FranchiseTva.ChiffreAffaires {
  const zero = BigInt(0)
  if ('allCents' in t) {
    return { toutesOperations: money(t.allCents, `${name}.allCents`), prestationsDeServices: money(t.servicesCents, `${name}.servicesCents`), operationsMetiers: zero, autresOperations: zero }
  }
  const professional = money(t.professionalCents, `${name}.professionalCents`)
  const other = money(t.otherCents, `${name}.otherCents`)
  return { toutesOperations: professional + other, prestationsDeServices: zero, operationsMetiers: professional, autresOperations: other }
}

/** Whether a company benefits from the franchise en base de TVA on `asOf`. */
export function franchiseEligibility(input: FranchiseInput): Dated<Franchise> {
  const general = input.activity === 'general'
  for (const [name, t] of [['previousYear', input.previousYear], ['currentYear', input.currentYear]] as const) {
    if (general !== 'allCents' in t) throw new TypeError(`${name}: the turnover split does not match the activity ${input.activity}`)
  }
  const asOf = day(input.asOf)
  const { texte } = FranchiseTva.texteApplicable({ dateAppreciationIn: asOf })
  if (texte.tag === 'AucunTexte') return { applicable: false, asOf: input.asOf }
  const r = FranchiseTva.entrepriseFranchisee({
    dateAppreciationIn: asOf,
    activiteIn: general ? FranchiseTva.Activite.Generale(null) : FranchiseTva.Activite.AvocatAuteurArtisteInterprete(null),
    territoireIn: input.eligibleTerritory ?? true,
    renonciationIn: input.waived ?? false,
    chiffreAffairesAnneePrecedenteIn: franchiseTurnover(input.previousYear, 'previousYear'),
    chiffreAffairesAnneeEnCoursIn: franchiseTurnover(input.currentYear, 'currentYear'),
  })
  const pair = (p: FranchiseTva.Plafond): CeilingPair => ({ previousYearCents: cents(p.anneeCivilePrecedente), currentYearCents: cents(p.anneeEnCours) })
  return {
    applicable: true,
    asOf: input.asOf,
    version: texte.tag,
    sources: FRANCHISE_SOURCES[texte.tag],
    eligible: r.franchisee,
    exceededPreviousYear: r.depassementAnneePrecedente,
    exceededCurrentYear: r.depassementAnneeEnCours,
    mainCeiling: pair(r.plafondPrincipal),
    secondaryCeiling: pair(r.plafondSecondaire),
  }
}

// CA3 periodicity (CGI art. 287)

export interface Ca3PeriodicityInput {
  /** First day of the period declared (month or quarter). */
  asOf: string
  /** Chiffre d'affaires majoré des acquisitions taxables of the previous calendar year, cents HT (2027 version). */
  previousYearCents: number
  /** The same, from 1 January to the end of the month considered. */
  currentYearCents: number
  /** VAT due over the year, cents (2025-2026 version: quarterly under 4 000 €). Required before 2027. */
  annualVatCents?: number
  /** Monthly returns chosen although quarterly ones are allowed; default false. */
  monthlyOption?: boolean
}

export interface Ca3Periodicity {
  periodicity: 'monthly' | 'quarterly'
  /** The conditions for quarterly returns are met (quarterly unless monthly is chosen). */
  quarterlyConditionsMet: boolean
  /** The current-year threshold is exceeded (2027 version): monthly from the first day of the month of the excess. */
  exceededCurrentYear: boolean
  /** Threshold of the annual VAT (2025-2026 version), else null. */
  annualVatThresholdCents: number | null
  /** Turnover thresholds of 287, 3, a and b (2027 version), else null. */
  turnoverThresholds: CeilingPair | null
}

const CA3_SOURCES: Record<Exclude<Ca3.Texte['tag'], 'AucunTexte'>, LawSource[]> = {
  Cgi287_2026: [art('CGI, art. 287, 2 (version 2025-2026)', 'LEGIARTI000048826856')],
  Cgi287_2027: [art('CGI, art. 287, 3 et 3 bis', 'LEGIARTI000051190827')],
}

/**
 * Monthly or quarterly CA3 for a period starting on `asOf`. The 2025-2026
 * version covers the régime réel normal only (simplified regime: annual
 * CA12, 287, 3).
 */
export function ca3Periodicity(input: Ca3PeriodicityInput): Dated<Ca3Periodicity> {
  const asOf = day(input.asOf)
  const { texte } = Ca3.texteApplicable({ dateAppreciationIn: asOf })
  if (texte.tag === 'AucunTexte') return { applicable: false, asOf: input.asOf }
  if (texte.tag === 'Cgi287_2026' && input.annualVatCents === undefined) throw new TypeError(`annualVatCents is required on ${input.asOf} (CGI 287, 2, 2025-2026 version)`)
  const r = Ca3.periodiciteCA3({
    dateAppreciationIn: asOf,
    chiffreAffairesAnneePrecedenteIn: money(input.previousYearCents, 'previousYearCents'),
    chiffreAffairesAnneeEnCoursIn: money(input.currentYearCents, 'currentYearCents'),
    taxeExigibleAnnuelleIn: money(input.annualVatCents ?? 0, 'annualVatCents'),
    optionMensuelleIn: input.monthlyOption ?? false,
  })
  const previous = optionalCents(r.seuilAnneePrecedente)
  const current = optionalCents(r.seuilAnneeEnCours)
  return {
    applicable: true,
    asOf: input.asOf,
    version: texte.tag,
    sources: CA3_SOURCES[texte.tag],
    periodicity: r.periodicite.tag === 'Mensuelle' ? 'monthly' : 'quarterly',
    quarterlyConditionsMet: r.conditionsTrimestriellesRemplies,
    exceededCurrentYear: r.depassementEnCoursDAnnee,
    annualVatThresholdCents: optionalCents(r.seuilTaxeAnnuelle),
    turnoverThresholds: previous !== null && current !== null ? { previousYearCents: previous, currentYearCents: current } : null,
  }
}

// Impôt sur les sociétés (CGI art. 219, I)

/** Whole calendar months when the exercice runs from a 1st to a month end, else days. */
export type ExerciceLength = { months: number } | { days: number }

export interface CorporateTaxInput {
  /** Closing day of the exercice. */
  asOf: string
  taxableProfitCents: number
  /** Chiffre d'affaires of the exercice (sum of the group for a parent company). */
  turnoverCents: number
  length: ExerciceLength
  capitalFullyPaidUp: boolean
  /** Held continuously for 75 % at least by natural persons (directly or through a company meeting the same conditions). */
  heldByNaturalPersons75: boolean
}

export interface CorporateTax {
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
}

const ROUNDING = art('CGI, art. 1657, 1', 'LEGIARTI000051219510')
const IS_SOURCES: Record<Exclude<Is.Texte['tag'], 'AucunTexte'>, LawSource[]> = {
  Cgi219_2023: [art('CGI, art. 219, I (version 2023-2026)', 'LEGIARTI000046868562'), ROUNDING],
  Cgi219_2026: [art('CGI, art. 219, I', 'LEGIARTI000053542939'), ROUNDING],
}

/** IS at 15 % (up to 42 500 € per twelve months, eligible SMEs) and 25 %, each rounded to the euro. */
export function corporateTax(input: CorporateTaxInput): Dated<CorporateTax> {
  const asOf = day(input.asOf)
  const { texte } = Is.texteApplicable({ dateAppreciationIn: asOf })
  if (texte.tag === 'AucunTexte') return { applicable: false, asOf: input.asOf }
  const length = 'months' in input.length ? Is.DureeExercice.MoisEntiers(count(input.length.months, 'length.months')) : Is.DureeExercice.Jours(count(input.length.days, 'length.days'))
  const r = Is.impotSurLesSocietes({
    dateAppreciationIn: asOf,
    beneficeImposableIn: money(input.taxableProfitCents, 'taxableProfitCents'),
    chiffreAffairesIn: money(input.turnoverCents, 'turnoverCents'),
    dureeExerciceIn: length,
    capitalEntierementLibereIn: input.capitalFullyPaidUp,
    detentionPersonnesPhysiquesIn: input.heldByNaturalPersons75,
  })
  return {
    applicable: true,
    asOf: input.asOf,
    version: texte.tag,
    sources: IS_SOURCES[texte.tag],
    roundedProfitCents: cents(r.beneficeArrondi),
    turnoverTwelveMonthsCents: cents(r.chiffreAffairesDouzeMois),
    reducedRateApplies: r.tauxReduitApplicable,
    reducedRateCeilingCents: cents(r.plafondTauxReduit),
    reducedBaseCents: cents(r.baseTauxReduit),
    normalBaseCents: cents(r.baseTauxNormal),
    reducedTaxCents: cents(r.impotTauxReduit),
    normalTaxCents: cents(r.impotTauxNormal),
    taxCents: cents(r.impot),
  }
}

// Payment terms between professionals (Code de commerce art. L441-10, I)

export interface PaymentDueDateInput {
  /** Issue day of the invoice, the day the law is read on. */
  asOf: string
  /** Periodic invoice (CGI 289, I, 3 until 2026; CIBS L216-34 from 2027): 45 days; default false. */
  periodic?: boolean
}

export interface PaymentDueDate {
  /** The latest due date of the general rule (yyyy-mm-dd). */
  maxDueDate: string
  /** 60 days after the invoice. */
  sixtyDays: string
  /** 45 days, then the end of that month (one reading of "45 jours fin de mois" the DGCCRF admits). */
  fortyFiveDaysThenEndOfMonth: string
  /** End of the month of the invoice, then 45 days (the other reading). */
  endOfMonthThenFortyFiveDays: string
}

const PAYMENT_SOURCES: Record<Exclude<Payment.Texte['tag'], 'AucunTexte'>, LawSource[]> = {
  Ccom2019: [art('Code de commerce, art. L441-10, I (version 2019-2026)', 'LEGIARTI000038414392')],
  Ccom2027: [art('Code de commerce, art. L441-10, I', 'LEGIARTI000054567689')],
}

/**
 * Latest due date an invoice issued on `asOf` may carry under the general
 * rule of L441-10 (60 days, or 45 days end of month under either reading).
 * Longer terms are legal in the cases of L441-11 and L441-12: a warning,
 * never a refusal.
 */
export function maxPaymentDueDate(input: PaymentDueDateInput): Dated<PaymentDueDate> {
  const asOf = day(input.asOf)
  const { texte } = Payment.texteApplicable({ dateAppreciationIn: asOf })
  if (texte.tag === 'AucunTexte') return { applicable: false, asOf: input.asOf }
  const r = Payment.delaiMaximalPaiement({ dateAppreciationIn: asOf, facturePeriodiqueIn: input.periodic ?? false })
  return {
    applicable: true,
    asOf: input.asOf,
    version: texte.tag,
    sources: PAYMENT_SOURCES[texte.tag],
    maxDueDate: r.echeanceMaximale.toString(),
    sixtyDays: r.soixanteJours.toString(),
    fortyFiveDaysThenEndOfMonth: r.quaranteCinqJoursPuisFinDeMois.toString(),
    endOfMonthThenFortyFiveDays: r.finDeMoisPuisQuaranteCinqJours.toString(),
  }
}
