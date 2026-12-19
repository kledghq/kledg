/**
 * The rows of the impôt sur les sociétés swapped to @kledg/law 0.39.0:
 * - the 2069-A-SD of the research and innovation expenses typed
 *   (`form2069ALines`, millésime 2026);
 * - the expenses paid abroad (`foreignExpenseDeductibility`, CGI art. 238 A;
 *   `returnStatements`, art. 54 quater), added back on the « divers » line
 *   (`liasseAdjustmentLine` otherAddBack);
 * - the filing and payment of the taxe sur les actifs non professionnels
 *   (`nonProfessionalAssetsTaxFiling`, CGI art. 235 ter C, V and VII);
 * - the EU size of the innovation credit answered (`researchTaxCredit`);
 * - the change of activity answered (`activityChange`, CGI art. 221, 5, b).
 * Amounts above 2^31 cents.
 */

import { describe, expect, it } from 'vitest'
import { manualAdjustments, type ManualLine } from '../adjustments'
import { corporateTaxChecks, type CheckInput } from '../checks'
import { CorporateTaxFactsSchema, parseCorporateTaxFacts } from '../facts'
import { foreignExpensesOf } from '../foreign-expenses'
import { form2069A } from '../form-2069a'
import { nonProfessionalAssetsDeadline, nonProfessionalAssetsTaxOf } from '../non-professional-assets'
import { RULES } from '@/lib/deadlines/rules'

const k = (euros: number) => Math.round(euros * 100)
const line = (kind: ManualLine['kind'], amountCents: number): ManualLine => ({ id: kind, kind, label: kind, amountCents })

describe('form2069A', () => {
  it('fills the lines of the 2069-A-SD from the expenses typed and gives those the form computes, in whole euros', () => {
    const form = form2069A('2026-12-31', [line('research-staff', k(30_000_000)), line('research-grants', k(1_000_000)), line('innovation', k(200_000))])
    // Closing on 31 December 2026: the return of 2027, the 2026 form read
    expect(form).toMatchObject({ millesime: 2026, requestedMillesime: 2027, frameIIIB: false })
    const amount = (l: string) => form?.rows.find((r) => r.line === l)
    expect(amount('3a')).toMatchObject({ amount: 30_000_000, computed: false })
    // Flat operating costs of 40 % of the staff expenses (line 6)
    expect(amount('6')).toMatchObject({ amount: 12_000_000, computed: true })
    expect(amount('26a')?.amount).toBe(41_000_000)
    // 30 % up to 100 M€
    expect(amount('36')?.amount).toBe(12_300_000)
    // Innovation: 20 % of 200 000 €
    expect(amount('77')?.amount).toBe(40_000)
    expect(form?.totalCredit).toBe(12_340_000)
    expect(form?.sources.map((s) => s.label)).toEqual(expect.arrayContaining([expect.stringMatching(/^Formulaire 2069-A-SD/)]))
  })

  it('is null without research or innovation expenses', () => {
    expect(form2069A('2026-12-31', [line('reintegration', k(1_000))])).toBeNull()
  })
})

describe('foreignExpensesOf', () => {
  it('adds back an expense paid to a payee under a privileged regime without proof, and puts a deducted one paid in a non-cooperative State on the relevé', () => {
    const result = foreignExpensesOf([
      { label: 'Intérêts Offshore', kind: 'interest', amountCents: k(25_000_000), nonCooperativeState: true, realOperationsProven: true, mainPurposeProven: true },
      // Taxed 100 € where the French tax would be 1 000 €: more than 40 % below
      { label: 'Services', kind: 'services', amountCents: k(5_000), taxPaidCents: k(100), frenchTaxCents: k(1_000) },
    ], '2026-12-31')
    expect(result.rows).toEqual([
      expect.objectContaining({ label: 'Intérêts Offshore', covered: 'non-cooperative-state', deductible: true, onStatement: true }),
      expect.objectContaining({ label: 'Services', covered: 'privileged-regime', deductible: false, onStatement: false }),
    ])
    expect(result.adjustments).toEqual([expect.objectContaining({ id: 'foreign-expense-2', kind: 'reintegration', amountCents: k(5_000), form: { simplified: '330', normal: 'WQ' } })])
    expect(result.statement).toEqual({ due: true, totalCents: k(25_000_000) })
  })

  it('is empty without expenses typed', () => {
    expect(foreignExpensesOf([], '2026-12-31')).toEqual({ rows: [], adjustments: [], statement: null })
  })
})

