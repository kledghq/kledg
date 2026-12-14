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
 *   vehicle has one.
 * A sole proprietor (legal form EI) is exempt from both taxes (CIBS art.
 * L. 421-127 and L. 421-139): read from the company, not typed.
 *
 * Sources: CIBS art. L. 421-164 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051214908,
 * art. D. 421-49-1 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000052036847,
 * art. A. 421-45 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049803994.
 */

import { z } from 'zod'
import { cibsTaxRoundedToEuro } from '@kledg/law'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { calendarDay, centsField, optionalCalendarDay, optionalText } from '@/lib/api/zod-fields'
import { writeAuditLog } from '@/lib/audit'
import { calendarDayOf, isoDateToUtc, todayUtc } from '@/lib/utils/date'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import {
  CO2_SCALES,
  POLLUTANT_CATEGORIES,
  RECORDED_EXEMPTIONS,
  vehicleTaxDeclaration,
  vehicleTaxesOfYear,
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
export const VEHICLE_HOLDINGS = ['owned', 'leased'] as const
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
  holding: z.enum(VEHICLE_HOLDINGS, { error: 'Indiquez si le véhicule est possédé ou loué' }),
  fixedAssetId: z.string().max(64).nullable().optional(),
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
  declaration: { month: string | null; label: string }
}

export interface VehicleRegisterView {
  today: string
  vehicles: VehicleRow[]
  years: VehicleTaxYear[]
  /** Assets of the fixed asset register a vehicle may be linked to (matériel de transport, 2182). */
  assets: Array<{ id: string; label: string; acquisitionDate: string }>
  /** The company is a sole proprietorship: exempt from both taxes. */
  soleProprietor: boolean
  notCovered: readonly string[]
}

/** What the register does not compute, shown with it (page, MCP tool). */
// LAW-MISSING: companyBorneVehicleShare and companyBorneVehicleMinoration (CIBS L421-110, L421-111) need the kilometres reimbursed per natural person and the de minimis state, which the register does not hold; a parameter function for the 15 000 € minoration would let the copy cite it. The fleet tax of L421-94, 1° bis (100 vehicles) is not written in @kledg/law.
export const VEHICLES_NOT_COVERED: readonly string[] = [
  'Les véhicules de salariés ou de dirigeants dont la société prend en charge les frais (CIBS, art. L. 421-95, 2°) : pourcentage selon les kilomètres remboursés (art. L. 421-110) et minoration du cumul des taxes (art. L. 421-111).',
  'Une exonération qui ne vaut que pour une partie de la période d’utilisation : saisissez le véhicule sur deux lignes, une par période.',
  'Les plafonds des aides de minimis auxquels certaines exonérations sont subordonnées.',
  'L’exonération des véhicules hybrides de 2022 à 2024 (CIBS, art. L. 421-125 dans sa rédaction antérieure à 2025) : elle n’est pas appliquée, retirez-la vous-même des taxes de ces années.',
  'Un véhicule immobilisé ou mis en fourrière à la demande des pouvoirs publics (art. L. 421-96) : retirez ces jours de la période d’utilisation.',
  'La taxe annuelle incitative des flottes de 100 véhicules et plus (art. L. 421-94, 1° bis) et la taxe sur les véhicules lourds de transport de marchandises.',
  'Le dépôt de la déclaration et le paiement : Kledg calcule, vous déclarez sur impots.gouv.fr.',
]

const day = (value: Date) => calendarDayOf(value) as string
/**
 * The sum to declare for one tax of a calendar year, in whole euros: the
 * total of the tax over the vehicles, rounded as CIBS art. L171-3 says
 * (@kledg/law cibsTaxRoundedToEuro, read on 31 December of the year).
 */
function declaredEuros(cents: number, year: number): number {
  const law = cibsTaxRoundedToEuro({ asOf: `${year}-12-31`, amountCents: cents })
  if (!law.applicable) throw new RangeError(`No rounding rule of CIBS art. L171-3 for ${year}`)
  return law.amountCents / 100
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
  }
}

/** The vehicles of a company, oldest use first. */
export async function loadVehicles(companyId: string): Promise<VehicleRow[]> {
  const rows = await prisma.companyVehicle.findMany({ where: { companyId }, orderBy: [{ usedFrom: 'asc' }, { registration: 'asc' }, { id: 'asc' }], take: MAX_VEHICLES, select: SELECT })
  return rows.map(rowOf)
}

