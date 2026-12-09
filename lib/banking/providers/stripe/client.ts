/**
 * Stripe API client, read only, with a restricted API key (rk_live_ or
 * rk_test_) the user creates in the Stripe Dashboard, or the access token
 * of the instance's Stripe app (app.ts, #188).
 *
 * - Balance: GET /v1/balance (https://docs.stripe.com/api/balance/balance_object)
 * - Balance transactions: GET /v1/balance_transactions
 *   (https://docs.stripe.com/api/balance_transactions/list), most recent
 *   first, cursor pagination (limit up to 100, starting_after), filters
 *   created[gte], currency and payout. The payout filter works "for
 *   automatic Stripe payouts only": Stripe cannot tell which transactions
 *   an instant or manual payout took (https://docs.stripe.com/reports/payout-reconciliation).
 * - Restricted keys: https://docs.stripe.com/keys/restricted-api-keys
 * - Invoices (import of Stripe invoices, #189), read with the API version
 *   pinned below, whose shapes these schemas follow (checked on
 *   docs.stripe.com, 5 December 2026): GET /v1/invoices
 *   (https://docs.stripe.com/api/invoices/list), GET /v1/invoices/:id/lines,
 *   GET /v1/invoice_payments?invoice= (https://docs.stripe.com/api/invoice-payment/list)
 *   and GET /v1/charges?payment_intent= (https://docs.stripe.com/api/charges/list),
 *   GET /v1/tax_rates/:id (https://docs.stripe.com/api/tax_rates/retrieve):
 *   a line tax only names its rate (taxes[].tax_rate_details.tax_rate,
 *   https://docs.stripe.com/api/invoice-line-item/object), whose country
 *   tells French VAT from another country's at the same percentage.
 *   Since 2025-03-31.basil an invoice no longer names its charge or payment
 *   intent, and a charge no longer names its invoice: the invoice payments
 *   are the link (https://docs.stripe.com/changelog/basil/2025-03-31/add-support-for-multiple-partial-payments-on-invoices);
 *   taxes are line.taxes and invoice.total_taxes
 *   (https://docs.stripe.com/changelog/basil/2025-03-31/invoice-tax-configurations).
 * - Payments without invoice (#190): GET /v1/charges/:id
 *   (https://docs.stripe.com/api/charges/retrieve) for the payment intent
 *   of a charge, then GET /v1/checkout/sessions?payment_intent=
 *   (https://docs.stripe.com/api/checkout/sessions/list, "Only return the
 *   Checkout Session for the PaymentIntent specified"), with
 *   total_details.breakdown expanded: it is includable, not returned by
 *   default (https://docs.stripe.com/api/checkout/sessions/object); each
 *   breakdown.taxes[] item carries the full TaxRate (country, percentage,
 *   tax_type), its amount and taxable_amount. Payment Links create
 *   Checkout Sessions (Session.payment_link). A refund (re_...) names its
 *   charge: GET /v1/refunds/:id (https://docs.stripe.com/api/refunds/retrieve).
 * - Credit notes: GET /v1/credit_notes (https://docs.stripe.com/api/credit_notes/list,
 *   filtered on created like the invoices) and GET /v1/credit_notes/:id/lines
 *   when the embedded list is truncated
 *   (https://docs.stripe.com/api/credit_notes/lines). A credit note line has
 *   the invoice line's amount, discount_amounts and taxes
 *   (https://docs.stripe.com/api/credit_notes/line_item); the credit note
 *   names its invoice and the refunds that paid it back (refunds[].refund).
 *
 * Amounts are integers in the smallest unit of the currency (money.ts).
 * Errors: 401 is a key Stripe does not know, 403 a key that lacks a
 * permission (Stripe names it in its message, logged here).
 */

import { z } from 'zod'
import { ExternalServiceError } from '@/lib/accounting/errors'
import { BankAuthorizationError, providerError } from '@/lib/banking/errors'
import { bankFetch } from '@/lib/banking/http'
import { parseProviderResponse } from '@/lib/banking/provider-response'

const STRIPE_API_URL = 'https://api.stripe.com/v1'

/** Lines read per page (Stripe's maximum). */
const PAGE_SIZE = 100
/** Pages read per account and sync at most: 100 000 operations, a bound on a runaway loop. */
const MAX_PAGES = 1000

