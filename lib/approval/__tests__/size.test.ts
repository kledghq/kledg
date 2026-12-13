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
 * The module keeps its figures local (the approval form imports it); they
 * are compared here with the Catala rule of @kledg/law (companySize).
 */

import { describe, expect, it } from 'vitest'
import { companySize } from '@kledg/law'
import { annualRevenueCents, categoryOfYear, fiscalYearMonths, proposeCategory, SIZE_THRESHOLDS, SIZE_THRESHOLDS_2020, sizeThresholdsFor, type YearSize } from '../size'

const year = (assets: number, revenue: number, employees: number | null) => ({ totalAssetsCents: assets * 100, revenueCents: revenue * 100, employees })

describe('size categories (D123-200)', () => {
  it('uses the thresholds of décret n° 2024-152', () => {
    expect(SIZE_THRESHOLDS.micro).toEqual({ totalAssetsCents: 45_000_000, revenueCents: 90_000_000, employees: 10 })
    expect(SIZE_THRESHOLDS.small).toEqual({ totalAssetsCents: 750_000_000, revenueCents: 1_500_000_000, employees: 50 })
    expect(SIZE_THRESHOLDS.medium).toEqual({ totalAssetsCents: 2_500_000_000, revenueCents: 5_000_000_000, employees: 250 })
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
    expect(proposeCategory(micro, micro)).toEqual({ category: 'micro', certain: true })
    // Growing: small in N-1, medium in N for the first time, stays small
    expect(proposeCategory(medium, small)).toEqual({ category: 'small', certain: false })
    expect(proposeCategory(small, micro)).toEqual({ category: 'micro', certain: false })
    // Shrinking: medium in N-1, small in N for the first time, stays medium
    expect(proposeCategory(small, medium)).toEqual({ category: 'medium', certain: false })
    // Two consecutive years over the thresholds: the new category, certain
    expect(proposeCategory(medium, medium)).toEqual({ category: 'medium', certain: true })
    expect(proposeCategory(micro, null)).toEqual({ category: 'micro', certain: false })
  })

  it('takes the thresholds of décret n° 2020-101 for a fiscal year opened before 1 January 2024 (GAPS 3, 60)', () => {
    expect(SIZE_THRESHOLDS_2020.micro).toEqual({ totalAssetsCents: 35_000_000, revenueCents: 70_000_000, employees: 10 })
    expect(SIZE_THRESHOLDS_2020.small).toEqual({ totalAssetsCents: 600_000_000, revenueCents: 1_200_000_000, employees: 50 })
    expect(SIZE_THRESHOLDS_2020.medium).toEqual({ totalAssetsCents: 2_000_000_000, revenueCents: 4_000_000_000, employees: 250 })
    expect(sizeThresholdsFor('2023-12-31')).toBe(SIZE_THRESHOLDS_2020)
    expect(sizeThresholdsFor('2024-01-01')).toBe(SIZE_THRESHOLDS)
    expect(sizeThresholdsFor(null)).toBe(SIZE_THRESHOLDS)
    // 400 000 € of assets and 800 000 € of revenue: micro with the 2024 thresholds, small with those of 2020
    const y = year(400_000, 800_000, 5)
    expect(categoryOfYear(y, '2024-01-01')).toBe('micro')
    expect(categoryOfYear(y, '2023-07-01')).toBe('small')
    expect(proposeCategory(y, y, '2023-01-01')).toEqual({ category: 'small', certain: true })
    expect(proposeCategory(y, y, '2025-01-01')).toEqual({ category: 'micro', certain: true })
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
    expect(annualRevenueCents(short)).toBe(120_000_000)
    expect(categoryOfYear(short, '2025-07-01')).toBe('small')
    expect(categoryOfYear({ ...short, months: 12 }, '2025-07-01')).toBe('micro')
    // 1 200 000 € in eighteen months are 800 000 € a year
    const long: YearSize = { ...year(500_000, 1_200_000, 3), months: 18 }
    expect(annualRevenueCents(long)).toBe(80_000_000)
    expect(categoryOfYear(long, '2025-07-01')).toBe('micro')
    // The balance sheet total and the headcount are not prorated
    expect(categoryOfYear({ ...year(500_000, 100_000, 11), months: 6 }, '2025-07-01')).toBe('small')
  })

  it('holds the thresholds and gives the categories of the Catala rule of @kledg/law (companySize)', () => {
    for (const openedOn of ['2020-02-09', '2023-12-31', '2024-01-01', '2026-01-01']) {
      const law = companySize({ asOf: openedOn, year: year(1, 1, 1), previousYear: null })
      if (!law.applicable) throw new Error(`no rule on ${openedOn}`)
      expect(sizeThresholdsFor(openedOn), openedOn).toEqual(law.thresholds)
    }
    const assets = [100_000, 350_000, 350_001, 450_000, 450_001, 6_000_000, 6_000_001, 7_500_001, 20_000_001, 25_000_001]
    const revenues = [200_000, 700_000, 700_001, 900_001, 12_000_001, 15_000_001, 40_000_001, 50_000_001]
    const staff = [null, 10, 11, 50, 51, 250, 251]
    const lengths = [6, 7, 12, 18]
    let compared = 0
    for (const openedOn of ['2023-01-01', '2024-01-01']) {
      for (const a of assets) {
        for (const r of revenues) {
          for (const e of staff) {
            for (const months of lengths) {
              const current: YearSize = { ...year(a, r, e), months }
              const previous: YearSize = { ...year(assets[(compared * 7) % assets.length], revenues[(compared * 3) % revenues.length], e), months: 12 }
              const law = companySize({ asOf: openedOn, year: current, previousYear: previous })
              if (!law.applicable) throw new Error('no rule')
              const label = `${openedOn} ${a} ${r} ${e} ${months}`
              expect(annualRevenueCents(current), label).toBe(law.annualRevenueCents)
              expect(categoryOfYear(current, openedOn), label).toBe(law.categoryOfYear)
              expect(proposeCategory(current, previous, openedOn).category, label).toBe(law.category)
              compared++
            }
          }
        }
      }
    }
    expect(compared).toBe(2 * assets.length * revenues.length * staff.length * lengths.length)
  })
})
