import { describe, expect, it } from 'vitest'
import * as Cibs_l421_94 from '@kledg/law/Cibs_l421_94'
import * as Cibs_l421_132_2 from '@kledg/law/Cibs_l421_132_2'
import { cents, date, decimal, integer, textInForce } from '@kledg/law/valeurs'
import { c3sOf, cryptoFineOf, insurancePremiumTaxOf } from '../law'
import { printedAdvertisingReturnOf, printedAdvertisingTaxOf } from '../printed-advertising'
import { otherTaxesYear, type FleetVehicle, type OtherTaxesFacts } from '../rules'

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

const held = <T,>(r: T | null): T => {
  if (r === null) throw new Error('not held')
  return r
}

/** The fleet tax of the year straight from CIBS art. L421-132-2, liable from the threshold of L421-94. */
const fleetIncentiveTax = (i: { year: number; vehicles: number; fleetSize: number; touristLowEmission: number; touristLowCarbon: number; otherLowEmission: number; otherLowCarbon: number; integratedVehicles: number; shortLeaseDays: number; renewalFleetSize: number }) => {
  const asOf = `${i.year}-12-31`
  const r = Cibs_l421_132_2.taxe({ dateAppreciationIn: date(asOf), tailleFlotteIn: decimal(i.fleetSize), tourismeFaiblesEmissionsIn: decimal(i.touristLowEmission), tourismeFaibleEmpreinteIn: decimal(i.touristLowCarbon), autreFaiblesEmissionsIn: decimal(i.otherLowEmission), autreFaibleEmpreinteIn: decimal(i.otherLowCarbon), vehiculesIntegresIn: integer(i.integratedVehicles), joursLocationsCourtesIn: decimal(i.shortLeaseDays), tailleFlotteRenouvellementIn: decimal(i.renewalFleetSize) })
  const liable = textInForce(Cibs_l421_94, asOf) !== null && Cibs_l421_94.taxeFlotte({ dateAppreciationIn: date(asOf), vehiculesIn: integer(i.vehicles) }).soumise
  return { liable, taxCents: liable ? cents(r.taxe) : 0 }
}

