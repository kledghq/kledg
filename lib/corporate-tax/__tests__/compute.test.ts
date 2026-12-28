/**
 * Worked examples of the impôt sur les sociétés worksheet, on plain values
 * (lib/corporate-tax). Sources: CGI art. 219, I (25 %, 15 % up to 42 500 €
 * per twelve months, chiffre d'affaires of 10 M€ at most ramené à douze
 * mois, capital libéré and 75 % natural persons; BOI-IS-LIQ-20-10), art.
 * 209, I (deficits: 1 000 000 € plus 50 % of the excess; BOI-IS-DEF-10-30),
 * art. 235 ter ZC (3,3 % above 763 000 €), art. 213 and 39, 2 (IS, vehicle
 * taxes, fines), art. 145 and 216 (parent-subsidiary regime, 5 %
 * quote-part), art. 1668 and BOI-IS-DECLA-20-10 (acomptes, 3 000 €
 * exemption, regularisation of the first acompte), BOI-IS-DECLA-20-30 (new
 * companies). Fictitious figures.
 */

import * as Cgian3_359 from '@kledg/law/Cgian3_359'
import { textInForce } from '@kledg/law/valeurs'
import { describe, expect, it } from 'vitest'
import { acomptesNotDue, firstAcompteOnPrevious, paidOnline, referenceTax, regularisationOn, scheduleAcomptes, type AcompteDue, type AcompteReference, type FiledReference } from '../acomptes'
import { balance2572 } from '../form-2572'
import { bookAdjustments, manualAdjustments, parentSubsidiaryAdjustments } from '../adjustments'
import { corporateTaxChecks, isReliable, type CheckInput } from '../checks'
import { computeCorporateTax, eligibilityOf, type Adjustment, type ComputeInput } from '../compute'
import { corporateTaxDeadlineTarget, corporateTaxPageOf } from '../deadline-links'
import { deficitCap, durationOf, mulDivRound, roundTaxToEuro, roundToEuro, taxAtRates } from '../rules'

const YEAR = durationOf('2026-01-01', '2026-12-31')
const k = (euros: number) => Math.round(euros * 100)

function input(over: Partial<ComputeInput> = {}): ComputeInput {
  return {
    regime: 'simplified',
    closingDate: '2026-12-31',
    duration: YEAR,
    accountingResultCents: k(60_000),
    adjustments: [],
    credits: [],
    deficitsOpeningCents: 0,
    turnoverCents: k(500_000),
    capitalPaidUp: true,
    naturalPersons75: true,
    ...over,
  }
}

describe('durations and prorata (CGI art. 219, I: "par période de douze mois")', () => {
  it('counts whole months, else days', () => {
    expect(durationOf('2026-01-01', '2026-12-31')).toEqual({ months: 12, days: 365 })
    expect(durationOf('2026-01-01', '2026-06-30')).toEqual({ months: 6, days: 181 })
    expect(durationOf('2025-07-01', '2026-12-31')).toEqual({ months: 18, days: 549 })
    expect(durationOf('2028-01-01', '2028-12-31')).toEqual({ months: 12, days: 366 })
    expect(durationOf('2026-01-15', '2026-12-31')).toEqual({ months: null, days: 351 })
  })

  it('rounds exactly, half away from zero, to the cent and to the euro', () => {
    expect(mulDivRound(5, 1, 2)).toBe(3)
    expect(mulDivRound(-5, 1, 2)).toBe(-3)
    expect(mulDivRound(99_999_999_999_999, 12, 7)).toBe(171_428_571_428_570)
    // CGI art. 1649 undecies (taxBaseRounding): a negative amount like its absolute value, above 2^31 cents too
    expect(roundToEuro(123_450, '2026-12-31')).toBe(123_500)
    expect(roundToEuro(123_449, '2026-12-31')).toBe(123_400)
    expect(roundToEuro(-150, '2026-12-31')).toBe(-200)
    expect(roundToEuro(-249, '2026-12-31')).toBe(-200)
    expect(roundToEuro(300_000_000_050, '2026-12-31')).toBe(300_000_000_100)
    expect(roundToEuro(-300_000_000_050, '2026-12-31')).toBe(-300_000_000_100)
    // CGI art. 1657, 1 (directTaxRounding from 2023): the tax itself
    expect(roundTaxToEuro(123_450, '2026-12-31')).toBe(123_500)
    expect(roundTaxToEuro(123_449, '2021-12-31')).toBe(123_400)
    // Before the first text of art. 1649 undecies @kledg/law holds (2002-03-31): no silent rounding
    expect(() => roundToEuro(150, '2001-12-31')).toThrow(/Kledg ne connaît pas/)
  })
})

