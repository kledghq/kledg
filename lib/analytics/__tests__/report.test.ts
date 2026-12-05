/**
 * Analytic result of an axis (#197, docs/analytique.md): produits are class
 * 7, charges class 6 (PCG 2026 art. 1131-1), and what no tag received is
 * its own row, so the total is the result of the compte de résultat.
 */
import { describe, expect, it } from 'vitest'
import { buildAnalyticResult } from '../report'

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
