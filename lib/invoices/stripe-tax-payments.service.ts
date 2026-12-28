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
 *   and left to the rules too;
 * - a refund (stripe.refund debit, re_...) of a payment booked with its
 *   tax names its charge (GET /v1/refunds/:id): it takes back its share of
 *   each rate (refundTaxOf), the same accounts on the opposite sides, which
 *   reduces the VAT of its own period (CGI art. 272, 1 until 2026-12-31,
 *   CIBS art. L214-12 from 2027-01-01) and, for another
 *   member state, the OSS return of its quarter. The refund of any other
 *   payment stays with the "Remboursements Stripe" rule.
 *
 * - a payout line (granularity "per payout") sums many charges or refunds:
 *   readPayoutTaxes reads each one's tax the same way and keeps them by id
 *   on the line (StoredPayoutTax); stripe-payments.service.ts books the
 *   line once every one is read, each taxed charge with its tax.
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
import { listedAccount, vatAccount } from './law-accounts'
import { openedVatAccountId } from './post-invoice.service'
import { STRIPE_CHARGE_OPERATION } from './stripe-payments.service'
import { checkoutTaxOf, refundTaxOf, type StoredPayoutTax, type StoredStripeTax } from './stripe-tax-mapping'

/** At most this many payments read from Stripe per run: the next refresh reads the rest. */
export const STRIPE_TAX_BATCH = 50

export interface StripeTaxPaymentsResult {
  /** Payments read from Stripe in this run. */
  read: number
  /** Payments booked with the tax Stripe computed (draft entries). */
  booked: number
  /** Refunds of such payments booked (draft entries). */
  refunds: number
  /** Payments whose session Kledg does not take, left to the rules, with the French reason. */
  refused: Array<{ chargeId: string; reason: string }>
  /** Payments that could not be booked (closed period, missing account...), with the French reason. */
  failed: Array<{ chargeId: string; reason: string }>
  /** Why the run stopped (the key cannot read the Checkout Sessions). */
  stopped?: string
}

const STRIPE_PAYMENT_OPERATIONS = [STRIPE_CHARGE_OPERATION, 'stripe.payment']
const STRIPE_REFUND_OPERATIONS = ['stripe.refund', 'stripe.payment_refund']

/** The class 7 account the company's rule books this payment to, else 706. */
async function salesAccountCodeOf(companyId: string, transactionId: string, matcher: Matcher | null): Promise<string> {
  if (!matcher) return DEFAULT_SALES.root
  const transaction = await prisma.bankTransaction.findUnique({ where: { id: transactionId }, include: { bankAccount: { select: { name: true, iban: true } } } })
  if (!transaction) return DEFAULT_SALES.root
  const { pickRule } = await import('@/lib/transactions/rule-matcher')
  const match = pickRule(matcher(transaction))
  if (!match) return DEFAULT_SALES.root
  const line = await prisma.transactionRuleEntryLine.findFirst({
    where: { ruleId: match.ruleId, rule: { companyId }, accountCode: { startsWith: '7' } },
    orderBy: { order: 'asc' },
    select: { accountCode: true },
  })
  return line?.accountCode ?? DEFAULT_SALES.root
}

type Matcher = Awaited<ReturnType<typeof import('@/lib/transactions/rule-service').loadRuleMatcher>>