describe('IS at 15 % and 25 % (CGI art. 219, I)', () => {
  it('eligible company, twelve months: 15 % up to 42 500 €, 25 % above', () => {
    const c = computeCorporateTax(input())
    expect(c.taxableProfitCents).toBe(k(60_000))
    expect(c.reducedRate).toEqual({ applied: true, ceilingCents: k(42_500), baseCents: k(42_500), taxCents: k(6_375) })
    expect(c.normalRate).toEqual({ baseCents: k(17_500), taxCents: k(4_375) })
    expect(c.corporateTaxCents).toBe(k(10_750))
    expect(c.socialContribution).toMatchObject({ exempt: true, cents: 0 })
    expect(c.totalCents).toBe(k(10_750))
    expect(c.ifEligibleCents).toBeNull()
  })

  it('not eligible: chiffre d’affaires above 10 M€, or capital not paid up', () => {
    const big = computeCorporateTax(input({ turnoverCents: k(10_000_001) }))
    expect(big.eligibility).toMatchObject({ eligible: false, turnoverOk: false })
    expect(big.corporateTaxCents).toBe(k(15_000))
    // 10 000 000 € exactly is eligible ("n'excédant pas")
    expect(computeCorporateTax(input({ turnoverCents: k(10_000_000) })).eligibility.eligible).toBe(true)
    const unpaid = computeCorporateTax(input({ capitalPaidUp: false }))
    expect(unpaid.reducedRate.applied).toBe(false)
    expect(unpaid.corporateTaxCents).toBe(k(15_000))
  })

  it('an unanswered question computes at 25 % and says what the reduced rate would give', () => {
    const c = computeCorporateTax(input({ naturalPersons75: null }))
    expect(c.eligibility.eligible).toBeNull()
    expect(c.corporateTaxCents).toBe(k(15_000))
    expect(c.ifEligibleCents).toBe(k(10_750))
  })

  it('short fiscal year of six months: the ceiling is 21 250 € and the chiffre d’affaires is annualized', () => {
    const half = durationOf('2026-01-01', '2026-06-30')
    const c = computeCorporateTax(input({ duration: half, accountingResultCents: k(30_000), turnoverCents: k(400_000) }))
    // Each tax in whole euros (CGI art. 1657, 1 bis; #141): 3 187,50 € is 3 188 €, 2 187,50 € is 2 188 €
    expect(c.reducedRate).toMatchObject({ ceilingCents: k(21_250), baseCents: k(21_250), taxCents: k(3_188) })
    expect(c.normalRate).toEqual({ baseCents: k(8_750), taxCents: k(2_188) })
    expect(c.corporateTaxCents).toBe(k(5_376))
    // 6 M€ in six months is 12 M€ a year: no reduced rate
    const fast = computeCorporateTax(input({ duration: half, accountingResultCents: k(30_000), turnoverCents: k(6_000_000) }))
    expect(fast.eligibility).toMatchObject({ turnoverAnnualCents: k(12_000_000), eligible: false })
    expect(fast.corporateTaxCents).toBe(k(7_500))
  })

  it('rounds the IS and the contribution sociale to the euro (CGI art. 1657, 1 bis, #141)', () => {
    // 12 345 € at 25 %: 3 086,25 € is 3 086 €
    const c = computeCorporateTax(input({ accountingResultCents: k(12_345), turnoverCents: k(20_000_000), capitalPaidUp: false }))
    expect(c.normalRate.taxCents).toBe(k(3_086))
    expect(c.totalCents % 100).toBe(0)
    // Contribution sociale: 3,3 % of the IS above 763 000 €
    const big = computeCorporateTax(input({ accountingResultCents: k(3_100_001), turnoverCents: k(20_000_000), capitalPaidUp: false }))
    expect(big.socialContribution.cents % 100).toBe(0)
    expect(big.totalCents % 100).toBe(0)
  })

  it('long fiscal year of eighteen months: the ceiling is 63 750 €', () => {
    const c = computeCorporateTax(input({ duration: durationOf('2025-07-01', '2026-12-31'), accountingResultCents: k(100_000) }))
    // 9 562,50 € and 9 062,50 € in whole euros
    expect(c.reducedRate).toMatchObject({ ceilingCents: k(63_750), taxCents: k(9_563) })
    expect(c.normalRate.taxCents).toBe(k(9_063))
    expect(c.corporateTaxCents).toBe(k(18_626))
  })

  it('rounds the tax result to the euro as the forms are filled', () => {
    const c = computeCorporateTax(input({ accountingResultCents: 123_450 }))
    expect(c.resultBeforeDeficitsCents).toBe(123_500)
    expect(c.lines.find((l) => l.id === 'taxable')).toMatchObject({ formLine: '370', euros: 1_235 })
  })
})

