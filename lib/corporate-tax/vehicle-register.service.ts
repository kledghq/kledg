/**
 * The register of the passenger vehicles a company uses for its business
 * (company_vehicles; docs/impot-societes.md): create, change, delete, and
 * the view the "Véhicules de tourisme" page reads. It is the état
 * récapitulatif annuel of CIBS art. L. 421-164 (the technical figures that
 * set the tariff, the first registration, the period of use: art.
 * D. 421-49-1) and it feeds:
 * - the annual taxes on CO2 and pollutant emissions of each calendar year
 *   (vehicle-taxes.ts), with where and when they are declared;
 * - the cap on the depreciation of passenger cars on the corporate tax
 *   worksheet (vehicle-depreciation.ts), for an owned vehicle linked to an
 *   asset of the fixed asset register.
 *
 * Invariants owned here (also CHECK constraints of the table):
 * - the WLTP and NEDC scales need the CO2 emissions, the scale in fiscal
 *   horsepower needs the horsepower;
 * - the period of use does not end before it starts, nor start before the
 *   first registration;
 * - the linked asset is an asset of the same company, and only an owned
 *   vehicle has one;
 * - a reimbursed vehicle (holding 'reimbursed': the car of the président or
 *   of an employee whose costs the company bears by mileage allowances,
 *   CIBS art. L. 421-95, 2°) has no asset; only it names a claimant of the
 *   expense reports and kilometres by year (reimbursed-vehicles.ts).
 *
 * Kilometres of a reimbursed vehicle in a year, those of its user (CIBS
 * art. L. 421-110): the ones typed for that year on the vehicles of the same
 * claimant, added up; otherwise the kilometres of the car mileage
 * allowances (expense lines MILEAGE, CAR) of the claimant's validated
 * expense reports dated in the year; unknown otherwise, and its taxes are
 * not computed.
 * A sole proprietor (legal form EI) is exempt from both taxes (CIBS art.
 * L. 421-127 and L. 421-139): read from the company, not typed.
 *
 * Sources: CIBS art. L. 421-164 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051214908,
 * art. D. 421-49-1 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000052036847,
 * art. A. 421-45 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049803994.
 */

import { z } from 'zod'
import * as Cibs_l171_3 from '@kledg/law/Cibs_l171_3'
import { cents as centsOf, date, money, textInForce } from '@kledg/law/valeurs'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { calendarDay, centsField, optionalCalendarDay, optionalText } from '@/lib/api/zod-fields'
import { writeAuditLog } from '@/lib/audit'
import { calendarDayOf, isoDateToUtc, todayUtc } from '@/lib/utils/date'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { reimbursedMinoration, reimbursedShare, weighted, type ReimbursedMinoration } from './reimbursed-vehicles'
import {
  CO2_SCALES,
  POLLUTANT_CATEGORIES,
  RECORDED_EXEMPTIONS,
  vehicleTaxDeclaration,
  vehicleTaxesOfYear,
  vehiclesNotCovered,
  type Co2Scale,
  type VehicleExemption,
  type VehicleTaxVatRegime,
} from './vehicle-taxes'

export const VEHICLE_NOT_FOUND = 'Véhicule introuvable'
const MAX_VEHICLES = 500
const MAX_ASSETS = 200
/** First calendar year of the taxes of CIBS art. L. 421-94 (the texts Kledg holds start on 2022-01-01). */
const FIRST_TAX_YEAR = 2022
/** Calendar years shown, the current one included. */
const YEARS_SHOWN = 4
export const VEHICLE_HOLDINGS = ['owned', 'leased', 'reimbursed'] as const
export type VehicleHolding = (typeof VEHICLE_HOLDINGS)[number]
type PollutantCategory = (typeof POLLUTANT_CATEGORIES)[number]
type RecordedExemption = (typeof RECORDED_EXEMPTIONS)[number]

