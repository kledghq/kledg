/**
 * Gifts per beneficiary and per year (CGI ann. IV art. 28-00 A, "par objet
 * et par an pour un même bénéficiaire",
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000043644622):
 * the gift lines naming the same beneficiary in a calendar year are added
 * up, with the validated reports, before the ceiling applies.
 */

import { describe, expect, it } from 'vitest'
import { assignGiftTotals, giftBeneficiaryName, giftYearKey, isGiftCategory } from '../gift-ceiling'
import { computeReport, type LineInput } from '../amounts'

const line = (date: string, amountInclTaxCents: number, giftBeneficiary: string | null, category: LineInput['category'] = 'GIFTS'): LineInput => ({
  kind: 'EXPENSE',
  date,
  category,
  amountInclTaxCents,
  vatRateBp: 2000,
  vatCents: null,
  receiptKind: 'INVOICE',
  giftBeneficiary,
})

describe('gift totals per beneficiary and year', () => {
  it('normalises the name and keys it by calendar year, ignoring case, accents and spaces', () => {
    expect(giftBeneficiaryName('  Société   Martin ')).toBe('Société Martin')
    expect(giftBeneficiaryName('   ')).toBeNull()
    expect(giftYearKey('2026-03-10', 'Société  MARTIN')).toBe(giftYearKey('2026-11-30', 'societe martin'))
    expect(giftYearKey('2026-03-10', 'Martin')).not.toBe(giftYearKey('2027-01-02', 'Martin'))
    expect(isGiftCategory('GIFTS')).toBe(true)
    expect(isGiftCategory('RECEPTION')).toBe(false)
  })

  it('adds the lines of the report to the validated ones, per beneficiary and year', () => {
    const lines = [line('2026-03-10', 3_000, 'Martin'), line('2026-09-10', 3_000, 'MARTIN'), line('2026-03-10', 3_000, 'Durand'), line('2027-01-05', 3_000, 'Martin'), line('2026-03-10', 3_000, null), line('2026-03-10', 3_000, 'Martin', 'SUPPLIES')]
    const totals = assignGiftTotals(lines, { [giftYearKey('2026-01-01', 'martin')]: 2_000 }).map((l) => l.giftYearTotalInclTaxCents)
    // 2 000 + 3 000 + 3 000 for Martin in 2026; Durand alone; Martin again from zero in 2027; no beneficiary or not a gift: null
    expect(totals).toEqual([8_000, 8_000, 3_000, 3_000, null, null])
  })

  it('recovers no VAT on any gift of the year once the total exceeds 73 €, and stays exact on large amounts', () => {
    const report = computeReport(assignGiftTotals([line('2026-03-10', 3_600, 'Martin'), line('2026-06-10', 3_600, 'Martin'), line('2026-06-10', 3_600, 'Durand')], {}), { vatExempt: false })
    // 72 € to Martin: both recovered (6 € each); then 1,01 € more in a validated report: none
    expect(report.lines.map((l) => [l.recoverableVatCents, l.reason])).toEqual([
      [600, 'full'],
      [600, 'full'],
      [600, 'full'],
    ])
    const over = computeReport(assignGiftTotals([line('2026-03-10', 3_600, 'Martin'), line('2026-06-10', 3_600, 'Martin')], { [giftYearKey('2026-01-01', 'Martin')]: 101 }), { vatExempt: false })
    expect(over.lines.map((l) => [l.recoverableVatCents, l.reason])).toEqual([
      [0, 'gift-year-over-ceiling'],
      [0, 'gift-year-over-ceiling'],
    ])
    expect(over.recoverableVatCents).toBe(0)
    const big = assignGiftTotals([line('2026-03-10', 3_600, 'Martin')], { [giftYearKey('2026-01-01', 'Martin')]: 3_000_000_000_000 })
    expect(big[0].giftYearTotalInclTaxCents).toBe(3_000_000_003_600)
  })
})
