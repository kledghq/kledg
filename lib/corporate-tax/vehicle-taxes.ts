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
 * Vehicles of employees or directors whose costs the company bears (art.
 * L. 421-95, 2°) get these taxes too; reimbursed-vehicles.ts then applies
 * the share of art. L. 421-110 and the minoration of art. L. 421-111.
 *
 * Not covered: an exemption that holds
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

import * as CibsD16127 from '@kledg/law/Cibs_d161_27'
import * as CibsD42148 from '@kledg/law/Cibs_d421_48'
import * as CibsL42194 from '@kledg/law/Cibs_l421_94'
import * as CibsL421107 from '@kledg/law/Cibs_l421_107'
import * as CibsL421108 from '@kledg/law/Cibs_l421_108'
import * as CibsL421111 from '@kledg/law/Cibs_l421_111'
import * as CibsL421120 from '@kledg/law/Cibs_l421_120'
import * as CibsL421121 from '@kledg/law/Cibs_l421_121'
import * as CibsL421122 from '@kledg/law/Cibs_l421_122'
import * as CibsL421123 from '@kledg/law/Cibs_l421_123'
import * as CibsL421124 from '@kledg/law/Cibs_l421_124'
import * as CibsL421125 from '@kledg/law/Cibs_l421_125'
import * as CibsL421126 from '@kledg/law/Cibs_l421_126'
import * as CibsL421127 from '@kledg/law/Cibs_l421_127'
import * as CibsL421128 from '@kledg/law/Cibs_l421_128'
import * as CibsL421129 from '@kledg/law/Cibs_l421_129'
import * as CibsL421130 from '@kledg/law/Cibs_l421_130'
import * as CibsL421131 from '@kledg/law/Cibs_l421_131'
import * as CibsL421132 from '@kledg/law/Cibs_l421_132'
import * as CibsL421135 from '@kledg/law/Cibs_l421_135'
import * as CibsL421136 from '@kledg/law/Cibs_l421_136'
import * as CibsL421138 from '@kledg/law/Cibs_l421_138'
import * as CibsL421139 from '@kledg/law/Cibs_l421_139'
import * as CibsL421140 from '@kledg/law/Cibs_l421_140'
import * as CibsL421141 from '@kledg/law/Cibs_l421_141'
import * as CibsL421142 from '@kledg/law/Cibs_l421_142'
import * as CibsL421143 from '@kledg/law/Cibs_l421_143'
import * as CibsL421144 from '@kledg/law/Cibs_l421_144'
import { LawNotHeldError } from './rules'
import { vehicleTaxDueMonth } from '@/lib/vat-returns/law-missing'
import { formatEuros } from '@/lib/utils/law-format'
import { formHeading, isOtherMillesime, nearestHeldMillesime } from '@/lib/forms/millesime'
import * as A3310_2025 from '@kledg/law/A3310_2025_taxes'
import * as A3310_2026 from '@kledg/law/A3310_2026_taxes'
import * as Ca12IV_2025 from '@kledg/law/Ca12_2025_cadre_iv'
import * as Ca12IV_2026 from '@kledg/law/Ca12_2026_cadre_iv'
import { UNIT, cents, date, decimal, decimalOf, int, integer, money, textInForce, type CDate } from '@kledg/law/valeurs'

/** The line a tax on tourist vehicles goes on (`ligneDeTaxeSurLesVehicules`), without its "Ligne" prefix. */
type VehicleTaxLineOf = (tax: 'co2' | 'pollutants') => string

