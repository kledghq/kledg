/**
 * Stripe invoices mapped to Kledg sales invoices, on plain values (the
 * payloads of lib/banking/providers/stripe/client.ts, API version
 * STRIPE_INVOICES_API_VERSION). Like the Qonto import (qonto-mapping.ts),
 * the import keeps the document's amounts and refuses an invoice whose
 * amounts do not add up, with a French reason, rather than guessing.
 *
 * - Imported: finalized invoices (open, paid, uncollectible). Drafts (not
 *   issued) and void invoices are ignored.
 * - Euros only: Kledg does not post an amount in another currency (#131).
 * - Number: Stripe's (CGI ann. II art. 242 nonies A, I, 7°: the invoice
 *   keeps the number it was issued with). Issue date: the day the invoice
 *   took effect (effective_at, the finalization unless overwritten), in
 *   Paris time.
 * - One Kledg line per Stripe line. Its base excluding tax is the taxable
 *   amount of its tax (discounts already deducted) or, without tax, its
 *   amount less its discounts. Its VAT is the line's tax as Stripe computed
 *   it; the rate is the French rate (amounts.ts) that gives back that tax on
 *   that base within one cent. A line taxed at another rate (a foreign VAT
 *   of Stripe Tax, #190), with several taxes, or negative (a proration
 *   credit) refuses the invoice.
 * - The lines' bases and taxes must add up to the invoice total, to the cent.
 */

import { FRENCH_VAT_RATES_BP, parseQuantity, totalsOfBreakdown, vatOnBaseCents, withinCents, type VatBreakdownRow } from './amounts'
import type { MappedInvoice, MappedLine, MapResult } from './qonto-mapping'
import type { StripeInvoice, StripeInvoiceLine } from '@/lib/banking/providers/stripe/client'
import { stripeIdOf } from '@/lib/banking/providers/stripe/client'
import { fitsAmountColumn } from '@/lib/utils/money'
import { parisIsoDay } from '@/lib/utils/date'

/** Stripe invoices not imported: drafts (not issued yet) and void ones (canceled). */
const IGNORED_STATUSES = new Set(['draft', 'void'])

const refuse = (reason: string): MapResult => ({ kind: 'refused', reason })

const dayOf = (seconds: number) => parisIsoDay(new Date(seconds * 1000))

/**
 * The French VAT rate (basis points) whose tax on `baseCents` is exactly
 * `taxCents`, else within one cent (Stripe rounds per line or per invoice);
 * null when none is.
 */
export function frenchRateOf(baseCents: number, taxCents: number): number | null {
  if (taxCents === 0) return 0
  if (baseCents <= 0) return null
  const rates = FRENCH_VAT_RATES_BP.filter((rate) => rate > 0)
  return rates.find((rate) => vatOnBaseCents(baseCents, rate) === taxCents) ?? rates.find((rate) => withinCents(vatOnBaseCents(baseCents, rate), taxCents, 1)) ?? null
}

/** Stripe's quantity_decimal ("2.000000000000") without its trailing zeros. */
const trimDecimal = (value: string) => (value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value)

/** Quantity and unit price of a line of base `baseCents`: the quantity when it divides the base exactly, else 1. */
function quantityAndPrice(line: StripeInvoiceLine, baseCents: number): { quantityThousandths: number; unitPriceCents: number } {
  const quantity = parseQuantity(line.quantity_decimal ? trimDecimal(line.quantity_decimal) : (line.quantity ?? null))
  if (quantity && quantity > 0 && (baseCents * 1000) % quantity === 0) return { quantityThousandths: quantity, unitPriceCents: (baseCents * 1000) / quantity }
  return { quantityThousandths: 1000, unitPriceCents: baseCents }
}

type LineResult = { kind: 'ok'; line: MappedLine; vatCents: number } | { kind: 'refused'; reason: string }

function mapLine(line: StripeInvoiceLine, index: number): LineResult {
  const position = `ligne ${index + 1}`
  if (line.currency.toLowerCase() !== 'eur') return { kind: 'refused', reason: `${position}\u00a0: devise autre que l’euro` }
  const taxes = line.taxes ?? []
  if (taxes.length > 1) return { kind: 'refused', reason: `${position}\u00a0: plusieurs taxes sur la ligne` }
  const discounts = (line.discount_amounts ?? []).reduce((sum, d) => sum + d.amount, 0)
  const tax = taxes[0]
  const baseCents = tax?.taxable_amount ?? line.amount - discounts
  const vatCents = tax?.amount ?? 0
  if (baseCents < 0) return { kind: 'refused', reason: `${position}\u00a0: montant négatif (avoir ou prorata) non repris` }
  const vatRateBp = frenchRateOf(baseCents, vatCents)
  if (vatRateBp === null) return { kind: 'refused', reason: `${position}\u00a0: taux de TVA non reconnu (taxe de ${vatCents / 100} € sur ${baseCents / 100} €)` }
  const label = (line.description ?? '').trim() || `Ligne ${index + 1}`
  return {
    kind: 'ok',
    vatCents,
    line: { label: label.slice(0, 500), ...quantityAndPrice(line, baseCents), vatRateBp, totalExclTaxCents: baseCents },
  }
}

