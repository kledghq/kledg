/**
 * Annual taxes on the passenger vehicles a company uses for its business
 * (CIBS art. L. 421-94 and following), for one vehicle and one calendar
 * year: the tax on CO2 emissions (WLTP scale, art. L. 421-120) and the tax
 * on pollutant emissions (art. L. 421-135). Pure, server side (the rules
 * are those of @kledg/law).
 *
 * - Amount of each tax (art. L. 421-107): the yearly tariff in proportion
 *   of the days the vehicle was used for the business in the calendar year
 *   (365 or 366 days).
 * - When several tariffs follow each other during the year for the same
 *   vehicle (the pollutant tariffs change on 1 March 2026), the yearly
 *   tariff is the average of the tariffs in force over the period of use,
 *   each weighted by its days (art. L. 421-108): the amount is then the sum,
 *   over the days of use, of the tariff of the day divided by the days of
 *   the year.
 * - Both taxes are not deductible from the result (CGI art. 213); the
 *   worksheet adds account 63514 back.
 *
 * Not covered: vehicles under the NEDC scale or the fiscal horsepower scale
 * (art. L. 421-121 and L. 421-122; `vehicleCo2TariffNedc` and
 * `vehicleCo2TariffPower` of @kledg/law), the E85 allowance, the exemptions
 * (electric vehicles for the CO2 tax, rental, disability...), the
 * allowance of 15 000 € on vehicles owned by employees. Kledg holds no
 * register of vehicles: no screen feeds this module yet, the worksheet only
 * points at the taxes when vehicles are in the books (checks.ts).
 *
 * Sources: CIBS art. L. 421-107 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044603019,
 * art. L. 421-108 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044603017,
 * art. L. 421-120 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048886472,
 * art. L. 421-135 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053545036.
 */

import { vehicleCo2TariffWltp, vehiclePollutantTariff, vehicleTaxAmount, type PollutantCategory } from '@kledg/law'
import { mulDivRound } from './rules'

export interface VehicleTaxInput {
  /** First and last day of use for the business within one calendar year (yyyy-mm-dd, inclusive). */
  usedFrom: string
  usedTo: string
  /** CO2 emissions in g/km, WLTP. */
  co2WltpGramsPerKm: number
  /** Electric or hydrogen only (E), spark ignition Euro 5 or 6 (1), the others. */
  pollutantCategory: PollutantCategory
}

export interface VehicleTaxPeriod {
  from: string
  to: string
  days: number
  yearlyTariffCents: number
}

export interface VehicleTaxes {
  daysUsed: number
  daysInYear: number
  co2: { periods: VehicleTaxPeriod[]; amountCents: number }
  pollutants: { periods: VehicleTaxPeriod[]; amountCents: number }
  totalCents: number
}

const DAY_MS = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Consecutive days of use sharing one yearly tariff. */
function periodsOf(from: string, to: string, tariffOn: (day: string) => number): VehicleTaxPeriod[] {
  const periods: VehicleTaxPeriod[] = []
  for (let ms = Date.parse(`${from}T00:00:00Z`); ms <= Date.parse(`${to}T00:00:00Z`); ms += DAY_MS) {
    const day = iso(ms)
    const tariff = tariffOn(day)
    const last = periods[periods.length - 1]
    if (last && last.yearlyTariffCents === tariff) {
      last.to = day
      last.days += 1
    } else periods.push({ from: day, to: day, days: 1, yearlyTariffCents: tariff })
  }
  return periods
}

/** The tax of the year: with one tariff, the rule of art. L. 421-107; with several, the weighted average of art. L. 421-108. */
function amountOf(periods: VehicleTaxPeriod[], asOf: string, daysInYear: number): number {
  if (periods.length === 1) {
    const one = vehicleTaxAmount({ asOf, daysUsed: periods[0].days, yearlyTariffCents: periods[0].yearlyTariffCents })
    if (one.applicable) return one.amountCents
  }
  const weighted = periods.reduce((s, p) => s + p.days * p.yearlyTariffCents, 0)
  return mulDivRound(weighted, 1, daysInYear)
}

/** Null when the period is not within one calendar year, is empty, or falls before the texts Kledg holds. */
export function vehicleTaxes(input: VehicleTaxInput): VehicleTaxes | null {
  if (input.usedFrom > input.usedTo || input.usedFrom.slice(0, 4) !== input.usedTo.slice(0, 4)) return null
  const year = Number(input.usedFrom.slice(0, 4))
  const probe = vehicleTaxAmount({ asOf: input.usedTo, daysUsed: 1, yearlyTariffCents: 0 })
  if (!probe.applicable) return null
  const daysInYear = probe.daysInYear
  let missing = false
  const co2Periods = periodsOf(input.usedFrom, input.usedTo, (day) => {
    const rule = vehicleCo2TariffWltp({ asOf: day, emissions: input.co2WltpGramsPerKm })
    if (!rule.applicable) missing = true
    return rule.applicable ? rule.tariffCents : 0
  })
  const pollutantPeriods = periodsOf(input.usedFrom, input.usedTo, (day) => {
    const rule = vehiclePollutantTariff({ asOf: day, category: input.pollutantCategory })
    return rule.applicable && rule.tariffProvided ? rule.tariffCents : 0
  })
  if (missing) return null
  const daysUsed = co2Periods.reduce((s, p) => s + p.days, 0)
  const co2 = { periods: co2Periods, amountCents: amountOf(co2Periods, `${year}-12-31`, daysInYear) }
  const pollutants = { periods: pollutantPeriods, amountCents: amountOf(pollutantPeriods, `${year}-12-31`, daysInYear) }
  return { daysUsed, daysInYear, co2, pollutants, totalCents: co2.amountCents + pollutants.amountCents }
}
