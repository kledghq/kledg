/**
 * Rates and thresholds of the "Rémunération et dividendes" simulator
 * (docs/remuneration-dividendes.md), for pay and dividends of 2026, dated
 * and cited. Pure data, usable on both sides. Amounts in cents, rates in
 * basis points (10 000 = 100 %), thresholds as shares of the PASS in basis
 * points when the law states them so.
 *
 * Checked on 5 October 2026 against the LFI 2026 (loi n° 2026-103 du
 * 19 février 2026) and the LFSS 2026 (loi n° 2025-1403 du 30 décembre 2025).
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
 * contribution, forfait social), AGIRC-ARRCO rates. RULES keeps the rates
 * the simulator still applies on its own.
 */

import {
  complementaryPensionRates,
  employerThresholds,
  fnalContribution,
  forfaitSocial,
  minimumWage,
  selfEmployedBasicPension,
  selfEmployedCsgBase,
  selfEmployedTrainingContribution,
  socialSecurityCeiling,
  trainingContribution,
  type EmployerThreshold,
  type HeadcountMeasure,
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
    payMonths,
    periodCeilingCents: Math.round((passCents * payMonths) / 12),
  }
}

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
  incomeTax: {
    /**
     * Contribution différentielle sur les hauts revenus (CGI art. 224, LEGIARTI000053561826; loi n° 2025-127 art.
     * 10, IV, A, as amended by LFI 2026 art. 2: from the incomes of 2025, until a year whose budget deficit is
     * under 3 % of GDP, BOI-IR-CDHR §10): above 250 000 € (500 000 € taxed jointly) of revenu de référence,
     * 20 % of it less the income tax, the contribution of art. 223 sexies, 1 500 € per dependant and 12 500 €
     * for a couple; up to 330 000 € (660 000 €), the 20 % are at most 82,5 % of the income above the threshold (V).
     * Local: @kledg/law holds no rule for art. 224 (LAW-MISSING in income-tax.ts).
     */
    differential: { fromIncomeYear: 2025, thresholdCents: 25_000_000, jointFactor: 2, rateBp: 2_000, decoteCeilingCents: 33_000_000, decoteRateBp: 8_250, perDependentCents: 150_000, coupleCents: 1_250_000 },
  },
  dividends: {
    /** IR part of the prélèvement forfaitaire unique (CGI art. 200 A, 1, A). */
    pfuIncomeTaxBp: 1_280,
    /**
     * Prélèvements sociaux on dividends paid from 1 January 2026: CSG 10,6 %
     * (CSS art. L136-8, I, 2° as amended by LFSS 2026 art. 12), CRDS 0,5 %,
     * prélèvement de solidarité 7,5 %: 18,6 %, so a PFU of 31,4 %.
     */
    socialLeviesBp: 1_860,
    /** CSG deductible from the income of the year of payment when the scale is chosen (CGI art. 154 quinquies, II): 6,8 %. */
    deductibleCsgBp: 680,
    /** Abattement of 40 % with the option for the scale (CGI art. 158, 3, 2°). */
    abatementBp: 4_000,
    /**
     * TNS: the dividends received by the manager, the spouse or PACS partner and the minor children above 10 %
     * of the capital and premiums they hold and of their current accounts are activity income (CSS art.
     * L136-3, II, 2°, LEGIARTI000051284498, since 28 December 2023; before, art. L131-6).
     */
    tnsThresholdBp: 1_000,
  },
  /**
   * Assimilé salarié (président of SAS or SASU, minority or equal gérant of
   * SARL): contributions of a cadre in 2026 on the gross pay, without
   * unemployment insurance nor AGS (a corporate officer without employment
   * contract is not covered), at full rates (no réduction générale for an
   * officer without contract). Bases: T1 up to 1 PASS, T2 from 1 to 8 PASS.
   * Sources: URSSAF taux de cotisations du secteur privé 2026, Agirc-Arrco
   * 2026, BOSS (assiette, CSG on 98,25 %).
   *
   * The lines written with a rate of 0 take it from the contribution
   * context (@kledg/law for the year): the FNAL (reduced rate on tranche 1,
   * full rate on the whole pay once the threshold applies, CCH art.
   * L813-5), the AT/MP (the rate notified to the employer, CSS art.
   * D242-6-1; Kledg's default until it is entered), the training
   * contribution (Code du travail art. L6331-1 and L6331-3), the
   * AGIRC-ARRCO, CEG, CET and APEC rates (complementaryPensionRates); two
   * lines are added once their threshold applies: the forfait social on the
   * employer's prévoyance contribution (CSS art. L137-15 and L137-16) and the
   * versement mobilité at the local rate (CGCT art. L2333-64 and L2333-67).
   */
  employee: {
    employer: [
      { id: 'maladie', label: 'Assurance maladie', base: 'total', rateBp: 1_300 },
      { id: 'vieillesse-plafonnee', label: 'Vieillesse plafonnée', base: 't1', rateBp: 855 },
      { id: 'vieillesse-deplafonnee', label: 'Vieillesse déplafonnée', base: 'total', rateBp: 211 },
      { id: 'allocations-familiales', label: 'Allocations familiales', base: 'total', rateBp: 525 },
      { id: 'csa', label: 'Contribution solidarité autonomie', base: 'total', rateBp: 30 },
      { id: 'fnal', label: 'FNAL', base: 't1', rateBp: 0 },
      { id: 'at-mp', label: 'Accidents du travail', base: 'total', rateBp: 0 },
      { id: 'agirc-arrco-t1', label: 'Retraite complémentaire Agirc-Arrco T1', base: 't1', rateBp: 0 },
      { id: 'agirc-arrco-t2', label: 'Retraite complémentaire Agirc-Arrco T2', base: 't2', rateBp: 0 },
      { id: 'ceg-t1', label: 'Contribution d’équilibre général T1', base: 't1', rateBp: 0 },
      { id: 'ceg-t2', label: 'Contribution d’équilibre général T2', base: 't2', rateBp: 0 },
      { id: 'cet', label: 'Contribution d’équilibre technique', base: 'cet', rateBp: 0 },
      { id: 'apec', label: 'APEC', base: 'apec', rateBp: 0 },
      { id: 'prevoyance', label: 'Prévoyance des cadres (1,50 % T1)', base: 't1', rateBp: 150 },
      { id: 'formation', label: 'Formation professionnelle', base: 'total', rateBp: 0 },
      { id: 'apprentissage', label: 'Taxe d’apprentissage', base: 'total', rateBp: 68 },
    ],
    employee: [
      { id: 'vieillesse-plafonnee', label: 'Vieillesse plafonnée', base: 't1', rateBp: 690 },
      { id: 'vieillesse-deplafonnee', label: 'Vieillesse déplafonnée', base: 'total', rateBp: 40 },
      { id: 'agirc-arrco-t1', label: 'Retraite complémentaire Agirc-Arrco T1', base: 't1', rateBp: 0 },
      { id: 'agirc-arrco-t2', label: 'Retraite complémentaire Agirc-Arrco T2', base: 't2', rateBp: 0 },
      { id: 'ceg-t1', label: 'Contribution d’équilibre général T1', base: 't1', rateBp: 0 },
      { id: 'ceg-t2', label: 'Contribution d’équilibre général T2', base: 't2', rateBp: 0 },
      { id: 'cet', label: 'Contribution d’équilibre technique', base: 'cet', rateBp: 0 },
      { id: 'apec', label: 'APEC', base: 'apec', rateBp: 0 },
      { id: 'csg-deductible', label: 'CSG déductible', base: 'csg', rateBp: 680 },
      { id: 'csg-crds', label: 'CSG non déductible et CRDS', base: 'csg', rateBp: 290 },
    ],
    /**
     * CSG and CRDS on 98,25 % of the gross pay up to 4 PASS (CSS art. L136-2, I, LEGIARTI000042683568: réduction
     * représentative de frais professionnels de 1,75 %), 100 % above. The employer's prévoyance contribution
     * enters the base without the reduction (L136-2, I, 1°: the incomes of art. L242-1, II are left out of it).
     */
    csgAbatementBp: 175,
    csgAbatementCeilingPass: 4,
    /** Part of the CSG and CRDS not deductible from the taxable income (2,4 % + 0,5 %). */
    nonDeductibleCsgCrdsBp: 290,
  },
} as const

export type ContributionBase = 'total' | 't1' | 't2' | 'cet' | 'apec' | 'csg'
