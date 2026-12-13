/**
 * Rules added with the register of vehicles and the new inputs of the
 * worksheet, each compared with the Catala rule of @kledg/law:
 * - annual taxes on vehicles under the three CO2 scales, the E85 allowance
 *   and the exemptions (CIBS art. L. 421-119-1 to L. 421-144);
 * - depreciation of passenger cars above the cap (CGI art. 39, 4);
 * - interest of the partners' current accounts (CGI art. 39, 1, 3°);
 * - carry-back ceiling net of the distributed and exempt profit, and the
 *   figures of form 2039-SD (CGI art. 220 quinquies);
 * - debt waivers of art. 39, 1, 9° in the limit of art. 209, I;
 * - credits A07 to A16 and the contribution sur les revenus locatifs on the
 *   relevé 2571-SD.
 *
 * Sources: CIBS art. L. 421-120 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051212913,
 * art. L. 421-125 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051212893,
 * CGI art. 39 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542680,
 * art. 209 (2020-12-31 to 2023-12-30) https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000042909650,
 * art. 220 quinquies https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053560738,
 * notice n° 2571-NOT-SD 2026.
 */

import { describe, expect, it } from 'vitest'
import {
  carryBack,
  deficitCarryForward,
  isInstalment2571,
  partnerInterestLimit,
  vehicleCo2TariffNedc,
  vehicleCo2TariffPower,
  vehicleCo2TariffWltp,
  vehicleDepreciationCap,
  vehicleE85Allowance,
  vehiclePollutantTariff,
} from '@kledg/law'
import { scheduleAcomptes } from '../acomptes'
import { manualAdjustments, MANUAL_KINDS, type ManualKind, type ManualLine } from '../adjustments'
import { corporateTaxChecks, type CheckInput } from '../checks'
import { computeCorporateTax, type ComputeInput } from '../compute'
import { carryBackForm2039 } from '../forms'
import { partnerInterest } from '../partner-interest'
import { durationOf, REDUCED_RATE_PROFIT_CEILING_CENTS } from '../rules'
import { vehicleDepreciationAdjustments, type DepreciatedVehicle } from '../vehicle-depreciation'
import { vehicleTaxDeclaration, vehicleTaxes, vehicleTaxesOfYear } from '../vehicle-taxes'

const EUR = 100
const YEAR = durationOf('2026-01-01', '2026-12-31')
const CLOSING = '2026-12-31'

const CHECKS_BASE: CheckInput = { drafts: { count: 0, numbers: [] }, unreconciled: { count: 0, totalCents: 0 }, yearInProgress: false, unanswered: [], deficitsKnown: true, otherDividendsCents: 0, unreachableSubsidiaries: 0, receptionsCents: 0, foreignTaxCents: 0, taxGroupCents: 0, acomptes: { recordedCents: 0, bookedCents: 0 } }
const checksOf = (over: Partial<CheckInput>) => corporateTaxChecks({ ...CHECKS_BASE, ...over })

function applicable<T extends { applicable: boolean }>(result: T): Extract<T, { applicable: true }> {
  if (!result.applicable) throw new Error('rule not applicable')
  return result as Extract<T, { applicable: true }>
}