// LAW-IN-KLEDG: the millésimes of the annexe 3310-A and of the CA12 (3517-S) held (2025 and 2026), each to its module
const VEHICLE_TAX_LINES: Record<'3310-A' | '3517-S', Record<number, VehicleTaxLineOf>> = {
  '3310-A': {
    2025: (tax) => A3310_2025.ligneDeTaxeSurLesVehicules({ taxeIn: (tax === 'co2' ? A3310_2025.TaxeSurLesVehiculesDeTourisme.EmissionsDeDioxydeDeCarbone : A3310_2025.TaxeSurLesVehiculesDeTourisme.EmissionsDePolluantsAtmospheriques)(UNIT) }).ligne.tag.replace(/^Ligne/, ''),
    2026: (tax) => A3310_2026.ligneDeTaxeSurLesVehicules({ taxeIn: (tax === 'co2' ? A3310_2026.TaxeSurLesVehiculesDeTourisme.EmissionsDeDioxydeDeCarbone : A3310_2026.TaxeSurLesVehiculesDeTourisme.EmissionsDePolluantsAtmospheriques)(UNIT) }).ligne.tag.replace(/^Ligne/, ''),
  },
  '3517-S': {
    2025: (tax) => Ca12IV_2025.ligneDeTaxeSurLesVehicules({ taxeIn: (tax === 'co2' ? Ca12IV_2025.TaxeSurLesVehiculesDeTourisme.EmissionsDeDioxydeDeCarbone : Ca12IV_2025.TaxeSurLesVehiculesDeTourisme.EmissionsDePolluantsAtmospheriques)(UNIT) }).ligne.tag.replace(/^Ligne/, ''),
    2026: (tax) => Ca12IV_2026.ligneDeTaxeSurLesVehicules({ taxeIn: (tax === 'co2' ? Ca12IV_2026.TaxeSurLesVehiculesDeTourisme.EmissionsDeDioxydeDeCarbone : Ca12IV_2026.TaxeSurLesVehiculesDeTourisme.EmissionsDePolluantsAtmospheriques)(UNIT) }).ligne.tag.replace(/^Ligne/, ''),
  },
}

/** Scale of the CO2 tax (CIBS art. L. 421-119-1). */
export type Co2Scale = 'wltp' | 'nedc' | 'power'
export const CO2_SCALES = ['wltp', 'nedc', 'power'] as const satisfies readonly Co2Scale[]
/** Category of pollutant emissions (CIBS art. L421-134): electric or hydrogen only; spark ignition Euro 5 or 6; the others. */
export type PollutantCategory = 'E' | '1' | 'most-polluting'
export const POLLUTANT_CATEGORIES = ['E', '1', 'most-polluting'] as const satisfies readonly PollutantCategory[]
const POLLUTANT_CASES = { E: CibsL421135.CategoriePolluants.CategorieE, '1': CibsL421135.CategoriePolluants.Categorie1, 'most-polluting': CibsL421135.CategoriePolluants.PlusPolluants } as const

/** Ground of exemption of a tax, as the articles name it. */
type VehicleExemptionGround = VehicleExemption | 'electric-hydrogen'

