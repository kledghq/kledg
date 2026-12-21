/**
 * The contribution sociale (CGI art. 235 ter ZC, 1668 D) and the
 * contribution sur les revenus locatifs (CGI art. 234 nonies to 234
 * quindecies) paid with the acomptes of an exercice, and the relevé de solde
 * that deducts them (2572-SD boxes 03 and 04); the rents of the premises let.
 */

import { describe, expect, it } from 'vitest'
import { contributionsPaid, scheduleAcomptes } from '../acomptes'
import { balance2572 } from '../form-2572'
import { rentalIncomeOfPremises, type LetPremises } from '../rental-income'
import { durationOf } from '../rules'

const EUR = 100
const YEAR = durationOf('2026-01-01', '2026-12-31')
const dues = [3, 6, 9, 12].map((month, i) => ({ number: i + 1, date: `2027-${String(month).padStart(2, '0')}-15`, legalDate: `2027-${String(month).padStart(2, '0')}-15`, deadlineId: `is-acompte:2027-12-31:${i + 1}` }))

// The acomptes of 2027 on the IS of 2026 (40 M€ of profit: 10 M€ of IS), the first one on 2025 (20 M€: 5 M€) since the
// return of 2026 is not due on 15 March 2027 (CGI ann. III art. 359, 1); rents of 2026 subject to the contribution: 80 000 €
const ownSchedule = () =>
  scheduleAcomptes({
    dues,
    asOf: '2026-12-31',
    current: { label: 'exercice 2026', profitCents: 40_000_000 * EUR, duration: YEAR, reducedRate: false, filed: true },
    previous: { label: 'exercice 2025', profitCents: 20_000_000 * EUR, duration: YEAR, reducedRate: false, filed: true },
    firstOnPrevious: true,
    socialContributionExempt: false,
    rentalIncomeCents: 80_000 * EUR,
  })

describe('contribution sociale paid with the acomptes', () => {
  it('takes the first versement on the exercice before last and regularises it on the second (B03, B04, B05)', () => {
    const schedule = ownSchedule()
    const b05 = schedule.items.map((i) => i.releve?.b05Cents)
    // 2025: (5 000 000 - 763 000) x 0,825 % = 34 955,25 €; 2026: 9 237 000 x 0,825 % = 76 205,25 €; the second brings both to 2 x 76 205
    expect(b05).toEqual([34_955 * EUR, 117_455 * EUR, 76_205 * EUR, 76_205 * EUR])
    // B01, 2,5 % of 80 000 €, on the last relevé only
    expect(schedule.items.map((i) => i.releve?.b01Cents)).toEqual([0, 0, 0, 2_000 * EUR])
  })

  it('counts the versements of the acomptes paid, recorded or due, never one not paid yet', () => {
    const schedule = ownSchedule()
    const paid = [
      { number: 1, paidOn: '2027-03-15', amountCents: 2_000_000 * EUR },
      { number: 2, paidOn: '2027-06-15', amountCents: 3_000_000 * EUR },
    ]
    expect(contributionsPaid({ schedule, paid, paidFrom: 'recorded', paidCents: 5_000_000 * EUR, asOf: '2027-07-01' })).toEqual({ socialCents: 152_410 * EUR, rentalCents: 0, from: 'schedule' })
    // From the books: the relevés due by the day of the worksheet
    expect(contributionsPaid({ schedule, paid: [], paidFrom: 'books', paidCents: 5_000_000 * EUR, asOf: '2027-07-01' }).socialCents).toBe(152_410 * EUR)
    expect(contributionsPaid({ schedule, paid: [], paidFrom: 'books', paidCents: 10_000_000 * EUR, asOf: '2028-01-10' })).toEqual({ socialCents: 304_820 * EUR, rentalCents: 2_000 * EUR, from: 'schedule' })
    // The parts typed with each payment win
    const typed = paid.map((p) => ({ ...p, socialContributionCents: 50_000 * EUR, rentalContributionCents: 0 }))
    expect(contributionsPaid({ schedule, paid: typed, paidFrom: 'recorded', paidCents: 5_000_000 * EUR, asOf: '2027-07-01' })).toEqual({ socialCents: 100_000 * EUR, rentalCents: 0, from: 'recorded' })
    // Nothing paid, nothing counted; never above what was paid
    expect(contributionsPaid({ schedule, paid: [], paidFrom: 'books', paidCents: 0, asOf: '2028-01-10' }).from).toBe('none')
    expect(contributionsPaid({ schedule, paid: [], paidFrom: 'books', paidCents: 100_000 * EUR, asOf: '2028-01-10' }).socialCents).toBe(100_000 * EUR)
  })

  it('deducts the versements on box 03 and the B01 paid on box 04 of the relevé de solde', () => {
    // IS 2027: 10 000 000 € of IS (40 M€ at 25 %), contribution 304 821 €; acomptes paid 10 306 820 € with 304 820 € of
    // contribution sociale and 2 000 € of contribution sur les revenus locatifs; rents of 2027: 100 000 € (2 500 €)
    const form = balance2572({
      filingYear: 2028,
      closingDate: '2027-12-31',
      normalRateBaseCents: 40_000_000 * EUR,
      reducedRateBaseCents: 0,
      carriedCreditsCents: [],
      refundableCreditsCents: [],
      acomptesPaidCents: 10_306_820 * EUR,
      socialContributionBaseCents: 9_237_000 * EUR,
      socialContributionCents: 304_821 * EUR,
      socialContributionInstalmentsPaidCents: 304_820 * EUR,
      rentalIncomeCents: 100_000 * EUR,
      rentalContributionInstalmentPaidCents: 2_000 * EUR,
    })
    if (!form) throw new Error('2572 not held')
    const euros = Object.fromEntries(form.lines.map((l) => [l.code, l.euros]))
    expect(euros).toMatchObject({ 'II-D01': 10_000_000, '01': 0, '06': 0, 'III-A04': 304_820, '03': 1, 'IV-A03': 2_000, '04': 500, '11': 501 })
    expect(form.socialContribution).toMatchObject({ balanceCents: 1 * EUR, excessCents: 0 })
  })
})