/** Body of POST .../corporate-tax/vehicles and PUT .../corporate-tax/vehicles/[vehicleId] (the whole vehicle). */
export const VehicleBodySchema = z.object({
  registration: z
    .string({ error: 'L’immatriculation est requise' })
    .trim()
    .min(1, 'L’immatriculation est requise')
    .max(20, '20 caractères au maximum')
    .transform((value) => value.toUpperCase()),
  label: optionalText(100),
  firstRegistrationDate: calendarDay('Date de première immatriculation invalide'),
  co2Scale: z.enum(CO2_SCALES, { error: 'Choisissez le barème de la taxe sur les émissions de CO2' }),
  co2GramsPerKm: z.number({ error: 'Émissions de CO2 invalides' }).int('Émissions de CO2 en grammes entiers').min(0, 'Émissions de CO2 invalides').max(1000, 'Émissions de CO2 invalides').nullable().optional(),
  fiscalHorsepower: z.number({ error: 'Puissance fiscale invalide' }).int('Puissance fiscale en chevaux entiers').min(0, 'Puissance fiscale invalide').max(200, 'Puissance fiscale invalide').nullable().optional(),
  e85: z.boolean().optional(),
  pollutantCategory: z.enum(POLLUTANT_CATEGORIES, { error: 'Choisissez la catégorie d’émissions de polluants' }),
  exemption: z.enum(RECORDED_EXEMPTIONS, { error: 'Exonération inconnue' }).nullable().optional(),
  usedFrom: calendarDay('Date de début d’utilisation invalide'),
  usedTo: optionalCalendarDay('Date de fin d’utilisation invalide'),
  purchasePriceCents: centsField({ min: 0, negative: 'Le prix d’acquisition ne peut pas être négatif' }).nullable().optional(),
  holding: z.enum(VEHICLE_HOLDINGS, { error: 'Indiquez si le véhicule est possédé, loué ou remboursé' }),
  fixedAssetId: z.string().max(64).nullable().optional(),
  /** reimbursed: the claimant of the expense reports whose car mileage allowances give the kilometres. */
  claimantId: z.string().max(64).nullable().optional(),
  /** reimbursed: kilometres reimbursed in France by calendar year ({"2026": 18000}), when the allowances are not in Kledg. */
  reimbursedKm: z
    .record(z.string().regex(/^\d{4}$/, 'Année invalide'), z.number({ error: 'Kilomètres invalides' }).int('Kilomètres entiers').min(0, 'Kilomètres invalides').max(1_000_000, 'Kilomètres invalides'))
    .optional(),
  /** Affectation of the vehicle, for the statement of CGI art. 54 bis ("Président, usage professionnel et privé"). */
  allocation: optionalText(200),
  /** leased: rents the company bore in each fiscal year (the year of the fiscal year), for the statement of CGI art. 54 bis. */
  rents: z
    .array(z.object({ year: z.number({ error: 'Exercice invalide' }).int('Exercice invalide').min(2000, 'Exercice invalide').max(2100, 'Exercice invalide'), amountCents: centsField({ min: 0, negative: 'Le loyer ne peut pas être négatif' }) }))
    .max(50, '50 exercices au plus')
    .optional(),
})
export type VehicleBody = z.infer<typeof VehicleBodySchema>

export interface VehicleRow {
  id: string
  registration: string
  label: string | null
  firstRegistrationDate: string
  co2Scale: Co2Scale
  co2GramsPerKm: number | null
  fiscalHorsepower: number | null
  e85: boolean
  pollutantCategory: PollutantCategory
  exemption: RecordedExemption | null
  usedFrom: string
  usedTo: string | null
  purchasePriceCents: number | null
  holding: VehicleHolding
  fixedAssetId: string | null
  fixedAssetLabel: string | null
  claimantId: string | null
  claimantName: string | null
  reimbursedKm: Record<string, number>
  /** Affectation for the statement of CGI art. 54 bis; null when not given. */
  allocation: string | null
  /** leased: rents borne by fiscal year (its year), oldest first. */
  rents: Array<{ year: number; amountCents: number }>
}

/** The kilometres of the user of a reimbursed vehicle in a year (CIBS art. L. 421-110), and where they come from. */
export interface ReimbursedKm {
  km: number
  source: 'entered' | 'expense-reports'
}

