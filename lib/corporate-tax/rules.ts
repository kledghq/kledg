/**
 * The rules of the impôt sur les sociétés Kledg reads from @kledg/law
 * (docs/impot-societes.md), and the arithmetic around them. Usable on both
 * sides: client components reach it (the group simulation, the
 * remuneration simulator) through named imports of the package.
 *
 * - CGI art. 219, I: normal and reduced rates, the profit ceiling of the
 *   reduced rate "par période de douze mois" and the chiffre d'affaires
 *   ceiling, `corporateTax`.
 * - CGI art. 235 ter ZC: contribution sociale, its allowance and its
 *   exemption, `socialContribution`.
 * - CGI art. 209, I: the deficits a profit may absorb, `deficitCarryForward`.
 * - CGI art. 1668, 1, a and b: floor of the last acompte of a large
 *   company, `lastInstalmentMinimum`.
 * - CGI art. 145 and 216: parent-subsidiary regime from 5 % of the capital
 *   and quote-part de frais et charges, `parentSubsidiaryRegime` and
 *   `dividendCostShare`.
 *
 * A day the law holds no rule for throws (French message): Kledg never
 * falls back on an old figure.
 *
 * Amounts in cents; rates in basis points (2 500 = 25 %); stakes in basis
 * points of a percent (500 = 5 %), as lib/group reads them.
 */

import { carryBack, corporateTax, deficitCarryForward, directTaxRounding, dividendCostShare, instalmentExemption, lastInstalmentMinimum, parentSubsidiaryRegime, socialContribution, taxBaseRounding, taxRoundedToEuro, type ExerciceLength } from '@kledg/law'
import { largestWhere } from '@/lib/utils/largest-where'

const DAY_MS = 86_400_000

/** Length of a fiscal year: whole calendar months when it runs from a 1st to a month end, and its days. */
export interface FiscalYearDuration {
  months: number | null
  days: number
}

const lastDayOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

export function durationOf(start: string, end: string): FiscalYearDuration {
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS) + 1
  const [sy, sm, sd] = start.split('-').map(Number)
  const [ey, em, ed] = end.split('-').map(Number)
  const whole = sd === 1 && ed === lastDayOfMonth(ey, em)
  return { months: whole ? (ey - sy) * 12 + (em - sm) + 1 : null, days }
}

/** a x b / c rounded half away from zero, exact for any amount of the Decimal(15, 2) columns. */
export function mulDivRound(a: number, b: number, c: number): number {
  const n = BigInt(a) * BigInt(b)
  const d = BigInt(c)
  const negative = n < BigInt(0) !== d < BigInt(0)
  const absN = n < BigInt(0) ? -n : n
  const absD = d < BigInt(0) ? -d : d
  const q = (absN * BigInt(2) + absD) / (absD * BigInt(2))
  return Number(negative ? -q : q)
}

/**
 * An amount of the year "ramené à douze mois": by months when the year is
 * made of whole months, else by days over 365. The IS rules of @kledg/law
 * bring their own amounts to twelve months (`corporateTax`,
 * `corporateTaxInstalment`, `socialContribution`); this one serves the
 * turnover of the régime simplifié only.
 */
// LAW-MISSING: the chiffre d'affaires of the two years before "ajusté, le cas échéant, au prorata du temps d'exploitation" for the régime simplifié, CGI art. 302 septies A bis, III
export function annualize(cents: number, duration: FiscalYearDuration): number {
  if (duration.months !== null) return mulDivRound(cents, 12, duration.months)
  return mulDivRound(cents, 365, duration.days)
}

/**
 * A tax base rounded to the euro, 0,50 € counting for one, a negative
 * amount like its absolute value (CGI art. 1649 undecies, `taxBaseRounding`;
 * the forms are filled in whole euros). `asOf`: the closing day.
 */
export function roundToEuro(cents: number, asOf: string): number {
  return held(taxBaseRounding({ asOf, amountCents: cents }), 'l’arrondi des bases d’imposition (CGI, art. 1649 undecies)', asOf).roundedCents
}

