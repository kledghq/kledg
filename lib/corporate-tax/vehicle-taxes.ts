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

import * as Cibs_d161_27 from '@kledg/law/Cibs_d161_27'
import * as Cibs_d421_48 from '@kledg/law/Cibs_d421_48'
import * as Cibs_l421_94 from '@kledg/law/Cibs_l421_94'
import * as Cibs_l421_107 from '@kledg/law/Cibs_l421_107'
import * as Cibs_l421_108 from '@kledg/law/Cibs_l421_108'
import * as Cibs_l421_111 from '@kledg/law/Cibs_l421_111'
import * as Cibs_l421_120 from '@kledg/law/Cibs_l421_120'
import * as Cibs_l421_121 from '@kledg/law/Cibs_l421_121'
import * as Cibs_l421_122 from '@kledg/law/Cibs_l421_122'
import * as Cibs_l421_125 from '@kledg/law/Cibs_l421_125'
import * as Cibs_l421_132 from '@kledg/law/Cibs_l421_132'
import * as Cibs_l421_135 from '@kledg/law/Cibs_l421_135'
import * as Cibs_l421_144 from '@kledg/law/Cibs_l421_144'
import { LawNotHeldError } from './rules'
import { vehicleTaxDueMonth } from '@/lib/vat-returns/law-missing'
import { formatEuros } from '@/lib/utils/law-format'
import { formHeading, isOtherMillesime, nearestHeldMillesime } from '@/lib/forms/millesime'
import * as A3310_taxes from '@kledg/law/A3310_taxes'
import * as A3310_taxes_types from '@kledg/law/A3310_taxes_types'
import * as Ca12_cadre_iv from '@kledg/law/Ca12_cadre_iv'
import * as Ca12_cadre_iv_types from '@kledg/law/Ca12_cadre_iv_types'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { UNIT, cents, date, decimal, decimalOf, int, integer, money, textInForce } from '@kledg/law/valeurs'

/** The line a tax on tourist vehicles goes on (`ligneDeTaxeSurLesVehicules` of A3310_taxes and Ca12_cadre_iv), without its "Ligne" prefix. */
const VEHICLE_TAX_LINES = {
  '3310-A': {
    module: A3310_taxes,
    lineOf: (millesime: number, tax: 'co2' | 'pollutants') =>
      A3310_taxes.ligneDeTaxeSurLesVehicules({ millesimeIn: millesimeIn(A3310_taxes, millesime, '3310-A-SD'), taxeIn: (tax === 'co2' ? A3310_taxes_types.TaxeSurLesVehiculesDeTourisme.EmissionsDeDioxydeDeCarbone : A3310_taxes_types.TaxeSurLesVehiculesDeTourisme.EmissionsDePolluantsAtmospheriques)(UNIT) }).ligne.tag.replace(/^Ligne/, ''),
  },
  '3517-S': {
    module: Ca12_cadre_iv,
    lineOf: (millesime: number, tax: 'co2' | 'pollutants') =>
      Ca12_cadre_iv.ligneDeTaxeSurLesVehicules({ millesimeIn: millesimeIn(Ca12_cadre_iv, millesime, '3517-S-SD'), taxeIn: (tax === 'co2' ? Ca12_cadre_iv_types.TaxeSurLesVehiculesDeTourisme.EmissionsDeDioxydeDeCarbone : Ca12_cadre_iv_types.TaxeSurLesVehiculesDeTourisme.EmissionsDePolluantsAtmospheriques)(UNIT) }).ligne.tag.replace(/^Ligne/, ''),
  },
}

/** Scale of the CO2 tax (CIBS art. L. 421-119-1). */
export type Co2Scale = 'wltp' | 'nedc' | 'power'
export const CO2_SCALES = ['wltp', 'nedc', 'power'] as const satisfies readonly Co2Scale[]
/** Category of pollutant emissions (CIBS art. L421-134): electric or hydrogen only; spark ignition Euro 5 or 6; the others. */
export type PollutantCategory = 'E' | '1' | 'most-polluting'
export const POLLUTANT_CATEGORIES = ['E', '1', 'most-polluting'] as const satisfies readonly PollutantCategory[]
const POLLUTANT_CASES = { E: Cibs_l421_135.CategoriePolluants.CategorieE, '1': Cibs_l421_135.CategoriePolluants.Categorie1, 'most-polluting': Cibs_l421_135.CategoriePolluants.PlusPolluants } as const

/** Ground of exemption of a tax, as the articles name it. */
type VehicleExemptionGround = VehicleExemption | 'electric-hydrogen'