// LAW-IN-KLEDG: the article that exempts each ground from each tax (CIBS L421-123 to L421-132 for the CO2 tax, L421-136 to L421-144 for the pollutant tax; no ground 'electric-hydrogen' for the pollutant tax since 2024, category E being taxed at 0 €)
const EXEMPTIONS: Record<'co2' | 'pollutants', Partial<Record<VehicleExemptionGround, (d: CDate) => { held: boolean; exempt: () => boolean }>>> = {
  co2: {
    wheelchair: (d) => ({ held: !!textInForce(CibsL421123, d), exempt: () => CibsL421123.exoneration({ dateAppreciationIn: d, accessibleEnFauteuilRoulantIn: true }).exonere }),
    'electric-hydrogen': (d) => ({ held: !!textInForce(CibsL421124, d), exempt: () => CibsL421124.exoneration({ dateAppreciationIn: d, electriciteHydrogeneExclusivementIn: true }).exonere }),
    'vat-exempt-activity': (d) => ({ held: !!textInForce(CibsL421126, d), exempt: () => CibsL421126.exoneration({ dateAppreciationIn: d, operationsExonereesDeTvaIn: true }).exonere }),
    'sole-proprietor': (d) => ({ held: !!textInForce(CibsL421127, d), exempt: () => CibsL421127.exoneration({ dateAppreciationIn: d, personnePhysiqueEnNomPropreIn: true }).exonere }),
    rental: (d) => ({ held: !!textInForce(CibsL421128, d), exempt: () => CibsL421128.exoneration({ dateAppreciationIn: d, locationOuRemplacementIn: true }).exonere }),
    'short-rental': (d) => ({ held: !!textInForce(CibsL421129, d), exempt: () => CibsL421129.exoneration({ dateAppreciationIn: d, locationCourteIn: true }).exonere }),
    'public-transport': (d) => ({ held: !!textInForce(CibsL421130, d), exempt: () => CibsL421130.exoneration({ dateAppreciationIn: d, transportPublicIn: true }).exonere }),
    agricultural: (d) => ({ held: !!textInForce(CibsL421131, d), exempt: () => CibsL421131.exoneration({ dateAppreciationIn: d, agricoleOuForestierIn: true }).exonere }),
    'driving-school-or-competition': (d) => ({ held: !!textInForce(CibsL421132, d), exempt: () => CibsL421132.exoneration({ dateAppreciationIn: d, conduiteOuCompetitionIn: true }).exonere }),
  },
  pollutants: {
    wheelchair: (d) => ({ held: !!textInForce(CibsL421136, d), exempt: () => CibsL421136.exoneration({ dateAppreciationIn: d, accessibleEnFauteuilRoulantIn: true }).exonere }),
    'vat-exempt-activity': (d) => ({ held: !!textInForce(CibsL421138, d), exempt: () => CibsL421138.exoneration({ dateAppreciationIn: d, operationsExonereesDeTvaIn: true }).exonere }),
    'sole-proprietor': (d) => ({ held: !!textInForce(CibsL421139, d), exempt: () => CibsL421139.exoneration({ dateAppreciationIn: d, personnePhysiqueEnNomPropreIn: true }).exonere }),
    rental: (d) => ({ held: !!textInForce(CibsL421140, d), exempt: () => CibsL421140.exoneration({ dateAppreciationIn: d, locationOuRemplacementIn: true }).exonere }),
    'short-rental': (d) => ({ held: !!textInForce(CibsL421141, d), exempt: () => CibsL421141.exoneration({ dateAppreciationIn: d, locationCourteIn: true }).exonere }),
    'public-transport': (d) => ({ held: !!textInForce(CibsL421142, d), exempt: () => CibsL421142.exoneration({ dateAppreciationIn: d, transportPublicIn: true }).exonere }),
    agricultural: (d) => ({ held: !!textInForce(CibsL421143, d), exempt: () => CibsL421143.exoneration({ dateAppreciationIn: d, agricoleOuForestierIn: true }).exonere }),
    'driving-school-or-competition': (d) => ({ held: !!textInForce(CibsL421144, d), exempt: () => CibsL421144.exoneration({ dateAppreciationIn: d, conduiteOuCompetitionIn: true }).exonere }),
  },
}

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

/**
 * The tax of the year (CIBS art. L. 421-107): the yearly tariff, or the
 * average of the tariffs weighted by their days when several follow each
 * other (art. L. 421-108, `Cibs_l421_108.tarifMoyen`), in proportion of the
 * days of use (`Cibs_l421_107.montantTaxe`). Null when @kledg/law holds no text for
 * the year.
 */
function amountOf(periods: VehicleTaxPeriod[], asOf: string): { amountCents: number; daysUsed: number; daysInYear: number } | null {
  if (!textInForce(CibsL421108, asOf) || !textInForce(CibsL421107, asOf)) return null
  const d = date(asOf)
  const weighted = CibsL421108.tarifMoyen({ dateAppreciationIn: d, periodesIn: periods.map(({ from, to, yearlyTariffCents }) => ({ premierJour: date(from), dernierJour: date(to), tarif: money(yearlyTariffCents, 'yearlyTariffCents') })) })
  const amount = CibsL421107.montantTaxe({ dateAppreciationIn: d, joursAffectationIn: weighted.joursAffectation, tarifAnnuelIn: weighted.tarifAnnuel })
  return { amountCents: cents(amount.montant), daysUsed: int(weighted.joursAffectation), daysInYear: int(amount.joursAnnee) }
}

