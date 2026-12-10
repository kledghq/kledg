// Hand-written implementation of the external module Date_internal
// (stdlib/date_internal.catala_en), ported from stdlib/ocaml/date_internal.ml.
import * as R from '../runtime'

const pad = (n: bigint, w: number) => String(n).padStart(w, '0')

export function ofYmd(pos: R.SourcePosition, y: R.Integer, m: R.Integer, d: R.Integer): R.CDate {
  const yy = R.toSmallInt(y), mm = R.toSmallInt(m), dd = R.toSmallInt(d)
  if (!R.isValidYmd(yy, mm, dd))
    R.error('DateError', pos, `|${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}| is not a valid date`)
  return R.date(yy, mm, dd)
}

export function toYmd(d: R.CDate): readonly [R.Integer, R.Integer, R.Integer] {
  return [BigInt(d.year), BigInt(d.month), BigInt(d.day)] as const
}

export function lastDayOfMonth(d: R.CDate): R.CDate {
  return R.lastDayOfMonth(d)
}

export function addRoundedDown(d: R.CDate, dur: R.Duration): R.CDate {
  return R.addDatesRounded(d, dur, R.DateRounding.RoundDown)
}

export function addRoundedUp(d: R.CDate, dur: R.Duration): R.CDate {
  return R.addDatesRounded(d, dur, R.DateRounding.RoundUp)
}
