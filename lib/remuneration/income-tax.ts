/**
 * Income tax of the household (impôt sur le revenu), on plain values, for
 * the remuneration simulator (docs/remuneration-dividendes.md). Pure, no
 * imports but the rules.
 *
 * - CGI art. 197, I, 1: progressive scale per part of quotient familial
 *   (RULES.incomeTax.brackets), the tax of one part multiplied by the
 *   parts.
 * - CGI art. 197, I, 2: the advantage of the half parts above the base
 *   parts (1 for a single person, 2 for a couple taxed jointly) is capped
 *   per half part (plafonnement du quotient familial). The simulator takes
 *   the base parts from the parts typed: 2 when there are at least 2, else
 *   1 (a single parent's extra half part has its own cap, not modelled).
 * - CGI art. 197, I, 4: décote for a small tax.
 * - CGI art. 83, 3°: salaries (and, through art. 62, the pay of a majority
 *   gérant) after a 10 % deduction for professional expenses, within a
 *   minimum and a maximum per person.
 *
 * - CGI art. 1657, 1 (LEGIARTI000051219510): the base is rounded to the
 *   nearest euro, 0,50 € counted as 1.
 * - CGI art. 223 sexies (LEGIARTI000036427364): the contribution
 *   exceptionnelle sur les hauts revenus, on the revenu fiscal de référence
 *   (highIncomeContribution), with the smoothing of an exceptional income
 *   (II, 1) when the reference incomes of the two previous years are given.
 * - CGI art. 224 (LEGIARTI000053561826): the contribution différentielle sur
 *   les hauts revenus, from the incomes of 2025 (differentialContribution).
 *
 * Not modelled: reductions and credits, the single parent half part cap,
 * the change of family situation of 223 sexies, II, 2 and the exceptional
 * income of art. 224, II, ninth paragraph (counted for a quarter).
 */

import { RULES } from './rules'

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

/** Taxable salary after the 10 % deduction for professional expenses (CGI art. 83, 3°), within its minimum and maximum. */
export function salaryAfterDeduction(taxableSalaryCents: number): number {
  if (taxableSalaryCents <= 0) return 0
  const { deductionBp, deductionMinCents, deductionMaxCents } = RULES.incomeTax
  const deduction = Math.min(Math.max(rate(taxableSalaryCents, deductionBp), deductionMinCents), deductionMaxCents)
  return Math.max(taxableSalaryCents - deduction, 0)
}

/** Tax of one part on an income per part, by the progressive scale (cents). */
function scaleTax(incomePerPartCents: number): number {
  let tax = 0
  for (const bracket of RULES.incomeTax.brackets) {
    if (incomePerPartCents <= bracket.fromCents) break
    const upper = bracket.toCents === null ? incomePerPartCents : Math.min(incomePerPartCents, bracket.toCents)
    tax += rate(upper - bracket.fromCents, bracket.rateBp)
  }
  return tax
}

