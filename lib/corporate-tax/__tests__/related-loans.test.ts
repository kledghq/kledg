import { describe, expect, it } from 'vitest'
import { corporateTaxChecks, type CheckInput } from '../checks'
import { partnerInterest, type InterestLimits } from '../partner-interest'
import { registerLoanSums, type RegisterLoan } from '../related-loans'
import { durationOf } from '../rules'

const EUR = 100
const CLOSING = '2026-12-31'
const YEAR = durationOf('2026-01-01', CLOSING)

const loan = (over: Partial<RegisterLoan>): RegisterLoan => ({
  id: 'l1',
  kind: 'associate-current-account',
  lenderName: 'Holding SAS',
  lenderLink: 'related',
  marketRateBp: null,
  accountCode: '455100',
  concludedOn: '2025-06-01',
  principalCents: 200_000 * EUR,
  rateBp: 600,
  durationMonths: null,
  repayment: 'on-demand',
  firstRepaymentOn: null,
  ...over,
})

const sums = (loans: RegisterLoan[], booksAverageCents?: Map<string, number>, closing = CLOSING, opening = '2026-01-01') =>
  registerLoanSums({ loans, opening, closing, duration: durationOf(opening, closing), currentAccountRoot: '455', booksAverageCents })

describe('loans of related and associée enterprises from the register (CGI art. 212, I)', () => {
  it('reads the sums and interest of a current account and of a loan repaid in fine', () => {
    const r = sums([
      loan({}),
      // 1 000 000 € in fine at 5 % from 1 July 2026: 184 days of the exercice, five monthly interests of 4 166,67 €
      loan({ id: 'l2', kind: 'other-loan', lenderName: 'Mère SA', accountCode: '168100', concludedOn: '2026-07-01', principalCents: 1_000_000 * EUR, rateBp: 500, durationMonths: 24, repayment: 'in-fine' }),
      // A bank and an associate loan whose lender is not answered: in the total sums only
      loan({ id: 'l3', kind: 'bank', lenderName: 'Banque', lenderLink: null, accountCode: '164100', principalCents: 50_000 * EUR, rateBp: 300, durationMonths: 60, repayment: 'linear', concludedOn: '2026-01-15' }),
      loan({ id: 'l4', kind: 'associate-loan', lenderName: 'Associé', lenderLink: null, accountCode: '168800' }),
    ])
    expect(r.related.map((l) => l.loanId)).toEqual(['l1', 'l2'])
    expect(r.related[0]).toMatchObject({ lender: 'related', averageSumsCents: 200_000 * EUR, interestPaidCents: 12_000 * EUR, yearFraction: 1, onCurrentAccount: true, sumsFrom: 'register' })
    expect(r.related[1]).toMatchObject({ averageSumsCents: 1_000_000 * EUR, interestPaidCents: 2_083_335, onCurrentAccount: false })
    expect(r.related[1].yearFraction).toBeCloseTo(184 / 365, 10)
    expect(r.unanswered).toEqual([{ loanId: 'l4', lenderName: 'Associé' }])
    // 200 000 € all year and 1 000 000 € over 184 of 365 days
    expect(r.relatedSumsCents).toBe(200_000 * EUR + Math.round((1_000_000 * EUR * 184) / 365))
    expect(r.totalSumsCents).toBeGreaterThan(r.relatedSumsCents)
  })

  it('takes the balance of the account from the books for a current account', () => {
    const r = sums([loan({})], new Map([['l1', 150_000 * EUR]]))
    expect(r.related[0]).toMatchObject({ averageSumsCents: 150_000 * EUR, interestPaidCents: 9_000 * EUR, sumsFrom: 'books' })
  })
})

