/**
 * The results of the income statement read from the tables of @kledg/law
 * (F2050_<millésime>_2052, F2050_2025_2053.renvois, F2050_2026_2053.renvois, F2050_2025_2053.beneficeOuPerte, F2033_<millésime>_2033_b,
 * millésime of the closing): 2052-SD GG = FR - GF, GW = GG + GH - GI + GV;
 * 2053-SD HI = HD - HH, HN = HL - HM; 2033-B-SD 270 = 232 - 264 and 310
 * (notices 2032-NOT-SD and 2033-NOT-SD 2026). Amounts in cents, not rounded
 * to the euro.
 */

import { describe, expect, it } from 'vitest'
import { formResults, resultBoxes } from '../result-forms'

const CLOSING = '2025-12-31'

describe('results of 2052-SD, 2053-SD and 2033-B-SD on a model', () => {
  it('sums the boxes the tables take, in cents', () => {
    const held = new Map([['FA', 1_000_001], ['FS', 300_000], ['GE', 200_000], ['GJ', 5_000], ['GT', 2_000], ['HD', 7_000], ['HH', 1_000], ['HK', 100_000]])
    const { millesime, results } = formResults(held, CLOSING)
    expect(millesime).toBe(2026)
    expect(Object.fromEntries([...results].filter(([k]) => ['FR', 'GF', 'GG', 'GV', 'GW', 'HI', 'HL', 'HM', 'HN'].includes(k)))).toEqual({
      FR: 1_000_001, GF: 500_000, GG: 500_001, GV: 3_000, GW: 503_001, HI: 6_000, HL: 1_012_001, HM: 603_000, HN: 409_001,
    })
  })

  it('takes a total the model holds on its own line in place of its boxes', () => {
    // FR and GF held as totals (a model that does not detail the 2052 boxes), GT detailed
    const { results } = formResults(new Map([['FR', 900_000], ['GF', 400_000], ['GT', 10_000]]), CLOSING)
    expect(results.get('GG')).toBe(500_000)
    expect(results.get('GW')).toBe(490_000)
    expect(results.get('HN')).toBe(490_000)
    // A result with none of its boxes in the model is not shown
    expect(results.has('270')).toBe(false)
  })

  it('reads 2033-B-SD on the simplified model', () => {
    const { results } = formResults(new Map([['210', 1_000_000], ['234', 250_050], ['280', 1_000], ['294', 500], ['306', 10_000]]), CLOSING)
    expect(results.get('232')).toBe(1_000_000)
    expect(results.get('264')).toBe(250_050)
    expect(results.get('270')).toBe(749_950)
    expect(results.get('310')).toBe(740_450)
  })

  it('lists the results the tables compute, for the nearest millésime held', () => {
    expect([...resultBoxes('2030-06-30')]).toEqual(expect.arrayContaining(['GG', 'GW', 'HI', 'HN', '270', '310']))
  })
})