export interface VehicleYearLine {
  vehicleId: string
  registration: string
  label: string | null
  daysUsed: number
  co2Cents: number
  pollutantsCents: number
  totalCents: number
  /** Why no CO2 tax is due, null when it is. */
  co2Exemption: VehicleExemption | 'electric-or-hydrogen' | null
  pollutantsExemption: VehicleExemption | null
  e85Applied: boolean
  /** A reimbursed vehicle: the kilometres of its user and the share of the taxes (art. L. 421-110); co2Cents and pollutantsCents are already weighted. Null for a vehicle the company holds. */
  reimbursed: { km: number; source: ReimbursedKm['source']; percent: number } | null
}

export interface VehicleTaxYear {
  year: number
  daysInYear: number
  lines: VehicleYearLine[]
  /** Vehicles used that year whose taxes cannot be computed (a figure of the scale is missing). */
  notComputed: string[]
  co2Cents: number
  pollutantsCents: number
  totalCents: number
  /** Whole euros to declare (each tax rounded to the euro, 0,50 € counting for one). */
  co2Euros: number
  pollutantsEuros: number
  /** What the declaration of the CO2 tax shows besides the amount (CIBS art. A. 421-45). */
  counts: { wltp: number; nedc: number; power: number; exemptEnergy: number; exemptOther: number }
  /** The reimbursed vehicles: their weighted taxes and the minoration of art. L. 421-111 (co2Cents and pollutantsCents of the year count what is due after it); null without one. */
  reimbursed: ReimbursedMinoration | null
  declaration: { month: string | null; label: string }
}

export interface VehicleRegisterView {
  today: string
  vehicles: VehicleRow[]
  years: VehicleTaxYear[]
  /** Assets of the fixed asset register a vehicle may be linked to (matériel de transport, 2182). */
  assets: Array<{ id: string; label: string; acquisitionDate: string }>
  /** The people of the expense reports a reimbursed vehicle may name (dirigeant, associé, salarié). */
  claimants: Array<{ id: string; name: string; kind: string }>
  /** The company is a sole proprietorship: exempt from both taxes. */
  soleProprietor: boolean
  notCovered: string[]
}

const day = (value: Date) => calendarDayOf(value) as string
/**
 * The sum to declare for one tax of a calendar year, in whole euros: the
 * total of the tax over the vehicles, rounded as CIBS art. L171-3 says
 * (@kledg/law Cibs_l171_3.arrondiMontantAcquitte, read on 31 December of the year).
 */
function declaredEuros(cents: number, year: number): number {
  const asOf = `${year}-12-31`
  if (!textInForce(Cibs_l171_3, asOf)) throw new RangeError(`No rounding rule of CIBS art. L171-3 for ${year}`)
  return centsOf(Cibs_l171_3.arrondiMontantAcquitte({ dateAppreciationIn: date(asOf), montantIn: money(cents, 'amountCents') }).montantArrondi) / 100
}

const SELECT = {
  id: true,
  registration: true,
  label: true,
  firstRegistrationDate: true,
  co2Scale: true,
  co2GramsPerKm: true,
  fiscalHorsepower: true,
  e85: true,
  pollutantCategory: true,
  exemption: true,
  usedFrom: true,
  usedTo: true,
  purchasePrice: true,
  holding: true,
  fixedAssetId: true,
  fixedAsset: { select: { label: true } },
  claimantId: true,
  claimant: { select: { name: true } },
  reimbursedKm: true,
  allocation: true,
  rents: true,
} as const

type Stored = {
  id: string
  registration: string
  label: string | null
  firstRegistrationDate: Date
  co2Scale: string
  co2GramsPerKm: number | null
  fiscalHorsepower: number | null
  e85: boolean
  pollutantCategory: string
  exemption: string | null
  usedFrom: Date
  usedTo: Date | null
  purchasePrice: { toString(): string } | null
  holding: string
  fixedAssetId: string | null
  fixedAsset: { label: string } | null
  claimantId: string | null
  claimant: { name: string } | null
  reimbursedKm: unknown
  allocation: string | null
  rents: unknown
}

