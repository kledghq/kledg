/**
 * Annual taxes on the passenger vehicles a company uses for its business
 * (CIBS art. L. 421-94 and following), for one vehicle and one calendar
 * year: the tax on CO2 emissions (art. L. 421-119-1 to L. 421-122) and the
 * tax on pollutant emissions (art. L. 421-135). Pure, server side (the rules
 * are those of @kledg/law).
 *
 * - Scale of the CO2 tax (art. L. 421-119-1): WLTP for a vehicle registered
 *   with that method; NEDC for another vehicle with a European type
 *   approval, first registered after 1 June 2004 and not used by the
 *   company before 1 January 2006; the scale in fiscal horsepower for the
 *   others. The register says which one applies (vehicle-register.ts).
 * - Superéthanol E85 (art. L. 421-125, from 2025): emissions less 40 %
 *   unless above 250 g/km, power less 2 CV unless above 12 CV.
 * - Amount of each tax (art. L. 421-107): the yearly tariff in proportion
 *   of the days the vehicle was used for the business in the calendar year
 *   (365 or 366 days).
 * - When several tariffs follow each other during the year for the same
 *   vehicle (the pollutant tariffs change on 1 March 2026), the yearly
 *   tariff is the average of the tariffs in force over the period of use,
 *   each weighted by its days (art. L. 421-108): the amount is then the sum,
 *   over the days of use, of the tariff of the day divided by the days of
 *   the year.
 * - Exemptions of both taxes: a wheelchair-accessible vehicle (art.
 *   L. 421-123 and L. 421-136), one used for VAT-exempt activities of CGI
 *   art. 261, 4, 9° and 7 (L. 421-126, L. 421-138), by a sole proprietor
 *   (L. 421-127, L. 421-139), exclusively for rental or as a replacement
 *   vehicle lent to customers (L. 421-128, L. 421-140), rented for a month
 *   or thirty days at most (L. 421-129, L. 421-141), used for public
 *   passenger transport (L. 421-130, L. 421-142), agricultural or forestry
 *   activities (L. 421-131, L. 421-143), driving lessons or sports
 *   competitions (L. 421-132, L. 421-144). Of the CO2 tax only: a vehicle
 *   running on electricity, hydrogen or both (L. 421-124), which is
 *   category E of the pollutant tax (L. 421-134), at a tariff of 0 €.
 * - Both taxes are not deductible from the result (CGI art. 213); the
 *   worksheet adds account 63514 back.
 *
 * Not covered: vehicles of employees or directors whose costs the company
 * bears (art. L. 421-95, 2°: the mileage percentage of art. L. 421-110 and
 * the allowance of 15 000 € of art. L. 421-111), an exemption that holds
 * for a part of the period only (enter the vehicle twice, one line per
 * period), the exemption of some hybrid vehicles of art. L. 421-125 in
 * its text of 2022 to 2024 (LEGIARTI000044602969; superseded by the E85
 * allowance in 2025), the de minimis ceilings some exemptions depend on, a vehicle
 * immobilised by the authorities (art. L. 421-96), the yearly incentive tax
 * of fleets of 100 vehicles or more (art. L. 421-94, 1° bis) and the tax on
 * heavy goods vehicles.
 *
 * Sources: CIBS art. L. 421-107 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044603019,
 * art. L. 421-108 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044603017,
 * art. L. 421-119-1 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048802414,
 * art. L. 421-120 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048886472,
 * art. L. 421-121 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048886515,
 * art. L. 421-122 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048886543,
 * art. L. 421-123 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044602975,
 * art. L. 421-124 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044602971,
 * art. L. 421-125 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048844564,
 * art. L. 421-126 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044602965,
 * art. L. 421-127 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044602963,
 * art. L. 421-128 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044602959,
 * art. L. 421-129 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044602957,
 * art. L. 421-130 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044602953,
 * art. L. 421-131 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044602951,
 * art. L. 421-132 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044602949,
 * art. L. 421-134 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048844542,
 * art. L. 421-135 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053545036.
 */

import { vehicleCo2TariffNedc, vehicleCo2TariffPower, vehicleCo2TariffWltp, vehicleE85Allowance, vehiclePollutantTariff, vehicleTaxAmount, touristVehicleTaxLine, type PollutantCategory } from '@kledg/law'
import { LawNotHeldError, mulDivRound } from './rules'