describe('taxe sur les actifs non professionnels: filing and payment', () => {
  it('is declared on an annex to the return of results and paid by the IS balance day', () => {
    const tax = nonProfessionalAssetsTaxOf({ endDate: '2026-12-31', accounts: [], rentsIn706: false, facts: { assetsMarketValueCents: k(6_000_000), naturalPersonSharePercent: 100, baseCents: k(50_000_000) }, largestNaturalPersonPercent: null })
    expect(tax?.filing).toEqual({ annexToResultReturn: true, paymentDeadline: '2027-05-15' })
  })

  it('puts the payment in the calendar once a base is typed, for the exercices the tax concerns', () => {
    expect(nonProfessionalAssetsDeadline('2026-12-31', { baseCents: k(5_000_000) })).toMatchObject({ ruleId: 'taxe-actifs-non-professionnels', legalDate: '2027-05-15', form: 'Annexe à la déclaration de résultat' })
    expect(nonProfessionalAssetsDeadline('2026-12-31', {})).toBeNull()
    expect(nonProfessionalAssetsDeadline('2025-12-31', { baseCents: k(5_000_000) })).toBeNull()
    expect(RULES['taxe-actifs-non-professionnels']).toMatchObject({ category: 'is', form: 'Annexe à la déclaration de résultat' })
  })
})

describe('the EU size of the innovation credit', () => {
  const lines = [line('innovation', k(500_000)), line('research-staff', k(100_000))]
  const research = (size: 'small' | 'medium' | 'other' | null) => manualAdjustments(lines, { closing: '2026-12-31', turnoverCents: 0, researchSize: size }).research

  it('takes the size answered, else assumes a medium company and says so', () => {
    expect(research(null)).toMatchObject({ size: 'medium', sizeFrom: 'assumed', innovationCreditCents: k(80_000) })
    expect(research('small')).toMatchObject({ size: 'small', sizeFrom: 'answer', innovationCreditCents: k(80_000) })
    // Neither small nor medium: no innovation credit (CGI art. 244 quater B, II, k)
    expect(research('other')).toMatchObject({ sme: false, sizeFrom: 'answer', innovationCreditCents: 0, researchCreditCents: k(42_000) })
  })
})

describe('the change of activity answered', () => {
  const base: CheckInput = { closingDate: '2026-12-31', drafts: { count: 0, numbers: [] }, unreconciled: { count: 0, totalCents: 0 }, yearInProgress: false, unanswered: [], deficitsKnown: true, otherDividendsCents: 0, unreachableSubsidiaries: 0, receptionsCents: 0, foreignTaxCents: 0, taxGroupCents: 0, acomptes: { recordedCents: 0, bookedCents: 0 } }
  const figures = { before: { turnoverCents: k(30_000_000), headcount: 0, grossFixedAssetsCents: k(1_000_000) }, after: { turnoverCents: k(70_000_000), headcount: 0, grossFixedAssetsCents: k(1_000_000) }, headcountKnown: false }
  const check = (operation: 'none' | 'added' | 'given-up' | null) => corporateTaxChecks({ ...base, activity: { ...figures, operation } }).find((c) => c.id === 'activity-change')

  it('tests only the operation declared, and nothing when none is', () => {
    expect(check(null)).toMatchObject({ title: 'Changement d’activité réelle à examiner' })
    expect(check('added')).toMatchObject({ title: 'Changement de l’activité réelle', detail: expect.stringContaining('Une activité a été ajoutée') })
    // The turnover rises: an activity given up does not explain it
    expect(check('given-up')).toBeUndefined()
    expect(check('none')).toBeUndefined()
  })
})

describe('CorporateTaxFactsSchema', () => {
  it('keeps the facts typed and refuses an unknown size or a negative amount', () => {
    expect(CorporateTaxFactsSchema.safeParse({ researchSize: 'large' }).success).toBe(false)
    expect(CorporateTaxFactsSchema.safeParse({ foreignExpenses: [{ label: 'x', kind: 'interest', amountCents: -1 }] }).success).toBe(false)
    expect(parseCorporateTaxFacts({ researchSize: 'small', exceptionalEstimate: { estimatedCents: k(30_000_000) } })).toEqual({ researchSize: 'small', exceptionalEstimate: { estimatedCents: k(30_000_000) } })
    // An older shape: no guess
    expect(parseCorporateTaxFacts({ researchSize: 'large' })).toEqual({})
  })
})
