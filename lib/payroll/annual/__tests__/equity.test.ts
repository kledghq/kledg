/**
 * The capitaux propres of the special participation reserve read on the
 * books by Travail_d3324_4.capitauxPropres (C. trav. art. D3324-4): the
 * accounts it takes, a capital increase during the year weighted by days,
 * the quarter-end current accounts of a partnership. Fictitious figures.
 */

import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ prisma: { $extends: () => ({}) } }))

import { participationEquity, quarterEndMonths, type EquityFacts } from '../annual.service'

const credit = (code: string, cents: number) => ({ code, debitCents: 0, creditCents: cents })
const facts = (over: Partial<EquityFacts>): EquityFacts => ({ startDate: '2025-01-01', endDate: '2025-12-31', accounts: [], legalType: 'SASU', capitalChanges: [], currentAccountsCents: [], ...over })

describe('participationEquity', () => {
  it('takes capital, premiums, reserves, report à nouveau and provisions réglementées, not the result nor the subsidies', () => {
    const accounts = [credit('101300', 100_000), credit('104100', 50_000), credit('106100', 10_000), credit('105000', 3_000), credit('110000', 2_000_000), credit('145000', 500_000), credit('120000', 900_000), credit('131000', 70_000), { code: '109000', debitCents: 40_000, creditCents: 0 }]
    expect(participationEquity(facts({ accounts }))).toBe(100_000 + 50_000 + 10_000 + 3_000 + 2_000_000 + 500_000)
  })

  it('weights a capital increase of the year by days', () => {
    // 10 000 € of capital brought to 40 000 € with 10 000 € of premium on 2 July 2025: 182 days at 10 000 €, 183 at 50 000 €, over 365
    const accounts = [credit('101300', 4_000_000), credit('104100', 1_000_000)]
    const capitalChanges = [{ effectiveOn: '2025-07-02', capitalBeforeCents: 1_000_000, premiumCents: 1_000_000 }]
    expect(participationEquity(facts({ accounts, capitalChanges }))).toBe(498_630 + 2_506_849)
    // A change outside the year is ignored
    expect(participationEquity(facts({ accounts, capitalChanges: [{ ...capitalChanges[0], effectiveOn: '2024-07-02' }] }))).toBe(5_000_000)
  })

  it('adds the average of the quarter-end current accounts of a partnership only', () => {
    const accounts = [credit('101300', 5_000_000), credit('106100', 5_000_000), credit('455000', 4_000_000)]
    const currentAccountsCents = [1_000_000, 2_000_000, -600_000, 4_000_000]
    expect(participationEquity(facts({ accounts, legalType: 'SNC', currentAccountsCents }))).toBe(10_000_000 + 1_600_000)
    expect(participationEquity(facts({ accounts, legalType: 'SAS', currentAccountsCents }))).toBe(10_000_000)
  })

  it('counts the exploitant account as capital of a sole proprietor', () => {
    const accounts = [credit('108000', 2_000_000), credit('110000', 100_000)]
    expect(participationEquity(facts({ accounts, legalType: 'EI' }))).toBe(2_100_000)
    expect(participationEquity(facts({ accounts, legalType: 'SASU' }))).toBe(100_000)
  })
})

describe('quarterEndMonths', () => {
  it('gives the civil quarters wholly in the fiscal year', () => {
    expect(quarterEndMonths('2025-01-01', '2025-12-31')).toEqual(['2025-03', '2025-06', '2025-09', '2025-12'])
    expect(quarterEndMonths('2024-03-15', '2025-06-30')).toEqual(['2024-06', '2024-09', '2024-12', '2025-03', '2025-06'])
  })
})