describe('annual taxes on vehicles: scales, E85, exemptions', () => {
  const year2025 = { usedFrom: '2025-01-01', usedTo: '2025-12-31', pollutantCategory: '1' as const }

  it('takes the yearly tariff of the scale the vehicle falls under', () => {
    const wltp = vehicleTaxes({ ...year2025, scale: 'wltp', co2GramsPerKm: 120 })
    const nedc = vehicleTaxes({ ...year2025, scale: 'nedc', co2GramsPerKm: 120 })
    const power = vehicleTaxes({ ...year2025, scale: 'power', fiscalHorsepower: 7 })
    expect(wltp?.co2.amountCents).toBe(applicable(vehicleCo2TariffWltp({ asOf: '2025-06-30', emissions: 120 })).tariffCents)
    expect(nedc?.co2.amountCents).toBe(applicable(vehicleCo2TariffNedc({ asOf: '2025-06-30', emissions: 120 })).tariffCents)
    expect(power?.co2.amountCents).toBe(applicable(vehicleCo2TariffPower({ asOf: '2025-06-30', horsepower: 7 })).tariffCents)
    // The same emissions cost more under the NEDC scale, whose thresholds are lower.
    expect(nedc!.co2.amountCents).toBeGreaterThan(wltp!.co2.amountCents)
    expect(wltp?.pollutants.amountCents).toBe(applicable(vehiclePollutantTariff({ asOf: '2025-06-30', category: '1' })).tariffCents)
  })

  it('answers nothing when the figure of the scale is missing', () => {
    expect(vehicleTaxes({ ...year2025, scale: 'wltp' })).toBeNull()
    expect(vehicleTaxes({ ...year2025, scale: 'nedc', fiscalHorsepower: 7 })).toBeNull()
    expect(vehicleTaxes({ ...year2025, scale: 'power', co2GramsPerKm: 120 })).toBeNull()
  })

  it('takes 40 % off the emissions or 2 CV off the power of an E85 vehicle, not above 250 g/km or 12 CV (L. 421-125)', () => {
    const allowance = applicable(vehicleE85Allowance({ asOf: '2025-06-30', e85: true, emissions: 133, horsepower: 7 }))
    expect(allowance).toMatchObject({ allowanceProvided: true, emissions: 79.8, horsepower: 5 })
    const e85 = vehicleTaxes({ ...year2025, scale: 'wltp', co2GramsPerKm: 133, e85: true })
    expect(e85).toMatchObject({ e85Applied: true })
    expect(e85?.co2.amountCents).toBe(applicable(vehicleCo2TariffWltp({ asOf: '2025-06-30', emissions: 79.8 })).tariffCents)
    expect(e85!.co2.amountCents).toBeLessThan(vehicleTaxes({ ...year2025, scale: 'wltp', co2GramsPerKm: 133 })!.co2.amountCents)
    const power = vehicleTaxes({ ...year2025, scale: 'power', fiscalHorsepower: 7, e85: true })
    expect(power?.co2.amountCents).toBe(applicable(vehicleCo2TariffPower({ asOf: '2025-06-30', horsepower: 5 })).tariffCents)
    // Above the thresholds the vehicle keeps its figures.
    const heavy = vehicleTaxes({ ...year2025, scale: 'wltp', co2GramsPerKm: 260, e85: true })
    expect(heavy?.co2.amountCents).toBe(vehicleTaxes({ ...year2025, scale: 'wltp', co2GramsPerKm: 260 })?.co2.amountCents)
    const strong = vehicleTaxes({ ...year2025, scale: 'power', fiscalHorsepower: 13, e85: true })
    expect(strong?.co2.amountCents).toBe(vehicleTaxes({ ...year2025, scale: 'power', fiscalHorsepower: 13 })?.co2.amountCents)
  })

  it('exempts from both taxes a vehicle whose use is exempt, and from the CO2 tax an electric one', () => {
    for (const exemption of ['wheelchair', 'rental', 'public-transport', 'agricultural', 'driving-school-or-competition', 'short-rental', 'vat-exempt-activity', 'sole-proprietor'] as const) {
      const taxes = vehicleTaxes({ ...year2025, scale: 'wltp', co2GramsPerKm: 150, exemption })
      expect(taxes, exemption).toMatchObject({ co2Exemption: exemption, pollutantsExemption: exemption, totalCents: 0 })
    }
    const electric = vehicleTaxes({ ...year2025, scale: 'wltp', co2GramsPerKm: 0, pollutantCategory: 'E' })
    expect(electric).toMatchObject({ co2Exemption: 'electric-or-hydrogen', pollutantsExemption: null, totalCents: 0 })
  })

  it('cuts the period of use to the calendar year', () => {
    const vehicle = { usedFrom: '2025-07-01', usedTo: null, scale: 'wltp' as const, co2GramsPerKm: 120, pollutantCategory: '1' as const }
    expect(vehicleTaxesOfYear(vehicle, 2024)).toBeNull()
    expect(vehicleTaxesOfYear(vehicle, 2025)).toMatchObject({ daysUsed: 184, daysInYear: 365 })
    expect(vehicleTaxesOfYear(vehicle, 2026)).toMatchObject({ daysUsed: 365 })
    expect(vehicleTaxesOfYear({ ...vehicle, usedTo: '2026-01-31' }, 2026)).toMatchObject({ daysUsed: 31 })
  })

  it('says where and when the taxes are declared, by VAT regime', () => {
    expect(vehicleTaxDeclaration(2026, 'normal')).toMatchObject({ month: '2027-01' })
    expect(vehicleTaxDeclaration(2026, 'normal').label).toContain('3310-A')
    expect(vehicleTaxDeclaration(2026, 'simplified').label).toContain('3517')
    expect(vehicleTaxDeclaration(2026, 'none').label).toContain('3310-A')
  })
})

