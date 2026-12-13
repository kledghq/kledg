/**
 * VAT articles that move on 1 January 2027 from the code général des
 * impôts to the code des impositions sur les biens et services (ordonnance
 * n° 2025-1247 du 17 décembre 2025, art. 9 and 49): one place holds each
 * pair, so a note cites the text in force on the day of the operation
 * (vatCitation) and a text without a day names both (vatCitationBoth).
 * Pure module without imports (the forms and the rules library use it);
 * the pairs are compared with the sources of @kledg/law in the tests.
 *
 * CGI art. 269, 2, c (VAT of services due on receipt of the price) is not
 * here: its first paragraph stays in force after 2027 (same ordonnance,
 * art. 15), next to CIBS art. L214-6.
 */

/** First day of the CIBS articles on VAT. */
export const CIBS_VAT_FROM = '2027-01-01'

export const VAT_CITATIONS = {
  /** A service between taxable persons is taxed where the customer is established. */
  servicePlace: { cgi: 'CGI art. 259, 1°', cibs: 'CIBS art. L211-92' },
  /** The customer owes the VAT of a supplier not established in France. */
  customerLiable: { cgi: 'CGI art. 283, 2', cibs: 'CIBS art. L215-5' },
  /** When the VAT the customer owes on such a service is due: its performance, or an advance payment. */
  reverseChargedServiceDue: { cgi: 'CGI art. 269, 2, b bis', cibs: 'CIBS art. L214-7' },
  /** VAT of a supply of goods: due on delivery, and on advance payments. */
  goodsDue: { cgi: 'CGI art. 269, 2, a', cibs: 'CIBS art. L214-2' },
  /** VAT of an intra-Community acquisition: due on the 15th of the next month, or on the invoice. */
  intraEuAcquisitionDue: { cgi: 'CGI art. 269, 2, d', cibs: 'CIBS art. L214-3' },
  /** The right to deduct arises when the tax is due at the supplier (from 2027: and is due once the invoice is held, L224-2). */
  deductionBirth: { cgi: 'CGI art. 271, I, 2', cibs: 'CIBS art. L222-2 et L224-2' },
  /** VAT of a cancelled sale taken back. */
  cancelledSale: { cgi: 'CGI art. 272, 1', cibs: 'CIBS art. L214-12' },
  /** VAT of an irrecoverable receivable taken back. */
  irrecoverableReceivable: { cgi: 'CGI art. 272, 1', cibs: 'CIBS art. L214-14' },
  /** The 10 000 EUR threshold of sales to consumers of other member states. */
  distanceSalesThreshold: { cgi: 'CGI art. 258 A et 259 D', cibs: 'CIBS art. L232-16 et L232-18' },
  /** Press publications at 2,1 % (1,05 % in Guadeloupe, Martinique and La Réunion). */
  pressRate: { cgi: 'CGI art. 298 septies', cibs: 'CIBS art. L213-212' },
} as const

export type VatCitationKey = keyof typeof VAT_CITATIONS

/** The article in force on a day (yyyy-mm-dd), in French. */
export function vatCitation(key: VatCitationKey, day: string): string {
  return day >= CIBS_VAT_FROM ? VAT_CITATIONS[key].cibs : VAT_CITATIONS[key].cgi
}

/** Both articles, for a text that is not about one day: "CGI art. 283, 2 jusqu’au 31 décembre 2026, CIBS art. L215-5 ensuite". */
export function vatCitationBoth(key: VatCitationKey): string {
  return `${VAT_CITATIONS[key].cgi} jusqu’au 31 décembre 2026, ${VAT_CITATIONS[key].cibs} ensuite`
}