/** The rents by fiscal year, as stored ({"2026": 420000}, cents); anything else read as none. */
function rentsOf(value: unknown): Array<{ year: number; amountCents: number }> {
  return Object.entries(kmByYear(value))
    .map(([year, amountCents]) => ({ year: Number(year), amountCents }))
    .sort((a, b) => a.year - b.year)
}

/** The kilometres typed by year, as stored (a JSON object, CHECK of the table); anything else read as none. */
function kmByYear(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter((entry): entry is [string, number] => /^\d{4}$/.test(entry[0]) && Number.isInteger(entry[1]) && (entry[1] as number) >= 0))
}

function rowOf(v: Stored): VehicleRow {
  return {
    id: v.id,
    registration: v.registration,
    label: v.label,
    firstRegistrationDate: day(v.firstRegistrationDate),
    co2Scale: v.co2Scale as Co2Scale,
    co2GramsPerKm: v.co2GramsPerKm,
    fiscalHorsepower: v.fiscalHorsepower,
    e85: v.e85,
    pollutantCategory: v.pollutantCategory as PollutantCategory,
    exemption: v.exemption as RecordedExemption | null,
    usedFrom: day(v.usedFrom),
    usedTo: v.usedTo ? day(v.usedTo) : null,
    purchasePriceCents: v.purchasePrice === null ? null : parseCents(v.purchasePrice),
    holding: v.holding as VehicleHolding,
    fixedAssetId: v.fixedAssetId,
    fixedAssetLabel: v.fixedAsset?.label ?? null,
    claimantId: v.claimantId,
    claimantName: v.claimant?.name ?? null,
    reimbursedKm: kmByYear(v.reimbursedKm),
    allocation: v.allocation,
    rents: rentsOf(v.rents),
  }
}

/** The vehicles of a company, oldest use first. */
export async function loadVehicles(companyId: string): Promise<VehicleRow[]> {
  const rows = await prisma.companyVehicle.findMany({ where: { companyId }, orderBy: [{ usedFrom: 'asc' }, { registration: 'asc' }, { id: 'asc' }], take: MAX_VEHICLES, select: SELECT })
  return rows.map(rowOf)
}

/** Expense lines read at most for the kilometres of a year: a person files a few hundred trips a year. */
const MAX_MILEAGE_LINES = 20_000

/**
 * The kilometres of the user of each reimbursed vehicle in each year (CIBS
 * art. L. 421-110: all the vehicles of the same natural person added up):
 * the kilometres typed on the vehicles of the same claimant for that year,
 * else those of the car mileage allowances of the claimant's validated
 * expense reports dated in the year; null when neither is known.
 */
export async function loadReimbursedKm(companyId: string, vehicles: readonly VehicleRow[], years: readonly number[]): Promise<Record<string, Record<number, ReimbursedKm | null>>> {
  const reimbursed = vehicles.filter((v) => v.holding === 'reimbursed')
  if (reimbursed.length === 0 || years.length === 0) return {}
  const claimants = [...new Set(reimbursed.flatMap((v) => (v.claimantId ? [v.claimantId] : [])))]
  const first = Math.min(...years)
  const last = Math.max(...years)
  const trips =
    claimants.length === 0
      ? []
      : await prisma.expenseLine.findMany({
          where: {
            kind: 'MILEAGE',
            OR: [{ vehicleType: 'CAR' }, { vehicleType: null }],
            date: { gte: isoDateToUtc(`${first}-01-01`), lte: isoDateToUtc(`${last}-12-31`) },
            report: { companyId, status: 'VALIDATED', claimantId: { in: claimants } },
          },
          take: MAX_MILEAGE_LINES,
          select: { date: true, distanceKm: true, report: { select: { claimantId: true } } },
        })
  const fromReports = new Map<string, number>()
  for (const trip of trips) {
    const key = `${trip.report.claimantId}:${day(trip.date).slice(0, 4)}`
    fromReports.set(key, (fromReports.get(key) ?? 0) + (trip.distanceKm ?? 0))
  }
  // The user of a vehicle without claimant is the vehicle itself
  const userOf = (v: VehicleRow) => v.claimantId ?? `vehicle:${v.id}`
  const out: Record<string, Record<number, ReimbursedKm | null>> = {}
  for (const v of reimbursed) {
    out[v.id] = {}
    for (const year of years) {
      const sameUser = reimbursed.filter((other) => userOf(other) === userOf(v))
      const typed = sameUser.flatMap((other) => (other.reimbursedKm[String(year)] === undefined ? [] : [other.reimbursedKm[String(year)]]))
      const reported = v.claimantId ? fromReports.get(`${v.claimantId}:${year}`) : undefined
      out[v.id][year] = typed.length > 0 ? { km: typed.reduce((a, b) => a + b, 0), source: 'entered' } : reported !== undefined ? { km: reported, source: 'expense-reports' } : null
    }
  }
  return out
}