describe('depreciation of passenger cars above the cap (CGI art. 39, 4)', () => {
  const vehicle = (over: Partial<DepreciatedVehicle> = {}): DepreciatedVehicle => ({
    registration: 'AB-123-CD',
    label: 'Berline',
    holding: 'owned',
    scale: 'wltp',
    co2GramsPerKm: 120,
    purchasePriceCents: null,
    usedInYear: true,
    asset: { acquisitionDate: '2024-03-01', acquisitionValueCents: 40_000 * EUR, yearDepreciationCents: 8_000 * EUR },
    ...over,
  })

  it('adds back the depreciation on the price above the cap, like the law', () => {
    const law = applicable(vehicleDepreciationCap({ asOf: CLOSING, acquiredOn: '2024-03-01', co2GramsPerKm: 120, wltp: true, acquisitionPriceCents: 40_000 * EUR, depreciationCents: 8_000 * EUR }))
    // Cap 18 300 €: 8 000 € x (40 000 - 18 300) / 40 000 = 4 340 €.
    expect(law).toMatchObject({ capCents: 18_300 * EUR, nonDeductibleCents: 4_340 * EUR })
    const r = vehicleDepreciationAdjustments([vehicle()], CLOSING)
    expect(r.rows).toEqual([{ registration: 'AB-123-CD', label: 'Berline', priceCents: 40_000 * EUR, capCents: law.capCents, depreciationCents: 8_000 * EUR, nonDeductibleCents: law.nonDeductibleCents }])
    expect(r.adjustments).toMatchObject([{ id: 'vehicles-depreciation', kind: 'reintegration', amountCents: 4_340 * EUR, form: { simplified: '318', normal: 'WE' }, source: 'cgi39' }])
  })

  it('follows the caps of the emissions: 30 000 € under 20 g, 20 300 € under 50 g, 9 900 € for the most emitting', () => {
    for (const [co2, wltp] of [[0, true], [15, true], [40, true], [120, true], [200, true], [140, false]] as const) {
      const law = applicable(vehicleDepreciationCap({ asOf: CLOSING, acquiredOn: '2024-03-01', co2GramsPerKm: co2, wltp, acquisitionPriceCents: 40_000 * EUR, depreciationCents: 8_000 * EUR }))
      const r = vehicleDepreciationAdjustments([vehicle({ co2GramsPerKm: co2, scale: wltp ? 'wltp' : 'nedc' })], CLOSING)
      expect(r.nonDeductibleCents, `${co2} g`).toBe(law.nonDeductibleCents)
      expect(r.rows[0].capCents).toBe(law.capCents)
    }
    expect(vehicleDepreciationAdjustments([vehicle({ co2GramsPerKm: 15 })], CLOSING).rows[0].capCents).toBe(30_000 * EUR)
    expect(vehicleDepreciationAdjustments([vehicle({ co2GramsPerKm: 40 })], CLOSING).rows[0].capCents).toBe(20_300 * EUR)
    expect(vehicleDepreciationAdjustments([vehicle({ co2GramsPerKm: 200 })], CLOSING).rows[0].capCents).toBe(9_900 * EUR)
  })

  it('takes the price typed on the vehicle before the value of the asset, and adds nothing under the cap', () => {
    const typed = vehicleDepreciationAdjustments([vehicle({ purchasePriceCents: 48_000 * EUR })], CLOSING)
    expect(typed.rows[0].priceCents).toBe(48_000 * EUR)
    expect(typed.nonDeductibleCents).toBe(applicable(vehicleDepreciationCap({ asOf: CLOSING, acquiredOn: '2024-03-01', co2GramsPerKm: 120, wltp: true, acquisitionPriceCents: 48_000 * EUR, depreciationCents: 8_000 * EUR })).nonDeductibleCents)
    const cheap = vehicleDepreciationAdjustments([vehicle({ asset: { acquisitionDate: '2024-03-01', acquisitionValueCents: 15_000 * EUR, yearDepreciationCents: 3_000 * EUR } })], CLOSING)
    expect(cheap).toMatchObject({ nonDeductibleCents: 0, adjustments: [] })
  })

  it('adds the vehicles up on one line and holds amounts above 2^31 cents', () => {
    const big = vehicle({ registration: 'ZZ-999-ZZ', label: null, asset: { acquisitionDate: '2024-03-01', acquisitionValueCents: 100_000_000 * EUR, yearDepreciationCents: 25_000_000 * EUR } })
    const r = vehicleDepreciationAdjustments([vehicle(), big], CLOSING)
    const law = applicable(vehicleDepreciationCap({ asOf: CLOSING, acquiredOn: '2024-03-01', co2GramsPerKm: 120, wltp: true, acquisitionPriceCents: 100_000_000 * EUR, depreciationCents: 25_000_000 * EUR }))
    expect(law.nonDeductibleCents).toBeGreaterThan(2 ** 31)
    expect(r.adjustments).toHaveLength(1)
    expect(r.adjustments[0].amountCents).toBe(4_340 * EUR + law.nonDeductibleCents)
  })

  it('lists apart what it cannot compute: leased, not linked to an asset, emissions unknown', () => {
    const r = vehicleDepreciationAdjustments(
      [
        vehicle({ registration: 'LE-001-AS', label: null, holding: 'leased', asset: null }),
        vehicle({ registration: 'NO-001-AS', label: null, asset: null }),
        vehicle({ registration: 'NO-002-CO', label: null, scale: 'power', co2GramsPerKm: null }),
        vehicle({ registration: 'OU-001-TT', label: null, holding: 'leased', asset: null, usedInYear: false }),
      ],
      CLOSING,
    )
    expect(r).toMatchObject({ rows: [], adjustments: [], leased: ['LE-001-AS'], notComputed: [{ registration: 'NO-001-AS', reason: 'no-asset' }, { registration: 'NO-002-CO', reason: 'no-emissions' }] })
    const check = checksOf({ vehicles: { assetsCents: 0, taxBookedCents: 0, registered: 3, leased: r.leased, notComputed: r.notComputed } }).find((c) => c.id === 'vehicle-depreciation')
    expect(check).toMatchObject({ severity: 'warning', link: { page: 'impot-societes/vehicules' } })
    expect(check?.items).toHaveLength(3)
  })
})

