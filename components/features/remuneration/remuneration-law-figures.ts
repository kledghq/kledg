/**
 * Figures of the remuneration rules shown in copy (dividends, high incomes,
 * legal reserve, versement mobilité), read from @kledg/law: the parameter
 * functions where the law has one (dividendAbatementRate,
 * flatRateExpenseDeductionRules, selfEmployedDividendThreshold,
 * highIncomeContributionScale, highIncomeDifferentialRules,
 * legalReserveRates), else the rate the rule returns for an amount (flat
 * tax, abatement of the single base, training contribution: no parameter
 * function yet). Null when the law holds no rule on that day.
 */

import {
  dividendAbatementRate,
  dividendFlatTax,
  flatRateExpenseDeductionRules,
  headcountThresholds,
  highIncomeContributionScale,
  highIncomeDifferentialRules,
  legalReserveRates,
  selfEmployedCsgBase,
  selfEmployedDividendThreshold,
  selfEmployedTrainingContribution,
} from '@kledg/law'

const BP = 10_000
const PROBE_CENTS = 1_000_000_000

/** Income tax part of the flat tax (CGI art. 200 A, the rate dividendFlatTax returns) and allowance on dividends at the scale (CGI art. 158, 3, 2°, dividendAbatementRate), in basis points. */
export function dividendFigures(asOf: string): { flatTaxBp: number; abatementBp: number } | null {
  const flat = dividendFlatTax({ asOf, grossCents: PROBE_CENTS })
  const abatement = dividendAbatementRate({ asOf })
  if (!flat.applicable || !abatement.applicable) return null
  return { flatTaxBp: Math.round(flat.rate * BP), abatementBp: Math.round(abatement.ratePercent * 100) }
}

/** Deduction for professional expenses on pay (CGI art. 83, 3°, flatRateExpenseDeductionRules), in basis points. */
export function expenseDeductionBp(asOf: string): number | null {
  const r = flatRateExpenseDeductionRules({ asOf })
  return r.applicable ? Math.round(r.ratePercent * 100) : null
}

/** Share of capital, premiums and current accounts above which the dividends of a self-employed manager bear contributions (CSS L136-3, II, 2°, selfEmployedDividendThreshold). */
export function selfEmployedDividendShareBp(asOf: string): number | null {
  const r = selfEmployedDividendThreshold({ asOf })
  return r.applicable ? Math.round(r.thresholdPercent * 100) : null
}

/** Headcount from which the versement mobilité can be owed (CGCT L2333-64), from `headcountThresholds`. */
export function mobilityHeadcount(asOf: string): number | null {
  const r = headcountThresholds({ asOf })
  if (!r.applicable) return null
  return r.thresholds.find((t) => t.measure === 'mobility_payment')?.threshold ?? null
}

/** Reference income above which the contribution on high incomes is due, single and joint (CGI art. 223 sexies, highIncomeContributionScale), and the amount per dependant of the CDHR (art. 224, highIncomeDifferentialRules). */
export function highIncomeFigures(asOf: string, incomeYear: number): { singleCents: number | null; jointCents: number | null; perDependantCents: number | null } | null {
  const scale = highIncomeContributionScale({ asOf })
  if (!scale.applicable) return null
  const differential = highIncomeDifferentialRules({ incomeYear })
  return { singleCents: scale.single.firstCents, jointCents: scale.joint.firstCents, perDependantCents: differential.applicable ? differential.perDependantCents : null }
}

/** Legal reserve of C. com. L232-10 (legalReserveRates): share of the profit set aside and share of the capital it stops at, in basis points. */
export function legalReserveFigures(asOf: string): { profitShareBp: number; capitalShareBp: number } | null {
  const r = legalReserveRates({ asOf })
  if (!r.applicable) return null
  return { profitShareBp: Math.round(r.profitSharePercent * 100), capitalShareBp: Math.round(r.capitalSharePercent * 100) }
}

/** Abatement of the single base of a self-employed manager (CSS L136-3, III), in basis points, read on an income of one ceiling (between its floor and cap); null when it does not apply. */
export function selfEmployedAbatementBp(asOf: string, ceilingCents: number): number | null {
  if (ceilingCents <= 0) return null
  const r = selfEmployedCsgBase({ asOf, amountCents: ceilingCents, ceilingCents })
  return r.applicable && r.abatementApplies ? Math.round((r.abatementCents * BP) / ceilingCents) : null
}

/** Training contribution rate of a self-employed manager (Code du travail L6331-48) for each kind, in basis points; null when the law holds no rule on `asOf`. */
export function tnsTrainingRatesBp(asOf: string): { trade: number; trade_with_spouse: number; craft: number } | null {
  const rate = (craft: boolean, collaboratingSpouse: boolean) => {
    const r = selfEmployedTrainingContribution({ asOf, craft, collaboratingSpouse, ceilingCents: PROBE_CENTS })
    return r.applicable ? Math.round(r.rate * BP) : null
  }
  const trade = rate(false, false)
  const spouse = rate(false, true)
  const craft = rate(true, false)
  return trade === null || spouse === null || craft === null ? null : { trade, trade_with_spouse: spouse, craft }
}
