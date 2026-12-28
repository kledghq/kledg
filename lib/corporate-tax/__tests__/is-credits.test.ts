/**
 * The partial corporate tax obligations of a SASU at the IS, with the
 * results of @kledg/law 0.36.0:
 * - the 2069-RCI-SD of the credits held (`form2069RciLines`): mécénat 60 %
 *   (CGI art. 238 bis), research (art. 244 quater B), family (art. 244
 *   quater F, `familyTaxCredit`), overseas (art. 244 quater W,
 *   `overseasInvestmentCredit` at 35 % under the IS);
 * - the 209 B profit added back on line L7 of the 2058-A-SD
 *   (`controlledForeignCompany`, `liasseAdjustmentLine`);
 * - the « divers » lines of the manual lines (`liasseAdjustmentLine`
 *   otherAddBack and otherDeduction);
 * - the taxe sur les actifs non professionnels at 20 % (CGI art. 235 ter C,
 *   `nonProfessionalAssetsTax`), for exercices closed from 31 December 2026;
 * - the advance payment of the contribution exceptionnelle on the 2572-SD
 *   (line V-A07, `isBalance2572`).
 * Amounts above 2^31 cents where the law converts them.
 */

import { describe, expect, it } from 'vitest'
import { manualAdjustments, type ManualLine } from '../adjustments'
import { exceptionalContributionSchedule } from '../acomptes'
import { corporateTaxChecks } from '../checks'
import { form2069Rci } from '../form-2069-rci'
import { balance2572 } from '../form-2572'
import { controlledForeignAdjustments, overseasCredits, OverseasInvestmentSchema } from '../international'
import { nonProfessionalAssetsTaxOf } from '../non-professional-assets'

const k = (euros: number) => Math.round(euros * 100)
const line = (kind: ManualLine['kind'], amountCents: number, id = kind): ManualLine => ({ id, kind, label: kind, amountCents })

describe('form2069Rci', () => {
  it('places, classes and totals the credits held, in whole euros', () => {
    const form = form2069Rci('2026-12-31', { giftsCents: k(15_000), turnoverCents: k(500_000), researchCreditCents: k(30_000_000), familyCreditCents: k(1_200), overseasCreditCents: k(3_500) })
    expect(form?.millesime).toBe(2026)
    expect(form?.rows.map((r) => [r.line, r.amount, r.frame, r.category, r.specialReturn])).toEqual([
      ['Mecenat', 9_000, 1, 'reportable', false],
      ['Recherche', 30_000_000, 2, 'reportable', true],
      ['Famille', 1_200, 2, 'nonReportableRefundable', true],
      ['OutreMerSecteurProductif', 3_500, 2, 'nonReportableRefundable', true],
    ])
    expect(form?.totals).toEqual({ nonReportableNonRefundable: 0, reportable: 30_009_000, reportableNonRefundable: 0, nonReportableRefundable: 4_700 })
    expect(form?.total).toBe(30_013_700)
    // Gifts above 10 000 €: annexe III
    expect(form?.annexRequired).toBe(true)
    expect(form?.rows[1].label).toMatch(/2069-A-SD/)
  })

  it('is null without any credit, and reads the nearest millésime until the form of the year is held', () => {
    expect(form2069Rci('2026-12-31', { giftsCents: 0, turnoverCents: 0, researchCreditCents: 0, familyCreditCents: 0, overseasCreditCents: 0 })).toBeNull()
    const later = form2069Rci('2027-12-31', { giftsCents: 0, turnoverCents: 0, researchCreditCents: 0, familyCreditCents: k(500), overseasCreditCents: 0 })
    // Closing on 31 December 2027: the return of 2028
    expect(later).toMatchObject({ requestedMillesime: 2028, millesime: 2026, total: 500 })
  })
})

describe('overseasCredits', () => {
  it('computes the credit of CGI art. 244 quater W at 35 % under the IS, on the investments of that scheme with a base', () => {
    const facts = {
      overseasInvestments: [
        OverseasInvestmentSchema.parse({ label: 'Navire', scheme: '244 quater W', creditBaseCents: k(40_000_000), inServiceOn: '2026-06-01' }),
        OverseasInvestmentSchema.parse({ label: 'Sans base', scheme: '244 quater W' }),
        OverseasInvestmentSchema.parse({ label: 'Défiscalisation', scheme: '217 undecies', creditBaseCents: k(100_000) }),
      ],
    }
    expect(overseasCredits(facts, '2026-01-01', '2026-12-31')).toEqual([{ label: 'Navire', baseCents: k(40_000_000), ratePercent: 35, creditCents: k(14_000_000) }])
  })

  it('leaves out an investment put into service in another exercice: its credit goes on the IS of that one (CGI art. 244 quater W, IV, 1; 199 ter U)', () => {
    const facts = { overseasInvestments: [OverseasInvestmentSchema.parse({ label: 'Navire', scheme: '244 quater W', creditBaseCents: k(100_000), inServiceOn: '2025-11-15' })] }
    expect(overseasCredits(facts, '2026-01-01', '2026-12-31')).toEqual([])
    expect(overseasCredits(facts, '2025-01-01', '2025-12-31')).toHaveLength(1)
  })

  it('refuses a negative base and a day that is not one', () => {
    expect(OverseasInvestmentSchema.safeParse({ label: 'x', scheme: '244 quater W', creditBaseCents: -1 }).success).toBe(false)
    expect(OverseasInvestmentSchema.safeParse({ label: 'x', scheme: '244 quater W', inServiceOn: '2026-02-30' }).success).toBe(false)
  })
})