describe('interest of the partners’ current accounts (CGI art. 39, 1, 3°)', () => {
  const base = { closing: CLOSING, duration: YEAR, interestPaidCents: 6_000 * EUR, averageLoansCents: 100_000 * EUR, rateBp: 477, capitalPaidUp: true as boolean | null }

  it('adds back the interest above the limit rate, like the law', () => {
    const law = applicable(partnerInterestLimit({ asOf: CLOSING, interestPaidCents: 6_000 * EUR, sumsLentCents: 100_000 * EUR, limitRate: 0.0477, yearFraction: 1, capitalFullyPaidUp: true }))
    // 100 000 € at 4,77 % = 4 770 €: 1 230 € of the 6 000 € are added back.
    expect(law).toMatchObject({ interestAtLimitRateCents: 4_770 * EUR, deductibleCents: 4_770 * EUR, nonDeductibleCents: 1_230 * EUR })
    const r = partnerInterest(base)
    expect(r.result).toEqual({ interestAtLimitRateCents: law.interestAtLimitRateCents, deductibleCents: law.deductibleCents, nonDeductibleCents: law.nonDeductibleCents, capitalAssumedPaidUp: false })
    expect(r.adjustments).toMatchObject([{ id: 'partner-interest', kind: 'reintegration', amountCents: 1_230 * EUR, form: { simplified: '330', normal: 'XZ' }, memo: { simplified: '247', amountCents: 1_230 * EUR } }])
  })

  it('adds nothing back under the limit, and everything when the capital is not paid up', () => {
    expect(partnerInterest({ ...base, interestPaidCents: 4_000 * EUR })).toMatchObject({ result: { nonDeductibleCents: 0 }, adjustments: [] })
    const unpaid = partnerInterest({ ...base, capitalPaidUp: false })
    expect(unpaid.result?.nonDeductibleCents).toBe(6_000 * EUR)
    expect(unpaid.adjustments[0].hint).toContain('entièrement libéré')
    const unknown = partnerInterest({ ...base, capitalPaidUp: null })
    expect(unknown.result).toMatchObject({ nonDeductibleCents: 1_230 * EUR, capitalAssumedPaidUp: true })
  })

  it('prorates the limit over a short or long exercice', () => {
    const six = partnerInterest({ ...base, duration: durationOf('2026-07-01', '2026-12-31') })
    const law = applicable(partnerInterestLimit({ asOf: CLOSING, interestPaidCents: 6_000 * EUR, sumsLentCents: 100_000 * EUR, limitRate: 0.0477, yearFraction: 0.5, capitalFullyPaidUp: true }))
    expect(six.result?.interestAtLimitRateCents).toBe(law.interestAtLimitRateCents)
    expect(six.result?.nonDeductibleCents).toBe(3_615 * EUR)
  })

  it('computes nothing without interest, sums or rate, and holds amounts above 2^31 cents', () => {
    expect(partnerInterest({ ...base, interestPaidCents: 0 })).toMatchObject({ result: null, adjustments: [] })
    expect(partnerInterest({ ...base, averageLoansCents: null })).toMatchObject({ result: null, adjustments: [] })
    expect(partnerInterest({ ...base, rateBp: null })).toMatchObject({ result: null, adjustments: [] })
    const big = partnerInterest({ ...base, interestPaidCents: 60_000_000 * EUR, averageLoansCents: 1_000_000_000 * EUR })
    expect(big.result?.interestAtLimitRateCents).toBe(47_700_000 * EUR)
    expect(big.adjustments[0].amountCents).toBe(12_300_000 * EUR)
  })
})

