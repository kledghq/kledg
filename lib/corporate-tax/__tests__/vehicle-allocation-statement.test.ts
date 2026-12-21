/**
 * The statement of the passenger cars attached to the return of results
 * (CGI art. 54 bis, al. 1, applied to the impôt sur les sociétés by art.
 * 223, 3): one row per vehicle used in the exercice with its affectation,
 * the depreciation and its part above the cap of art. 39, 4, the rents of a
 * leased car; the omissions and the fine of art. 1729 B (15 € each, 150 €
 * for a statement not filed).
 *
 * Sources: CGI art. 54 bis https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044873799,
 * art. 39, 4 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542680,
 * art. 1729 B https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000043982240.
 */

import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ prisma: {} }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn() }))

import { vehicleAllocationStatement, vehicleAllocationStatementCsv, vehicleStatementWarnings } from '../vehicle-allocation-statement'
import type { DepreciatedVehicle } from '../vehicle-depreciation'
import type { VehicleRow } from '../vehicle-register.service'

const EUR = 100
const FY = { id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' }

const car = (over: Partial<VehicleRow>): VehicleRow => ({
  id: 'v1',
  registration: 'AB-123-CD',
  label: 'Berline',
  firstRegistrationDate: '2024-03-01',
  co2Scale: 'wltp',
  co2GramsPerKm: 120,
  fiscalHorsepower: null,
  e85: false,
  pollutantCategory: '1',
  exemption: null,
  usedFrom: '2024-03-01',
  usedTo: null,
  purchasePriceCents: 40_000 * EUR,
  holding: 'owned',
  fixedAssetId: 'a1',
  fixedAssetLabel: 'Berline',
  claimantId: null,
  claimantName: null,
  reimbursedKm: {},
  allocation: 'Déplacements commerciaux du président',
  rents: [],
  ...over,
})

const owned: DepreciatedVehicle = {
  vehicleId: 'v1',
  registration: 'AB-123-CD',
  label: 'Berline',
  holding: 'owned',
  scale: 'wltp',
  co2GramsPerKm: 120,
  purchasePriceCents: 40_000 * EUR,
  usedInYear: true,
  asset: { acquisitionDate: '2024-03-01', acquisitionValueCents: 33_333_33, yearDepreciationCents: 8_000 * EUR },
}

describe('vehicleAllocationStatement (CGI art. 54 bis)', () => {
  it('lists an owned car with its affectation and the part of its depreciation above the cap of art. 39, 4', () => {
    const s = vehicleAllocationStatement({ fiscalYear: FY, vehicles: [car({})], depreciated: [owned] })
    expect(s.required).toBe(true)
    // 120 g/km WLTP, acquired in 2024: cap 18 300 €; 8 000 € × (40 000 - 18 300) / 40 000 = 4 340 €
    expect(s.rows).toEqual([
      expect.objectContaining({ allocation: 'Déplacements commerciaux du président', usedFrom: '2026-01-01', usedTo: '2026-12-31', costCents: 40_000 * EUR, depreciationCents: 8_000 * EUR, capCents: 18_300 * EUR, nonDeductibleCents: 4_340 * EUR, rentCents: null }),
    ])
    expect(s.omissions).toEqual([])
    expect(s.totals).toEqual({ costCents: 40_000 * EUR, depreciationCents: 8_000 * EUR, nonDeductibleCents: 4_340 * EUR, rentCents: 0 })
    expect(s.sources.map((x) => x.label).join(' ')).toMatch(/54 bis[\s\S]*39, 4[\s\S]*1729 B/)
  })

  it('counts each missing affectation and rent as an omission at 15 €, 150 € for a statement not filed (art. 1729 B)', () => {
    const leased = car({ id: 'v2', registration: 'EF-456-GH', label: null, holding: 'leased', fixedAssetId: null, purchasePriceCents: null, allocation: null, usedFrom: '2026-07-01', rents: [{ year: 2025, amountCents: 3_000 * EUR }] })
    const s = vehicleAllocationStatement({ fiscalYear: FY, vehicles: [car({ allocation: null }), leased], depreciated: [owned] })
    expect(s.rows[1]).toMatchObject({ usedFrom: '2026-07-01', costCents: null, depreciationCents: null, nonDeductibleCents: null, rentCents: null })
    expect(s.omissions.map((o) => [o.vehicle, o.missing])).toEqual([
      ['Berline (AB-123-CD)', 'allocation'],
      ['EF-456-GH', 'allocation'],
      ['EF-456-GH', 'rent'],
    ])
    expect(s.fine.missingCents).toBe(150 * EUR)
    expect(s.fine.perOmissionCents).toBe(15 * EUR)
    // 3 × 15 € = 45 €, raised to the minimum of 60 € of art. 1729 B
    expect(s.fine.omissionsCents).toBe(60 * EUR)
  })

  it('takes the rent of the exercice of a leased car and leaves out cars not used in the exercice', () => {
    const leased = car({ id: 'v2', holding: 'leased', fixedAssetId: null, rents: [{ year: 2026, amountCents: 4_200 * EUR }] })
    const sold = car({ id: 'v3', registration: 'ZZ-999-ZZ', usedTo: '2025-06-30' })
    const s = vehicleAllocationStatement({ fiscalYear: FY, vehicles: [leased, sold], depreciated: [] })
    expect(s.rows.map((r) => r.vehicleId)).toEqual(['v2'])
    expect(s.rows[0].rentCents).toBe(4_200 * EUR)
    expect(s.totals.rentCents).toBe(4_200 * EUR)
    expect(s.omissions).toEqual([])
  })

  it('is not due without a car in the exercice', () => {
    const s = vehicleAllocationStatement({ fiscalYear: FY, vehicles: [], depreciated: [] })
    expect(s.required).toBe(false)
    expect(s.rows).toEqual([])
  })

  it('writes the CSV with the missing values to complete and a total row', () => {
    const csv = vehicleAllocationStatementCsv(vehicleAllocationStatement({ fiscalYear: FY, vehicles: [car({ allocation: null })], depreciated: [owned] }))
    const lines = csv.trim().split(/\r?\n/)
    expect(lines).toHaveLength(3)
    expect(lines[1]).toContain('À compléter')
    expect(lines[1]).toContain('4340,00')
    expect(lines[2]).toMatch(/^Total/)
  })
})

describe('vehicleStatementWarnings', () => {
  it('names the vehicles of an incomplete statement and the fine of art. 1729 B', () => {
    const s = vehicleAllocationStatement({ fiscalYear: FY, vehicles: [car({ allocation: null })], depreciated: [owned] })
    const [warning] = vehicleStatementWarnings(s, { transportAssets: 0, carAllowances: 0 })
    expect(warning).toContain('Berline (AB-123-CD) (affectation)')
    expect(warning).toContain('1729 B')
    expect(warning).toContain('15 €')
    expect(warning).toContain('150 €')
  })

  it('says nothing of a complete statement', () => {
    const s = vehicleAllocationStatement({ fiscalYear: FY, vehicles: [car({})], depreciated: [owned] })
    expect(vehicleStatementWarnings(s, { transportAssets: 1, carAllowances: 1 })).toEqual([])
  })

  it('warns when the register is empty but the books show transport equipment or car allowances', () => {
    const s = vehicleAllocationStatement({ fiscalYear: FY, vehicles: [], depreciated: [] })
    expect(vehicleStatementWarnings(s, { transportAssets: 1, carAllowances: 0 })[0]).toContain('matériel de transport (2182)')
    expect(vehicleStatementWarnings(s, { transportAssets: 0, carAllowances: 2 })[0]).toContain('indemnités kilométriques')
    expect(vehicleStatementWarnings(s, { transportAssets: 0, carAllowances: 0 })).toEqual([])
  })
})