/**
 * An amount of tax (IS, contribution, credit or reduction) rounded to the
 * euro, 0,50 € counting for one (CGI art. 1657, 1, fourth paragraph,
 * `directTaxRounding`). Before the versions of art. 1657 @kledg/law holds
 * (2023), the same rounding of art. 1724, "toutes sommes à recevoir"
 * (`taxRoundedToEuro`, from 31 March 2002). `asOf`: the closing day.
 */
export function roundTaxToEuro(cents: number, asOf: string): number {
  const rule = directTaxRounding({ asOf, amountCents: cents })
  if (rule.applicable) return rule.roundedCents
  return held(taxRoundedToEuro({ asOf, amountCents: cents }), 'l’arrondi des impositions à l’euro (CGI, art. 1657 et 1724)', asOf).amountCents
}

/** A rate in basis points applied to an amount, rounded to the cent. */
export function applyRate(cents: number, rateBp: number): number {
  return mulDivRound(cents, rateBp, 10_000)
}

/** @kledg/law holds no rule for the day: the message says which (French). The server turns it into a ValidationError. */
/**
 * The millésime of the liasse fiscale (2065-SD, 2033-SD, 2050-LIASSE) of an
 * exercice closed on `closingDate`: N for the exercices closed from 31
 * December N-1 to 30 December N. The forms of a millésime are those of the
 * returns filed that year: cadres F and I of the 2065-SD 2026 serve "les
 * exercices clos à compter du 31 décembre 2025", and the 2033-SD and 2050
 * 2026 follow the accounts of règlement ANC n° 2022-06 (exercices opened
 * from 1 January 2025), which the 2025 tables, with the comptes 791 to 797,
 * predate. The millésime is an input of the form rules of @kledg/law.
 */
export function liasseMillesimeOf(closingDate: string): number {
  const year = Number(closingDate.slice(0, 4))
  return closingDate.slice(5, 10) === '12-31' ? year + 1 : year
}

export class LawNotHeldError extends Error {
  constructor(what: string, asOf: string) {
    super(`Kledg ne connaît pas ${what} en vigueur le ${asOf} : @kledg/law n’en tient pas de version à cette date.`)
    this.name = 'LawNotHeldError'
  }
}

/** The answer of a rule of @kledg/law, or LawNotHeldError when it holds none for the day (a rule that fails before its first version counts as none). */
export function held<T extends { applicable: boolean }>(rule: T | (() => T), what: string, asOf: string): Extract<T, { applicable: true }> {
  let answer: T
  try {
    answer = typeof rule === 'function' ? (rule as () => T)() : rule
  } catch (error) {
    if (error instanceof Error && error.name.startsWith('Catala')) throw new LawNotHeldError(what, asOf)
    throw error
  }
  if (!answer.applicable) throw new LawNotHeldError(what, asOf)
  return answer as Extract<T, { applicable: true }>
}

/** The length of a fiscal year as @kledg/law reads it: whole months, else days. */
export function lengthOf(duration: FiscalYearDuration): ExerciceLength {
  return duration.months !== null ? { months: duration.months } : { days: duration.days }
}

const TWELVE_MONTHS: ExerciceLength = { months: 12 }
/** A profit of 10 000 €: the IS on it, in euros, is the rate in basis points (always under the reduced-rate ceiling). */
const RATE_PROBE_CENTS = 1_000_000

/** Normal and reduced rates of art. 219, I on `asOf`, in basis points (`corporateTax`). */
export function corporateTaxRates(asOf: string): { normalBp: number; reducedBp: number } {
  const probe = (eligible: boolean) =>
    held(corporateTax({ asOf, taxableProfitCents: RATE_PROBE_CENTS, turnoverCents: 0, length: TWELVE_MONTHS, capitalFullyPaidUp: eligible, heldByNaturalPersons75: eligible }), 'les taux de l’impôt sur les sociétés (CGI, art. 219)', asOf)
  return { normalBp: probe(false).normalTaxCents / 100, reducedBp: probe(true).reducedTaxCents / 100 }
}

