/**
 * Rates and thresholds of the "Rémunération et dividendes" simulator
 * (docs/remuneration-dividendes.md), for pay and dividends of 2026, dated
 * and cited. Pure data, usable on both sides. Amounts in cents, rates in
 * basis points (10 000 = 100 %), thresholds as shares of the PASS in basis
 * points when the law states them so.
 *
 * Checked on 5 October 2026 against the LFI 2026 (loi n° 2026-103 du
 * 19 février 2026) and the LFSS 2026 (loi n° 2025-1403 du 30 décembre 2025).
 * The income tax scale is the one of LFI 2026 for 2025 incomes (art. 4,
 * indexed by 0,9 %): the scale of 2026 incomes comes with LFI 2027, so the
 * simulator uses the latest one, which the page says.
 *
 * The IS rates are those of lib/corporate-tax/rules.ts (CGI art. 219, I),
 * reused, not repeated.
 *
 * This module is imported by the page (a client component): it does not
 * import @kledg/law. Its figures are compared with the Catala rules of
 * @kledg/law in __tests__/law.test.ts (social security ceiling, minimum
 * base of the basic pension, training contribution, CSG base, dividend
 * threshold, contribution on high incomes, income tax).
 */

/** Year of the pay and dividends the rates apply to; saved with each scenario. */
export const RULES_YEAR = 2026

/**
 * Plafond annuel de la sécurité sociale by year (CSS art. D242-17; arrêtés
 * du 9 décembre 2022, du 19 décembre 2023, du 19 décembre 2024 and du
 * 22 décembre 2025): twelve times the monthly value, 3 666 €, 3 864 €,
 * 3 925 € and 4 005 €.
 */
export const PASS_BY_YEAR: Readonly<Record<number, number>> = { 2023: 4_399_200, 2024: 4_636_800, 2025: 4_710_000, 2026: 4_806_000 }

/** Plafond annuel de la sécurité sociale 2026: 48 060 € (arrêté du 22 décembre 2025). */
export const PASS_CENTS = PASS_BY_YEAR[RULES_YEAR]

/**
 * Hourly SMIC in force on 1 January of the year, cents: 11,65 € in 2024,
 * 11,88 € in 2025 (in force since 1 November 2024) and 12,02 € in 2026,
 * set by yearly decrees. The minimum base of the basic
 * pension of the self-employed is 450 times it since 31 December 2023 (CSS
 * art. D633-2, LEGIARTI000048838330); before, 11,5 % of the PASS.
 */
export const HOURLY_SMIC_ON_1_JANUARY: Readonly<Record<number, number>> = { 2024: 1_165, 2025: 1_188, 2026: 1_202 }

const KNOWN_YEARS = Object.keys(PASS_BY_YEAR).map(Number).sort((a, b) => a - b)

/** Contribution à la formation professionnelle of a self-employed (Code du travail art. L6331-48), share of the PASS in basis points. */
export const TNS_TRAINING_KINDS = ['trade', 'trade_with_spouse', 'craft'] as const
export type TnsTrainingKind = (typeof TNS_TRAINING_KINDS)[number]

/** Headcount from which the FNAL is 0,50 % of the whole pay (CCH art. L813-5). */
export const FNAL_HEADCOUNT = 50
/** Headcount from which the employer owes the forfait social on prévoyance (CSS art. L137-15), the versement mobilité (CGCT art. L2333-64) and the 1 % training contribution (Code du travail art. L6331-3). */
export const ELEVEN_EMPLOYEES = 11
/** AT/MP rate used when the notified rate is not entered: indicative. */
export const DEFAULT_ACCIDENT_RATE_BP = 75

/**
 * What the contributions of a simulation depend on besides the pay: the
 * social security ceiling and the SMIC of the year, the kind of training
 * contribution of a self-employed, and the employer's own figures (headcount,
 * notified AT/MP rate, local versement mobilité rate).
 */