/** How the company declares VAT, as the vehicle taxes read it (Company.vatRegime). */
export function vehicleVatRegime(vatRegime: string | null, vatExempt: boolean): VehicleTaxVatRegime {
  if (vatExempt || vatRegime === null || vatRegime === 'franchise') return 'none'
  return vatRegime === 'simplified' ? 'simplified' : 'normal'
}

const nameOf = (v: { registration: string; label: string | null }) => (v.label ? `${v.label} (${v.registration})` : v.registration)

/** The taxes of each calendar year from the vehicles of the register (pure). */
export function vehicleTaxYears(vehicles: readonly VehicleRow[], options: { years: readonly number[]; soleProprietor: boolean; vatRegime: VehicleTaxVatRegime }): VehicleTaxYear[] {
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
      daysInYear = taxes.daysInYear
      if (taxes.co2Exemption === 'electric-or-hydrogen') counts.exemptEnergy += 1
      else if (taxes.co2Exemption) counts.exemptOther += 1
      else counts[v.co2Scale] += 1
      lines.push({
        vehicleId: v.id,
        registration: v.registration,
        label: v.label,
        daysUsed: taxes.daysUsed,
        co2Cents: taxes.co2.amountCents,
        pollutantsCents: taxes.pollutants.amountCents,
        totalCents: taxes.totalCents,
        co2Exemption: taxes.co2Exemption,
        pollutantsExemption: taxes.pollutantsExemption,
        e85Applied: taxes.e85Applied,
      })
    }
    const co2Cents = lines.reduce((s, l) => s + l.co2Cents, 0)
    const pollutantsCents = lines.reduce((s, l) => s + l.pollutantsCents, 0)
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
      declaration: vehicleTaxDeclaration(year, options.vatRegime),
    }
  })
}

/** GET /api/companies/[id]/corporate-tax/vehicles: the register and the taxes of the last calendar years. */
export async function loadVehicleRegister(companyId: string, options: { now?: Date } = {}): Promise<VehicleRegisterView> {
  const today = day(todayUtc(options.now))
  const [company, vehicles, assets] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true, vatRegime: true, isVatExempt: true } }),
    loadVehicles(companyId),
    prisma.fixedAsset.findMany({
      where: { companyId, assetAccount: { code: { startsWith: '2182' } } },
      orderBy: [{ acquisitionDate: 'desc' }, { id: 'asc' }],
      take: MAX_ASSETS,
      select: { id: true, label: true, acquisitionDate: true },
    }),
  ])
  if (!company) throw new NotFoundError('Société introuvable')
  const currentYear = Number(today.slice(0, 4))
  const firstUse = vehicles.reduce((min, v) => Math.min(min, Number(v.usedFrom.slice(0, 4))), currentYear)
  const first = Math.max(firstUse, FIRST_TAX_YEAR, currentYear - YEARS_SHOWN + 1)
  const years: number[] = []
  for (let year = currentYear; year >= first; year -= 1) years.push(year)
  const soleProprietor = company.legalType === 'EI'
  return {
    today,
    vehicles,
    years: vehicles.length === 0 ? [] : vehicleTaxYears(vehicles, { years, soleProprietor, vatRegime: vehicleVatRegime(company.vatRegime, company.isVatExempt) }),
    assets: assets.map((a) => ({ id: a.id, label: a.label, acquisitionDate: day(a.acquisitionDate) })),
    soleProprietor,
    notCovered: VEHICLES_NOT_COVERED,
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
  const [taxes] = vehicleTaxYears(vehicles, { years: [year], soleProprietor: company.legalType === 'EI', vatRegime: vehicleVatRegime(company.vatRegime, company.isVatExempt) })
  if (!taxes || (taxes.lines.length === 0 && taxes.notComputed.length === 0)) return null
  return { year, co2Cents: taxes.co2Cents, pollutantsCents: taxes.pollutantsCents, vehicleCount: taxes.lines.length, notComputed: taxes.notComputed }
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
  return vehicleTaxYears(vehicles, { years, soleProprietor: false, vatRegime: vehicleVatRegime(company.vatRegime, company.isVatExempt) })
    .filter((y) => y.totalCents > 0 || y.notComputed.length > 0)
    .map((y) => y.year)
}