/** Profit taxed at the reduced rate for a fiscal year of `duration` (42 500 € per twelve months, art. 219, I, b), rounded to the euro. */
export function reducedRateCeiling(asOf: string, duration: FiscalYearDuration = { months: 12, days: 365 }): number {
  const rule = held(corporateTax({ asOf, taxableProfitCents: 0, turnoverCents: 0, length: lengthOf(duration), capitalFullyPaidUp: true, heldByNaturalPersons75: true }), 'le plafond du taux réduit de l’impôt sur les sociétés (CGI, art. 219, I, b)', asOf)
  return roundToEuro(rule.reducedRateCeilingCents, asOf)
}

/** Whether the chiffre d'affaires of the year, brought to twelve months, allows the reduced rate (art. 219, I, b). */
export function reducedRateTurnover(asOf: string, turnoverCents: number, duration: FiscalYearDuration): { turnoverOk: boolean; turnoverAnnualCents: number } {
  const rule = held(
    corporateTax({ asOf, taxableProfitCents: 0, turnoverCents: Math.max(turnoverCents, 0), length: lengthOf(duration), capitalFullyPaidUp: true, heldByNaturalPersons75: true }),
    'les conditions du taux réduit de l’impôt sur les sociétés (CGI, art. 219, I, b)',
    asOf,
  )
  return { turnoverOk: rule.reducedRateApplies, turnoverAnnualCents: rule.turnoverTwelveMonthsCents }
}

/**
 * Deficits a profit may absorb (CGI art. 209, I, third and fourth
 * paragraphs, `deficitCarryForward`): the whole profit up to 1 000 000 €,
 * plus 50 % of the profit above. The 1 000 000 € are raised by
 * `waiversCents`, the debt waivers granted to the company in a conciliation
 * agreement (C. com. art. L. 611-8) or an insolvency procedure opened in its
 * name. Not prorated for a short or long exercice.
 */
export function deficitCap(asOf: string, profitCents: number, waiversCents = 0): number {
  if (profitCents <= 0) return 0
  const rule = held(
    deficitCarryForward({ asOf, taxResultCents: profitCents, openingDeficitsCents: 0, procedureWaiversCents: Math.max(waiversCents, 0) }),
    'la limite d’imputation des déficits (CGI, art. 209, I)',
    asOf,
  )
  return Math.min(rule.capCents, profitCents)
}

/**
 * Floor of the last acompte of a large company (CGI art. 1668, 1, a and b,
 * `lastInstalmentMinimum`): 95 % or 98 % of the IS estimated for the
 * exercice less the acomptes already paid; 0 below 250 000 000 € of
 * chiffre d'affaires brought to twelve months.
 */
export function lastAcompteFloor(asOf: string, turnoverTwelveMonthsCents: number, estimatedTaxCents: number, paidCents: number): { percent: 0 | 95 | 98; minimumCents: number } {
  const rule = held(
    lastInstalmentMinimum({ asOf, turnoverTwelveMonthsCents, estimatedTaxCents: Math.max(estimatedTaxCents, 0), paidCents }),
    'le dernier acompte des grandes entreprises (CGI, art. 1668, 1)',
    asOf,
  )
  return { percent: rule.percent, minimumCents: Math.max(rule.minimumCents, 0) }
}

/**
 * IS of art. 219, I on a taxable profit (`corporateTax`): the profit rounded
 * to the euro, split between the reduced rate (up to 42 500 € per twelve
 * months of `duration`, when the chiffre d'affaires brought to twelve months
 * and the capital conditions open it) and the normal rate, each tax rounded
 * to the euro. An unanswered capital condition counts as not met.
 */