/** A restricted key that cannot read the balance: what to give it, in the Stripe Dashboard. */
export const STRIPE_KEY_PERMISSIONS_MESSAGE =
  "La clé Stripe n'a pas les droits nécessaires : dans le Dashboard Stripe (Développeurs, Clés API), donnez à la clé restreinte l'accès en lecture au solde (Balance), puis réessayez."

/** A restricted key that cannot read the invoices or their payments. */
export const STRIPE_INVOICES_PERMISSIONS_MESSAGE =
  "La clé Stripe n'a pas les droits pour lire les factures\u00a0: dans le Dashboard Stripe (Développeurs, Clés API), modifiez la clé restreinte et donnez-lui l'accès en lecture aux factures (Invoices), aux clients (Customers) et aux paiements (Charges et PaymentIntents) ainsi qu'aux taux de taxe (Tax Rates), puis réessayez. Ces droits restent en lecture seule."

/** A restricted key that cannot read the Checkout Sessions (payments without invoice, #190). */
export const STRIPE_CHECKOUT_PERMISSIONS_MESSAGE =
  "La clé Stripe n'a pas les droits pour lire les sessions Checkout\u00a0: dans le Dashboard Stripe (Développeurs, Clés API), modifiez la clé restreinte et donnez-lui l'accès en lecture aux sessions Checkout (Checkout Sessions), aux paiements (Charges) et aux remboursements (Refunds), puis réessayez. Sans ce droit, les paiements sans facture restent passés par la règle «\u00a0Paiements reçus sur Stripe\u00a0»."

/** A restricted key that cannot read the credit notes: the invoices are imported without them. */
export const STRIPE_CREDIT_NOTES_PERMISSIONS_MESSAGE =
  "Les avoirs Stripe n'ont pas été importés\u00a0: la clé Stripe n'a pas le droit de les lire. Dans le Dashboard Stripe (Développeurs, Clés API), donnez à la clé restreinte l'accès en lecture aux avoirs (Credit Notes), puis importez de nouveau."

/**
 * API version of the invoice calls: the field names of the invoice schemas
 * below are those of this version. The balance calls keep the account's
 * default version (their fields have not changed).
 */
export const STRIPE_INVOICES_API_VERSION = '2026-11-18.endive'

/** Shown when Stripe does not recognise the key (revoked, expired, mistyped). */
export const STRIPE_KEY_REFUSED_MESSAGE =
  'Stripe refuse cette clé : vérifiez la clé restreinte (rk_live_…) dans le Dashboard Stripe, ou créez-en une nouvelle, puis mettez-la à jour depuis la page Banque.'

/** Connected through the Stripe app (#188): Stripe no longer accepts its access token (app uninstalled from the account). */
export const STRIPE_APP_REFUSED_MESSAGE =
  "Stripe refuse l'accès de l'application Kledg, peut-être désinstallée du compte Stripe : reconnectez Stripe depuis la page Banque."

/** Connected through the Stripe app: its manifest lacks a read permission, which only the operator of the instance can add. */
export const STRIPE_APP_PERMISSIONS_MESSAGE =
  "L'application Stripe de cette instance n'a pas le droit de lire ces données : son exploitant doit ajouter la permission de lecture à son manifeste (docs/connexions-bancaires.md), ou connectez Stripe avec une clé restreinte."

/** Per-payout mode on a payout Stripe cannot break down (instant or manual). */
export const STRIPE_PAYOUT_NOT_AUTOMATIC_MESSAGE =
  "Stripe ne détaille pas les opérations d'un virement instantané ou manuel : le mode « par virement » ne fonctionne qu'avec les virements automatiques. Reconnectez Stripe en mode « par paiement », ou repassez aux virements automatiques dans le Dashboard Stripe."

const BalanceAmountSchema = z.looseObject({ amount: z.number().int(), currency: z.string() })

const BalanceSchema = z.looseObject({
  available: z.array(BalanceAmountSchema),
  pending: z.array(BalanceAmountSchema),
  livemode: z.boolean().optional(),
})

const BalanceTransactionSchema = z.looseObject({
  id: z.string(),
  amount: z.number().int(),
  fee: z.number().int(),
  net: z.number().int(),
  currency: z.string(),
  created: z.number().int(),
  available_on: z.number().int().nullish(),
  type: z.string(),
  reporting_category: z.string().nullish(),
  description: z.string().nullish(),
  source: z.union([z.string(), z.looseObject({ id: z.string() })]).nullish(),
  status: z.string().nullish(),
})

