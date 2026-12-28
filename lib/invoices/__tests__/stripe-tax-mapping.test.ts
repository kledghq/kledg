/**
 * The tax of a Stripe payment without invoice, from its Checkout Session
 * (lib/invoices/stripe-tax-mapping.ts, #190): total_details.breakdown.taxes
 * by rate (https://docs.stripe.com/api/checkout/sessions/object), each rate
 * through the rule of the imported invoices (French VAT, another member
 * state's VAT for the one-stop shop, CGI art. 298 sexdecies G, 0 % for a
 * zero tax). Fictitious amounts.
 */

import { describe, expect, it } from 'vitest'
import type { StripeCheckoutSession, StripeTaxRate } from '@/lib/banking/providers/stripe/client'
import { checkoutTaxOf, refundTaxOf, type StoredStripeTax } from '../stripe-tax-mapping'

const rate = (percentage: number, country: string | null, tax_type: string | null = 'vat'): StripeTaxRate => ({ id: `txr_${country}${percentage}`, percentage, country, tax_type })
const tax = (amount: number, taxable: number, r: StripeTaxRate, reason = 'standard_rated') => ({ amount, taxable_amount: taxable, rate: r, taxability_reason: reason })

function session(over: Partial<StripeCheckoutSession> = {}, taxes: ReturnType<typeof tax>[] = [tax(2000, 10000, rate(20, 'FR'))]): StripeCheckoutSession {
  const amountTax = taxes.reduce((t, x) => t + x.amount, 0)
  return {
    id: 'cs_1',
    mode: 'payment',
    payment_status: 'paid',
    currency: 'eur',
    amount_total: 10000 + amountTax,
    invoice: null,
    automatic_tax: { enabled: true, status: 'complete' },
    customer_details: { address: { country: 'FR' } },
    total_details: { amount_tax: amountTax, breakdown: { taxes } },
    ...over,
  }
}

describe('checkoutTaxOf', () => {
  it('takes French VAT by rate, with the sale as the total less the tax', () => {
    const books = tax(55, 1000, rate(5.5, 'FR'))
    const result = checkoutTaxOf(session({ amount_total: 11055 + 1800 }, [tax(1800, 9000, rate(20, 'FR')), books]), 11055 + 1800, '2026-06-01')
    // 9 000 at 20 %, 1 000 at 5,5 %, the last 1 000 of the 11 000 untaxed
    expect(result).toEqual({
      kind: 'ok',
      session: 'cs_1',
      country: null,
      totalCents: 12855,
      rates: [
        { rateBp: 2000, baseCents: 9000, vatCents: 1800 },
        { rateBp: 550, baseCents: 1000, vatCents: 55 },
        { rateBp: 0, baseCents: 1000, vatCents: 0 },
      ],
    })
  })

  it('takes another member state’s VAT for the one-stop shop', () => {
    const result = checkoutTaxOf(session({ customer_details: { address: { country: 'DE' } } }, [tax(1900, 10000, rate(19, 'DE'))]), 11900, '2026-06-01')
    expect(result).toEqual({ kind: 'ok', session: 'cs_1', country: 'DE', totalCents: 11900, rates: [{ rateBp: 1900, baseCents: 10000, vatCents: 1900 }] })
  })

  it('books a zero tax at 0 % (reverse charge to a business of another member state, export)', () => {
    const result = checkoutTaxOf(session({ amount_total: 10000 }, [tax(0, 10000, rate(19, 'DE'), 'reverse_charge')]), 10000, '2026-06-01')
    expect(result).toEqual({ kind: 'ok', session: 'cs_1', country: null, totalCents: 10000, rates: [{ rateBp: 0, baseCents: 10000, vatCents: 0 }] })
  })

  it('leaves to the rules a session that made an invoice, is not paid, or has no tax computed by Stripe', () => {
    expect(checkoutTaxOf(session({ invoice: 'in_1' }), 12000, '2026-06-01')).toEqual({ kind: 'none', session: 'cs_1' })
    expect(checkoutTaxOf(session({ payment_status: 'unpaid' }), 12000, '2026-06-01')).toEqual({ kind: 'none', session: 'cs_1' })
    expect(checkoutTaxOf(session({ automatic_tax: { enabled: false }, amount_total: 10000 }, []), 10000, '2026-06-01')).toEqual({ kind: 'none', session: 'cs_1' })
  })

  it.each([
    ['another currency', session({ currency: 'usd' }), 12000, 'pas en euros'],
    ['a total that is not the payment', session(), 11000, 'ne correspond pas au total'],
    ['a tax without its breakdown', session({ total_details: { amount_tax: 2000, breakdown: null } }), 12000, 'ne détaille pas'],
    ['a tax outside the Union', session({}, [tax(2000, 10000, rate(20, 'GB'))]), 12000, 'hors de l’Union'],
    ['a sales tax', session({}, [tax(888, 10000, rate(8.875, 'US', 'sales_tax'))]), 10888, 'sales_tax'],
    ['French VAT and another state’s', session({ amount_total: 11950 }, [tax(1000, 5000, rate(20, 'FR')), tax(950, 5000, rate(19, 'DE'))]), 11950, 'sur un paiement (DE et France)'],
  ])('refuses %s', (_, doc, paid, reason) => {
    const result = checkoutTaxOf(doc, paid, '2026-06-01')
    expect(result.kind).toBe('refused')
    if (result.kind === 'refused') expect(result.reason).toContain(reason)
  })
})

describe('refundTaxOf', () => {
  const paid: Extract<StoredStripeTax, { kind: 'ok' }> = {
    kind: 'ok',
    session: 'cs_1',
    country: null,
    totalCents: 12855,
    rates: [
      { rateBp: 2000, baseCents: 9000, vatCents: 1800 },
      { rateBp: 550, baseCents: 1000, vatCents: 55 },
      { rateBp: 0, baseCents: 1000, vatCents: 0 },
    ],
  }

  it('takes the whole rows back on a full refund', () => {
    expect(refundTaxOf(paid, 12855, 'ch_1')).toEqual({ ...paid, refundOf: 'ch_1' })
  })

  it('splits a partial refund by each rate’s total including tax, the VAT of each part at its rate', () => {
    const half = refundTaxOf(paid, 6428, 'ch_1')!
    expect(half.totalCents).toBe(6428)
    expect(half.rates.reduce((t, r) => t + r.baseCents + r.vatCents, 0)).toBe(6428)
    // 10 800 of 12 855 at 20 %: 5 401 of the 6 428, including 900 of VAT
    expect(half.rates[0]).toEqual({ rateBp: 2000, baseCents: 4501, vatCents: 900 })
    expect(half.rates[1].rateBp).toBe(550)
    expect(half.rates[2]).toMatchObject({ rateBp: 0, vatCents: 0 })
  })

  it('refuses a refund larger than the payment', () => {
    expect(refundTaxOf(paid, 12856, 'ch_1')).toBeNull()
  })
})
