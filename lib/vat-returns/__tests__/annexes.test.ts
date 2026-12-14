/**
 * The documents of the VAT return of the simple case (lib/vat-returns/annexes.ts):
 * the annex 3310-A (vehicle taxes on lines 117 and 118, total on CA3 line
 * 29; CA12 lines 70B, 70C and 55), the refund request 3519 and the avis
 * d'acompte 3514. Fictitious figures, in cents. Sources: annex 3310-A-SD
 * (cerfa 10960*36) and notice 3310-NOT-CA3-SD n° 50449#29; CIBS art.
 * D. 421-48 and A. 421-49 (January); forms 3519-SD (2017) and 3514-SD
 * (2015); CGI ann. II art. 242-0 A, 242-0 C, 242-0 E; CGI art. 287, 3.
 */

import { describe, expect, it } from 'vitest'
import { annex3310A, vatInstalment3514, vatRefund3519 } from '@kledg/law'
import { classifyEntries, declaredRates, inferableRates, type VatEntry } from '../classify'
import { computeVatReturn, type VatReturnComputation } from '../compute'
import { instalment3514Worksheets, refund3519Worksheet, vehicleTaxAnnex, vehicleTaxYearOf, type VehicleTaxesOfYear } from '../annexes'
import { refund3519FilingOf, vehicleTaxDueMonth } from '../law-missing'

const RATES = declaredRates('2026-12-31')
const MAINLAND = inferableRates('mainland', RATES)

let counter = 0
function entry(lines: Array<[string, number, number]>, date = '2026-12-10'): VatEntry {
  counter += 1
  return { id: `e${counter}`, number: `VE${counter}`, date, journalCode: 'VE', reference: null, lines: lines.map(([code, debitCents, creditCents]) => ({ code, debitCents, creditCents })) }
}
const sale = (base: number, vat: number) => entry([['411000', base + vat, 0], ['706000', 0, base], ['445710', 0, vat]])
const purchase = (base: number, vat: number) => entry([['6064', base, 0], ['445660', vat, 0], ['401000', 0, base + vat]])

const line = (c: VatReturnComputation, code: string) => {
  const found = c.lines.find((l) => l.code === code)
  if (!found) throw new Error(`line ${code} missing`)
  return found
}

/** One car of 2026: CO2 tax 1 234,56 €, pollutant tax 100,49 €. */
const CAR_2026: VehicleTaxesOfYear = { year: 2026, co2Cents: 123_456, pollutantsCents: 10_049, vehicleCount: 1, notComputed: [] }