/** Whether a ground exempts the vehicle from a tax on `asOf` (CIBS art. L. 421-123 to L. 421-132, L. 421-136 to L. 421-144, the `exoneration` of each article); null when @kledg/law holds no text for it. */
function exempts(asOf: string, tax: 'co2' | 'pollutants', ground: VehicleExemptionGround): boolean | null {
  const rule = EXEMPTIONS[tax][ground]?.(date(asOf))
  return rule?.held ? rule.exempt() : null
}

/** Yearly CO2 tariff of the vehicle on a day; null when no text is held or the figure of its scale is missing. */
function co2TariffOn(input: VehicleTaxInput, day: string): { tariffCents: number; e85: boolean } | null {
  if (!textInForce(CibsL421125, day)) return null
  const d = date(day)
  const allowance = CibsL421125.abattementE85({ dateAppreciationIn: d, superethanolE85In: input.e85 === true, emissionsIn: decimal(input.co2GramsPerKm ?? 0), puissanceIn: integer(input.fiscalHorsepower ?? 0, 'horsepower') })
  if (input.scale === 'power') {
    if (input.fiscalHorsepower === null || input.fiscalHorsepower === undefined) return null
    if (!textInForce(CibsL421122, day)) return null
    const rule = CibsL421122.tarifPuissance({ dateAppreciationIn: d, puissanceIn: allowance.puissanceRetenue })
    return { tariffCents: cents(rule.tarif), e85: int(allowance.puissanceRetenue) !== input.fiscalHorsepower }
  }
  if (input.co2GramsPerKm === null || input.co2GramsPerKm === undefined) return null
  const scale = input.scale === 'wltp' ? CibsL421120 : CibsL421121
  if (!textInForce(scale, day)) return null
  const rule = input.scale === 'wltp' ? CibsL421120.tarifWltp({ dateAppreciationIn: d, emissionsIn: allowance.emissionsRetenues }) : CibsL421121.tarifNedc({ dateAppreciationIn: d, emissionsIn: allowance.emissionsRetenues })
  return { tariffCents: cents(rule.tarif), e85: decimalOf(allowance.emissionsRetenues) !== input.co2GramsPerKm }
}

/** Null when the period is not within one calendar year, is empty, falls before the texts Kledg holds, or the figure of the scale is missing. */
export function vehicleTaxes(input: VehicleTaxInput): VehicleTaxes | null {
  if (input.usedFrom > input.usedTo || input.usedFrom.slice(0, 4) !== input.usedTo.slice(0, 4)) return null
  const year = Number(input.usedFrom.slice(0, 4))
  const yearEnd = `${year}-12-31`
  const ground = input.exemption ?? null
  // The ground recorded for the whole period, read on the last day of use; electricity and hydrogen (category E) exempt from the CO2 tax only (L. 421-124), the pollutant tax having a tariff of 0 € for them
  const groundExempts = (tax: 'co2' | 'pollutants') => (ground ? exempts(input.usedTo, tax, ground) : false)
  const co2ByGround = groundExempts('co2')
  const pollutantsByGround = groundExempts('pollutants')
  const co2ByEnergy = input.pollutantCategory === 'E' ? exempts(input.usedTo, 'co2', 'electric-hydrogen') : false
  if (co2ByGround === null || pollutantsByGround === null || co2ByEnergy === null) return null
  const co2Exemption: VehicleTaxes['co2Exemption'] = co2ByGround ? ground : co2ByEnergy ? 'electric-or-hydrogen' : null
  const pollutantsExemption: VehicleExemption | null = pollutantsByGround ? ground : null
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
    if (pollutantsExemption) return 0
    if (!textInForce(CibsL421135, day)) return 0
    const rule = CibsL421135.tarifPolluants({ dateAppreciationIn: date(day), categorieIn: POLLUTANT_CASES[input.pollutantCategory](UNIT) })
    return rule.tarifPrevu ? cents(rule.tarif) : 0
  })
  if (missing) return null
  const co2Amount = amountOf(co2Periods, yearEnd)
  const pollutantsAmount = amountOf(pollutantPeriods, yearEnd)
  if (!co2Amount || !pollutantsAmount) return null
  const co2 = { periods: co2Periods, amountCents: co2Amount.amountCents }
  const pollutants = { periods: pollutantPeriods, amountCents: pollutantsAmount.amountCents }
  return { daysUsed: co2Amount.daysUsed, daysInYear: co2Amount.daysInYear, scale: input.scale, e85Applied, co2Exemption, pollutantsExemption, co2, pollutants, totalCents: co2.amountCents + pollutants.amountCents }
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
 * Lines 117 and 118 (3310-A) or 70B and 70C (3517-S) of the form filed in
 * `millesime`, else of the nearest millésime held (`ligneDeTaxeSurLesVehicules` of the
 * A3310 and Ca12 cadre IV modules; lib/forms/millesime.ts): the text names the
 * millésime when it is another one.
 */
