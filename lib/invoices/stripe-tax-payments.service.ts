/**
 * Stripe payments without invoice booked with the tax Stripe computed (#190
 * part 2): Checkout and Payment Links payments with Stripe Tax (or tax rates
 * on the session), instead of the 20 % the "Paiements reçus sur Stripe" rule
 * assumes.
 *
 * For each Stripe payment line (stripe.charge or stripe.payment credit,
 * reference ch_...) not reconciled, not the payment of an imported Stripe
 * invoice and not read yet:
 * - its charge gives its payment intent, whose Checkout Session gives the
 *   tax by rate (stripe-tax-mapping.ts). What was read stays on the bank
 *   line (BankTransaction.stripeTax), so Stripe is asked once per payment;
 * - with that tax, the entry is drafted and reconciled with the line, before
 *   the rules run (lib/tasks/refresh-company.ts): Stripe account debit, the
 *   sale (class 7) credit, its VAT credit per rate: 44571 for French VAT,
 *   exigible as the payment is the receipt (CGI art. 269, 2, a and c), 44579
 *   for another member state's VAT (one-stop shop, oss.ts), nothing at 0 %
 *   (reverse charge, export, exempt customer);
 * - the sale goes to the class 7 account of the rule the line matches (the
 *   company's choice of 706 or 707), else 706;
 * - without a Checkout Session, or without tax computed by Stripe, the line
 *   is left to the rules as before; a session Kledg cannot take is reported
 *   and left to the rules too.
 *
 * Read-only at Stripe. A key without the Checkout Sessions right stops the
 * run with a French message; the payments stay with the rules.
 */

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { AccountingError, ValidationError } from '@/lib/accounting/errors'
import { BankAuthorizationError } from '@/lib/banking/errors'
import { EURO_ACCOUNT_TRANSACTION_WHERE, POSTABLE_TRANSACTION_WHERE } from '@/lib/banking/postable'
import { journalByCode } from '@/lib/accounting/journal-by-code'
import { resolveBankAccountLedger } from '@/lib/banking/ledger-account'
import { bankAccountMissingMessage, createEntryAndReconcile, fiscalYearPeriods, type GeneratedLine } from '@/lib/reconciliation/service'
import { bankLineOf, checkEntryDate } from '@/lib/reconciliation/validation'
import { loadRootAccount } from '@/lib/accounting/root-account'
import { logger } from '@/lib/logger'
import { stripeIdOf, type StripeClient } from '@/lib/banking/providers/stripe/client'
import { isoDateToUtc, toIsoDateUtc } from '@/lib/utils/date'
import { toCents } from '@/lib/utils/money'
import { formatVatRate } from './amounts'
import { accountByRoot } from './ledger-accounts'
import { openedVatAccountId } from './post-invoice.service'
import { STRIPE_CHARGE_OPERATION } from './stripe-payments.service'
import { checkoutTaxOf, type StoredStripeTax } from './stripe-tax-mapping'

/** At most this many payments read from Stripe per run: the next refresh reads the rest. */
export const STRIPE_TAX_BATCH = 50

export interface StripeTaxPaymentsResult {
  /** Payments read from Stripe in this run. */
  read: number
  /** Payments booked with the tax Stripe computed (draft entries). */
  booked: number
  /** Payments whose session Kledg does not take, left to the rules, with the French reason. */
  refused: Array<{ chargeId: string; reason: string }>
  /** Payments that could not be booked (closed period, missing account...), with the French reason. */
  failed: Array<{ chargeId: string; reason: string }>
  /** Why the run stopped (the key cannot read the Checkout Sessions). */
  stopped?: string
}

const STRIPE_PAYMENT_OPERATIONS = [STRIPE_CHARGE_OPERATION, 'stripe.payment']

/** The class 7 account the company's rule books this payment to, else 706. */
async function salesAccountCodeOf(companyId: string, transactionId: string, matcher: Matcher | null): Promise<string> {
  if (!matcher) return '706'
  const transaction = await prisma.bankTransaction.findUnique({ where: { id: transactionId }, include: { bankAccount: { select: { name: true, iban: true } } } })
  if (!transaction) return '706'
  const { pickRule } = await import('@/lib/transactions/rule-matcher')
  const match = pickRule(matcher(transaction))
  if (!match) return '706'
  const line = await prisma.transactionRuleEntryLine.findFirst({
    where: { ruleId: match.ruleId, rule: { companyId }, accountCode: { startsWith: '7' } },
    orderBy: { order: 'asc' },
    select: { accountCode: true },
  })
  return line?.accountCode ?? '706'
}

type Matcher = Awaited<ReturnType<typeof import('@/lib/transactions/rule-service').loadRuleMatcher>>

interface PaymentLine {
  id: string
  date: Date
  amount: Prisma.Decimal
  label: string | null
  bankAccountId: string
}