describe('deficits carried forward (CGI art. 209, I)', () => {
  it('caps the imputation at 1 000 000 € plus 50 % of the profit above', () => {
    expect(deficitCap('2026-12-31', k(800_000))).toBe(k(800_000))
    expect(deficitCap('2026-12-31', k(3_000_000))).toBe(k(2_000_000))
    const c = computeCorporateTax(input({ accountingResultCents: k(3_000_000), deficitsOpeningCents: k(2_500_000), turnoverCents: k(20_000_000) }))
    expect(c.deficits).toMatchObject({ known: true, openingCents: k(2_500_000), capCents: k(2_000_000), imputedCents: k(2_000_000), createdCents: 0, closingCents: k(500_000) })
    expect(c.taxableProfitCents).toBe(k(1_000_000))
    expect(c.corporateTaxCents).toBe(k(250_000))
  })

  it('absorbs a small profit entirely and carries the rest', () => {
    const c = computeCorporateTax(input({ accountingResultCents: k(50_000), deficitsOpeningCents: k(80_000) }))
    expect(c.deficits).toMatchObject({ imputedCents: k(50_000), closingCents: k(30_000) })
    expect(c.taxableProfitCents).toBe(0)
    expect(c.corporateTaxCents).toBe(0)
    expect(c.lines.find((l) => l.id === 'deficits')).toMatchObject({ formLine: '360', amountCents: k(50_000) })
  })

  it('adds a loss to the deficits and declares it on 372 (2033-B) or XO (2058-A)', () => {
    const c = computeCorporateTax(input({ accountingResultCents: k(-40_000), deficitsOpeningCents: k(10_000) }))
    expect(c.deficits).toMatchObject({ imputedCents: 0, createdCents: k(40_000), closingCents: k(50_000) })
    expect(c.lines[0]).toMatchObject({ label: 'Perte comptable de l’exercice', formLine: '314' })
    expect(c.lines.find((l) => l.id === 'taxable')).toMatchObject({ formLine: '372', amountCents: k(-40_000) })
    const normal = computeCorporateTax(input({ regime: 'normal', accountingResultCents: k(-40_000) }))
    expect(normal.lines[0].formLine).toBe('WS')
    expect(normal.lines.find((l) => l.id === 'taxable')?.formLine).toBe('XO')
  })

  it('counts unknown deficits as none and says so', () => {
    const c = computeCorporateTax(input({ deficitsOpeningCents: null }))
    expect(c.deficits.known).toBe(false)
    expect(c.taxableProfitCents).toBe(k(60_000))
  })
})

describe('contribution sociale (CGI art. 235 ter ZC)', () => {
  it('3,3 % of the IS above 763 000 €, unless the company is exempt', () => {
    const big = computeCorporateTax(input({ accountingResultCents: k(5_000_000), turnoverCents: k(20_000_000) }))
    expect(big.corporateTaxCents).toBe(k(1_250_000))
    expect(big.socialContribution).toEqual({ exempt: false, allowanceCents: k(763_000), baseCents: k(487_000), cents: k(16_071) })
    expect(big.totalCents).toBe(k(1_266_071))
    // Under 7 630 000 € of chiffre d'affaires with the capital conditions: exempt
    const exempt = computeCorporateTax(input({ accountingResultCents: k(5_000_000), turnoverCents: k(7_000_000) }))
    expect(exempt.socialContribution).toMatchObject({ exempt: true, cents: 0 })
    // Below the allowance: nothing to pay even when not exempt
    expect(computeCorporateTax(input({ turnoverCents: k(20_000_000) })).socialContribution.cents).toBe(0)
  })

  it('prorates the allowance for a short year', () => {
    const c = computeCorporateTax(input({ duration: durationOf('2026-01-01', '2026-06-30'), accountingResultCents: k(4_000_000), turnoverCents: k(20_000_000) }))
    expect(c.socialContribution.allowanceCents).toBe(k(381_500))
    expect(c.socialContribution.baseCents).toBe(k(1_000_000 - 381_500))
  })
})