describe('controlledForeignAdjustments', () => {
  const entity = { name: 'Filiale Offshore', form: 'entity' as const, closingOn: '2026-12-31', holdingPercent: 100, notTaxed: true, localTaxCents: 0, frenchTaxCents: k(25_000), profitCents: k(100_000) }

  it('adds back the share of the profit taxable under CGI art. 209 B on line L7 of the 2058-A-SD, 330 of the 2033-B-SD', () => {
    expect(controlledForeignAdjustments({ foreignEntities: [entity] }, '2026-12-31')).toEqual([
      expect.objectContaining({ id: 'cfc-filiale-offshore-2026-12-31', kind: 'reintegration', label: 'Bénéfice imposable de Filiale Offshore (CGI, art. 209 B)', amountCents: k(100_000), form: { simplified: '330', normal: 'L7' } }),
    ])
  })

  it('adds back a profit above 2^31 cents', () => {
    expect(controlledForeignAdjustments({ foreignEntities: [{ ...entity, profitCents: k(50_000_000) }] }, '2026-12-31')[0].amountCents).toBe(k(50_000_000))
  })

  it('adds nothing for an entity in the EU without an artificial arrangement', () => {
    expect(controlledForeignAdjustments({ foreignEntities: [{ ...entity, inEu: true }] }, '2026-12-31')).toEqual([])
  })

  it('places the manual reintegrations and deductions on the « divers » lines of the table', () => {
    const result = manualAdjustments([line('reintegration', k(100_000)), line('deduction', k(500))], { closing: '2026-12-31', turnoverCents: 0 })
    expect(result.adjustments.map((a) => [a.kind, a.form])).toEqual([
      ['reintegration', { simplified: '330', normal: 'WQ' }],
      ['deduction', { simplified: '350', normal: 'XG' }],
    ])
    // Dated: without a closing day the lines are left out
    expect(manualAdjustments([line('reintegration', k(100_000))]).adjustments).toEqual([])
  })
})

describe('family credit', () => {
  it('computes the crédit d’impôt famille from the expenses and grants typed by base, a refundable credit', () => {
    // 50 % of (100 000 - 20 000), 25 % of 40 000, 10 % of 30 000: 40 000 + 10 000 + 3 000
    const result = manualAdjustments([line('family-childcare', k(100_000)), line('family-childcare-grants', k(20_000)), line('family-personal-services', k(40_000)), line('family-training-leave', k(30_000))], { closing: '2026-12-31', turnoverCents: 0 })
    expect(result.family).toEqual({
      childcareCents: k(100_000),
      personalServicesCents: k(40_000),
      trainingAndLeaveCents: k(30_000),
      grantsCents: k(20_000),
      childcareRatePercent: 50,
      personalServicesRatePercent: 25,
      trainingAndLeaveRatePercent: 10,
      ceilingCents: k(500_000),
      creditBeforeCeilingCents: k(53_000),
      creditCents: k(53_000),
    })
    expect(result.credits).toEqual([{ id: 'family-credit', label: 'Crédit d’impôt famille (CGI, art. 244 quater F)', amountCents: k(53_000), family: true }])
    expect(result.familyCreditCents).toBe(k(53_000))
  })

  it('caps the credit at 500 000 €, on expenses above 2^31 cents', () => {
    const result = manualAdjustments([line('family-childcare', k(30_000_000))], { closing: '2026-12-31', turnoverCents: 0 })
    expect(result.family).toMatchObject({ creditBeforeCeilingCents: k(15_000_000), creditCents: k(500_000) })
  })

  it('no longer counts a family credit typed as an amount, and the checks say so', () => {
    const result = manualAdjustments([line('family-credit', k(1_200)), line('exceptional-advance-paid', k(9_800_000_000))], { closing: '2026-12-31', turnoverCents: 0 })
    expect(result.credits).toEqual([])
    expect(result.family).toBeNull()
    expect(result.familyCreditTypedCents).toBe(k(1_200))
    expect(result.exceptionalAdvancePaidCents).toBe(k(9_800_000_000))
    expect(manualAdjustments([], { closing: '2026-12-31', turnoverCents: 0 }).exceptionalAdvancePaidCents).toBeNull()
    const checks = corporateTaxChecks({ closingDate: '2026-12-31', drafts: { count: 0, numbers: [] }, unreconciled: { count: 0, totalCents: 0 }, yearInProgress: false, unanswered: [], deficitsKnown: true, otherDividendsCents: 0, unreachableSubsidiaries: 0, receptionsCents: 0, foreignTaxCents: 0, taxGroupCents: 0, acomptes: { recordedCents: 0, bookedCents: 0 }, familyCreditTypedCents: k(1_200) })
    expect(checks.find((c) => c.id === 'family-credit')).toMatchObject({ severity: 'warning', title: 'Crédit d’impôt famille à ressaisir' })
  })
})