/** The draft entry of a payment with the tax Stripe computed. */
async function bookPayment(companyId: string, transaction: PaymentLine, chargeId: string, tax: Extract<StoredStripeTax, { kind: 'ok' }>, salesCode: string) {
  const day = toIsoDateUtc(transaction.date)
  const dateCheck = checkEntryDate(await fiscalYearPeriods(companyId), day)
  if (dateCheck.error !== null) throw new ValidationError(dateCheck.error)
  const fiscalYear = dateCheck.fiscalYear
  const bank = await resolveBankAccountLedger(companyId, fiscalYear.id, transaction.bankAccountId)
  if (!bank) throw new ValidationError(bankAccountMissingMessage(fiscalYear.year))
  const sales = (await loadRootAccount(prisma, companyId, fiscalYear.id, salesCode)) ?? (await accountByRoot(prisma, companyId, fiscalYear, '706', 'Prestations de services', 'ce paiement'))
  const vatAccountId = tax.country
    ? await openedVatAccountId(prisma, companyId, fiscalYear, 'collectedOss')
    : (await accountByRoot(prisma, companyId, fiscalYear, '44571', 'TVA collectée', 'ce paiement')).id
  const journal = await journalByCode(prisma, companyId, 'BQ', { create: { label: 'Banque' } })

  const description = `Paiement Stripe ${chargeId}${transaction.label ? `, ${transaction.label}` : ''}`
  const salesCents = tax.rates.reduce((t, r) => t + r.baseCents, 0)
  const lines: GeneratedLine[] = [
    { accountId: bank.id, ...bankLineOf({ amountCents: tax.totalCents, side: 'credit' }), description },
    { accountId: sales.id, debitCents: 0, creditCents: salesCents, description },
  ]
  for (const rate of tax.rates) {
    if (rate.vatCents === 0) continue
    lines.push({
      accountId: vatAccountId,
      debitCents: 0,
      creditCents: rate.vatCents,
      description: `${description}, TVA ${tax.country ? `${tax.country} ` : ''}${formatVatRate(rate.rateBp)}${tax.country ? ' (guichet unique)' : ''}`,
    })
  }
  await createEntryAndReconcile({ companyId, transactionId: transaction.id, journalId: journal.id, fiscalYearId: fiscalYear.id, date: isoDateToUtc(day), description, reference: chargeId, lines })
}

/**
 * Reads the tax of the Stripe payments without invoice and books those
 * Stripe computed it for. Idempotent: a booked payment is reconciled, a read
 * one keeps what was read. Failures are returned, never thrown, except a
 * stop for a missing Stripe right (returned as `stopped`).
 */
export async function bookStripeTaxPayments(companyId: string, stripe: StripeClient): Promise<StripeTaxPaymentsResult> {
  const result: StripeTaxPaymentsResult = { read: 0, booked: 0, refused: [], failed: [] }
  const invoiceCharges = await prisma.invoice.findMany({
    where: { companyId, source: 'STRIPE', externalPaymentRefs: { isEmpty: false } },
    select: { externalPaymentRefs: true },
  })
  const ofInvoices = new Set(invoiceCharges.flatMap((i) => i.externalPaymentRefs))

  const transactions = await prisma.bankTransaction.findMany({
    where: {
      bankAccount: { bankConnection: { companyId, provider: 'STRIPE' } },
      operationType: { in: STRIPE_PAYMENT_OPERATIONS },
      side: 'credit',
      reconciled: false,
      reference: { startsWith: 'ch_' },
      AND: [POSTABLE_TRANSACTION_WHERE, EURO_ACCOUNT_TRANSACTION_WHERE, { OR: [{ stripeTax: { equals: Prisma.AnyNull } }, { stripeTax: { path: ['kind'], equals: 'ok' } }] }],
    },
    select: { id: true, date: true, amount: true, label: true, reference: true, bankAccountId: true, stripeTax: true },
    orderBy: { date: 'asc' },
  })

  let matcher: Matcher | null = null
  for (const transaction of transactions) {
    const chargeId = transaction.reference as string
    if (ofInvoices.has(chargeId)) continue // The payment of an imported invoice (stripe-payments.service.ts)
    let tax = transaction.stripeTax as StoredStripeTax | null
    if (!tax) {
      if (result.read >= STRIPE_TAX_BATCH) continue
      try {
        const charge = await stripe.getCharge(chargeId)
        const paymentIntent = stripeIdOf(charge.payment_intent)
        const session = paymentIntent ? await stripe.checkoutSessionOfPaymentIntent(paymentIntent) : null
        const paymentCents = Math.abs(toCents(transaction.amount) ?? 0)
        tax = session ? checkoutTaxOf(session, paymentCents) : { kind: 'none', session: null }
      } catch (error) {
        if (error instanceof BankAuthorizationError) {
          result.stopped = error.message
          break
        }
        logger.warn('Could not read the Checkout Session of a Stripe payment', { companyId, chargeId, error })
        continue // Read again at the next refresh
      }
      result.read += 1
      await prisma.bankTransaction.update({ where: { id: transaction.id }, data: { stripeTax: tax as Prisma.InputJsonValue } })
    }
    if (tax.kind === 'refused') result.refused.push({ chargeId, reason: tax.reason })
    if (tax.kind !== 'ok') continue
    try {
      matcher ??= await (await import('@/lib/transactions/rule-service')).loadRuleMatcher(companyId)
      const salesCode = await salesAccountCodeOf(companyId, transaction.id, matcher)
      await bookPayment(companyId, transaction, chargeId, tax, salesCode)
      result.booked += 1
    } catch (error) {
      if (!(error instanceof AccountingError)) throw error
      result.failed.push({ chargeId, reason: error.message })
    }
  }
  if (result.refused.length > 0 || result.failed.length > 0) {
    logger.warn('Some Stripe payments were not booked with their Stripe tax', { companyId, refused: result.refused, failed: result.failed, stopped: result.stopped })
  }
  return result
}
