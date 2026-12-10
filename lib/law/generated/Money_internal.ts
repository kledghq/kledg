// Hand-written implementation of Money_internal, ported from
// stdlib/ocaml/money_internal.ml (bigint division truncates, like Z.div).
import * as R from '../runtime'

export function roundToDecimal(m: R.Money, n: R.Integer): R.Money {
  if (n >= BigInt(2)) return m
  if (n === BigInt(1)) return R.roundMoney(m * BigInt(10)) / BigInt(10)
  const pow10 = BigInt(10) ** -n
  return R.roundMoney(m / pow10) * pow10
}