const TaxRateSchema = z.looseObject({
  id: z.string(),
  /** Percentage of the rate (20 for 20 %), up to four decimals. */
  percentage: z.number(),
  /** ISO 3166-1 alpha-2 country of the rate; null on a rate created by hand without one. */
  country: z.string().nullish(),
  /** "vat", "sales_tax", "gst"...; null on a rate created by hand without one. */
  tax_type: z.string().nullish(),
  jurisdiction: z.string().nullish(),
  inclusive: z.boolean().nullish(),
})

const TaxSchema = z.looseObject({
  amount: z.number().int(),
  taxable_amount: z.number().int().nullish(),
  tax_behavior: z.string().nullish(),
  /** Why the tax is what it is: standard_rated, reverse_charge, not_collecting, customer_exempt... */
  taxability_reason: z.string().nullish(),
  type: z.string().nullish(),
  /** The tax rate (txr_...), an id unless expanded. */
  tax_rate_details: z.looseObject({ tax_rate: z.union([z.string(), TaxRateSchema]).nullish() }).nullish(),
})

const InvoiceLineSchema = z.looseObject({
  id: z.string(),
  amount: z.number().int(),
  currency: z.string(),
  description: z.string().nullish(),
  quantity: z.number().nullish(),
  quantity_decimal: z.string().nullish(),
  taxes: z.array(TaxSchema).nullish(),
  discount_amounts: z.array(z.looseObject({ amount: z.number().int() })).nullish(),
})

const ListOf = <T extends z.ZodType>(item: T) => z.looseObject({ data: z.array(item), has_more: z.boolean() })

const AddressSchema = z.looseObject({
  line1: z.string().nullish(),
  line2: z.string().nullish(),
  postal_code: z.string().nullish(),
  city: z.string().nullish(),
  country: z.string().nullish(),
})

const InvoiceSchema = z.looseObject({
  id: z.string(),
  number: z.string().nullish(),
  status: z.string().nullish(),
  currency: z.string(),
  created: z.number().int(),
  effective_at: z.number().int().nullish(),
  due_date: z.number().int().nullish(),
  status_transitions: z.looseObject({ finalized_at: z.number().int().nullish() }).nullish(),
  customer: z.union([z.string(), z.looseObject({ id: z.string() })]).nullish(),
  customer_name: z.string().nullish(),
  customer_email: z.string().nullish(),
  customer_address: AddressSchema.nullish(),
  customer_tax_ids: z.array(z.looseObject({ type: z.string().nullish(), value: z.string().nullish() })).nullish(),
  total: z.number().int(),
  amount_paid: z.number().int().nullish(),
  /** Customer balance before and after finalization; negative is a credit for the customer. */
  starting_balance: z.number().int().nullish(),
  ending_balance: z.number().int().nullish(),
  total_taxes: z.array(TaxSchema).nullish(),
  livemode: z.boolean().nullish(),
  lines: ListOf(InvoiceLineSchema).nullish(),
})

const InvoicePaymentSchema = z.looseObject({
  id: z.string(),
  invoice: z.union([z.string(), z.looseObject({ id: z.string() })]).nullish(),
  status: z.string().nullish(),
  payment: z
    .looseObject({
      type: z.string().nullish(),
      payment_intent: z.union([z.string(), z.looseObject({ id: z.string() })]).nullish(),
      charge: z.union([z.string(), z.looseObject({ id: z.string() })]).nullish(),
    })
    .nullish(),
})

const ChargeSchema = z.looseObject({
  id: z.string(),
  status: z.string().nullish(),
  paid: z.boolean().nullish(),
  payment_intent: z.union([z.string(), z.looseObject({ id: z.string() })]).nullish(),
})

const CreditNoteLineSchema = z.looseObject({
  id: z.string(),
  amount: z.number().int(),
  description: z.string().nullish(),
  quantity: z.number().nullish(),
  type: z.string().nullish(),
  taxes: z.array(TaxSchema).nullish(),
  discount_amounts: z.array(z.looseObject({ amount: z.number().int() })).nullish(),
})

