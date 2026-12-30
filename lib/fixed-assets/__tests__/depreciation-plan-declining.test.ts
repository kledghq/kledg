/**
 * Declining-balance depreciation (amortissement dégressif) and period sums of
 * the plan (lib/fixed-assets/depreciation-plan.ts).
 *
 * Sources: CGI art. 39 A, 1 (declining rate = linear rate x coefficient;
 * first year prorata in whole months from the first day of the month of
 * acquisition; switch to linear when the linear allowance on the net book
 * value exceeds the declining one), BOFiP BOI-BIC-AMT-20-20-30-20. Allocation
 * in cents with the remainder on a defined line (docs/conventions.md, Money):
 * the months of a year add up to its allowance and the plan to the base.
 */

import { describe, expect, it } from 'vitest'
import { buildDepreciationPlan, decliningAllowedFirstKnownDay, decliningCoefficientKnownOn, decliningCoefficientWarning, decliningDurationRefusal, legalDecliningCoefficient, planDurationYears, sumPlanCentsForPeriod } from '../depreciation-plan'

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

function declining(base: number | string, years: number, start: string, coefficient: number | null = 1.75) {
  return buildDepreciationPlan({
    acquisitionValue: base,
    amortizableAmount: base,
    depreciationMethod: 'declining',
    depreciationRate: null,
    depreciationDuration: years,
    decliningCoefficient: coefficient,
    depreciationStartDate: day(start),
  })
}

const yearCents = (plan: ReturnType<typeof buildDepreciationPlan>, year: number) =>
  sumPlanCentsForPeriod(plan, day(`${year}-01-01`), day(`${year}-12-31`))

const totalCents = (plan: ReturnType<typeof buildDepreciationPlan>) =>
  [...plan.byMonth.values()].reduce((sum, euros) => sum + Math.round(euros * 100), 0)

