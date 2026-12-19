/**
 * The partial corporate tax obligations of a SASU at the IS, with the
 * results of @kledg/law 0.36.0:
 * - the 2069-RCI-SD of the credits held (`form2069RciLines`): mécénat 60 %
 *   (CGI art. 238 bis), research (art. 244 quater B), family (art. 244
 *   quater F, typed), overseas (art. 244 quater W, `overseasInvestmentCredit`
 *   at 35 % under the IS);
 * - the 209 B profit proposed as a « divers » reintegration
 *   (`controlledForeignCompany`);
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
import { controlledForeignReintegrations, overseasCredits, OverseasInvestmentSchema } from '../international'
import { miscellaneousAdjustmentLine } from '../law-missing'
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
    expect(overseasCredits(facts, '2026-12-31')).toEqual([{ label: 'Navire', baseCents: k(40_000_000), ratePercent: 35, creditCents: k(14_000_000) }])
  })

  it('refuses a negative base and a day that is not one', () => {
    expect(OverseasInvestmentSchema.safeParse({ label: 'x', scheme: '244 quater W', creditBaseCents: -1 }).success).toBe(false)
    expect(OverseasInvestmentSchema.safeParse({ label: 'x', scheme: '244 quater W', inServiceOn: '2026-02-30' }).success).toBe(false)
  })
})

describe('controlledForeignReintegrations', () => {
  const entity = { name: 'Filiale Offshore', form: 'entity' as const, closingOn: '2026-12-31', holdingPercent: 100, notTaxed: true, localTaxCents: 0, frenchTaxCents: k(25_000), profitCents: k(100_000) }

  it('proposes the share of the profit taxable under CGI art. 209 B as a « divers » reintegration', () => {
    expect(controlledForeignReintegrations({ foreignEntities: [entity] })).toEqual([
      expect.objectContaining({ id: 'cfc-filiale-offshore-2026-12-31', kind: 'reintegration', label: 'Bénéfice imposable de Filiale Offshore (CGI, art. 209 B)', amountCents: k(100_000) }),
    ])
  })

  it('proposes nothing for an entity in the EU without an artificial arrangement', () => {
    expect(controlledForeignReintegrations({ foreignEntities: [{ ...entity, inEu: true }] })).toEqual([])
  })

  it('places the line, like any manual reintegration, on the « divers » lines (LAW-MISSING: liasseAdjustmentLine has none)', () => {
    expect(miscellaneousAdjustmentLine('reintegration').form).toEqual({ simplified: '330', normal: 'WQ' })
    expect(miscellaneousAdjustmentLine('deduction').form).toEqual({ simplified: '350', normal: 'XG' })
    const result = manualAdjustments([line('reintegration', k(100_000)), line('deduction', k(500))], { closing: '2026-12-31', turnoverCents: 0 })
    expect(result.adjustments.map((a) => [a.kind, a.form])).toEqual([
      ['reintegration', { simplified: '330', normal: 'WQ' }],
      ['deduction', { simplified: '350', normal: 'XG' }],
    ])
  })
})

describe('manual credits', () => {
  it('takes the family credit typed as a refundable credit, and the advance payment of the contribution exceptionnelle', () => {
    const result = manualAdjustments([line('family-credit', k(1_200)), line('exceptional-advance-paid', k(9_800_000_000))], { closing: '2026-12-31', turnoverCents: 0 })
    expect(result.credits).toEqual([{ id: 'family-credit', label: 'Crédit d’impôt famille (CGI, art. 244 quater F)', amountCents: k(1_200) }])
    expect(result.familyCreditCents).toBe(k(1_200))
    expect(result.exceptionalAdvancePaidCents).toBe(k(9_800_000_000))
    expect(manualAdjustments([], { closing: '2026-12-31', turnoverCents: 0 }).exceptionalAdvancePaidCents).toBeNull()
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
    const schedule = exceptionalContributionSchedule('2025-12-31', k(20_600_000))
    const check = (advancePaidCents: number | null) => corporateTaxChecks({ closingDate: '2025-12-31', drafts: { count: 0, numbers: [] }, unreconciled: { count: 0, totalCents: 0 }, yearInProgress: false, unanswered: [], deficitsKnown: true, otherDividendsCents: 0, unreachableSubsidiaries: 0, receptionsCents: 0, foreignTaxCents: 0, taxGroupCents: 0, acomptes: { recordedCents: 0, bookedCents: 0 }, exceptional: { result, schedule, advancePaidCents } }).find((c) => c.id === 'exceptional-contribution')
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