describe('otherTaxesYear', () => {
  it('shows nothing when no condition is met', () => {
    const y = otherTaxesYear(base({ salesCentsByYear: { 2025: 500_000_00 } }))
    expect(y.items).toEqual([])
    expect(y.deadlines).toEqual([])
  })

  it('C3S: a SASU above the allowance owes the contribution of c3sOf by 15 May', () => {
    const y = otherTaxesYear(base({ salesCentsByYear: { 2025: 25_000_000_00 } }))
    const law = held(c3sOf(2026, 'SAS', 25_000_000_00))
    const item = y.items.find((i) => i.kind === 'c3s')!
    expect(item.amountCents).toBe(law.contributionCents)
    expect(item.amountCents).toBe(9_600_00)
    expect(item.dueDate).toBe('2026-05-15')
    expect(item.sources.map((s) => s.label)).toContain('CSS, art. L137-30')
    expect(y.deadlines).toContainEqual(expect.objectContaining({ ruleId: 'c3s', key: '2026', legalDate: '2026-05-15' }))
  })

  it('C3S: an EI or an SCI is not a liable form (c3sLiableForm)', () => {
    expect(otherTaxesYear(base({ legalType: 'EI', salesCentsByYear: { 2025: 25_000_000_00 } })).items).toEqual([])
    expect(otherTaxesYear(base({ legalType: 'SCI', salesCentsByYear: { 2025: 25_000_000_00 } })).items).toEqual([])
  })

  it('C3S: an SCS is liable as a société en commandite (CSS art. L137-30, 3°), above 2^31 cents', () => {
    const y = otherTaxesYear(base({ legalType: 'SCS', salesCentsByYear: { 2025: 300_000_000_00 } }))
    const law = held(c3sOf(2026, 'SCA', 300_000_000_00))
    const item = y.items.find((i) => i.kind === 'c3s')!
    expect(item.amountCents).toBe(law.contributionCents)
    expect(item.amountCents).toBe(449_600_00)
    expect(item.sources.filter((s) => s.label === 'CSS, art. L137-30')).toHaveLength(1)
  })

  it('C3S: without a legal form, a notice instead of a silent nothing', () => {
    const y = otherTaxesYear(base({ legalType: null, salesCentsByYear: { 2025: 25_000_000_00 } }))
    expect(y.items).toEqual([])
    expect(y.notices.join(' ')).toMatch(/forme juridique de la société n’est pas renseignée/)
  })

  it('printed advertising: 1 % of the 6236 of the year before, with line 47 of the 3310-A', () => {
    const y = otherTaxesYear(base({ printedAdvertisingCentsByYear: { 2025: 50_000_00 }, salesCentsByYear: { 2024: 1_000_000_00, 2025: 1_000_000_00 } }))
    const law = held(printedAdvertisingTaxOf({ expensesYear: 2025, expensesCents: 50_000_00, turnoverExpensesYearCents: 1_000_000_00, turnoverYearBeforeCents: 1_000_000_00, vatRegistered: true }))
    const item = y.items.find((i) => i.kind === 'printed-advertising')!
    expect(law.taxCents).toBe(500_00)
    expect(item.amountCents).toBe(500_00)
    expect(item.amountLabel).toContain('ligne 47')
  })

  it('printed advertising: dated by printedAdvertisingReturn on the CA3 of March, of the first quarter or on the CA12, and in the calendar', () => {
    const facts = { printedAdvertisingCentsByYear: { 2025: 4_000_000_000 }, salesCentsByYear: { 2024: 900_000_000_00, 2025: 900_000_000_00 } }
    const monthly = otherTaxesYear(base({ ...facts, printedAdvertisingFiling: () => ({ vatRegime: 'monthly', filingDay: 19, estimated: false }) }))
    const item = monthly.items.find((i) => i.kind === 'printed-advertising')!
    expect(item).toMatchObject({ dueDate: '2026-04-19', amountCents: 40_000_000, form: '3310-A ligne 47' })
    expect(item.dueLabel).toMatch(/annexe 3310-A de la déclaration de TVA de mars 2026 \(ligne 47, code 4213/)
    expect(item.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CIBS, art. L454-34', 'CIBS, art. D454-9']))
    expect(monthly.deadlines).toContainEqual(expect.objectContaining({ ruleId: 'imprimes-publicitaires', key: '2025', legalDate: '2026-04-19', postpone: true }))
    const quarterly = otherTaxesYear(base({ ...facts, printedAdvertisingFiling: () => ({ vatRegime: 'quarterly', filingDay: 15, estimated: true }) }))
    expect(quarterly.items.find((i) => i.kind === 'printed-advertising')?.dueLabel).toMatch(/du 1er trimestre 2026.*Jour de dépôt de la CA3 indicatif/)
    const ca12 = otherTaxesYear(base({ ...facts, printedAdvertisingFiling: () => ({ vatRegime: 'simplified', exerciceEnd: '2025-12-31' }) }))
    const annual = ca12.items.find((i) => i.kind === 'printed-advertising')!
    expect(annual.form).toBe('CA12 ligne 47')
    expect(annual.dueLabel).toMatch(/Sur la CA12 de l’exercice clos le 31\/12\/2025/)
    expect(annual.dueDate).toMatch(/^2026-05-0/)
    // Regime unknown: no date, no deadline
    const unknown = otherTaxesYear(base(facts))
    expect(unknown.items.find((i) => i.kind === 'printed-advertising')?.dueDate).toBeNull()
    expect(unknown.deadlines.filter((d) => d.ruleId === 'imprimes-publicitaires')).toEqual([])
  })

  // Ordonnance n° 2023-1210, art. 41 keeps the 2024 expenses under CGI art. 302 bis MA, V (Cibs_d454_9.declarationDesDepensesDeLAnnee, maintenuParLOrdonnance2023_1210)
  it('printed advertising: the 2024 expenses cite CIBS L454-29 and the ordonnance n° 2023-1210, art. 41 through the law, the others do not', () => {
    const labels = (year: number) => printedAdvertisingReturnOf({ expensesYear: year, vatRegime: 'monthly' })?.sources.map((s) => s.label) ?? []
    const y2024 = labels(2024)
    expect(y2024).toEqual(expect.arrayContaining(['CGI, art. 302 bis MA', 'CIBS, art. L454-29', 'Ordonnance n° 2023-1210, art. 41']))
    expect(printedAdvertisingReturnOf({ expensesYear: 2024, vatRegime: 'monthly' })?.sources.find((s) => s.label === 'Ordonnance n° 2023-1210, art. 41')?.url).not.toContain('LEGIARTI000048626351')
    expect(labels(2023)).not.toContain('Ordonnance n° 2023-1210, art. 41')
    expect(labels(2025)).not.toContain('Ordonnance n° 2023-1210, art. 41')
  })

  it('insurance premium tax: a premium of 616 with an insurer abroad, on the 2787 by the 15th of the next month', () => {
    const premium = { entryId: 'e1', date: '2026-11-10', account: '6160', cents: 1_000_00, tiersId: 't1', supplier: 'Assur Lux', country: 'LU' }
    const y = otherTaxesYear(base({ year: 2026, insurancePremiums: [premium] }))
    const law = held(insurancePremiumTaxOf({ premiumDueDate: '2026-11-10', category: 'other', premiumsCents: 1_000_00, riskLocation: 'france', insurerPays: false }))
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

  it('insurance premium tax: the risk class and the place of the risk recorded give the rate; a supplier without country counts once said abroad', () => {
    const premium = { entryId: 'e1', date: '2026-02-10', account: '616000', cents: 4_000_000_000, tiersId: 't1', supplier: 'Lloyd’s Syndicate', country: 'GB' }
    const fire = otherTaxesYear(base({ insurancePremiums: [premium], insurers: [{ tiersId: 't1', category: 'fireIndustrialCommercialCraftProperty', insurerPays: false }] }))
    const law = held(insurancePremiumTaxOf({ premiumDueDate: '2026-02-10', category: 'fireIndustrialCommercialCraftProperty', premiumsCents: 4_000_000_000, riskLocation: 'france', insurerPays: false, intermediaryPays: false }))
    const item = fire.items.find((i) => i.kind === 'insurance-premium')!
    expect(item).toMatchObject({ amountCents: law.taxCents, dueDate: law.paymentDeadline, toConfirm: null })
    expect(item.detail).toContain(`${law.ratePercent} %`)
    // A risk located abroad: the law says what is due
    const abroad = held(insurancePremiumTaxOf({ premiumDueDate: '2026-02-10', category: 'other', premiumsCents: 4_000_000_000, riskLocation: 'abroad', insurerPays: false, intermediaryPays: false }))
    const away = otherTaxesYear(base({ insurancePremiums: [premium], insurers: [{ tiersId: 't1', category: 'other', insurerPays: false, riskLocation: 'abroad' }] }))
    expect(away.items.find((i) => i.kind === 'insurance-premium')?.amountCents ?? 0).toBe(abroad.exempt || !abroad.paidByInsured ? 0 : abroad.taxCents)
    // No address nor VAT number: listed, nothing computed, until the company says the insurer is established abroad
    const unknown = { ...premium, country: null }
    const asked = otherTaxesYear(base({ insurancePremiums: [unknown] }))
    expect(asked.items.some((i) => i.kind === 'insurance-premium')).toBe(false)
    expect(asked.foreignInsurers).toEqual([{ tiersId: 't1', name: 'Lloyd’s Syndicate', country: null, premiumsCents: 4_000_000_000, recorded: null }])
    expect(asked.notices).toEqual([])
    const said = otherTaxesYear(base({ insurancePremiums: [unknown], insurers: [{ tiersId: 't1', category: 'other', insurerPays: false, establishedAbroad: true }] }))
    expect(said.items.find((i) => i.kind === 'insurance-premium')?.detail).toContain('hors de France')
  })

  it('fleet tax: from 100 vehicles of the register, the amount of fleetIncentiveTax', () => {
    // 10 electric cars (pollutant category E) joined in 2025: low-emission under lowEmissionVehicle
    const vehicles: FleetVehicle[] = Array.from({ length: 120 }, (_, i) => ({ id: `v${i}`, holding: 'owned', usedFrom: i < 20 ? '2025-01-01' : '2020-01-01', usedTo: null, co2Scale: 'wltp', co2GramsPerKm: i < 10 ? 0 : 120, pollutantCategory: i < 10 ? 'E' : '1' }))
    const y = otherTaxesYear(base({ vehicles }))
    // The gap counts the 20 vehicles that joined the fleet from 2022 (CIBS art. L421-132-4, last paragraph), the renewal rate the 120
    const law = fleetIncentiveTax({ year: 2025, vehicles: 120, fleetSize: 20, touristLowEmission: 10, touristLowCarbon: 0, otherLowEmission: 0, otherLowCarbon: 0, integratedVehicles: 10, shortLeaseDays: 0, renewalFleetSize: 120 })
    const item = y.items.find((i) => i.kind === 'fleet')!
    expect(item.amountCents).toBe(law.taxCents)
    expect(item.dueLabel).toContain('janvier 2026')
    expect(item.toConfirm).toMatch(/120 véhicules du registre sans précision/)
    expect(item.sources.map((s) => s.label)).toContain('C. env., art. L224-6-2')
    expect(y.fleet.vehicles).toHaveLength(120)
    expect(y.fleet.vehicles[0]).toMatchObject({ category: 'tourist', qualification: 'low-emission', shortLease: false, readFromRegister: true })
  })

  it('fleet tax: vans, a low carbon footprint and short leases go to their inputs of fleetIncentiveTax', () => {
    const cars: FleetVehicle[] = Array.from({ length: 80 }, (_, i) => ({ id: `c${i}`, category: 'tourist', registration: `AA-${i}`, holding: 'owned', usedFrom: '2024-01-01', usedTo: null, co2Scale: 'wltp', co2GramsPerKm: i < 10 ? 0 : 130, pollutantCategory: i < 10 ? 'E' : '1', ...(i < 4 ? { qualification: 'low-carbon' as const } : {}), shortLease: false }))
    // 30 vans: 6 low-emission, 3 low-carbon, 21 others of which 5 leased for less than a year from 1 July 2025 (184 days each)
    const vans: FleetVehicle[] = Array.from({ length: 30 }, (_, i) => ({
      id: `van:${i}`,
      category: 'van',
      registration: `VA-${i}`,
      holding: 'owned',
      usedFrom: i >= 25 ? '2025-07-01' : '2023-01-01',
      usedTo: null,
      co2Scale: 'wltp',
      co2GramsPerKm: null,
      qualification: i < 6 ? 'low-emission' : i < 9 ? 'low-carbon' : 'other',
      shortLease: i >= 25,
    }))
    const y = otherTaxesYear(base({ vehicles: [...cars, ...vans] }))
    const half = 184 / 365
    const law = fleetIncentiveTax({
      year: 2025,
      vehicles: 110,
      fleetSize: 105 + 5 * half,
      touristLowEmission: 6,
      touristLowCarbon: 4,
      otherLowEmission: 6,
      otherLowCarbon: 3,
      integratedVehicles: 0,
      shortLeaseDays: 5 * 184,
      renewalFleetSize: 105 + 5 * half,
    })
    expect(law.liable).toBe(true)
    const item = y.items.find((i) => i.kind === 'fleet')!
    expect(item.amountCents).toBe(law.taxCents)
    expect(item.detail).toMatch(/80 véhicules de tourisme du registre et 30 camionnettes/)
    expect(item.detail).toMatch(/920 jours de locations de moins d’un an/)
    expect(item.toConfirm).toBeNull()
    expect(y.fleet.vehicles.find((v) => v.id === 'c0')).toMatchObject({ qualification: 'low-carbon', readFromRegister: false })
  })

  it('fleet tax: a plug-in hybrid at 50 g/km counts low-emission only once its pollutants are said within the limit; a non-WLTP car only if electric', () => {
    const car = (i: number, over: Partial<FleetVehicle>): FleetVehicle => ({ id: `v${i}`, holding: 'owned', usedFrom: '2025-01-01', usedTo: null, co2Scale: 'wltp', co2GramsPerKm: 120, pollutantCategory: '1', ...over })
    const others = Array.from({ length: 100 }, (_, i) => car(i + 10, {}))
    const qualify = (v: FleetVehicle) => otherTaxesYear(base({ vehicles: [v, ...others] })).fleet.vehicles.find((x) => x.id === v.id)?.qualification
    // WLTP 50 g/km, pollutants not said: not low-emission (C. env. art. L224-6-2 asks both), and the company is asked
    const hybrid = car(1, { co2GramsPerKm: 50 })
    expect(qualify(hybrid)).toBe('other')
    expect(otherTaxesYear(base({ vehicles: [hybrid, ...others] })).items.find((i) => i.kind === 'fleet')?.toConfirm).toMatch(/1 véhicule du registre, ni électrique ni à hydrogène/)
    expect(qualify({ ...hybrid, pollutantsWithin80Percent: true })).toBe('low-emission')
    expect(qualify(car(2, { co2GramsPerKm: 51, pollutantsWithin80Percent: true }))).toBe('other')
    // Not WLTP (NEDC): electricity or hydrogen only
    expect(qualify(car(3, { co2Scale: 'nedc', co2GramsPerKm: 0, pollutantCategory: 'E' }))).toBe('low-emission')
    expect(qualify(car(4, { co2Scale: 'nedc', co2GramsPerKm: 40, pollutantsWithin80Percent: true }))).toBe('other')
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
    const law = held(cryptoFineOf({ asOf: '2026-05-06', undeclared: 2, omissions: 0, highestValueCents: 10_000_00 }))
    expect(y.items.find((i) => i.kind === 'crypto')!.amountCents).toBe(law.fineCents)
    expect(law.fineCents).toBeGreaterThan(0)
  })
})