function vehicleTaxLines(form: '3310-A' | '3517-S', millesime: number): string {
  const held = nearestHeldMillesime(millesime, (m) => m in VEHICLE_TAX_LINES[form])
  if (!held) throw new LawNotHeldError(`les lignes de l’annexe ${form}`, `${millesime}-01-01`)
  const lineOf = VEHICLE_TAX_LINES[form][held.millesime]
  const other = isOtherMillesime(held) ? ` (${formHeading(form, held, 'annexe')})` : ''
  return `lignes ${lineOf('co2')} et ${lineOf('pollutants')}${other}`
}

/** The régime déclaratif of CIBS art. D. 161-26 of each VAT regime of the register: a company that files no VAT return is at the annual one. */
const FILING_REGIMES = { normal: CibsD16127.Regime.Mensuel, simplified: CibsD16127.Regime.Simplifie, none: CibsD16127.Regime.Annuel } as const satisfies Record<VehicleTaxVatRegime, unknown>
// LAW-IN-KLEDG: the return that carries the vehicle taxes of each regime (notices 3310-A-SD, lines 117 and 118, and 3517-S-NOT-SD, lines 70B and 70C): the annex 3310-A of the CA3, the CA12, none for the annual regime
const FILING_FORMS = { normal: '3310-A', simplified: '3517-S', none: null } as const satisfies Record<VehicleTaxVatRegime, '3310-A' | '3517-S' | null>

/** "avril 2027" of a month (yyyy-mm). */
const monthLabel = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/**
 * Where and when the taxes of a calendar year are declared and paid, from
 * @kledg/law `Cibs_d421_48.periodeDeclarative` (CIBS art. D. 421-48, D. 161-27): the
 * calendar year for a company at the monthly or quarterly VAT regime, on
 * annex 3310-A (lines 117 and 118) of the return filed in January of the
 * next year, the one of December or of the fourth quarter (CIBS art.
 * A. 421-49, by derogation to the April of A. 161-28; law-missing.ts); the
 * exercice for a company at the simplified regime, on its yearly return
 * 3517-S (lines 70B and 70C); the calendar year for one that files no VAT
 * return (annual regime), in January too. A year before the texts held
 * (2025) gives a notice.
 */
