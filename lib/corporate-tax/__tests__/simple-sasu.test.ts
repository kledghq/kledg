/**
 * The corporate tax of a simple SASU (régime simplifié or réel normal,
 * reduced rate, no group): the relevé 2571-SD of each acompte on its own
 * reference, the acomptes paid of the 2572-SD, the claims of the 2573-SD,
 * the average sums left on the partners' current accounts and the
 * sumptuary expenses approved by the associés.
 *
 * Sources: CGI art. 1668 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033836779;
 * CGI ann. III art. 359 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006299811;
 * art. 1668 D https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000022178453;
 * art. 220 quinquies https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053560738;
 * art. 39, 1, 3° and 39, 4 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542680;
 * art. 223 quater; notices 2571-NOT-SD and 2572-NOT-SD 2026; form 2573-SD.
 */

import { describe, expect, it } from 'vitest'
import { referenceTax, scheduleAcomptes, socialContributionAcompte, type AcompteDue, type AcompteReference } from '../acomptes'
import { manualAdjustments } from '../adjustments'
import { balance2572 } from '../form-2572'
import { refundClaims } from '../form-2573'
import { averageSumsLeftCents, financialChargeBalances, interestLimitsAdjustment, interestLimitsOf, partnerInterest } from '../partner-interest'
import { releveRows } from '../releve-rows'
import { durationOf } from '../rules'

const k = (euros: number) => Math.round(euros * 100)
const YEAR = durationOf('2026-01-01', '2026-12-31')
const dues: AcompteDue[] = [1, 2, 3, 4].map((number, i) => {
  const date = ['2027-03-15', '2027-06-15', '2027-09-15', '2027-12-15'][i]
  return { number, date, legalDate: date, deadlineId: `is-acompte:2027-12-31:${number}` }
})
const ref = (profitEuros: number, over: Partial<AcompteReference> = {}): AcompteReference => ({ label: 'exercice 2026', profitCents: k(profitEuros), duration: YEAR, reducedRate: true, filed: false, ...over })

describe('relevé 2571-SD of each acompte (CGI art. 1668, 1; ann. III art. 359)', () => {
  it('computes the first acompte on N-2 until the N-1 return is due, regularises the second, then N-1', () => {
    const s = scheduleAcomptes({ dues, asOf: '2026-12-31', current: ref(60_000), previous: ref(53_333, { label: 'exercice 2025' }), firstOnPrevious: true })
    const [first, second, third, fourth] = s.items.map((i) => i.releve)
    // N-2 (2025): 42 500 € x 3,75 % = 1 594 €, 10 833 € x 6,25 % = 677 €
    expect(first).toMatchObject({ reducedBaseCents: k(42_500), normalBaseCents: k(10_833), a01Cents: k(677), a02Cents: k(1_594), a04Cents: k(2_271), a05Cents: 0, a06Cents: k(2_271), a18Cents: k(2_271), totalCents: k(2_271) })
    // N-1 (2026): 1 594 € + 17 500 € x 6,25 % = 1 094 €; A05 brings the first two to two quarters: 2 688 - 2 271 = 417 €
    expect(second).toMatchObject({ normalBaseCents: k(17_500), a04Cents: k(2_688), a05Cents: k(417), a06Cents: k(3_105), a18Cents: k(3_105), totalCents: k(3_105) })
    expect(third).toMatchObject({ a04Cents: k(2_688), a05Cents: 0, a06Cents: k(2_688), totalCents: k(2_688) })
    expect(fourth?.totalCents).toBe(k(2_688))
    expect(s.items.map((i) => i.payableCents)).toEqual([k(2_271), k(3_105), k(2_688), k(2_688)])
    // A simple company owes no contribution sociale: no B line, the total is A18
    expect(releveRows(second!).map((r) => r.code)).toEqual(['A01', 'A02', 'A04', 'A05', 'A06', 'A17', 'A18', 'Total'])
  })

  it('sets the credits off on the relevé (A17) and pays the rest (A18)', () => {
    const s = scheduleAcomptes({ dues, asOf: '2026-12-31', current: ref(60_000), previous: null, firstOnPrevious: false, credits: [{ line: 'A16', cents: k(500) }] })
    expect(s.items[0].releve).toMatchObject({ a06Cents: k(2_688), a17Cents: k(500), a18Cents: k(2_188), totalCents: k(2_188) })
  })

  it('keeps the relevé of an unknown first acompte open, and adds the rents of B01 to the last one', () => {
    const s = scheduleAcomptes({ dues, asOf: '2026-12-31', current: ref(60_000), previous: null, firstOnPrevious: true, rentalIncomeCents: k(10_000) })
    expect(s.items[0].releve).toBeNull()
    expect(s.items[3].releve).toMatchObject({ b01Cents: k(250), totalCents: k(2_688 + 250) })
  })

  it('computes the versement of the contribution sociale on the same reference as the IS line, B04 regularising it (CGI art. 1668 D)', () => {
    const previous = ref(4_000_000, { label: 'exercice 2025', reducedRate: false })
    const current = ref(5_000_000, { reducedRate: false })
    const s = scheduleAcomptes({ dues, asOf: '2026-12-31', current, previous, firstOnPrevious: true })
    const onPrevious = socialContributionAcompte(dues[0].legalDate, referenceTax(previous, dues[0].legalDate), false)
    const onCurrent = socialContributionAcompte(dues[0].legalDate, referenceTax(current, dues[0].legalDate), false)
    expect(onPrevious.instalmentCents).toBeGreaterThan(0)
    expect(s.items[0].releve?.b03Cents).toBe(onPrevious.instalmentCents)
    expect(s.items[1].releve?.b04Cents).toBe(onCurrent.instalmentCents - onPrevious.instalmentCents)
    expect(s.items[1].releve?.b05Cents).toBe(2 * onCurrent.instalmentCents - onPrevious.instalmentCents)
    expect(s.items[2].releve?.b05Cents).toBe(onCurrent.instalmentCents)
  })
})

