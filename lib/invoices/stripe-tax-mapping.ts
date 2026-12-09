/**
 * The tax Stripe computed on a payment without invoice (#190), read from its
 * Checkout Session (Checkout and Payment Links,
 * lib/banking/providers/stripe/client.ts). Pure, no I/O.
 *
 * - Source: total_details.breakdown.taxes[], the tax per rate with its full
 *   TaxRate (country, tax_type, percentage) and taxable_amount
 *   (https://docs.stripe.com/api/checkout/sessions/object). Each rate goes
 *   through vatRateOf (stripe-mapping.ts), the rule of the imported
 *   invoices: French VAT at a French rate, another EU member state's VAT for
 *   the one-stop shop (oss.ts), a zero tax at 0 % (reverse charge, export,
 *   exempt customer), anything else refused.
 * - The sale (class 7) is the total paid less the tax; the part no rate
 *   taxes is a 0 % row. The total of the session must be the payment's
 *   amount to the cent: the entry is built on the bank line.
 * - Left to the rules ("none"): a session that created an invoice (imported
 *   with the Stripe invoices), not paid, or whose tax Stripe did not compute
 *   (no automatic tax and no tax).
 */

import type { StripeCheckoutSession } from '@/lib/banking/providers/stripe/client'
import { vatRateOf } from './stripe-mapping'

export interface StripeTaxRateRow {
  rateBp: number
  baseCents: number
  vatCents: number
}

/** What a bank line keeps (BankTransaction.stripeTax). */
export type StoredStripeTax =
  | { kind: 'none'; session: string | null }
  | { kind: 'refused'; session: string; reason: string }
  | { kind: 'ok'; session: string; country: string | null; totalCents: number; rates: StripeTaxRateRow[] }

const euros = (cents: number) => `${(cents / 100).toFixed(2).replace('.', ',')} €`

export function checkoutTaxOf(session: StripeCheckoutSession, paymentCents: number): StoredStripeTax {
  const id = session.id
  if (session.invoice) return { kind: 'none', session: id }
  if (session.payment_status !== 'paid') return { kind: 'none', session: id }
  const taxCents = session.total_details?.amount_tax ?? 0
  const taxes = session.total_details?.breakdown?.taxes ?? null
  if (!session.automatic_tax?.enabled && taxCents === 0) return { kind: 'none', session: id }

  const refused = (reason: string): StoredStripeTax => ({ kind: 'refused', session: id, reason })
  if ((session.currency ?? '').toLowerCase() !== 'eur') return refused(`session Checkout en ${(session.currency ?? '?').toUpperCase()}, pas en euros`)
  const totalCents = session.amount_total ?? 0
  if (totalCents !== paymentCents) return refused(`le paiement (${euros(paymentCents)}) ne correspond pas au total de la session Checkout (${euros(totalCents)})`)
  if (taxCents !== 0 && !taxes) return refused('la session Checkout ne détaille pas sa taxe par taux')

  const customerCountry = session.customer_details?.address?.country ?? null
  const byRate = new Map<number, StripeTaxRateRow>()
  const countries = new Set<string>()
  for (const tax of taxes ?? []) {
    const result = vatRateOf(tax.taxable_amount ?? 0, tax.amount, tax.rate, customerCountry)
    if ('refused' in result) return refused(result.refused)
    if (result.country) countries.add(result.country)
    else if (result.rateBp > 0) countries.add('France')
    if (result.rateBp === 0) continue // its base is in the untaxed rest below
    const row = byRate.get(result.rateBp) ?? { rateBp: result.rateBp, baseCents: 0, vatCents: 0 }
    row.baseCents += tax.taxable_amount ?? 0
    row.vatCents += tax.amount
    byRate.set(result.rateBp, row)
  }
  if (countries.size > 1) return refused(`TVA de plusieurs pays sur un paiement (${[...countries].sort().join(' et ')})`)
  const rates = [...byRate.values()].sort((a, b) => b.rateBp - a.rateBp)
  const vatCents = rates.reduce((t, r) => t + r.vatCents, 0)
  if (vatCents !== taxCents) return refused(`la taxe détaillée (${euros(vatCents)}) ne fait pas la taxe de la session (${euros(taxCents)})`)
  const salesCents = totalCents - taxCents
  const untaxedCents = salesCents - rates.reduce((t, r) => t + r.baseCents, 0)
  if (untaxedCents < 0) return refused('les bases taxées dépassent le montant hors taxe de la session')
  if (untaxedCents > 0) rates.push({ rateBp: 0, baseCents: untaxedCents, vatCents: 0 })
  const country = [...countries].find((c) => c !== 'France') ?? null
  return { kind: 'ok', session: id, country, totalCents, rates }
}
