/**
 * Which channel of the reform a sales invoice goes through. Pure.
 *
 * - e-invoice: the seller and the customer are both taxable persons
 *   established in France (CGI art. 289 bis, I): the invoice itself is
 *   issued through the plateformes agréées;
 * - e-reporting: a sale to a non-taxable person (art. 290, I, 2°) or an
 *   international operation (290, I, 1°): only its data is transmitted, by
 *   the seller's platform;
 * - none: an exempt operation of art. 261 to 261 E (290, I, opening words:
 *   its data is not transmitted), when the customer is not a French
 *   business.
 *
 * Kledg tells a business customer by its identifiers: a SIREN, or a VAT
 * number. A customer without either is taken as a consumer: a French
 * business customer recorded without its SIREN is reported in the
 * readiness checks, since the e-invoice needs it (242 nonies A, I, 1°).
 */

export type CustomerKind = 'domestic-business' | 'foreign-business' | 'consumer' | 'foreign-consumer'
export type InvoiceChannel = 'e-invoice' | 'e-reporting' | 'none'

export interface CustomerFacts {
  siren: string | null
  vatNumber: string | null
  /** ISO 3166-1 alpha-2 of the customer's address, null when unknown. */
  country: string | null
}

export function customerKind(customer: CustomerFacts): CustomerKind {
  const vatCountry = customer.vatNumber?.slice(0, 2).toUpperCase() ?? null
  const country = customer.country?.toUpperCase() ?? (customer.siren ? 'FR' : vatCountry)
  const business = customer.siren !== null || customer.vatNumber !== null
  const french = country === null || country === 'FR'
  if (business) return french && (customer.siren !== null || vatCountry === 'FR') ? 'domestic-business' : 'foreign-business'
  return french ? 'consumer' : 'foreign-consumer'
}

export function invoiceChannel(input: { customer: CustomerFacts; allLinesExempt: boolean }): InvoiceChannel {
  const kind = customerKind(input.customer)
  if (kind === 'domestic-business') return 'e-invoice'
  return input.allLinesExempt ? 'none' : 'e-reporting'
}

export const CHANNEL_LABELS: Record<InvoiceChannel, string> = {
  'e-invoice': 'Facture électronique',
  'e-reporting': 'E-reporting',
  none: 'Hors réforme',
}

export const CUSTOMER_KIND_LABELS: Record<CustomerKind, string> = {
  'domestic-business': 'Entreprise établie en France',
  'foreign-business': 'Entreprise établie hors de France',
  consumer: 'Particulier en France',
  'foreign-consumer': 'Particulier hors de France',
}
