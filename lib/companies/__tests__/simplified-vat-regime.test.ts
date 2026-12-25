import { describe, expect, it } from 'vitest'
import { simplifiedVatRegimeAvailability } from '../simplified-vat-regime'

// Loi n° 2025-127, art. 38, VI (Loi_2025_127_38.entreeEnVigueur of @kledg/law): the réel simplifié of VAT ends
// on 31 December 2026, or at the closing of an exercice that includes that day.
describe('simplifiedVatRegimeAvailability', () => {
  it('offers the regime for a calendar exercice of 2026 and says when it ends', () => {
    const result = simplifiedVatRegimeAvailability({ start: '2026-01-01', asOf: '2026-12-13', exerciceEnd: '2026-12-31' })
    expect(result.offered).toBe(true)
    expect(result.lastDay).toBe('2026-12-31')
    expect(result.note).toContain('31 décembre 2026')
  })

  it('keeps it until the closing of a shifted exercice that includes 31 December 2026', () => {
    const result = simplifiedVatRegimeAvailability({ start: '2026-07-01', asOf: '2027-02-01', exerciceEnd: '2027-06-30' })
    expect(result.offered).toBe(true)
    expect(result.lastDay).toBe('2027-06-30')
  })

  it('refuses a period that starts after the end, with the reason', () => {
    const result = simplifiedVatRegimeAvailability({ start: '2027-01-01', asOf: '2026-12-13', exerciceEnd: '2027-12-31' })
    expect(result.offered).toBe(false)
    expect(result.note).toContain('1er janvier 2027')
    expect(result.note).toContain('Loi n° 2025-127')
  })

  it('refuses a calendar exercice once the regime is over', () => {
    const result = simplifiedVatRegimeAvailability({ start: '2026-01-01', asOf: '2027-02-01', exerciceEnd: '2026-12-31' })
    expect(result.offered).toBe(false)
  })

  it('sets no end before the law of 2025', () => {
    expect(simplifiedVatRegimeAvailability({ start: '2020-01-01' })).toEqual({ offered: true, lastDay: null, note: null })
  })
})