/** Scale of the CO2 tax (CIBS art. L. 421-119-1). */
export type Co2Scale = 'wltp' | 'nedc' | 'power'
export const CO2_SCALES = ['wltp', 'nedc', 'power'] as const satisfies readonly Co2Scale[]
export const POLLUTANT_CATEGORIES = ['E', '1', 'most-polluting'] as const satisfies readonly PollutantCategory[]

/** Exemptions of both taxes a vehicle may hold for its whole period of use. */
export type VehicleExemption = 'wheelchair' | 'vat-exempt-activity' | 'rental' | 'short-rental' | 'public-transport' | 'agricultural' | 'driving-school-or-competition' | 'sole-proprietor'
/** Those the register records (the sole proprietor is read from the legal form). */
export const RECORDED_EXEMPTIONS = ['wheelchair', 'vat-exempt-activity', 'rental', 'short-rental', 'public-transport', 'agricultural', 'driving-school-or-competition'] as const satisfies readonly VehicleExemption[]

export interface VehicleTaxInput {
  /** First and last day of use for the business within one calendar year (yyyy-mm-dd, inclusive). */
  usedFrom: string
  usedTo: string
  scale: Co2Scale
  /** CO2 emissions in g/km (WLTP or NEDC scale). */
  co2GramsPerKm?: number | null
  /** Fiscal horsepower (power scale). */
  fiscalHorsepower?: number | null
  /** The energy source includes superéthanol E85. */
  e85?: boolean
  /** Electric or hydrogen only (E), spark ignition Euro 5 or 6 (1), the others. */
  pollutantCategory: PollutantCategory
  exemption?: VehicleExemption | null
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
  scale: Co2Scale
  /** The E85 allowance changed the emissions or the power on a day of the period at least. */
  e85Applied: boolean
  /** Why no CO2 tax is due: an exemption of both taxes, or the energy source (electricity, hydrogen); null when it is due. */
  co2Exemption: VehicleExemption | 'electric-or-hydrogen' | null
  /** Why no pollutant tax is due; null when it is due (category E is taxed at 0 €). */
  pollutantsExemption: VehicleExemption | null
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

/** Yearly CO2 tariff of the vehicle on a day; null when no text is held or the figure of its scale is missing. */
function co2TariffOn(input: VehicleTaxInput, day: string): { tariffCents: number; e85: boolean } | null {
  const allowance = vehicleE85Allowance({ asOf: day, e85: input.e85 === true, emissions: input.co2GramsPerKm ?? 0, horsepower: input.fiscalHorsepower ?? 0 })
  if (!allowance.applicable) return null
  if (input.scale === 'power') {
    if (input.fiscalHorsepower === null || input.fiscalHorsepower === undefined) return null
    const rule = vehicleCo2TariffPower({ asOf: day, horsepower: allowance.horsepower })
    return rule.applicable ? { tariffCents: rule.tariffCents, e85: allowance.horsepower !== input.fiscalHorsepower } : null
  }
  if (input.co2GramsPerKm === null || input.co2GramsPerKm === undefined) return null
  const rule = input.scale === 'wltp' ? vehicleCo2TariffWltp({ asOf: day, emissions: allowance.emissions }) : vehicleCo2TariffNedc({ asOf: day, emissions: allowance.emissions })
  return rule.applicable ? { tariffCents: rule.tariffCents, e85: allowance.emissions !== input.co2GramsPerKm } : null
}

/** Null when the period is not within one calendar year, is empty, falls before the texts Kledg holds, or the figure of the scale is missing. */
export function vehicleTaxes(input: VehicleTaxInput): VehicleTaxes | null {
  if (input.usedFrom > input.usedTo || input.usedFrom.slice(0, 4) !== input.usedTo.slice(0, 4)) return null
  const year = Number(input.usedFrom.slice(0, 4))
  const probe = vehicleTaxAmount({ asOf: input.usedTo, daysUsed: 1, yearlyTariffCents: 0 })
  if (!probe.applicable) return null
  const daysInYear = probe.daysInYear
  const exemption = input.exemption ?? null
  const co2Exemption = exemption ?? (input.pollutantCategory === 'E' ? 'electric-or-hydrogen' : null)
  let missing = false
  let e85Applied = false
  const co2Periods = periodsOf(input.usedFrom, input.usedTo, (day) => {
    if (co2Exemption) return 0
    const tariff = co2TariffOn(input, day)
    if (!tariff) missing = true
    if (tariff?.e85) e85Applied = true
    return tariff?.tariffCents ?? 0
  })
  const pollutantPeriods = periodsOf(input.usedFrom, input.usedTo, (day) => {
    if (exemption) return 0
    const rule = vehiclePollutantTariff({ asOf: day, category: input.pollutantCategory })
    return rule.applicable && rule.tariffProvided ? rule.tariffCents : 0
  })
  if (missing) return null
  const daysUsed = co2Periods.reduce((s, p) => s + p.days, 0)
  const co2 = { periods: co2Periods, amountCents: amountOf(co2Periods, `${year}-12-31`, daysInYear) }
  const pollutants = { periods: pollutantPeriods, amountCents: amountOf(pollutantPeriods, `${year}-12-31`, daysInYear) }
  return { daysUsed, daysInYear, scale: input.scale, e85Applied, co2Exemption, pollutantsExemption: exemption, co2, pollutants, totalCents: co2.amountCents + pollutants.amountCents }
}

/** A vehicle of the register, as the taxes read it. */
export interface TaxedVehicle extends Omit<VehicleTaxInput, 'usedTo'> {
  /** Null: still in use. */
  usedTo: string | null
}

/** The taxes of one calendar year for a vehicle of the register; null when it was not used that year or cannot be computed. */
export function vehicleTaxesOfYear(vehicle: TaxedVehicle, year: number): VehicleTaxes | null {
  const from = vehicle.usedFrom > `${year}-01-01` ? vehicle.usedFrom : `${year}-01-01`
  const to = vehicle.usedTo !== null && vehicle.usedTo < `${year}-12-31` ? vehicle.usedTo : `${year}-12-31`
  if (from > to) return null
  return vehicleTaxes({ ...vehicle, usedFrom: from, usedTo: to })
}

/** How a company declares the taxes of a calendar year, by its VAT regime. */
export type VehicleTaxVatRegime = 'normal' | 'simplified' | 'none'

/**
 * Where and when the taxes of a calendar year are declared and paid: the
 * declarative period is the calendar year for a company at the monthly or
 * quarterly VAT regime (CIBS art. D. 421-48) and for one that is not
 * identified for VAT (art. D. 161-26, 2° and D. 161-27, 5°), on annex
 * 3310-A (lines 117 and 118) in January of the next year; a company at the
 * simplified VAT regime declares them on its yearly return 3517-S (lines
 * 70B and 70C; art. D. 161-27, 4°).
 * Sources: https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049804000,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049803712,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049803714;
 * forms 3310-A-SD and 3517-S-SD 2026.
 */
/** Latest millésime of the 3310-A and 3517-S whose vehicle tax lines @kledg/law holds. */
const LATEST_VEHICLE_TAX_FORM_MILLESIME = 2026

/** Lines 117 and 118 (3310-A) or 70B and 70C (3517-S) of the form filed in `millesime` (the latest held for a later one), from @kledg/law touristVehicleTaxLine. */
function vehicleTaxLines(form: '3310-A' | '3517-S', millesime: number): string {
  const lines = (['co2', 'pollutants'] as const).map((tax) => {
    let law = touristVehicleTaxLine({ form, millesime, tax })
    if (!law.available && millesime > LATEST_VEHICLE_TAX_FORM_MILLESIME) law = touristVehicleTaxLine({ form, millesime: LATEST_VEHICLE_TAX_FORM_MILLESIME, tax })
    if (!law.available) throw new LawNotHeldError(`les lignes de l’annexe ${form}`, `${millesime}-01-01`)
    return law.line
  })
  return `lignes ${lines[0]} et ${lines[1]}`
}

export function vehicleTaxDeclaration(year: number, regime: VehicleTaxVatRegime): { month: string | null; label: string } {
  const next = year + 1
  if (regime === 'simplified') {
    return { month: null, label: `Avec la déclaration annuelle de TVA 3517-S (CA12), ${vehicleTaxLines('3517-S', next)}, de l’exercice au cours duquel l’année ${year} s’achève.` }
  }
  const lines = vehicleTaxLines('3310-A', next)
  return {
    month: `${next}-01`,
    label:
      regime === 'normal'
        ? `En janvier ${next}, sur l’annexe 3310-A (${lines}) de la déclaration de TVA de décembre ou du quatrième trimestre ${year}.`
        : `En janvier ${next}, sur l’annexe 3310-A (${lines}), déposée seule par une entreprise qui ne déclare pas de TVA.`,
  }
}
