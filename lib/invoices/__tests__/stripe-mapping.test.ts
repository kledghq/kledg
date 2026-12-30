/**
 * Stripe invoices mapped to Kledg sales invoices (lib/invoices/stripe-mapping.ts),
 * with payloads shaped like Stripe's API reference (Invoice and Invoice Line
 * Item objects, API version 2026-11-18): amounts in cents, line taxes with
 * their taxable amount and the tax rate they name (Tax Rate object: country,
 * tax_type, percentage), dates in Unix seconds. Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { balanceAppliedOf, balanceCreditedOf, vatRateOf, mapStripeCreditNote, mapStripeInvoice, stripeCustomerOf, taxRateIdsOf } from '../stripe-mapping'
import type { StripeCreditNote, StripeInvoice, StripeInvoiceLine, StripeTaxRate } from '@/lib/banking/providers/stripe/client'

// 2026-03-02 09:00 UTC and 2026-04-01 22:30 UTC (2026-04-02 in Paris).
const MARCH_2 = Date.UTC(2026, 2, 2, 9) / 1000
const APRIL_1_LATE = Date.UTC(2026, 3, 1, 22, 30) / 1000

const taxRate = (id: string, percentage: number, country: string | null, tax_type: string | null = 'vat'): StripeTaxRate => ({ id, percentage, country, tax_type })

/** Rates of the tests: French 20 % and 5,5 %, Austrian 20 % (also the standard rate there), a hand-made 20 % without country, a US sales tax. */
const RATES = new Map(
  [
    taxRate('txr_fr20', 20, 'FR'),
    taxRate('txr_fr55', 5.5, 'FR'),
    taxRate('txr_re85', 8.5, 'RE'),
    taxRate('txr_at20', 20, 'AT'),
    taxRate('txr_de19', 19, 'DE'),
    taxRate('txr_fi255', 25.5, 'FI'),
    taxRate('txr_gb20', 20, 'GB'),
    taxRate('txr_xi20', 20, 'XI'),
    taxRate('txr_manual20', 20, null, null),
    taxRate('txr_us', 8.875, 'US', 'sales_tax'),
  ].map((rate) => [rate.id, rate]),
)

const tax = (amount: number, taxable: number, rate: string | StripeTaxRate = 'txr_fr20', over: Record<string, unknown> = {}) => ({
  amount,
  taxable_amount: taxable,
  tax_behavior: 'exclusive',
  taxability_reason: amount === 0 ? 'reverse_charge' : 'standard_rated',
  type: 'tax_rate_details',
  tax_rate_details: { tax_rate: rate },
  ...over,
})

