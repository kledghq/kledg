// Hand-written implementation of Decimal_internal, ported from
// stdlib/ocaml/decimal_internal.ml.
import * as R from '../runtime'

export function roundToDecimal(m: R.Decimal, n: R.Integer): R.Decimal {
  if (n === BigInt(0)) return new R.Decimal(R.roundRat(m))
  const pow10 = new R.Decimal(BigInt(10) ** (n < BigInt(0) ? -n : n))
  if (n > BigInt(0)) return new R.Decimal(R.roundRat(R.mulRat(m, pow10)) * pow10.den, pow10.num)
  const r = R.roundRat(new R.Decimal(m.num, m.den * pow10.num))
  return new R.Decimal(r * pow10.num)
}
