/**
 * The 2494-SD of a quarter (form-2494.ts): page 4 lines from form2494LineOf
 * on the withholding of each purchase (purchaseWithholdingOf), page 3 lines
 * from the tariff of Cgi_182_a.retenue, Cgi_1671_a.versement, the totals, due date and
 * millésime from Ras2494_2026_declaration.declaration of @kledg/law. Real law results. Sources: CGI art.
 * 182 A, 182 A bis, 182 B, 1671 A; notice of the 2494-SD (millésime 2026).
 */

import { describe, expect, it } from 'vitest'
import { form2494Quarter, quarterDays, quarterKeyOf, salaryLineOf, type Form2494Purchase } from '../form-2494'
import { purchaseWithholdingOf, type PurchaseWithholding } from '../non-resident-withholding'

const due = (w: PurchaseWithholding | null) => {
  if (w?.status !== 'due') throw new Error('expected a withholding')
  return w
}

const services = due(purchaseWithholdingOf({ day: '2026-10-10', direction: 'PURCHASE', typeCode: '380', supplier: { country: 'US', choice: 'withhold' }, lines: [{ totalExclTaxCents: 100_000, accountCode: '6226', nature: 'SERVICES' }] }))
const artist = due(purchaseWithholdingOf({ day: '2026-11-05', direction: 'PURCHASE', typeCode: '380', supplier: { country: 'GB', choice: 'artist' }, lines: [{ totalExclTaxCents: 200_000, accountCode: '6228', nature: 'SERVICES' }] }))
const purchase = (withholding: ReturnType<typeof due>, patch: Partial<Form2494Purchase> = {}): Form2494Purchase => ({ invoiceId: 'i1', number: 'F-1', day: '2026-10-10', supplier: 'Acme Inc.', bookedCents: withholding.withholdingCents, withholding, ...patch })

describe('quarters', () => {
  it('keys and days', () => {
    expect(quarterKeyOf('2026-11-30')).toBe('2026-T4')
    expect(quarterDays(2026, 1)).toEqual({ start: '2026-01-01', end: '2026-03-31' })
  })
})

describe('form2494Quarter', () => {
  it('fills page 4 from the booked purchases: 25 % on services in column 7, 15 % artistic on 90 % in column 6, due on 15 January', () => {
    const q = form2494Quarter({ year: 2026, quarter: 4, purchases: [purchase(services), purchase(artist, { invoiceId: 'i2', number: 'F-2', day: '2026-11-05', supplier: 'Band Ltd' })], payslips: [] })
    expect(q.form).toMatchObject({ millesime: 2026, otherIncomeCents: 25_000, artisticOrSportsCents: 27_000, totalCents: 52_000, dueDate: '2027-01-15' })
    expect(q.form?.page4).toEqual([
      { column3Cents: 100_000, column4Cents: 100_000, column5Percent: 25, column6Cents: 0, column7Cents: 25_000 },
      { column3Cents: 200_000, column4Cents: 180_000, column5Percent: 15, column6Cents: 27_000, column7Cents: 0 },
    ])
    expect(q.rows.map((r) => [r.beneficiary, r.column])).toEqual([
      ['Acme Inc.', 'other'],
      ['Band Ltd', 'artisticOrSports'],
    ])
    expect(q.warnings).toEqual([])
  })

  it('leaves out and lists a withholding due and not booked', () => {
    const q = form2494Quarter({ year: 2026, quarter: 4, purchases: [purchase(services, { bookedCents: 0 })], payslips: [] })
    expect(q.form).toBeNull()
    expect(q.warnings[0]).toContain('non comptabilisée')
  })

  it('fills page 3 from a payslip: the base after the 10 % deduction split by the monthly tariff', () => {
    const payslip = { payslipId: 'p1', employee: 'Jane Doe', month: '2026-10-01', paidOn: '2026-10-31', taxableCents: 300_000, netPayCents: 284_880, withholdingCents: 15_120 }
    expect(salaryLineOf(payslip)?.line).toEqual({ amountCents: 300_000, basisCents: 270_000, at0Cents: 144_000, at12Cents: 126_000, at20Cents: 0 })
    const q = form2494Quarter({ year: 2026, quarter: 4, purchases: [], payslips: [payslip] })
    expect(q.form).toMatchObject({ salariesCents: 15_100, totalCents: 15_100 })
    expect(q.rows[0]).toMatchObject({ page: 3, beneficiary: 'Jane Doe', ratePercent: null })
    expect(q.warnings).toEqual([])
  })

  it('says the form of a year is not held instead of filling another year’s', () => {
    const w = due(purchaseWithholdingOf({ day: '2025-10-10', direction: 'PURCHASE', typeCode: '380', supplier: { country: 'US', choice: 'withhold' }, lines: [{ totalExclTaxCents: 100_000, accountCode: '6226', nature: 'SERVICES' }] }))
    const q = form2494Quarter({ year: 2025, quarter: 4, purchases: [purchase(w, { day: '2025-10-10' })], payslips: [] })
    expect(q).toMatchObject({ form: null, notHeld: { millesime: 2025 } })
    expect(q.rows).toHaveLength(1)
  })
})
