/**
 * Rates and thresholds of the "Rémunération et dividendes" simulator
 * (docs/remuneration-dividendes.md), read from @kledg/law for the year of the
 * pay. Usable on both sides. Amounts in cents, rates in basis points
 * (10 000 = 100 %).
 *
 * The income tax (scale, quotient familial, deduction of 10 %, contribution
 * on high incomes) is read from @kledg/law in income-tax.ts: the version of
 * the year after the incomes, the latest one held when it is not published
 * yet, which the page says.
 *
 * The IS rates are those of lib/corporate-tax/rules.ts (CGI art. 219, I),
 * reused, not repeated.
 *
 * The values of the year of the pay come from @kledg/law, with named
 * imports (the page, a client component, imports this module too): social
 * security ceiling, SMIC and minimum base of the basic pension, headcount
 * thresholds and the employer rates that depend on them (FNAL, training
 * contribution, forfait social), AGIRC-ARRCO rates, the rates of the régime
 * général, and the CSG, CRDS and prélèvement de solidarité (CGI art. 235 ter)
 * on dividends. RULES keeps only the lines of an assimilé salarié and their
 * bases.
 */

import {
  apprenticeshipTax,
  complementaryPensionRates,
  crdsContribution,
  csgContribution,
  csgDeductibleSplit,
  csgRate,
  employerThresholds,
  executiveDeathCover,
  familyContribution,
  fnalContribution,
  forfaitSocial,
  healthContribution,
  minimumWage,
  oldAgeContributions,
  periodCeiling,
  selfEmployedBasicPension,
  selfEmployedCsgBase,
  selfEmployedTrainingContribution,
  socialSecurityCeiling,
  solidarityAutonomyContribution,
  solidarityLevy,
  trainingContribution,
  type EmployerThreshold,
  type HeadcountMeasure,
  type LawSource,
} from '@kledg/law'
import { held } from '@/lib/corporate-tax/rules'

/** Year of the pay and dividends the rates apply to; saved with each scenario. */
export const RULES_YEAR = 2026

/** Contribution à la formation professionnelle of a self-employed (Code du travail art. L6331-48), share of the PASS in basis points. */
export const TNS_TRAINING_KINDS = ['trade', 'trade_with_spouse', 'craft'] as const
export type TnsTrainingKind = (typeof TNS_TRAINING_KINDS)[number]

/**
 * First period of the assiette unique of the self-employed (LFSS 2024 art. 18, décret n° 2024-688: CSS art.
 * L131-6 and L136-3 for the periods from 1 January 2025). The simulator models it only: for an earlier year it
 * reads the rules of this day, and the page says so. Checked against @kledg/law (selfEmployedCsgBase) in the tests.
 */
const ASSIETTE_UNIQUE_FIRST_DAY = '2025-01-01'

/**
 * Values Kledg uses when an input is left empty: product choices, not legal
 * values. No text sets the AT/MP rate of an employer: the CARSAT notifies a
 * rate to each establishment (CSS art. D242-6-1 and following), from the
 * rates of its activity set each year by arrêté. Kledg uses 0,75 % until
 * the notified rate is entered, and says so.
 */
export const PRODUCT_DEFAULTS = { accidentRateBp: 75 } as const

/**
 * What the contributions of a simulation depend on besides the pay: the
 * social security ceiling and the SMIC of the year, the kind of training
 * contribution of a self-employed, and the employer's own figures (headcount,
 * notified AT/MP rate, local versement mobilité rate), with the rates
 * @kledg/law gives for them.
 */
