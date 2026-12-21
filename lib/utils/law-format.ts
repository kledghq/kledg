/**
 * Values of @kledg/law shown in copy (UI hints, MCP tool descriptions): the
 * rule in force on a day, and its rates and amounts written the French way.
 * The figures themselves always come from a @kledg/law call; this file only
 * unwraps and formats them, so no rate, ceiling or account is restated here.
 * Client-safe (no server import).
 */

import type { Dated } from '@kledg/law'

const PARIS_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })

/** The calendar day in France (yyyy-mm-dd), the `asOf` of copy that describes the law of today. */
export function lawToday(now: Date = new Date()): string {
  return PARIS_DAY.format(now)
}

/**
 * The result of a dated rule, or an error naming the rule when @kledg/law
 * holds no version on that day (copy never falls back to an old figure).
 */
export function inForce<T>(result: Dated<T>, rule: string): Extract<Dated<T>, { applicable: true }> {
  if (!result.applicable) throw new Error(`${rule}: aucune règle de @kledg/law au ${result.asOf}`)
  return result as Extract<Dated<T>, { applicable: true }>
}

const NBSP = ' '
const NNBSP = ' '

function groupThousands(integer: string): string {
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, NNBSP)
}

/** Basis points as a French percent: 425 gives "4,25 %", 1500 gives "15 %". */
export function formatBp(bp: number): string {
  const sign = bp < 0 ? '-' : ''
  const abs = Math.abs(Math.round(bp))
  const whole = Math.trunc(abs / 100)
  const decimals = String(abs % 100).padStart(2, '0').replace(/0+$/, '')
  return `${sign}${groupThousands(String(whole))}${decimals ? `,${decimals}` : ''}${NNBSP}%`
}

/** A fraction (0.033) as a French percent ("3,3 %"), to the hundredth of a percent. */
export function formatFraction(fraction: number): string {
  return formatBp(Math.round(fraction * 10000))
}

/** A whole or decimal percent (31.4) as "31,4 %". */
export function formatPercent(percent: number): string {
  return formatBp(Math.round(percent * 100))
}

/** Cents as euros, cents shown only when not whole: 4250000 gives "42 500 €", 12345 gives "123,45 €". */
export function formatEuros(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(Math.round(cents))
  const integer = groupThousands(String(Math.trunc(abs / 100)))
  const fraction = abs % 100
  return `${sign}${integer}${fraction ? `,${String(fraction).padStart(2, '0')}` : ''}${NBSP}€`
}

/** A day (yyyy-mm-dd) as "14 septembre 2024", the first of a month as "1er janvier 2027". */
export function formatLawDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const text = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  return d === 1 ? text.replace(/^1 /, '1er ') : text
}

const DAY_MS = 86_400_000
const dayNumber = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / DAY_MS
const dayOf = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10)

/**
 * The first day from `from` to `to` (yyyy-mm-dd) on which a rule of
 * @kledg/law answers, for a rule that stays in force once it is (an article
 * created on a day): the day its first version starts. `from` when it
 * already answers then; null when it does not answer on `to`.
 */
export function firstDayInForce(answers: (day: string) => boolean, from: string, to: string): string | null {
  let low = dayNumber(from)
  let high = dayNumber(to)
  if (!answers(dayOf(high))) return null
  if (answers(dayOf(low))) return dayOf(low)
  // answers(low) is false, answers(high) is true
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (answers(dayOf(middle))) high = middle
    else low = middle
  }
  return dayOf(high)
}
