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
 * - A refund of such a payment takes its share of each rate back
 *   (refundTaxOf): the whole rows for a full refund, else the amount split
 *   in proportion to each rate's total including tax (allocateCents), the
 *   VAT of each part at its rate. Same entry, on the opposite sides.
 * - Left to the rules ("none"): a session that created an invoice (imported
 *   with the Stripe invoices), not paid, or whose tax Stripe did not compute
 *   (no automatic tax and no tax).
 */

import type { StripeCheckoutSession } from '@/lib/banking/providers/stripe/client'
import { allocateCents } from './amounts'
import { vatRateOf } from './stripe-mapping'

export interface StripeTaxRateRow {
  rateBp: number
  baseCents: number
  vatCents: number
}

/**
 * The tax of a payout line (granularity "per payout", map.ts mapStripePayout):
 * the tax read for each charge (ch_...) or refund (re_...) it sums, by its
 * id, the payments of imported invoices left out. `complete` once every one
 * is read (reads are spread over refreshes); `oss` when one carries another
 * member state's VAT.
 */
export interface StoredPayoutTax {
  kind: 'payout'
  complete: boolean
  oss: boolean
  items: Record<string, StoredStripeTax>
}

/** What BankTransaction.stripeTax holds. */
export type StoredBankTax = StoredStripeTax | StoredPayoutTax

/** What a bank line keeps (BankTransaction.stripeTax). */
export type StoredStripeTax =
  | { kind: 'none'; session: string | null }
  | { kind: 'refused'; session: string; reason: string }
  | { kind: 'ok'; session: string; country: string | null; totalCents: number; rates: StripeTaxRateRow[]; refundOf?: string }

const euros = (cents: number) => `${(cents / 100).toFixed(2).replace('.', ',')} €`

/** The tax of a Checkout Session paid on `day` (the day of the bank line), as the bank line keeps it. */
export function checkoutTaxOf(session: StripeCheckoutSession, paymentCents: number, day: string): StoredStripeTax {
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
    const result = vatRateOf(tax.taxable_amount ?? 0, tax.amount, tax.rate, customerCountry, day)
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

/** The share of a payment's tax a refund of `refundCents` takes back; null when the refund exceeds the payment. */
export function refundTaxOf(payment: Extract<StoredStripeTax, { kind: 'ok' }>, refundCents: number, chargeId: string): Extract<StoredStripeTax, { kind: 'ok' }> | null {
  if (refundCents <= 0 || refundCents > payment.totalCents) return null
  const base = { kind: 'ok' as const, session: payment.session, country: payment.country, totalCents: refundCents, refundOf: chargeId }
  if (refundCents === payment.totalCents) return { ...base, rates: payment.rates.map((r) => ({ ...r })) }
  const parts = allocateCents(refundCents, payment.rates.map((r) => r.baseCents + r.vatCents))
  const rates = payment.rates
    .map((r, i) => {
      const vatCents = Math.round((parts[i] * r.rateBp) / (10_000 + r.rateBp))
      return { rateBp: r.rateBp, baseCents: parts[i] - vatCents, vatCents }
    })
    .filter((r) => r.baseCents !== 0 || r.vatCents !== 0)
  return { ...base, rates }
}