const CreditNoteSchema = z.looseObject({
  id: z.string(),
  number: z.string().nullish(),
  /** issued or void. */
  status: z.string().nullish(),
  currency: z.string(),
  created: z.number().int(),
  effective_at: z.number().int().nullish(),
  invoice: z.union([z.string(), z.looseObject({ id: z.string() })]).nullish(),
  total: z.number().int(),
  refunds: z
    .array(z.looseObject({ refund: z.union([z.string(), z.looseObject({ id: z.string() })]).nullish(), amount_refunded: z.number().int().nullish(), type: z.string().nullish() }))
    .nullish(),
  /** Refunded, credited to the customer balance or credited outside Stripe. */
  post_payment_amount: z.number().int().nullish(),
  out_of_band_amount: z.number().int().nullish(),
  /** Set when part of the credit note went to the customer balance. */
  customer_balance_transaction: z.union([z.string(), z.looseObject({ id: z.string() })]).nullish(),
  lines: ListOf(CreditNoteLineSchema).nullish(),
})

const RefundSchema = z.looseObject({
  id: z.string(),
  amount: z.number().int(),
  currency: z.string().nullish(),
  status: z.string().nullish(),
  charge: z.union([z.string(), z.looseObject({ id: z.string() })]).nullish(),
  payment_intent: z.union([z.string(), z.looseObject({ id: z.string() })]).nullish(),
})

const CheckoutTaxSchema = z.looseObject({
  amount: z.number().int(),
  rate: TaxRateSchema,
  taxability_reason: z.string().nullish(),
  taxable_amount: z.number().int().nullish(),
})

const CheckoutSessionSchema = z.looseObject({
  id: z.string(),
  mode: z.string().nullish(),
  payment_status: z.string().nullish(),
  currency: z.string().nullish(),
  amount_subtotal: z.number().int().nullish(),
  amount_total: z.number().int().nullish(),
  /** The invoice the session created, if any: imported with the Stripe invoices. */
  invoice: z.union([z.string(), z.looseObject({ id: z.string() })]).nullish(),
  payment_link: z.union([z.string(), z.looseObject({ id: z.string() })]).nullish(),
  automatic_tax: z.looseObject({ enabled: z.boolean().nullish(), status: z.string().nullish() }).nullish(),
  customer_details: z.looseObject({ address: AddressSchema.nullish() }).nullish(),
  total_details: z
    .looseObject({
      amount_tax: z.number().int().nullish(),
      amount_discount: z.number().int().nullish(),
      breakdown: z.looseObject({ taxes: z.array(CheckoutTaxSchema).nullish() }).nullish(),
    })
    .nullish(),
})

export type StripeInvoice = z.infer<typeof InvoiceSchema>
export type StripeInvoiceLine = z.infer<typeof InvoiceLineSchema>
export type StripeInvoicePayment = z.infer<typeof InvoicePaymentSchema>
export type StripeCharge = z.infer<typeof ChargeSchema>
export type StripeTaxRate = z.infer<typeof TaxRateSchema>
export type StripeCheckoutSession = z.infer<typeof CheckoutSessionSchema>
export type StripeRefund = z.infer<typeof RefundSchema>
export type StripeCreditNote = z.infer<typeof CreditNoteSchema>
export type StripeCreditNoteLine = z.infer<typeof CreditNoteLineSchema>

/** Id of a Stripe reference sent as an id or as an expanded object. */
export function stripeIdOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null
  return typeof value === 'string' ? value : value.id
}

interface GetOptions {
  /** Message of a 400 (a request Stripe refuses for a known reason). */
  onBadRequest?: string
  /** Message of a 403 (the restricted key lacks a permission). */
  onForbidden?: string
  /** Stripe-Version header: the shapes the schemas expect. */
  version?: string
  /** Message when a list has more pages than one read takes. */
  tooMany?: string
}

const INVOICE_CALLS: GetOptions = { onForbidden: STRIPE_INVOICES_PERMISSIONS_MESSAGE, version: STRIPE_INVOICES_API_VERSION }
const CHECKOUT_CALLS: GetOptions = { onForbidden: STRIPE_CHECKOUT_PERMISSIONS_MESSAGE, version: STRIPE_INVOICES_API_VERSION }

export type StripeBalance = z.infer<typeof BalanceSchema>
export type StripeBalanceTransaction = z.infer<typeof BalanceTransactionSchema>

export interface StripeClientOptions {
  /**
   * A restricted key, or, for a connection made through the Stripe app
   * (#188, app.ts), a function that gives a valid access token: both read
   * the API the same way.
   */
  secretKey: string | (() => Promise<string>)
  fetch?: typeof fetch
  /** Tests point the client at a fake server. */
  apiUrl?: string
}

