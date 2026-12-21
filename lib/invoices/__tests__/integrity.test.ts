/**
 * The seal of an invoice (LPF art. L102 B bis): the SHA-256 of its legal
 * content in a canonical form, the same whatever the order of the keys of
 * its addresses, and different as soon as a mention changes. Fictitious
 * data.
 */

import { describe, expect, it } from 'vitest'
import { Prisma } from '@prisma/client'
import { invoiceSeal, invoiceSealContent, type SealedInvoiceRow } from '../integrity'

const d = (v: string) => new Prisma.Decimal(v)
const row = (overrides: Partial<SealedInvoiceRow> = {}): SealedInvoiceRow =>
  ({
    id: 'inv-1',
    direction: 'SALE',
    number: 'F-2026-001',
    typeCode: '380',
    issueDate: new Date('2026-09-15T00:00:00Z'),
    dueDate: new Date('2026-10-15T00:00:00Z'),
    deliveryDate: null,
    currency: 'EUR',
    tiersId: 't-1',
    sellerSiren: '930000120',
    sellerVatNumber: 'FR42930000120',
    buyerSiren: '930000104',
    buyerVatNumber: null,
    purchaseOrderReference: 'BC-42',
    deliveryNoteReference: null,
    deliveryAddress: null,
    billingAddress: { street: '3 rue du Siège', postalCode: '69002', city: 'Lyon', country: 'FR' },
    reverseCharge: null,
    reverseChargeRateBp: null,
    documentFileId: null,
    totalExclTax: d('1000.00'),
    totalVat: d('200.00'),
    totalInclTax: d('1200.00'),
    lines: [{ position: 0, label: 'Conseil', quantity: d('1'), unitPrice: d('1000.00'), vatRateBp: 2000, totalExclTax: d('1000.00'), nature: 'SERVICES', vatExemption: null }],
    vatBreakdown: [{ vatRateBp: 2000, baseAmount: d('1000.00'), vatAmount: d('200.00') }],
    ...overrides,
  }) as SealedInvoiceRow

describe('invoice seal', () => {
  it('writes the content canonically: cents, days, sorted keys, version 1', () => {
    const content = invoiceSealContent(row())
    expect(content.startsWith('{"billingAddress":{"city":"Lyon","country":"FR","postalCode":"69002","street":"3 rue du Siège"}')).toBe(true)
    expect(content).toContain('"issueDate":"2026-09-15"')
    expect(content).toContain('"totals":{"exclTaxCents":100000,"inclTaxCents":120000,"vatCents":20000}')
    expect(content).toContain('"v":1')
    expect(invoiceSeal(row())).toMatch(/^[0-9a-f]{64}$/)
  })

  it('gives the same seal whatever the order of the keys of an address, another one when a mention changes', () => {
    const seal = invoiceSeal(row())
    expect(invoiceSeal(row({ billingAddress: { country: 'FR', city: 'Lyon', street: '3 rue du Siège', postalCode: '69002' } }))).toBe(seal)
    for (const change of [{ number: 'F-2026-002' }, { purchaseOrderReference: 'BC-43' }, { totalInclTax: d('1200.01') }, { issueDate: new Date('2026-09-16T00:00:00Z') }]) {
      expect(invoiceSeal(row(change as Partial<SealedInvoiceRow>)), JSON.stringify(change)).not.toBe(seal)
    }
  })
})
