/**
 * Largest whole number in [0, max] for which `holds` is true, `holds` being
 * true then false; null when it is false at 0. Reads a threshold of a rule
 * of @kledg/law from its answers (binary search), for copy that cites it.
 */
export function largestWhere(max: number, holds: (n: number) => boolean): number | null {
  if (!holds(0)) return null
  let lo = 0
  let hi = max
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2)
    if (holds(mid)) lo = mid
    else hi = mid - 1
  }
  return lo
}