describe('carry-back: the profit distributed or exempt leaves the ceiling (CGI art. 220 quinquies)', () => {
  function input(over: Partial<ComputeInput> = {}): ComputeInput {
    return { regime: 'normal', duration: YEAR, accountingResultCents: 0, adjustments: [], credits: [], deficitsOpeningCents: 0, turnoverCents: 500_000 * EUR, capitalPaidUp: true, naturalPersons75: true, ...over }
  }
  const previous = { profitCents: 200_000 * EUR, reducedRate: true, ceilingCents: REDUCED_RATE_PROFIT_CEILING_CENTS }

  it('carries back within the previous profit less what was distributed or excluded, like the law', () => {
    for (const [deficit, profit, distributed, excluded] of [
      [300_000, 200_000, 50_000, 0],
      [300_000, 200_000, 50_000, 30_000],
      [300_000, 200_000, 250_000, 0],
      [30_000_000, 25_000_000, 1_000_000, 500_000],
      [800_000, 30_000_000, 29_500_000, 0],
    ] as const) {
      const c = computeCorporateTax(input({ accountingResultCents: -deficit * EUR, carryBack: { requestedCents: deficit * EUR, distributedCents: distributed * EUR, excludedCents: excluded * EUR, previous: { ...previous, profitCents: profit * EUR } } }))
      const law = applicable(carryBack({ asOf: CLOSING, deficitCents: deficit * EUR, optionCents: deficit * EUR, previousProfitCents: profit * EUR, distributedCents: distributed * EUR, excludedCents: excluded * EUR }))
      expect(c.carryBack?.carriedBackCents, `${deficit}/${profit}/${distributed}/${excluded}`).toBe(law.carriedBackCents)
      expect(c.deficits.createdCents).toBe(law.carriedForwardCents)
    }
  })

  it('gives the figures of form 2039-SD in whole euros', () => {
    const c = computeCorporateTax(input({ accountingResultCents: -300_000 * EUR, carryBack: { requestedCents: 300_000 * EUR, distributedCents: 50_000 * EUR, excludedCents: 30_000 * EUR, previous } }))
    const form = carryBackForm2039(c.carryBack, CLOSING)
    expect(form?.refundAfter).toBe('2031-12-31')
    expect(Object.fromEntries(form!.lines.map((l) => [l.id, l.euros]))).toEqual({
      deficit: 300_000,
      'previous-profit': 200_000,
      distributed: 50_000,
      excluded: 30_000,
      'imputation-base': 120_000,
      'legal-cap': 1_000_000,
      'carried-back': 120_000,
      'carried-forward': 180_000,
      receivable: Math.round(c.carryBack!.receivableCents / 100),
    })
    expect(carryBackForm2039(null, CLOSING)).toBeNull()
    const unknown = computeCorporateTax(input({ accountingResultCents: -300_000 * EUR, carryBack: { requestedCents: 300_000 * EUR, previous: null } }))
    expect(carryBackForm2039(unknown.carryBack, CLOSING)).toBeNull()
  })
})

