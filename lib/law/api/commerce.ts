/** Commercial law: payment terms between professionals. */

import { art, day, type Dated, type LawSource } from './common'
import * as Payment from '../generated/Commerce_delais_paiement'

// Payment terms between professionals (Code de commerce art. L441-10, I)

export interface PaymentDueDateInput {
  /** Issue day of the invoice, the day the law is read on. */
  asOf: string
  /** Periodic invoice (CGI 289, I, 3 until 2026; CIBS L216-34 from 2027): 45 days; default false. */
  periodic?: boolean
}

export interface PaymentDueDate {
  /** The latest due date of the general rule (yyyy-mm-dd). */
  maxDueDate: string
  /** 60 days after the invoice. */
  sixtyDays: string
  /** 45 days, then the end of that month (one reading of "45 jours fin de mois" the DGCCRF admits). */
  fortyFiveDaysThenEndOfMonth: string
  /** End of the month of the invoice, then 45 days (the other reading). */
  endOfMonthThenFortyFiveDays: string
}

const PAYMENT_SOURCES: Record<Exclude<Payment.Texte['tag'], 'AucunTexte'>, LawSource[]> = {
  Ccom2019: [art('Code de commerce, art. L441-10, I (version 2019-2026)', 'LEGIARTI000038414392')],
  Ccom2027: [art('Code de commerce, art. L441-10, I', 'LEGIARTI000054567689')],
}

/**
 * Latest due date an invoice issued on `asOf` may carry under the general
 * rule of L441-10 (60 days, or 45 days end of month under either reading).
 * Longer terms are legal in the cases of L441-11 and L441-12: a warning,
 * never a refusal.
 */
export function maxPaymentDueDate(input: PaymentDueDateInput): Dated<PaymentDueDate> {
  const asOf = day(input.asOf)
  const { texte } = Payment.texteApplicable({ dateAppreciationIn: asOf })
  if (texte.tag === 'AucunTexte') return { applicable: false, asOf: input.asOf }
  const r = Payment.delaiMaximalPaiement({ dateAppreciationIn: asOf, facturePeriodiqueIn: input.periodic ?? false })
  return {
    applicable: true,
    asOf: input.asOf,
    version: texte.tag,
    sources: PAYMENT_SOURCES[texte.tag],
    maxDueDate: r.echeanceMaximale.toString(),
    sixtyDays: r.soixanteJours.toString(),
    fortyFiveDaysThenEndOfMonth: r.quaranteCinqJoursPuisFinDeMois.toString(),
    endOfMonthThenFortyFiveDays: r.finDeMoisPuisQuaranteCinqJours.toString(),
  }
}