export function vehicleTaxDeclaration(year: number, regime: VehicleTaxVatRegime): { month: string | null; label: string } {
  const next = year + 1
  const periodEnd = `${year}-12-31`
  const period = textInForce(CibsD42148, periodEnd) ? CibsD42148.periodeDeclarative({ dateAppreciationIn: date(periodEnd), regimeIn: FILING_REGIMES[regime](UNIT) }).periode : null
  const filing = { form: FILING_FORMS[regime] }
  if (period?.tag !== 'Present') return { month: null, label: new LawNotHeldError('la période de déclaration des taxes sur les véhicules (CIBS, art. D. 421-48)', periodEnd).message }
  if (filing.form === '3517-S') {
    return { month: null, label: `Avec la déclaration annuelle de TVA 3517-S (CA12), ${vehicleTaxLines('3517-S', next)}, de l’exercice au cours duquel l’année ${year} s’achève.` }
  }
  const due = vehicleTaxDueMonth({ year })
  const month = due ? `${due.year}-${String(due.month).padStart(2, '0')}` : null
  const when = month ? `En ${monthLabel(month)}` : 'À l’échéance de la déclaration (date non disponible dans Kledg)'
  if (filing.form === '3310-A') {
    return { month, label: `${when}, sur l’annexe 3310-A (${vehicleTaxLines('3310-A', next)}) de la déclaration de TVA de décembre ou du 4e trimestre ${year}, déposée en janvier (CIBS, art. D. 421-48 et A. 421-49).` }
  }
  return { month, label: `${when}, sur la déclaration du régime annuel, par une entreprise qui ne déclare pas de TVA (CIBS, art. D. 161-27 et A. 421-49).` }
}

/** The 15 000 € minoration of CIBS art. L421-111 on `asOf` (`Cibs_l421_111.parametresMinoration`); null before the text Kledg holds. */
function minorationCentsOn(asOf: string): number | null {
  return textInForce(CibsL421111, asOf) ? cents(CibsL421111.parametresMinoration({ dateAppreciationIn: date(asOf) }).montant) : null
}

/** Vehicles from which the incentive tax of CIBS art. L421-94, 1° bis is due on `asOf` (`Cibs_l421_94.taxeFlotte`, 100); null when no wording has that tax. */
function fleetThresholdOn(asOf: string): number | null {
  if (!textInForce(CibsL42194, asOf)) return null
  const threshold = int(CibsL42194.taxeFlotte({ dateAppreciationIn: date(asOf), vehiculesIn: integer(1) }).seuilVehicules)
  return threshold > 0 ? threshold : null
}

/**
 * What the register does not compute on `asOf`, shown with it (page, MCP
 * tool): the minoration of art. L421-111 and the fleet threshold of art.
 * L421-94, 1° bis are read from @kledg/law. The reimbursed vehicles are
 * computed (reimbursed-vehicles.ts) with the de minimis state assumed met;
 * the fleet tax itself is not written in @kledg/law (only its threshold).
 */
export function vehiclesNotCovered(asOf: string): string[] {
  const minoration = minorationCentsOn(asOf)
  const fleet = fleetThresholdOn(asOf)
  return [
    'Une exonération qui ne vaut que pour une partie de la période d’utilisation : saisissez le véhicule sur deux lignes, une par période.',
    `Les plafonds des aides de minimis auxquels certaines exonérations et la minoration ${minoration === null ? '' : `de ${formatEuros(minoration)} `}des véhicules dont la société rembourse les frais (CIBS, art. L. 421-111) sont subordonnées : Kledg les suppose respectés.`,
    'Les kilomètres remboursés hors de France, que les indemnités kilométriques ne distinguent pas : saisissez les kilomètres de l’année sur le véhicule remboursé.',
    'L’exonération des véhicules hybrides de 2022 à 2024 (CIBS, art. L. 421-125 dans sa rédaction antérieure à 2025) : elle n’est pas appliquée, retirez-la vous-même des taxes de ces années.',
    'Un véhicule immobilisé ou mis en fourrière à la demande des pouvoirs publics (art. L. 421-96) : retirez ces jours de la période d’utilisation.',
    `${fleet === null ? 'La taxe annuelle incitative des grandes flottes' : `La taxe annuelle incitative des flottes de ${fleet} véhicules et plus`} (art. L. 421-94, 1° bis) et la taxe sur les véhicules lourds de transport de marchandises.`,
    'Le dépôt de la déclaration et le paiement : Kledg calcule, vous déclarez sur impots.gouv.fr.',
  ]
}
