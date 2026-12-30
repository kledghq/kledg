/**
 * The reference fiscal year of the e-invoicing category brought to twelve
 * months by Decret_2008_1354_3.categorieDeLExercice (décret n° 2008-1354,
 * art. 2): a 22-month first year, a short one, and the same month count as
 * Kledg's former rule (lib/approval/size.ts fiscalYearMonths).
 */

import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ prisma: { $extends: () => ({}) } }))

import { annualFigures } from '../load-e-invoicing.service'
import { fiscalYearMonths } from '@/lib/approval/size'

describe('annualFigures', () => {
  it('brings a 22-month first year to twelve months', () => {
    // A SASU created on 15 March 2024, first year closed on 31 December 2025: 300 000 € of revenue
    expect(annualFigures({ start: '2024-03-15', end: '2025-12-31', revenueCents: 30_000_000, totalAssetsCents: 8_000_000, employees: 2 })).toEqual({ months: 22, revenueCents: 16_363_636 })
  })

  it('keeps a civil year and brings a six-month year up, whatever the headcount', () => {
    expect(annualFigures({ start: '2025-01-01', end: '2025-12-31', revenueCents: 100_000_000, totalAssetsCents: 0, employees: null })).toEqual({ months: 12, revenueCents: 100_000_000 })
    expect(annualFigures({ start: '2025-01-01', end: '2025-06-30', revenueCents: 3_000_000_000, totalAssetsCents: 4_500_000_000, employees: 100 })).toEqual({ months: 6, revenueCents: 6_000_000_000 })
  })

  it('counts the months as Kledg did before', () => {
    const years = [['2025-01-01', '2025-12-31'], ['2025-07-01', '2026-12-31'], ['2025-03-15', '2025-12-31'], ['2025-03-16', '2025-12-31'], ['2025-12-20', '2025-12-31'], ['2024-02-29', '2025-02-27']]
    for (const [start, end] of years) {
      const months = fiscalYearMonths(start, end)
      expect(annualFigures({ start, end, revenueCents: 1_200_000, totalAssetsCents: 0, employees: 0 })).toEqual({ months, revenueCents: Math.round((1_200_000 * 12) / months) })
    }
  })
})
