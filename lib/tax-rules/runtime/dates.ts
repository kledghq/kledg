// Port of the Dates_calc library (runtimes/ocaml/dates_calc/dates_calc.ml).
// Every function mirrors its OCaml counterpart so that date arithmetic gives
// exactly the same results as the Catala interpreter.

export interface Ymd {
  readonly year: number
  readonly month: number
  readonly day: number
}

export interface Period {
  readonly years: number
  readonly months: number
  readonly days: number
}

export class InvalidDate extends Error {}
export class AmbiguousComputation extends Error {}

export enum DateRounding {
  RoundUp = 'RoundUp',
  RoundDown = 'RoundDown',
  AbortOnRound = 'AbortOnRound',
}

export function makePeriod(years: number, months: number, days: number): Period {
  return { years, months, days }
}

export function addPeriods(d1: Period, d2: Period): Period {
  return makePeriod(d1.years + d2.years, d1.months + d2.months, d1.days + d2.days)
}

export function subPeriods(d1: Period, d2: Period): Period {
  return makePeriod(d1.years - d2.years, d1.months - d2.months, d1.days - d2.days)
}

export function mulPeriod(d: Period, m: number): Period {
  return makePeriod(d.years * m, d.months * m, d.days * m)
}

export function negPeriod(p: Period): Period {
  return makePeriod(-p.years, -p.months, -p.days)
}

/** @throws AmbiguousComputation when the period is not a number of days. */
export function periodToDays(p: Period): number {
  if (p.years !== 0 || p.months !== 0) throw new AmbiguousComputation()
  return p.days
}

export function isLeapYear(year: number): boolean {
  return mod(year, 400) === 0 || (mod(year, 4) === 0 && mod(year, 100) !== 0)
}

// OCaml's [mod] keeps the sign of the dividend, like JavaScript's [%]; only
// equality with zero is tested here, so [%] is enough.
function mod(a: number, b: number): number {
  return a % b
}

export function daysInMonth(month: number, leap: boolean): number {
  switch (month) {
    case 1: case 3: case 5: case 7: case 8: case 10: case 12:
      return 31
    case 4: case 6: case 9: case 11:
      return 30
    case 2:
      return leap ? 29 : 28
    default:
      throw new InvalidDate()
  }
}

export function isValidDate(d: Ymd): boolean {
  try {
    return d.day >= 1 && d.day <= daysInMonth(d.month, isLeapYear(d.year))
  } catch (e) {
    if (e instanceof InvalidDate) return false
    throw e
  }
}

export function makeDate(year: number, month: number, day: number): Ymd {
  const d = { year, month, day }
  if (!isValidDate(d)) throw new InvalidDate()
  return d
}

/** Returns the new [year, month]. Precondition: 1 <= month <= 12. */
function addMonthsToFirstOfMonthDate(year: number, month: number, months: number): [number, number] {
  // Iterative version of the OCaml recursion, same results.
  for (;;) {
    const newMonth = month + months
    if (newMonth >= 1 && newMonth <= 12) return [year, newMonth]
    if (newMonth > 12) {
      year += 1
      months -= 12
    } else {
      year -= 1
      months += 12
    }
  }
}

function prevValidDate(d: Ymd): Ymd {
  if (isValidDate(d)) return d
  return { ...d, day: daysInMonth(d.month, isLeapYear(d.year)) }
}

function nextValidDate(d: Ymd): Ymd {
  if (isValidDate(d)) return d
  const [year, month] = addMonthsToFirstOfMonthDate(d.year, d.month, 1)
  return { year, month, day: 1 }
}

function roundDate(round: DateRounding, d: Ymd): Ymd {
  if (isValidDate(d)) return d
  switch (round) {
    case DateRounding.AbortOnRound:
      throw new AmbiguousComputation()
    case DateRounding.RoundDown:
      return prevValidDate(d)
    case DateRounding.RoundUp:
      return nextValidDate(d)
  }
}

function addDatesMonth(round: DateRounding, d: Ymd, months: number): Ymd {
  const [year, month] = addMonthsToFirstOfMonthDate(d.year, d.month, months)
  return roundDate(round, { ...d, year, month })
}

function addDatesDays(d: Ymd, days: number): Ymd {
  for (;;) {
    const dim = daysInMonth(d.month, isLeapYear(d.year))
    const newDay = d.day + days
    if (newDay >= 1 && newDay <= dim) return { ...d, day: newDay }
    if (newDay >= dim) {
      const [year, month] = addMonthsToFirstOfMonthDate(d.year, d.month, 1)
      days = days - (dim - d.day) - 1
      d = { year, month, day: 1 }
    } else {
      const [year, month] = addMonthsToFirstOfMonthDate(d.year, d.month, -1)
      days = days + d.day
      d = { year, month, day: daysInMonth(month, isLeapYear(year)) }
    }
  }
}

/** @throws AmbiguousComputation */
export function addDates(d: Ymd, p: Period, round: DateRounding = DateRounding.AbortOnRound): Ymd {
  // Years are added without rounding: the single rounding happens when adding
  // months, so that n years + m months equals 12n + m months.
  let r: Ymd = { ...d, year: d.year + p.years }
  r = addDatesMonth(round, r, p.months)
  return addDatesDays(r, p.days)
}

export function compareDates(d1: Ymd, d2: Ymd): number {
  if (d1.year !== d2.year) return d1.year < d2.year ? -1 : 1
  if (d1.month !== d2.month) return d1.month < d2.month ? -1 : 1
  if (d1.day !== d2.day) return d1.day < d2.day ? -1 : 1
  return 0
}

export function firstDayOfMonth(d: Ymd): Ymd {
  return makeDate(d.year, d.month, 1)
}

export function lastDayOfMonth(d: Ymd): Ymd {
  return makeDate(d.year, d.month, daysInMonth(d.month, isLeapYear(d.year)))
}

/** The returned period is always a number of days. */
export function subDates(d1: Ymd, d2: Ymd): Period {
  let acc = 0
  let sign = 1
  if (compareDates(d1, d2) < 0) {
    ;[d1, d2] = [d2, d1]
    sign = -1
  }
  // Now d1 >= d2.
  for (;;) {
    if (d1.year === d2.year && d1.month === d2.month) {
      acc += d1.day - d2.day
      return makePeriod(0, 0, sign * acc)
    }
    const [year, month] = addMonthsToFirstOfMonthDate(d2.year, d2.month, 1)
    acc += daysInMonth(d2.month, isLeapYear(d2.year)) - d2.day + 1
    d2 = { year, month, day: 1 }
  }
}

export function formatDate(d: Ymd): string {
  const pad = (n: number, w: number) => String(n).padStart(w, '0')
  return `${pad(d.year, 4)}-${pad(d.month, 2)}-${pad(d.day, 2)}`
}

export function formatPeriod(p: Period): string {
  return `[${p.years} years, ${p.months} months, ${p.days} days]`
}