describe('rents of the premises let', () => {
  const premises = (over: Partial<LetPremises['letting']> = {}, id = 'p1'): LetPremises => ({
    id,
    label: `Local ${id}`,
    startOn: '2010-01-01',
    endOn: null,
    letting: { buildingCompletedOn: '2000-06-30', subjectToVat: false, incomeAccountCode: '752', annualRentCents: null, exemption: null, ...over },
  })
  const accounts = [
    { code: '752000', debitCents: 0, creditCents: 3_000_000_000 },
    { code: '752100', debitCents: 50_000, creditCents: 0 },
    { code: '706', debitCents: 0, creditCents: 1_000_000 },
  ]

  it('reads the rent of the books and applies rentalIncomeScope (CGI art. 234 nonies)', () => {
    // Above 2^31 cents: 29 999 500 € of rent on 752
    const income = rentalIncomeOfPremises([premises()], accounts, '2026-01-01', '2026-12-31')
    expect(income).toMatchObject({ baseCents: 2_999_950_000, unknown: 0 })
    expect(income?.lines[0]).toMatchObject({ rentCents: 2_999_950_000, from: 'books', scope: { liable: true, buildingOfFifteenYears: true } })
  })

  it('leaves out a building of less than fifteen years, a rent under VAT, an exempt lease, a small rent', () => {
    const at = (over: Partial<LetPremises['letting']>) => rentalIncomeOfPremises([premises(over)], accounts, '2026-01-01', '2026-12-31')
    expect(at({ buildingCompletedOn: '2012-06-30' })?.lines[0].scope).toMatchObject({ liable: false, buildingOfFifteenYears: false })
    expect(at({ subjectToVat: true })?.lines[0].scope).toMatchObject({ liable: false, exemption: 'subject-to-vat' })
    expect(at({ exemption: 'lease-to-state' })?.lines[0].scope).toMatchObject({ liable: false, exemption: 'lease-to-state' })
    // 1 830 € a year or less
    expect(at({ annualRentCents: 1_830 * EUR })?.lines[0]).toMatchObject({ from: 'typed', scope: { liable: false, exemption: 'rent-at-most-threshold' } })
    expect(at({ buildingCompletedOn: '2012-06-30' })?.baseCents).toBe(0)
  })

  it('cannot split an account two premises share: their rent is unknown until typed', () => {
    const income = rentalIncomeOfPremises([premises({}, 'a'), premises({}, 'b'), premises({ annualRentCents: 24_000 * EUR }, 'c')], accounts, '2026-01-01', '2026-12-31')
    expect(income?.unknown).toBe(2)
    expect(income?.baseCents).toBe(24_000 * EUR)
  })

  it('gives nothing when no premises is let during the exercice', () => {
    expect(rentalIncomeOfPremises([{ ...premises(), endOn: '2025-06-30' }], accounts, '2026-01-01', '2026-12-31')).toBeNull()
  })
})
