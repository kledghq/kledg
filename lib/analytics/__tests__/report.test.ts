/**
 * Analytic result of an axis (#197, docs/analytique.md): produits are class
 * 7, charges class 6 (PCG 2026 art. 1131-1), and what no tag received is
 * its own row, so the total is the result of the compte de résultat.
 */
import { describe, expect, it } from 'vitest'
import { buildAnalyticComparison, buildAnalyticMonthly, buildAnalyticResult, monthLabel, monthsBetween, sameDayPreviousYear } from '../report'

const accounts = [
  { accountId: 'sales', code: '706000', label: 'Prestations de services', totalCents: -100_000 },
  { accountId: 'rent', code: '613200', label: 'Locations immobilières', totalCents: 30_000 },
  { accountId: 'supplies', code: '606400', label: 'Fournitures administratives', totalCents: 10_000 },
  { accountId: 'bank', code: '512000', label: 'Banque', totalCents: 60_000 },
]
const tags = [
  { id: 'north', name: 'Nord', archived: false },
  { id: 'south', name: 'Sud', archived: false },
  { id: 'old', name: 'Ancien', archived: true },
]

describe('buildAnalyticResult', () => {
  it('gives each tag its shares and the rest to the row without tag', () => {
    const result = buildAnalyticResult({
      accounts,
      tags,
      unallocatedLabel: 'Sans étiquette (Région)',
      allocations: [
        { tagId: 'north', accountId: 'sales', cents: -60_000 },
        { tagId: 'south', accountId: 'sales', cents: -40_000 },
        { tagId: 'north', accountId: 'rent', cents: 15_000 },
        { tagId: 'south', accountId: 'rent', cents: 15_000 },
      ],
    })
    expect(result.rows.map((r) => [r.name, r.produitsCents, r.chargesCents, r.resultatCents])).toEqual([
      ['Nord', 60_000, 15_000, 45_000],
      ['Sud', 40_000, 15_000, 25_000],
      ['Sans étiquette (Région)', 0, 10_000, -10_000],
    ])
    expect(result.totals).toEqual({ produitsCents: 100_000, chargesCents: 40_000, resultatCents: 60_000 })
    expect(result.rows[0].accounts).toEqual([
      { code: '613200', label: 'Locations immobilières', side: 'charges', amountCents: 15_000 },
      { code: '706000', label: 'Prestations de services', side: 'produits', amountCents: 60_000 },
    ])
  })

  it('totals the result of the period whatever is tagged', () => {
    const result = buildAnalyticResult({ accounts, tags, unallocatedLabel: 'Sans étiquette', allocations: [] })
    expect(result.totals.resultatCents).toBe(60_000)
    expect(result.rows.find((r) => r.tagId === null)?.accounts.map((a) => a.code)).toEqual(['606400', '613200', '706000'])
  })

  it('shows an active tag at zero and leaves out an archived one with nothing', () => {
    const result = buildAnalyticResult({ accounts, tags, unallocatedLabel: 'Sans étiquette', allocations: [] })
    expect(result.rows.map((r) => r.name)).toEqual(['Nord', 'Sud', 'Sans étiquette'])
  })

  it('keeps an archived tag that has amounts in the period', () => {
    const result = buildAnalyticResult({ accounts, tags, unallocatedLabel: 'Sans étiquette', allocations: [{ tagId: 'old', accountId: 'supplies', cents: 10_000 }] })
    expect(result.rows.find((r) => r.tagId === 'old')).toMatchObject({ archived: true, chargesCents: 10_000 })
  })

  it('ignores balance sheet accounts and allocations on them', () => {
    const result = buildAnalyticResult({ accounts, tags, unallocatedLabel: 'Sans étiquette', allocations: [{ tagId: 'north', accountId: 'bank', cents: 60_000 }] })
    expect(result.rows.find((r) => r.tagId === 'north')?.accounts).toEqual([])
    expect(result.rows.flatMap((r) => r.accounts).some((a) => a.code === '512000')).toBe(false)
  })

  it('counts a credited charge (an avoir) as a negative charge', () => {
    const result = buildAnalyticResult({
      accounts: [{ accountId: 'rent', code: '613200', label: 'Locations', totalCents: -5_000 }],
      tags: [],
      unallocatedLabel: 'Sans étiquette',
      allocations: [],
    })
    expect(result.totals).toEqual({ produitsCents: 0, chargesCents: -5_000, resultatCents: 5_000 })
  })
})

