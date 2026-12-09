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
 * A Stripe credit note (381) keeps the ids of the refunds that paid it back
 * (re_..., debits of the Stripe account): each is booked the same way on
 * the other sides (customer account debit, Stripe account credit) and
 * recorded on the credit note once validated.
 *
 * A charge already reconciled with another entry (a rule that booked it as
 * a sale before the invoice was imported) is reported, never booked a
 * second time: the user or the accountant chooses which entry stays.
 */

import { prisma } from '@/lib/prisma'
import { AccountingError, ConflictError } from '@/lib/accounting/errors'
import { logger } from '@/lib/logger'
import { EURO_ACCOUNT_TRANSACTION_WHERE, POSTABLE_TRANSACTION_WHERE } from '@/lib/banking/postable'
import { createEntryAndReconcile } from '@/lib/reconciliation/service'
import { invoicePaymentEntry, invoiceToPay, type InvoiceToPay } from '@/lib/simple/invoice-receipts.service'
import { recordInvoicePayment } from './invoice-payments.service'
import { parseCents, toCents } from '@/lib/utils/money'

/** Operation type of a Stripe charge line (lib/banking/providers/stripe/map.ts). */
export const STRIPE_CHARGE_OPERATION = 'stripe.charge'
/** Operation types of a Stripe refund line (lib/banking/providers/stripe/map.ts). */
export const STRIPE_REFUND_OPERATIONS = ['stripe.refund', 'stripe.payment_refund']

const CUSTOMER_CREDIT_LINE = { account: { code: { startsWith: '41' } }, credit: { gt: 0 } } as const
const CUSTOMER_DEBIT_LINE = { account: { code: { startsWith: '41' } }, debit: { gt: 0 } } as const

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
    select: { id: true, number: true, entryId: true, externalPaymentRefs: true, typeCode: true },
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
      reference: { in: [...byCharge.keys()] },
      OR: [
        { operationType: STRIPE_CHARGE_OPERATION, side: 'credit' },
        { operationType: { in: STRIPE_REFUND_OPERATIONS }, side: 'debit' },
      ],
      AND: [POSTABLE_TRANSACTION_WHERE, EURO_ACCOUNT_TRANSACTION_WHERE],
    },
    select: { id: true, date: true, amount: true, label: true, reference: true, bankAccountId: true, reconciled: true, reconciledWith: true, side: true },
    orderBy: { date: 'asc' },
  })

  for (const transaction of transactions) {
    const chargeId = transaction.reference as string
    const invoice = byCharge.get(chargeId)!
    const refund = invoice.typeCode === '381'
    // A charge pays an invoice, a refund pays back a credit note: anything else is not theirs
    if (refund !== (transaction.side === 'debit')) continue
    if (transaction.reconciled) {
      // Already the invoice's payment (a previous run) or booked another way: report the latter only.
      const ours = transaction.reconciledWith
        ? await prisma.entryLine.count({ where: { accountingEntryId: transaction.reconciledWith, ...(refund ? CUSTOMER_DEBIT_LINE : CUSTOMER_CREDIT_LINE) } })
        : 0
      if (ours === 0) result.alreadyBooked.push({ invoiceNumber: invoice.number ?? '', chargeId })
      continue
    }
    if (!invoice.entryId) continue // Booked once the invoice is posted (next refresh or import).
    try {
      const amountCents = Math.abs(toCents(transaction.amount) ?? 0)
      const toPay = refund ? await creditNoteToRefund(companyId, invoice.id, amountCents) : await invoiceToPay(companyId, invoice.id, amountCents)
      const description = refund ? `Remboursement Stripe, avoir n° ${toPay.number}` : `Paiement Stripe, facture n° ${toPay.number}`
      const entry = await invoicePaymentEntry(
        companyId,
        { date: transaction.date, bankAccountId: transaction.bankAccountId, amountCents },
        toPay,
        description,
        refund ? 'debit' : 'credit',
      )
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
      sourceBankTransaction: { operationType: { in: [STRIPE_CHARGE_OPERATION, ...STRIPE_REFUND_OPERATIONS] }, reference: { not: null } },
    },
    select: {
      id: true,
      sourceBankTransaction: { select: { reference: true, side: true } },
      lines: {
        where: { OR: [CUSTOMER_CREDIT_LINE, CUSTOMER_DEBIT_LINE], invoicePayments: { none: {} } },
        select: { id: true, debit: true },
      },
    },
  })
  // The customer line on the opposite side of the bank's: credit for a charge, debit for a refund
  for (const entry of entries) {
    const refund = entry.sourceBankTransaction?.side === 'debit'
    entry.lines = entry.lines.filter((l) => ((parseCents(l.debit) ?? 0) > 0) === refund)
  }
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

/**
 * A posted Stripe credit note that a refund of `amountCents` pays back, as
 * invoicePaymentEntry needs it: its customer line (a credit), at most what
 * is left to refund.
 */
async function creditNoteToRefund(companyId: string, invoiceId: string, amountCents: number): Promise<InvoiceToPay> {
  const note = await prisma.invoice.findFirstOrThrow({
    where: { id: invoiceId, companyId },
    select: {
      id: true,
      number: true,
      totalInclTax: true,
      tiers: { select: { name: true, auxiliaryAccountNumber: true } },
      entry: { select: { lines: { where: CUSTOMER_CREDIT_LINE, select: { auxiliaryAccountNumber: true, letteringCode: true, account: { select: { code: true } } } } } },
      payments: { select: { amount: true } },
    },
  })
  const line = note.entry?.lines.find((l) => l.auxiliaryAccountNumber === note.tiers.auxiliaryAccountNumber)
  if (!line) throw new ConflictError(`L’écriture de l’avoir n° ${note.number} n’a plus de ligne client\u00a0: vérifiez-la dans Écritures.`)
  const remainingCents = (parseCents(note.totalInclTax) ?? 0) - note.payments.reduce((t, p) => t + (parseCents(p.amount) ?? 0), 0)
  if (line.letteringCode || remainingCents <= 0) throw new ConflictError(`L’avoir n° ${note.number} est déjà remboursé.`)
  if (amountCents > remainingCents) throw new ConflictError(`Ce remboursement dépasse ce qui reste à rembourser sur l’avoir n° ${note.number}.`)
  return {
    id: note.id,
    number: note.number ?? '',
    customerName: note.tiers.name,
    customerAccountCode: line.account.code,
    auxiliaryAccountNumber: note.tiers.auxiliaryAccountNumber,
    remainingCents,
  }
}