describe('declining depreciation plan (CGI art. 39 A)', () => {
  it('applies 35 % (1/5 x 1,75) to the net book value, then switches to linear', () => {
    const plan = declining(10000, 5, '2025-01-01')
    // 3 500,00; 6 500 x 35 % = 2 275,00; 4 225 x 35 % = 1 478,75;
    // then 2 746,25 / 2 years = 1 373,13 (> 961,19 declining) and the rest
    expect([2025, 2026, 2027, 2028, 2029, 2030].map((y) => yearCents(plan, y))).toEqual([350000, 227500, 147875, 137313, 137312, 0])
  })

  it('ends exactly on the base and spreads each year on its months to the cent', () => {
    // Regression: months were rounded one by one (3 500 / 12 = 291,67 x 12 = 3 500,04)
    const plan = declining(10000, 5, '2025-01-01')
    expect(totalCents(plan)).toBe(1000000)
    const months2025 = [...plan.byMonth.entries()].filter(([key]) => key.startsWith('2025-')).map(([, v]) => Math.round(v * 100))
    expect(months2025).toHaveLength(12)
    expect(months2025.reduce((a, b) => a + b, 0)).toBe(350000)
    expect(Math.max(...months2025) - Math.min(...months2025)).toBeLessThanOrEqual(1)

    for (const [base, years, start, coefficient] of [
      ['999.94', 3, '2025-03-10', 1.25],
      ['12345.67', 4, '2025-01-01', 1.25],
      ['7777.77', 7, '2025-11-20', 2.25],
    ] as const) {
      expect(totalCents(declining(base, years, start, coefficient))).toBe(Math.round(Number(base) * 100))
    }
  })

  it('uses the legal coefficient of the duration when the asset gives none (CGI art. 39 A, 1)', () => {
    // Regression: 1,75 was used for every duration
    const legal = (years: number) => legalDecliningCoefficient(years, '2026-12-31')
    expect([3, 4, 5, 6, 7, 10, 20].map(legal)).toEqual([1.25, 1.25, 1.75, 1.75, 2.25, 2.25, 2.25])
    // Under three years the text gives no coefficient (and CGI ann. II art. 22 refuses the method)
    expect([0, 1, 2, 2.5].map(legal)).toEqual([null, null, null, null])
    // Acquired from 2008-12-04 to 2009-12-31: raised by 0,5 (loi n° 2008-1443, art. 29); the text of 2006-12-31 before
    expect([3, 5, 7].map((years) => legalDecliningCoefficient(years, '2009-06-01'))).toEqual([1.75, 2.25, 2.75])
    expect([3, 5, 7].map((years) => legalDecliningCoefficient(years, '2008-12-04'))).toEqual([1.75, 2.25, 2.75])
    expect([3, 5, 7].map((years) => legalDecliningCoefficient(years, '2008-12-03'))).toEqual([1.25, 1.75, 2.25])
    expect([3, 5, 7].map((years) => legalDecliningCoefficient(years, '2010-01-01'))).toEqual([1.25, 1.75, 2.25])
    expect(decliningCoefficientWarning(5, null, '2009-06-01')).toBeNull()
    expect(decliningCoefficientWarning(5, 2.25, '2009-06-01')).toBeNull()
    expect(decliningCoefficientWarning(5, 1.75, '2009-06-01')).toMatch(/2,25/)
    // From 2001-01-01 (loi n° 2000-1352, art. 9, V, 2) the text of the day gives 1,25, 1,75 and 2,25
    expect([3, 5, 7].map((years) => legalDecliningCoefficient(years, '2005-06-01'))).toEqual([1.25, 1.75, 2.25])
    // Before, no coefficient: the entry asks for the one of the plan
    expect(legalDecliningCoefficient(5, '2000-06-01')).toBeNull()
    expect(decliningCoefficientWarning(5, null, '2000-06-01')).toContain('Kledg ne connaît pas')
    expect(decliningCoefficientWarning(5, null, '2000-06-01')).not.toContain('31/12/2018')
    // 5 years acquired in 2009: 20 % x 2,25 = 45 % of 8 000 = 3 600,00 the first year (12 months)
    expect(yearCents(declining(8000, 5, '2009-01-01', null), 2009)).toBe(360000)
    // 4 years: 25 % x 1,25 = 31,25 % of 8 000 = 2 500,00 the first year
    expect(yearCents(declining(8000, 4, '2025-01-01', null), 2025)).toBe(250000)
    // 10 years: 10 % x 2,25 = 22,5 % of 8 000 = 1 800,00
    expect(yearCents(declining(8000, 10, '2025-01-01', null), 2025)).toBe(180000)
    // A coefficient given by the user wins
    expect(yearCents(declining(8000, 4, '2025-01-01', 1.75), 2025)).toBe(350000)
  })

  it('reads CGI ann. II art. 23 in its 1979 version, and the 2002 one for the exercices closed when LEGI holds none (Cgian2_23)', () => {
    // 1995, coefficient 1,5 given: 10 000 x 30 % = 3 000,00 (Cgian2_23, version from 1979-07-01), then 7 000 x 30 %
    const old = declining(10000, 5, '1995-01-01', 1.5)
    expect([1995, 1996].map((y) => yearCents(old, y))).toEqual([300000, 210000])
    // Closed on 2001-12-31: no version that day, the 2002 one, whose annuity is computed the same way
    const gap = declining(10000, 5, '2001-01-01', 1.5)
    expect(yearCents(gap, 2001)).toBe(300000)
  })

  it('takes a first year prorata in whole months from the month of acquisition', () => {
    // Acquired 15/07/2025: July to December, 6 months: 10 000 x 35 % x 6/12 = 1 750,00
    const plan = declining(10000, 5, '2025-07-15')
    expect(plan.byMonth.has('2025-06')).toBe(false)
    expect(Math.round(plan.byMonth.get('2025-07')! * 100)).toBe(29167)
    expect([2025, 2026, 2027, 2028, 2029, 2030].map((y) => yearCents(plan, y))).toEqual([175000, 288750, 187688, 174281, 174281, 0])
    expect(totalCents(plan)).toBe(1000000)
  })
})

describe('sumPlanCentsForPeriod', () => {
  it('sums the months of a fiscal year straddling two calendar years', () => {
    // Linear 12 000 over 4 years from 01/01/2025: 3 000,00 a year, prorata in days (PCG art. 214-12)
    const plan = buildDepreciationPlan({
      acquisitionValue: 12000,
      amortizableAmount: null,
      depreciationMethod: 'linear',
      depreciationRate: null,
      depreciationDuration: 4,
      decliningCoefficient: null,
      depreciationStartDate: day('2025-01-01'),
    })
    expect(sumPlanCentsForPeriod(plan, day('2025-07-01'), day('2026-06-30'))).toBe(300000)
    // January to June 2025: 181 days out of 365
    expect(sumPlanCentsForPeriod(plan, day('2024-07-01'), day('2025-06-30'))).toBe(148767)
    // March: 3 000 x 90/365 - 3 000 x 59/365 on rounded cumulative totals
    expect(sumPlanCentsForPeriod(plan, day('2025-03-01'), day('2025-03-31'))).toBe(25480)
  })
})