const line = (over: Partial<StripeInvoiceLine> = {}): StripeInvoiceLine => ({
  id: 'il_1',
  amount: 25000,
  currency: 'eur',
  description: 'Abonnement Pro',
  quantity: 2,
  quantity_decimal: '2.000000000000',
  taxes: [tax(5000, 25000)],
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

describe('vatRateOf', () => {
  const fr20 = RATES.get('txr_fr20')!

  it('takes the rate Stripe names when it is French VAT, checking the tax against it', () => {
    expect(vatRateOf(25000, 5000, fr20, 'FR', '2026-06-01')).toEqual({ rateBp: 2000, country: null })
    expect(vatRateOf(6000, 330, RATES.get('txr_fr55')!, 'FR', '2026-06-01')).toEqual({ rateBp: 550, country: null })
    expect(vatRateOf(10000, 850, RATES.get('txr_re85')!, 'RE', '2026-06-01')).toEqual({ rateBp: 850, country: null })
    // One cent of rounding (Stripe rounds per line or per invoice).
    expect(vatRateOf(333, 66, fr20, 'FR', '2026-06-01')).toEqual({ rateBp: 2000, country: null })
  })

  it('makes a tax of zero a line at 0 %, whatever its country (reverse charge, exempt customer)', () => {
    expect(vatRateOf(10000, 0, RATES.get('txr_at20')!, 'AT', '2026-06-01')).toEqual({ rateBp: 0, country: null })
    expect(vatRateOf(10000, 0, null, null, '2026-06-01')).toEqual({ rateBp: 0, country: null })
  })

  it('tells another member state’s VAT at the same percentage: 20 % is also the Austrian standard rate (one-stop shop)', () => {
    expect(vatRateOf(25000, 5000, RATES.get('txr_at20')!, 'AT', '2026-06-01')).toEqual({ rateBp: 2000, country: 'AT' })
    // Even for a customer whose address says France: the rate's country decides.
    expect(vatRateOf(25000, 5000, RATES.get('txr_at20')!, 'FR', '2026-06-01')).toEqual({ rateBp: 2000, country: 'AT' })
    expect(vatRateOf(10000, 1900, RATES.get('txr_de19')!, 'DE', '2026-06-01')).toEqual({ rateBp: 1900, country: 'DE' })
    expect(vatRateOf(10000, 2550, RATES.get('txr_fi255')!, 'FI', '2026-06-01')).toEqual({ rateBp: 2550, country: 'FI' })
  })

  it('refuses the VAT of a country outside the Union, and another state’s tax that does not match its rate', () => {
    expect(vatRateOf(25000, 5000, RATES.get('txr_gb20')!, 'GB', '2026-06-01')).toMatchObject({ refused: expect.stringContaining('hors de l’Union') })
    // Kledg cannot tell goods from services on a Stripe line: read as services, Northern Ireland (XI) stays outside
    expect(vatRateOf(25000, 5000, RATES.get('txr_xi20')!, 'GB', '2026-06-01')).toMatchObject({ refused: expect.stringContaining('hors de l’Union') })
    expect(vatRateOf(10000, 2000, RATES.get('txr_de19')!, 'DE', '2026-06-01')).toMatchObject({ refused: expect.stringContaining('ne correspond pas') })
    expect(vatRateOf(10000, 3000, taxRate('txr_x', 30, 'DE'), 'DE', '2026-06-01')).toMatchObject({ refused: expect.stringContaining('inconnu dans l’Union') })
  })

  it('takes a hand-made rate without country as French only for a customer in France or without address', () => {
    const manual = RATES.get('txr_manual20')!
    expect(vatRateOf(25000, 5000, manual, 'FR', '2026-06-01')).toEqual({ rateBp: 2000, country: null })
    expect(vatRateOf(25000, 5000, manual, null, '2026-06-01')).toEqual({ rateBp: 2000, country: null })
    expect(vatRateOf(25000, 5000, manual, 'BG', '2026-06-01')).toMatchObject({ refused: expect.stringContaining('client situé en BG') })
  })

  it('refuses another tax, an unknown or missing rate, and a tax that does not match its rate', () => {
    expect(vatRateOf(10000, 888, RATES.get('txr_us')!, 'US', '2026-06-01')).toMatchObject({ refused: expect.stringContaining('sales_tax') })
    expect(vatRateOf(10000, 1900, taxRate('txr_19', 19, 'FR'), 'FR', '2026-06-01')).toMatchObject({ refused: expect.stringContaining('inconnu en France') })
    expect(vatRateOf(10000, 2000, null, 'FR', '2026-06-01')).toEqual({ refused: 'taxe sans taux Stripe' })
    expect(vatRateOf(10000, 1000, fr20, 'FR', '2026-06-01')).toMatchObject({ refused: expect.stringContaining('ne correspond pas') })
  })
})

describe('taxRateIdsOf', () => {
  it('lists the rates to read once, skipping expanded ones and lines without tax', () => {
    const lines = [line(), line({ id: 'il_2' }), line({ id: 'il_3', taxes: [tax(550, 10000, 'txr_fr55')] }), line({ id: 'il_4', taxes: [] }), line({ id: 'il_5', taxes: [tax(0, 100, RATES.get('txr_at20')!)] })]
    expect(taxRateIdsOf(lines)).toEqual(['txr_fr20', 'txr_fr55'])
  })
})

describe('mapStripeInvoice', () => {
  it('maps lines, the VAT of the document and Paris dates', () => {
    const result = mapStripeInvoice(invoice(), [line()], RATES)
    expect(result.kind).toBe('ok')
    if (result.kind !== 'ok') return
    expect(result.invoice).toMatchObject({ externalId: 'in_1', number: 'ABCD-0001', issueDate: '2026-03-02', dueDate: '2026-04-02', status: 'paid' })
    expect(result.invoice.lines).toEqual([{ label: 'Abonnement Pro', quantityThousandths: 2000, unitPriceCents: 12500, vatRateBp: 2000, totalExclTaxCents: 25000 }])
    expect(result.invoice.totals).toMatchObject({ totalExclTaxCents: 25000, totalVatCents: 5000, totalInclTaxCents: 30000 })
  })

  it('maps an invoice taxed in another member state: its rates, and the member state for the one-stop shop', () => {
    const taxed = line({ taxes: [tax(4750, 25000, 'txr_de19')] })
    const free = line({ id: 'il_2', amount: 1000, quantity: 1, quantity_decimal: null, taxes: [] })
    const result = mapStripeInvoice(invoice({ total: 30750 }), [taxed, free], RATES)
    expect(result.kind).toBe('ok')
    if (result.kind !== 'ok') return
    expect(result.invoice.vatCountry).toBe('DE')
    expect(result.invoice.totals.breakdown).toEqual([
      { vatRateBp: 1900, baseCents: 25000, vatCents: 4750 },
      { vatRateBp: 0, baseCents: 1000, vatCents: 0 },
    ])
    // French VAT: no member state
    const french = mapStripeInvoice(invoice(), [line()], RATES)
    expect(french.kind === 'ok' && french.invoice.vatCountry).toBeNull()
  })

  it('takes the base after discounts and VAT included in the price', () => {
    const inclusive = line({ amount: 12000, quantity: 1, quantity_decimal: null, taxes: [tax(2000, 10000, 'txr_fr20', { tax_behavior: 'inclusive' })] })
    const discounted = line({ id: 'il_2', amount: 5000, quantity: 3, quantity_decimal: null, taxes: [], discount_amounts: [{ amount: 1000 }], description: null })
    const result = mapStripeInvoice(invoice({ total: 16000 }), [inclusive, discounted], RATES)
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
    ['VAT of a country outside the Union', invoice(), [line({ taxes: [tax(5000, 25000, 'txr_gb20')] })], 'TVA de GB'],
    ['French VAT and another state’s on one invoice', invoice({ total: 60000 }), [line(), line({ id: 'il_2', taxes: [tax(5000, 25000, 'txr_at20')] })], 'sur la facture (France et AT)'],
    ['two other states on one invoice', invoice({ total: 59500 }), [line({ taxes: [tax(5000, 25000, 'txr_at20')] }), line({ id: 'il_2', taxes: [tax(4750, 25000, 'txr_de19')] })], 'sur la facture (AT et DE)'],
    ['several taxes on a line', invoice(), [line({ taxes: [tax(2500, 25000), tax(2500, 25000)] })], 'plusieurs taxes'],
    ['a negative line', invoice({ total: -1000 }), [line({ amount: -1000, taxes: [] })], 'négatif'],
    ['a total that does not add up', invoice({ total: 29000 }), [line()], 'total'],
  ])('refuses %s', (_, doc, lines, reason) => {
    const result = mapStripeInvoice(doc, lines, RATES)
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

describe('mapStripeCreditNote', () => {
  const note = (over: Partial<StripeCreditNote> = {}): StripeCreditNote => ({
    id: 'cn_1',
    number: 'DUR-0001-CN-01',
    status: 'issued',
    currency: 'eur',
    created: MARCH_2,
    effective_at: APRIL_1_LATE,
    invoice: 'in_1',
    total: 6000,
    refunds: [],
    lines: null,
    ...over,
  })
  const lines = [line({ amount: 5000, taxes: [tax(1000, 5000)] })]

  it('maps an issued credit note as a 381 with positive amounts, issued on its effective day in Paris', () => {
    const result = mapStripeCreditNote(note(), lines, RATES, 'FR')
    expect(result.kind).toBe('ok')
    if (result.kind !== 'ok') return
    expect(result.invoice).toMatchObject({ typeCode: '381', number: 'DUR-0001-CN-01', issueDate: '2026-04-02', dueDate: null, vatCountry: null })
    expect(result.invoice.totals).toMatchObject({ totalExclTaxCents: 5000, totalVatCents: 1000, totalInclTaxCents: 6000 })
  })

  it('takes the member state of an OSS credit note, ignores a void one, refuses one whose lines do not add up', () => {
    const austrian = mapStripeCreditNote(note(), [line({ amount: 5000, taxes: [tax(1000, 5000, 'txr_at20')] })], RATES, 'AT')
    expect(austrian.kind === 'ok' && austrian.invoice.vatCountry).toBe('AT')
    expect(mapStripeCreditNote(note({ status: 'void' }), lines, RATES, 'FR')).toEqual({ kind: 'ignored' })
    expect(mapStripeCreditNote(note({ total: 6001 }), lines, RATES, 'FR')).toEqual({ kind: 'refused', reason: expect.stringContaining('total de l’avoir') })
  })
})

describe('Stripe customer balance', () => {
  it('reads the credit an invoice used from its balance before and after finalization', () => {
    expect(balanceAppliedOf({ starting_balance: -6000, ending_balance: 0, total: 12000 })).toBe(6000)
    expect(balanceAppliedOf({ starting_balance: -20000, ending_balance: -8000, total: 12000 })).toBe(12000)
    // No credit, a debt added to the invoice, or not finalized
    expect(balanceAppliedOf({ starting_balance: 0, ending_balance: 0, total: 12000 })).toBe(0)
    expect(balanceAppliedOf({ starting_balance: 3000, ending_balance: 0, total: 12000 })).toBe(0)
    expect(balanceAppliedOf({ starting_balance: -6000, ending_balance: null, total: 12000 })).toBe(0)
  })

  it('reads what a credit note credited to the balance, less its refunds and what was credited outside Stripe', () => {
    expect(balanceCreditedOf({ customer_balance_transaction: 'cbtxn_1', post_payment_amount: 6000, out_of_band_amount: null, refunds: [] })).toBe(6000)
    expect(balanceCreditedOf({ customer_balance_transaction: 'cbtxn_1', post_payment_amount: 6000, out_of_band_amount: 1000, refunds: [{ amount_refunded: 2000 }] })).toBe(3000)
    expect(balanceCreditedOf({ customer_balance_transaction: null, post_payment_amount: 6000, out_of_band_amount: null, refunds: [] })).toBe(0)
  })
})
