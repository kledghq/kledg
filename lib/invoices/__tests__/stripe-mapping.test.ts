/**
 * Stripe invoices mapped to Kledg sales invoices (lib/invoices/stripe-mapping.ts),
 * with payloads shaped like Stripe's API reference (Invoice and Invoice Line
 * Item objects, API version 2026-11-18): amounts in cents, line taxes with
 * their taxable amount, dates in Unix seconds. Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { frenchRateOf, mapStripeInvoice, stripeCustomerOf } from '../stripe-mapping'
import type { StripeInvoice, StripeInvoiceLine } from '@/lib/banking/providers/stripe/client'

// 2026-03-02 09:00 UTC and 2026-04-01 22:30 UTC (2026-04-02 in Paris).
const MARCH_2 = Date.UTC(2026, 2, 2, 9) / 1000
const APRIL_1_LATE = Date.UTC(2026, 3, 1, 22, 30) / 1000

const line = (over: Partial<StripeInvoiceLine> = {}): StripeInvoiceLine => ({
  id: 'il_1',
  amount: 25000,
  currency: 'eur',
  description: 'Abonnement Pro',
  quantity: 2,
  quantity_decimal: '2.000000000000',
  taxes: [{ amount: 5000, taxable_amount: 25000, tax_behavior: 'exclusive', type: 'tax_rate_details' }],
  discount_amounts: [],
  ...over,
})

const invoice = (over: Partial<StripeInvoice> = {}): StripeInvoice => ({
  id: 'in_1',
  number: 'ABCD-0001',
  status: 'paid',
  currency: 'eur',
  created: MARCH_2,
  effective_at: MARCH_2,
  due_date: APRIL_1_LATE,
  customer: 'cus_1',
  customer_name: 'Martin SA',
  customer_email: 'compta@martin.example',
  customer_address: { line1: '1 rue de la Paix', line2: null, postal_code: '75002', city: 'Paris', country: 'FR' },
  customer_tax_ids: [{ type: 'eu_vat', value: 'FR40303265045' }],
  total: 30000,
  amount_paid: 30000,
  lines: { data: [], has_more: false },
  ...over,
})

describe('frenchRateOf', () => {
  it('finds the rate that gives back the tax', () => {
    expect(frenchRateOf(25000, 5000)).toBe(2000)
    expect(frenchRateOf(6000, 330)).toBe(550)
    expect(frenchRateOf(1000, 0)).toBe(0)
  })

  it('prefers an exact match on a small base', () => {
    // 10 % of 0,20 € is 2 cents; 13 % (3 cents) is also within one cent.
    expect(frenchRateOf(20, 2)).toBe(1000)
  })

  it('accepts one cent of rounding and refuses a foreign rate', () => {
    expect(frenchRateOf(333, 66)).toBe(2000)
    expect(frenchRateOf(10000, 1900)).toBeNull()
  })
})

describe('mapStripeInvoice', () => {
  it('maps lines, the VAT of the document and Paris dates', () => {
    const result = mapStripeInvoice(invoice(), [line()])
    expect(result.kind).toBe('ok')
    if (result.kind !== 'ok') return
    expect(result.invoice).toMatchObject({ externalId: 'in_1', number: 'ABCD-0001', issueDate: '2026-03-02', dueDate: '2026-04-02', status: 'paid' })
    expect(result.invoice.lines).toEqual([{ label: 'Abonnement Pro', quantityThousandths: 2000, unitPriceCents: 12500, vatRateBp: 2000, totalExclTaxCents: 25000 }])
    expect(result.invoice.totals).toMatchObject({ totalExclTaxCents: 25000, totalVatCents: 5000, totalInclTaxCents: 30000 })
  })

  it('takes the base after discounts and VAT included in the price', () => {
    const inclusive = line({ amount: 12000, quantity: 1, quantity_decimal: null, taxes: [{ amount: 2000, taxable_amount: 10000, tax_behavior: 'inclusive' }] })
    const discounted = line({ id: 'il_2', amount: 5000, quantity: 3, quantity_decimal: null, taxes: [], discount_amounts: [{ amount: 1000 }], description: null })
    const result = mapStripeInvoice(invoice({ total: 16000 }), [inclusive, discounted])
    expect(result.kind).toBe('ok')
    if (result.kind !== 'ok') return
    expect(result.invoice.lines.map((l) => [l.label, l.quantityThousandths, l.unitPriceCents, l.vatRateBp, l.totalExclTaxCents])).toEqual([
      ['Abonnement Pro', 1000, 10000, 2000, 10000],
      // 40 € over 3 does not fall exactly: quantity 1.
      ['Ligne 2', 1000, 4000, 0, 4000],
    ])
    expect(result.invoice.totals.breakdown).toEqual([
      { vatRateBp: 2000, baseCents: 10000, vatCents: 2000 },
      { vatRateBp: 0, baseCents: 4000, vatCents: 0 },
    ])
  })

  it('ignores drafts and void invoices', () => {
    expect(mapStripeInvoice(invoice({ status: 'draft' }), [line()]).kind).toBe('ignored')
    expect(mapStripeInvoice(invoice({ status: 'void' }), [line()]).kind).toBe('ignored')
  })

  it.each([
    ['another currency', invoice({ currency: 'usd' }), [line()], 'devise'],
    ['no number', invoice({ number: null }), [line()], 'numéro'],
    ['a foreign VAT rate', invoice({ total: 29500 }), [line({ taxes: [{ amount: 4500, taxable_amount: 25000 }] })], 'taux de TVA'],
    ['several taxes on a line', invoice(), [line({ taxes: [{ amount: 2500, taxable_amount: 25000 }, { amount: 2500, taxable_amount: 25000 }] })], 'plusieurs taxes'],
    ['a negative line', invoice({ total: -1000 }), [line({ amount: -1000, taxes: [] })], 'négatif'],
    ['a total that does not add up', invoice({ total: 29000 }), [line()], 'total'],
  ])('refuses %s', (_, doc, lines, reason) => {
    const result = mapStripeInvoice(doc, lines)
    expect(result.kind).toBe('refused')
    if (result.kind === 'refused') expect(result.reason).toContain(reason)
  })
})

describe('stripeCustomerOf', () => {
  it('reads the customer as printed on the invoice', () => {
    expect(stripeCustomerOf(invoice())).toEqual({
      id: 'cus_1',
      name: 'Martin SA',
      email: 'compta@martin.example',
      address: { street: '1 rue de la Paix', street2: null, postalCode: '75002', city: 'Paris', country: 'FR' },
      vatNumber: 'FR40303265045',
    })
  })

  it('falls back on the email and drops an incomplete address', () => {
    const customer = stripeCustomerOf(invoice({ customer: { id: 'cus_2' }, customer_name: null, customer_address: { city: 'Lyon' }, customer_tax_ids: [] }))
    expect(customer).toMatchObject({ id: 'cus_2', name: 'compta@martin.example', address: null, vatNumber: null })
  })

  it('has no customer without a Stripe customer id', () => {
    expect(stripeCustomerOf(invoice({ customer: null }))).toBeNull()
  })
})