const result = (allocations: Array<{ tagId: string; accountId: string; cents: number }>, totals: Record<string, number>) =>
  buildAnalyticResult({
    accounts: accounts.map((a) => ({ ...a, totalCents: totals[a.accountId] ?? 0 })),
    tags,
    unallocatedLabel: 'Sans étiquette (Région)',
    allocations,
  })

describe('buildAnalyticMonthly', () => {
  it('gives the result of each tag per month, the months adding up to the period', () => {
    const march = result([{ tagId: 'north', accountId: 'sales', cents: -60_000 }], { sales: -100_000 })
    const april = result([{ tagId: 'north', accountId: 'rent', cents: 15_000 }], { rent: 30_000 })
    const period = result(
      [
        { tagId: 'north', accountId: 'sales', cents: -60_000 },
        { tagId: 'north', accountId: 'rent', cents: 15_000 },
      ],
      { sales: -100_000, rent: 30_000 },
    )
    const monthly = buildAnalyticMonthly(period, [
      { month: '2026-03', result: march },
      { month: '2026-04', result: april },
    ])
    expect(monthly.months).toEqual(['2026-03', '2026-04'])
    expect(monthly.rows.map((r) => [r.name, r.monthsCents, r.resultatCents])).toEqual([
      ['Nord', [60_000, -15_000], 45_000],
      ['Sud', [0, 0], 0],
      ['Sans étiquette (Région)', [40_000, -15_000], 25_000],
    ])
    expect(monthly.rows.map((r) => r.resultatCents)).toEqual(period.rows.map((r) => r.resultatCents))
    expect(monthly.totals).toEqual({ monthsCents: [100_000, -30_000], resultatCents: period.totals.resultatCents })
  })

  it('adds an archived tag whose months cancel out over the period', () => {
    const march = result([{ tagId: 'old', accountId: 'rent', cents: 1_000 }], { rent: 1_000 })
    const april = result([{ tagId: 'old', accountId: 'rent', cents: -1_000 }], { rent: -1_000 })
    const monthly = buildAnalyticMonthly(result([], {}), [
      { month: '2026-03', result: march },
      { month: '2026-04', result: april },
    ])
    expect(monthly.rows.map((r) => [r.name, r.monthsCents])).toEqual([
      ['Ancien', [-1_000, 1_000]],
      ['Nord', [0, 0]],
      ['Sud', [0, 0]],
    ])
  })
})

describe('buildAnalyticComparison', () => {
  it('matches the tags of both years and gives the variation of the result', () => {
    const current = result([{ tagId: 'north', accountId: 'sales', cents: -60_000 }], { sales: -100_000 })
    const previous = result([{ tagId: 'old', accountId: 'rent', cents: 5_000 }], { rent: 5_000 })
    const comparison = buildAnalyticComparison(current, previous)
    expect(comparison.rows.map((r) => [r.name, r.current.resultatCents, r.previous.resultatCents, r.variationCents])).toEqual([
      ['Ancien', 0, -5_000, 5_000],
      ['Nord', 60_000, 0, 60_000],
      ['Sud', 0, 0, 0],
      ['Sans étiquette (Région)', 40_000, 0, 40_000],
    ])
    expect(comparison.totals).toEqual({
      current: { produitsCents: 100_000, chargesCents: 0, resultatCents: 100_000 },
      previous: { produitsCents: 0, chargesCents: 5_000, resultatCents: -5_000 },
      variationCents: 105_000,
    })
  })
})

describe('months and days', () => {
  it('lists the months of a period, across a year end', () => {
    expect(monthsBetween('2025-10-15', '2026-02-01')).toEqual(['2025-10', '2025-11', '2025-12', '2026-01', '2026-02'])
    expect(monthsBetween('2026-03-01', '2026-03-31')).toEqual(['2026-03'])
  })

  it('names a month in French and shifts a day one year back', () => {
    expect(monthLabel('2026-02')).toBe('févr. 2026')
    expect(sameDayPreviousYear('2026-03-15')).toBe('2025-03-15')
    expect(sameDayPreviousYear('2028-02-29')).toBe('2027-02-28')
    expect(sameDayPreviousYear('2029-02-28')).toBe('2028-02-28')
  })
})
