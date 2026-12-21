/**
 * Rows of dividend_payments and dividend_distributions as the pure rules
 * read them (lib/dividends/rules.ts): amounts in cents, days as yyyy-mm-dd.
 * The select shapes are shared by the dividends page and the deadline
 * calendar, which read the same rows.
 */

import { calendarDayOf } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { WITHHOLDING_REGIMES, type RecordedPayment, type WithholdingRegime } from './rules'

/** Payments read at most for a company (a few a year for a SASU). */
export const MAX_PAYMENTS = 5_000
/** Distributions read at most for a company. */
export const MAX_DISTRIBUTIONS = 500

export const PAYMENT_SELECT = {
  id: true,
  distributionId: true,
  beneficiaryId: true,
  paidOn: true,
  regime: true,
  incomeTaxRateBp: true,
  gross: true,
  incomeTax: true,
  csg: true,
  crds: true,
  solidarity: true,
  net: true,
  reference: true,
} as const

type Amount = { toString(): string }
export interface PaymentRow {
  id: string
  distributionId: string
  beneficiaryId: string
  paidOn: Date
  regime: string
  incomeTaxRateBp: number
  gross: Amount
  incomeTax: Amount
  csg: Amount
  crds: Amount
  solidarity: Amount
  net: Amount
  reference: string
}

const cents = (value: Amount) => parseCents(value.toString()) ?? 0
const regimeOf = (value: string): WithholdingRegime => ((WITHHOLDING_REGIMES as readonly string[]).includes(value) ? (value as WithholdingRegime) : 'none')

export function paymentOf(row: PaymentRow): RecordedPayment & { reference: string } {
  return {
    id: row.id,
    distributionId: row.distributionId,
    beneficiaryId: row.beneficiaryId,
    paidOn: calendarDayOf(row.paidOn) as string,
    regime: regimeOf(row.regime),
    incomeTaxRateBp: row.incomeTaxRateBp,
    grossCents: cents(row.gross),
    incomeTaxCents: cents(row.incomeTax),
    csgCents: cents(row.csg),
    crdsCents: cents(row.crds),
    solidarityCents: cents(row.solidarity),
    netCents: cents(row.net),
    reference: row.reference,
  }
}
