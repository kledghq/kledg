import { describe, expect, it } from 'vitest'
import { fiscalYearInventoryNotice } from '../fiscal-year-duration'

describe('exercice length (C. com. art. L123-12, #139, GAPS 116)', () => {
  it('says nothing of an exercice of twelve months at most', () => {
    expect(fiscalYearInventoryNotice('2026-01-01', '2026-12-31')).toBeNull()
    expect(fiscalYearInventoryNotice('2026-03-14', '2026-12-31')).toBeNull()
  })

  it('asks for an interim inventory past twelve months, with no cap on the length', () => {
    expect(fiscalYearInventoryNotice('2025-07-01', '2026-12-31')).toMatch(/au plus tard le 30\/06\/2026/)
    expect(fiscalYearInventoryNotice('2025-01-01', '2027-01-01')).toMatch(/inventaire/)
    expect(fiscalYearInventoryNotice('2022-01-01', '2026-12-31')).toMatch(/31\/12\/2022/)
  })
})

describe('numbering: the opening entry carries number 1 (LPF art. A47 A-1, VII 3°, GAPS 117)', async () => {
  const { openingNumbering } = await import('../services/generate-next-entry-number.service')
  it('keeps 1 for the opening entry while the previous year is open', () => {
    expect(openingNumbering({ max: 0, firstFree: true, openingExpected: true, opening: false })).toBe(2)
    expect(openingNumbering({ max: 5, firstFree: true, openingExpected: true, opening: true })).toBe(1)
    expect(openingNumbering({ max: 0, firstFree: true, openingExpected: true, opening: true })).toBe(1)
  })
  it('numbers one more than the largest otherwise', () => {
    expect(openingNumbering({ max: 0, firstFree: true, openingExpected: false, opening: false })).toBe(1)
    expect(openingNumbering({ max: 5, firstFree: false, openingExpected: true, opening: true })).toBe(6)
    expect(openingNumbering({ max: 5, firstFree: false, openingExpected: false, opening: false })).toBe(6)
  })
})
