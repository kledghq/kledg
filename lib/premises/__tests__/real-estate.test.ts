/**
 * The real-estate taxes of a year (lib/premises/rules.ts realEstateYear),
 * each from its @kledg/law function: taxe foncière of owned premises (CGI
 * art. 1400, 1415) and its payment (CGI art. 1730), taxe d'habitation of a
 * furnished dwelling (CGI art. 1407), tax on vacant dwellings (CGI art.
 * 232, 2023 to 2026), occupation of dwellings (CGI art. 1418, 1770
 * terdecies), works (CGI art. 1406, 1729 C), tax on offices in
 * Île-de-France (CGI art. 231 ter), taxe de 3 % (CGI art. 990 D to 990 G).
 * Amounts above 2^31 cents where they are amounts.
 */

import { describe, expect, it } from 'vitest'
import { commercialWastelandTax, developmentTax, tascom } from '@kledg/law'
import { realEstateYear, type RealEstateCompany, type RealEstatePremises } from '../rules'
import { RealEstateSchema } from '../schemas'

const BIG = 3_000_000_000_00 // 3 billion euros, far above 2^31 cents

const company = (over: Partial<RealEstateCompany> = {}): RealEstateCompany => ({ today: '2026-06-01', totalAssetsCents: 80_000_000, associatesAbove1Percent: 1, ...over })
const office = (over: Partial<RealEstatePremises> = {}): RealEstatePremises => ({ id: 'o', label: 'Bureau de Paris', occupancy: 'owned', startOn: '2025-03-01', endOn: null, realEstate: null, ...over })

describe('taxe foncière (CGI art. 1400, 1415, 1730)', () => {
  it('is the company’s for owned premises held on 1 January, charged to 63512 by 447, payable by 15 October before the avis', () => {
    const year = realEstateYear(2026, [office()], company())
    expect(year.propertyTax).toEqual([
      expect.objectContaining({ premisesId: 'o', chargeAccount: { number: '63512', label: 'Taxes foncières' }, creditAccount: expect.objectContaining({ number: '447' }), payment: expect.objectContaining({ estimated: true, lastDayWithoutSurcharge: '2026-10-15', ratePercent: 10, surchargeCents: 0 }) }),
    ])
    expect(year.deadlines).toContainEqual(expect.objectContaining({ ruleId: 'taxe-fonciere', legalDate: '2026-10-15', estimated: true, postpone: true }))
  })

  it('is not the company’s for premises bought after 1 January, nor for a rented office', () => {
    expect(realEstateYear(2026, [office({ startOn: '2026-02-01' })], company()).propertyTax).toEqual([])
    expect(realEstateYear(2026, [office({ occupancy: 'lease' })], company()).propertyTax).toEqual([])
  })

  it('takes the avis entered and warns of the 10 % surcharge of a late payment, on a large amount', () => {
    const avis = { year: 2026, tax: 'propertyTax' as const, amountCents: BIG, assessedOn: '2026-08-31', paidOn: '2026-11-02' }
    const year = realEstateYear(2026, [office({ realEstate: { notices: [avis] } })], company({ today: '2026-11-10' }))
    expect(year.propertyTax[0].payment).toEqual(expect.objectContaining({ estimated: false, amountCents: BIG, surchargeCents: BIG / 10 }))
    expect(year.penalties).toEqual([expect.objectContaining({ cents: BIG / 10 })])
  })

  it('counts the surcharge of an avis still unpaid after its last day', () => {
    const avis = { year: 2026, tax: 'propertyTax' as const, amountCents: 120_000, assessedOn: '2026-08-31', paidOn: null }
    expect(realEstateYear(2026, [office({ realEstate: { notices: [avis] } })], company({ today: '2026-10-20' })).penalties).toEqual([expect.objectContaining({ cents: 12_000 })])
    expect(realEstateYear(2026, [office({ realEstate: { notices: [avis] } })], company({ today: '2026-10-15' })).penalties).toEqual([])
  })
})

describe('taxe d’habitation of a secondary residence (CGI art. 1407)', () => {
  it('applies to a furnished dwelling at the company’s disposal on 1 January, rented or owned, paid by 15 December before the avis', () => {
    const flat = office({ id: 'f', label: 'Studio du dirigeant', occupancy: 'lease', realEstate: { furnishedNotMainResidence: true } })
    const year = realEstateYear(2026, [flat], company())
    expect(year.housingTax).toEqual([expect.objectContaining({ premisesId: 'f', payment: expect.objectContaining({ lastDayWithoutSurcharge: '2026-12-15', estimated: true }) })])
    expect(year.deadlines).toContainEqual(expect.objectContaining({ ruleId: 'taxe-habitation-rs', legalDate: '2026-12-15' }))
  })
})