export function corporateTaxOf(
  asOf: string,
  input: { profitCents: number; turnoverCents: number; duration: FiscalYearDuration; capitalPaidUp: boolean | null; naturalPersons75: boolean | null },
): { reducedRateApplies: boolean; ceilingCents: number; reducedBaseCents: number; normalBaseCents: number; reducedTaxCents: number; normalTaxCents: number; taxCents: number } {
  const rule = held(
    corporateTax({
      asOf,
      taxableProfitCents: Math.max(input.profitCents, 0),
      turnoverCents: Math.max(input.turnoverCents, 0),
      length: lengthOf(input.duration),
      capitalFullyPaidUp: input.capitalPaidUp === true,
      heldByNaturalPersons75: input.naturalPersons75 === true,
    }),
    'l’impôt sur les sociétés (CGI, art. 219)',
    asOf,
  )
  return {
    reducedRateApplies: rule.reducedRateApplies,
    ceilingCents: rule.reducedRateCeilingCents,
    reducedBaseCents: rule.reducedBaseCents,
    normalBaseCents: rule.normalBaseCents,
    reducedTaxCents: rule.reducedTaxCents,
    normalTaxCents: rule.normalTaxCents,
    taxCents: rule.taxCents,
  }
}

/**
 * IS of an exercice that had the reduced rate or not, as filed (the
 * exercice before of a carry-back, the reference of the acomptes): the
 * reduced rate is asked as the exercice had it, the chiffre d'affaires and
 * the capital set to the values that open or close it, as CGI ann. III
 * art. 359 does in @kledg/law (`corporateTax`).
 */
export function corporateTaxAsFiled(asOf: string, profitCents: number, reducedRate: boolean, duration: FiscalYearDuration) {
  return corporateTaxOf(asOf, { profitCents, turnoverCents: 0, duration, capitalPaidUp: reducedRate, naturalPersons75: reducedRate })
}

/**
 * IS at the rates of art. 219, I with the reduced rate up to a ceiling the
 * caller gives: the remuneration simulator, whose ceiling is an input of
 * the scenario the user may change, `corporateTax` taking the length of the
 * exercice instead, not a ceiling. The profit is rounded to the euro as
 * art. 219, I says (`corporateTax` roundedProfitCents), the rates read from
 * `corporateTax`, each tax rounded to the euro (`roundTaxToEuro`); only the
 * split at the scenario's ceiling is Kledg's.
 */
export function taxAtRates(asOf: string, profitCents: number, reducedRate: boolean, ceilingCents: number): { reducedBaseCents: number; normalBaseCents: number; reducedTaxCents: number; normalTaxCents: number; taxCents: number } {
  const rates = corporateTaxRates(asOf)
  const profit = held(
    corporateTax({ asOf, taxableProfitCents: Math.max(profitCents, 0), turnoverCents: 0, length: TWELVE_MONTHS, capitalFullyPaidUp: false, heldByNaturalPersons75: false }),
    'l’impôt sur les sociétés (CGI, art. 219)',
    asOf,
  ).roundedProfitCents
  const reducedBaseCents = reducedRate ? Math.min(profit, ceilingCents) : 0
  const normalBaseCents = profit - reducedBaseCents
  const reducedTaxCents = roundTaxToEuro(applyRate(reducedBaseCents, rates.reducedBp), asOf)
  const normalTaxCents = roundTaxToEuro(applyRate(normalBaseCents, rates.normalBp), asOf)
  return { reducedBaseCents, normalBaseCents, reducedTaxCents, normalTaxCents, taxCents: reducedTaxCents + normalTaxCents }
}

/**
 * Contribution sociale of CGI art. 235 ter ZC (`socialContribution`): 3,3 %
 * of the IS above 763 000 € per twelve months, rounded to the euro; exempt
 * under 7 630 000 € of chiffre d'affaires brought to twelve months when the
 * capital conditions of art. 219, I, b are met (an unanswered one counts as
 * not met).
 */
export function socialContributionOf(
  asOf: string,
  input: { taxCents: number; turnoverCents: number; duration: FiscalYearDuration; capitalPaidUp: boolean | null; naturalPersons75: boolean | null },
): { exempt: boolean; allowanceCents: number; baseCents: number; cents: number } {
  const rule = held(
    () => socialContribution({
      asOf,
      corporateTaxCents: Math.max(input.taxCents, 0),
      turnoverCents: Math.max(input.turnoverCents, 0),
      length: lengthOf(input.duration),
      capitalFullyPaidUp: input.capitalPaidUp === true,
      heldByNaturalPersons75: input.naturalPersons75 === true,
    }),
    'la contribution sociale sur l’impôt sur les sociétés (CGI, art. 235 ter ZC)',
    asOf,
  )
  return { exempt: rule.exempt, allowanceCents: rule.allowanceCents, baseCents: rule.baseCents, cents: rule.contributionCents }
}

