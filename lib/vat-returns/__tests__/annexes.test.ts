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
import { printedAdvertisingTaxOf } from '@/lib/other-taxes/printed-advertising'
import * as A3310_2026_taxes from '@kledg/law/A3310_2026_taxes'
import * as Avis3514_2015_avis from '@kledg/law/Avis3514_2015_avis'
import * as Demande3519_2017_demande from '@kledg/law/Demande3519_2017_demande'
import { UNIT, cents, money } from '@kledg/law/valeurs'
import { classifyEntries, declaredRates, inferableRates, type VatEntry } from '../classify'
import { computeVatReturn, refundRequestOf, type VatReturnComputation } from '../compute'
import { instalment3514Worksheets, printedAdvertisingYearOf, refund3519Worksheet, vehicleTaxAnnex, vehicleTaxYearOf, type PrintedAdvertisingOfYear, type VehicleTaxesOfYear } from '../annexes'
import { vehicleTaxDueMonth } from '../law-missing'

/** Line 03 of a 3514 and its 5 % surcharge when paid late, in whole euros (Avis3514_2015_avis). */
function avis3514(previousYearVatCents: number, instalmentCents: number) {
  const r = Avis3514_2015_avis.avisDAcompte({ tvaDeLExercicePrecedentIn: money(previousYearVatCents), acompteAttenduOuModuleIn: money(instalmentCents), creditADeduireIn: money(0), tvaCollecteeDuSemestreIn: money(0), tvaDeductibleDuSemestreIn: money(0), remboursementDemandeIn: money(0) })
  return { line03: cents(r.ligne03) / 100, latePenalty: cents(Avis3514_2015_avis.majorationDeRetard({ acompteIn: r.ligne03 }).majoration) / 100 }
}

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

  it('fills lines 117 and 118 of the annex 3310-A, each tax rounded to the euro, and its total (totalDeLAnnexe)', () => {
    const annex = vehicleTaxAnnex('CA3', CAR_2026, undefined)
    expect(annex.form).toBe('3310-A')
    expect(annex.lines.map((l) => [l.line, l.box, l.amount])).toEqual([
      ['117', '4323', 1235],
      ['118', '4313', 100],
      ['Total', null, 1335],
    ])
    const law = A3310_2026_taxes.totalDeLAnnexe({ baseLigne47In: money(0), baseLigne90aAIn: money(0), baseLigne90aBIn: money(0), autresTaxesIn: [money(123_500), money(10_000)] })
    expect(cents(law.totalLignes47A133) / 100).toBe(1335)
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

/** Expenses 2026 of 6236 of 45 678 901,23 € (above 2^31 cents), turnover far above 763 000 €: the tax of printedAdvertisingTax. */
const PRINTED_2026: PrintedAdvertisingOfYear = (() => {
  const law = printedAdvertisingTaxOf({ expensesYear: 2026, expensesCents: 4_567_890_123, turnoverExpensesYearCents: 900_000_000_000, turnoverYearBeforeCents: 900_000_000_000 })
  if (!law) throw new Error('no rule')
  return { expensesYear: 2026, baseCents: 4_567_890_123, taxCents: law.taxCents, sources: law.sources }
})()

describe('tax on printed advertising on the return that carries it (CIBS art. L454-34, D454-9, A161-28)', () => {
  it('is 1 % of the expenses (printedAdvertisingTax)', () => {
    expect(PRINTED_2026.taxCents).toBe(45_678_901)
  })

  it('goes on the CA3 of March or of the first quarter of the next year, filed in April, and the CA12 holding 31 December', () => {
    expect(printedAdvertisingYearOf({ form: 'CA3', start: '2027-03-01', end: '2027-03-31' })).toBe(2026)
    expect(printedAdvertisingYearOf({ form: 'CA3', start: '2027-01-01', end: '2027-03-31' })).toBe(2026)
    expect(printedAdvertisingYearOf({ form: 'CA3', start: '2027-04-01', end: '2027-04-30' })).toBeNull()
    expect(printedAdvertisingYearOf({ form: 'CA3', start: '2026-12-01', end: '2026-12-31' })).toBeNull()
    expect(printedAdvertisingYearOf({ form: 'CA12', start: '2026-01-01', end: '2026-12-31' })).toBe(2026)
    expect(printedAdvertisingYearOf({ form: 'CA12', start: '2026-07-01', end: '2027-06-30' })).toBe(2026)
    expect(printedAdvertisingYearOf({ form: 'CA12', start: '2026-01-01', end: '2026-06-30' })).toBeNull()
    // printedAdvertisingReturn: up to the 2024 expenses, at the simplified regime, the CA12 that declares March of the next year (CGI art. 302 bis MA, V)
    expect(printedAdvertisingYearOf({ form: 'CA12', start: '2024-01-01', end: '2024-12-31' })).toBe(2023)
    expect(printedAdvertisingYearOf({ form: 'CA12', start: '2024-07-01', end: '2025-06-30' })).toBe(2024)
    expect(printedAdvertisingYearOf({ form: 'CA3', start: '2025-01-01', end: '2025-03-31' })).toBe(2024)
  })

  it('fills line 47 of the annex 3310-A from its base and counts it in the total of line 29', () => {
    const annex = vehicleTaxAnnex('CA3', null, undefined, PRINTED_2026)
    expect(annex.lines.map((l) => [l.line, l.box, l.amount, l.status])).toEqual([
      ['47', '4213', 456_789, 'computed'],
      ['Total', null, 456_789, 'total'],
    ])
    expect(annex).toMatchObject({ year: null, printedAdvertisingYear: 2026, totalEuros: 456_789, totalCents: 45_678_900 })
    expect(annex.subject).toContain('imprimés publicitaires des dépenses 2026 (ligne 47)')
    expect(annex.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CIBS, art. L454-37', 'CIBS, art. D. 454-9', 'CIBS, art. A. 161-28']))
    // With the vehicle taxes and a typed amount, every line counts
    expect(vehicleTaxAnnex('CA3', CAR_2026, 5_000, PRINTED_2026).totalEuros).toBe(1335 + 50 + 456_789)
  })

  it('carries it to CA3 line 29 and line 32 of the April return, and to CA12 line 55', () => {
    const movements = classifyEntries([sale(100_000, 20_000), purchase(50_000, 10_000)], { rates: MAINLAND })
    const ca3 = computeVatReturn({ form: 'CA3', movements, rates: RATES, creditCarriedCents: 0, periodEnd: '2027-03-31', printedAdvertising: PRINTED_2026 })
    expect(line(ca3, '29')).toMatchObject({ status: 'computed', amount: 456_789 })
    expect(line(ca3, '29').hint).toContain('imprimés publicitaires')
    expect(line(ca3, '32').amount).toBe(100 + 456_789)
    const ca12 = computeVatReturn({ form: 'CA12', movements, rates: RATES, creditCarriedCents: 0, periodEnd: '2026-12-31', printedAdvertising: PRINTED_2026 })
    expect(line(ca12, '55')).toMatchObject({ status: 'computed', amount: 456_789 })
    // Line 47, code 4213 of the CA12 (printedAdvertisingTaxLine)
    expect(ca12.annex?.lines[0]).toMatchObject({ line: '47', box: '4213', amount: 456_789 })
  })
})

describe('refund request 3519 (CGI ann. II art. 242-0 A, 242-0 C, 242-0 E)', () => {
  it('asks 760 € at least in the year, 150 € for December or the fourth quarter', () => {
    // vatRefundRequestOfReturn: a CA3 of December or of the fourth quarter makes the annual request, any other the periodic one, the CA12 the simplified one
    expect(refundRequestOf('CA3', '2026-03-31')).toBe('periodic')
    expect(refundRequestOf('CA3', '2026-11-30')).toBe('periodic')
    expect(refundRequestOf('CA3', '2026-12-31')).toBe('annual')
    expect(refundRequestOf('CA12', '2026-12-31')).toBe('simplified')
    expect(refundRequestOf('CA12', '2026-06-30')).toBe('simplified')
    expect(refundRequestOf('CA3', '2010-12-31')).toBeNull()
    expect(refund3519Worksheet({ periodEnd: '2010-12-31', creditEuros: 700, refundRequestedEuros: 0 })).toBeNull()
    const interim = refund3519Worksheet({ periodEnd: '2026-03-31', creditEuros: 700, refundRequestedEuros: 0 })
    expect(interim).toMatchObject({ filing: 'interim', simulated: true, requestedEuros: 700, boxR: 700, thresholdEuros: 760, admissible: false, carriedForwardEuros: 700 })
    const yearEnd = refund3519Worksheet({ periodEnd: '2026-12-31', creditEuros: 700, refundRequestedEuros: 0 })
    expect(yearEnd).toMatchObject({ filing: 'yearEnd', thresholdEuros: 150, admissible: true, boxR: 700, carriedForwardEuros: 0 })
    expect(yearEnd?.timing).toContain('janvier')
    // The lines of the CA3 the request touches, from ouSeDeclarent of Ca3_2026_cadre_b (forms.ts)
    expect(yearEnd?.lines).toEqual({ credit: '25', request: '26', carried: '27', nextReturn: '22' })
  })

  it('caps box R at the credit and carries the rest to line 27; a mandate above 5 300 € is notarised', () => {
    const recorded = refund3519Worksheet({ periodEnd: '2026-06-30', creditEuros: 2_000, refundRequestedEuros: 1_000 })
    expect(recorded).toMatchObject({ simulated: false, boxR: 1_000, admissible: true, carriedForwardEuros: 1_000 })
    const law = Demande3519_2017_demande.demandeDeRemboursement({ depotIn: Demande3519_2017_demande.Depot.EnCoursDAnnee(UNIT), remboursementDemandeIn: money(100_000), creditIn: money(200_000) })
    expect(cents(law.caseR) / 100).toBe(recorded?.boxR)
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

describe('avis d’acompte 3514 (CGI art. 287, 3; Avis3514_2015_avis)', () => {
  it('lays out line 01, 02 and 03 of each instalment, and the 5 % of a late payment', () => {
    const notices = instalment3514Worksheets(5_000, [
      { month: 7, monthName: 'juillet', percent: 55, euros: 2_750 },
      { month: 12, monthName: 'décembre', percent: 40, euros: 2_000 },
    ])
    expect(notices.map((n) => [n.month, n.line01, n.line02, n.line03, n.latePenalty])).toEqual([
      [7, 2_750, 0, 2_750, 138],
      [12, 2_000, 0, 2_000, 100],
    ])
    expect(avis3514(500_000, 275_000).line03).toBe(2_750)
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

  it('takes the credit of line 52 of the CA12 (form 3516) on line 02 of the first 3514, its surplus on the next one (BOI-TVA-DECLA-20-20-30-20, § 360 to 370 and 440)', () => {
    const notices = instalment3514Worksheets(
      5_000,
      [
        { month: 7, monthName: 'juillet', percent: 55, euros: 2_750 },
        { month: 12, monthName: 'décembre', percent: 40, euros: 2_000 },
      ],
      { creditEuros: 3_000 },
    )
    expect(notices.map((n) => [n.line01, n.line02, n.line03, n.creditCarriedForward])).toEqual([
      [2_750, 3_000, 0, 250],
      [2_000, 250, 1_750, 0],
    ])
  })

  it('fills line 04 (suspension, notice 3514-SD point D) from the estimate of the year and the instalments already paid', () => {
    const instalments = [
      { month: 7, monthName: 'juillet', percent: 55, euros: 2_750 },
      { month: 12, monthName: 'décembre', percent: 40, euros: 2_000 },
    ]
    // 4 000 € estimated: after July (2 750 € declared) 1 250 € are left, which the December instalment reduced to 1 250 € settles
    const [july, december] = instalment3514Worksheets(5_000, instalments, { estimatedYearVatEuros: 4_000, reducedEuros: { 12: 1_250 } })
    expect(july.suspension).toEqual({ estimatedYearVatEuros: 4_000, instalmentsPaidEuros: 0, paidFrom: 'notices', remainingVatEuros: 4_000, line04: false })
    expect(december.suspension).toEqual({ estimatedYearVatEuros: 4_000, instalmentsPaidEuros: 2_750, paidFrom: 'notices', remainingVatEuros: 1_250, line04: true })
    // The books (44581) win over the notices: 1 000 € paid in July only
    const [, booked] = instalment3514Worksheets(5_000, instalments, { estimatedYearVatEuros: 4_000, reducedEuros: { 12: 1_250 }, paidBeforeEuros: { 7: 0, 12: 1_000 } })
    expect(booked.suspension).toEqual({ estimatedYearVatEuros: 4_000, instalmentsPaidEuros: 1_000, paidFrom: 'books', remainingVatEuros: 3_000, line04: false })
    // No estimate: no line 04
    expect(instalment3514Worksheets(5_000, instalments).map((n) => n.suspension)).toEqual([null, null])
  })

  it('puts a reduced instalment on line 01 and states the surcharge of the part left unpaid (CGI art. 287, 3 and 1731)', () => {
    const [july, december] = instalment3514Worksheets(
      5_000,
      [
        { month: 7, monthName: 'juillet', percent: 55, euros: 2_750 },
        { month: 12, monthName: 'décembre', percent: 40, euros: 2_000 },
      ],
      { reducedEuros: { 7: 1_750, 12: 5_000 } },
    )
    expect(july).toMatchObject({ dueEuros: 2_750, reducedEuros: 1_750, line01: 1_750, line03: 1_750 })
    // 5 % of the 1 000 € left unpaid, as majorationDeRetard computes the surcharge of a late payment
    expect(july.reductionSurchargeEuros).toBe(avis3514(500_000, 100_000).latePenalty)
    expect(july.reductionSurchargeEuros).toBe(50)
    // An amount at or above the one due is no reduction
    expect(december).toMatchObject({ reducedEuros: null, line01: 2_000, reductionSurchargeEuros: 0 })
  })

  it('carries line 52 typed with the instalments into the CA12: line 51 lowered, first 3514 credited', () => {
    // 10 000 € collected, 5 000 € deductible, 8 000 € of credit carried from the CA12 before (line 24): 3 000 € of credit
    const movements = classifyEntries([sale(5_000_000, 1_000_000), purchase(2_500_000, 500_000)].map((e) => ({ ...e, date: '2025-06-10' })), { rates: MAINLAND })
    const c = computeVatReturn({ form: 'CA12', movements, rates: declaredRates('2025-12-31'), creditCarriedCents: 800_000, periodEnd: '2025-12-31', adjustments: { instalments: { creditCents: 150_000 } } })
    expect(line(c, '49').amount).toBe(3_000)
    expect(line(c, '52')).toMatchObject({ amount: 1_500, status: 'entered' })
    expect(line(c, '51').amount).toBe(1_500)
    expect(line(c, '57').amount).toBe(5_000)
    expect(c.acomptes?.notices3514.map((n) => [n.month, n.line01, n.line02, n.line03])).toEqual([
      [7, 2_750, 1_500, 1_250],
      [12, 2_000, 0, 2_000],
    ])
    // Not typed: line 52 stays to fill by hand, line 51 keeps the whole credit
    const plain = computeVatReturn({ form: 'CA12', movements, rates: declaredRates('2025-12-31'), creditCarriedCents: 800_000, periodEnd: '2025-12-31' })
    expect(line(plain, '52').status).toBe('manual')
    expect(line(plain, '51').amount).toBe(3_000)
  })
})
