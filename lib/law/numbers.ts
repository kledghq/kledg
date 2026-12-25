/**
 * Numbers as Kledg holds them, to and from the exact decimals of the compiled
 * modules of @kledg/law: rates in whole basis points (1 bp = 0,01 %), and
 * quantities (headcounts, shares, hours) kept to four decimals. Pure, usable
 * on both sides.
 */

import { Decimal, decimal } from '@kledg/law/valeurs'

const TEN_THOUSAND = BigInt(10_000)

/** A Catala rate as whole basis points; throws when it is not one (a rate the law sets to a finer step). */
export function bpOf(d: Decimal): number {
  const n = d.num * TEN_THOUSAND
  if (n % d.den !== BigInt(0)) throw new RangeError(`Rate is not a whole number of basis points: ${d.num}/${d.den}`)
  return Number(n / d.den)
}

/** Whole basis points, 0 to 10 000, as a Catala rate. */
export function bpRate(bp: number, name = 'rateBp'): Decimal {
  if (!Number.isSafeInteger(bp) || bp < 0 || bp > 10_000) throw new RangeError(`${name} must be a whole number of basis points between 0 and 10000, got ${bp}`)
  return decimal(`${bp}/10000`)
}

/** A non-negative quantity, rounded to four decimals, as a Catala decimal. */
export function quantity(n: number, name = 'value'): Decimal {
  if (!Number.isFinite(n) || n < 0) throw new RangeError(`${name} must be a non-negative number, got ${n}`)
  return new Decimal(BigInt(Math.round(n * 10_000)), TEN_THOUSAND)
}

/** A Catala decimal as a number cut to four decimals. */
export function quantityOf(d: Decimal): number {
  return Number((d.num * TEN_THOUSAND) / d.den) / 10_000
}

/** A Catala rate as a percentage cut to four decimals: 0,0425 gives 4.25. */
export function percentOf4(d: Decimal): number {
  return Number((d.num * BigInt(1_000_000)) / d.den) / 10_000
}