describe('art. 212, I through Cgi_212.interetsDUnPret, Cgi_212.interetsDesPrets, Cgi_212_bis.chargesFinancieresNettes of @kledg/law', () => {
  const base = { opening: '2026-01-01', closing: CLOSING, duration: YEAR, rateBp: null, capitalPaidUp: true as boolean | null, legalPersonAssociate: true }

  it('adds back the interest of a related current account above 4,48 %, and takes it out of art. 39, 1, 3°', () => {
    const related = sums([loan({})]).related
    // 6615: 12 000 € of the holding and 1 000 € of a natural person; 455: 220 000 € on average
    const r = partnerInterest({ ...base, interestPaidCents: 13_000 * EUR, averageLoansCents: 220_000 * EUR, financialChargesCents: 13_000 * EUR, relatedLoans: related })
    expect(r.interestPaidCents).toBe(1_000 * EUR)
    expect(r.averageLoansCents).toBe(20_000 * EUR)
    // 20 000 € at 4,48 % = 896 €: 104 € added back under art. 39, 1, 3°
    expect(r.result?.nonDeductibleCents).toBe(104 * EUR)
    // 200 000 € at 4,48 % = 8 960 €: 3 040 € of the 12 000 € added back under art. 212, I
    expect(r.limits?.relatedLoans[0]).toMatchObject({ covered: true, appliedRateBp: 448, interestAtAppliedRateCents: 8_960 * EUR, deductibleCents: 8_960 * EUR, nonDeductibleCents: 3_040 * EUR })
    expect(r.limits?.relatedNonDeductibleCents).toBe(3_040 * EUR)
    expect(r.limits?.nothingDisallowed).toBe(false)
    expect(r.adjustments.map((a) => [a.id, a.amountCents, a.form.normal, a.form.simplified])).toEqual([
      ['partner-interest', 104 * EUR, 'XZ', '330'],
      ['related-interest', 3_040 * EUR, 'XZ', '330'],
    ])
    expect(r.adjustments[1].memo).toMatchObject({ simplified: '247', amountCents: 3_040 * EUR })
  })

  it('admits the market rate the company justifies when it is higher', () => {
    const related = sums([loan({ marketRateBp: 550 })]).related
    const r = partnerInterest({ ...base, interestPaidCents: 12_000 * EUR, averageLoansCents: 200_000 * EUR, financialChargesCents: 12_000 * EUR, relatedLoans: related })
    // 200 000 € at 5,50 % = 11 000 €
    expect(r.limits?.relatedLoans[0]).toMatchObject({ appliedRateBp: 550, deductibleCents: 11_000 * EUR, nonDeductibleCents: 1_000 * EUR })
    expect(r.result).toBeNull()
    expect(r.adjustments.map((a) => a.id)).toEqual(['related-interest'])
  })

  it('covers an associée enterprise only from 21 February 2026', () => {
    const opening = '2025-01-01'
    const closing = '2025-12-31'
    const related = sums([loan({ lenderLink: 'associate', concludedOn: '2024-01-01' })], undefined, closing, opening).related
    const before = partnerInterest({ ...base, opening, closing, duration: durationOf(opening, closing), interestPaidCents: 12_000 * EUR, averageLoansCents: 200_000 * EUR, financialChargesCents: 12_000 * EUR, relatedLoans: related })
    expect(before.limits?.relatedLoans[0]).toMatchObject({ covered: false, nonDeductibleCents: 0 })
    expect(before.adjustments.map((a) => a.id)).not.toContain('related-interest')
    const after = partnerInterest({ ...base, interestPaidCents: 12_000 * EUR, averageLoansCents: 200_000 * EUR, financialChargesCents: 12_000 * EUR, relatedLoans: sums([loan({ lenderLink: 'associate' })]).related })
    expect(after.limits?.relatedLoans[0]).toMatchObject({ covered: true, nonDeductibleCents: 3_040 * EUR })
  })

  it('holds amounts above 2^31 cents', () => {
    const related = sums([loan({ principalCents: 500_000_000 * EUR })]).related
    const r = partnerInterest({ ...base, interestPaidCents: 30_000_000 * EUR, averageLoansCents: 500_000_000 * EUR, financialChargesCents: 30_000_000 * EUR, relatedLoans: related })
    // 500 000 000 € at 4,48 % = 22 400 000 € of 30 000 000 €
    expect(r.limits?.relatedNonDeductibleCents).toBe(7_600_000 * EUR)
  })

  it('tells a thinly capitalised company (art. 212 bis, VII)', () => {
    const related = sums([loan({})]).related
    const thin = partnerInterest({ ...base, interestPaidCents: 12_000 * EUR, averageLoansCents: 200_000 * EUR, financialChargesCents: 12_000 * EUR, relatedLoans: related, thinCapitalisation: { relatedSumsCents: 200_000 * EUR, totalSumsCents: 200_000 * EUR, openingEquityCents: 50_000 * EUR, closingEquityCents: 100_000 * EUR } })
    expect(thin.limits?.thinlyCapitalised).toBe(true)
    const not = partnerInterest({ ...base, interestPaidCents: 12_000 * EUR, averageLoansCents: 200_000 * EUR, financialChargesCents: 12_000 * EUR, relatedLoans: related, thinCapitalisation: { relatedSumsCents: 200_000 * EUR, totalSumsCents: 200_000 * EUR, openingEquityCents: 50_000 * EUR, closingEquityCents: 150_000 * EUR } })
    expect(not.limits?.thinlyCapitalised).toBe(false)
  })
})

describe('checks of art. 212, I', () => {
  const base: CheckInput = { closingDate: CLOSING, drafts: { count: 0, numbers: [] }, unreconciled: { count: 0, totalCents: 0 }, yearInProgress: false, unanswered: [], deficitsKnown: true, otherDividendsCents: 0, unreachableSubsidiaries: 0, receptionsCents: 0, foreignTaxCents: 0, taxGroupCents: 0, acomptes: { recordedCents: 0, bookedCents: 0 } }
  const limits: InterestLimits = { nothingDisallowed: true, netChargesCents: 0, capCents: 3_000_000 * EUR, taxEbitdaCents: null, addBackCents: 0, conditional: { chargesCents: 0, incomeCents: 0, accounts: [] }, legalPersonAssociate: true, relatedLoans: [], relatedNonDeductibleCents: 0, thinlyCapitalised: false, unansweredLenders: [], sources: [] }
  const ids = (over: Partial<CheckInput>) => corporateTaxChecks({ ...base, ...over }).map((c) => c.id)

  it('asks for the lender of an associate loan, else for the loan itself', () => {
    expect(ids({ interestLimits: { ...limits, unansweredLenders: [{ loanId: 'l', lenderName: 'Holding SAS' }] }, partnerInterestCents: 1_000 * EUR })).toContain('related-lenders')
    expect(ids({ interestLimits: limits, partnerInterestCents: 1_000 * EUR })).toContain('related-interest')
    expect(ids({ interestLimits: { ...limits, legalPersonAssociate: false }, partnerInterestCents: 1_000 * EUR })).not.toContain('related-interest')
  })
})