describe('reintegrations and deductions read from the accounts', () => {
  const acc = (code: string, debit: number, credit: number) => ({ accountId: code, code, label: code, debitCents: k(debit), creditCents: k(credit) })

  it('reintegrates the IS (art. 213), vehicle taxes (art. 213) and fines (art. 39, 2), never contractual penalties', () => {
    const lines = bookAdjustments([acc('6951', 5_000, 0), acc('6954', 300, 0), acc('63514', 700, 0), acc('6582', 400, 0), acc('6712', 100, 0), acc('6581', 900, 0), acc('6257', 1_200, 0)], '2026-12-31')
    expect(lines.map((l) => [l.id, l.kind, l.amountCents, l.form.simplified, l.form.normal])).toEqual([
      ['books-income-tax', 'reintegration', k(5_000), '324', 'I7'],
      ['books-vehicle-tax', 'reintegration', k(700), '324', 'WG'],
      ['books-penalties', 'reintegration', k(500), '330', 'WJ'],
    ])
  })

  it('deducts an IS reversed and the carry-back credit (art. 220 quinquies)', () => {
    const lines = bookAdjustments([acc('695', 0, 800), acc('699', 0, 2_000)], '2026-12-31')
    expect(lines.map((l) => [l.id, l.kind, l.amountCents])).toEqual([
      ['books-income-tax', 'deduction', k(800)],
      ['books-carry-back', 'deduction', k(2_000)],
    ])
  })

  it('deducts dividends of subsidiaries held 5 % or more and reintegrates 5 % (art. 145 and 216)', () => {
    const { adjustments, qualifying } = parentSubsidiaryAdjustments('2026-12-31', [
      { subsidiaryId: 's1', name: 'Filiale Nord', stakeBp: 6_000, dividendsCents: k(100_000) },
      { subsidiaryId: 's2', name: 'Participation Sud', stakeBp: 300, dividendsCents: k(10_000) },
    ])
    expect(qualifying.map((q) => q.subsidiaryId)).toEqual(['s1'])
    expect(adjustments.map((a) => [a.kind, a.amountCents])).toEqual([
      ['deduction', k(100_000)],
      ['reintegration', k(5_000)],
    ])
    const c = computeCorporateTax(input({ accountingResultCents: k(160_000), adjustments }))
    expect(c.resultBeforeDeficitsCents).toBe(k(65_000))
    expect(parentSubsidiaryAdjustments('2026-12-31', [{ subsidiaryId: 's', name: 'S', stakeBp: 499, dividendsCents: k(1) }]).adjustments).toEqual([])
  })

  it('keeps manual credits apart from the IS and reduces what is paid', () => {
    const { adjustments, credits } = manualAdjustments([
      { id: 'a', kind: 'reintegration', label: 'Dépenses de chasse', amountCents: k(2_000) },
      { id: 'b', kind: 'credit', label: 'Crédit d’impôt mécénat', amountCents: k(1_000) },
    ], { closing: '2026-12-31', turnoverCents: 0 })
    const c = computeCorporateTax(input({ adjustments, credits }))
    expect(c.taxableProfitCents).toBe(k(62_000))
    expect(c.corporateTaxCents).toBe(k(11_250))
    expect(c.creditsCents).toBe(k(1_000))
    expect(c.totalCents).toBe(k(10_250))
    const line = c.lines.find((l) => l.id === 'manual-a')
    expect(line).toMatchObject({ kind: 'reintegration', origin: 'manual', formLine: '330' })
  })

  it('sets the family credit off the IS left and counts its excess as refunded (CGI art. 199 ter E through 220 G, Cgi_199_ter_e.imputationDuCredit)', () => {
    // IS of 11 250 €: 11 250 € of the 14 500 € set off, the 3 250 € above it refunded (the total goes negative)
    const family = { id: 'family-credit', label: 'Crédit d’impôt famille', amountCents: k(14_500), family: true }
    const c = computeCorporateTax(input({ accountingResultCents: k(62_000), credits: [family] }))
    expect(c.corporateTaxCents).toBe(k(11_250))
    expect(c.creditsCents).toBe(k(14_500))
    expect(c.totalCents).toBe(k(11_250) - k(14_500))
  })

  it('sets the overseas investment credit off the IS left after the family credit, the excess refunded (CGI art. 199 ter U through 220 Z quater, Cgi_220_z_quater.imputationDuCredit)', () => {
    // IS of 11 250 €: the family credit of 5 000 € first, then 6 250 € of the 35 000 € overseas credit, 28 750 € refunded
    const family = { id: 'family-credit', label: 'Crédit d’impôt famille', amountCents: k(5_000), family: true }
    const overseas = { id: 'overseas-credit-1', label: 'Crédit d’impôt outre-mer', amountCents: k(35_000), overseas: true }
    const c = computeCorporateTax(input({ accountingResultCents: k(62_000), credits: [family, overseas] }))
    expect(c.corporateTaxCents).toBe(k(11_250))
    expect(c.creditsCents).toBe(k(40_000))
    expect(c.totalCents).toBe(k(11_250) - k(40_000))
  })

  it('lists the lines in the order of the form', () => {
    const adj: Adjustment = { id: 'x', kind: 'deduction', origin: 'books', label: 'D', amountCents: 100, form: { simplified: '350', normal: 'XG' }, source: null, hint: '' }
    const c = computeCorporateTax(input({ adjustments: [adj, ...bookAdjustments([{ accountId: '695', code: '695', label: '', debitCents: 500, creditCents: 0 }], '2026-12-31')] }))
    expect(c.lines.map((l) => l.kind)).toEqual(['result', 'reintegration', 'deduction', 'subtotal', 'deficits', 'total'])
  })
})