/** Sales account of a payment with no rule (706 Prestations de services, a subdivision of 70, PCG art. 1214-41) and its collected VAT (44571, vatAccountsFor). */
const DEFAULT_SALES = listedAccount('706')
const COLLECTED_VAT = vatAccount('Collectee')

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
  const sales = (await loadRootAccount(prisma, companyId, fiscalYear.id, salesCode)) ?? (await accountByRoot(prisma, companyId, fiscalYear, DEFAULT_SALES.root, DEFAULT_SALES.label, 'ce paiement'))
  const vatAccountId = tax.country
    ? await openedVatAccountId(prisma, companyId, fiscalYear, 'collectedOss')
    : (await accountByRoot(prisma, companyId, fiscalYear, COLLECTED_VAT.root, COLLECTED_VAT.label, 'ce paiement')).id
  const journal = await journalByCode(prisma, companyId, 'BQ', { create: { label: 'Banque' } })

  const refund = Boolean(tax.refundOf)
  const description = refund
    ? `Remboursement Stripe ${chargeId} du paiement ${tax.refundOf}`
    : `Paiement Stripe ${chargeId}${transaction.label ? `, ${transaction.label}` : ''}`
  const salesCents = tax.rates.reduce((t, r) => t + r.baseCents, 0)
  // A payment credits the sale and its VAT; a refund debits them
  const side = (cents: number) => (refund ? { debitCents: cents, creditCents: 0 } : { debitCents: 0, creditCents: cents })
  const lines: GeneratedLine[] = [
    { accountId: bank.id, ...bankLineOf({ amountCents: tax.totalCents, side: refund ? 'debit' : 'credit' }), description },
    { accountId: sales.id, ...side(salesCents), description },
  ]
  for (const rate of tax.rates) {
    if (rate.vatCents === 0) continue
    lines.push({
      accountId: vatAccountId,
      ...side(rate.vatCents),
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
  const result: StripeTaxPaymentsResult = { read: 0, booked: 0, refunds: 0, refused: [], failed: [] }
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
    if (result.stopped) break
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
        tax = session ? checkoutTaxOf(session, paymentCents, toIsoDateUtc(transaction.date)) : { kind: 'none', session: null }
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
  if (!result.stopped) await bookRefunds(companyId, stripe, result, matcher)
  if (!result.stopped) await readPayoutTaxes(companyId, stripe, result, ofInvoices)
  if (result.refused.length > 0 || result.failed.length > 0) {
    logger.warn('Some Stripe payments were not booked with their Stripe tax', { companyId, refused: result.refused, failed: result.failed, stopped: result.stopped })
  }
  return result
}

/** The refunds of the payments booked with their Stripe tax (see the header). */
async function bookRefunds(companyId: string, stripe: StripeClient, result: StripeTaxPaymentsResult, matcherIn: Matcher | null): Promise<void> {
  let matcher = matcherIn
  const refunds = await prisma.bankTransaction.findMany({
    where: {
      bankAccount: { bankConnection: { companyId, provider: 'STRIPE' } },
      operationType: { in: STRIPE_REFUND_OPERATIONS },
      side: 'debit',
      reconciled: false,
      reference: { startsWith: 're_' },
      AND: [POSTABLE_TRANSACTION_WHERE, EURO_ACCOUNT_TRANSACTION_WHERE, { OR: [{ stripeTax: { equals: Prisma.AnyNull } }, { stripeTax: { path: ['kind'], equals: 'ok' } }] }],
    },
    select: { id: true, date: true, amount: true, label: true, reference: true, bankAccountId: true, stripeTax: true },
    orderBy: { date: 'asc' },
  })
  for (const transaction of refunds) {
    const refundId = transaction.reference as string
    let tax = transaction.stripeTax as StoredStripeTax | null
    if (!tax) {
      if (result.read >= STRIPE_TAX_BATCH) break
      let chargeId: string | null
      try {
        chargeId = stripeIdOf((await stripe.getRefund(refundId)).charge)
      } catch (error) {
        if (error instanceof BankAuthorizationError) {
          result.stopped = error.message
          return
        }
        logger.warn('Could not read a Stripe refund', { companyId, refundId, error })
        continue
      }
      result.read += 1
      const payment = chargeId
        ? await prisma.bankTransaction.findFirst({
            where: { bankAccount: { bankConnection: { companyId } }, reference: chargeId, side: 'credit', operationType: { in: STRIPE_PAYMENT_OPERATIONS } },
            select: { stripeTax: true },
          })
        : null
      const paid = payment?.stripeTax as StoredStripeTax | null | undefined
      // The refund of a credit note, or of an imported invoice's charge: the invoices' side books it
      const invoiced = await prisma.invoice.count({ where: { companyId, source: 'STRIPE', externalPaymentRefs: { hasSome: [refundId, ...(chargeId ? [chargeId] : [])] } } })
      if (payment && paid === null && invoiced === 0) continue // The payment is not read yet: next refresh
      const refundCents = Math.abs(toCents(transaction.amount) ?? 0)
      const share = paid?.kind === 'ok' && !paid.refundOf ? refundTaxOf(paid, refundCents, chargeId as string) : null
      if (paid?.kind === 'ok' && !share) result.refused.push({ chargeId: refundId, reason: 'le remboursement dépasse le paiement' })
      tax = (invoiced === 0 ? share : null) ?? { kind: 'none', session: paid && 'session' in paid ? paid.session : null }
      await prisma.bankTransaction.update({ where: { id: transaction.id }, data: { stripeTax: tax as Prisma.InputJsonValue } })
    }
    if (tax.kind !== 'ok') continue
    try {
      matcher ??= await (await import('@/lib/transactions/rule-service')).loadRuleMatcher(companyId)
      const payment = await prisma.bankTransaction.findFirst({
        where: { bankAccount: { bankConnection: { companyId } }, reference: tax.refundOf, side: 'credit' },
        select: { id: true },
      })
      // The sale account the payment was booked to, through the same rule lookup
      const salesCode = payment ? await salesAccountCodeOf(companyId, payment.id, matcher) : DEFAULT_SALES.root
      await bookPayment(companyId, transaction, refundId, tax, salesCode)
      result.refunds += 1
    } catch (error) {
      if (!(error instanceof AccountingError)) throw error
      result.failed.push({ chargeId: refundId, reason: error.message })
    }
  }
}

/** Items of a payout line: the charges or refunds it sums (providerData.transactions). */
export function payoutItemsOf(providerData: unknown): Array<{ source: string; cents: number }> | null {
  const data = providerData as { payout?: unknown; transactions?: unknown } | null
  if (!data?.payout || !Array.isArray(data.transactions)) return null
  return (data.transactions as Array<{ source?: unknown; amount?: unknown }>)
    .filter((t): t is { source: string; amount: number } => typeof t.source === 'string' && typeof t.amount === 'number')
    .map((t) => ({ source: t.source, cents: Math.abs(t.amount) }))
}

/** The stored tax of a charge, on its own line (per payment) or in a payout line. */
async function paidTaxOf(companyId: string, chargeId: string): Promise<StoredStripeTax | null> {
  const where = { bankAccount: { bankConnection: { companyId } } }
  const own = await prisma.bankTransaction.findFirst({ where: { ...where, reference: chargeId, side: 'credit' }, select: { stripeTax: true } })
  if (own?.stripeTax) return own.stripeTax as StoredStripeTax
  const payout = await prisma.bankTransaction.findFirst({ where: { ...where, stripeTax: { path: ['items', chargeId, 'kind'], string_starts_with: '' } }, select: { stripeTax: true } })
  return payout ? ((payout.stripeTax as unknown as StoredPayoutTax).items[chargeId] ?? null) : null
}

/**
 * Reads the tax of the charges and refunds of the payout lines not booked
 * yet (see the header), within the run's budget. The payments of imported
 * invoices and the refunds of credit notes are left out: the invoices book
 * them. A key without the right clears what a line had read, so it is
 * booked as before.
 */
async function readPayoutTaxes(companyId: string, stripe: StripeClient, result: StripeTaxPaymentsResult, ofInvoices: Set<string>): Promise<void> {
  const lines = await prisma.bankTransaction.findMany({
    where: {
      bankAccount: { bankConnection: { companyId, provider: 'STRIPE' } },
      reconciled: false,
      OR: [
        { operationType: { in: STRIPE_PAYMENT_OPERATIONS }, side: 'credit' },
        { operationType: { in: STRIPE_REFUND_OPERATIONS }, side: 'debit' },
      ],
      AND: [POSTABLE_TRANSACTION_WHERE, EURO_ACCOUNT_TRANSACTION_WHERE, { OR: [{ stripeTax: { equals: Prisma.AnyNull } }, { stripeTax: { path: ['complete'], equals: false } }] }],
    },
    select: { id: true, date: true, side: true, providerData: true, stripeTax: true },
    orderBy: { date: 'asc' },
  })
  for (const line of lines) {
    const items = payoutItemsOf(line.providerData)
    if (!items) continue
    const prefix = line.side === 'credit' ? 'ch_' : 're_'
    const wanted = items.filter((i) => i.source.startsWith(prefix) && !ofInvoices.has(i.source))
    const tax: StoredPayoutTax = (line.stripeTax as unknown as StoredPayoutTax | null) ?? { kind: 'payout', complete: false, oss: false, items: {} }
    for (const item of wanted) {
      if (tax.items[item.source]) continue
      if (result.read >= STRIPE_TAX_BATCH) break
      try {
        if (prefix === 'ch_') {
          const paymentIntent = stripeIdOf((await stripe.getCharge(item.source)).payment_intent)
          const session = paymentIntent ? await stripe.checkoutSessionOfPaymentIntent(paymentIntent) : null
          tax.items[item.source] = session ? checkoutTaxOf(session, item.cents, toIsoDateUtc(line.date)) : { kind: 'none', session: null }
        } else {
          const chargeId = stripeIdOf((await stripe.getRefund(item.source)).charge)
          const paid = chargeId && !ofInvoices.has(chargeId) ? await paidTaxOf(companyId, chargeId) : null
          const share = paid?.kind === 'ok' && !paid.refundOf ? refundTaxOf(paid, item.cents, chargeId as string) : null
          tax.items[item.source] = share ?? { kind: 'none', session: null }
        }
      } catch (error) {
        if (error instanceof BankAuthorizationError) {
          result.stopped = error.message
          if (line.stripeTax) await prisma.bankTransaction.update({ where: { id: line.id }, data: { stripeTax: Prisma.DbNull } })
          return
        }
        // Its share goes to the rule, as before, rather than holding the whole line back
        logger.warn('Could not read the tax of a Stripe payout item', { companyId, item: item.source, error })
        tax.items[item.source] = { kind: 'none', session: null }
      }
      result.read += 1
      const read = tax.items[item.source]
      if (read.kind === 'refused') result.refused.push({ chargeId: item.source, reason: read.reason })
    }
    tax.complete = wanted.every((i) => tax.items[i.source])
    tax.oss = Object.values(tax.items).some((t) => t.kind === 'ok' && Boolean(t.country))
    await prisma.bankTransaction.update({ where: { id: line.id }, data: { stripeTax: tax as unknown as Prisma.InputJsonValue } })
  }
}
