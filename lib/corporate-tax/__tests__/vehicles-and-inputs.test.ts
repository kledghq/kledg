/**
 * Rules added with the register of vehicles and the new inputs of the
 * worksheet, which call the Catala rules of @kledg/law:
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
import { scheduleAcomptes } from '../acomptes'
import { manualAdjustments, MANUAL_KINDS, type ManualKind, type ManualLine } from '../adjustments'
import { corporateTaxChecks, type CheckInput } from '../checks'
import { computeCorporateTax, type ComputeInput } from '../compute'
import { carryBackForm2039 } from '../forms'
import { lawLimitRate, partnerInterest } from '../partner-interest'
import { durationOf } from '../rules'
import { vehicleDepreciationAdjustments, type DepreciatedVehicle } from '../vehicle-depreciation'
import { vehicleTaxDeclaration, vehicleTaxes, vehicleTaxesOfYear } from '../vehicle-taxes'

const EUR = 100
const YEAR = durationOf('2026-01-01', '2026-12-31')
const CLOSING = '2026-12-31'

const CHECKS_BASE: CheckInput = { closingDate: '2026-12-31', drafts: { count: 0, numbers: [] }, unreconciled: { count: 0, totalCents: 0 }, yearInProgress: false, unanswered: [], deficitsKnown: true, otherDividendsCents: 0, unreachableSubsidiaries: 0, receptionsCents: 0, foreignTaxCents: 0, taxGroupCents: 0, acomptes: { recordedCents: 0, bookedCents: 0 } }
const checksOf = (over: Partial<CheckInput>) => corporateTaxChecks({ ...CHECKS_BASE, ...over })

describe('annual taxes on vehicles: scales, E85, exemptions', () => {
  const year2025 = { usedFrom: '2025-01-01', usedTo: '2025-12-31', pollutantCategory: '1' as const }

  it('takes the yearly tariff of the scale the vehicle falls under', () => {
    const wltp = vehicleTaxes({ ...year2025, scale: 'wltp', co2GramsPerKm: 120 })
    const nedc = vehicleTaxes({ ...year2025, scale: 'nedc', co2GramsPerKm: 120 })
    const power = vehicleTaxes({ ...year2025, scale: 'power', fiscalHorsepower: 7 })
    expect(wltp?.co2.amountCents).toBe(333 * EUR)
    expect(nedc?.co2.amountCents).toBe(1_004 * EUR)
    expect(power?.co2.amountCents).toBe(17_000 * EUR)
    // The same emissions cost more under the NEDC scale, whose thresholds are lower.
    expect(nedc!.co2.amountCents).toBeGreaterThan(wltp!.co2.amountCents)
    expect(wltp?.pollutants.amountCents).toBe(100 * EUR)
  })

  it('answers nothing when the figure of the scale is missing', () => {
    expect(vehicleTaxes({ ...year2025, scale: 'wltp' })).toBeNull()
    expect(vehicleTaxes({ ...year2025, scale: 'nedc', fiscalHorsepower: 7 })).toBeNull()
    expect(vehicleTaxes({ ...year2025, scale: 'power', co2GramsPerKm: 120 })).toBeNull()
  })

  it('takes 40 % off the emissions or 2 CV off the power of an E85 vehicle, not above 250 g/km or 12 CV (L. 421-125)', () => {
    const e85 = vehicleTaxes({ ...year2025, scale: 'wltp', co2GramsPerKm: 133, e85: true })
    expect(e85).toMatchObject({ e85Applied: true })
    expect(e85?.co2.amountCents).toBe(12_240)
    expect(e85!.co2.amountCents).toBeLessThan(vehicleTaxes({ ...year2025, scale: 'wltp', co2GramsPerKm: 133 })!.co2.amountCents)
    const power = vehicleTaxes({ ...year2025, scale: 'power', fiscalHorsepower: 7, e85: true })
    expect(power?.co2.amountCents).toBe(10_250 * EUR)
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

  it('says where and when the taxes are declared, by VAT regime (CIBS art. D. 421-48, A. 421-49)', () => {
    // A calendar year under the monthly or quarterly regime is due in January N+1 (A. 421-49, by derogation to the April of A. 161-28)
    expect(vehicleTaxDeclaration(2026, 'normal')).toMatchObject({ month: '2027-01' })
    expect(vehicleTaxDeclaration(2026, 'normal').label).toContain('3310-A')
    expect(vehicleTaxDeclaration(2026, 'normal').label).toContain('janvier 2027')
    expect(vehicleTaxDeclaration(2025, 'normal')).toMatchObject({ month: '2026-01' })
    expect(vehicleTaxDeclaration(2026, 'simplified')).toMatchObject({ month: null })
    expect(vehicleTaxDeclaration(2026, 'simplified').label).toContain('3517')
    expect(vehicleTaxDeclaration(2026, 'none')).toMatchObject({ month: '2027-01' })
    expect(vehicleTaxDeclaration(2026, 'none').label).toContain('régime annuel')
    // A company not liable to VAT files the annex 3310-A alone (notice 3310-A-SD, depotDeLAnnexe)
    expect(vehicleTaxDeclaration(2026, 'none').label).toContain('l’annexe 3310-A (lignes')
    expect(vehicleTaxDeclaration(2026, 'none').label).toContain('déposée seule')
    expect(vehicleTaxDeclaration(2026, 'normal').label).not.toContain('déposée seule')
    // Before the texts @kledg/law holds (2025): a notice, no month
    expect(vehicleTaxDeclaration(2024, 'normal')).toMatchObject({ month: null })
    expect(vehicleTaxDeclaration(2024, 'normal').label).toContain('Kledg ne connaît pas')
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

  it('adds back the depreciation on the price above the cap', () => {
    // Cap 18 300 €: 8 000 € x (40 000 - 18 300) / 40 000 = 4 340 €.
    const r = vehicleDepreciationAdjustments([vehicle()], CLOSING)
    expect(r.rows).toEqual([{ registration: 'AB-123-CD', label: 'Berline', priceCents: 40_000 * EUR, capCents: 18_300 * EUR, depreciationCents: 8_000 * EUR, nonDeductibleCents: 4_340 * EUR }])
    expect(r.adjustments).toMatchObject([{ id: 'vehicles-depreciation', kind: 'reintegration', amountCents: 4_340 * EUR, form: { simplified: '318', normal: 'WE' }, source: 'cgi39' }])
  })

  it('follows the caps of the emissions: 30 000 € under 20 g, 20 300 € under 50 g, 9 900 € for the most emitting', () => {
    for (const [co2, wltp, cap, nonDeductible] of [
      [0, true, 30_000, 2_000],
      [15, true, 30_000, 2_000],
      [40, true, 20_300, 3_940],
      [120, true, 18_300, 4_340],
      [200, true, 9_900, 6_020],
      [140, false, 9_900, 6_020],
    ] as const) {
      const r = vehicleDepreciationAdjustments([vehicle({ co2GramsPerKm: co2, scale: wltp ? 'wltp' : 'nedc' })], CLOSING)
      expect(r.nonDeductibleCents, `${co2} g`).toBe(nonDeductible * EUR)
      expect(r.rows[0].capCents).toBe(cap * EUR)
    }
    expect(vehicleDepreciationAdjustments([vehicle({ co2GramsPerKm: 15 })], CLOSING).rows[0].capCents).toBe(30_000 * EUR)
    expect(vehicleDepreciationAdjustments([vehicle({ co2GramsPerKm: 40 })], CLOSING).rows[0].capCents).toBe(20_300 * EUR)
    expect(vehicleDepreciationAdjustments([vehicle({ co2GramsPerKm: 200 })], CLOSING).rows[0].capCents).toBe(9_900 * EUR)
  })

  it('takes the price typed on the vehicle before the value of the asset, and adds nothing under the cap', () => {
    const typed = vehicleDepreciationAdjustments([vehicle({ purchasePriceCents: 48_000 * EUR })], CLOSING)
    expect(typed.rows[0].priceCents).toBe(48_000 * EUR)
    expect(typed.nonDeductibleCents).toBe(4_950 * EUR)
    const cheap = vehicleDepreciationAdjustments([vehicle({ asset: { acquisitionDate: '2024-03-01', acquisitionValueCents: 15_000 * EUR, yearDepreciationCents: 3_000 * EUR } })], CLOSING)
    expect(cheap).toMatchObject({ nonDeductibleCents: 0, adjustments: [] })
  })

  it('adds the vehicles up on one line and holds amounts above 2^31 cents', () => {
    const big = vehicle({ registration: 'ZZ-999-ZZ', label: null, asset: { acquisitionDate: '2024-03-01', acquisitionValueCents: 100_000_000 * EUR, yearDepreciationCents: 25_000_000 * EUR } })
    const r = vehicleDepreciationAdjustments([vehicle(), big], CLOSING)
    expect(r.adjustments).toHaveLength(1)
    // 25 000 000 € x (100 000 000 - 18 300) / 100 000 000 = 24 995 425 €.
    expect(r.adjustments[0].amountCents).toBe(4_340 * EUR + 2_499_542_500)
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
  // The limit rate of 2026 from the avis on usury of @kledg/law (partnerInterestLimitRate): 4,31 % (Q1), 4,35 % (Q2), 4,63 % (Q3, for the six months left) = 4,48 %
  const base = { opening: '2026-01-01', closing: CLOSING, duration: YEAR, interestPaidCents: 6_000 * EUR, averageLoansCents: 100_000 * EUR, rateBp: 477, capitalPaidUp: true as boolean | null }

  it('takes the limit rate from @kledg/law, not the one typed', () => {
    const r = partnerInterest(base)
    expect(r).toMatchObject({ rateBp: 448, rateFrom: 'law' })
    expect(r.lawRate?.quarters).toEqual([
      { quarter: '2026-Q1', months: 3, rateBp: 431 },
      { quarter: '2026-Q2', months: 3, rateBp: 435 },
      { quarter: '2026-Q3', months: 6, rateBp: 463 },
    ])
    expect(r.lawRate?.sources.map((s) => s.label).join(' ')).toContain('CGI, art. 39, 1, 3°')
    expect(lawLimitRate('2025-01-01', '2025-12-31')?.rateBp).toBe(455)
  })

  it('uses the typed rate only for an exercice the law does not cover (before 2019)', () => {
    expect(lawLimitRate('2018-01-01', '2018-12-31')).toBeNull()
    const old = partnerInterest({ ...base, interestPaidCents: 4_000 * EUR, opening: '2018-01-01', closing: '2018-12-31', duration: durationOf('2018-01-01', '2018-12-31') })
    expect(old).toMatchObject({ rateBp: 477, rateFrom: 'typed', lawRate: null })
    expect(partnerInterest({ ...base, opening: '2018-01-01', closing: '2018-12-31', duration: durationOf('2018-01-01', '2018-12-31'), rateBp: null })).toMatchObject({ rateBp: null, rateFrom: null, result: null, adjustments: [] })
  })

  it('adds back the interest above the limit rate', () => {
    // 100 000 € at 4,48 % = 4 480 €: 1 520 € of the 6 000 € are added back.
    const r = partnerInterest(base)
    expect(r.result).toEqual({ interestAtLimitRateCents: 4_480 * EUR, deductibleCents: 4_480 * EUR, nonDeductibleCents: 1_520 * EUR, capitalAssumedPaidUp: false })
    expect(r.adjustments).toMatchObject([{ id: 'partner-interest', kind: 'reintegration', amountCents: 1_520 * EUR, form: { simplified: '330', normal: 'XZ' }, memo: { simplified: '247', amountCents: 1_520 * EUR } }])
  })

  it('adds nothing back under the limit, and everything when the capital is not paid up', () => {
    expect(partnerInterest({ ...base, interestPaidCents: 4_000 * EUR })).toMatchObject({ result: { nonDeductibleCents: 0 }, adjustments: [] })
    const unpaid = partnerInterest({ ...base, capitalPaidUp: false })
    expect(unpaid.result?.nonDeductibleCents).toBe(6_000 * EUR)
    expect(unpaid.adjustments[0].hint).toContain('entièrement libéré')
    const unknown = partnerInterest({ ...base, capitalPaidUp: null })
    expect(unknown.result).toMatchObject({ nonDeductibleCents: 1_520 * EUR, capitalAssumedPaidUp: true })
  })

  it('prorates the limit over a short or long exercice, at the rate of its own months', () => {
    // July to December 2026: 4,63 % (Q3, also weighing Q4 not yet published), over six months
    const six = partnerInterest({ ...base, opening: '2026-07-01', duration: durationOf('2026-07-01', '2026-12-31') })
    expect(six.rateBp).toBe(463)
    expect(six.result?.interestAtLimitRateCents).toBe(2_315 * EUR)
    expect(six.result?.nonDeductibleCents).toBe(3_685 * EUR)
  })

  it('computes nothing without interest or sums, and holds amounts above 2^31 cents', () => {
    expect(partnerInterest({ ...base, interestPaidCents: 0 })).toMatchObject({ result: null, adjustments: [] })
    expect(partnerInterest({ ...base, averageLoansCents: null })).toMatchObject({ result: null, adjustments: [] })
    const big = partnerInterest({ ...base, interestPaidCents: 60_000_000 * EUR, averageLoansCents: 1_000_000_000 * EUR })
    expect(big.result?.interestAtLimitRateCents).toBe(44_800_000 * EUR)
    expect(big.adjustments[0].amountCents).toBe(15_200_000 * EUR)
  })
})

describe('carry-back: the profit distributed or paid with credits leaves the ceiling (CGI art. 220 quinquies)', () => {
  function input(over: Partial<ComputeInput> = {}): ComputeInput {
    return { regime: 'normal', closingDate: CLOSING, duration: YEAR, accountingResultCents: 0, adjustments: [], credits: [], deficitsOpeningCents: 0, turnoverCents: 500_000 * EUR, capitalPaidUp: true, naturalPersons75: true, ...over }
  }
  const previous = { profitCents: 200_000 * EUR, reducedRate: true, duration: { months: 12, days: 365 }, closingDate: '2025-12-31' }

  it('carries back within the previous profit less what was distributed and the undistributed share of the profit paid with credits', () => {
    for (const [deficit, profit, distributed, excluded, back, forward] of [
      [300_000, 200_000, 50_000, 0, 150_000, 150_000],
      // 30 000 € paid with credits: 30 000 x 150 000 / 200 000 = 22 500 € come off (BOI-IS-DEF-20-10 § 180); 120 000 € before 0.8.0
      [300_000, 200_000, 50_000, 30_000, 127_500, 172_500],
      [300_000, 200_000, 250_000, 0, 0, 300_000],
      [30_000_000, 25_000_000, 1_000_000, 500_000, 1_000_000, 29_000_000],
      // Above 2^31 cents: 40 000 000 € of profit, 30 000 000 € distributed, 8 000 000 € paid with credits (2 000 000 € off); the 1 000 000 € cap
      [3_000_000, 40_000_000, 30_000_000, 8_000_000, 1_000_000, 2_000_000],
      [300_000, 400_000, 300_000, 200_000, 50_000, 250_000],
      [800_000, 30_000_000, 29_500_000, 0, 500_000, 300_000],
    ] as const) {
      const c = computeCorporateTax(input({ accountingResultCents: -deficit * EUR, carryBack: { requestedCents: deficit * EUR, distributedCents: distributed * EUR, excludedCents: excluded * EUR, previous: { ...previous, profitCents: profit * EUR } } }))
      expect(c.carryBack?.carriedBackCents, `${deficit}/${profit}/${distributed}/${excluded}`).toBe(back * EUR)
      expect(c.deficits.createdCents).toBe(forward * EUR)
    }
  })

  it('gives the figures of form 2039-SD in whole euros', () => {
    const c = computeCorporateTax(input({ accountingResultCents: -300_000 * EUR, carryBack: { requestedCents: 300_000 * EUR, distributedCents: 50_000 * EUR, excludedCents: 30_000 * EUR, previous } }))
    const form = carryBackForm2039(c.carryBack, CLOSING)
    // The créance pays the IS of the exercices closed from 2027-01-01 to 2031-12-31, then is refunded (carryBackClaimUse, carryBackClaimRefund)
    expect(form?.useFrom).toBe('2027-01-01')
    expect(form?.refundAfter).toBe('2031-12-31')
    // form2039 (millésime 2027): 42 500 € of the previous profit in the 15 % column, 157 500 € in the 25 % column; the
    // 50 000 € distributed and the 30 000 € paid with credits shared in proportion (39 375 € and 23 625 € in the 25 % column);
    // line 7 keeps the undistributed share of the latter, 17 718 + 4 780 (the form reads the profit back from the tax, in whole euros)
    expect(Object.fromEntries(form!.lines.map((l) => [l.id, l.euros]))).toEqual({
      deficit: 300_000,
      'previous-profit': 200_000,
      distributed: 50_000,
      excluded: 22_498,
      'imputation-base': 127_502,
      'legal-cap': 1_000_000,
      'carried-back': 127_502,
      'carried-forward': 172_498,
      // 100 407 x 25 % + 27 095 x 15 %
      receivable: 29_166,
    })
    // The worksheet (Cgi_220_quinquies.reportEnArriere of @kledg/law, fixed in 0.8.0) agrees with the form but for its euro rounding: no notice any more
    expect(c.carryBack?.carriedBackCents).toBe(127_500 * EUR)
    expect(form?.notice).toBeNull()
    // A closing whose millésime @kledg/law does not hold (2026, before the first one held): the nearest form held, 2027, with its millésime
    const old = carryBackForm2039(c.carryBack, '2025-12-31')
    expect(old).toMatchObject({ millesime: { millesime: 2027, requestedMillesime: 2026 }, notice: null })
    expect(old?.lines.length).toBeGreaterThan(0)
    expect(carryBackForm2039(null, CLOSING)).toBeNull()
    const unknown = computeCorporateTax(input({ accountingResultCents: -300_000 * EUR, carryBack: { requestedCents: 300_000 * EUR, previous: null } }))
    expect(carryBackForm2039(unknown.carryBack, CLOSING)).toBeNull()
  })

  it('fills every box of the 2039-SD by column, the 15 % column split typed or in proportion', () => {
    const c = computeCorporateTax(input({ accountingResultCents: -300_000 * EUR, carryBack: { requestedCents: 300_000 * EUR, distributedCents: 50_000 * EUR, excludedCents: 30_000 * EUR, previous } }))
    const byLine = (form: ReturnType<typeof carryBackForm2039>) => Object.fromEntries((form?.columns ?? []).map((l) => [l.line, [l.normal, l.reduced]]))
    const boxes = (form: ReturnType<typeof carryBackForm2039>) => Object.fromEntries((form?.boxes ?? []).map((b) => [b.line, b.euros]))
    const prorata = carryBackForm2039(c.carryBack, CLOSING)
    expect(prorata).toMatchObject({ split: 'prorata', rates: { normalBp: 2_500, reducedBp: 1_500 } })
    // Line 3: 50 000 € in proportion (39 375 € and 10 625 €); line 5: 30 000 € shared alike, at the rate of each column
    expect(byLine(prorata)).toMatchObject({ '2': [157_500, 42_500], '3': [39_375, 10_625], '4': [0, 0], '5': [5_906, 956], '8': [0, 0] })
    expect(boxes(prorata)).toMatchObject({ '15': 127_502, '16': 300_000, '17': 127_502, '18': 172_498, '19': 29_166, '20': 0 })
    const col = byLine(prorata)
    expect(col['12'][0] + col['12'][1]).toBe(127_502)
    expect(col['14'][0] + col['14'][1]).toBe(29_166)
    // All of it typed as taxed at 25 %: nothing taken off the 15 % column
    const typed = carryBackForm2039(c.carryBack, CLOSING, { distributedCents: 0, excludedCents: 0 })
    expect(typed?.split).toBe('typed')
    // Line 6: 7 500 € / 25 % = 30 000 €; line 7: 30 000 x 107 500 / 157 500 = 20 476 €; line 12: 157 500 - 70 476
    expect(byLine(typed)).toMatchObject({ '3': [50_000, 0], '5': [7_500, 0], '6': [30_000, 0], '7': [20_476, 0], '11': [70_476, 0], '12': [87_024, 42_500], '13': [87_024, 42_500], '14': [21_756, 6_375] })
    expect(boxes(typed)).toMatchObject({ '15': 129_524, '18': 170_476, '19': 28_131 })
  })
})

describe('manual lines that feed the new inputs', () => {
  const line = (kind: ManualKind, euros: number): ManualLine => ({ id: kind, kind, label: kind, amountCents: euros * EUR })
  const context = (closing: string) => ({ closing, turnoverCents: 1_000_000 * EUR })

  it('counts the waivers of art. 39, 1, 9° only under the text of art. 209, I that names them', () => {
    const lines = [line('debt-waiver', 100_000), line('debt-waiver-39-1-9', 400_000)]
    for (const [closing, counted] of [['2020-04-25', false], ['2020-04-26', true], ['2020-12-31', true], ['2022-12-31', true], ['2023-12-30', true], ['2023-12-31', false], ['2026-12-31', false]] as const) {
      const r = manualAdjustments(lines, context(closing))
      expect(r.article39Waivers, closing).toEqual({ cents: 400_000 * EUR, counted })
      expect(r.debtWaiversCents, closing).toBe((counted ? 500_000 : 100_000) * EUR)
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
  const schedule = (over: Partial<Parameters<typeof scheduleAcomptes>[0]> = {}) => scheduleAcomptes({ dues, asOf: CLOSING, current, previous: null, firstOnPrevious: false, socialContributionExempt: true, ...over })

  it('sets the credits off on each acompte like lines A17 and A18 of the form', () => {
    // 400 000 € at 25 %: 100 000 € a year, 25 000 € an acompte.
    const s = schedule({ credits: [{ line: 'A10', cents: 30_000 * EUR }, { line: 'A16', cents: 4_000 * EUR }] })
    expect(s.items.map((i) => i.amountCents)).toEqual([25_000 * EUR, 25_000 * EUR, 25_000 * EUR, 25_000 * EUR])
    // The excess of the previous exercice (A16) can only go on the first acompte: it is set off there first.
    expect(s.items[0].credits).toEqual([{ line: 'A16', cents: 4_000 * EUR }, { line: 'A10', cents: 21_000 * EUR }])
    expect(s.items[1].credits).toEqual([{ line: 'A10', cents: 9_000 * EUR }])
    expect(s.items.map((i) => i.payableCents)).toEqual([0, 16_000 * EUR, 25_000 * EUR, 25_000 * EUR])
    expect(s.creditsLeftCents).toBe(0)
    // Lines A17 and A18 of the first acompte: 25 000 € of credits, nothing to pay.
    expect(s.items[0].creditsCents).toBe(25_000 * EUR)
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
    // 2,5 % of 24 000 €: 600 €.
    expect(s.rentalContribution).toEqual({ rentsCents: 24_000 * EUR, grossCents: 600 * EUR, payableCents: 600 * EUR, number: 4 })
    // 2,5 % of 4 000 € is 100 €: no acompte.
    expect(schedule({ rentalIncomeCents: 4_000 * EUR }).rentalContribution).toMatchObject({ grossCents: 100 * EUR, payableCents: 0 })
    expect(schedule().rentalContribution).toBeNull()
    expect(s.totalCents).toBe(100_000 * EUR)
  })
})

describe('what the vehicle register does not cover, from @kledg/law', () => {
  it('cites the minoration of CIBS art. L421-111 and the fleet threshold of art. L421-94, 1° bis as the law gives them', async () => {
    const { vehiclesNotCovered } = await import('../vehicle-taxes')
    const lines = vehiclesNotCovered('2026-06-30')
    expect(lines.some((line) => /minoration de 15\s000\s€ des véhicules dont la société rembourse les frais/.test(line))).toBe(true)
    expect(lines.some((line) => line.includes('flottes de 100 véhicules et plus'))).toBe(true)
  })

  it('names no fleet threshold before the tax of art. L421-94, 1° bis (1 March 2025)', async () => {
    const { vehiclesNotCovered } = await import('../vehicle-taxes')
    const lines = vehiclesNotCovered('2024-06-30')
    expect(lines.some((line) => line.includes('grandes flottes'))).toBe(true)
    expect(lines.some((line) => line.includes('100 véhicules'))).toBe(false)
  })
})

describe('foreign tax check', () => {
  it('names account 6954 of the PCG list for the foreign tax booked, above 2^31 cents', () => {
    const check = corporateTaxChecks({ ...CHECKS_BASE, foreignTaxCents: 2_500_000_000 }).find((c) => c.id === 'foreign-tax')
    expect(check?.detail).toContain('au compte 6954.')
  })
})