describe('contribution exceptionnelle on the 2572-SD', () => {
  const input = { filingYear: 2026, closingDate: '2025-12-31', normalRateBaseCents: k(400_000_000), reducedRateBaseCents: 0, carriedCreditsCents: [], refundableCreditsCents: [], acomptesPaidCents: 0, socialContributionBaseCents: 0 }

  it('deducts the advance payment typed (V-A07) from the contribution to pay (A0)', () => {
    const exceptional = { turnoverCents: k(1_500_000_000), baseCents: k(100_000_000), ratePercent: 20.6 }
    const without = balance2572({ ...input, exceptional })
    const paid = balance2572({ ...input, exceptional: { ...exceptional, paidCents: k(20_000_000) } })
    expect(without?.lines.find((l) => l.code === 'V-A04')?.euros).toBe(20_600_000)
    expect(without?.lines.some((l) => l.code === 'V-A07')).toBe(false)
    expect(without?.lines.find((l) => l.code === 'A0')?.euros).toBe(20_600_000)
    expect(paid?.lines.find((l) => l.code === 'V-A07')?.euros).toBe(20_000_000)
    expect(paid?.lines.find((l) => l.code === 'A0')?.euros).toBe(600_000)
  })

  it('says whether the advance payment is recorded', () => {
    const result = { turnoverCents: k(1_500_000_000), previousTurnoverCents: k(1_500_000_000), previousKnown: true, secondExercice: false, liable: true, ratePercent: 20.6, baseCents: k(100_000_000), contributionCents: k(20_600_000) }
    const check = (advancePaidCents: number | null) => corporateTaxChecks({ closingDate: '2025-12-31', drafts: { count: 0, numbers: [] }, unreconciled: { count: 0, totalCents: 0 }, yearInProgress: false, unanswered: [], deficitsKnown: true, otherDividendsCents: 0, unreachableSubsidiaries: 0, receptionsCents: 0, foreignTaxCents: 0, taxGroupCents: 0, acomptes: { recordedCents: 0, bookedCents: 0 }, exceptional: { result, schedule: exceptionalContributionSchedule('2025-12-31', k(20_600_000), { paidCents: advancePaidCents }), advancePaidCents } }).find((c) => c.id === 'exceptional-contribution')
    expect(check(null)?.items?.some((i) => i.startsWith('Versement anticipé non saisi'))).toBe(true)
    expect(check(k(20_188_000))?.items?.some((i) => i.startsWith('Versement anticipé saisi') && i.includes('V-A07'))).toBe(true)
  })
})

describe('nonProfessionalAssetsTaxOf', () => {
  // A holding: 6 M€ of securities, dividends 300 000 € out of 400 000 € of products
  const accounts = [
    { code: '261000', debitCents: k(6_000_000), creditCents: 0 },
    { code: '761000', debitCents: 0, creditCents: k(300_000) },
    { code: '706000', debitCents: 0, creditCents: k(100_000) },
  ]
  const input = { endDate: '2026-12-31', accounts, rentsIn706: false }

  it('computes the tax at 20 % on the base typed when the three conditions are met', () => {
    const tax = nonProfessionalAssetsTaxOf({ ...input, facts: { baseCents: k(30_000_000) }, largestNaturalPersonPercent: 100 })
    expect(tax).toMatchObject({ assetsCents: k(6_000_000), assetsFrom: 'books', sharePercent: 100, shareFrom: 'shareholders', passiveCents: k(300_000), productsCents: k(400_000), due: true, ratePercent: 20, baseCents: k(30_000_000), taxCents: k(6_000_000) })
  })

  it('owes nothing when no natural person holds half, and leaves the tax unknown without a base', () => {
    expect(nonProfessionalAssetsTaxOf({ ...input, facts: { naturalPersonSharePercent: 40, baseCents: k(1_000_000) }, largestNaturalPersonPercent: 100 })).toMatchObject({ shareFrom: 'typed', holdingConditionMet: false, due: false, taxCents: 0 })
    expect(nonProfessionalAssetsTaxOf({ ...input, facts: { naturalPersonSharePercent: 40, decisionPowerInFact: true }, largestNaturalPersonPercent: null })).toMatchObject({ holdingConditionMet: true, due: true, taxCents: null })
    // A market value typed under the threshold of 5 M€
    expect(nonProfessionalAssetsTaxOf({ ...input, facts: { assetsMarketValueCents: k(4_000_000) }, largestNaturalPersonPercent: 100 })).toMatchObject({ assetsFrom: 'typed', assetsConditionMet: false, due: false })
  })

  it('is null for an exercice closed before 31 December 2026', () => {
    expect(nonProfessionalAssetsTaxOf({ ...input, endDate: '2026-06-30', facts: {}, largestNaturalPersonPercent: 100 })).toBeNull()
  })
})
