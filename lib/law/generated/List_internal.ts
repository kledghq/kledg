// Hand-written implementation of List_internal, ported from
// stdlib/ocaml/list_internal.ml.
import * as R from '../runtime'

export function sequence(start: R.Integer, stop: R.Integer): readonly R.Integer[] {
  const len = stop - start + BigInt(1)
  if (len <= BigInt(0)) return []
  return Array.from({ length: R.toSmallInt(len) }, (_, i) => start + BigInt(i))
}

export function nthElement<T>(arr: readonly T[], n: R.Integer): R.Option<T> {
  const i = Number(n) - 1
  return i >= 0 && i < arr.length ? R.present(arr[i]!) : R.absent
}

export function removeNthElement<T>(arr: readonly T[], n: R.Integer): readonly T[] {
  const i = Number(n) - 1
  if (i < 0 || i >= arr.length) return arr
  return [...arr.slice(0, i), ...arr.slice(i + 1)]
}

export function reverse<T>(arr: readonly T[]): readonly T[] {
  return [...arr].reverse()
}