describe('declining allowance per real exercice (BOI-BIC-AMT-20-20-30-20, #128)', () => {
  const plan = (fiscalYears: Array<[string, string]>) =>
    buildDepreciationPlan({
      acquisitionValue: 100000,
      amortizableAmount: 100000,
      depreciationMethod: 'declining',
      depreciationRate: null,
      depreciationDuration: 5,
      decliningCoefficient: 1.75,
      depreciationStartDate: day('2025-07-01'),
      fiscalYearClosingMonth: 12,
      fiscalYears: fiscalYears.map(([start, end]) => ({ startDate: day(start), endDate: day(end) })),
    })

  it('gives an 18-month first exercice 18/12 of the annual allowance', () => {
    const p = plan([['2025-07-01', '2026-12-31']])
    // 100 000 x 35 % x 18 / 12 = 52 500,00 over the 18 months, then 47 500 x 35 % = 16 625,00 in 2027
    expect(sumPlanCentsForPeriod(p, day('2025-07-01'), day('2026-12-31'))).toBe(5_250_000)
    expect(yearCents(p, 2027)).toBe(1_662_500)
    expect(totalCents(p)).toBe(10_000_000)
  })

  it('gives a 6-month exercice 6/12 of it, and keeps the past exercices when the closing date changes', () => {
    // 2025-07-01 to 2025-12-31, then 2026 closed on 30 June 2026 (change of closing date), then July-June years
    const p = plan([['2025-07-01', '2025-12-31'], ['2026-01-01', '2026-06-30']])
    // 6 months: 35 000 x 6 / 12 = 17 500,00; 6 months again: 82 500 x 35 % x 6 / 12 = 14 437,50
    expect(sumPlanCentsForPeriod(p, day('2025-07-01'), day('2025-12-31'))).toBe(1_750_000)
    expect(sumPlanCentsForPeriod(p, day('2026-01-01'), day('2026-06-30'))).toBe(1_443_750)
    expect(totalCents(p)).toBe(10_000_000)
  })
})

describe('declining method limits (CGI art. 39 A, 1; CGI ann. II art. 22)', () => {
  it('refuses a normal duration of use under three years', () => {
    expect(decliningDurationRefusal(2, '2026-01-01')).toMatch(/au moins 3 ans/)
    expect(decliningDurationRefusal(planDurationYears(null, 50), '2026-01-01')).toMatch(/annexe II, art. 22/)
    expect(decliningDurationRefusal(3, '2026-01-01')).toBeNull()
    expect(decliningDurationRefusal(null, '2026-01-01')).toBeNull()
    expect(decliningDurationRefusal(2, '1990-01-01')).toMatch(/au moins 3 ans/)
    expect(planDurationYears(5, 50)).toBe(5)
    expect(planDurationYears(null, 20)).toBe(5)
  })

  it('warns on a coefficient other than the legal one of the duration', () => {
    expect(decliningCoefficientWarning(5, 1.75, '2026-01-01')).toBeNull()
    expect(decliningCoefficientWarning(5, null, '2026-01-01')).toBeNull()
    expect(decliningCoefficientWarning(4, 1.75, '2026-01-01')).toMatch(/1,25/)
    expect(decliningCoefficientWarning(10, 1.75, '2026-01-01')).toMatch(/utilisation continue/)
  })
})

describe('the days @kledg/law holds the declining method for', () => {
  it('finds the first version of CGI ann. II art. 22 from Cgian2_22.amortissementDegressifOuvert, not a copied date', () => {
    expect(decliningAllowedFirstKnownDay()).toBe('1996-07-18')
  })

  it('knows the coefficients of CGI art. 39 A, 1 for an asset acquired from 2001 (decliningBalance from 2000-12-31)', () => {
    expect(decliningCoefficientKnownOn('2000-12-31')).toBe(true)
    expect(decliningCoefficientKnownOn('2000-12-30')).toBe(false)
    expect(legalDecliningCoefficient(5, '2003-06-01')).toBe(1.75)
  })
})