export interface ContributionContext {
  /** Year whose ceiling and SMIC are used: the year asked, or the nearest year Kledg knows. */
  year: number
  /** The year asked is not known to Kledg: `year` replaces it. */
  yearSubstituted: boolean
  passCents: number
  /** Minimum base of the basic pension of a self-employed (CSS art. D633-2). */
  basicPensionMinBaseCents: number
  /** Training contribution of a self-employed, share of the PASS in basis points: 25, 34 or 29 (L6331-48). */
  tnsTrainingPassBp: number
  tnsTraining: TnsTrainingKind
  headcount: number
  accidentRateBp: number
  /** The AT/MP rate is the indicative default, not the employer's notified rate. */
  accidentRateIndicative: boolean
  /** Rate of the versement mobilité applied: 0 under eleven employees. */
  mobilityRateBp: number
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

export interface ContributionSettings {
  ceilingYear?: number
  tnsTraining?: TnsTrainingKind
  headcount?: number
  accidentRateBp?: number
  mobilityRateBp?: number
  payMonths?: number
}

/** The contribution context of a simulation, from its inputs (all optional: the 2026 defaults of a small company). */
export function contributionContext(settings: ContributionSettings = {}): ContributionContext {
  const asked = settings.ceilingYear ?? RULES_YEAR
  const year = Math.min(Math.max(asked, KNOWN_YEARS[0]), KNOWN_YEARS[KNOWN_YEARS.length - 1])
  const passCents = PASS_BY_YEAR[year]
  const smic = HOURLY_SMIC_ON_1_JANUARY[year]
  const tnsTraining = settings.tnsTraining ?? 'trade'
  const headcount = settings.headcount ?? 0
  const payMonths = Math.min(Math.max(Math.round(settings.payMonths ?? 12), 1), 24)
  return {
    year,
    yearSubstituted: year !== asked,
    passCents,
    basicPensionMinBaseCents: smic === undefined ? Math.round((passCents * RULES.tns.basicPensionMinPassBpUntil2023) / 10_000) : RULES.tns.basicPensionMinSmicHours * smic,
    tnsTrainingPassBp: RULES.tns.trainingPassBp[tnsTraining],
    tnsTraining,
    headcount,
    accidentRateBp: settings.accidentRateBp ?? DEFAULT_ACCIDENT_RATE_BP,
    accidentRateIndicative: settings.accidentRateBp === undefined,
    mobilityRateBp: headcount >= ELEVEN_EMPLOYEES ? (settings.mobilityRateBp ?? 0) : 0,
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

export interface Bracket {
  fromCents: number
  toCents: number | null
  rateBp: number
}

export const RULES = {
  incomeTax: {
    /** Scale for 2025 incomes, CGI art. 197, I, 1 as amended by LFI 2026 art. 4 (per part). */
    scaleIncomeYear: 2025,
    brackets: [
      { fromCents: 0, toCents: 1_160_000, rateBp: 0 },
      { fromCents: 1_160_000, toCents: 2_957_900, rateBp: 1_100 },
      { fromCents: 2_957_900, toCents: 8_457_700, rateBp: 3_000 },
      { fromCents: 8_457_700, toCents: 18_191_700, rateBp: 4_100 },
      { fromCents: 18_191_700, toCents: null, rateBp: 4_500 },
    ] as readonly Bracket[],
    /** Plafonnement du quotient familial per half part (CGI art. 197, I, 2). */
    quotientCapPerHalfPartCents: 180_700,
    /** Décote (CGI art. 197, I, 4): 897 € (single) or 1 483 € (couple) minus 45,25 % of the tax. */
    decoteSingleCents: 89_700,
    decoteCoupleCents: 148_300,
    decoteBp: 4_525,
    /** 10 % deduction for professional expenses on salaries (CGI art. 83, 3°; BOI-BAREME-000035): 509 € to 14 555 €. */
    deductionBp: 1_000,
    deductionMinCents: 50_900,
    deductionMaxCents: 1_455_500,
    /**
     * Contribution exceptionnelle sur les hauts revenus (CGI art. 223 sexies, I, 1, LEGIARTI000036427364): 3 % of
     * the revenu fiscal de référence from 250 000 € to 500 000 € and 4 % above for a single person; from
     * 500 000 € to 1 000 000 € and above for a couple taxed jointly.
     */
    highIncome: { lowerCents: 25_000_000, upperCents: 50_000_000, lowerRateBp: 300, upperRateBp: 400, jointFactor: 2 },
    /**
     * Contribution différentielle sur les hauts revenus (CGI art. 224, LEGIARTI000053561826; loi n° 2025-127 art.
     * 10, IV, A, as amended by LFI 2026 art. 2: from the incomes of 2025, until a year whose budget deficit is
     * under 3 % of GDP, BOI-IR-CDHR §10): above 250 000 € (500 000 € taxed jointly) of revenu de référence,
     * 20 % of it less the income tax, the contribution of art. 223 sexies, 1 500 € per dependant and 12 500 €
     * for a couple; up to 330 000 € (660 000 €), the 20 % are at most 82,5 % of the income above the threshold (V).
     */
    differential: { fromIncomeYear: 2025, rateBp: 2_000, decoteCeilingCents: 33_000_000, decoteRateBp: 8_250, perDependentCents: 150_000, coupleCents: 1_250_000 },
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
   * Lines that depend on the employer are computed in
   * social-contributions.ts from the contribution context, not from the
   * rate written here: the FNAL (0,10 % of tranche 1 under 50 employees,
   * 0,50 % of the whole pay from 50, CCH art. L813-5), the AT/MP (the rate
   * notified to the employer, CSS art. D242-6-1; 0,75 % is only an
   * indicative default), the training contribution (0,55 % under eleven
   * employees, 1 % from eleven, Code du travail art. L6331-1 and L6331-3),
   * and two lines added from eleven employees: the forfait social of 8 % on
   * the employer's prévoyance contribution (CSS art. L137-15 and L137-16)
   * and the versement mobilité at the local rate (CGCT art. L2333-64 and
   * L2333-67). APEC: 0,036 % and 0,024 % up to four ceilings, in parts per
   * million (agreement outside LEGI; same rates in OpenFisca).
   */
  employee: {
    employer: [
      { id: 'maladie', label: 'Assurance maladie', base: 'total', rateBp: 1_300 },
      { id: 'vieillesse-plafonnee', label: 'Vieillesse plafonnée', base: 't1', rateBp: 855 },
      { id: 'vieillesse-deplafonnee', label: 'Vieillesse déplafonnée', base: 'total', rateBp: 211 },
      { id: 'allocations-familiales', label: 'Allocations familiales', base: 'total', rateBp: 525 },
      { id: 'csa', label: 'Contribution solidarité autonomie', base: 'total', rateBp: 30 },
      { id: 'fnal', label: 'FNAL (moins de 50 salariés)', base: 't1', rateBp: 10 },
      { id: 'at-mp', label: 'Accidents du travail (taux indicatif)', base: 'total', rateBp: 75 },
      { id: 'agirc-arrco-t1', label: 'Retraite complémentaire Agirc-Arrco T1', base: 't1', rateBp: 472 },
      { id: 'agirc-arrco-t2', label: 'Retraite complémentaire Agirc-Arrco T2', base: 't2', rateBp: 1_295 },
      { id: 'ceg-t1', label: 'Contribution d’équilibre général T1', base: 't1', rateBp: 129 },
      { id: 'ceg-t2', label: 'Contribution d’équilibre général T2', base: 't2', rateBp: 162 },
      { id: 'cet', label: 'Contribution d’équilibre technique', base: 'cet', rateBp: 21 },
      { id: 'apec', label: 'APEC (0,036 %)', base: 'apec', rateBp: 4, ratePpm: 360 },
      { id: 'prevoyance', label: 'Prévoyance des cadres (1,50 % T1)', base: 't1', rateBp: 150 },
      { id: 'formation', label: 'Formation professionnelle (moins de 11 salariés)', base: 'total', rateBp: 55 },
      { id: 'apprentissage', label: 'Taxe d’apprentissage', base: 'total', rateBp: 68 },
    ],
    employee: [
      { id: 'vieillesse-plafonnee', label: 'Vieillesse plafonnée', base: 't1', rateBp: 690 },
      { id: 'vieillesse-deplafonnee', label: 'Vieillesse déplafonnée', base: 'total', rateBp: 40 },
      { id: 'agirc-arrco-t1', label: 'Retraite complémentaire Agirc-Arrco T1', base: 't1', rateBp: 315 },
      { id: 'agirc-arrco-t2', label: 'Retraite complémentaire Agirc-Arrco T2', base: 't2', rateBp: 864 },
      { id: 'ceg-t1', label: 'Contribution d’équilibre général T1', base: 't1', rateBp: 86 },
      { id: 'ceg-t2', label: 'Contribution d’équilibre général T2', base: 't2', rateBp: 108 },
      { id: 'cet', label: 'Contribution d’équilibre technique', base: 'cet', rateBp: 14 },
      { id: 'apec', label: 'APEC (0,024 %)', base: 'apec', rateBp: 2, ratePpm: 240 },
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
  /**
   * Travailleur non salarié (majority gérant of SARL, SELARL, associé unique
   * gérant of EURL): the assiette unique of LFSS 2024 art. 18 and décret
   * n° 2024-688 du 5 juillet 2024 (CSS art. L131-6, D136-5), applied to
   * 2025 incomes onwards: income before social contributions, less 26 %
   * (at least 1,76 % and at most 130 % of the PASS), one base for every
   * contribution and the CSG and CRDS. Annual amounts after regularisation;
   * the provisional instalments of the year are not simulated.
   */
  tns: {
    abatementBp: 2_600,
    abatementMinPassBp: 176,
    abatementMaxPassBp: 13_000,
    /** Maladie-maternité (CSS art. D621-1): 8,5 % up to 3 PASS, 6,5 % above; reduced below 3 PASS, linearly between these points (share of PASS, rate on the whole base). */
    sicknessPoints: [
      [0, 0],
      [2_000, 0],
      [4_000, 150],
      [6_000, 400],
      [11_000, 650],
      [20_000, 770],
      [30_000, 850],
    ] as ReadonlyArray<readonly [passBp: number, rateBp: number]>,
    sicknessAboveRateBp: 650,
    sicknessCeilingPass: 3,
    /** Indemnités journalières: 0,5 % up to 5 PASS, base at least 40 % of the PASS. */
    dailyAllowanceBp: 50,
    dailyAllowanceCeilingPass: 5,
    dailyAllowanceMinPassBp: 4_000,
    /**
     * Retraite de base (CSS art. D633-3): 17,15 % up to 1 PASS and 0,72 % on the whole base. Minimum base (art.
     * D633-2, LEGIARTI000048838330): 450 times the hourly SMIC of 1 January since 31 December 2023 (5 409 € in
     * 2026); 11,5 % of the PASS before.
     */
    basicPensionT1Bp: 1_715,
    basicPensionTotalBp: 72,
    basicPensionMinSmicHours: 450,
    basicPensionMinPassBpUntil2023: 1_150,
    /** Retraite complémentaire des indépendants: 8,1 % up to 1 PASS, 9,1 % from 1 to 4 PASS. */
    complementaryT1Bp: 810,
    complementaryT2Bp: 910,
    complementaryCeilingPass: 4,
    /** Invalidité-décès: 1,3 % up to 1 PASS, minimum base 11,5 % of the PASS. */
    disabilityBp: 130,
    disabilityMinPassBp: 1_150,
    /** Allocations familiales (CSS art. D613-1): 0 % up to 110 % of the PASS, rising to 3,1 % at 140 %, rate on the whole base. */
    familyLowPassBp: 11_000,
    familyHighPassBp: 14_000,
    familyRateBp: 310,
    /** CSG and CRDS: 9,7 % on the same base, of which 6,8 % deductible. */
    csgCrdsBp: 970,
    nonDeductibleCsgCrdsBp: 290,
    /**
     * Contribution à la formation professionnelle (Code du travail art. L6331-48, LEGIARTI000044056633): 0,25 %
     * of the PASS, 0,34 % with a conjoint collaborateur, 0,29 % for a business of the crafts sector.
     */
    trainingPassBp: { trade: 25, trade_with_spouse: 34, craft: 29 },
  },
} as const

export type ContributionBase = 'total' | 't1' | 't2' | 'cet' | 'apec' | 'csg'