/** The ground of exemption as `Cibs_l421_132.MotifDExoneration` names it. */
const MOTIF: Record<VehicleExemptionGround, () => Cibs_l421_132.MotifDExoneration> = {
  wheelchair: () => Cibs_l421_132.MotifDExoneration.AccessibleEnFauteuilRoulant(UNIT),
  'electric-hydrogen': () => Cibs_l421_132.MotifDExoneration.ElectriciteHydrogene(UNIT),
  'vat-exempt-activity': () => Cibs_l421_132.MotifDExoneration.OperationsExonereesDeTVA(UNIT),
  'sole-proprietor': () => Cibs_l421_132.MotifDExoneration.PersonnePhysiqueEnNomPropre(UNIT),
  rental: () => Cibs_l421_132.MotifDExoneration.LocationOuRemplacement(UNIT),
  'short-rental': () => Cibs_l421_132.MotifDExoneration.LocationCourte(UNIT),
  'public-transport': () => Cibs_l421_132.MotifDExoneration.TransportPublic(UNIT),
  agricultural: () => Cibs_l421_132.MotifDExoneration.AgricoleOuForestier(UNIT),
  'driving-school-or-competition': () => Cibs_l421_132.MotifDExoneration.ConduiteOuCompetition(UNIT),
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
  if (!textInForce(Cibs_l421_108, asOf) || !textInForce(Cibs_l421_107, asOf)) return null
  const d = date(asOf)
  const weighted = Cibs_l421_108.tarifMoyen({ dateAppreciationIn: d, periodesIn: periods.map(({ from, to, yearlyTariffCents }) => ({ premierJour: date(from), dernierJour: date(to), tarif: money(yearlyTariffCents, 'yearlyTariffCents') })) })
  const amount = Cibs_l421_107.montantTaxe({ dateAppreciationIn: d, joursAffectationIn: weighted.joursAffectation, tarifAnnuelIn: weighted.tarifAnnuel })
  return { amountCents: cents(amount.montant), daysUsed: int(weighted.joursAffectation), daysInYear: int(amount.joursAnnee) }
}

/** Whether a ground exempts the vehicle from a tax on `asOf` (CIBS art. L. 421-123 to L. 421-132, L. 421-136 to L. 421-144, `Cibs_l421_132.exonerationSelonLeMotif` and `Cibs_l421_144.exonerationSelonLeMotif`); null when @kledg/law holds no text for it. */
function exempts(asOf: string, tax: 'co2' | 'pollutants', ground: VehicleExemptionGround): boolean | null {
  const input = { dateAppreciationIn: date(asOf), motifIn: MOTIF[ground]() }
  const r = tax === 'co2' ? Cibs_l421_132.exonerationSelonLeMotif(input) : Cibs_l421_144.exonerationSelonLeMotif(input)
  return r.applicable ? r.exonere : null
}

/** Yearly CO2 tariff of the vehicle on a day; null when no text is held or the figure of its scale is missing. */
function co2TariffOn(input: VehicleTaxInput, day: string): { tariffCents: number; e85: boolean } | null {
  if (!textInForce(Cibs_l421_125, day)) return null
  const d = date(day)
  const allowance = Cibs_l421_125.abattementE85({ dateAppreciationIn: d, superethanolE85In: input.e85 === true, emissionsIn: decimal(input.co2GramsPerKm ?? 0), puissanceIn: integer(input.fiscalHorsepower ?? 0, 'horsepower') })
  if (input.scale === 'power') {
    if (input.fiscalHorsepower === null || input.fiscalHorsepower === undefined) return null
    if (!textInForce(Cibs_l421_122, day)) return null
    const rule = Cibs_l421_122.tarifPuissance({ dateAppreciationIn: d, puissanceIn: allowance.puissanceRetenue })
    return { tariffCents: cents(rule.tarif), e85: int(allowance.puissanceRetenue) !== input.fiscalHorsepower }
  }
  if (input.co2GramsPerKm === null || input.co2GramsPerKm === undefined) return null
  const scale = input.scale === 'wltp' ? Cibs_l421_120 : Cibs_l421_121
  if (!textInForce(scale, day)) return null
  const rule = input.scale === 'wltp' ? Cibs_l421_120.tarifWltp({ dateAppreciationIn: d, emissionsIn: allowance.emissionsRetenues }) : Cibs_l421_121.tarifNedc({ dateAppreciationIn: d, emissionsIn: allowance.emissionsRetenues })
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
    if (!textInForce(Cibs_l421_135, day)) return 0
    const rule = Cibs_l421_135.tarifPolluants({ dateAppreciationIn: date(day), categorieIn: POLLUTANT_CASES[input.pollutantCategory](UNIT) })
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
  const table = VEHICLE_TAX_LINES[form]
  const held = nearestHeldMillesime(millesime, (m) => holdsMillesime(table.module, m))
  if (!held) throw new LawNotHeldError(`les lignes de l’annexe ${form}`, `${millesime}-01-01`)
  const lineOf = (tax: 'co2' | 'pollutants') => table.lineOf(held.millesime, tax)
  const other = isOtherMillesime(held) ? ` (${formHeading(form, held, 'annexe')})` : ''
  return `lignes ${lineOf('co2')} et ${lineOf('pollutants')}${other}`
}

/** The régime déclaratif of CIBS art. D. 161-26 of each VAT regime of the register: a company that files no VAT return is at the annual one. */
const FILING_REGIMES = { normal: Cibs_d161_27.Regime.Mensuel, simplified: Cibs_d161_27.Regime.Simplifie, none: Cibs_d161_27.Regime.Annuel } as const satisfies Record<VehicleTaxVatRegime, unknown>
const FILING_FORMS = { Declaration3517S: '3517-S', Annexe3310A: '3310-A' } as const satisfies Record<Ca12_cadre_iv_types.FormulaireDesTaxesSurLesVehicules['tag'], '3310-A' | '3517-S'>