/** Whether a stake reaches the threshold of the parent-subsidiary regime (5 % of the capital, CGI art. 145, `parentSubsidiaryRegime`). */
export function parentSubsidiaryStakeMet(asOf: string, stakeBp: number): boolean {
  const share = Math.min(Math.max(stakeBp, 0), 10_000) / 10_000
  const rule = held(
    parentSubsidiaryRegime({ asOf, capitalShare: share, votingShare: share, registeredOrDeposited: true, fullOrBareOwnership: true, acquiredOn: asOf }),
    'le régime des sociétés mères (CGI, art. 145)',
    asOf,
  )
  return rule.ordinaryThresholdMet
}

/** Quote-part de frais et charges on the dividends of the parent-subsidiary regime (CGI art. 216, I, `dividendCostShare`): 5 % outside a tax group. */
export function parentQuotePart(asOf: string, dividendsCents: number): number {
  return held(dividendCostShare({ asOf, dividendsCents }), 'la quote-part de frais et charges (CGI, art. 216)', asOf).costShareCents
}

/** Part of a deficit carried back on the option of the exercice closed on `asOf` (CGI art. 220 quinquies, `carryBack`), within the 1 000 000 € limit; null when @kledg/law holds no rule for that day. */
export function carriedBackOf(asOf: string, deficitCents: number, requestedCents: number): number | null {
  const rule = carryBack({ asOf, deficitCents, optionCents: requestedCents, previousProfitCents: deficitCents })
  return rule.applicable ? Math.min(rule.carriedBackCents, deficitCents) : null
}

/** The legal cap of the carry-back of art. 220 quinquies, I in force on `asOf` (1 000 000 €), read from `carryBack` on a profit and a deficit above it. */
export function carryBackCap(asOf: string): number {
  const probe = 1_000_000_000_000
  return held(carryBack({ asOf, deficitCents: probe, previousProfitCents: probe }), 'le report en arrière des déficits (CGI, art. 220 quinquies)', asOf).limitCents
}

/** Upper bound of the threshold searches, in euros (10 Md€). */
const SEARCH_MAX_EUROS = 10_000_000_000

/**
 * Chiffre d'affaires, brought to twelve months, from which the last acompte
 * of a large company has a floor on `asOf` (CGI art. 1668, 1, a; 250 M€),
 * read from `lastInstalmentMinimum`, in cents.
 */
export function largeCompanyTurnoverCents(asOf: string): number {
  const below = largestWhere(SEARCH_MAX_EUROS, (euros) => lastAcompteFloor(asOf, euros * 100, 0, 0).percent === 0)
  if (below === null || below >= SEARCH_MAX_EUROS) throw new LawNotHeldError('le seuil du dernier acompte des grandes entreprises (CGI, art. 1668, 1)', asOf)
  return (below + 1) * 100
}

/** Share of the capital from which the parent-subsidiary regime is open on `asOf` (CGI art. 145, 1, b; 5 %), in basis points, read from `parentSubsidiaryRegime`. */
export function parentSubsidiaryThresholdBp(asOf: string): number {
  const below = largestWhere(10_000, (bp) => !parentSubsidiaryStakeMet(asOf, bp))
  if (below === null || below >= 10_000) throw new LawNotHeldError('le seuil du régime des sociétés mères (CGI, art. 145)', asOf)
  return below + 1
}

/** Rate of the quote-part de frais et charges (CGI art. 216, I, `dividendCostShare`) as a fraction: 0.05, or within a tax group between members for more than one exercice (0.01 from 2016). */
export function parentQuotePartRate(asOf: string, inTaxGroup = false): number {
  return held(
    dividendCostShare({ asOf, dividendsCents: 0, ...(inTaxGroup && { sameTaxGroup: true, membersForMoreThanOneExercice: true }) }),
    'la quote-part de frais et charges (CGI, art. 216)',
    asOf,
  ).rate
}