export class StripeClient {
  private readonly secretKey: string | (() => Promise<string>)
  private readonly fetchImpl: typeof fetch
  private readonly apiUrl: string

  constructor(options: StripeClientOptions) {
    this.secretKey = options.secretKey
    this.fetchImpl = options.fetch ?? fetch
    this.apiUrl = (options.apiUrl ?? STRIPE_API_URL).replace(/\/$/, '')
  }

  private async get(path: string, params: URLSearchParams, operation: string, options: GetOptions = {}): Promise<unknown> {
    const { onBadRequest, onForbidden, version } = options
    const query = params.toString()
    const key = typeof this.secretKey === 'string' ? this.secretKey : await this.secretKey()
    const response = await bankFetch('Stripe', this.fetchImpl, `${this.apiUrl}${path}${query ? `?${query}` : ''}`, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', ...(version ? { 'Stripe-Version': version } : {}) },
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const error = (body as { error?: { code?: string; message?: string; type?: string } } | null)?.error
      // Logged with Stripe's detail (the permission it lacks), shown in French
      const failure = providerError({ provider: 'Stripe', status: response.status, code: error?.code, detail: error?.message, operation })
      const viaApp = typeof this.secretKey !== 'string'
      if (response.status === 401) throw new BankAuthorizationError(viaApp ? STRIPE_APP_REFUSED_MESSAGE : STRIPE_KEY_REFUSED_MESSAGE)
      if (response.status === 403) throw new BankAuthorizationError(viaApp ? STRIPE_APP_PERMISSIONS_MESSAGE : (onForbidden ?? STRIPE_KEY_PERMISSIONS_MESSAGE))
      if (response.status === 400 && onBadRequest) throw new ExternalServiceError(onBadRequest)
      throw failure
    }
    return body
  }

  async getBalance(): Promise<StripeBalance> {
    const body = await this.get('/balance', new URLSearchParams(), 'balance')
    return parseProviderResponse<StripeBalance>('Stripe', 'balance', BalanceSchema, body)
  }

  /** Every balance transaction in `currency` created since `since` (all history when omitted), most recent first. */
  listBalanceTransactions(currency: string, since?: Date): Promise<StripeBalanceTransaction[]> {
    const params = new URLSearchParams({ currency: currency.toLowerCase() })
    if (since) params.set('created[gte]', String(Math.floor(since.getTime() / 1000)))
    return this.listPages(params)
  }

  /**
   * The balance transactions an automatic payout took, whenever they were
   * created. Stripe answers 400 for an instant or manual payout.
   */
  listPayoutTransactions(payoutId: string): Promise<StripeBalanceTransaction[]> {
    return this.listPages(new URLSearchParams({ payout: payoutId }), STRIPE_PAYOUT_NOT_AUTOMATIC_MESSAGE)
  }

  private listPages(filters: URLSearchParams, onBadRequest?: string): Promise<StripeBalanceTransaction[]> {
    return this.listAll('/balance_transactions', 'balance_transactions', BalanceTransactionSchema, filters, {
      onBadRequest,
      tooMany: "Stripe renvoie plus de 100 000 opérations pour ce compte : réduisez la période de synchronisation (SYNC_MAX_DAYS), puis réessayez.",
    })
  }

  /**
   * Every finalized or draft invoice created since `since` (all history when
   * omitted), most recent first. The embedded lines may be a first page only:
   * listInvoiceLines reads the rest.
   */
  listInvoices(since?: Date): Promise<StripeInvoice[]> {
    const params = new URLSearchParams()
    if (since) params.set('created[gte]', String(Math.floor(since.getTime() / 1000)))
    return this.listAll('/invoices', 'invoices', InvoiceSchema, params, INVOICE_CALLS)
  }

  /** Every line of an invoice (its embedded list is truncated when has_more). */
  listInvoiceLines(invoiceId: string): Promise<StripeInvoiceLine[]> {
    return this.listAll(`/invoices/${encodeURIComponent(invoiceId)}/lines`, 'invoice_lines', InvoiceLineSchema, new URLSearchParams(), INVOICE_CALLS)
  }

  /** The credit notes, created since `since` when given (same filter as the invoices). */
  listCreditNotes(since?: Date): Promise<StripeCreditNote[]> {
    const params = new URLSearchParams()
    if (since) params.set('created[gte]', String(Math.floor(since.getTime() / 1000)))
    return this.listAll('/credit_notes', 'credit_notes', CreditNoteSchema, params, { ...INVOICE_CALLS, onForbidden: STRIPE_CREDIT_NOTES_PERMISSIONS_MESSAGE })
  }