/** How the company declares VAT, as the vehicle taxes read it (Company.vatRegime). */
export function vehicleVatRegime(vatRegime: string | null, vatExempt: boolean): VehicleTaxVatRegime {
  if (vatExempt || vatRegime === null || vatRegime === 'franchise') return 'none'
  return vatRegime === 'simplified' ? 'simplified' : 'normal'
}

const nameOf = (v: { registration: string; label: string | null }) => (v.label ? `${v.label} (${v.registration})` : v.registration)

/** The taxes of each calendar year from the vehicles of the register (pure). */
export function vehicleTaxYears(
  vehicles: readonly VehicleRow[],
  options: { years: readonly number[]; soleProprietor: boolean; vatRegime: VehicleTaxVatRegime; reimbursedKm?: Readonly<Record<string, Readonly<Record<number, ReimbursedKm | null>>>> },
): VehicleTaxYear[] {
  return options.years.map((year) => {
    const lines: VehicleYearLine[] = []
    const notComputed: string[] = []
    const counts = { wltp: 0, nedc: 0, power: 0, exemptEnergy: 0, exemptOther: 0 }
    let daysInYear = 365
    for (const v of vehicles) {
      if (v.usedFrom > `${year}-12-31` || (v.usedTo !== null && v.usedTo < `${year}-01-01`)) continue
      const taxes = vehicleTaxesOfYear(
        { usedFrom: v.usedFrom, usedTo: v.usedTo, scale: v.co2Scale, co2GramsPerKm: v.co2GramsPerKm, fiscalHorsepower: v.fiscalHorsepower, e85: v.e85, pollutantCategory: v.pollutantCategory, exemption: options.soleProprietor ? 'sole-proprietor' : v.exemption },
        year,
      )
      if (!taxes) {
        notComputed.push(nameOf(v))
        continue
      }
      // A reimbursed vehicle: the taxes times the share of the kilometres of its user (CIBS art. L. 421-110)
      let reimbursed: VehicleYearLine['reimbursed'] = null
      if (v.holding === 'reimbursed') {
        const km = options.reimbursedKm?.[v.id]?.[year] ?? null
        const share = km === null ? null : reimbursedShare(year, km.km)
        if (km === null || share === null) {
          notComputed.push(`${nameOf(v)}${km === null ? ' (kilomètres remboursés de l’année inconnus)' : ''}`)
          continue
        }
        reimbursed = { km: km.km, source: km.source, percent: share.percent }
      }
      const co2Line = reimbursed ? weighted(taxes.co2.amountCents, reimbursed.percent) : taxes.co2.amountCents
      const pollutantsLine = reimbursed ? weighted(taxes.pollutants.amountCents, reimbursed.percent) : taxes.pollutants.amountCents
      daysInYear = taxes.daysInYear
      if (taxes.co2Exemption === 'electric-or-hydrogen') counts.exemptEnergy += 1
      else if (taxes.co2Exemption) counts.exemptOther += 1
      else counts[v.co2Scale] += 1
      lines.push({
        vehicleId: v.id,
        registration: v.registration,
        label: v.label,
        daysUsed: taxes.daysUsed,
        co2Cents: co2Line,
        pollutantsCents: pollutantsLine,
        totalCents: co2Line + pollutantsLine,
        co2Exemption: taxes.co2Exemption,
        pollutantsExemption: taxes.pollutantsExemption,
        e85Applied: taxes.e85Applied,
        reimbursed,
      })
    }
    const sum = (rows: VehicleYearLine[], key: 'co2Cents' | 'pollutantsCents') => rows.reduce((s, l) => s + l[key], 0)
    const held = lines.filter((l) => l.reimbursed === null)
    const borne = lines.filter((l) => l.reimbursed !== null)
    // The minoration of art. L. 421-111 lowers the taxes of the reimbursed vehicles only
    const minoration = borne.length > 0 ? reimbursedMinoration(year, { co2Cents: sum(borne, 'co2Cents'), pollutantsCents: sum(borne, 'pollutantsCents') }) : null
    const co2Cents = sum(held, 'co2Cents') + (minoration ? minoration.co2Cents : sum(borne, 'co2Cents'))
    const pollutantsCents = sum(held, 'pollutantsCents') + (minoration ? minoration.pollutantsCents : sum(borne, 'pollutantsCents'))
    return {
      year,
      daysInYear,
      lines,
      notComputed,
      co2Cents,
      pollutantsCents,
      totalCents: co2Cents + pollutantsCents,
      co2Euros: declaredEuros(co2Cents, year),
      pollutantsEuros: declaredEuros(pollutantsCents, year),
      counts,
      reimbursed: minoration,
      declaration: vehicleTaxDeclaration(year, options.vatRegime),
    }
  })
}

