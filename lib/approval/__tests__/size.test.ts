/**
 * Size categories (lib/approval/size.ts). Sources:
 * - C. com. D123-200, décret n° 2024-152 (fiscal years opened from
 *   1 January 2024, https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049216681):
 *   micro 450 000 € / 900 000 € / 10, petite 7 500 000 € / 15 000 000 € / 50,
 *   moyenne 25 000 000 € / 50 000 000 € / 250;
 * - C. com. D123-200, décret n° 2020-101 (fiscal years opened before,
 *   https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000041553396):
 *   micro 350 000 € / 700 000 € / 10, petite 6 000 000 € / 12 000 000 € / 50,
 *   moyenne 20 000 000 € / 40 000 000 € / 250;
 * - C. com. L123-16 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000038611029)
 *   and L123-16-1: two of three thresholds, "sur une base annuelle", two
 *   consecutive fiscal years.
 * The module calls the Catala rule of @kledg/law (companySize).
 */

import { describe, expect, it } from 'vitest'
import { annualRevenueCents, categoryOfYear, fiscalYearMonths, proposeCategory, sizeThresholdsFor, type YearSize } from '../size'

const SIZE_THRESHOLDS = {
  micro: { totalAssetsCents: 45_000_000, revenueCents: 90_000_000, employees: 10 },
  small: { totalAssetsCents: 750_000_000, revenueCents: 1_500_000_000, employees: 50 },
  medium: { totalAssetsCents: 2_500_000_000, revenueCents: 5_000_000_000, employees: 250 },
}
const SIZE_THRESHOLDS_2020 = {
  micro: { totalAssetsCents: 35_000_000, revenueCents: 70_000_000, employees: 10 },
  small: { totalAssetsCents: 600_000_000, revenueCents: 1_200_000_000, employees: 50 },
  medium: { totalAssetsCents: 2_000_000_000, revenueCents: 4_000_000_000, employees: 250 },
}

const year = (assets: number, revenue: number, employees: number | null) => ({ totalAssetsCents: assets * 100, revenueCents: revenue * 100, employees })