export interface ContributionContext {
  /** Year of the pay: its ceiling, SMIC and rates. */
  year: number
  /** Day the employer's rates and thresholds are read: the last day of the year. */
  asOf: string
  /** The ceiling of the year is the last one published, carried forward (no arrêté for the year yet). */
  ceilingProvisional: boolean
  passCents: number
  /** Minimum base of the basic pension of a self-employed (CSS art. D633-2). */
  basicPensionMinBaseCents: number
  /** Hourly SMIC on 1 January of the year, cents. */
  hourlyMinimumWageCents: number
  /**
   * Day the contributions of a self-employed are read: 1 January of the year, from the assiette unique (periods
   * from 1 January 2025, CSS art. L131-6 and L136-3), which the simulator models; for an earlier year, the first
   * day of the assiette unique (tnsRulesSubstituted, said on the page).
   */
  tnsAsOf: string
  tnsRulesSubstituted: boolean
  /** Training contribution of a self-employed, share of the PASS in basis points: 25, 34 or 29 (L6331-48). */
  tnsTrainingPassBp: number
  tnsTrainingCents: number
  tnsTraining: TnsTrainingKind
  headcount: number
  /** Headcounts of the five previous years, most recent first; absent: Kledg assumes the headcount of the year. */
  previousHeadcounts: number[]
  previousHeadcountsAssumed: boolean
  /** Thresholds of the employer (CSS art. L130-1, II: crossed after five consecutive years). */
  thresholds: Partial<Record<HeadcountMeasure, EmployerThreshold>>
  accidentRateBp: number
  /** The AT/MP rate is Kledg's default, not the employer's notified rate. */
  accidentRateDefault: boolean
  /** Rate of the versement mobilité applied: 0 when the employer is under its threshold. */
  mobilityRateBp: number
  /** FNAL: on the whole pay at the full rate from its threshold (CCH art. L813-5), on tranche 1 below. */
  fnal: { full: boolean; rateBp: number; threshold: number }
  /** Training contribution of the employer, hundredths of a percent (Code du travail art. L6331-1 or L6331-3). */
  trainingRateBp: number
  trainingElevenOrMore: boolean
  /** Forfait social on the employer's prévoyance contribution, basis points; null under its threshold (CSS art. L137-15, L137-16). */
  forfaitSocialPrevoyanceBp: number | null
  /** AGIRC-ARRCO, CEG, CET and APEC rates of the year, parts per million of the base (employer and employee). */
  complementaryPpm: { employer: Record<ComplementaryLine, number>; employee: Record<ComplementaryLine, number> }
  /**
   * Rates of the régime général of the year for an assimilé salarié, basis points, from @kledg/law: maladie (CSS
   * art. D242-3), vieillesse (D242-4), allocations familiales (D241-3-1), CSA (L137-40), prévoyance des cadres
   * (agreement of 17 November 2017), taxe d'apprentissage (Code du travail art. L6241-1-1), CSG (L136-8, I) split
   * by CGI art. 154 quinquies, I, and CRDS.
   */
  employerRatesBp: Record<'maladie' | 'vieillesse-plafonnee' | 'vieillesse-deplafonnee' | 'allocations-familiales' | 'csa' | 'prevoyance' | 'apprentissage', number>
  employeeRatesBp: Record<'vieillesse-plafonnee' | 'vieillesse-deplafonnee' | 'csg-deductible' | 'csg-crds', number>
  /**
   * CSG and CRDS on the dividends received in the year, basis points. The prélèvement de solidarité (CGI art. 235
   * ter) is read from @kledg/law on the dividends of each scenario (dividendSocialLevies).
   */
  dividendCsgCrdsBp: { csgBp: number; crdsBp: number }
  /** Months of pay of an assimilé salarié in the fiscal year (1 to 24); 12 by default. */
  payMonths: number
  /**
   * Ceiling of these months for an assimilé salarié (CSS art. R242-2): the monthly value (the annual ceiling of
   * the year over twelve, CSS art. D242-17) times the months paid. With the regularisation of R242-2, II, pay
   * spread over these months is capped, over the year, at their sum: the annual computation gives that total.
   * The TNS contributions keep the annual ceiling.
   */
  periodCeilingCents: number
}

export interface DividendLevies {
  csgBp: number
  crdsBp: number
  solidarityBp: number
  totalBp: number
  /** The prélèvement de solidarité on these dividends, cents, and the texts @kledg/law cites for it (CGI art. 235 ter). */
  solidarityCents: number
  solidaritySources: LawSource[]
}