/** GET /api/companies/[id]/corporate-tax/vehicles: the register and the taxes of the last calendar years. */
export async function loadVehicleRegister(companyId: string, options: { now?: Date } = {}): Promise<VehicleRegisterView> {
  const today = day(todayUtc(options.now))
  const [company, vehicles, assets, claimantRows] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true, vatRegime: true, isVatExempt: true } }),
    loadVehicles(companyId),
    prisma.fixedAsset.findMany({
      where: { companyId, assetAccount: { code: { startsWith: '2182' } } },
      orderBy: [{ acquisitionDate: 'desc' }, { id: 'asc' }],
      take: MAX_ASSETS,
      select: { id: true, label: true, acquisitionDate: true },
    }),
    prisma.expenseClaimant.findMany({ where: { companyId }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: MAX_ASSETS, select: { id: true, name: true, kind: true } }),
  ])
  if (!company) throw new NotFoundError('Société introuvable')
  const claimants = claimantRows.map((c) => ({ id: c.id, name: c.name, kind: c.kind }))
  const currentYear = Number(today.slice(0, 4))
  const firstUse = vehicles.reduce((min, v) => Math.min(min, Number(v.usedFrom.slice(0, 4))), currentYear)
  const first = Math.max(firstUse, FIRST_TAX_YEAR, currentYear - YEARS_SHOWN + 1)
  const years: number[] = []
  for (let year = currentYear; year >= first; year -= 1) years.push(year)
  const soleProprietor = company.legalType === 'EI'
  const reimbursedKm = await loadReimbursedKm(companyId, vehicles, years)
  return {
    today,
    vehicles,
    years: vehicles.length === 0 ? [] : vehicleTaxYears(vehicles, { years, soleProprietor, vatRegime: vehicleVatRegime(company.vatRegime, company.isVatExempt), reimbursedKm }),
    claimants,
    assets: assets.map((a) => ({ id: a.id, label: a.label, acquisitionDate: day(a.acquisitionDate) })),
    soleProprietor,
    notCovered: vehiclesNotCovered(today),
  }
}