describe('manual lines that feed the new inputs', () => {
  const line = (kind: ManualKind, euros: number): ManualLine => ({ id: kind, kind, label: kind, amountCents: euros * EUR })
  const context = (closing: string) => ({ closing, turnoverCents: 1_000_000 * EUR })

  it('counts the waivers of art. 39, 1, 9° only under the text of art. 209, I that names them', () => {
    const lines = [line('debt-waiver', 100_000), line('debt-waiver-39-1-9', 400_000)]
    for (const [closing, counted] of [['2020-12-30', false], ['2020-12-31', true], ['2022-12-31', true], ['2023-12-30', true], ['2023-12-31', false], ['2026-12-31', false]] as const) {
      const r = manualAdjustments(lines, context(closing))
      expect(r.article39Waivers, closing).toEqual({ cents: 400_000 * EUR, counted })
      expect(r.debtWaiversCents, closing).toBe((counted ? 500_000 : 100_000) * EUR)
      const law = deficitCarryForward({ asOf: closing, taxResultCents: 3_000_000 * EUR, openingDeficitsCents: 9_000_000 * EUR, procedureWaiversCents: 100_000 * EUR, article39WaiversCents: 400_000 * EUR })
      const plain = deficitCarryForward({ asOf: closing, taxResultCents: 3_000_000 * EUR, openingDeficitsCents: 9_000_000 * EUR, procedureWaiversCents: 100_000 * EUR })
      if (law.applicable && plain.applicable) expect(law.limitCents > plain.limitCents, closing).toBe(counted)
    }
    expect(manualAdjustments([line('debt-waiver', 1)], context(CLOSING)).article39Waivers).toBeNull()
    const check = checksOf({ article39Waivers: { cents: 400_000 * EUR, counted: false } }).find((c) => c.id === 'debt-waivers-39')
    expect(check).toMatchObject({ severity: 'warning' })
  })

  it('reads the carry-back parts, the rents and the credits of the relevés', () => {
    const r = manualAdjustments([line('carry-back', 10_000), line('carry-back-distributed', 4_000), line('carry-back-excluded', 1_000), line('rental-income', 24_000), line('acompte-a10', 500), line('acompte-a10', 250), line('acompte-a16', 300)], context(CLOSING))
    expect(r).toMatchObject({ carryBackRequestedCents: 10_000 * EUR, carryBackDistributedCents: 4_000 * EUR, carryBackExcludedCents: 1_000 * EUR, rentalIncomeCents: 24_000 * EUR, adjustments: [], credits: [] })
    expect(r.acompteCredits).toEqual([{ line: 'A10', cents: 750 * EUR }, { line: 'A16', cents: 300 * EUR }])
    expect(manualAdjustments([], context(CLOSING))).toMatchObject({ rentalIncomeCents: null, acompteCredits: [], carryBackDistributedCents: 0 })
    // One kind per credit line of the notice, A07 to A16.
    expect(MANUAL_KINDS.filter((kind) => kind.startsWith('acompte-'))).toHaveLength(10)
  })
})