export type ComplementaryLine = 'agirc-arrco-t1' | 'agirc-arrco-t2' | 'ceg-t1' | 'ceg-t2' | 'cet' | 'apec'

export interface ContributionSettings {
  ceilingYear?: number
  tnsTraining?: TnsTrainingKind
  headcount?: number
  previousHeadcounts?: number[]
  accidentRateBp?: number
  mobilityRateBp?: number
  payMonths?: number
}

/** A rate in percent (exact to the millionth) in parts per million. */
const ppm = (percent: number) => Math.round(percent * 10_000)

/**
 * The contribution context of a simulation, from its inputs (all optional: the year of the rules, a small
 * company). Every value comes from @kledg/law for the year; LawNotHeldError when it holds none.
 */
export function contributionContext(settings: ContributionSettings = {}): ContributionContext {
  // The optimiser asks the context of the same inputs for each scenario: read @kledg/law once per inputs object.
  const known = contexts.get(settings)
  if (known) return known
  const context = readContext(settings)
  contexts.set(settings, context)
  return context
}

const contexts = new WeakMap<ContributionSettings, ContributionContext>()

function readContext(settings: ContributionSettings): ContributionContext {
  const year = settings.ceilingYear ?? RULES_YEAR
  const january = `${year}-01-01`
  const asOf = `${year}-12-31`
  const ceiling = held(socialSecurityCeiling({ asOf: january }), 'le plafond de la sécurité sociale', january)
  const passCents = ceiling.yearlyCents
  const smic = held(minimumWage({ asOf: january }), 'le SMIC', january)
  // The minimum base of the basic pension of the year: 11,5 % of the ceiling, then 450 hourly SMIC (CSS art. D633-2).
  const pension = held(selfEmployedBasicPension({ asOf: january, baseCents: 0, ceilingCents: passCents, hourlyMinimumWageCents: smic.hourlyCents }), 'l’assiette minimale de la retraite de base (CSS, art. D633-2)', january)
  const tnsTraining = settings.tnsTraining ?? 'trade'
  // The simulator models the assiette unique of a self-employed: the 26 % abatement of CSS art. L136-3 applies from its first period.
  const assietteUnique = (day: string) => held(selfEmployedCsgBase({ asOf: day, amountCents: 0, ceilingCents: passCents }), 'l’assiette de la CSG d’un non salarié (CSS, art. L136-3)', day).abatementApplies
  const tnsRulesSubstituted = !assietteUnique(january)
  const tnsAsOf = tnsRulesSubstituted ? ASSIETTE_UNIQUE_FIRST_DAY : january
  const tnsTrainingRule = held(selfEmployedTrainingContribution({ asOf: tnsAsOf, craft: tnsTraining === 'craft', collaboratingSpouse: tnsTraining === 'trade_with_spouse', ceilingCents: passCents }), 'la contribution à la formation d’un non salarié (Code du travail, art. L6331-48)', tnsAsOf)
  const headcount = settings.headcount ?? 0
  const previousHeadcountsAssumed = settings.previousHeadcounts === undefined
  const previousHeadcounts = (settings.previousHeadcounts ?? [headcount, headcount, headcount, headcount, headcount]).slice(0, 5)
  const employer = held(employerThresholds({ asOf, headcount, previousFiveYears: previousHeadcounts }), 'les seuils d’effectif', asOf)
  const thresholds: ContributionContext['thresholds'] = Object.fromEntries(employer.thresholds.map((t) => [t.measure, t]))
  const applies = (measure: HeadcountMeasure) => thresholds[measure]?.applies ?? false
  // FNAL at the full rate once its threshold applies (five-year rule), at the reduced rate otherwise.
  const fnalFull = applies('fnal_full_rate')
  const fnal = held(fnalContribution({ asOf, headcount: fnalFull ? (thresholds.fnal_full_rate?.threshold ?? 0) : 0, cappedBaseCents: 0, totalBaseCents: 0 }), 'le taux du FNAL (CCH, art. L813-5)', asOf)
  const trainingElevenOrMore = applies('training_contribution')
  const training = held(trainingContribution({ asOf, payCents: 0, elevenOrMore: trainingElevenOrMore }), 'la contribution à la formation professionnelle', asOf)
  const forfait = applies('forfait_social_supplementary_benefits') ? held(forfaitSocial({ asOf, category: 'supplementary_benefits', baseCents: 0 }), 'le forfait social (CSS, art. L137-16)', asOf).rateBp : null
  const rates = held(complementaryPensionRates({ asOf }), 'les taux de retraite complémentaire AGIRC-ARRCO', asOf)
  const side = (r: typeof rates.employer): Record<ComplementaryLine, number> => ({
    'agirc-arrco-t1': ppm(r.tranche1Percent),
    'agirc-arrco-t2': ppm(r.tranche2Percent),
    'ceg-t1': ppm(r.cegTranche1Percent),
    'ceg-t2': ppm(r.cegTranche2Percent),
    cet: ppm(r.cetPercent),
    apec: ppm(r.apecPercent),
  })
  const payMonths = Math.min(Math.max(Math.round(settings.payMonths ?? 12), 1), 24)
  // Ceiling of a whole month of pay (CSS art. R242-2, I), from the monthly value of the year.
  const monthCeiling = held(periodCeiling({ asOf, monthlyCeilingCents: ceiling.monthlyCents, daysInPeriod: 30, daysEmployed: 30 }), 'le plafond d’une période de paie (CSS, art. R242-2)', asOf).ceilingCents
  // Rates of the régime général: the base does not change them, so they are read once with a nil base.
  const health = held(healthContribution({ asOf, baseCents: 0 }), 'la cotisation d’assurance maladie (CSS, art. D242-3)', asOf)
  const oldAge = held(oldAgeContributions({ asOf, cappedBaseCents: 0, totalBaseCents: 0 }), 'les cotisations d’assurance vieillesse (CSS, art. D242-4)', asOf)
  const family = held(familyContribution({ asOf, baseCents: 0 }), 'la cotisation d’allocations familiales (CSS, art. D241-3-1)', asOf)
  const csa = held(solidarityAutonomyContribution({ asOf, baseCents: 0 }), 'la contribution solidarité autonomie (CSS, art. L137-40)', asOf)
  const deathCover = held(executiveDeathCover({ asOf, grossCents: 0, ceilingCents: passCents }), 'la prévoyance des cadres', asOf)
  const apprenticeship = held(apprenticeshipTax({ asOf, payCents: 0, headcount }), 'la taxe d’apprentissage (Code du travail, art. L6241-1-1)', asOf)
  const csg = held(csgContribution({ asOf, income: 'activity', baseCents: 0 }), 'le taux de la CSG (CSS, art. L136-8)', asOf)
  const csgSplit = held(csgDeductibleSplit({ asOf, rateBp: csg.rateBp, baseCents: 0 }), 'la CSG déductible (CGI, art. 154 quinquies)', asOf)
  const crdsBp = held(crdsContribution({ asOf, baseCents: 0 }), 'la CRDS', asOf).rateBp
  return {
    year,
    asOf,
    ceilingProvisional: ceiling.provisional,
    passCents,
    basicPensionMinBaseCents: pension.minimumBaseCents,
    hourlyMinimumWageCents: smic.hourlyCents,
    tnsAsOf,
    tnsRulesSubstituted,
    tnsTrainingPassBp: Math.round(tnsTrainingRule.rate * 10_000),
    tnsTrainingCents: tnsTrainingRule.contributionCents,
    tnsTraining,
    headcount,
    previousHeadcounts,
    previousHeadcountsAssumed,
    thresholds,
    accidentRateBp: settings.accidentRateBp ?? PRODUCT_DEFAULTS.accidentRateBp,
    accidentRateDefault: settings.accidentRateBp === undefined,
    mobilityRateBp: applies('mobility_payment') ? (settings.mobilityRateBp ?? 0) : 0,
    fnal: { full: !fnal.capped, rateBp: fnal.rateBp, threshold: fnal.headcountThreshold },
    trainingRateBp: Math.round(training.ratePercent * 100),
    trainingElevenOrMore,
    forfaitSocialPrevoyanceBp: forfait,
    complementaryPpm: { employer: side(rates.employer), employee: side(rates.employee) },
    employerRatesBp: {
      maladie: health.employerRateBp,
      'vieillesse-plafonnee': oldAge.cappedEmployerRateBp,
      'vieillesse-deplafonnee': oldAge.uncappedEmployerRateBp,
      'allocations-familiales': family.rateBp,
      csa: csa.rateBp,
      prevoyance: Math.round(deathCover.ratePercent * 100),
      apprentissage: Math.round(apprenticeship.ratePercent * 100),
    },
    employeeRatesBp: {
      'vieillesse-plafonnee': oldAge.cappedEmployeeRateBp,
      'vieillesse-deplafonnee': oldAge.uncappedEmployeeRateBp,
      'csg-deductible': csgSplit.deductibleBp,
      'csg-crds': csgSplit.nonDeductibleBp + crdsBp,
    },
    dividendCsgCrdsBp: dividendCsgCrds(asOf),
    payMonths,
    // The ceilings of the months paid, added up as R242-2, II regularises them over the year (cappedBase takes their sum)
    periodCeilingCents: monthCeiling * payMonths,
  }
}