describe('tax on vacant dwellings (CGI art. 232)', () => {
  const vacant = (over: Record<string, unknown> = {}) => office({ startOn: '2020-01-01', realEstate: { dwelling: true, vacantSince: '2024-06-01', vacancyTaxInstituted: true, rentalValueCents: 500_000, ...over } })

  it('is 17 % of the rental value the first year it is due, 34 % afterwards', () => {
    expect(realEstateYear(2026, [vacant()], company()).vacancyTax).toEqual([expect.objectContaining({ ratePercent: 17, taxCents: 85_000 })])
    expect(realEstateYear(2026, [vacant({ vacantSince: '2023-06-01' })], company()).vacancyTax).toEqual([expect.objectContaining({ ratePercent: 34, taxCents: 170_000 })])
    expect(realEstateYear(2026, [vacant({ vacancyFirstTaxedYear: 2024 })], company()).vacancyTax).toEqual([expect.objectContaining({ ratePercent: 34 })])
  })

  it('is not due outside the communes of the decree', () => {
    expect(realEstateYear(2026, [vacant({ vacancyTaxInstituted: false })], company()).vacancyTax).toEqual([])
  })

  it('says it is not covered from 2027', () => {
    const year = realEstateYear(2027, [vacant()], company({ today: '2027-03-01' }))
    expect(year.vacancyTax).toEqual([])
    expect(year.notices.some((n) => n.includes('2023 à 2026') && n.includes('1406 bis'))).toBe(true)
  })
})

describe('occupation of the dwellings (CGI art. 1418, 1770 terdecies)', () => {
  const dwelling = (over: Record<string, unknown> = {}) => office({ realEstate: { dwelling: true, ...over } })

  it('is due by 30 June for a dwelling never declared, with a fine of 150 € per local once the day passed', () => {
    const before = realEstateYear(2026, [dwelling()], company({ today: '2026-06-01' }))
    expect(before.occupancy).toEqual(expect.objectContaining({ dueDate: '2026-06-30', finePerPremisesCents: 15_000, fineCents: 0 }))
    expect(before.deadlines).toContainEqual(expect.objectContaining({ ruleId: 'occupation-logements', legalDate: '2026-06-30' }))
    const after = realEstateYear(2026, [dwelling()], company({ today: '2026-07-02' }))
    expect(after.occupancy?.fineCents).toBe(15_000)
    expect(after.penalties).toEqual([expect.objectContaining({ cents: 15_000 })])
  })

  it('is not due when nothing changed since the last declaration, and due again after a change', () => {
    expect(realEstateYear(2026, [dwelling({ occupancyDeclaredOn: '2025-05-10' })], company()).occupancy).toBeNull()
    expect(realEstateYear(2026, [dwelling({ occupancyDeclaredOn: '2025-05-10', occupancyChangedOn: '2025-09-01' })], company()).occupancy).not.toBeNull()
  })

  it('bears no fine when declared in time this year', () => {
    const year = realEstateYear(2026, [dwelling({ occupancyDeclaredOn: '2026-05-20' })], company({ today: '2026-08-01' }))
    expect(year.occupancy).toEqual(expect.objectContaining({ fineCents: 0, premises: [expect.objectContaining({ declaredOn: '2026-05-20' })] }))
    expect(year.penalties).toEqual([])
  })
})

describe('works declared within ninety days (CGI art. 1406, 1729 C)', () => {
  const works = (filedOn: string | null) => office({ realEstate: { changes: [{ label: 'Extension', completedOn: '2026-01-10', filedOn }] } })

  it('dates the declaration ninety days after completion, as a deadline while not filed', () => {
    const year = realEstateYear(2026, [works(null)], company({ today: '2026-02-01' }))
    expect(year.changes).toEqual([expect.objectContaining({ dueDate: '2026-04-10', late: false, fineCents: 0 })])
    expect(year.deadlines).toContainEqual(expect.objectContaining({ ruleId: 'declaration-1406', legalDate: '2026-04-10' }))
  })

  it('a late filing bears the fine of 150 € and delays a temporary exemption', () => {
    const year = realEstateYear(2026, [works('2026-06-01')], company())
    expect(year.changes).toEqual([expect.objectContaining({ late: true, fineCents: 15_000, exemptionResumesOn: '2028-01-01' })])
    expect(year.penalties).toEqual([expect.objectContaining({ cents: 15_000 })])
    expect(year.deadlines.filter((d) => d.ruleId === 'declaration-1406')).toEqual([])
  })
})

