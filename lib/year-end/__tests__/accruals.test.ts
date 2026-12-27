/**
 * Charges à payer and produits à recevoir of a closing from the invoices
 * Kledg holds (lib/year-end/accruals.ts): an invoice issued after the
 * closing for a delivery on or before it belongs to the closed year
 * (Ccom_l123_20.passifARetenir of @kledg/law, C. com. L123-20 al. 3; income
 * realised, C. com. L123-21). Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import * as Ccom_l123_20 from '@kledg/law/Ccom_l123_20'
import { date } from '@kledg/law/valeurs'
import { accrualReference, accrualSideOf, planAccruals, type AccrualInvoice } from '../accruals'
import { incomeRealisedAtClosing } from '../law-missing'

const YEAR = { year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' }
const DRAWN_UP = '2027-03-15'

function invoice(overrides: Partial<AccrualInvoice> = {}): AccrualInvoice {
  return {
    id: 'i1',
    direction: 'PURCHASE',
    number: 'FA-88',
    tiersName: 'Papeterie Durand',
    typeCode: '380',
    issueDate: '2027-01-10',
    deliveryDate: '2026-12-20',
    knownOn: '2027-01-12',
    currency: 'EUR',
    reverseCharge: false,
    totalVatCents: 20_000,
    lines: [{ accountCode: '6064', accountLabel: 'Fournitures administratives', exclTaxCents: 100_000, fixedAsset: false }],
    ...overrides,
  }
}

const rows = (lines: Array<{ code: string; debitCents: number; creditCents: number }>) => lines.map((l) => [l.code, l.debitCents, l.creditCents])

describe('charges à payer (C. com. L123-20, al. 3, Ccom_l123_20.passifARetenir)', () => {
  it('books a purchase delivered before the closing and invoiced after it to 4081, with its VAT to 44586', () => {
    const plan = planAccruals([invoice()], YEAR, DRAWN_UP)
    expect(plan.items).toEqual([expect.objectContaining({ invoiceId: 'i1', side: 'purchase', creditNote: false, exclTaxCents: 100_000, vatCents: 20_000 })])
    expect(rows(plan.lines.purchase)).toEqual([
      ['4081', 0, 120_000],
      ['44586', 20_000, 0],
      ['6064', 100_000, 0],
    ])
    expect(plan.lines.purchase.find((l) => l.code === '4081')?.label).toBe('Fournisseurs - Factures non parvenues')
    expect(plan.lines.sale).toEqual([])
    expect(plan.sources.map((s) => s.label).join(' ')).toMatch(/L123-20/)
  })

  it('follows the law on the day the debt became known', () => {
    const known = Ccom_l123_20.passifARetenir({ dateAppreciationIn: date(YEAR.endDate), naissanceDuPassifIn: date('2026-12-20'), connaissanceDuPassifIn: date('2027-04-01'), etablissementDesComptesIn: date(DRAWN_UP) })
    expect(known.aRetenir).toBe(false)
    expect(planAccruals([invoice({ knownOn: '2027-04-01' })], YEAR, DRAWN_UP).items).toEqual([])
  })

  it('leaves out an invoice dated in the year, or delivered after the closing', () => {
    expect(planAccruals([invoice({ issueDate: '2026-12-28' }), invoice({ id: 'i2', deliveryDate: '2027-01-05' })], YEAR, DRAWN_UP).items).toEqual([])
  })

  it('books a credit note to 4098 the other way round', () => {
    const plan = planAccruals([invoice({ typeCode: '381', totalVatCents: 2_000, lines: [{ accountCode: '6064', accountLabel: null, exclTaxCents: 10_000, fixedAsset: false }] })], YEAR, DRAWN_UP)
    expect(rows(plan.lines.purchase)).toEqual([
      ['4098', 12_000, 0],
      ['44586', 0, 2_000],
      ['6064', 0, 10_000],
    ])
  })

  it('takes no VAT under reverse charge', () => {
    expect(rows(planAccruals([invoice({ reverseCharge: true })], YEAR, DRAWN_UP).lines.purchase)).toEqual([
      ['4081', 0, 100_000],
      ['6064', 100_000, 0],
    ])
  })

  it('reports what Kledg cannot place: no delivery day, a fixed asset, a foreign currency, a line without account', () => {
    const plan = planAccruals(
      [
        invoice({ id: 'a', deliveryDate: null }),
        invoice({ id: 'b', lines: [{ accountCode: '2183', accountLabel: null, exclTaxCents: 100_000, fixedAsset: true }] }),
        invoice({ id: 'c', currency: 'USD' }),
        invoice({ id: 'd', lines: [{ accountCode: null, accountLabel: null, exclTaxCents: 100_000, fixedAsset: false }] }),
      ],
      YEAR,
      DRAWN_UP,
    )
    expect(plan.items).toEqual([])
    expect(plan.skipped.map((s) => s.invoiceId)).toEqual(['a', 'b', 'c', 'd'])
    expect(plan.skipped[1].reason).toMatch(/immobilisation/)
  })
})

describe('produits à recevoir (C. com. L123-21)', () => {
  it('is realised when delivered on or before the closing day', () => {
    expect(incomeRealisedAtClosing({ closingDate: '2026-12-31', deliveredOn: '2026-12-31' }).recognise).toBe(true)
    expect(incomeRealisedAtClosing({ closingDate: '2026-12-31', deliveredOn: '2027-01-01' }).recognise).toBe(false)
  })

  it('books a sale to 4181 against the revenue and the VAT (44587), a credit note to 4198', () => {
    const sale = invoice({ id: 's1', direction: 'SALE', number: null, tiersName: 'Martin SA', lines: [{ accountCode: '706000', accountLabel: 'Prestations de services', exclTaxCents: 300_000, fixedAsset: false }], totalVatCents: 60_000 })
    const credit = invoice({ id: 's2', direction: 'SALE', typeCode: '381', lines: [{ accountCode: '706000', accountLabel: 'Prestations de services', exclTaxCents: 50_000, fixedAsset: false }], totalVatCents: 10_000 })
    const plan = planAccruals([sale, credit], YEAR, DRAWN_UP)
    expect(rows(plan.lines.sale)).toEqual([
      ['4181', 360_000, 0],
      ['4198', 0, 60_000],
      ['44587', 0, 50_000],
      ['706000', 0, 250_000],
    ])
    expect(plan.sources.map((s) => s.label)).toContain('C. com., art. L123-21')
  })
})

describe('references', () => {
  it('names one entry per side and closing', () => {
    expect(accrualReference(2026, 'purchase')).toBe('FNP-2026')
    expect(accrualReference(2026, 'sale')).toBe('FAE-2026')
    expect(accrualSideOf('FAE-2026')).toBe('sale')
    expect(accrualSideOf('FNP-2026-x')).toBeNull()
  })
})