describe('relevé de solde 2572-SD and claims of the 2573-SD (CGI art. 1668, 2; art. 220 quinquies)', () => {
  const solde = (paid: number) => balance2572({ filingYear: 2027, closingDate: '2026-12-31', normalRateBaseCents: 0, reducedRateBaseCents: k(20_000), carriedCreditsCents: [], refundableCreditsCents: [], acomptesPaidCents: k(paid), socialContributionBaseCents: 0 })

  it('gives the IS the acomptes pay (II-C25)', () => {
    expect(solde(0)?.taxAfterCreditsEuros).toBe(3_000)
  })

  it('claims the excess of the acomptes back within thirty days of filing', () => {
    // 20 000 € at 15 %: 3 000 €; 4 000 € of acomptes paid on the 2025 profit: 1 000 € to claim
    expect(solde(4_000)?.excessEuros).toBe(1_000)
    const claims = refundClaims({ closing: '2026-12-31', taxDueCents: k(3_000), instalmentsPaidCents: k(4_000), filedOn: '2027-05-15', asOf: '2027-05-15' })
    expect(claims).toHaveLength(1)
    expect(claims[0]).toMatchObject({ id: 'overpaid-tax', claimCents: k(1_000), refundableCents: k(1_000), refundBy: '2027-06-14' })
    expect(claims[0].note).toContain('2572-SD lui-même, case 14')
    expect(refundClaims({ closing: '2026-12-31', taxDueCents: k(3_000), instalmentsPaidCents: k(3_000), filedOn: '2027-05-15', asOf: '2027-05-15' })).toEqual([])
  })

  it('lists the carry-back claim, refundable after the fifth year following the closing', () => {
    const [claim] = refundClaims({ closing: '2026-12-31', taxDueCents: 0, instalmentsPaidCents: 0, filedOn: '2027-05-15', carryBackClaimCents: k(2_500), asOf: '2027-05-15' })
    expect(claim).toMatchObject({ id: 'carry-back', claimCents: k(2_500), refundableCents: 0, refundableAfter: '2031-12-31', refundBy: null })
    const later = refundClaims({ closing: '2026-12-31', taxDueCents: 0, instalmentsPaidCents: 0, filedOn: '2027-05-15', carryBackClaimCents: k(2_500), asOf: '2032-01-10' })
    expect(later[0].refundableCents).toBe(k(2_500))
  })
})

