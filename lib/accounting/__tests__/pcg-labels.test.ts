/**
 * The list of accounts read for the fiscal year (lib/accounting/pcg-labels.ts):
 * @kledg/law says which list holds on its first day, PCG art. 1121-1 for
 * fiscal years opened from 1 January 2025 (règlement ANC n° 2022-06, art.
 * 27), art. 932-1 before.
 */

import { describe, expect, it } from 'vitest'
import { currentChartDay, isListedOn, listedAccount } from '@/lib/accounting/pcg-labels'

describe('listedAccount and isListedOn by fiscal year', () => {
  it('reads 757 from the list of art. 1121-1 and 775 from the list of art. 932-1', () => {
    expect(isListedOn('757', '2026-01-01')).toBe(true)
    expect(isListedOn('775', '2026-01-01')).toBe(false)
    expect(isListedOn('775', '2024-01-01')).toBe(true)
    expect(isListedOn('757', '2024-01-01')).toBe(false)
    expect(listedAccount('775', '2024-01-01').code).toBe('775')
    expect(() => listedAccount('775', '2026-01-01')).toThrow(/1121-1/)
  })

  it('holds no list before 2019', () => {
    expect(isListedOn('706', '2018-01-01')).toBe(false)
    expect(() => listedAccount('706', '2018-01-01')).toThrow()
  })

  it('reads a chart without a fiscal year on the day in France', () => {
    expect(currentChartDay(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01')
    expect(listedAccount('706').code).toBe('706')
  })
})