/** Rate of the contribution sociale (CGI art. 235 ter ZC; 3,3 %) on `asOf`, in basis points, read from `socialContribution` on 10 000 € of IS above the allowance. */
export function socialContributionRateBp(asOf: string): number {
  const run = (taxCents: number) =>
    held(
      socialContribution({ asOf, corporateTaxCents: taxCents, turnoverCents: 0, length: TWELVE_MONTHS, capitalFullyPaidUp: false, heldByNaturalPersons75: false }),
      'la contribution sociale sur l’impôt sur les sociétés (CGI, art. 235 ter ZC)',
      asOf,
    )
  const allowance = run(0).allowanceCents
  // 3,3 % of 10 000 € is a whole number of euros: the rounding of the contribution does not move it
  return run(allowance + RATE_PROBE_CENTS).contributionCents / 100
}

/** Profit up to which the deficits are imputed in full on `asOf` (CGI art. 209, I; 1 000 000 €), in cents, read from `deficitCarryForward`. */
export function deficitWholeImputationCents(asOf: string): number {
  const whole = largestWhere(SEARCH_MAX_EUROS, (euros) => euros === 0 || deficitCap(asOf, euros * 100) >= euros * 100)
  if (whole === null || whole >= SEARCH_MAX_EUROS) throw new LawNotHeldError('la limite d’imputation des déficits (CGI, art. 209, I)', asOf)
  return whole * 100
}

/** Share of the profit above `deficitWholeImputationCents` the deficits may also absorb on `asOf` (CGI art. 209, I; 50 %), in basis points, read from `deficitCarryForward` on 10 000 € above it. */
export function deficitShareAboveBp(asOf: string): number {
  const whole = deficitWholeImputationCents(asOf)
  return Math.round(((deficitCap(asOf, whole + RATE_PROBE_CENTS) - whole) * 10_000) / RATE_PROBE_CENTS)
}

/**
 * Shares of the capital and of the voting rights from which a holding company controlled by non-profit bodies
 * meets the threshold of the parent-subsidiary regime on `asOf` (CGI art. 145, 1, b; 2,5 % and 5 %), in basis
 * points, read from `parentSubsidiaryRegime`; null when the version of the day has no such threshold.
 */
export function parentSubsidiaryNonProfitThresholds(asOf: string): { capitalBp: number; votingBp: number } | null {
  const what = 'le seuil du régime des sociétés mères (CGI, art. 145)'
  // Eligible by either threshold, for a holding company controlled by non-profit bodies
  const eligible = (capitalBp: number, votingBp: number) =>
    held(
      parentSubsidiaryRegime({ asOf, capitalShare: capitalBp / 10_000, votingShare: votingBp / 10_000, controlledByNonProfitBodies: true, registeredOrDeposited: true, fullOrBareOwnership: true, acquiredOn: asOf }),
      what,
      asOf,
    ).eligible
  const capital = largestWhere(10_000, (bp) => !eligible(bp, 10_000))
  if (capital === null || capital >= 10_000) return null
  const voting = largestWhere(10_000, (bp) => !eligible(capital + 1, bp))
  // No lower threshold in the version of the day: the ordinary one
  if (voting === null || voting >= 10_000 || capital + 1 >= parentSubsidiaryThresholdBp(asOf)) return null
  return { capitalBp: capital + 1, votingBp: voting + 1 }
}

/** Chiffre d'affaires under which a non-profit body of art. 206, 1 bis pays no acompte on `asOf` (CGI art. 1668, 1; 84 000 €), in cents, read from `instalmentExemption`. */
export function nonProfitAcompteTurnoverCents(asOf: string): number {
  const what = 'les dispenses d’acomptes d’impôt sur les sociétés (CGI, art. 1668, 1)'
  const exempt = largestWhere(SEARCH_MAX_EUROS, (euros) => held(instalmentExemption({ asOf, nonProfit: true, lastTurnoverCents: euros * 100 }), what, asOf).exempt)
  if (exempt === null || exempt >= SEARCH_MAX_EUROS) throw new LawNotHeldError(what, asOf)
  return (exempt + 1) * 100
}
