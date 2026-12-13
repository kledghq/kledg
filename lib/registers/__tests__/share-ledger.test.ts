/**
 * The register of registered shares as plain values (share-ledger.ts):
 * holdings at a day, the checks of a new movement (chronological register,
 * C. com. R228-8; accounts of each kind; free unpledged shares, CMF
 * L211-20) and the percentages of the capital table. Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { accountsOf, exceeds, holdingsAt, movementError, openPledge, percentagesOf, shareBp, totalShares, type LedgerMovement } from '../share-ledger'

const m = (n: number, date: string, kind: LedgerMovement['kind'], fromId: string | null, toId: string | null, shares: number, releasesId: string | null = null): LedgerMovement => ({
  id: `m${n}`,
  number: n,
  date,
  kind,
  fromId,
  toId,
  shares,
  releasesId,
})

// Claire subscribes 1 000 shares at the incorporation, sells 300 to Bob, pledges 200
const LEDGER = [m(1, '2024-03-01', 'subscription', null, 'claire', 1000), m(2, '2025-06-10', 'transfer', 'claire', 'bob', 300), m(3, '2025-09-01', 'pledge', 'claire', null, 200)]

describe('holdingsAt', () => {
  it('reads the accounts at a day: ownership passes at the inscription', () => {
    expect(holdingsAt(LEDGER, '2025-06-09').get('claire')).toEqual({ shares: 1000, pledged: 0 })
    expect(holdingsAt(LEDGER, '2025-06-10').get('bob')).toEqual({ shares: 300, pledged: 0 })
    const all = holdingsAt(LEDGER)
    expect(all.get('claire')).toEqual({ shares: 700, pledged: 200 })
    expect(totalShares(all)).toBe(1000)
  })

  it('keeps a pledge on its holder until its release', () => {
    const released = [...LEDGER, m(4, '2025-10-01', 'pledge-release', 'claire', null, 50, 'm3')]
    expect(openPledge(released, 'm3')).toBe(150)
    expect(holdingsAt(released).get('claire')).toEqual({ shares: 700, pledged: 150 })
  })
})

describe('movementError', () => {
  const next = { date: '2025-12-01', kind: 'transfer' as const, fromId: 'claire', toId: 'bob', shares: 100, releasesId: null }

  it('accepts a movement after the last one, within the free shares', () => {
    expect(movementError(LEDGER, next)).toBeNull()
  })

  it('refuses a movement dated before the last inscription', () => {
    expect(movementError(LEDGER, { ...next, date: '2025-08-31' })).toMatch(/chronologique/)
  })

  it('refuses giving pledged shares, or more than the account holds', () => {
    expect(movementError(LEDGER, { ...next, shares: 600 })).toMatch(/500 action\(s\) libre\(s\)/)
    expect(movementError(LEDGER, { ...next, fromId: 'bob', toId: 'claire', shares: 301 })).toMatch(/que 300 action\(s\) inscrite/)
  })

  it('checks the accounts of each kind', () => {
    expect(accountsOf('subscription')).toEqual({ from: false, to: true })
    expect(accountsOf('cancellation')).toEqual({ from: true, to: false })
    expect(movementError(LEDGER, { ...next, kind: 'subscription' })).toMatch(/ne débite aucun compte/)
    expect(movementError(LEDGER, { ...next, toId: null })).toMatch(/compte crédité/)
    expect(movementError(LEDGER, { ...next, toId: 'claire' })).toMatch(/différents/)
  })

  it('starts an empty register with a subscription or the opening', () => {
    expect(movementError([], { ...next, date: '2024-01-01' })).toMatch(/Le registre est vide/)
    expect(movementError([], { date: '2024-01-01', kind: 'subscription', fromId: null, toId: 'claire', shares: 10, releasesId: null })).toBeNull()
    expect(movementError(LEDGER, { date: '2025-12-01', kind: 'opening', fromId: null, toId: 'bob', shares: 10, releasesId: null })).toMatch(/précède/)
  })

  it('releases only an open pledge of the same holder', () => {
    const release = { date: '2025-12-01', kind: 'pledge-release' as const, fromId: 'claire', toId: null, shares: 200, releasesId: 'm3' }
    expect(movementError(LEDGER, release)).toBeNull()
    expect(movementError(LEDGER, { ...release, shares: 201 })).toMatch(/ne porte plus que sur 200/)
    expect(movementError(LEDGER, { ...release, fromId: 'bob' })).toMatch(/autre titulaire/)
    expect(movementError(LEDGER, { ...release, releasesId: 'm2' })).toMatch(/Indiquez le nantissement/)
  })
})

describe('percentagesOf', () => {
  it('sums to exactly 100 % (largest remainder)', () => {
    const p = percentagesOf(new Map([['a', 1], ['b', 1], ['c', 1]]))
    expect([...p.values()].reduce((s, v) => s + v, 0)).toBe(10_000)
    expect(p.get('a')).toBe(3334)
    expect(percentagesOf(new Map([['a', 700], ['b', 300], ['c', 0]]))).toEqual(new Map([['a', 7000], ['b', 3000], ['c', 0]]))
    expect(percentagesOf(new Map([['a', 0]]))).toEqual(new Map([['a', 0]]))
  })

  it('compares a share with a threshold exactly, never rounded away', () => {
    // 2 501 shares of 10 000 is 25,01 %; 25 001 of 100 000 is 25,001 %, displayed 25,00 %
    expect(exceeds(2501, 10_000, 2500)).toBe(true)
    expect(exceeds(25_001, 100_000, 2500)).toBe(true)
    expect(shareBp(25_001, 100_000)).toBe(2500)
    expect(exceeds(2500, 10_000, 2500)).toBe(false)
    expect(exceeds(1, 0, 2500)).toBe(false)
  })
})
