/**
 * Stripe payments of the invoices imported from Stripe (import-stripe-
 * invoices.service.ts), booked and lettered (#189).
 *
 * A Stripe invoice keeps the ids of the charges that paid it
 * (Invoice.externalPaymentRefs, ch_...). The Stripe connection stores each
 * charge as a credit of the Stripe account whose reference is that id
 * (lib/banking/providers/stripe/map.ts, granularity "payment"). So the
 * payment of an invoice is found by its id, never guessed from an amount:
 *
 * - bookStripeInvoicePayments: each unreconciled charge of a posted Stripe
 *   invoice gets its entry, drafted like a simple mode customer payment
 *   (invoicePaymentEntry): Stripe account debit, customer account credit
 *   with the customer's auxiliary account, in place of the sale (706) a
 *   rule would book. The fee is its own line and stays with the rules.
 * - recordValidatedStripeInvoicePayments: once that entry is validated, the
 *   payment is recorded on the invoice (recordInvoicePayment), which letters
 *   it when the invoice is paid in full (PCG art. 420-1 to 420-3 on the
 *   customer accounts; lettering, art. 911-4).
 *
 * A charge already reconciled with another entry (a rule that booked it as
 * a sale before the invoice was imported) is reported, never booked a
 * second time: the user or the accountant chooses which entry stays.
 */

import { prisma } from '@/lib/prisma'
import { AccountingError } from '@/lib/accounting/errors'
import { logger } from '@/lib/logger'
import { EURO_ACCOUNT_TRANSACTION_WHERE, POSTABLE_TRANSACTION_WHERE } from '@/lib/banking/postable'
import { createEntryAndReconcile } from '@/lib/reconciliation/service'
import { invoicePaymentEntry, invoiceToPay } from '@/lib/simple/invoice-receipts.service'
import { recordInvoicePayment } from './invoice-payments.service'
import { toCents } from '@/lib/utils/money'

/** Operation type of a Stripe charge line (lib/banking/providers/stripe/map.ts). */
export const STRIPE_CHARGE_OPERATION = 'stripe.charge'

const CUSTOMER_CREDIT_LINE = { account: { code: { startsWith: '41' } }, credit: { gt: 0 } } as const

export interface StripePaymentsResult {
  /** Charges booked against their invoice (draft entries). */
  booked: number
  /** Charges of an imported invoice already reconciled with another entry: to check. */
  alreadyBooked: Array<{ invoiceNumber: string; chargeId: string }>
  /** Charges that could not be booked, with the French reason. */
  failed: Array<{ invoiceNumber: string; chargeId: string; reason: string }>
}

/** Posted Stripe invoices of the company, by charge id. */
async function invoicesByCharge(companyId: string, chargeIds?: readonly string[]) {
  const invoices = await prisma.invoice.findMany({
    where: {
      companyId,
      source: 'STRIPE',
      direction: 'SALE',
      ...(chargeIds ? { externalPaymentRefs: { hasSome: [...chargeIds] } } : { externalPaymentRefs: { isEmpty: false } }),
    },
    select: { id: true, number: true, entryId: true, externalPaymentRefs: true },
  })
  const byCharge = new Map<string, (typeof invoices)[number]>()
  for (const invoice of invoices) for (const ref of invoice.externalPaymentRefs) byCharge.set(ref, invoice)
  return byCharge
}

/**
 * Books the Stripe charges of the posted Stripe invoices that no entry
 * covers yet. Idempotent: a booked charge is reconciled, so a second run
 * skips it. Failures are returned, never thrown.
 */
export async function bookStripeInvoicePayments(companyId: string): Promise<StripePaymentsResult> {
  const result: StripePaymentsResult = { booked: 0, alreadyBooked: [], failed: [] }
  const byCharge = await invoicesByCharge(companyId)
  if (byCharge.size === 0) return result

  const transactions = await prisma.bankTransaction.findMany({
    where: {
      bankAccount: { bankConnection: { companyId } },
      operationType: STRIPE_CHARGE_OPERATION,
      side: 'credit',
      reference: { in: [...byCharge.keys()] },
      AND: [POSTABLE_TRANSACTION_WHERE, EURO_ACCOUNT_TRANSACTION_WHERE],
    },
    select: { id: true, date: true, amount: true, label: true, reference: true, bankAccountId: true, reconciled: true, reconciledWith: true },
    orderBy: { date: 'asc' },
  })

  for (const transaction of transactions) {
    const chargeId = transaction.reference as string
    const invoice = byCharge.get(chargeId)!
    if (transaction.reconciled) {
      // Already the invoice's payment (a previous run) or booked another way: report the latter only.
      const ours = transaction.reconciledWith
        ? await prisma.entryLine.count({ where: { accountingEntryId: transaction.reconciledWith, ...CUSTOMER_CREDIT_LINE } })
        : 0
      if (ours === 0) result.alreadyBooked.push({ invoiceNumber: invoice.number ?? '', chargeId })
      continue
    }
    if (!invoice.entryId) continue // Booked once the invoice is posted (next refresh or import).
    try {
      const amountCents = Math.abs(toCents(transaction.amount) ?? 0)
      const toPay = await invoiceToPay(companyId, invoice.id, amountCents)
      const description = `Paiement Stripe, facture n° ${toPay.number}`
      const entry = await invoicePaymentEntry(companyId, { date: transaction.date, bankAccountId: transaction.bankAccountId, amountCents }, toPay, description)
      await createEntryAndReconcile({ companyId, transactionId: transaction.id, reference: chargeId, ...entry })
      result.booked += 1
    } catch (error) {
      if (!(error instanceof AccountingError)) throw error
      result.failed.push({ invoiceNumber: invoice.number ?? '', chargeId, reason: error.message })
    }
  }
  if (result.failed.length > 0) logger.warn('Some Stripe invoice payments could not be booked', { companyId, failed: result.failed })
  return result
}

/**
 * Records on their Stripe invoice the payments booked by
 * bookStripeInvoicePayments whose entry is validated, among `entryIds`.
 * A refusal is logged, never thrown: the entry stays validated and the
 * payment can be recorded from the invoice page.
 */
export async function recordValidatedStripeInvoicePayments(companyId: string, entryIds: readonly string[]): Promise<number> {
  if (entryIds.length === 0) return 0
  const entries = await prisma.accountingEntry.findMany({
    where: {
      companyId,
      id: { in: [...entryIds] },
      status: 'validated',
      sourceBankTransaction: { operationType: STRIPE_CHARGE_OPERATION, reference: { not: null } },
    },
    select: {
      id: true,
      sourceBankTransaction: { select: { reference: true } },
      lines: { where: { ...CUSTOMER_CREDIT_LINE, invoicePayments: { none: {} } }, select: { id: true } },
    },
  })
  const candidates = entries.filter((entry) => entry.lines.length === 1 && entry.sourceBankTransaction?.reference)
  if (candidates.length === 0) return 0
  const byCharge = await invoicesByCharge(
    companyId,
    candidates.map((entry) => entry.sourceBankTransaction!.reference!),
  )
  let recorded = 0
  for (const entry of candidates) {
    const invoice = byCharge.get(entry.sourceBankTransaction!.reference!)
    if (!invoice?.entryId) continue
    try {
      await recordInvoicePayment(companyId, invoice.id, entry.lines[0].id, { source: 'stripe' })
      recorded += 1
    } catch (error) {
      if (!(error instanceof AccountingError)) throw error
      logger.warn('Could not record a Stripe invoice payment', { companyId, entryId: entry.id, invoiceId: invoice.id, error })
    }
  }
  return recorded
}