describe('partners’ current accounts (CGI art. 39, 1, 3°)', () => {
  it('averages the credit balance of 455 day by day over the exercice', () => {
    // 10 000 € all year, 20 000 € more from 1 July (184 days of 365)
    const average = averageSumsLeftCents({
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      openingCents: 0,
      movements: [
        { date: '2026-01-01', netCreditCents: k(10_000) },
        { date: '2026-07-01', netCreditCents: k(20_000) },
        { date: '2027-01-01', netCreditCents: k(99_000) },
      ],
    })
    expect(average).toBe(Math.round((k(10_000) * 365 + k(20_000) * 184) / 365))
    // A debit balance (the associé owes the company) counts as nothing left
    expect(averageSumsLeftCents({ startDate: '2026-01-01', endDate: '2026-12-31', openingCents: -k(5_000), movements: [] })).toBe(0)
  })

  it('caps the interest at the limit rate on the average from the books, and says where it comes from', () => {
    const result = partnerInterest({ opening: '2026-01-01', closing: '2026-12-31', duration: YEAR, interestPaidCents: k(1_000), averageLoansCents: k(10_000), averageFrom: 'books', rateBp: null, capitalPaidUp: true })
    expect(result).toMatchObject({ averageFrom: 'books', rateFrom: 'law', rateBp: 448 })
    // 10 000 € at 4,48 % (partnerInterestLimitRate, from the avis on usury of @kledg/law, 2026): 448 € deductible, 552 € added back
    expect(result.result).toMatchObject({ interestAtLimitRateCents: k(448), deductibleCents: k(448), nonDeductibleCents: k(552) })
  })

  it('has nothing disallowed under art. 212, I and 212 bis for a SASU whose associé is a natural person (interestDeductionLimits)', () => {
    const result = partnerInterest({ opening: '2026-01-01', closing: '2026-12-31', duration: YEAR, interestPaidCents: k(1_000), averageLoansCents: k(10_000), averageFrom: 'books', rateBp: null, capitalPaidUp: true, financialChargesCents: k(3_000), financialIncomeCents: k(200) })
    // Net charges after the 552 € added back under art. 39, 1, 3°: 3 000 - 552 - 200 = 2 248 €, within 3 M€
    expect(result.limits).toMatchObject({ nothingDisallowed: true, netChargesCents: k(2_248), capCents: k(3_000_000), legalPersonAssociate: false })
    expect(result.limits?.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CGI, art. 212 bis']))
    expect(result.adjustments.map((a) => a.id)).toEqual(['partner-interest'])
  })

  it('says when net financial charges pass their cap, above 2^31 cents, and nothing before 2019', () => {
    const big = partnerInterest({ opening: '2026-01-01', closing: '2026-12-31', duration: YEAR, interestPaidCents: 0, averageLoansCents: null, rateBp: null, capitalPaidUp: true, financialChargesCents: k(5_000_000), financialIncomeCents: k(100_000) })
    expect(big.limits).toMatchObject({ nothingDisallowed: false, netChargesCents: k(4_900_000), capCents: k(3_000_000) })
    expect(big.adjustments).toEqual([])
    expect(partnerInterest({ opening: '2018-01-01', closing: '2018-12-31', duration: YEAR, interestPaidCents: 0, averageLoansCents: null, rateBp: null, capitalPaidUp: true }).limits).toBeNull()
  })

  it('reads the financial charges and income of art. 212 bis, III in the books, the conditional accounts apart (financialChargeAccounts)', () => {
    const balances = [
      { code: '661100', balanceCents: k(30_000_000) },
      { code: '661500', balanceCents: k(1_000) },
      { code: '661200', balanceCents: k(500) },
      { code: '762700', balanceCents: -k(2_000) },
      { code: '768000', balanceCents: -k(300) },
      { code: '612200', balanceCents: k(4_000) },
      { code: '761000', balanceCents: -k(9_000) },
    ]
    expect(financialChargeBalances('2026-12-31', balances)).toMatchObject({
      chargesCents: k(30_001_000),
      incomeCents: k(2_000),
      conditional: { chargesCents: k(4_000), incomeCents: k(300), accounts: ['768000', '612200'] },
    })
    expect(financialChargeBalances('2018-12-31', balances)).toBeNull()
  })

  it('caps the net financial charges at 30 % of the tax EBITDA above 3 M€ and adds the excess back (taxEbitda, art. 212 bis, II)', () => {
    const input = { closing: '2026-12-31', duration: YEAR, financialChargesCents: k(5_000_000), financialIncomeCents: k(100_000) }
    const ebitda = (taxResultCents: number) => ({ taxResultCents, depreciationDeductedCents: k(2_000_000), depreciationReversalsCents: 0, impairmentProvisionsDeductedCents: 0, impairmentProvisionReversalsCents: 0 })
    // EBITDA 10 M€ + 4.9 M€ + 2 M€ = 16.9 M€: 30 % is 5.07 M€, above the net charges of 4.9 M€
    expect(interestLimitsOf(input, 0, null, ebitda(k(10_000_000)))).toMatchObject({ nothingDisallowed: true, taxEbitdaCents: k(16_900_000), capCents: k(5_070_000), addBackCents: 0 })
    // EBITDA 1 M€ + 4.9 M€ + 2 M€ = 7.9 M€: 30 % is 2.37 M€, the cap is 3 M€
    const capped = interestLimitsOf(input, 0, null, ebitda(k(1_000_000)))
    // Excess 1.9 M€, 75 % of it deducted by a stand-alone entity (VI bis): 475 000 € added back
    expect(capped).toMatchObject({ nothingDisallowed: false, taxEbitdaCents: k(7_900_000), capCents: k(3_000_000), addBackCents: k(475_000) })
    expect(interestLimitsAdjustment(capped, '2026-12-31')).toMatchObject({ id: 'interest-limits', kind: 'reintegration', amountCents: capped!.addBackCents })
    expect(interestLimitsAdjustment(interestLimitsOf(input, 0, null), '2026-12-31')).toBeNull()
  })
})

describe('sumptuary expenses (CGI art. 39, 4 and 223 quater)', () => {
  it('adds a sumptuary line back on 2033-B line 330 (divers à réintégrer) or 2058-A WF, counted in the amount the associés approve', () => {
    const result = manualAdjustments([{ id: 'yacht', kind: 'sumptuary', label: 'Location de yacht', amountCents: k(30_000_000) }], { closing: '2026-12-31', turnoverCents: k(100_000) })
    expect(result.adjustments).toEqual([expect.objectContaining({ kind: 'reintegration', amountCents: k(30_000_000), form: { simplified: '330', normal: 'WF' }, sumptuary: true })])
    expect(manualAdjustments([{ id: 'yacht', kind: 'sumptuary', label: 'Location de yacht', amountCents: k(1_200) }]).adjustments).toEqual([])
  })
})

describe('the carry-back claim on the 2573-SD (@kledg/law Remb2573_2026_demande.demande, Remb2573_2026_demande.cession, Remb2573_2026_demande.transferts)', () => {
  it('gives the case and the refund of the claim on the form of the millésime of the request, in whole euros', () => {
    // A claim of 25 000 000 € (above 2^31 cents), born on the closing of 2020, asked in 2026 once its period ran out
    const [claim] = refundClaims({ closing: '2020-12-31', taxDueCents: 0, instalmentsPaidCents: 0, filedOn: '2021-05-15', carryBackClaimCents: 2_500_000_000, asOf: '2026-03-10' })
    expect(claim.form).toMatchObject({ millesime: 2026, case: 'periodExpired', refundable: true, refund: 25_000_000, legalInterest: 0 })
    // Within its five years: not refundable yet
    const [early] = refundClaims({ closing: '2025-12-31', taxDueCents: 0, instalmentsPaidCents: 0, filedOn: '2026-05-15', carryBackClaimCents: 250_000, asOf: '2026-06-01' })
    expect(early.form).toMatchObject({ case: 'notRefundable', refundable: false, refund: 0 })
    // A request made in 2027, whose 2573-SD is not published yet: the line of the form of 2026, with the millésime asked for
    const [later] = refundClaims({ closing: '2026-12-31', taxDueCents: 0, instalmentsPaidCents: 0, filedOn: '2027-05-15', carryBackClaimCents: 250_000, asOf: '2027-05-15' })
    expect(later.form).toMatchObject({ millesime: 2026, requestedMillesime: 2027, case: 'notRefundable', refundable: false, refund: 0 })
  })
})
