/**
 * Figures of the remuneration rules shown in copy (dividends, high incomes,
 * legal reserve, versement mobilité), read from @kledg/law: rates from the
 * result of a probe, thresholds from where the answer changes. Null when the
 * law holds no rule on that day.
 */

import { dividendAbatement, dividendFlatTax, flatRateExpenseDeduction, highIncomeContribution, headcountThresholds, highIncomeDifferentialContribution, legalReserve, selfEmployedCsgBase, selfEmployedDividendShare, selfEmployedTrainingContribution } from '@kledg/law'
import { largestWhere } from '@/components/features/corporate-tax/is-law-figures'

const BP = 10_000
const PROBE_CENTS = 1_000_000_000
const SEARCH_MAX_CENTS = 100_000_000_000

/** Income tax part of the flat tax (CGI art. 200 A) and allowance on dividends at the scale (CGI art. 158, 3, 2°), in basis points. */
export function dividendFigures(asOf: string): { flatTaxBp: number; abatementBp: number } | null {
  const flat = dividendFlatTax({ asOf, grossCents: PROBE_CENTS })
  const abatement = dividendAbatement({ asOf, dividendsCents: PROBE_CENTS })
  if (!flat.applicable || !abatement.applicable) return null
  return { flatTaxBp: Math.round(flat.rate * BP), abatementBp: Math.round((abatement.abatementCents * BP) / PROBE_CENTS) }
}

/** Deduction for professional expenses on pay (CGI art. 83, 3°), in basis points, read on a pay between its minimum and its cap. */
export function expenseDeductionBp(asOf: string): number | null {
  const first = flatRateExpenseDeduction({ asOf, payCents: 0 })
  if (!first.applicable) return null
  const pay = Math.max(first.minimumCents * 2, Math.round((first.minimumCents + first.capCents) / 2))
  const r = flatRateExpenseDeduction({ asOf, payCents: pay })
  return r.applicable ? Math.round((r.deductionCents * BP) / pay) : null
}

/** Share of capital, premiums and current accounts above which the dividends of a self-employed manager bear contributions (CSS L136-3, II, 2°). */
export function selfEmployedDividendShareBp(asOf: string): number | null {
  const r = selfEmployedDividendShare({ asOf, dividendsCents: 0, capitalAndPremiumsCents: PROBE_CENTS, currentAccountsCents: 0 })
  return r.applicable ? Math.round((r.thresholdCents * BP) / PROBE_CENTS) : null
}

/** Headcount from which the versement mobilité can be owed (CGCT L2333-64), from `headcountThresholds`. */
export function mobilityHeadcount(asOf: string): number | null {
  const r = headcountThresholds({ asOf })
  if (!r.applicable) return null
  return r.thresholds.find((t) => t.measure === 'mobility_payment')?.threshold ?? null
}

/** Reference income above which the contribution on high incomes is due, single and joint (CGI art. 223 sexies), and the amount per dependant of the CDHR (art. 224). */
export function highIncomeFigures(asOf: string, incomeYear: number): { singleCents: number | null; jointCents: number | null; perDependantCents: number | null } | null {
  const contribution = (income: number, jointTaxation: boolean) => {
    const r = highIncomeContribution({ asOf, referenceIncomeCents: income, jointTaxation })
    return r.applicable ? r.contributionCents : null
  }
  // The contribution is rounded to the cent, so its first cents appear a little above the threshold:
  // the threshold is read back from the rate of the first bracket, measured just above it.
  const none = (jointTaxation: boolean) => {
    const zeroUpTo = largestWhere(SEARCH_MAX_CENTS, (income) => contribution(income, jointTaxation) === 0)
    if (zeroUpTo === null) return null
    const step = 1_000_000
    const c1 = contribution(zeroUpTo + step, jointTaxation)
    const c2 = contribution(zeroUpTo + 2 * step, jointTaxation)
    if (c1 === null || c2 === null || c2 <= c1) return null
    const threshold = zeroUpTo + step - (c1 * step) / (c2 - c1)
    return Math.round(threshold / 100) * 100
  }
  const probe = highIncomeContribution({ asOf, referenceIncomeCents: 0, jointTaxation: false })
  if (!probe.applicable) return null
  const differential = (dependants: number) => highIncomeDifferentialContribution({ incomeYear, referenceIncomeCents: PROBE_CENTS, excludedCents: 0, jointTaxation: false, dependants, incomeTaxCents: 0, addedBackCents: 0, takenOffCents: 0, withholdingCents: 0 })
  const zero = differential(0)
  const one = differential(1)
  return { singleCents: none(false), jointCents: none(true), perDependantCents: zero.applicable && one.applicable ? one.taxesCents - zero.taxesCents : null }
}

/** Legal reserve of C. com. L232-10: share of the profit set aside and share of the capital it stops at, in basis points. */
export function legalReserveFigures(asOf: string): { profitShareBp: number; capitalShareBp: number } | null {
  const r = legalReserve({ asOf, subject: true, profitCents: PROBE_CENTS, priorLossesCents: 0, legalReserveCents: 0, shareCapitalCents: PROBE_CENTS })
  if (!r.applicable) return null
  return { profitShareBp: Math.round((r.twentiethCents * BP) / PROBE_CENTS), capitalShareBp: Math.round((r.missingToTenthCents * BP) / PROBE_CENTS) }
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