describe('size categories (D123-200)', () => {
  it('uses the thresholds of décret n° 2024-152', () => {
    expect(sizeThresholdsFor('2026-01-01')).toEqual(SIZE_THRESHOLDS)
  })

  it('stays in a category while at most one threshold is exceeded', () => {
    expect(categoryOfYear(year(450_000, 900_000, 10))).toBe('micro')
    expect(categoryOfYear(year(600_000, 800_000, 5))).toBe('micro')
    expect(categoryOfYear(year(600_000, 950_000, 5))).toBe('small')
    expect(categoryOfYear(year(8_000_000, 16_000_000, 40))).toBe('medium')
    expect(categoryOfYear(year(30_000_000, 60_000_000, 300))).toBe('large')
  })

  it('counts an unknown headcount as exceeded (cautious)', () => {
    expect(categoryOfYear(year(100_000, 200_000, null))).toBe('micro')
    expect(categoryOfYear(year(600_000, 200_000, null))).toBe('small')
  })

  it('keeps the previous category until the change holds two consecutive years (L123-16 al. 5, D230-1)', () => {
    const micro = year(100_000, 200_000, 3)
    const small = year(600_000, 950_000, 20)
    const medium = year(8_000_000, 16_000_000, 60)
    expect(proposeCategory(micro, micro)).toEqual({ category: 'micro', certain: true, notice: null })
    // Growing: small in N-1, medium in N for the first time, stays small
    expect(proposeCategory(medium, small)).toEqual({ category: 'small', certain: false, notice: null })
    expect(proposeCategory(small, micro)).toEqual({ category: 'micro', certain: false, notice: null })
    // Shrinking: medium in N-1, small in N for the first time, stays medium
    expect(proposeCategory(small, medium)).toEqual({ category: 'medium', certain: false, notice: null })
    // Two consecutive years over the thresholds: the new category, certain
    expect(proposeCategory(medium, medium)).toEqual({ category: 'medium', certain: true, notice: null })
    expect(proposeCategory(micro, null)).toEqual({ category: 'micro', certain: false, notice: null })
  })

  it('takes the thresholds of décret n° 2020-101 for a fiscal year opened before 1 January 2024 (GAPS 3, 60)', () => {
    expect(sizeThresholdsFor('2020-02-09')).toEqual(SIZE_THRESHOLDS_2020)
    expect(sizeThresholdsFor('2023-12-31')).toEqual(SIZE_THRESHOLDS_2020)
    expect(sizeThresholdsFor('2024-01-01')).toEqual(SIZE_THRESHOLDS)
    expect(sizeThresholdsFor(null)).toEqual(SIZE_THRESHOLDS)
    // 400 000 € of assets and 800 000 € of revenue: micro with the 2024 thresholds, small with those of 2020
    const y = year(400_000, 800_000, 5)
    expect(categoryOfYear(y, '2024-01-01')).toBe('micro')
    expect(categoryOfYear(y, '2023-07-01')).toBe('small')
    expect(proposeCategory(y, y, '2023-01-01')).toEqual({ category: 'small', certain: true, notice: null })
    expect(proposeCategory(y, y, '2025-01-01')).toEqual({ category: 'micro', certain: true, notice: null })
    // Above 2^31 cents: 21 000 000 € of assets and 41 000 000 € of revenue are large in 2023, medium in 2024
    const big = year(21_000_000, 41_000_000, 100)
    expect(big.revenueCents).toBeGreaterThan(2 ** 31)
    expect(categoryOfYear(big, '2023-01-01')).toBe('large')
    expect(categoryOfYear(big, '2024-01-01')).toBe('medium')
  })

  it('brings the revenue of a fiscal year that does not last twelve months to twelve months (L123-16, GAPS 4)', () => {
    expect(fiscalYearMonths('2025-01-01', '2025-12-31')).toBe(12)
    expect(fiscalYearMonths('2024-03-01', '2025-02-28')).toBe(12)
    expect(fiscalYearMonths('2025-07-01', '2026-12-31')).toBe(18)
    expect(fiscalYearMonths('2025-07-01', '2025-12-31')).toBe(6)
    expect(fiscalYearMonths('2025-03-15', '2025-12-31')).toBe(10)
    expect(fiscalYearMonths('2025-12-20', '2025-12-31')).toBe(1)
    // 600 000 € in six months are 1 200 000 € a year: over the micro revenue threshold, and so is the balance sheet
    const short: YearSize = { ...year(500_000, 600_000, 3), months: 6 }
    expect(annualRevenueCents(short, '2025-07-01')).toBe(120_000_000)
    expect(categoryOfYear(short, '2025-07-01')).toBe('small')
    expect(categoryOfYear({ ...short, months: 12 }, '2025-07-01')).toBe('micro')
    // 1 200 000 € in eighteen months are 800 000 € a year
    const long: YearSize = { ...year(500_000, 1_200_000, 3), months: 18 }
    expect(annualRevenueCents(long, '2025-07-01')).toBe(80_000_000)
    expect(categoryOfYear(long, '2025-07-01')).toBe('micro')
    // The balance sheet total and the headcount are not prorated
    expect(categoryOfYear({ ...year(500_000, 100_000, 11), months: 6 }, '2025-07-01')).toBe('small')
  })

  it('judges a fiscal year opened before 9 February 2020 with the thresholds of décret n° 2020-101, and says so', () => {
    const y = year(400_000, 800_000, 5)
    const proposal = proposeCategory(y, y, '2019-01-01')
    expect(proposal).toMatchObject({ category: 'small', certain: false })
    expect(proposal.notice).toContain('9\u00a0février 2020')
    expect(categoryOfYear(y, '2019-01-01')).toBe('small')
  })

  it('brings above 2^31 cents of revenue to twelve months', () => {
    const big: YearSize = { ...year(21_000_000, 61_500_000, 100), months: 18 }
    expect(annualRevenueCents(big, '2024-01-01')).toBe(4_100_000_000)
    expect(categoryOfYear(big, '2024-01-01')).toBe('medium')
  })
})
