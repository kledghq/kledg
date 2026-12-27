/**
 * Rules of the DECLOYER (lib/premises/rules.ts; CGI art. 1498 bis): the
 * premises rented on 1 January of the year of filing are declared, every
 * year even when nothing changed; a domiciliation is to check; the rent is
 * the one entered, else the one booked the year before when a single
 * premises uses the account.
 */

import { describe, expect, it } from 'vitest'
import { decloyerStatus, occupiedOn, rentOf, type PremisesFacts } from '../rules'

const premises = (id: string, over: Partial<PremisesFacts> = {}): PremisesFacts => ({ id, occupancy: 'lease', startOn: '2024-06-01', endOn: null, annualRentCents: null, rentAccountCode: null, ...over })

describe('decloyerStatus', () => {
  it('declares a lease running on 1 January, and says nothing changed when it ran the year before too', () => {
    expect(decloyerStatus(2027, [premises('a')], 0)).toEqual({ status: 'required', declared: ['a'], toCheck: [], unchanged: true, onResultsReturn: true })
  })

  it('sees a change when the premises came in during the year before', () => {
    expect(decloyerStatus(2027, [premises('a', { startOn: '2026-03-01' })], 0).unchanged).toBe(false)
  })

  it('leaves out premises left before 1 January and owned premises', () => {
    expect(decloyerStatus(2027, [premises('a', { endOn: '2026-12-31' }), premises('b', { occupancy: 'owned' })], 0).status).toBe('not-required')
  })

  it('asks to check a domiciliation, or rents booked with no premises recorded', () => {
    expect(decloyerStatus(2027, [premises('a', { occupancy: 'domiciliation' })], 0)).toMatchObject({ status: 'to-check', toCheck: ['a'] })
    expect(decloyerStatus(2027, [], 1_200_000).status).toBe('to-check')
    expect(decloyerStatus(2027, [], 0).status).toBe('not-required')
  })

  it('counts a premises occupied on its first and last day', () => {
    expect(occupiedOn({ startOn: '2027-01-01', endOn: null }, '2027-01-01')).toBe(true)
    expect(occupiedOn({ startOn: '2026-01-01', endOn: '2027-01-01' }, '2027-01-01')).toBe(true)
  })
})

describe('rentOf', () => {
  const books = new Map([
    ['613200', 1_200_000],
    ['613500', 50_000],
  ])

  it('takes the rent entered', () => {
    const p = premises('a', { annualRentCents: 900_000 })
    expect(rentOf(p, [p], books, '6132')).toEqual({ cents: 900_000, origin: 'entered' })
  })

  it('proposes the rent booked when one premises uses the account', () => {
    const p = premises('a')
    expect(rentOf(p, [p], books, '6132')).toEqual({ cents: 1_200_000, origin: 'books' })
  })

  it('cannot split the rent booked between two premises', () => {
    const a = premises('a')
    const b = premises('b')
    expect(rentOf(a, [a, b], books, '6132')).toEqual({ cents: null, origin: 'missing' })
  })
})