/** A mapped invoice, refused when an amount would not fit its Decimal(15, 2) column. */
function accept(invoice: MappedInvoice): MapResult {
  const { totals } = invoice
  const amounts = [
    ...invoice.lines.flatMap((line) => [line.unitPriceCents, line.totalExclTaxCents]),
    ...totals.breakdown.flatMap((row) => [row.baseCents, row.vatCents]),
    totals.totalExclTaxCents,
    totals.totalVatCents,
    totals.totalInclTaxCents,
  ]
  return amounts.every(fitsAmountColumn) ? { kind: 'ok', invoice } : refuse('montant trop élevé')
}

/**
 * A Stripe invoice as a Kledg sales invoice. `lines` are all the lines of
 * the invoice (its embedded list completed by client.listInvoiceLines when
 * Stripe truncated it).
 */
export function mapStripeInvoice(invoice: StripeInvoice, lines: readonly StripeInvoiceLine[]): MapResult {
  if (!invoice.status || IGNORED_STATUSES.has(invoice.status)) return { kind: 'ignored' }
  const number = invoice.number?.trim()
  if (!number) return refuse('numéro de facture absent')
  if (invoice.currency.toLowerCase() !== 'eur') return refuse('devise autre que l’euro')
  if (lines.length === 0) return refuse('aucune ligne')

  const mapped: MappedLine[] = []
  const vatByRate = new Map<number, number>()
  for (const [index, line] of lines.entries()) {
    const result = mapLine(line, index)
    if (result.kind === 'refused') return refuse(result.reason)
    mapped.push(result.line)
    vatByRate.set(result.line.vatRateBp, (vatByRate.get(result.line.vatRateBp) ?? 0) + result.vatCents)
  }
  const bases = new Map<number, number>()
  for (const line of mapped) bases.set(line.vatRateBp, (bases.get(line.vatRateBp) ?? 0) + line.totalExclTaxCents)
  const breakdown: VatBreakdownRow[] = [...bases.entries()]
    .sort(([a], [b]) => b - a)
    .map(([vatRateBp, baseCents]) => ({ vatRateBp, baseCents, vatCents: vatByRate.get(vatRateBp) ?? 0 }))
  const totals = totalsOfBreakdown(
    mapped.map((line) => line.totalExclTaxCents),
    breakdown,
  )
  if (totals.totalInclTaxCents !== invoice.total) return refuse('le total des lignes ne correspond pas au total de la facture (remise sur la facture ou montant qui ne tombe pas juste)')

  const effective = invoice.effective_at ?? invoice.status_transitions?.finalized_at ?? invoice.created
  return accept({
    externalId: invoice.id,
    number,
    issueDate: dayOf(effective),
    dueDate: invoice.due_date ? dayOf(invoice.due_date) : null,
    status: invoice.status,
    attachmentId: null,
    attachmentFileName: null,
    lines: mapped,
    totals,
  })
}

/** The customer of a Stripe invoice, as printed on it (Stripe freezes these fields at finalization). */
export interface StripeCustomerSnapshot {
  id: string
  name: string
  email: string | null
  address: { street: string; street2: string | null; postalCode: string; city: string; country: string } | null
  /** The EU VAT number among its tax ids, as given (checked by identityOf before use). */
  vatNumber: string | null
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function stripeCustomerOf(invoice: StripeInvoice): StripeCustomerSnapshot | null {
  const id = stripeIdOf(invoice.customer)
  if (!id) return null
  const email = invoice.customer_email?.trim() || null
  const a = invoice.customer_address
  const street = a?.line1?.trim() ?? ''
  const postalCode = a?.postal_code?.trim() ?? ''
  const city = a?.city?.trim() ?? ''
  const country = (a?.country?.trim() || 'FR').toUpperCase()
  const address =
    street && postalCode && city && country.length === 2
      ? { street: street.slice(0, 200), street2: a?.line2?.trim().slice(0, 200) || null, postalCode: postalCode.slice(0, 20), city: city.slice(0, 100), country }
      : null
  const vat = (invoice.customer_tax_ids ?? []).find((t) => t.type === 'eu_vat' && t.value)?.value ?? null
  return {
    id,
    name: (invoice.customer_name?.trim() || email || `Client ${id}`).slice(0, 200),
    email: email && EMAIL.test(email) ? email : null,
    address,
    vatNumber: vat,
  }
}