describe('the exercice the first acompte rests on (CGI ann. III art. 359, 1, corporateTaxInstalmentReference)', () => {
  // Art. 359, 1: an acompte is computed on the last exercice closed at its due day whose return delay has run out;
  // otherwise on the one before, the acompte being regularised with the next one.
  it('rests on the exercice before when the return of the last one is not yet due on the first due day', () => {
    expect(firstAcompteOnPrevious('2027-03-15', '2026-12-31', '2027-05-05')).toBe(true)
  })

  it('rests on the last exercice once its return is due', () => {
    expect(firstAcompteOnPrevious('2027-06-15', '2026-12-31', '2027-05-05')).toBe(false)
  })

  it('is false when no acompte falls', () => {
    expect(firstAcompteOnPrevious(null, '2026-12-31', '2027-05-05')).toBe(false)
  })
})

describe('acomptes of the next year (CGI art. 1668, BOI-IS-DECLA-20-10)', () => {
  const dues: AcompteDue[] = [
    { number: 1, date: '2027-03-15', legalDate: '2027-03-15', deadlineId: 'is-acompte:2027-12-31:1' },
    { number: 2, date: '2027-06-15', legalDate: '2027-06-15', deadlineId: 'is-acompte:2027-12-31:2' },
    { number: 3, date: '2027-09-15', legalDate: '2027-09-15', deadlineId: 'is-acompte:2027-12-31:3' },
    { number: 4, date: '2027-12-15', legalDate: '2027-12-15', deadlineId: 'is-acompte:2027-12-31:4' },
  ]
  const ref = (profitEuros: number, over: Partial<AcompteReference> = {}): AcompteReference => ({ label: 'exercice 2026', profitCents: k(profitEuros), duration: YEAR, reducedRate: true, filed: false, ...over })

  it('quarters the reference IS, rounded to the euro', () => {
    expect(referenceTax(ref(60_000), '2027-03-15')).toBe(k(10_750))
    // The reference profit is brought to twelve months (§ 60)
    expect(referenceTax(ref(30_000, { duration: durationOf('2026-01-01', '2026-06-30') }), '2027-03-15')).toBe(k(10_750))
  })

  it('computes the first acompte on the year before and regularises it with the second', () => {
    const s = scheduleAcomptes({ dues, asOf: '2026-12-31', current: ref(60_000), previous: ref(53_333, { label: 'exercice 2025' }), firstOnPrevious: true })
    // 2025: 42 500 x 15 % + 10 833 x 25 % = 9 083,25 €, a quarter 2 271 €
    expect(s.items.map((i) => [i.number, i.amountCents, i.reference])).toEqual([
      [1, k(2_271), 'previous'],
      [2, k(2 * 2_688 - 2_271), 'current'],
      [3, k(2_688), 'current'],
      [4, k(2_688), 'current'],
    ])
    expect(s.totalCents).toBe(k(10_752))
    expect(s.exempt).toBe(false)
    // Paid by télérèglement (CGI art. 1681 septies, 4)
    expect(s.paidOnline).toBe(true)
    expect(paidOnline('2010-01-01')).toBeNull()
  })

  it('pays no acompte when the reference IS is 3 000 € or less', () => {
    // 20 000 € at 15 %: 3 000 €
    const s = scheduleAcomptes({ dues, asOf: '2026-12-31', current: ref(20_000), previous: ref(20_000), firstOnPrevious: true })
    expect(s.exempt).toBe(true)
    expect(s.items.every((i) => i.amountCents === 0 && i.exempt)).toBe(true)
    // 20 004 €: 3 000,60 € of IS, acomptes due
    expect(scheduleAcomptes({ dues, asOf: '2026-12-31', current: ref(20_004), previous: null, firstOnPrevious: false }).items[0].amountCents).toBe(k(750))
  })

  it('judges the exemption at each due date: a small previous year, a large current one', () => {
    const s = scheduleAcomptes({ dues, asOf: '2026-12-31', current: ref(60_000), previous: ref(10_000), firstOnPrevious: true })
    expect(s.items.map((i) => i.amountCents)).toEqual([0, k(5_376), k(2_688), k(2_688)])
    expect(s.items[0].exempt).toBe(true)
  })

  it('imputes a first acompte larger than half the new IS on the following ones', () => {
    const s = scheduleAcomptes({ dues, asOf: '2026-12-31', current: ref(26_667), previous: ref(240_000), firstOnPrevious: true })
    // previous: 6 375 + 197 500 x 25 % = 55 750 €, quarter 13 938 €; current 4 000,05 € → quarter 1 000 €
    expect(s.items.map((i) => i.amountCents)).toEqual([k(13_938), 0, 0, 0])
    // A05 of each relevé is the part of the regularisation that acompte takes, within its amount (@kledg/law
    // Cgian3_359.regularisationPremierAcompte, CGI ann. III art. 359, 1, third paragraph; notice 2571-SD)
    expect(s.items.map((i) => i.releve?.a05Cents)).toEqual([0, -k(1_000), -k(1_000), -k(1_000)])
    const second = regularisationOn('2027-06-15', k(1_000), k(13_938), 2)
    expect(second).toMatchObject({ regularisationCents: -k(12_938), rankAdjustmentCents: -k(1_000), dueCents: 0, excessLeftCents: k(11_938) })
    expect(textInForce(Cgian3_359, '2027-06-15')?.text?.url).toMatch(/^https:\/\/www\.legifrance\.gouv\.fr\//)
  })

  it('takes a first acompte paid in excess off the second, then the next ones within their amount', () => {
    // previous 60 000 € → quarter 2 688 €; current 26 667 € → quarter 1 000 €: 2 688 - 2 000 = 688 € left after the second
    const s = scheduleAcomptes({ dues, asOf: '2026-12-31', current: ref(26_667), previous: ref(60_000), firstOnPrevious: true })
    expect(s.items.map((i) => i.amountCents)).toEqual([k(2_688), 0, k(312), k(1_000)])
    expect(s.items.map((i) => i.releve?.a05Cents)).toEqual([0, -k(1_000), -k(688), 0])
  })

  it('new company: nothing on the first date, the second brings half of the IS (BOI-IS-DECLA-20-30)', () => {
    const s = scheduleAcomptes({ dues, asOf: '2026-12-31', current: ref(60_000), previous: 'none', firstOnPrevious: true })
    expect(s.items.map((i) => [i.amountCents, i.reference])).toEqual([
      [0, 'none'],
      [k(5_376), 'current'],
      [k(2_688), 'current'],
      [k(2_688), 'current'],
    ])
  })

  it('leaves the first two to compute when the previous return is not recorded', () => {
    const s = scheduleAcomptes({ dues, asOf: '2026-12-31', current: ref(60_000), previous: null, firstOnPrevious: true })
    expect(s.items.map((i) => i.amountCents)).toEqual([null, null, k(2_688), k(2_688)])
  })

  describe('acomptes known not to be due from the filed returns (CGI art. 1668, 1; BOI-IS-DECLA-20-10 § 120, 360 and 370)', () => {
    const filed = (profitEuros: number, over: Partial<FiledReference> = {}): FiledReference => ({ profitCents: k(profitEuros), duration: YEAR, reducedRate: true, ...over })
    // The return of 2026 is due on 4 May 2027: the first acompte (15 March) rests on 2025
    const base = { dues, previousReturnDue: '2027-05-04' }
    const numbers = (over: Partial<Parameters<typeof acomptesNotDue>[0]>) => acomptesNotDue({ ...base, previous: null, beforePrevious: null, ...over })

    it('decides nothing when the reference return is not recorded', () => {
      expect(numbers({})).toEqual([])
      expect(numbers({ previous: filed(60_000) })).toEqual([])
    })

    it('exempts all but the first when the previous IS is 3 000 € or less (20 000 € at 15 %), not at 3 000,60 €', () => {
      expect(numbers({ previous: filed(20_000) })).toEqual([2, 3, 4])
      expect(numbers({ previous: filed(20_004) })).toEqual([])
      // Judged on the IS brought to twelve months (§ 60): 10 000 € over six months is 20 000 € a year
      expect(numbers({ previous: filed(10_000, { duration: durationOf('2026-01-01', '2026-06-30') }) })).toEqual([2, 3, 4])
      expect(numbers({ previous: filed(10_002, { duration: durationOf('2026-01-01', '2026-06-30') }) })).toEqual([])
    })

    it('exempts the first on the exercice it rests on: the previous one when its return is due before, else the one before', () => {
      expect(acomptesNotDue({ dues, previous: filed(20_000), beforePrevious: null, previousReturnDue: '2027-03-01' })).toEqual([1, 2, 3, 4])
      expect(numbers({ previous: filed(20_000), beforePrevious: filed(10_000) })).toEqual([1, 2, 3, 4])
      expect(numbers({ previous: filed(60_000), beforePrevious: filed(10_000) })).toEqual([1])
      expect(numbers({ previous: filed(20_000), beforePrevious: filed(60_000) })).toEqual([2, 3, 4])
    })

    it('owes nothing on the first when the previous exercice was the company\'s first (BOI-IS-DECLA-20-30)', () => {
      expect(numbers({ previous: filed(60_000), beforePrevious: 'none' })).toEqual([1])
      expect(numbers({ previous: null, beforePrevious: 'none' })).toEqual([1])
    })
  })

  it('a short next year pays as many acomptes as it holds due dates', () => {
    const s = scheduleAcomptes({ dues: dues.slice(0, 3), asOf: '2026-12-31', current: ref(60_000), previous: null, firstOnPrevious: false })
    expect(s.items).toHaveLength(3)
    expect(s.totalCents).toBe(k(3 * 2_688))
  })

  it('the balance of the relevé 2572 is the tax less the acomptes paid, an excess otherwise', () => {
    const solde = (normalBase: number, reducedBase: number, paid: number) => {
      const form = balance2572({ filingYear: 2027, closingDate: '2026-12-31', normalRateBaseCents: k(normalBase), reducedRateBaseCents: k(reducedBase), carriedCreditsCents: [], refundableCreditsCents: [], acomptesPaidCents: k(paid), socialContributionBaseCents: 0 })
      return form ? form.toPayEuros - form.excessEuros : null
    }
    // 6 375 € at 15 % and 4 375 € at 25 %, less 4 000 € of acomptes
    expect(solde(17_500, 42_500, 4_000)).toBe(6_750)
    expect(solde(4_000, 0, 2_500)).toBe(-1_500)
  })

  it('taxAtRates never taxes a loss', () => {
    expect(taxAtRates('2026-12-31', k(-5_000), true, k(42_500)).taxCents).toBe(0)
  })
})

describe('checks', () => {
  const base: CheckInput = {
    closingDate: '2026-12-31',
    drafts: { count: 0, numbers: [] },
    unreconciled: { count: 0, totalCents: 0 },
    yearInProgress: false,
    unanswered: [],
    deficitsKnown: true,
    otherDividendsCents: 0,
    unreachableSubsidiaries: 0,
    receptionsCents: 0,
    foreignTaxCents: 0,
    taxGroupCents: 0,
    acomptes: { recordedCents: 0, bookedCents: 0 },
  }

  it('blocks on drafts and unreconciled bank lines only', () => {
    expect(isReliable(corporateTaxChecks(base))).toBe(true)
    const checks = corporateTaxChecks({ ...base, drafts: { count: 2, numbers: ['BR-1', 'BR-2'] }, unreconciled: { count: 1, totalCents: 1_200 }, unanswered: ['Le capital est-il entièrement libéré ?'], deficitsKnown: false })
    expect(checks.filter((c) => c.severity === 'blocking').map((c) => c.id)).toEqual(['drafts', 'bank'])
    expect(checks.find((c) => c.id === 'drafts')?.title).toBe('2 écritures en brouillon sur l’exercice')
    expect(checks.find((c) => c.id === 'bank')?.detail).toMatch(/^Pour 12,00\s€\s:\s/)
    expect(checks.find((c) => c.id === 'reduced-rate')?.severity).toBe('warning')
    expect(checks.find((c) => c.id === 'deficits')?.severity).toBe('warning')
    expect(isReliable(checks)).toBe(false)
  })

  it('flags acomptes recorded and booked that differ, and accounts Kledg cannot judge', () => {
    const checks = corporateTaxChecks({ ...base, acomptes: { recordedCents: 6_000, bookedCents: 4_000 }, receptionsCents: 500, otherDividendsCents: 1_000, taxGroupCents: 10 })
    expect(checks.map((c) => c.id)).toEqual(['drafts', 'bank', 'dividends', 'receptions', 'tax-group', 'acomptes'])
  })
})

describe('links with the deadline calendar', () => {
  it('reads the deadline ids of the engine', () => {
    expect(corporateTaxDeadlineTarget('is-acompte:2027-12-31:2')).toEqual({ kind: 'acompte', exerciceEnd: '2027-12-31', number: 2 })
    expect(corporateTaxDeadlineTarget('is-solde:2026-12-31')).toEqual({ kind: 'solde', exerciceEnd: '2026-12-31' })
    expect(corporateTaxDeadlineTarget('liasse:2026-06-30')).toEqual({ kind: 'liasse', exerciceEnd: '2026-06-30' })
    expect(corporateTaxDeadlineTarget('tva-ca3:2026-09')).toBeNull()
    expect(corporateTaxDeadlineTarget('is-solde:2026-12-31:1')).toBeNull()
  })

  it('links IS deadlines to the worksheet only', () => {
    expect(corporateTaxPageOf({ id: 'is-solde:2026-12-31', ruleId: 'is-solde' })).toBe('impot-societes?echeance=is-solde%3A2026-12-31')
    expect(corporateTaxPageOf({ id: 'cfe:2026', ruleId: 'cfe' })).toBeNull()
  })
})

// R3 QUAL-24, checked: the ceiling is "inférieur ou égal à 10 000 000 €" for years opened
// from 1 January 2021 (BOI-IS-LIQ-20-10 § 1 and 10), so exactly 10 M€ keeps the reduced rate.
describe('reduced rate turnover ceiling (CGI art. 219, I, b)', () => {
  it('keeps the 15 % rate at exactly 10 000 000 €, not one cent above', () => {
    const base = { closingDate: '2026-12-31', duration: YEAR, capitalPaidUp: true, naturalPersons75: true }
    expect(eligibilityOf({ ...base, turnoverCents: 1_000_000_000 })).toMatchObject({ turnoverOk: true, eligible: true })
    expect(eligibilityOf({ ...base, turnoverCents: 1_000_000_001 })).toMatchObject({ turnoverOk: false, eligible: false })
  })
})
