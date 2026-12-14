/**
 * Late payments between businesses (docs/retards-de-paiement.md), as plain
 * values: the penalties and the fixed recovery indemnity a customer owes
 * when it pays a sales invoice after its due date (C. com. L441-10, II;
 * D441-5), and the delay of a supplier invoice the company paid late or
 * still owes (L441-10, I; L441-16).
 *
 * The penalties run from the day after the due date (II: "exigibles le jour
 * suivant la date de règlement figurant sur la facture") to the payment day,
 * without any reminder, on what is left unpaid each day (all taxes
 * included: the price the customer owes), as simple interest at the annual
 * rate of each semester over a year of 365 days, rounded to the cent per
 * period. The rate is latePenaltyRate (law-missing.ts): the conditions of
 * sale, at least three times the legal interest rate, else the ECB rate plus
 * 10 points. The indemnity is latePaymentMentions of @kledg/law (D441-5,
 * 40 €), due once per invoice paid late. Neither bears VAT (no consideration
 * for a service).
 *
 * Pure: no database, no clock.
 */

import { latePaymentMentions } from '@kledg/law'
import { addIsoDays } from '@/lib/utils/date'
import { daysBetween } from '@/lib/reports/third-parties/payment-terms'
import { latePenaltyRate, semesterOf, type LatePenaltyRate } from './law-missing'

export interface PaymentOn {
  /** Day of the payment (the date of its entry). */
  date: string
  cents: number
}

export interface PenaltyPeriod {
  from: string
  /** Last day of the period, included. */
  to: string
  days: number
  /** What was left unpaid during the period, all taxes included. */
  outstandingCents: number
  rateBp: number | null
  basis: LatePenaltyRate['basis']
  /** Null when Kledg does not hold the rate of the semester. */
  penaltyCents: number | null
}

export interface LatePenalties {
  /** Days from the due date to the payment of the whole (or to `asOf` when still unpaid). */
  daysLate: number
  /** Day the whole was paid, null while something is left. */
  paidOn: string | null
  /** Left unpaid on `asOf`. */
  outstandingCents: number
  periods: PenaltyPeriod[]
  /** Sum of the penalties of the periods whose rate is known. */
  penaltyCents: number
  /** False when a period has no known rate: the total is then a minimum. */
  complete: boolean
  /** Fixed recovery indemnity (D441-5), 0 when not late; null when the law holds no version on the due date. */
  indemnityCents: number | null
}

const sumBefore = (payments: readonly PaymentOn[], day: string) => payments.filter((p) => p.date < day).reduce((s, p) => s + p.cents, 0)

/**
 * The penalties and the indemnity of one invoice of `amountCents` (all
 * taxes included) due on `dueDate`, paid by `payments`, read on `asOf`.
 * `agreedRateBp`: the rate of the conditions of sale, null for the legal one.
 */
export function latePenalties(input: { amountCents: number; dueDate: string; payments: readonly PaymentOn[]; asOf: string; agreedRateBp: number | null }): LatePenalties {
  const payments = [...input.payments].sort((a, b) => a.date.localeCompare(b.date))
  // The day the whole is paid: the first payment after which nothing is left
  let paid = 0
  let paidOn: string | null = null
  for (const p of payments) {
    paid += p.cents
    if (paid >= input.amountCents) {
      paidOn = p.date
      break
    }
  }
  const outstandingCents = Math.max(0, input.amountCents - sumBefore(payments, addIsoDays(input.asOf, 1)))
  const lastDay = paidOn ?? input.asOf
  const periods: PenaltyPeriod[] = []
  let day = addIsoDays(input.dueDate, 1)
  while (day <= lastDay) {
    // Outstanding on `day`: a payment made on a day counts from the next one (the delay runs to the payment day)
    const outstanding = Math.max(0, input.amountCents - sumBefore(payments, day))
    const rate = latePenaltyRate({ day, agreedRateBp: input.agreedRateBp })
    const last = periods.at(-1)
    if (last && last.outstandingCents === outstanding && semesterOf(last.to) === semesterOf(day) && last.to === addIsoDays(day, -1)) {
      last.to = day
      last.days += 1
    } else if (outstanding > 0) {
      periods.push({ from: day, to: day, days: 1, outstandingCents: outstanding, rateBp: rate.rateBp, basis: rate.basis, penaltyCents: null })
    }
    day = addIsoDays(day, 1)
  }
  for (const p of periods) p.penaltyCents = p.rateBp === null ? null : Math.round((p.outstandingCents * p.rateBp * p.days) / (10_000 * 365))
  const daysLate = Math.max(0, daysBetween(input.dueDate, lastDay))
  const mentions = latePaymentMentions({ asOf: input.dueDate, professionalPurchase: true })
  return {
    daysLate,
    paidOn,
    outstandingCents,
    periods,
    penaltyCents: periods.reduce((s, p) => s + (p.penaltyCents ?? 0), 0),
    complete: periods.every((p) => p.penaltyCents !== null),
    indemnityCents: !mentions.applicable ? null : daysLate > 0 ? mentions.recoveryIndemnityCents : 0,
  }
}

/** A customer is a business (the penalties and the indemnity of L441-10, II apply) when Kledg holds its SIREN or VAT number. */
export const isProfessionalTiers = (tiers: { siren: string | null; vatNumber: string | null }) => Boolean(tiers.siren || tiers.vatNumber)

/** "12,15 %" from basis points. */
export function formatRateBp(bp: number): string {
  return `${(bp / 100).toFixed(2).replace('.', ',')} %`
}