/**
 * The form the taxes are declared on, by the 3517-S of `millesime` (else
 * the nearest millésime held; `declarationDesTaxesSurLesVehicules` of the
 * Ca12 cadre IV module, notice 3517-S-NOT-SD, lines 70B and 70C): the
 * simplified regime on its yearly return 3517-S, the other regimes on the
 * annex 3310-A.
 */
function filingForm(regime: VehicleTaxVatRegime, millesime: number): '3310-A' | '3517-S' {
  const held = nearestHeldMillesime(millesime, (m) => holdsMillesime(Ca12_cadre_iv, m))
  if (!held) throw new LawNotHeldError('le formulaire de déclaration des taxes sur les véhicules', `${millesime}-01-01`)
  const law = Ca12_cadre_iv.declarationDesTaxesSurLesVehicules({ millesimeIn: millesimeIn(Ca12_cadre_iv, held.millesime, '3517-S-SD'), regimeSimplifieIn: regime === 'simplified' })
  return FILING_FORMS[law.formulaire.tag]
}

/**
 * Whether the annex 3310-A filed in `millesime` (else the nearest millésime
 * held) goes with the CA3 or is filed alone (`depotDeLAnnexe` of the A3310
 * module, notice 3310-A-SD, « IMPORTANT »): alone for a company that is not
 * liable to VAT.
 */
function annexFiledAlone(millesime: number, liableToVat: boolean): boolean {
  const held = nearestHeldMillesime(millesime, (m) => holdsMillesime(A3310_taxes, m))
  if (!held) throw new LawNotHeldError('le dépôt de l’annexe 3310-A', `${millesime}-01-01`)
  return A3310_taxes.depotDeLAnnexe({ millesimeIn: millesimeIn(A3310_taxes, held.millesime, '3310-A-SD'), redevableDeLaTvaIn: liableToVat }).modeDeDepot.tag === 'Isolement'
}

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
 * return (annual regime), in January too, on the annex 3310-A filed alone
 * (`A3310_taxes.depotDeLAnnexe`: a company not liable to VAT). A year before the texts held
 * (2025) gives a notice.
 */
export function vehicleTaxDeclaration(year: number, regime: VehicleTaxVatRegime): { month: string | null; label: string } {
  const next = year + 1
  const periodEnd = `${year}-12-31`
  const period = textInForce(Cibs_d421_48, periodEnd) ? Cibs_d421_48.periodeDeclarative({ dateAppreciationIn: date(periodEnd), regimeIn: FILING_REGIMES[regime](UNIT) }).periode : null
  if (period?.tag !== 'Present') return { month: null, label: new LawNotHeldError('la période de déclaration des taxes sur les véhicules (CIBS, art. D. 421-48)', periodEnd).message }
  const filing = { form: filingForm(regime, next) }
  if (filing.form === '3517-S') {
    return { month: null, label: `Avec la déclaration annuelle de TVA 3517-S (CA12), ${vehicleTaxLines('3517-S', next)}, de l’exercice au cours duquel l’année ${year} s’achève.` }
  }
  const due = vehicleTaxDueMonth({ year })
  const month = due ? `${due.year}-${String(due.month).padStart(2, '0')}` : null
  const when = month ? `En ${monthLabel(month)}` : 'À l’échéance de la déclaration (date non disponible dans Kledg)'
  if (annexFiledAlone(next, regime !== 'none')) {
    return { month, label: `${when}, sur l’annexe 3310-A (${vehicleTaxLines('3310-A', next)}) déposée seule, sans déclaration de TVA, par une entreprise qui n’est pas redevable de la TVA (régime annuel ; notice 3310-A-SD ; CIBS, art. D. 161-27 et A. 421-49).` }
  }
  return { month, label: `${when}, sur l’annexe 3310-A (${vehicleTaxLines('3310-A', next)}) de la déclaration de TVA de décembre ou du 4e trimestre ${year}, déposée en janvier (CIBS, art. D. 421-48 et A. 421-49).` }
}

/** The 15 000 € minoration of CIBS art. L421-111 on `asOf` (`Cibs_l421_111.parametresMinoration`); null before the text Kledg holds. */
function minorationCentsOn(asOf: string): number | null {
  return textInForce(Cibs_l421_111, asOf) ? cents(Cibs_l421_111.parametresMinoration({ dateAppreciationIn: date(asOf) }).montant) : null
}

/** Vehicles from which the incentive tax of CIBS art. L421-94, 1° bis is due on `asOf` (`Cibs_l421_94.taxeFlotte`, 100); null when no wording has that tax. */
function fleetThresholdOn(asOf: string): number | null {
  if (!textInForce(Cibs_l421_94, asOf)) return null
  const threshold = int(Cibs_l421_94.taxeFlotte({ dateAppreciationIn: date(asOf), vehiculesIn: integer(1) }).seuilVehicules)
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
