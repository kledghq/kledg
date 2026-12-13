/**
 * Corporate tax worksheet: the rules added with the review of the profit
 * taxation (December 2026). Sources, verified against the DILA LEGI base of
 * 1 December 2026:
 * - CGI art. 235 ter C, version in force since 21 February 2026
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542687):
 *   taxe de 20 % on the non-professional assets of a société patrimoniale,
 *   assets "égale ou supérieure à 5 000 000 €" (I, A, 1°), passive income
 *   "plus de 50 %" of the operating and financial products (I, A, 3°),
 *   not deductible (IX), exercices clos from 31 December 2026 (NOTA).
 * - CGI art. 39, 1, 2°, version in force from 21 February 2026
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542680):
 *   amortisation of a fonds commercial deductible only for one acquired
 *   from 1 January 2022 to 31 December 2029; 39, 1, 5°: provisions.
 * - Forms 2033-B and 2058-A 2026: 318 / WE amortissements non déductibles,
 *   322 / WI provisions non déductibles, 350 / WU déductions.
 */

import { describe, expect, it } from 'vitest'
import { bookAdjustments, goodwillAdjustments, goodwillWindow, isDeductibleGoodwill, provisionAdjustments } from '../adjustments'
import { corporateTaxChecks, type CheckInput } from '../checks'
import { bookAssetsCents, nonProfessionalAssetsTest, passiveIncomeOf, passiveSharePercent } from '../non-professional-assets'

const e = (euros: number) => Math.round(euros * 100)
const debit = (code: string, cents: number) => ({ code, debitCents: cents, creditCents: 0 })
const credit = (code: string, cents: number) => ({ code, debitCents: 0, creditCents: cents })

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

describe('taxe sur les actifs non professionnels (CGI art. 235 ter C)', () => {
  // A holding: 6 M€ of buildings and shares, rents and dividends for 70 % of its products
  const holding = [
    debit('213', e(4_000_000)),
    credit('2813', e(500_000)),
    debit('261', e(2_000_000)),
    debit('512', e(300_000)),
    debit('411', e(20_000)),
    credit('401', e(10_000)),
    credit('7083', e(150_000)),
    credit('761', e(200_000)),
    credit('706', e(150_000)),
    credit('781', e(90_000)),
  ]

  it('reads the book value of the assets and the passive share of the products', () => {
    expect(bookAssetsCents(holding)).toBe(e(5_820_000))
    // 781 reprises are not products of the test; 706 is passive only for an SCI
    expect(passiveIncomeOf(holding, { rentsIn706: false })).toEqual({ passiveCents: e(350_000), productsCents: e(500_000) })
    expect(passiveIncomeOf(holding, { rentsIn706: true }).passiveCents).toBe(e(500_000))
  })

  it('flags the exercices closed from 31 December 2026 with assets of 5 M€ or more and passive income above half', () => {
    const test = nonProfessionalAssetsTest({ endDate: '2026-12-31', accounts: holding, rentsIn706: false })
    expect(test).toMatchObject({ applies: true, assetsOver: true, passiveOver: true, possible: true, firstClosing: '2026-12-31' })
    expect(passiveSharePercent(test)).toBe(70)
    expect(nonProfessionalAssetsTest({ endDate: '2026-12-30', accounts: holding, rentsIn706: false }).possible).toBe(false)
    // Exactly half is not "plus de 50 %"
    const half = [debit('261', e(5_000_000)), credit('761', e(100)), credit('706', e(100))]
    expect(nonProfessionalAssetsTest({ endDate: '2026-12-31', accounts: half, rentsIn706: false }).passiveOver).toBe(false)
    // Exactly 5 M€ is "égale ou supérieure"
    const threshold = [debit('261', e(5_000_000)), credit('761', e(100))]
    expect(nonProfessionalAssetsTest({ endDate: '2026-12-31', accounts: threshold, rentsIn706: false }).possible).toBe(true)
  })

  it('warns on the worksheet, asking to confirm the control by a natural person', () => {
    const test = nonProfessionalAssetsTest({ endDate: '2026-12-31', accounts: holding, rentsIn706: false })
    const check = corporateTaxChecks({ ...base, nonProfessionalAssets: test }).find((c) => c.id === 'non-professional-assets')
    expect(check).toMatchObject({ severity: 'warning' })
    expect(check?.detail).toMatch(/235 ter C/)
    expect(check?.detail).toMatch(/personne physique/)
    expect(check?.detail).toMatch(/63516/)
    expect(check?.detail).toContain('clos à compter du 31 décembre 2026')
    expect(corporateTaxChecks({ ...base, nonProfessionalAssets: { ...test, possible: false } }).map((c) => c.id)).not.toContain('non-professional-assets')
  })

  it('reintegrates the tax booked on 63516, not deductible (IX)', () => {
    const line = bookAdjustments([debit('63516', e(12_000))], '2026-12-31').find((a) => a.id === 'books-non-professional-assets')
    expect(line).toMatchObject({ kind: 'reintegration', amountCents: e(12_000), source: 'cgi235terC' })
  })
})