describe('tax on offices in Île-de-France (CGI art. 231 ter)', () => {
  const idf = (surface: number) => office({ realEstate: { idf: { district: 1, offices: surface } } })

  it('taxes 300 m² of offices of the first district in 2026 at the tariff of the text, return 6705-B before 1 March', () => {
    const year = realEstateYear(2026, [idf(300)], company())
    expect(year.idfOfficeTax).toEqual([expect.objectContaining({ exempt: false, rateCents: 2_611, taxCents: 783_300, returnDueDate: '2026-02-28' })])
    expect(year.deadlines).toContainEqual(expect.objectContaining({ ruleId: 'taxe-bureaux-idf', legalDate: '2026-02-28', postpone: true }))
  })

  it('exempts offices under 100 m²', () => {
    const year = realEstateYear(2026, [idf(80)], company())
    expect(year.idfOfficeTax).toEqual([expect.objectContaining({ exempt: true, taxCents: 0 })])
    expect(year.deadlines.filter((d) => d.ruleId === 'taxe-bureaux-idf')).toEqual([])
  })

  it('says the tariffs of 2027 are not set and computes no amount', () => {
    const year = realEstateYear(2027, [idf(300)], company({ today: '2027-01-10' }))
    expect(year.idfOfficeTax).toEqual([expect.objectContaining({ exempt: false, taxCents: null, rateCents: null })])
    expect(year.notices.some((n) => n.includes('ne fixe pas encore les tarifs de 2027'))).toBe(true)
  })

  it('says there is no rule for 2024', () => {
    const year = realEstateYear(2024, [office({ startOn: '2020-01-01', realEstate: { idf: { district: 1, offices: 300 } } })], company({ today: '2024-03-01' }))
    expect(year.idfOfficeTax).toEqual([])
    expect(year.notices.some((n) => n.includes('à partir de 2025'))).toBe(true)
  })
})

describe('taxe de 3 % and its 2746 (CGI art. 990 D to 990 G)', () => {
  it('exempts a company whose only building serves its own business, with no 2746 deadline', () => {
    const year = realEstateYear(2026, [office({ realEstate: { marketValueCents: 50_000_000 } })], company())
    expect(year.tax3Percent).toEqual(expect.objectContaining({ exemption: 'minorRealEstateAssets', liable: false, returnDue: false }))
    expect(year.deadlines.filter((d) => d.ruleId === '2746')).toEqual([])
  })

  it('makes a company whose let buildings are most of its assets liable, unless it files the 2746 by 15 May', () => {
    const let_ = office({ realEstate: { marketValueCents: BIG, ownBusinessUse: false } })
    const year = realEstateYear(2027, [let_], company({ today: '2027-01-10', totalAssetsCents: BIG + 100 }))
    expect(year.tax3Percent).toEqual(expect.objectContaining({ liable: true, taxCents: BIG * 0.03, exemptWithAnnualReturn: true, returnDueDate: '2027-05-15' }))
    expect(year.deadlines).toContainEqual(expect.objectContaining({ ruleId: '2746', legalDate: '2027-05-15', postpone: true }))
  })

  it('says when the assets are unknown (no exercice closed)', () => {
    const year = realEstateYear(2026, [office({ realEstate: { marketValueCents: 50_000_000 } })], company({ totalAssetsCents: null }))
    expect(year.notices.some((n) => n.includes('aucun exercice clos'))).toBe(true)
    expect(year.deadlines).toContainEqual(expect.objectContaining({ ruleId: '2746', condition: expect.stringContaining('actif') }))
  })
})

describe('RealEstateSchema', () => {
  it('reads an avis and a change, and rejects a wrong district', () => {
    expect(RealEstateSchema.parse({ notices: [{ year: 2026, tax: 'propertyTax', amountCents: 100, assessedOn: '2026-08-31', paidOn: '' }], changes: [{ label: 'Véranda', completedOn: '2026-01-10' }] })).toEqual({
      notices: [{ year: 2026, tax: 'propertyTax', amountCents: 100, assessedOn: '2026-08-31', paidOn: null }],
      changes: [{ label: 'Véranda', completedOn: '2026-01-10', filedOn: null }],
    })
    expect(RealEstateSchema.safeParse({ idf: { district: 5 } }).success).toBe(false)
  })
})