describe('relevé d’acompte 2571-SD: credits A07 to A16 and the contribution sur les revenus locatifs', () => {
  const dues = [1, 2, 3, 4].map((number) => ({ number, date: `2027-${String(number * 3).padStart(2, '0')}-15`, legalDate: `2027-${String(number * 3).padStart(2, '0')}-15`, deadlineId: `is-acompte:2027-12-31:${number}` }))
  const current = { label: 'exercice 2026', profitCents: 400_000 * EUR, duration: YEAR, reducedRate: false, filed: true }
  const schedule = (over: Partial<Parameters<typeof scheduleAcomptes>[0]> = {}) => scheduleAcomptes({ dues, current, previous: null, firstOnPrevious: false, socialContributionExempt: true, ...over })

  it('sets the credits off on each acompte like lines A17 and A18 of the form', () => {
    // 400 000 € at 25 %: 100 000 € a year, 25 000 € an acompte.
    const s = schedule({ credits: [{ line: 'A10', cents: 30_000 * EUR }, { line: 'A16', cents: 4_000 * EUR }] })
    expect(s.items.map((i) => i.amountCents)).toEqual([25_000 * EUR, 25_000 * EUR, 25_000 * EUR, 25_000 * EUR])
    // The excess of the previous exercice (A16) can only go on the first acompte: it is set off there first.
    expect(s.items[0].credits).toEqual([{ line: 'A16', cents: 4_000 * EUR }, { line: 'A10', cents: 21_000 * EUR }])
    expect(s.items[1].credits).toEqual([{ line: 'A10', cents: 9_000 * EUR }])
    expect(s.items.map((i) => i.payableCents)).toEqual([0, 16_000 * EUR, 25_000 * EUR, 25_000 * EUR])
    expect(s.creditsLeftCents).toBe(0)
    const first = applicable2571(isInstalment2571({ millesime: 2026, normalRateProfitCents: 400_000 * EUR, creditsCents: [4_000 * EUR, 21_000 * EUR] }))
    expect(s.items[0].creditsCents).toBe(first.lineA17 * EUR)
    expect(s.items[0].payableCents).toBe(first.lineA18 * EUR)
    const second = applicable2571(isInstalment2571({ millesime: 2026, normalRateProfitCents: 400_000 * EUR, creditsCents: [9_000 * EUR] }))
    expect(s.items[1].payableCents).toBe(second.lineA18 * EUR)
    // What the first acompte cannot absorb of A16 is not carried to the next ones.
    const big = schedule({ credits: [{ line: 'A16', cents: 30_000 * EUR }] })
    expect(big.items.map((i) => i.creditsCents)).toEqual([25_000 * EUR, 0, 0, 0])
    expect(big.creditsLeftCents).toBe(5_000 * EUR)
    expect(checksOf({ acompteCreditsLeftCents: big.creditsLeftCents }).some((c) => c.id === 'acompte-credits')).toBe(true)
  })

  it('puts A16 on the first acompte and holds credits above 2^31 cents', () => {
    const s = schedule({ current: { ...current, profitCents: 400_000_000 * EUR }, credits: [{ line: 'A16', cents: 10_000_000 * EUR }, { line: 'A07', cents: 40_000_000 * EUR }] })
    expect(s.items[0].amountCents).toBe(25_000_000 * EUR)
    expect(s.items[0].credits).toEqual([{ line: 'A16', cents: 10_000_000 * EUR }, { line: 'A07', cents: 15_000_000 * EUR }])
    expect(s.items[1].credits).toEqual([{ line: 'A07', cents: 25_000_000 * EUR }])
    expect(s.items[1].payableCents).toBe(0)
    expect(s.items[2].payableCents).toBe(25_000_000 * EUR)
    expect(s.creditsLeftCents).toBe(0)
    expect(schedule().items.every((i) => i.creditsCents === 0 && i.payableCents === i.amountCents)).toBe(true)
  })

  it('schedules the single acompte of the contribution sur les revenus locatifs with the last acompte', () => {
    const s = schedule({ rentalIncomeCents: 24_000 * EUR })
    const law = applicable2571(isInstalment2571({ millesime: 2026, rentalIncomeCents: 24_000 * EUR }))
    // 2,5 % of 24 000 €: 600 €.
    expect(s.rentalContribution).toEqual({ rentsCents: 24_000 * EUR, grossCents: law.lineB01 * EUR, payableCents: law.rentalContributionPayable * EUR, number: 4 })
    expect(s.rentalContribution?.payableCents).toBe(600 * EUR)
    // 2,5 % of 4 000 € is 100 €: no acompte.
    expect(schedule({ rentalIncomeCents: 4_000 * EUR }).rentalContribution).toMatchObject({ grossCents: 100 * EUR, payableCents: 0 })
    expect(schedule().rentalContribution).toBeNull()
    expect(s.totalCents).toBe(100_000 * EUR)
  })
})

function applicable2571<T extends { available: boolean }>(form: T): Extract<T, { available: true }> {
  if (!form.available) throw new Error('form 2571 of 2026 not held')
  return form as Extract<T, { available: true }>
}
