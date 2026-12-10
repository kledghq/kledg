// Hand-written implementation of Period_internal, ported from
// stdlib/ocaml/period_internal.ml.
import * as R from '../runtime'

type P = readonly [R.CDate, R.CDate]

export function sort<T>(arr: readonly (readonly [P, T])[]): readonly (readonly [P, T])[] {
  return [...arr].sort((a, b) => R.compareDate(a[0][0], b[0][0]))
}

const oneDay = R.duration(0, 0, 1)
const minusOneDay = R.duration(0, 0, -1)
const oneMonth = R.duration(0, 1, 0)
const oneYear = R.duration(1, 0, 0)

function split(start: R.CDate, stop: R.CDate, next: (d: R.CDate) => R.CDate): readonly P[] {
  const out: P[] = []
  for (;;) {
    const n = next(start)
    const endPeriod = R.addDatesRounded(n, minusOneDay, R.DateRounding.AbortOnRound)
    if (R.compareDate(n, stop) < 0) {
      out.push([start, endPeriod] as const)
      start = n
    } else {
      if (R.compareDate(start, stop) < 0) out.push([start, stop] as const)
      return out
    }
  }
}

export function splitByMonth(p: P): readonly P[] {
  return split(p[0], p[1], (d) => R.addDatesRounded(R.firstDayOfMonth(d), oneMonth, R.DateRounding.AbortOnRound))
}

export function splitByYear(startMonth: R.Integer, p: P): readonly P[] {
  const sm = R.toSmallInt(startMonth)
  if (sm < 1 || sm > 12) throw new Error('splitByYear: start month out of range')
  const firstOfRollingYear = (d: R.CDate) => R.date(d.month < sm ? d.year - 1 : d.year, sm, 1)
  return split(p[0], p[1], (d) => R.addDatesRounded(firstOfRollingYear(d), oneYear, R.DateRounding.AbortOnRound))
}

void oneDay