  /** Every line of a credit note (its embedded list is truncated when has_more). */
  listCreditNoteLines(creditNoteId: string): Promise<StripeCreditNoteLine[]> {
    return this.listAll(`/credit_notes/${encodeURIComponent(creditNoteId)}/lines`, 'credit_note_lines', CreditNoteLineSchema, new URLSearchParams(), {
      ...INVOICE_CALLS,
      onForbidden: STRIPE_CREDIT_NOTES_PERMISSIONS_MESSAGE,
    })
  }

  /** The payments of an invoice (a Stripe invoice may be paid in several parts). */
  listInvoicePayments(invoiceId: string): Promise<StripeInvoicePayment[]> {
    return this.listAll('/invoice_payments', 'invoice_payments', InvoicePaymentSchema, new URLSearchParams({ invoice: invoiceId }), INVOICE_CALLS)
  }

  /** A tax rate (txr_...): its country, tax type and percentage, which an invoice line only names by id. */
  async getTaxRate(taxRateId: string): Promise<StripeTaxRate> {
    const body = await this.get(`/tax_rates/${encodeURIComponent(taxRateId)}`, new URLSearchParams(), 'tax_rate', INVOICE_CALLS)
    return parseProviderResponse<StripeTaxRate>('Stripe', 'tax_rate', TaxRateSchema, body)
  }

  /** A charge (ch_...), for its payment intent. */
  async getCharge(chargeId: string): Promise<StripeCharge> {
    const body = await this.get(`/charges/${encodeURIComponent(chargeId)}`, new URLSearchParams(), 'charge', CHECKOUT_CALLS)
    return parseProviderResponse<StripeCharge>('Stripe', 'charge', ChargeSchema, body)
  }

  /** A refund (re_...), for the charge it refunds. */
  async getRefund(refundId: string): Promise<StripeRefund> {
    const body = await this.get(`/refunds/${encodeURIComponent(refundId)}`, new URLSearchParams(), 'refund', CHECKOUT_CALLS)
    return parseProviderResponse<StripeRefund>('Stripe', 'refund', RefundSchema, body)
  }

  /** The Checkout Session of a payment intent, with its tax breakdown by rate; null for a payment made without Checkout. */
  async checkoutSessionOfPaymentIntent(paymentIntentId: string): Promise<StripeCheckoutSession | null> {
    const params = new URLSearchParams({ payment_intent: paymentIntentId, limit: '1' })
    params.append('expand[]', 'data.total_details.breakdown')
    const body = await this.get('/checkout/sessions', params, 'checkout_sessions', CHECKOUT_CALLS)
    const { data } = parseProviderResponse<{ data: StripeCheckoutSession[] }>('Stripe', 'checkout_sessions', ListOf(CheckoutSessionSchema), body)
    return data[0] ?? null
  }

  /** The charges a payment intent created (the ch_ ids the balance transactions point to). */
  listChargesOfPaymentIntent(paymentIntentId: string): Promise<StripeCharge[]> {
    return this.listAll('/charges', 'charges', ChargeSchema, new URLSearchParams({ payment_intent: paymentIntentId }), INVOICE_CALLS)
  }

  private async listAll<T extends z.ZodType<{ id: string }>>(
    path: string,
    operation: string,
    item: T,
    filters: URLSearchParams,
    options: GetOptions,
  ): Promise<Array<z.infer<T>>> {
    const pageSchema = ListOf(item)
    const all: Array<z.infer<T>> = []
    let startingAfter: string | undefined
    for (let page = 0; page < MAX_PAGES; page++) {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE) })
      for (const [key, value] of filters) params.set(key, value)
      if (startingAfter) params.set('starting_after', startingAfter)
      const body = await this.get(path, params, operation, options)
      const { data, has_more } = parseProviderResponse<{ data: Array<z.infer<T>>; has_more: boolean }>('Stripe', operation, pageSchema, body)
      all.push(...data)
      if (!has_more || data.length === 0) return all
      startingAfter = data[data.length - 1].id
    }
    throw new ExternalServiceError(options.tooMany ?? 'Stripe renvoie plus de 100 000 éléments pour cette lecture : choisissez une date de début plus récente, puis réessayez.')
  }
}