async function normalize(companyId: string, body: VehicleBody) {
  const power = body.co2Scale === 'power'
  if (power && (body.fiscalHorsepower === null || body.fiscalHorsepower === undefined)) throw new ValidationError('Indiquez la puissance fiscale du véhicule (barème en chevaux administratifs).')
  if (!power && (body.co2GramsPerKm === null || body.co2GramsPerKm === undefined)) throw new ValidationError('Indiquez les émissions de CO2 du véhicule, en grammes par kilomètre.')
  const usedTo = body.usedTo ?? null
  if (usedTo !== null && usedTo < body.usedFrom) throw new ValidationError('La fin d’utilisation ne peut pas précéder le début.')
  if (body.usedFrom < body.firstRegistrationDate) throw new ValidationError('Le début d’utilisation ne peut pas précéder la première immatriculation.')
  const fixedAssetId = body.fixedAssetId || null
  if (fixedAssetId) {
    if (body.holding !== 'owned') throw new ValidationError('Seul un véhicule possédé par la société se rattache à une immobilisation.')
    const asset = await prisma.fixedAsset.findFirst({ where: { id: fixedAssetId, companyId }, select: { id: true } })
    if (!asset) throw new ValidationError('Immobilisation introuvable pour cette société.')
  }
  const reimbursed = body.holding === 'reimbursed'
  const claimantId = reimbursed ? body.claimantId || null : null
  if (!reimbursed && (body.claimantId || Object.keys(body.reimbursedKm ?? {}).length > 0)) {
    throw new ValidationError('Les kilomètres remboursés et la personne remboursée ne concernent qu’un véhicule dont la société rembourse les frais.')
  }
  const rents = body.rents ?? []
  if (body.holding !== 'leased' && rents.some((r) => r.amountCents > 0)) throw new ValidationError('Les loyers ne concernent qu’un véhicule pris en location par la société.')
  if (new Set(rents.map((r) => r.year)).size !== rents.length) throw new ValidationError('Un seul loyer par exercice.')
  if (claimantId) {
    const claimant = await prisma.expenseClaimant.findFirst({ where: { id: claimantId, companyId }, select: { id: true } })
    if (!claimant) throw new ValidationError('Personne des notes de frais introuvable pour cette société.')
  }
  return {
    registration: body.registration,
    label: body.label ?? null,
    firstRegistrationDate: isoDateToUtc(body.firstRegistrationDate),
    co2Scale: body.co2Scale,
    co2GramsPerKm: body.co2GramsPerKm ?? null,
    fiscalHorsepower: body.fiscalHorsepower ?? null,
    e85: body.e85 ?? false,
    pollutantCategory: body.pollutantCategory,
    exemption: body.exemption ?? null,
    usedFrom: isoDateToUtc(body.usedFrom),
    usedTo: usedTo === null ? null : isoDateToUtc(usedTo),
    purchasePrice: body.purchasePriceCents === null || body.purchasePriceCents === undefined ? null : centsToDecimal(body.purchasePriceCents),
    holding: body.holding,
    fixedAssetId,
    claimantId,
    reimbursedKm: reimbursed ? (body.reimbursedKm ?? {}) : {},
    allocation: body.allocation ?? null,
    rents: body.holding === 'leased' ? Object.fromEntries(rents.map((r) => [String(r.year), r.amountCents])) : {},
  }
}

export async function createVehicle(companyId: string, body: VehicleBody, options: { userId?: string } = {}): Promise<VehicleRow> {
  const data = await normalize(companyId, body)
  const created = await prisma.companyVehicle.create({ data: { ...data, companyId, createdById: options.userId ?? null }, select: SELECT })
  await writeAuditLog('info', `Vehicle ${created.registration} added to the register`, { action: 'CREATE_COMPANY_VEHICLE', companyId, metadata: { vehicleId: created.id } })
  return rowOf(created)
}

export async function updateVehicle(companyId: string, vehicleId: string, body: VehicleBody): Promise<VehicleRow> {
  const data = await normalize(companyId, body)
  const updated = await prisma.companyVehicle.updateMany({ where: { id: vehicleId, companyId }, data })
  if (updated.count === 0) throw new NotFoundError(VEHICLE_NOT_FOUND)
  const row = await prisma.companyVehicle.findFirst({ where: { id: vehicleId, companyId }, select: SELECT })
  if (!row) throw new NotFoundError(VEHICLE_NOT_FOUND)
  await writeAuditLog('info', `Vehicle ${row.registration} changed`, { action: 'UPDATE_COMPANY_VEHICLE', companyId, metadata: { vehicleId } })
  return rowOf(row)
}

