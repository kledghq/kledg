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
 *   it, at the rate Stripe names (tax_rate_details.tax_rate, read with
 *   GET /v1/tax_rates/:id), never inferred from the amounts: 20 % is also
 *   the standard rate of Austria and Bulgaria (European Commission, VAT
 *   rates table), so only the rate's country tells French VAT (#190).
 * - French VAT: a "vat" rate of a country of the French VAT territory
 *   (mainland France and Corsica, Monaco, Guadeloupe, Martinique, Réunion:
 *   BOI-TVA-CHAMP-20-10), at a French rate (amounts.ts), whose tax on the
 *   base is the line's tax within one cent. A rate created by hand in Stripe
 *   without a country counts as French only for a customer in that
 *   territory or with no address. A tax of zero (reverse charge, exempt
 *   customer, not collecting) is a line at 0 %, whatever its country.
 * - VAT of another EU member state (an EU distance sale or B2C service
 *   taxable there, declared through the one-stop shop, CGI art. 258 A,
 *   259 D (CIBS art. L232-16 and L232-18 from 2027-01-01) and 298
 *   sexdecies G, #190): the invoice takes that member state
 *   (vatCountry) and its rates as Stripe Tax applied them, the tax on the
 *   base within one cent, up to the highest rate of the Union (oss.ts). Its
 *   VAT posts to 44579, outside the CA3. One member state per invoice: an
 *   invoice mixing French VAT and another state's, or two states, is
 *   refused.
 * - Refused, with the reason: VAT of a country outside the Union, another
 *   tax type (sales tax...), several taxes on a line, a negative line (a
 *   proration credit).
 * - The lines' bases and taxes must add up to the invoice total, to the cent.
 * - Credit notes (mapStripeCreditNote): the same rules on their lines, as a
 *   381 document (UNTDID 1001) with positive amounts, issued on their
 *   effective day; void credit notes are ignored. The import ties them to
 *   the customer of the credited invoice.
 */

import { isFrenchVatRate, parseQuantity, totalsOfBreakdown, vatOnBaseCents, withinCents, type VatBreakdownRow } from './amounts'
import type { MappedInvoice, MappedLine, MapResult } from './qonto-mapping'
import type { StripeCreditNote, StripeCreditNoteLine, StripeInvoice, StripeInvoiceLine, StripeTaxRate } from '@/lib/banking/providers/stripe/client'
import { stripeIdOf } from '@/lib/banking/providers/stripe/client'
import { fitsAmountColumn } from '@/lib/utils/money'
import { isOssCountry, MAX_EU_VAT_RATE_BP } from './oss'
import { parisIsoDay } from '@/lib/utils/date'

/** Stripe invoices not imported: drafts (not issued yet) and void ones (canceled). */
const IGNORED_STATUSES = new Set(['draft', 'void'])

const refuse = (reason: string): MapResult => ({ kind: 'refused', reason })

const dayOf = (seconds: number) => parisIsoDay(new Date(seconds * 1000))

/** Countries (ISO 3166-1) of the French VAT territory: France with Corsica, Monaco, and the overseas departments where VAT applies (BOI-TVA-CHAMP-20-10). */
export const FRENCH_VAT_COUNTRIES: ReadonlySet<string> = new Set(['FR', 'MC', 'GP', 'MQ', 'RE'])

/** The tax rates an invoice's lines name, by id (read once per import). */
export type StripeTaxRates = ReadonlyMap<string, StripeTaxRate>

/** Id of the tax rate a line tax names, or the expanded rate itself. */
export function taxRateRefOf(tax: { tax_rate_details?: { tax_rate?: string | StripeTaxRate | null } | null }): string | StripeTaxRate | null {
  return tax.tax_rate_details?.tax_rate ?? null
}

const percent = (bp: number) => `${(bp / 100).toLocaleString('fr-FR')}\u00a0%`

/**
 * The VAT rate (basis points) of a line tax of `taxCents` on `baseCents` and
 * whose VAT it is: `country` null for French VAT, the member state for VAT
 * of another EU member state (one-stop shop), or why Kledg does not take it.
 * `customerCountry` decides for a rate created by hand without a country.
 * `day`: the day of the document, for the member states (isOssCountry).
 */
export function vatRateOf(
  baseCents: number,
  taxCents: number,
  rate: StripeTaxRate | null,
  customerCountry: string | null,
  day: string,
): { rateBp: number; country: string | null } | { refused: string } {
  if (taxCents === 0) return { rateBp: 0, country: null }
  if (!rate) return { refused: 'taxe sans taux Stripe' }
  const rateBp = Math.round(rate.percentage * 100)
  const country = rate.country?.toUpperCase() ?? null
  if (rate.tax_type && rate.tax_type !== 'vat') return { refused: `taxe autre que la TVA (${rate.tax_type})` }
  const matches = baseCents > 0 && withinCents(vatOnBaseCents(baseCents, rateBp), taxCents, 1)
  const mismatch = `taxe de ${taxCents / 100} € sur ${baseCents / 100} € qui ne correspond pas au taux de ${percent(rateBp)}`
  if (country && !FRENCH_VAT_COUNTRIES.has(country)) {
    // Kledg cannot tell a distance sale of goods from a service on a Stripe line (no nature mapped, the lines are imported as services): read as services, so Northern Ireland (XI) stays outside the Union here
    if (!isOssCountry(country, day, 'SERVICES')) return { refused: `TVA de ${country} à ${percent(rateBp)}\u00a0: pays hors de l’Union européenne, à saisir dans Kledg` }
    if (rateBp <= 0 || rateBp > MAX_EU_VAT_RATE_BP) return { refused: `taux de TVA de ${percent(rateBp)} inconnu dans l’Union européenne` }
    if (!matches) return { refused: mismatch }
    return { rateBp, country }
  }
  if (!country && customerCountry && !FRENCH_VAT_COUNTRIES.has(customerCountry)) {
    return { refused: `taux Stripe sans pays pour un client situé en ${customerCountry}\u00a0: TVA française ou étrangère, à vérifier` }
  }
  if (!isFrenchVatRate(rateBp) || rateBp === 0) return { refused: `taux de TVA de ${percent(rateBp)} inconnu en France` }
  if (!matches) return { refused: mismatch }
  return { rateBp, country: null }
}

/** Stripe's quantity_decimal ("2.000000000000") without its trailing zeros. */
const trimDecimal = (value: string) => (value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value)

/** Quantity and unit price of a line of base `baseCents`: the quantity when it divides the base exactly, else 1. */
function quantityAndPrice(line: DocumentLine, baseCents: number): { quantityThousandths: number; unitPriceCents: number } {
  const quantity = parseQuantity(line.quantity_decimal ? trimDecimal(line.quantity_decimal) : (line.quantity ?? null))
  if (quantity && quantity > 0 && (baseCents * 1000) % quantity === 0) return { quantityThousandths: quantity, unitPriceCents: (baseCents * 1000) / quantity }
  return { quantityThousandths: 1000, unitPriceCents: baseCents }
}

/** A line of an invoice or a credit note, as the mapping reads it. */
type DocumentLine = Pick<StripeInvoiceLine, 'amount' | 'description' | 'quantity' | 'taxes' | 'discount_amounts'> & { quantity_decimal?: string | null }

type LineResult = { kind: 'ok'; line: MappedLine; vatCents: number; country: string | null } | { kind: 'refused'; reason: string }

function mapLine(line: DocumentLine, currency: string, index: number, taxRates: StripeTaxRates, customerCountry: string | null, day: string): LineResult {
  const position = `ligne ${index + 1}`
  if (currency.toLowerCase() !== 'eur') return { kind: 'refused', reason: `${position}\u00a0: devise autre que l’euro` }
  const taxes = line.taxes ?? []
  if (taxes.length > 1) return { kind: 'refused', reason: `${position}\u00a0: plusieurs taxes sur la ligne` }
  const discounts = (line.discount_amounts ?? []).reduce((sum, d) => sum + d.amount, 0)
  const tax = taxes[0]
  const baseCents = tax?.taxable_amount ?? line.amount - discounts
  const vatCents = tax?.amount ?? 0
  if (baseCents < 0) return { kind: 'refused', reason: `${position}\u00a0: montant négatif (avoir ou prorata) non repris` }
  const ref = tax ? taxRateRefOf(tax) : null
  const rate = typeof ref === 'string' ? (taxRates.get(ref) ?? null) : ref
  const vat = vatRateOf(baseCents, vatCents, rate, customerCountry, day)
  if ('refused' in vat) return { kind: 'refused', reason: `${position}\u00a0: ${vat.refused}` }
  const vatRateBp = vat.rateBp
  const label = (line.description ?? '').trim() || `Ligne ${index + 1}`
  return {
    kind: 'ok',
    vatCents,
    country: vatCents === 0 ? null : vat.country,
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
 * Stripe truncated it); `taxRates` the tax rates they name (taxRateIdsOf).
 */
export function mapStripeInvoice(invoice: StripeInvoice, lines: readonly StripeInvoiceLine[], taxRates: StripeTaxRates = new Map()): MapResult {
  if (!invoice.status || IGNORED_STATUSES.has(invoice.status)) return { kind: 'ignored' }
  const effective = invoice.effective_at ?? invoice.status_transitions?.finalized_at ?? invoice.created
  return mapDocument(
    {
      id: invoice.id,
      number: invoice.number,
      status: invoice.status,
      currency: invoice.currency,
      total: invoice.total,
      effective,
      dueDate: invoice.due_date ?? null,
      customerCountry: invoice.customer_address?.country?.trim().toUpperCase() || null,
      kind: 'facture',
    },
    lines,
    taxRates,
  )
}

/**
 * A Stripe credit note as a Kledg sales credit note (381): its lines like
 * an invoice's, positive amounts. `customerCountry` is the credited
 * invoice's customer's, for a rate created by hand without a country.
 */
export function mapStripeCreditNote(creditNote: StripeCreditNote, lines: readonly StripeCreditNoteLine[], taxRates: StripeTaxRates, customerCountry: string | null): MapResult {
  if (creditNote.status !== 'issued') return { kind: 'ignored' }
  const mapped = mapDocument(
    {
      id: creditNote.id,
      number: creditNote.number,
      status: creditNote.status,
      currency: creditNote.currency,
      total: creditNote.total,
      effective: creditNote.effective_at ?? creditNote.created,
      dueDate: null,
      customerCountry,
      kind: 'avoir',
    },
    lines,
    taxRates,
  )
  return mapped.kind === 'ok' ? { kind: 'ok', invoice: { ...mapped.invoice, typeCode: '381' } } : mapped
}

/**
 * The customer credit balance a Stripe invoice used, in cents: the balance
 * went up by that much at finalization (starting_balance -> ending_balance,
 * a credit being negative), capped at the invoice total. 0 when it used none
 * or added a debt owed by the customer.
 */
export function balanceAppliedOf(invoice: Pick<StripeInvoice, 'starting_balance' | 'ending_balance' | 'total'>): number {
  const start = invoice.starting_balance ?? 0
  if (start >= 0 || invoice.ending_balance == null) return 0
  return Math.max(0, Math.min(invoice.total, invoice.ending_balance - start))
}

/**
 * The part of a Stripe credit note credited to the customer balance, in
 * cents: what it gave back after payment (post_payment_amount) less its
 * refunds and what was credited outside Stripe. 0 without a customer
 * balance transaction.
 */
export function balanceCreditedOf(creditNote: Pick<StripeCreditNote, 'customer_balance_transaction' | 'post_payment_amount' | 'out_of_band_amount' | 'refunds'>): number {
  if (!creditNote.customer_balance_transaction) return 0
  const refunded = (creditNote.refunds ?? []).reduce((t, r) => t + (r.amount_refunded ?? 0), 0)
  return Math.max(0, (creditNote.post_payment_amount ?? 0) - refunded - (creditNote.out_of_band_amount ?? 0))
}

interface DocumentHead {
  id: string
  number: string | null | undefined
  status: string
  currency: string
  total: number
  effective: number
  dueDate: number | null
  customerCountry: string | null
  kind: 'facture' | 'avoir'
}

function mapDocument(doc: DocumentHead, lines: readonly DocumentLine[], taxRates: StripeTaxRates): MapResult {
  const number = doc.number?.trim()
  if (!number) return refuse(doc.kind === 'facture' ? 'numéro de facture absent' : 'numéro d’avoir absent')
  if (doc.currency.toLowerCase() !== 'eur') return refuse('devise autre que l’euro')
  if (lines.length === 0) return refuse('aucune ligne')

  const mapped: MappedLine[] = []
  const vatByRate = new Map<number, number>()
  // Whose VAT the taxed lines carry: France (null) or one other member state
  const countries = new Set<string | null>()
  for (const [index, line] of lines.entries()) {
    const result = mapLine(line, doc.currency, index, taxRates, doc.customerCountry, dayOf(doc.effective))
    if (result.kind === 'refused') return refuse(result.reason)
    mapped.push(result.line)
    if (result.vatCents !== 0) countries.add(result.country)
    vatByRate.set(result.line.vatRateBp, (vatByRate.get(result.line.vatRateBp) ?? 0) + result.vatCents)
  }
  if (countries.size > 1) {
    const names = [...countries].map((c) => c ?? 'France').join(' et ')
    return refuse(`TVA de plusieurs pays sur ${doc.kind === 'facture' ? 'la facture' : 'l’avoir'} (${names})\u00a0: une facture se déclare en France ou au guichet unique pour un seul État, à saisir dans Kledg`)
  }
  const vatCountry = countries.size === 1 ? ([...countries][0] ?? null) : null
  const bases = new Map<number, number>()
  for (const line of mapped) bases.set(line.vatRateBp, (bases.get(line.vatRateBp) ?? 0) + line.totalExclTaxCents)
  const breakdown: VatBreakdownRow[] = [...bases.entries()]
    .sort(([a], [b]) => b - a)
    .map(([vatRateBp, baseCents]) => ({ vatRateBp, baseCents, vatCents: vatByRate.get(vatRateBp) ?? 0 }))
  const totals = totalsOfBreakdown(
    mapped.map((line) => line.totalExclTaxCents),
    breakdown,
  )
  if (totals.totalInclTaxCents !== doc.total) {
    return refuse(`le total des lignes ne correspond pas au total ${doc.kind === 'facture' ? 'de la facture' : 'de l’avoir'} (remise sur ${doc.kind === 'facture' ? 'la facture' : 'l’avoir'} ou montant qui ne tombe pas juste)`)
  }

  return accept({
    externalId: doc.id,
    number,
    issueDate: dayOf(doc.effective),
    dueDate: doc.dueDate ? dayOf(doc.dueDate) : null,
    status: doc.status,
    attachmentId: null,
    attachmentFileName: null,
    lines: mapped,
    totals,
    vatCountry,
  })
}

/** Ids of the tax rates the lines name and Stripe did not expand: to read with client.getTaxRate. */
export function taxRateIdsOf(lines: readonly Pick<StripeInvoiceLine, 'taxes'>[]): string[] {
  const ids = new Set<string>()
  for (const line of lines) for (const tax of line.taxes ?? []) {
    const ref = taxRateRefOf(tax)
    if (typeof ref === 'string') ids.add(ref)
  }
  return [...ids]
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