/** CSG on investment income (CSS art. L136-8, I, 2°) and CRDS on `asOf`, basis points. */
function dividendCsgCrds(asOf: string): { csgBp: number; crdsBp: number } {
  const csgBp = Math.round(held(csgRate({ asOf, kind: 'investment' }), 'le taux de la CSG sur les revenus du capital (CSS, art. L136-8)', asOf).rate * 10_000)
  const crdsBp = held(crdsContribution({ asOf, baseCents: 0 }), 'la CRDS', asOf).rateBp
  return { csgBp, crdsBp }
}

/**
 * Prélèvements sociaux on `dividendsCents` received in `year` (CSS art. L136-7), read on the last day of the year:
 * the CSG on investment income, the CRDS and the prélèvement de solidarité of CGI art. 235 ter (`solidarityLevy`,
 * on the base of that CSG). LawNotHeldError when @kledg/law holds one of them on that day.
 */
export function dividendLevies(year: number, dividendsCents: number): DividendLevies {
  const asOf = `${year}-12-31`
  const { csgBp, crdsBp } = dividendCsgCrds(asOf)
  const solidarity = solidarityLevyOn(asOf, dividendsCents)
  const solidarityBp = Math.round(solidarity.rate * 10_000)
  return { csgBp, crdsBp, solidarityBp, totalBp: csgBp + crdsBp + solidarityBp, solidarityCents: solidarity.levyCents, solidaritySources: solidarity.sources }
}

