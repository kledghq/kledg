import { describe, expect, it } from 'vitest'
import { interestLimitsOf } from '../partner-interest'
import { durationOf } from '../rules'

describe('interest limits of a fiscal year that is not a whole number of months (CGI art. 212 bis)', () => {
  it.each([
    { opening: '2025-11-20', closing: '2026-12-31', months: 13 },
    { opening: '2026-03-10', closing: '2026-12-31', months: 10 },
    { opening: '2026-12-20', closing: '2026-12-31', months: 1 },
  ])('counts $months months from $opening to $closing', ({ opening, closing, months }) => {
    const duration = durationOf(opening, closing)
    expect(duration.months).toBeNull()
    const amounts = { closing, financialChargesCents: 100_000, financialIncomeCents: 0 }
    const limits = interestLimitsOf({ ...amounts, duration }, 0, null)
    expect(limits).not.toBeNull()
    expect(limits).toEqual(interestLimitsOf({ ...amounts, duration: { months, days: duration.days } }, 0, null))
  })
})
