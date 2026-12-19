import { describe, expect, it } from 'vitest'
import { annex3310A, c3sContribution, cryptoAssetAccountsFine, fleetIncentiveTax, insurancePremiumTax, printedAdvertisingTax } from '@kledg/law'
import { c3sLegalFormOf, otherTaxesYear, type FleetVehicle, type OtherTaxesFacts } from '../rules'

const base = (over: Partial<OtherTaxesFacts> = {}): OtherTaxesFacts => ({
  year: 2026,
  today: '2026-03-01',
  legalType: 'SASU',
  salesCentsByYear: {},
  vatRegistered: true,
  printedAdvertisingCentsByYear: {},
  insurancePremiums: [],
  insurers: [],
  vehicles: [],
  vehicleDeclaration: (y) => ({ month: `${y + 1}-01`, label: `Sur la déclaration de TVA de janvier ${y + 1} (annexe 3310-A).` }),
  exercices: [],
  crypto: [],
  ...over,
})

const held = <T extends { applicable: boolean }>(r: T) => {
  if (!r.applicable) throw new Error('not held')
  return r as Extract<T, { applicable: true }>
}

describe('otherTaxesYear', () => {
  it('shows nothing when no condition is met', () => {
    const y = otherTaxesYear(base({ salesCentsByYear: { 2025: 500_000_00 } }))
    expect(y.items).toEqual([])
    expect(y.deadlines).toEqual([])
  })

  it('C3S: a SASU above the allowance owes the contribution of c3sContribution by 15 May', () => {
    const y = otherTaxesYear(base({ salesCentsByYear: { 2025: 25_000_000_00 } }))
    const law = held(c3sContribution({ year: 2026, legalForm: 'SAS', turnoverCents: 25_000_000_00 }))
    const item = y.items.find((i) => i.kind === 'c3s')!
    expect(item.amountCents).toBe(law.contributionCents)
    expect(item.amountCents).toBe(9_600_00)
    expect(item.dueDate).toBe('2026-05-15')
    expect(item.sources.map((s) => s.label)).toContain('CSS, art. L137-30')
    expect(y.deadlines).toContainEqual(expect.objectContaining({ ruleId: 'c3s', key: '2026', legalDate: '2026-05-15' }))
  })

  it('C3S: an EI is not a liable form', () => {
    expect(c3sLegalFormOf('EI')).toBe('other')
    expect(otherTaxesYear(base({ legalType: 'EI', salesCentsByYear: { 2025: 25_000_000_00 } })).items).toEqual([])
  })

  it('printed advertising: 1 % of the 6236 of the year before, with line 47 of the 3310-A', () => {
    const y = otherTaxesYear(base({ printedAdvertisingCentsByYear: { 2025: 50_000_00 }, salesCentsByYear: { 2024: 1_000_000_00, 2025: 1_000_000_00 } }))
    const law = held(printedAdvertisingTax({ expensesYear: 2025, expensesCents: 50_000_00, turnoverExpensesYearCents: 1_000_000_00, turnoverYearBeforeCents: 1_000_000_00, vatRegistered: true }))
    const annex = annex3310A({ millesime: 2026, printedAdvertisingBaseCents: 50_000_00 })
    const item = y.items.find((i) => i.kind === 'printed-advertising')!
    expect(law.taxCents).toBe(500_00)
    expect(annex.available && annex.line47).toBe(500)
    expect(item.amountCents).toBe(500_00)
    expect(item.amountLabel).toContain('ligne 47')
  })

  it('insurance premium tax: a premium of 616 with an insurer abroad, on the 2787 by the 15th of the next month', () => {
    const premium = { entryId: 'e1', date: '2026-11-10', account: '6160', cents: 1_000_00, tiersId: 't1', supplier: 'Assur Lux', country: 'LU' }
    const y = otherTaxesYear(base({ year: 2026, insurancePremiums: [premium] }))
    const law = held(insurancePremiumTax({ premiumDueDate: '2026-11-10', category: 'other', premiumsCents: 1_000_00, riskLocation: 'france', subscriberEstablishedInFrance: true, insurerPays: false }))
    const item = y.items.find((i) => i.kind === 'insurance-premium')!
    expect(item.amountCents).toBe(law.taxCents)
    expect(item.dueDate).toBe(law.paymentDeadline)
    expect(item.toConfirm).toContain('Assur Lux')
    expect(y.foreignInsurers).toEqual([{ tiersId: 't1', name: 'Assur Lux', country: 'LU', premiumsCents: 1_000_00, recorded: null }])
    expect(y.deadlines).toContainEqual(expect.objectContaining({ ruleId: 'tsca-2787', key: '2026-11', legalDate: law.paymentDeadline }))
  })

  it('insurance premium tax: nothing when the insurer has a representative that pays it', () => {
    const premium = { entryId: 'e1', date: '2026-11-10', account: '6160', cents: 1_000_00, tiersId: 't1', supplier: 'Assur Lux', country: 'LU' }
    const y = otherTaxesYear(base({ insurancePremiums: [premium], insurers: [{ tiersId: 't1', category: 'other', insurerPays: true }] }))
    expect(y.items).toEqual([])
    expect(y.foreignInsurers[0].recorded).toEqual({ tiersId: 't1', category: 'other', insurerPays: true })
  })

  it('fleet tax: from 100 vehicles of the register, the amount of fleetIncentiveTax', () => {
    const vehicles: FleetVehicle[] = Array.from({ length: 120 }, (_, i) => ({ id: `v${i}`, holding: 'owned', usedFrom: i < 20 ? '2025-01-01' : '2020-01-01', usedTo: null, co2Scale: 'wltp', co2GramsPerKm: i < 10 ? 0 : 120 }))
    const y = otherTaxesYear(base({ vehicles }))
    const law = held(fleetIncentiveTax({ year: 2025, vehicles: 120, fleetSize: 120, touristLowEmission: 10, touristLowCarbon: 0, otherLowEmission: 0, otherLowCarbon: 0, integratedVehicles: 10, shortLeaseDays: 0 }))
    const item = y.items.find((i) => i.kind === 'fleet')!
    expect(item.amountCents).toBe(law.taxCents)
    expect(item.dueLabel).toContain('janvier 2026')
  })

  it('fleet tax: nothing under 100 vehicles', () => {
    const vehicles: FleetVehicle[] = Array.from({ length: 5 }, (_, i) => ({ id: `v${i}`, holding: 'owned', usedFrom: '2020-01-01', usedTo: null, co2Scale: 'wltp', co2GramsPerKm: 120 }))
    expect(otherTaxesYear(base({ vehicles })).items).toEqual([])
  })

  it('3916-bis: asks for each exercice whose return falls in the year, then dates the form with the return', () => {
    const exercices = [{ endDate: '2025-12-31', returnDueDate: '2026-05-05' }]
    const asked = otherTaxesYear(base({ exercices }))
    expect(asked.cryptoQuestions).toEqual([{ exerciceEnd: '2025-12-31', returnDueDate: '2026-05-05', answer: null }])
    expect(asked.items).toEqual([])
    const none = otherTaxesYear(base({ exercices, crypto: [{ exerciceEnd: '2025-12-31', foreignAccounts: 0, declared: false }] }))
    expect(none.items).toEqual([])
    const held2 = otherTaxesYear(base({ exercices, crypto: [{ exerciceEnd: '2025-12-31', foreignAccounts: 2, declared: false }] }))
    const item = held2.items.find((i) => i.kind === 'crypto')!
    expect(item.dueDate).toBe('2026-05-05')
    expect(item.amountCents).toBeNull()
    expect(held2.deadlines).toContainEqual(expect.objectContaining({ ruleId: '3916-bis', key: '2025-12-31', legalDate: '2026-05-05' }))
  })

  it('3916-bis: once the return is due without it, the fine of cryptoAssetAccountsFine', () => {
    const exercices = [{ endDate: '2025-12-31', returnDueDate: '2026-05-05' }]
    const y = otherTaxesYear(base({ today: '2026-06-01', exercices, crypto: [{ exerciceEnd: '2025-12-31', foreignAccounts: 2, declared: false, highestValueCents: 10_000_00 }] }))
    const law = held(cryptoAssetAccountsFine({ asOf: '2026-05-06', undeclared: 2, omissions: 0, highestValueCents: 10_000_00 }))
    expect(y.items.find((i) => i.kind === 'crypto')!.amountCents).toBe(law.fineCents)
    expect(law.fineCents).toBeGreaterThan(0)
  })
})
