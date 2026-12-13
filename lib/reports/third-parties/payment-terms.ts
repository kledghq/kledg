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
 *
 * Shorter sector caps, Code de commerce art. L441-11, II, 1° to 3° and 5°
 * (wording in force since 2021-11-01; LEGIARTI000048639492 from 2024-01-01,
 * LEGIARTI000053151438 from 2027-01-01, same terms): 30 days after the
 * delivery for perishable food (30 days after the end of the décade of
 * delivery for a periodic invoice), 20 days after the delivery for
 * livestock and fresh meat, 30 days after the end of the month of delivery
 * for spirits, 30 days after the invoice date for road haulage, vehicle
 * hire and freight intermediaries. Kledg does not record the sector of a
 * company or of a third party: sectorMaxDueDate computes the cap for a
 * sector given, and shorterSectorCapsNotice names, next to the terms typed,
 * the sectors whose cap those terms can exceed. This module is imported by
 * client components, so it does not import @kledg/law: the tests compare
 * the caps with the Catala rule (`sectorPaymentDueDate`).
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

/** Sectors of L441-11, II whose cap is shorter than the general rule (1°, 2°, 3°, 5°); names of `PAYMENT_SECTORS` in @kledg/law. */
export const SHORTER_CAP_SECTORS = ['perishableFood', 'livestockAndFreshMeat', 'spirits', 'transport'] as const
export type ShorterCapSector = (typeof SHORTER_CAP_SECTORS)[number]

/** First day the wording computed here applies to (invoice date): before it, 1° counted from the end of the décade of delivery in every case. */
export const SECTOR_CAPS_FROM = '2021-11-01'

/** The cap of each sector, in French, as said in the notice. */
export const SHORTER_CAP_LABELS: Record<ShorterCapSector, string> = {
  livestockAndFreshMeat: '20 jours après la livraison pour le bétail sur pied et les viandes fraîches',
  perishableFood: '30 jours après la livraison pour les produits alimentaires périssables',
  spirits: '30 jours après la fin du mois de livraison pour les alcools',
  transport: '30 jours après la date de la facture pour le transport routier de marchandises, la location de véhicules et les intermédiaires de transport',
}

const endOfMonthOf = (day: string): string => {
  const [y, m] = parts(day)
  return `${day.slice(0, 7)}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}`
}

/** A month has three décades: they end on the 10th, the 20th and the last day. */
const endOfDecadeOf = (day: string): string => {
  const d = parts(day)[2]
  return d <= 10 ? `${day.slice(0, 7)}-10` : d <= 20 ? `${day.slice(0, 7)}-20` : endOfMonthOf(day)
}

/**
 * Latest due date an invoice may carry in a sector of L441-11, II with a
 * shorter cap, for an invoice dated `invoiceDay` from 2021-11-01 (null
 * before). `deliveryDay` defaults to the invoice day; `periodic` is the
 * periodic invoice of 1° b (perishable food only).
 */
export function sectorMaxDueDate(
  sector: ShorterCapSector,
  invoiceDay: string,
  options: { deliveryDay?: string; periodic?: boolean } = {}
): string | null {
  parts(invoiceDay)
  if (invoiceDay < SECTOR_CAPS_FROM) return null
  const delivery = options.deliveryDay ?? invoiceDay
  switch (sector) {
    case 'perishableFood':
      return addIsoDays(options.periodic ? endOfDecadeOf(delivery) : delivery, 30)
    case 'livestockAndFreshMeat':
      return addIsoDays(delivery, 20)
    case 'spirits':
      return addIsoDays(endOfMonthOf(delivery), 30)
    case 'transport':
      return addIsoDays(invoiceDay, 30)
  }
}

/** Every day of a leap year and of the next one: the invoice days the terms are tried on. */
const SAMPLE_DAYS: string[] = Array.from({ length: 731 }, (_, i) => addIsoDays('2024-01-01', i))

/**
 * Sectors of L441-11, II whose shorter cap these terms can exceed: for at
 * least one invoice day, the due date falls after the cap even when the
 * goods are delivered on the invoice day (a delivery before the invoice
 * only shortens what is left).
 */
export function sectorsWithShorterCap(terms: PaymentTerms): ShorterCapSector[] {
  if (paymentTermsErrors(terms).length > 0) return []
  return (['livestockAndFreshMeat', 'perishableFood', 'spirits', 'transport'] as const).filter((sector) =>
    SAMPLE_DAYS.some((day) => dueDateOf(day, terms) > (sectorMaxDueDate(sector, day) ?? '9999-12-31'))
  )
}

/** The shorter sector caps these terms can exceed, in French; null when they exceed none. */
export function shorterSectorCapsNotice(terms: PaymentTerms): string | null {
  const sectors = sectorsWithShorterCap(terms)
  if (sectors.length === 0) return null
  return `Délais plus courts imposés à certains secteurs, que ce délai peut dépasser (Code de commerce, art. L441-11, II)\u00a0: ${sectors.map((s) => SHORTER_CAP_LABELS[s]).join('\u00a0; ')}.`
}

