/**
 * Vehicles whose costs the company bears by mileage allowances (CIBS art.
 * L. 421-95, 2°): the share of the taxes for the kilometres of their user
 * (art. L. 421-110, `companyBorneVehicleShare`), the minoration of 15 000 €
 * on their cumulated taxes (art. L. 421-111, `companyBorneVehicleMinoration`),
 * and the yearly statement of the vehicles (art. L. 421-164).
 *
 * Sources: CIBS art. L. 421-110 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044603009,
 * art. L. 421-111 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044603007,
 * art. L. 421-164 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044602853,
 * BOI-AIS-MOB-10-30-10 § 260 to 280, BOI-AIS-MOB-10-30-20 § 30 to 50.
 */

import { describe, expect, it, vi } from 'vitest'

// vehicleTaxYears is pure; its module also holds the services of the register
vi.mock('@/lib/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn() }))

import { reimbursedMinoration, reimbursedShare } from '../reimbursed-vehicles'
import { vehicleTaxYears, type ReimbursedKm, type VehicleRow } from '../vehicle-register.service'
import { vehicleStatement, vehicleStatementCsv, vehicleStatementElements } from '../vehicle-statement'
import { vehicleTaxes } from '../vehicle-taxes'

const EUR = 100

const car = (over: Partial<VehicleRow>): VehicleRow => ({
  id: 'v1',
  registration: 'AB-123-CD',
  label: 'Berline',
  firstRegistrationDate: '2023-03-01',
  co2Scale: 'wltp',
  co2GramsPerKm: 150,
  fiscalHorsepower: null,
  e85: false,
  pollutantCategory: '1',
  exemption: null,
  usedFrom: '2023-03-01',
  usedTo: null,
  purchasePriceCents: null,
  holding: 'reimbursed',
  fixedAssetId: null,
  fixedAssetLabel: null,
  claimantId: 'c1',
  claimantName: 'Camille Martin',
  reimbursedKm: {},
  allocation: null,
  rents: [],
  ...over,
})

const fullYear = (v: VehicleRow) => vehicleTaxes({ scale: v.co2Scale, co2GramsPerKm: v.co2GramsPerKm ?? undefined, fiscalHorsepower: v.fiscalHorsepower ?? undefined, pollutantCategory: v.pollutantCategory, usedFrom: '2026-01-01', usedTo: '2026-12-31' })!

const yearOf = (vehicles: VehicleRow[], km: Record<string, Record<number, ReimbursedKm | null>>) =>
  vehicleTaxYears(vehicles, { years: [2026], soleProprietor: false, vatRegime: 'simplified', reimbursedKm: km })[0]

describe('the share of art. L. 421-110 for the kilometres reimbursed', () => {
  it('reads the percentage of the law by band of kilometres', () => {
    expect(reimbursedShare(2026, 15_000)?.percent).toBe(0)
    expect(reimbursedShare(2026, 20_000)?.percent).toBe(25)
    expect(reimbursedShare(2026, 35_000)?.percent).toBe(50)
    expect(reimbursedShare(2026, 50_000)?.percent).toBe(100)
    expect(reimbursedShare(2026, 20_000)?.sources.length).toBeGreaterThan(0)
  })

  it('weights the two taxes of the car of the président by the share of his kilometres', () => {
    const v = car({})
    const taxes = fullYear(v)
    const year = yearOf([v], { v1: { 2026: { km: 20_000, source: 'expense-reports' } } })
    expect(year.lines[0].reimbursed).toEqual({ km: 20_000, source: 'expense-reports', percent: 25 })
    expect(year.lines[0].co2Cents).toBe(Math.round(taxes.co2.amountCents / 4))
    expect(year.lines[0].pollutantsCents).toBe(Math.round(taxes.pollutants.amountCents / 4))
    // Well under 15 000 €: the minoration leaves nothing due
    expect(year.reimbursed).toMatchObject({ minorationCents: 15_000 * EUR, co2Cents: 0, pollutantsCents: 0 })
    expect(year.co2Cents + year.pollutantsCents).toBe(0)
  })

  it('owes nothing up to 15 000 km and does not compute a car whose kilometres are unknown', () => {
    const v = car({})
    expect(yearOf([v], { v1: { 2026: { km: 12_000, source: 'entered' } } }).lines[0].totalCents).toBe(0)
    const unknown = yearOf([v], { v1: { 2026: null } })
    expect(unknown.lines).toHaveLength(0)
    expect(unknown.notComputed[0]).toContain('kilomètres remboursés')
  })
})

describe('the minoration of art. L. 421-111', () => {
  it('lowers the cumulated taxes of the reimbursed cars by 15 000 €, CO2 tax first', () => {
    const m = reimbursedMinoration(2026, { co2Cents: 17_000 * EUR, pollutantsCents: 500 * EUR })
    expect(m).toMatchObject({ cumulatedCents: 17_500 * EUR, minorationCents: 15_000 * EUR, co2Cents: 2_000 * EUR, pollutantsCents: 500 * EUR })
    const small = reimbursedMinoration(2026, { co2Cents: 10_000 * EUR, pollutantsCents: 6_000 * EUR })
    expect(small).toMatchObject({ co2Cents: 0, pollutantsCents: 1_000 * EUR })
  })

  it('never lowers the taxes of the vehicles the company holds', () => {
    const borne = car({ co2Scale: 'power', co2GramsPerKm: null, fiscalHorsepower: 7 })
    const held = car({ id: 'v2', registration: 'EF-456-GH', holding: 'owned', claimantId: null, claimantName: null })
    const year = yearOf([borne, held], { v1: { 2026: { km: 50_000, source: 'entered' } } })
    const borneTaxes = fullYear(borne)
    const heldTaxes = fullYear(held)
    const cumulated = borneTaxes.co2.amountCents + borneTaxes.pollutants.amountCents
    expect(cumulated).toBeGreaterThan(15_000 * EUR)
    expect(year.reimbursed?.cumulatedCents).toBe(cumulated)
    expect(year.co2Cents + year.pollutantsCents).toBe(heldTaxes.totalCents + cumulated - 15_000 * EUR)
  })
})

describe('the yearly statement of the vehicles (art. L. 421-164)', () => {
  it('reads what the statement shows from the article, then from the decree (Cibs_l421_164.elementsDeLEtat, CIBS art. D. 421-49-1)', () => {
    expect(vehicleStatementElements(2024)?.elements).toEqual(['ParametresTechniquesDuTarif', 'DatePremiereImmatriculation', 'DatePremiereImmatriculationEnFrance', 'ConditionsDAffectation', 'PeriodesDAffectation', 'MotifDExoneration'])
    expect(vehicleStatementElements(2026)?.elements).toContain('PeriodeDExoneration')
    expect(vehicleStatementElements(2026)?.sources.map((s) => s.label)).toEqual(['CIBS, art. L. 421-164', 'CIBS, art. D. 421-49-1'])
    expect(vehicleStatementElements(2021)).toBeNull()
  })

  it('lists each vehicle with its days of use, its tariff figure and the two taxes, as PDF rows and CSV', () => {
    const borne = car({})
    const exempt = car({ id: 'v3', registration: 'IJ-789-KL', holding: 'leased', claimantId: null, claimantName: null, exemption: 'rental' })
    const held = car({ id: 'v2', registration: 'EF-456-GH', holding: 'owned', claimantId: null, claimantName: null, co2Scale: 'power', co2GramsPerKm: null, fiscalHorsepower: 6 })
    const year = yearOf([exempt, borne, held], { v1: { 2026: { km: 20_000, source: 'expense-reports' } } })
    const statement = vehicleStatement([exempt, borne, held], year)
    // Exempt vehicles apart, after the taxed ones
    expect(statement.rows.map((r) => r.registration)).toEqual(['AB-123-CD', 'EF-456-GH', 'IJ-789-KL'])
    expect(statement.rows[0]).toMatchObject({ daysUsed: 365, holding: 'reimbursed', claimantName: 'Camille Martin', reimbursed: { percent: 25 } })
    expect(statement.sources.map((s) => s.label).join(' ')).toContain('L. 421-164')
    const csv = vehicleStatementCsv(statement)
    expect(csv).toContain('Jours d’utilisation dans l’année')
    expect(csv).toContain('AB-123-CD')
    expect(csv).toContain('Frais remboursés (indemnités kilométriques)')
    expect(csv).toContain('Location ou prêt aux clients')
    expect(csv).toContain('Véhicules remboursés après minoration')
    expect(csv).toContain('Total dû')
  })
})
