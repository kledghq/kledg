/**
 * Payment terms and due dates of the aged balance (balance âgée). Pure
 * module (only the pure day helpers of lib/utils/date.ts): the settings
 * form, the reports and their tests share it.
 *
 * Code de commerce art. L441-10, I (version in force 2027-01-01,
 * LEGIARTI000054567689, caps unchanged):
 * - al. 1: unless agreed otherwise, payment is due on the thirtieth day
 *   after the goods are received or the service performed: the default
 *   here is 30 days after the invoice date (Kledg knows the invoice, its
 *   entry date, not the delivery);
 * - al. 2 and 3: the agreed term "ne peut dépasser soixante jours après la
 *   date d'émission de la facture", or "quarante-cinq jours fin de mois"
 *   when expressly agreed.
 *
 * Those caps are the general rule, not an absolute limit: other terms are
 * legal (sector caps of L441-11 II, some longer, such as 74 days net for
 * jewellery, 95 days for toys or 110 days end of month for agricultural
 * equipment; 90 days for goods bought free of VAT to be exported, L441-12;
 * public buyers under the Code de la commande publique; contracts under a
 * foreign law). Kledg records the terms agreed, up to a year
 * (MAX_TERMS_DAYS, a bound on typing errors), and warns above the general
 * caps with the possible reasons (paymentTermsWarnings).
 *
 * "45 jours fin de mois": the DGCCRF admits two ways to count it; Kledg
 * adds the days to the invoice date then takes the end of that month
 * (10 January + 45 days = 24 February, due 28 February), the shorter one,
 * for the due date it computes; the warning on a due date typed by hand
 * accepts the longer reading too (lib/invoices/status.ts, maxDueDate).
 */

import { addIsoDays, lastDayOfMonth } from '@/lib/utils/date'

export interface PaymentTerms {
  /** Days after the invoice date. */
  days: number
  /** Then the end of the month reached ("fin de mois"). */
  endOfMonth: boolean
}

/** L441-10, I, al. 1: 30 days when nothing else is agreed. */
export const DEFAULT_PAYMENT_TERMS: PaymentTerms = { days: 30, endOfMonth: false }
/** L441-10, I, al. 2: at most 60 days from the invoice date, the general rule. */
export const MAX_PAYMENT_DAYS = 60
/** L441-10, I, al. 3: or at most 45 days end of month, when agreed. */
export const MAX_END_OF_MONTH_DAYS = 45
/** Longest term Kledg records (a bound on typing errors, not a legal cap); also the database check. */
export const MAX_TERMS_DAYS = 365

const LEGAL_SOURCE = 'Code de commerce, art. L441-10'

/** Why the derogations may apply, in French: said with every warning above the general caps. */
export const PAYMENT_TERMS_DEROGATIONS =
  'un délai plus long n’est possible que dans les cas prévus par la loi\u00a0: délais propres à certains secteurs (Code de commerce, art. L441-11), 90 jours pour des biens achetés en franchise de TVA en vue de leur exportation (art. L441-12), contrat soumis à une loi étrangère'

/** Why terms cannot be saved (French), empty when they can. */
export function paymentTermsErrors(terms: PaymentTerms): string[] {
  if (!Number.isInteger(terms.days) || terms.days < 0) return ['Le délai de paiement est un nombre entier de jours, 0 ou plus.']
  if (terms.days > MAX_TERMS_DAYS) return [`Le délai de paiement ne peut dépasser ${MAX_TERMS_DAYS} jours.`]
  return []
}

/** Whether terms exceed the general caps of L441-10 (60 days, or 45 days end of month). */
export function exceedsGeneralCap(terms: PaymentTerms): boolean {
  return terms.days > (terms.endOfMonth ? MAX_END_OF_MONTH_DAYS : MAX_PAYMENT_DAYS)
}

/** Warnings on terms that can be saved (French), empty within the general caps of L441-10. */
export function paymentTermsWarnings(terms: PaymentTerms): string[] {
  if (paymentTermsErrors(terms).length > 0 || !exceedsGeneralCap(terms)) return []
  const cap = terms.endOfMonth ? `${MAX_END_OF_MONTH_DAYS} jours fin de mois` : `${MAX_PAYMENT_DAYS} jours après la date de la facture`
  return [`Ce délai dépasse le délai général de ${cap} (${LEGAL_SOURCE})\u00a0: ${PAYMENT_TERMS_DEROGATIONS}.`]
}

/** The terms as Kledg computes with them: whole days from 0 to MAX_TERMS_DAYS (a value typed by an assistant, or stored before a check). */
export function capPaymentTerms(terms: PaymentTerms): PaymentTerms {
  const days = Number.isFinite(terms.days) ? Math.max(0, Math.floor(terms.days)) : DEFAULT_PAYMENT_TERMS.days
  return { days: Math.min(days, MAX_TERMS_DAYS), endOfMonth: terms.endOfMonth }
}

/** "30 jours", "45 jours fin de mois". */
export function describePaymentTerms(terms: PaymentTerms): string {
  const capped = capPaymentTerms(terms)
  return `${capped.days} jour${capped.days > 1 ? 's' : ''}${capped.endOfMonth ? ' fin de mois' : ''}`
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/

function parts(iso: string): [number, number, number] {
  const m = ISO.exec(iso)
  if (!m) throw new RangeError(`Invalid ISO date: ${iso}`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

/** Due date (yyyy-mm-dd) of an invoice dated `invoiceDay` under `terms` (the terms agreed, above the general cap included). */
export function dueDateOf(invoiceDay: string, terms: PaymentTerms): string {
  const { days, endOfMonth } = capPaymentTerms(terms)
  parts(invoiceDay) // RangeError for a day that is not yyyy-mm-dd
  const due = addIsoDays(invoiceDay, days)
  if (!endOfMonth) return due
  const [y, m] = parts(due)
  return `${due.slice(0, 7)}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}`
}

/** Days from `from` to `to` (yyyy-mm-dd): positive when `to` is later. */
export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = parts(from)
  const [ty, tm, td] = parts(to)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000)
}
