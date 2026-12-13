/**
 * The cash of a company's key figures in the group views (figuresOf in
 * lib/group/read-member.ts): the 512 bank accounts and the 517 payment
 * provider balances (Stripe on 517100), not a receivable on Stripe in 467.
 */

import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ prisma: {} }))

import { figuresOf } from '../read-member'

const account = (code: string, debitCents: number, creditCents: number) => ({ code, label: code, debitCents, creditCents })

describe('key figures', () => {
  it('counts 512 and 517 as cash, not 467', () => {
    const figures = figuresOf('c1', { id: 'fy1', startDate: new Date('2026-01-01') }, [
      account('101000', 0, 130_000),
      account('512000', 100_000, 0),
      account('512100', 0, 5_000),
      account('517100', 30_000, 0),
      account('467100', 5_000, 0),
    ])
    expect(figures.tresorerieCents).toBe(125_000)
  })
})
