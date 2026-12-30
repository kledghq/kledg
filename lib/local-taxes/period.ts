/**
 * The period of the CVAE of a calendar year (CGI art. 1586 quinquies, I):
 * the calendar year itself, or the fiscal years closed during it when they
 * do not match it. A fiscal year closing later in the year counts while it
 * runs, as an estimate. Pure.
 *
 * The rate and the thresholds use the turnover "corrigé pour correspondre à
 * une année pleine" (art. 1586 quinquies, II; LEGIARTI000023380915). The
 * article gives no method; the BOFiP counts in months (BOI-CVAE-LIQ-10,
 * example of a period of 21 months: x 12 / 21), which is the reading of
 * @kledg/law (`Cgi_1586_quinquies.chiffreAffairesAnneePleine`, called by cvaeTurnoverFullYear). A
 * period that is not made of whole months has no number of months to divide
 * by: Kledg then counts in days over 365 and says so (`annualizedByDays`), a
 * reading of its own.
 */

import * as Cgi_1586_quinquies from '@kledg/law/Cgi_1586_quinquies'
import { cents, date, integer, money, textInForce } from '@kledg/law/valeurs'
import { durationOf, mulDivRound } from '@/lib/corporate-tax/rules'

export interface PeriodFiscalYear {
  id: string
  year: number
  startDate: string
  endDate: string
  isClosed: boolean
}

export interface CvaePeriod {
  fiscalYears: Array<PeriodFiscalYear & { inProgress: boolean }>
  /** Months covered (null when a fiscal year is not in whole months). */
  months: number | null
  days: number
  /** A fiscal year of the period is not finished: the figures are an estimate. */
  estimate: boolean
}

/** The fiscal years closing in `year` (in Kledg), in date order; null when there is none. */
export function cvaePeriodOf(year: number, fiscalYears: readonly PeriodFiscalYear[], today: string): CvaePeriod | null {
  const closing = fiscalYears.filter((fy) => Number(fy.endDate.slice(0, 4)) === year).sort((a, b) => a.endDate.localeCompare(b.endDate))
  if (closing.length === 0) return null
  const durations = closing.map((fy) => durationOf(fy.startDate, fy.endDate))
  const months = durations.every((d) => d.months !== null) ? durations.reduce((sum, d) => sum + (d.months as number), 0) : null
  const days = durations.reduce((sum, d) => sum + d.days, 0)
  const withProgress = closing.map((fy) => ({ ...fy, inProgress: fy.endDate >= today && !fy.isClosed }))
  return { fiscalYears: withProgress, months, days, estimate: withProgress.some((fy) => fy.inProgress) }
}

/** Whether `annualize` counts in days: the period is not made of whole months, and is not a full year either. */
export function annualizedByDays(period: Pick<CvaePeriod, 'months' | 'days'>): boolean {
  return period.months === null && period.days !== 365 && period.days !== 366
}

/** An amount of the period brought to twelve months: x 12 / months, or x 365 / days when the period is not in whole months; unchanged for twelve months. */
export function annualize(turnoverCents: number, period: Pick<CvaePeriod, 'months' | 'days'>): number {
  if (period.months === 12) return turnoverCents
  if (period.months !== null) return mulDivRound(turnoverCents, 12, period.months)
  if (!annualizedByDays(period)) return turnoverCents
  return mulDivRound(turnoverCents, 365, period.days)
}

/**
 * The turnover of the CVAE of `year` brought to a full year (CGI art. 1586
 * quinquies, II, @kledg/law `Cgi_1586_quinquies.chiffreAffairesAnneePleine`): x 12 / months; in days
 * (annualize) when the period is not in whole months.
 */
export function cvaeTurnoverFullYear(year: number, turnoverCents: number, period: Pick<CvaePeriod, 'months' | 'days'>): number {
  if (period.months === null) return annualize(turnoverCents, period)
  const asOf = `${year}-01-01`
  if (!textInForce(Cgi_1586_quinquies, asOf)) throw new Error(`CGI art. 1586 quinquies: no rule for ${year}`)
  return cents(Cgi_1586_quinquies.chiffreAffairesAnneePleine({ dateAppreciationIn: date(asOf), chiffreAffairesIn: money(turnoverCents, 'turnoverCents'), dureeMoisIn: integer(period.months, 'months') }).chiffreAffairesAnneePleine)
}