describe('vehicle taxes on the return that carries them (CIBS art. D. 421-48, A. 421-49)', () => {
  it('declares the taxes of a calendar year in January of the next year, not April', () => {
    expect(vehicleTaxDueMonth({ year: 2026 })).toMatchObject({ year: 2027, month: 1 })
    expect(vehicleTaxDueMonth({ year: 2025 })).toMatchObject({ year: 2026, month: 1 })
    expect(vehicleTaxDueMonth({ year: 2026 })?.sources.map((s) => s.label)).toContain('CIBS, art. A. 421-49')
    expect(vehicleTaxDueMonth({ year: 2021 })).toBeNull()
  })

  it('puts them on the CA3 of December or the fourth quarter, the CA12 of a calendar exercice', () => {
    expect(vehicleTaxYearOf({ form: 'CA3', start: '2026-12-01', end: '2026-12-31' })).toEqual({ year: 2026 })
    expect(vehicleTaxYearOf({ form: 'CA3', start: '2026-10-01', end: '2026-12-31' })).toEqual({ year: 2026 })
    expect(vehicleTaxYearOf({ form: 'CA3', start: '2027-03-01', end: '2027-03-31' })).toBeNull()
    expect(vehicleTaxYearOf({ form: 'CA12', start: '2026-01-01', end: '2026-12-31' })).toEqual({ year: 2026 })
    expect(vehicleTaxYearOf({ form: 'CA12', start: '2025-07-01', end: '2026-06-30' })).toEqual({ shifted: true })
  })

  it('fills lines 117 and 118 of the annex 3310-A, each tax rounded to the euro, and its total (annex3310A)', () => {
    const annex = vehicleTaxAnnex('CA3', CAR_2026, undefined)
    expect(annex.form).toBe('3310-A')
    expect(annex.lines.map((l) => [l.line, l.box, l.amount])).toEqual([
      ['117', '4323', 1235],
      ['118', '4313', 100],
      ['Total', null, 1335],
    ])
    const law = annex3310A({ millesime: 2026, taxesCents: [123_500, 10_000] })
    expect(law.available && law.totalLines47To133).toBe(1335)
    expect(annex.totalEuros).toBe(1335)
    expect(annex.carriedTo).toBe('29')
    // Other taxes of the annex typed by the user are added
    expect(vehicleTaxAnnex('CA3', CAR_2026, 5_000).totalEuros).toBe(1385)
  })

  it('fills lines 70B and 70C on the CA12, counted on line 55', () => {
    const annex = vehicleTaxAnnex('CA12', CAR_2026, undefined)
    expect(annex.lines.slice(0, 2).map((l) => [l.line, l.box])).toEqual([
      ['70B', '4323'],
      ['70C', '4313'],
    ])
    expect(annex.carriedTo).toBe('55')
    expect(annex.totalEuros).toBe(1335)
  })

  it('carries the annex to CA3 line 29 and the total to pay of line 32, even with a VAT credit', () => {
    const movements = classifyEntries([sale(100_000, 20_000), purchase(50_000, 10_000)], { rates: MAINLAND })
    const c = computeVatReturn({ form: 'CA3', movements, rates: RATES, creditCarriedCents: 0, periodEnd: '2026-12-31', vehicleTaxes: CAR_2026 })
    expect(line(c, '29')).toMatchObject({ status: 'computed', amount: 1335 })
    expect(c.annex?.year).toBe(2026)
    expect(line(c, '28').amount).toBe(100)
    expect(line(c, '32').amount).toBe(1435)
    expect(c.result.totalToPayEuros).toBe(1435)
    // Without vehicle taxes the line stays to fill by hand, its hint naming January
    const without = computeVatReturn({ form: 'CA3', movements, rates: RATES, creditCarriedCents: 0, periodEnd: '2026-11-30' })
    expect(line(without, '29').status).toBe('manual')
    expect(line(without, '29').hint).toContain('janvier')
    expect(without.annex).toBeNull()
  })

  it('carries the vehicle taxes to CA12 line 55 and line 56', () => {
    const movements = classifyEntries([sale(1_000_000, 200_000), purchase(500_000, 100_000)], { rates: MAINLAND })
    const c = computeVatReturn({ form: 'CA12', movements, rates: RATES, creditCarriedCents: 0, periodEnd: '2026-12-31', vehicleTaxes: CAR_2026 })
    expect(line(c, '55')).toMatchObject({ status: 'computed', amount: 1335 })
    expect(line(c, '56').amount).toBe(line(c, '54').amount! + 1335)
  })
})