export async function deleteVehicle(companyId: string, vehicleId: string): Promise<{ id: string }> {
  const deleted = await prisma.companyVehicle.deleteMany({ where: { id: vehicleId, companyId } })
  if (deleted.count === 0) throw new NotFoundError(VEHICLE_NOT_FOUND)
  await writeAuditLog('info', 'Vehicle removed from the register', { action: 'DELETE_COMPANY_VEHICLE', companyId, metadata: { vehicleId } })
  return { id: vehicleId }
}

/**
 * The vehicle taxes of calendar year `year` a VAT return carries (annex
 * 3310-A of the CA3 of December or the fourth quarter, lines 70B and 70C of
 * the CA12; lib/vat-returns/annexes.ts): null when no vehicle of the
 * register was used that year.
 */
export async function loadVehicleTaxesOfYear(companyId: string, year: number): Promise<{ year: number; co2Cents: number; pollutantsCents: number; vehicleCount: number; notComputed: string[] } | null> {
  const [company, vehicles] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true, vatRegime: true, isVatExempt: true } }),
    loadVehicles(companyId),
  ])
  if (!company) throw new NotFoundError('Société introuvable')
  const reimbursedKm = await loadReimbursedKm(companyId, vehicles, [year])
  const [taxes] = vehicleTaxYears(vehicles, { years: [year], soleProprietor: company.legalType === 'EI', vatRegime: vehicleVatRegime(company.vatRegime, company.isVatExempt), reimbursedKm })
  if (!taxes || (taxes.lines.length === 0 && taxes.notComputed.length === 0)) return null
  return { year, co2Cents: taxes.co2Cents, pollutantsCents: taxes.pollutantsCents, vehicleCount: taxes.lines.length, notComputed: taxes.notComputed }
}

/** The register and the taxes of one calendar year, for its statement (vehicle-statement.ts); null when no vehicle was used that year. */
export async function loadVehicleTaxYear(companyId: string, year: number): Promise<{ vehicles: VehicleRow[]; taxes: VehicleTaxYear } | null> {
  const [company, vehicles] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true, vatRegime: true, isVatExempt: true } }),
    loadVehicles(companyId),
  ])
  if (!company) throw new NotFoundError('Société introuvable')
  const reimbursedKm = await loadReimbursedKm(companyId, vehicles, [year])
  const [taxes] = vehicleTaxYears(vehicles, { years: [year], soleProprietor: company.legalType === 'EI', vatRegime: vehicleVatRegime(company.vatRegime, company.isVatExempt), reimbursedKm })
  if (!taxes || (taxes.lines.length === 0 && taxes.notComputed.length === 0)) return null
  return { vehicles, taxes }
}

/**
 * Calendar years, up to the year of `asOf` and at most five back, whose
 * vehicle taxes are due (a tax above zero, or a vehicle whose tariff is
 * unknown): the deadline calendar shows their declaration (lib/deadlines).
 * None for a sole proprietor, exempt from both taxes.
 */
export async function loadVehicleTaxYears(companyId: string, asOf: string): Promise<number[]> {
  const [company, vehicles] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true, vatRegime: true, isVatExempt: true } }),
    loadVehicles(companyId),
  ])
  if (!company || company.legalType === 'EI' || vehicles.length === 0) return []
  const last = Number(asOf.slice(0, 4))
  const firstUse = vehicles.reduce((min, v) => Math.min(min, Number(v.usedFrom.slice(0, 4))), last)
  const years: number[] = []
  for (let year = Math.max(firstUse, FIRST_TAX_YEAR, last - 5); year <= last; year++) years.push(year)
  const reimbursedKm = await loadReimbursedKm(companyId, vehicles, years)
  return vehicleTaxYears(vehicles, { years, soleProprietor: false, vatRegime: vehicleVatRegime(company.vatRegime, company.isVatExempt), reimbursedKm })
    .filter((y) => y.totalCents > 0 || y.notComputed.length > 0)
    .map((y) => y.year)
}
