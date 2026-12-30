/**
 * Status and due date of an invoice, on plain values. Pure module (pure
 * imports only): the lists, the detail page and the services share it.
 *
 * Status is derived, never stored:
 * - brouillon: no entry yet (or its draft entry was deleted);
 * - comptabilisée: posted, nothing paid;
 * - payée partiellement: bank payments recorded on it cover part of it. Kledg
 *   has no partial lettering (docs/lettrage-et-tiers.md), so a part payment
 *   stays unlettered and the paid amount comes from the payments recorded;
 * - payée: its tiers line is lettered (with its payments, or by hand in
 *   Lettrage), or the payments recorded cover it (lettering then follows as
 *   soon as both entries are validated in the same fiscal year);
 * - passée en perte: what was left unpaid of a sale was written off as an
 *   irrecoverable receivable (write-off-invoice.service.ts). Nothing is
 *   left to collect; the invoice was not paid.
 */

import { formatIsoDateFr } from '@/lib/utils/date'
import * as Ccom_l441_10 from '@kledg/law/Ccom_l441_10'
import { date, isoDate, textInForce } from '@kledg/law/valeurs'
import { dueDateOf, generalCapDays, isLegalDefaultTerms, legalDefaultDueDate, paymentTermsDerogations, type PaymentTerms } from '@/lib/reports/third-parties/payment-terms'

export type InvoiceStatus = 'draft' | 'posted' | 'partially_paid' | 'paid' | 'written_off'

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: 'Brouillon',
  posted: 'Comptabilisée',
  partially_paid: 'Payée partiellement',
  paid: 'Payée',
  written_off: 'Passée en perte',
}

export const INVOICE_STATUS_TONES: Record<InvoiceStatus, 'neutral' | 'info' | 'warning' | 'success'> = {
  draft: 'neutral',
  posted: 'info',
  partially_paid: 'warning',
  paid: 'success',
  written_off: 'neutral',
}

export interface StatusInput {
  posted: boolean
  totalInclTaxCents: number
  /** Sum of the payments recorded on the invoice. */
  paidCents: number
  /** The tiers line of its entry carries a lettering code. */
  lettered: boolean
  /** Part of the invoice written off as an irrecoverable receivable. Absent: none. */
  writtenOffCents?: number
}

export function invoiceStatus(input: StatusInput): InvoiceStatus {
  if (!input.posted) return 'draft'
  const writtenOff = input.writtenOffCents ?? 0
  if (writtenOff > 0) return 'written_off'
  if (input.lettered || (input.totalInclTaxCents > 0 && input.paidCents >= input.totalInclTaxCents)) return 'paid'
  if (input.paidCents > 0) return 'partially_paid'
  return 'posted'
}

/** Amount still due, in cents (0 once lettered): the total less the payments and what was written off. */
export function remainingCents(input: Pick<StatusInput, 'totalInclTaxCents' | 'paidCents' | 'lettered' | 'writtenOffCents'>): number {
  if (input.lettered) return 0
  return Math.max(0, input.totalInclTaxCents - input.paidCents - (input.writtenOffCents ?? 0))
}

/**
 * Latest due date of the general rule for an invoice dated `issueDay`
 * (Code de commerce art. L441-10, I, al. 2 and 3): 60 days after the
 * invoice, or 45 days end of month when expressly agreed, under either
 * reading the DGCCRF admits. Computed by Ccom_l441_10.delaiMaximalPaiement
 * of @kledg/law, with the version of the article in force on the issue day;
 * null before the first version it holds (2019-04-26).
 */
export function maxDueDate(issueDay: string): string | null {
  if (!textInForce(Ccom_l441_10, issueDay)) return null
  return isoDate(Ccom_l441_10.delaiMaximalPaiement({ dateAppreciationIn: date(issueDay), facturePeriodiqueIn: false }).echeanceMaximale)
}

/**
 * Warning (French) on a due date beyond the general rule of L441-10: not a
 * refusal, since longer terms are legal in the cases the law provides
 * (L441-11 sector caps, L441-12 exports, contracts under a foreign law).
 * Null within the general rule, and when no version of the rule applies.
 */
export function dueDateWarning(issueDay: string, dueDay: string): string | null {
  const cap = maxDueDate(issueDay)
  if (cap === null || dueDay <= cap) return null
  const caps = generalCapDays()
  return `L’échéance du ${formatIsoDateFr(dueDay)} dépasse le délai général de paiement (${caps.days} jours après la facture ou ${caps.endOfMonthDays} jours fin de mois, soit le ${formatIsoDateFr(cap)} au plus tard, Code de commerce art. L441-10)\u00a0: ${paymentTermsDerogations(issueDay)}.`
}

/**
 * Due date from the terms of the tiers, else those of the company. Terms
 * equal to the default of L441-10, I, al. 1 are read as nothing agreed:
 * 30 days after the delivery when the invoice gives it (`deliveredOn`),
 * after the invoice otherwise (Ccom_l441_10.delaiDeReglement of @kledg/law,
 * through legalDefaultDueDate).
 */
export function defaultDueDate(issueDay: string, terms: PaymentTerms, deliveredOn: string | null = null): string {
  if (deliveredOn !== null && isLegalDefaultTerms(terms, issueDay)) {
    const law = legalDefaultDueDate(issueDay, deliveredOn)
    if (law) return law.dueDate
  }
  return dueDateOf(issueDay, terms)
}