/** The prélèvement de solidarité of CGI art. 235 ter on `baseCents` of investment income on `asOf` (@kledg/law). */
export const solidarityLevyOn = (asOf: string, baseCents: number) =>
  held(solidarityLevy({ asOf, income: 'investment', baseCents }), 'le prélèvement de solidarité sur les revenus du capital (CGI, art. 235 ter)', asOf)

/**
 * Months of a fiscal year, from 1 to 24: whole months from its first day, a month begun counted when at least
 * half of it is covered (2026-01-01 to 2026-12-31: 12; 2025-07-01 to 2026-12-31: 18).
 */
export function fiscalYearMonths(startDate: string, endDate: string): number {
  const [sy, sm, sd] = startDate.split('-').map(Number)
  const [ey, em, ed] = endDate.split('-').map(Number)
  const days = (Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86_400_000 + 1
  return Math.min(Math.max(Math.round((days * 12) / 365.25), 1), 24)
}

export const RULES = {
  /**
   * Assimilé salarié (président of SAS or SASU, minority or equal gérant of
   * SARL): contributions of a cadre on the gross pay, without unemployment
   * insurance nor AGS (a corporate officer without employment contract is
   * not covered), at full rates (no réduction générale for an officer
   * without contract). Bases: T1 up to 1 ceiling, T2 from 1 to 8 ceilings
   * (CET and APEC as @kledg/law's complementaryPension applies them), CSG
   * and CRDS on the base of employeeCsgBase.
   *
   * Every rate comes from the contribution context (@kledg/law for the
   * year): maladie, vieillesse, allocations familiales, CSA, prévoyance des
   * cadres, taxe d'apprentissage, CSG and CRDS; the FNAL (reduced rate on
   * tranche 1, full rate on the whole pay once the threshold applies, CCH
   * art. L813-5), the AT/MP (the rate notified to the employer, CSS art.
   * D242-6-1; Kledg's default until it is entered), the training
   * contribution (Code du travail art. L6331-1 and L6331-3), the
   * AGIRC-ARRCO, CEG, CET and APEC contributions (complementaryPension); two
   * lines are added once their threshold applies: the forfait social on the
   * employer's prévoyance contribution (CSS art. L137-15 and L137-16) and the
   * versement mobilité at the local rate (CGCT art. L2333-64 and L2333-67).
   */
  employee: {
    employer: [
      { id: 'maladie', label: 'Assurance maladie', base: 'total' },
      { id: 'vieillesse-plafonnee', label: 'Vieillesse plafonnée', base: 'capped' },
      { id: 'vieillesse-deplafonnee', label: 'Vieillesse déplafonnée', base: 'total' },
      { id: 'allocations-familiales', label: 'Allocations familiales', base: 'total' },
      { id: 'csa', label: 'Contribution solidarité autonomie', base: 'total' },
      { id: 'fnal', label: 'FNAL', base: 'capped' },
      { id: 'at-mp', label: 'Accidents du travail', base: 'total' },
      { id: 'agirc-arrco-t1', label: 'Retraite complémentaire Agirc-Arrco T1', base: 't1' },
      { id: 'agirc-arrco-t2', label: 'Retraite complémentaire Agirc-Arrco T2', base: 't2' },
      { id: 'ceg-t1', label: 'Contribution d’équilibre général T1', base: 't1' },
      { id: 'ceg-t2', label: 'Contribution d’équilibre général T2', base: 't2' },
      { id: 'cet', label: 'Contribution d’équilibre technique', base: 'cet' },
      { id: 'apec', label: 'APEC', base: 'apec' },
      { id: 'prevoyance', label: 'Prévoyance des cadres', base: 't1' },
      { id: 'formation', label: 'Formation professionnelle', base: 'total' },
      { id: 'apprentissage', label: 'Taxe d’apprentissage', base: 'total' },
    ],
    employee: [
      { id: 'vieillesse-plafonnee', label: 'Vieillesse plafonnée', base: 'capped' },
      { id: 'vieillesse-deplafonnee', label: 'Vieillesse déplafonnée', base: 'total' },
      { id: 'agirc-arrco-t1', label: 'Retraite complémentaire Agirc-Arrco T1', base: 't1' },
      { id: 'agirc-arrco-t2', label: 'Retraite complémentaire Agirc-Arrco T2', base: 't2' },
      { id: 'ceg-t1', label: 'Contribution d’équilibre général T1', base: 't1' },
      { id: 'ceg-t2', label: 'Contribution d’équilibre général T2', base: 't2' },
      { id: 'cet', label: 'Contribution d’équilibre technique', base: 'cet' },
      { id: 'apec', label: 'APEC', base: 'apec' },
      { id: 'csg-deductible', label: 'CSG déductible', base: 'csg' },
      { id: 'csg-crds', label: 'CSG non déductible et CRDS', base: 'csg' },
    ],
  },
} as const

export type ContributionBase = 'total' | 'capped' | 't1' | 't2' | 'cet' | 'apec' | 'csg'