it('says nothing for a company that only rents an office', () => {
  const year = realEstateYear(2026, [office({ occupancy: 'lease' })], company())
  expect([year.propertyTax, year.housingTax, year.vacancyTax, year.changes, year.idfOfficeTax, year.deadlines, year.penalties, year.notices]).toEqual([[], [], [], [], [], [], [], []])
  expect([year.occupancy, year.tax3Percent]).toEqual([null, null])
})

describe('TASCOM, tax on commercial wastelands and taxe d’aménagement', () => {
  const shop = (over: Partial<RealEstatePremises> = {}): RealEstatePremises => ({ id: 's', label: 'Magasin', occupancy: 'lease', startOn: '2020-01-01', endOn: null, realEstate: RealEstateSchema.parse({ retail: { salesAreaM2: 1_000, openedFrom1960: true, retailTurnoverCents: 300_000_000 } }), ...over })

  it('TASCOM: a shop of 1 000 m² with 3 M€ of retail sales owes the tax of tascom by 15 June', () => {
    const law = tascom({ year: 2027, salesAreaM2: 1_000, openedFrom1960: true, turnoverCents: 300_000_000 })
    if (!law.applicable) throw new Error('not held')
    const year = realEstateYear(2027, [shop()], company({ today: '2027-02-01' }))
    expect(year.tascom).toEqual([expect.objectContaining({ premisesId: 's', taxCents: law.taxCents, deadline: law.deadline, turnoverFromBooks: false })])
    expect(law.taxCents).toBe(574_000)
    expect(year.deadlines).toContainEqual(expect.objectContaining({ ruleId: 'tascom', key: '2027-s', legalDate: '2027-06-14' }))
  })

  it('TASCOM: under 400 m² nothing shows; without turnover, the 707 of the year before as an estimate', () => {
    expect(realEstateYear(2027, [shop({ realEstate: RealEstateSchema.parse({ retail: { salesAreaM2: 300, openedFrom1960: true, retailTurnoverCents: 300_000_000 } }) })], company()).tascom).toEqual([])
    const fromBooks = realEstateYear(2027, [shop({ realEstate: RealEstateSchema.parse({ retail: { salesAreaM2: 1_000, openedFrom1960: true } }) })], company({ salesOfGoodsPreviousYearCents: 300_000_000 }))
    expect(fromBooks.tascom[0]).toEqual(expect.objectContaining({ turnoverFromBooks: true, turnoverCents: 300_000_000 }))
    expect(fromBooks.deadlines.find((d) => d.ruleId === 'tascom')?.estimated).toBe(true)
    const unknown = realEstateYear(2027, [shop({ realEstate: RealEstateSchema.parse({ retail: { salesAreaM2: 1_000, openedFrom1960: true } }) })], company())
    expect(unknown.tascom).toEqual([])
    expect(unknown.notices.some((n) => n.includes('TASCOM 2027'))).toBe(true)
  })

  it('friches: owned premises without activity for two years in a commune that instituted it, 10 % of the rental value the first year', () => {
    const law = commercialWastelandTax({ asOf: '2027-01-01', instituted: true, valuedUnder1498: true, yearsWithoutActivity: 2, unoccupied: true, vacancyBeyondControl: false, taxYearRank: 1, baseCents: 1_000_000 })
    if (!law.applicable) throw new Error('not held')
    const p = office({ startOn: '2015-01-01', realEstate: RealEstateSchema.parse({ rentalValueCents: 1_000_000, wasteland: { inactiveSince: '2024-06-01', instituted: true } }) })
    const year = realEstateYear(2027, [p], company({ today: '2027-02-01' }))
    expect(year.wastelandTax).toEqual([expect.objectContaining({ premisesId: 'o', taxYearRank: 1, ratePercent: law.ratePercent, taxCents: law.taxCents })])
    expect(law.taxCents).toBe(100_000)
    expect(year.deadlines.some((d) => d.ruleId === 'taxe-friches')).toBe(true)
    // Not instituted: nothing
    const free = office({ startOn: '2015-01-01', realEstate: RealEstateSchema.parse({ rentalValueCents: 1_000_000, wasteland: { inactiveSince: '2024-06-01', instituted: false } }) })
    expect(realEstateYear(2027, [free], company()).wastelandTax).toEqual([])
  })

  it('taxe d’aménagement: the tax of each part is the base of developmentTax by the rate voted (developmentTaxAmount), beyond 2^31 cents', () => {
    // A logistics hub of 900 000 m² in Île-de-France: a base far beyond 2^31 cents
    const law = developmentTax({ permitDate: '2026-03-01', completionDate: '2026-11-15', ileDeFrance: true, areaM2: 900_000, premises: 'other', communalRatePercent: 5, departmentalRatePercent: 2.5, regionRatePercent: 1, affectsSubsoil: false })
    if (!law.applicable) throw new Error('not held')
    expect(law.baseCents).toBeGreaterThan(2 ** 31)
    const hub = (permit: Record<string, unknown>) =>
      realEstateYear(2026, [office({ startOn: '2015-01-01', realEstate: RealEstateSchema.parse({ changes: [{ label: 'Hub', completedOn: '2026-11-15', permit: { permitDate: '2026-03-01', areaM2: 900_000, premises: 'other', ileDeFrance: true, departmentalRatePercent: 2.5, regionRatePercent: 1, affectsSubsoil: false, ...permit } }] }) })], company()).developmentTax[0]
    const line = hub({ communalRatePercent: 5 })
    expect(line.baseCents).toBe(law.baseCents)
    expect(line.communalTaxCents).toBe(Math.round(law.baseCents * 0.05))
    expect(line.departmentalTaxCents).toBe(Math.round(law.baseCents * 0.025))
    expect(line.regionTaxCents).toBe(Math.round(law.baseCents * 0.01))
    expect(line.taxCents).toBe(line.communalTaxCents + line.departmentalTaxCents + line.regionTaxCents)
    expect(line.taxCents).toBe(Math.round((law.baseCents * 8.5) / 100))
    expect(line).toMatchObject({ communalRateBp: 500, communalRateByDefault: false, communalMinRateBp: 100, communalMaxRateBp: 500, departmentalMaxRateBp: 250, regionalMaxRateBp: 100, ratesWithinBounds: true })
    // No deliberation where the tax applies by right: 1 % for the commune (CGI art. 1635 quater L)
    const byRight = hub({ communalRatePercent: null })
    expect(byRight).toMatchObject({ communalRateBp: 100, communalRateByDefault: true, communalTaxCents: Math.round(law.baseCents * 0.01) })
    // Not instituted by right and no deliberation: no communal part
    expect(hub({ communalRatePercent: null, instituteByRight: false })).toMatchObject({ communalRateBp: 0, communalTaxCents: 0 })
    // 8 % is out of bounds, except in a raised sector (up to 20 %, art. 1635 quater N)
    expect(hub({ communalRatePercent: 8 }).ratesWithinBounds).toBe(false)
    expect(hub({ communalRatePercent: 8, raisedSector: true })).toMatchObject({ ratesWithinBounds: true, communalMaxRateBp: 2000 })
  })

  it('taxe d’aménagement: the base and archaeology tax of developmentTax, declared within ninety days of completion', () => {
    const law = developmentTax({ permitDate: '2026-03-01', completionDate: '2026-11-15', ileDeFrance: false, areaM2: 200, premises: 'industrialWarehouseOrParking', communalRatePercent: 5, departmentalRatePercent: 2.5, affectsSubsoil: true })
    if (!law.applicable) throw new Error('not held')
    const p = office({
      startOn: '2015-01-01',
      realEstate: RealEstateSchema.parse({ changes: [{ label: 'Entrepôt', completedOn: '2026-11-15', permit: { permitDate: '2026-03-01', areaM2: 200, premises: 'industrialWarehouseOrParking', ileDeFrance: false, communalRatePercent: 5, departmentalRatePercent: 2.5, affectsSubsoil: true } }] }),
    })
    const year = realEstateYear(2026, [p], company())
    const communal = Math.round((law.baseCents * 5) / 100)
    const departmental = Math.round((law.baseCents * 2.5) / 100)
    expect(year.developmentTax).toEqual([expect.objectContaining({ baseCents: law.baseCents, communalTaxCents: communal, departmentalTaxCents: departmental, regionTaxCents: 0, taxCents: communal + departmental, archaeologyTaxCents: law.archaeologyTaxCents, declarationDeadline: '2027-02-13', declaredOn: null })])
    expect(law.baseCents).toBe(9_300_000)
    expect(year.deadlines).toContainEqual(expect.objectContaining({ ruleId: 'taxe-amenagement', key: 'o-0', legalDate: '2027-02-13' }))
    expect(realEstateYear(2028, [p], company()).developmentTax).toEqual([])
  })
})