describe('refund request 3519 (CGI ann. II art. 242-0 A, 242-0 C, 242-0 E)', () => {
  it('asks 760 € at least in the year, 150 € for December or the fourth quarter', () => {
    expect(refund3519FilingOf({ periodEnd: '2026-03-31' })).toBe('interim')
    expect(refund3519FilingOf({ periodEnd: '2026-12-31' })).toBe('yearEnd')
    const interim = refund3519Worksheet({ periodEnd: '2026-03-31', creditEuros: 700, refundRequestedEuros: 0 })
    expect(interim).toMatchObject({ filing: 'interim', simulated: true, requestedEuros: 700, boxR: 700, thresholdEuros: 760, admissible: false, carriedForwardEuros: 700 })
    const yearEnd = refund3519Worksheet({ periodEnd: '2026-12-31', creditEuros: 700, refundRequestedEuros: 0 })
    expect(yearEnd).toMatchObject({ filing: 'yearEnd', thresholdEuros: 150, admissible: true, boxR: 700, carriedForwardEuros: 0 })
    expect(yearEnd?.timing).toContain('janvier')
  })

  it('caps box R at the credit and carries the rest to line 27; a mandate above 5 300 € is notarised', () => {
    const recorded = refund3519Worksheet({ periodEnd: '2026-06-30', creditEuros: 2_000, refundRequestedEuros: 1_000 })
    expect(recorded).toMatchObject({ simulated: false, boxR: 1_000, admissible: true, carriedForwardEuros: 1_000 })
    const law = vatRefund3519({ millesime: 2017, filing: 'interim', refundRequestedCents: 100_000, creditCents: 200_000 })
    expect(law.available && law.boxR).toBe(recorded?.boxR)
    expect(refund3519Worksheet({ periodEnd: '2026-06-30', creditEuros: 6_000, refundRequestedEuros: 0 })?.notarisedMandateRequired).toBe(true)
    expect(refund3519Worksheet({ periodEnd: '2026-06-30', creditEuros: 0, refundRequestedEuros: 0 })).toBeNull()
  })

  it('goes with a CA3 that shows a credit, from line 25', () => {
    const movements = classifyEntries([sale(10_000, 2_000), purchase(500_000, 100_000)], { rates: MAINLAND })
    const c = computeVatReturn({ form: 'CA3', movements, rates: RATES, creditCarriedCents: 0, periodEnd: '2026-12-31' })
    expect(line(c, '25').amount).toBe(980)
    expect(c.refund3519).toMatchObject({ creditEuros: 980, boxR: 980, thresholdEuros: 150, admissible: true })
    const due = computeVatReturn({ form: 'CA3', movements: classifyEntries([sale(100_000, 20_000)], { rates: MAINLAND }), rates: RATES, creditCarriedCents: 0, periodEnd: '2026-12-31' })
    expect(due.refund3519).toBeNull()
  })
})

describe('avis d’acompte 3514 (CGI art. 287, 3; vatInstalment3514)', () => {
  it('lays out line 01, 02 and 03 of each instalment, and the 5 % of a late payment', () => {
    const notices = instalment3514Worksheets(5_000, [
      { month: 7, monthName: 'juillet', percent: 55, euros: 2_750 },
      { month: 12, monthName: 'décembre', percent: 40, euros: 2_000 },
    ])
    expect(notices.map((n) => [n.month, n.line01, n.line02, n.line03, n.latePenalty])).toEqual([
      [7, 2_750, 0, 2_750, 138],
      [12, 2_000, 0, 2_000, 100],
    ])
    const law = vatInstalment3514({ millesime: 2015, previousYearVatCents: 500_000, instalmentCents: 275_000 })
    expect(law.available && law.line03).toBe(2_750)
  })

  it('is part of the CA12 that announces the instalments of 2026 (55 % in July, 40 % in December)', () => {
    const movements = classifyEntries([sale(5_000_000, 1_000_000, ), purchase(2_500_000, 500_000)].map((e) => ({ ...e, date: '2025-06-10' })), { rates: MAINLAND })
    const c = computeVatReturn({ form: 'CA12', movements, rates: declaredRates('2025-12-31'), creditCarriedCents: 0, periodEnd: '2025-12-31' })
    const l57 = line(c, '57').amount!
    expect(l57).toBe(5_000)
    expect(c.acomptes?.notices3514.map((n) => [n.monthName, n.line03])).toEqual([
      ['juillet', 2_750],
      ['décembre', 2_000],
    ])
    // The last CA12 (2026): no instalment follows, no 3514
    const last = computeVatReturn({ form: 'CA12', movements, rates: RATES, creditCarriedCents: 0, periodEnd: '2026-12-31' })
    expect(last.acomptes?.notices3514).toEqual([])
  })
})
