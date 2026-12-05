/**
 * Rules of analytic allocations (#197, docs/analytique.md). Only class 6
 * and 7 lines are tagged: they are the charges and produits of the compte
 * de résultat (PCG 2026 art. 1131-1, classes of accounts).
 */
import { describe, expect, it } from 'vitest'
import { analyticSideOf, basisPointsOf, isAnalyticAccount, lineAmountCents, shareToPercent, sharesInCents, splitByBasisPoints } from '../allocations'

describe('isAnalyticAccount and analyticSideOf', () => {
  it('accepts class 6 and 7 accounts only', () => {
    expect(isAnalyticAccount('606400')).toBe(true)
    expect(isAnalyticAccount('706000')).toBe(true)
    expect(isAnalyticAccount('512000')).toBe(false)
    expect(isAnalyticAccount('401000')).toBe(false)
    expect(isAnalyticAccount('')).toBe(false)
  })

  it('puts class 6 in charges and class 7 in produits', () => {
    expect(analyticSideOf('613200')).toBe('charges')
    expect(analyticSideOf('701000')).toBe('produits')
    expect(analyticSideOf('445660')).toBeNull()
  })
})

describe('lineAmountCents', () => {
  it('is debit minus credit', () => {
    expect(lineAmountCents(12_000, 0)).toBe(12_000)
    expect(lineAmountCents(0, 5_000)).toBe(-5_000)
  })
})

describe('basisPointsOf', () => {
  it('reads two decimals at most', () => {
    expect(basisPointsOf(33.33)).toBe(3333)
    expect(basisPointsOf(100)).toBe(10_000)
    expect(basisPointsOf(12.345)).toBeNull()
    expect(basisPointsOf(Number.NaN)).toBeNull()
  })
})

describe('splitByBasisPoints', () => {
  it('rounds toward zero and puts the remainder on the last share', () => {
    expect(splitByBasisPoints(10_000, [3333, 3333, 3334])).toEqual([3333, 3333, 3334])
    expect(splitByBasisPoints(100, [3333, 3333, 3334])).toEqual([33, 33, 34])
    expect(splitByBasisPoints(-100, [3333, 3333, 3334])).toEqual([-33, -33, -34])
  })

  it('always adds up to the total', () => {
    for (const total of [1, 7, 999, 123_457, -88_801]) {
      const shares = splitByBasisPoints(total, [1250, 2500, 6250])
      expect(shares.reduce((a, b) => a + b, 0)).toBe(total)
    }
  })

  it('refuses percentages that do not add up to 100', () => {
    expect(() => splitByBasisPoints(100, [5000, 4000])).toThrow(RangeError)
  })
})

describe('shareToPercent', () => {
  it('gives the share of the line with two decimals', () => {
    expect(shareToPercent(3333, 10_000)).toBe(33.33)
    expect(shareToPercent(-2500, -10_000)).toBe(25)
    expect(shareToPercent(10, 0)).toBe(0)
  })
})

describe('sharesInCents', () => {
  it('splits a debit line in percent', () => {
    expect(sharesInCents(10_000, [{ tagId: 'a', percent: 60 }, { tagId: 'b', percent: 40 }])).toEqual({ cents: [6000, 4000] })
  })

  it('stores the shares of a credit line with its sign', () => {
    expect(sharesInCents(-10_000, [{ tagId: 'a', amountCents: 7000 }, { tagId: 'b', amountCents: 3000 }])).toEqual({ cents: [-7000, -3000] })
    expect(sharesInCents(-101, [{ tagId: 'a', percent: 50 }, { tagId: 'b', percent: 50 }])).toEqual({ cents: [-50, -51] })
  })

  it('takes no shares as no tag on the axis', () => {
    expect(sharesInCents(10_000, [])).toEqual({ cents: [] })
  })

  it('refuses amounts that are not the line', () => {
    expect(sharesInCents(10_000, [{ tagId: 'a', amountCents: 6000 }, { tagId: 'b', amountCents: 3000 }])).toMatchObject({ mismatch: true })
  })

  it('refuses percentages that are not 100', () => {
    expect(sharesInCents(10_000, [{ tagId: 'a', percent: 60 }, { tagId: 'b', percent: 30 }])).toHaveProperty('error')
  })

  it('refuses a mix of amounts and percentages, a tag twice, a zero line and a zero share', () => {
    expect(sharesInCents(10_000, [{ tagId: 'a', percent: 50 }, { tagId: 'b', amountCents: 5000 }])).toHaveProperty('error')
    expect(sharesInCents(10_000, [{ tagId: 'a', percent: 50 }, { tagId: 'a', percent: 50 }])).toHaveProperty('error')
    expect(sharesInCents(0, [{ tagId: 'a', percent: 100 }])).toHaveProperty('error')
    expect(sharesInCents(1, [{ tagId: 'a', percent: 50 }, { tagId: 'b', percent: 50 }])).toHaveProperty('error')
    expect(sharesInCents(10_000, [{ tagId: 'a', amountCents: -10_000 }])).toHaveProperty('error')
    expect(sharesInCents(10_000, [{ tagId: 'a', percent: 12.345 }, { tagId: 'b', percent: 87.655 }])).toHaveProperty('error')
  })
})
