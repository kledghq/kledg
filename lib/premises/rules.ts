/**
 * Rules of the declaration of rents DECLOYER (CGI art. 1498 bis; ann. IV
 * art. 121 quinquies-0 DC; docs/locaux-decloyer.md) on plain values: which
 * premises the company rents on 1 January of the year of filing, whether
 * the declaration is due, whether anything changed since the year before,
 * and the rent of each local. Pure and client-safe; amounts in cents.
 */

import { declaredOccupancy, type Occupancy } from './law-missing'

export interface PremisesFacts {
  id: string
  occupancy: Occupancy
  startOn: string
  endOn: string | null
  /** Annual rent entered (charges and taxes excluded); null: read from the books. */
  annualRentCents: number | null
  rentAccountCode: string | null
}

/** Occupied on `day`: entered on or before it, not left before it. */
export const occupiedOn = (p: Pick<PremisesFacts, 'startOn' | 'endOn'>, day: string) => p.startOn <= day && (p.endOn === null || p.endOn >= day)

export type DecloyerStatus = 'required' | 'to-check' | 'not-required'

export interface DecloyerResult {
  status: DecloyerStatus
  /** Premises declared: rented on 1 January of the year of filing. */
  declared: string[]
  /** Premises to check (a domiciliation on 1 January). */
  toCheck: string[]
  /** The premises declared are the ones of the year before: nothing changed, the declaration is still due. */
  unchanged: boolean
}

/**
 * The DECLOYER of the year of filing `year` (CGI art. 1498 bis): due for the
 * premises rented on 1 January of that year. To check when none is recorded
 * as rented but a domiciliation is, or when the books show rents of
 * premises the year before (`booksRentCents`) and no premises is recorded.
 */
export function decloyerStatus(year: number, premises: PremisesFacts[], booksRentCents: number): DecloyerResult {
  const jan1 = `${year}-01-01`
  const previous = `${year - 1}-01-01`
  const atJan1 = premises.filter((p) => occupiedOn(p, jan1))
  const declared = atJan1.filter((p) => declaredOccupancy(p.occupancy) === 'declared').map((p) => p.id)
  const toCheck = atJan1.filter((p) => declaredOccupancy(p.occupancy) === 'to-check').map((p) => p.id)
  const before = premises.filter((p) => occupiedOn(p, previous) && declaredOccupancy(p.occupancy) === 'declared').map((p) => p.id)
  const unchanged = declared.length > 0 && declared.length === before.length && declared.every((id) => before.includes(id))
  const status: DecloyerStatus = declared.length > 0 ? 'required' : toCheck.length > 0 || (premises.length === 0 && booksRentCents > 0) ? 'to-check' : 'not-required'
  return { status, declared, toCheck, unchanged }
}

/**
 * The annual rent of each premises declared (ann. IV art. 121 quinquies-0
 * DC: the rent of the year of filing, charges and taxes excluded): the
 * amount entered, else the rent booked the year before on its account when
 * it is the only premises on that account (an estimate the user confirms),
 * else null.
 */
export function rentOf(p: PremisesFacts, declared: PremisesFacts[], booksByAccount: Map<string, number>, defaultAccount: string): { cents: number | null; origin: 'entered' | 'books' | 'missing' } {
  if (p.annualRentCents !== null) return { cents: p.annualRentCents, origin: 'entered' }
  const account = p.rentAccountCode ?? defaultAccount
  const sharing = declared.filter((d) => (d.rentAccountCode ?? defaultAccount) === account && d.annualRentCents === null)
  const books = [...booksByAccount.entries()].filter(([code]) => code.startsWith(account)).reduce((s, [, c]) => s + c, 0)
  if (sharing.length === 1 && books > 0) return { cents: books, origin: 'books' }
  return { cents: null, origin: 'missing' }
}