/** Tax of a household by the scale, with `parts` parts, before the cap of the quotient familial. */
function taxWithParts(incomeCents: number, parts: number): number {
  const quarters = Math.round(parts * 4)
  const perPart = mulDiv(incomeCents, 4, quarters)
  return mulDiv(scaleTax(perPart), quarters, 4)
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

/** Income tax of a household with `parts` parts on its net taxable income (scale, quotient familial cap, décote). */
export function incomeTax(netTaxableIncomeCents: number, parts: number): IncomeTaxResult {
  // CGI art. 1657, 1: rounded to the nearest euro, the half counted as 1.
  const income = Math.max(Math.floor((netTaxableIncomeCents + 50) / 100) * 100, 0)
  const baseParts = parts >= 2 ? 2 : 1
  const full = taxWithParts(income, parts)
  const base = taxWithParts(income, baseParts)
  const halfParts = Math.round((parts - baseParts) * 2)
  const cap = base - halfParts * RULES.incomeTax.quotientCapPerHalfPartCents
  const capped = halfParts > 0 && cap > full
  const gross = capped ? cap : full
  const { decoteSingleCents, decoteCoupleCents, decoteBp } = RULES.incomeTax
  const threshold = baseParts === 2 ? decoteCoupleCents : decoteSingleCents
  // Décote (CGI art. 197, I, 4): 897 € (1 483 € for a couple) minus 45,25 % of the tax, so none from a tax of 1 982 € (3 277 €).
  const decote = gross > 0 ? Math.min(Math.max(threshold - rate(gross, decoteBp), 0), gross) : 0
  const perPart = mulDiv(income, 4, Math.round(parts * 4))
  const reached = RULES.incomeTax.brackets.filter((b) => perPart > b.fromCents)
  return {
    taxableIncomeCents: income,
    grossTaxCents: gross,
    decoteCents: Math.max(decote, 0),
    taxCents: Math.max(gross - Math.max(decote, 0), 0),
    marginalRateBp: reached.length ? reached[reached.length - 1].rateBp : 0,
    capped,
  }
}

/** Whether the simulator reads the household as a couple taxed jointly: two parts or more (as the base parts of the scale). */
export const jointTaxation = (parts: number) => parts >= 2

/**
 * Contribution exceptionnelle sur les hauts revenus of a household (CGI art.
 * 223 sexies, I, 1) on its revenu fiscal de référence: 3 % of the part from
 * 250 000 € to 500 000 € and 4 % above; thresholds doubled for a couple
 * taxed jointly. To the cent; the smoothing of II is not applied.
 */
export function highIncomeContribution(referenceIncomeCents: number, joint: boolean, smoothing?: HighIncomeSmoothing): number {
  const { lowerCents, upperCents, lowerRateBp, upperRateBp, jointFactor } = RULES.incomeTax.highIncome
  const factor = joint ? jointFactor : 1
  const lower = lowerCents * factor
  const upper = upperCents * factor
  const scale = (income: number) => rate(Math.max(Math.min(income, upper) - lower, 0), lowerRateBp) + rate(Math.max(income - upper, 0), upperRateBp)
  const income = Math.max(referenceIncomeCents, 0)
  if (smoothing && smoothingApplies(income, joint, smoothing)) {
    // II, 1: the part above the average of the two previous years is halved and added to it; the contribution
    // so obtained is doubled. The average and the half are kept to the cent, as the law library does.
    const average = mulDiv(smoothing.previousYearCents + smoothing.yearBeforeCents, 1, 2)
    return 2 * scale(average + mulDiv(income - average, 1, 2))
  }
  return scale(income)
}

/** Revenus fiscaux de référence of the two previous years (CGI art. 223 sexies, II). */
export interface HighIncomeSmoothing {
  previousYearCents: number
  yearBeforeCents: number
  /** Liable to the income tax both years for more than half of the income (II, 1, third paragraph). */
  liableBothYears: boolean
}

/**
 * The smoothing of CGI art. 223 sexies, II, 1 applies: the income of the year is at least one and a half times
 * the average of the two previous years, each of them was at most 250 000 € (500 000 € taxed jointly), and the
 * household was liable to the income tax both years.
 */
export function smoothingApplies(referenceIncomeCents: number, joint: boolean, smoothing: HighIncomeSmoothing): boolean {
  const { lowerCents, jointFactor } = RULES.incomeTax.highIncome
  const lower = lowerCents * (joint ? jointFactor : 1)
  const sum = smoothing.previousYearCents + smoothing.yearBeforeCents
  // income >= 1,5 x (sum / 2), i.e. 4 x income >= 3 x sum, exact.
  return smoothing.liableBothYears && smoothing.previousYearCents <= lower && smoothing.yearBeforeCents <= lower && BigInt(referenceIncomeCents) * BigInt(4) >= BigInt(sum) * BigInt(3)
}

/**
 * Dependants of a household estimated from its parts (CGI art. 194): half a part for each of the first two
 * dependants, a whole part from the third, above the base parts (1, or 2 for a couple). An estimate: invalidity
 * and a single parent's half parts are not told apart.
 */
export function dependentsFromParts(parts: number): number {
  const extraQuarters = Math.max(Math.round(parts * 4) - (parts >= 2 ? 8 : 4), 0)
  return extraQuarters <= 4 ? Math.floor(extraQuarters / 2) : 2 + Math.floor((extraQuarters - 4) / 4)
}

export interface DifferentialContributionInput {
  /** Revenu de référence of art. 224, II: the revenu fiscal de référence less the 40 % abatement on dividends (II, 1°). */
  referenceIncomeCents: number
  joint: boolean
  /** Income tax of the household (scale and flat rate of 12,8 %), III, 2°. */
  incomeTaxCents: number
  /** Contribution of art. 223 sexies without the smoothing, less its part of the items left out of the revenu de référence (IV, B). */
  highIncomeContributionCents: number
  dependents: number
}

/**
 * Contribution différentielle sur les hauts revenus (CGI art. 224): when the revenu de référence is above
 * 250 000 € (500 000 € taxed jointly), 20 % of it (III, 1°), within 82,5 % of the part above that threshold up
 * to 330 000 € (660 000 €; V), less the income tax, the contribution on high incomes, 1 500 € per dependant and
 * 12 500 € for a couple (III, 2°), when positive. To the cent.
 */
export function differentialContribution(input: DifferentialContributionInput): number {
  const { rateBp, decoteCeilingCents, decoteRateBp, perDependentCents, coupleCents } = RULES.incomeTax.differential
  const { lowerCents, jointFactor } = RULES.incomeTax.highIncome
  const factor = input.joint ? jointFactor : 1
  const threshold = lowerCents * factor
  const income = input.referenceIncomeCents
  if (income <= threshold) return 0
  const full = rate(income, rateBp)
  const first = income <= decoteCeilingCents * factor ? Math.min(full, rate(income - threshold, decoteRateBp)) : full
  const second = input.incomeTaxCents + input.highIncomeContributionCents + input.dependents * perDependentCents + (input.joint ? coupleCents : 0)
  return Math.max(first - second, 0)
}