describe('fonds commercial (CGI art. 39, 1, 2°)', () => {
  const old = { label: 'Fonds de la rue Haute', acquisitionDate: '2021-12-31', yearCents: e(5_000) }
  const recent = { label: 'Fonds du port', acquisitionDate: '2022-01-01', yearCents: e(3_000) }

  it('deducts the amortisation of a fonds acquired from 2022 to 2029 only', () => {
    expect(isDeductibleGoodwill('2021-12-31', '2026-12-31')).toBe(false)
    expect(isDeductibleGoodwill('2022-01-01', '2026-12-31')).toBe(true)
    expect(isDeductibleGoodwill('2029-12-31', '2026-12-31')).toBe(true)
    expect(isDeductibleGoodwill('2030-01-01', '2026-12-31')).toBe(false)
  })

  it('reintegrates the amortisation of the others, at most what the year booked on 2807', () => {
    const { adjustments, deductible } = goodwillAdjustments([old, recent], e(8_000), '2026-12-31')
    expect(adjustments).toEqual([expect.objectContaining({ id: 'register-goodwill', kind: 'reintegration', amountCents: e(5_000), form: { simplified: '318', normal: 'WE' } })])
    expect(deductible.map((a) => a.label)).toEqual(['Fonds du port'])
    expect(goodwillAdjustments([old], e(2_000), '2026-12-31').adjustments[0].amountCents).toBe(e(2_000))
    expect(goodwillAdjustments([old], 0, '2026-12-31').adjustments).toEqual([])
  })

  it('reminds of the related-party exclusion, and warns on 2807 booked without a fonds in the register', () => {
    const checks = corporateTaxChecks({ ...base, goodwill: { deductibleLabels: ['Fonds du port'], unmatchedBookedCents: e(1_000), window: goodwillWindow('2026-12-31') } }).filter((c) => c.id === 'goodwill')
    expect(checks.map((c) => c.severity)).toEqual(['info', 'warning'])
    expect(checks[0].detail).toMatch(/entreprise liée/)
    // The window of the text in force at the closing (goodwillAmortisation().windowStart and windowEnd)
    expect(checks[0].detail).toContain('entre le 1 janvier 2022 et le 31 décembre 2029')
    expect(goodwillWindow('2026-01-31')).toEqual({ start: '2022-01-01', end: '2025-12-31' })
  })
})

describe('provisions non déductibles (CGI art. 39, 1, 5°)', () => {
  it('reintegrates the non-deductible part of the dotations and deducts the part of the reprises already taxed', () => {
    const lines = provisionAdjustments({
      lines: [
        { label: 'Indemnités de départ à la retraite', dotationCents: e(4_000), repriseCents: 0, nonDeductibleCents: e(4_000), nonTaxableCents: 0 },
        { label: 'Chantier Durand', dotationCents: e(5_000), repriseCents: 0, nonDeductibleCents: e(2_000), nonTaxableCents: 0 },
        { label: 'Amende contestée', dotationCents: 0, repriseCents: e(1_500), nonDeductibleCents: 0, nonTaxableCents: e(1_500) },
        { label: 'Litige', dotationCents: e(9_000), repriseCents: 0, nonDeductibleCents: 0, nonTaxableCents: 0 },
      ],
      notices: [],
    }, '2025-12-31')
    expect(lines).toEqual([
      expect.objectContaining({ id: 'provisions-dotations', kind: 'reintegration', amountCents: e(6_000), form: { simplified: '322', normal: 'WI' } }),
      expect.objectContaining({ id: 'provisions-reprises', kind: 'deduction', amountCents: e(1_500), form: { simplified: '350', normal: 'WU' } }),
    ])
    expect(lines[0].hint).not.toMatch(/Litige/)
    expect(provisionAdjustments({ lines: [], notices: [] }, '2025-12-31')).toEqual([])
  })

  it('shows what Kledg does not know as a check', () => {
    const check = corporateTaxChecks({ ...base, provisionNotices: ['Chantier Durand : à compléter.'] }).find((c) => c.id === 'provisions')
    expect(check).toMatchObject({ severity: 'warning', items: ['Chantier Durand : à compléter.'] })
  })
})

describe('société en commandite simple (CGI art. 206, 4)', () => {
  it('asks to deduct the commandités share, at IR (art. 8)', () => {
    const check = corporateTaxChecks({ ...base, scs: true }).find((c) => c.id === 'scs-share')
    expect(check?.detail).toMatch(/206, 4/)
    expect(corporateTaxChecks(base).map((c) => c.id)).not.toContain('scs-share')
  })
})
