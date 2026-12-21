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
 *   it when the invoice is paid in full (PCG art. 1214-41 on the
 *   customer accounts; lettering, art. 911-4).
 *
 * A Stripe credit note (381) keeps the ids of the refunds that paid it back
 * (re_..., debits of the Stripe account): each is booked the same way on
 * the other sides (customer account debit, Stripe account credit) and
 * recorded on the credit note once validated.
 *
 * Granularity "per payout" (map.ts mapStripePayout): a line sums a month of
 * charges (or refunds) of a payout and keeps each one's id in
 * providerData.transactions. When some are payments of posted imported
 * invoices (or refunds of credit notes), the line gets one entry: the
 * Stripe account for the whole line, the customer account of each document
 * for its share (one line per document, with its auxiliary account), and
 * the rest through the rule the line matches, on the rest's amount only
 * (prepareRuleEntry). Validated, each customer line is recorded on its
 * document. A line whose documents are not all posted waits; a rest that no
 * rule takes is reported and the line left to the user.
 *
 * A credit note applied to its invoice before payment (Stripe pre_payment:
 * the customer pays the invoice less the credit note, nothing is refunded)
 * settles the rest of that invoice: once the invoice, its payments and the
 * credit note are validated and add up (invoice = payments + credit note),
 * letterStripeCreditNotes letters their customer lines together (PCG art.
 * 420-1 to 420-3; lettering, art. 911-4).
 *
 * A credit note credited to the Stripe customer balance gives the customer a
 * credit that later invoices use (Invoice.customerBalanceCents on both).
 * Stripe keeps one balance and does not say which credit note funded which
 * invoice: letterStripeCustomerBalance takes a customer's credit notes in
 * date order, as the credit was built up, and letters each invoice with its
 * payments and the credit notes that add up to the credit it used. It stops
 * at the first case it cannot decide (a credit note shared by two invoices,
 * credit from elsewhere, a document not yet validated). Any other case is
 * lettered by hand in Lettrage.
 *
 * A charge already reconciled with another entry (a rule that booked it as
 * a sale before the invoice was imported) is reported, never booked a
 * second time: the user or the accountant chooses which entry stays.
 */

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { bankLineOf } from '@/lib/reconciliation/validation'
import { AccountingError, ConflictError, ValidationError } from '@/lib/accounting/errors'
import { journalByCode } from '@/lib/accounting/journal-by-code'
import { loadRootAccount } from '@/lib/accounting/root-account'
import { resolveBankAccountLedger } from '@/lib/banking/ledger-account'
import { bankAccountMissingMessage, fiscalYearPeriods } from '@/lib/reconciliation/service'
import { checkEntryDate } from '@/lib/reconciliation/validation'
import { isoDateToUtc, toIsoDateUtc } from '@/lib/utils/date'
import { formatVatRate } from './amounts'
import { accountByRoot } from './ledger-accounts'
import { listedAccount, vatAccount } from './law-accounts'
import { openedVatAccountId } from './post-invoice.service'
import type { StoredPayoutTax, StoredStripeTax } from './stripe-tax-mapping'
import { logger } from '@/lib/logger'
import { EURO_ACCOUNT_TRANSACTION_WHERE, POSTABLE_TRANSACTION_WHERE } from '@/lib/banking/postable'
import { createEntryAndReconcile, type GeneratedLine } from '@/lib/reconciliation/service'
import { invoicePaymentEntry, invoiceToPay, type InvoiceToPay } from '@/lib/simple/invoice-receipts.service'
import { recordInvoicePayment } from './invoice-payments.service'
import { parseCents, toCents } from '@/lib/utils/money'

/** Sales account of a payout with no rule (706, a subdivision of 70, PCG art. 1214-41) and its collected VAT (44571, vatAccountsFor). */
const DEFAULT_SALES = listedAccount('706')
const COLLECTED_VAT = vatAccount('collected')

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
    select: { id: true, number: true, entryId: true, externalPaymentRefs: true, typeCode: true, tiers: { select: { auxiliaryAccountNumber: true } } },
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
  if (byCharge.size === 0) {
    // No imported document: only the payout lines of payments Stripe taxed
    await bookPayoutLines(companyId, byCharge, result)
    return result
  }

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
  await bookPayoutLines(companyId, byCharge, result)
  await letterStripeCreditNotes(companyId)
  await letterStripeCustomerBalance(companyId)
  if (result.failed.length > 0) logger.warn('Some Stripe invoice payments could not be booked', { companyId, failed: result.failed })
  return result
}

type InvoiceByCharge = Awaited<ReturnType<typeof invoicesByCharge>> extends Map<string, infer V> ? V : never

/** The documents a payout line pays (or pays back), with each one's share in cents; null when it holds none. */
function documentsOfPayoutLine(providerData: unknown, side: string, byCharge: Map<string, InvoiceByCharge>): Map<InvoiceByCharge, number> | null {
  const items = (providerData as { payout?: unknown; transactions?: unknown } | null)?.transactions
  if (!(providerData as { payout?: unknown } | null)?.payout || !Array.isArray(items)) return null
  const shares = new Map<InvoiceByCharge, number>()
  for (const item of items as Array<{ amount?: unknown; source?: unknown }>) {
    const invoice = typeof item.source === 'string' ? byCharge.get(item.source) : undefined
    if (!invoice || typeof item.amount !== 'number') continue
    // A charge pays an invoice (credit line), a refund pays back a credit note (debit line)
    if ((invoice.typeCode === '381') !== (side === 'debit')) continue
    shares.set(invoice, (shares.get(invoice) ?? 0) + Math.abs(item.amount))
  }
  return shares.size > 0 ? shares : null
}

/** The payout lines (granularity "per payout") that pay imported documents or hold taxed payments: see the header. */
async function bookPayoutLines(companyId: string, byCharge: Map<string, InvoiceByCharge>, result: StripePaymentsResult) {
  const lines = await prisma.bankTransaction.findMany({
    where: {
      bankAccount: { bankConnection: { companyId, provider: 'STRIPE' } },
      reconciled: false,
      OR: [
        { operationType: { in: [STRIPE_CHARGE_OPERATION, 'stripe.payment'] }, side: 'credit' },
        { operationType: { in: STRIPE_REFUND_OPERATIONS }, side: 'debit' },
      ],
      AND: [POSTABLE_TRANSACTION_WHERE, EURO_ACCOUNT_TRANSACTION_WHERE],
    },
    select: { id: true, date: true, amount: true, label: true, reference: true, bankAccountId: true, side: true, providerData: true, stripeTax: true },
    orderBy: { date: 'asc' },
  })
  let matcher: Awaited<ReturnType<typeof import('@/lib/transactions/rule-service').loadRuleMatcher>> | null = null
  for (const transaction of lines) {
    if (!(transaction.providerData as { payout?: unknown } | null)?.payout) continue
    const payoutTax = transaction.stripeTax as StoredPayoutTax | null
    // The tax of its payments is being read (stripe-tax-payments.service.ts): next refresh
    if (payoutTax?.kind === 'payout' && !payoutTax.complete) continue
    const taxed = payoutTax?.kind === 'payout' ? Object.values(payoutTax.items).filter((t): t is OkTax => t.kind === 'ok') : []
    const shares = documentsOfPayoutLine(transaction.providerData, transaction.side, byCharge) ?? new Map<InvoiceByCharge, number>()
    if (shares.size === 0 && taxed.length === 0) continue // The rules book it
    const documents = [...shares.keys()]
    if (documents.some((d) => !d.entryId)) continue // Booked once every document is posted
    const reference = transaction.reference ?? transaction.id
    const numbers = documents.map((d) => d.number ?? '').join(', ')
    const what = documents.length > 0 ? `${transaction.side === 'debit' ? 'avoirs' : 'factures'} ${numbers}` : 'paiements taxés par Stripe'
    try {
      const refund = transaction.side === 'debit'
      const totalCents = Math.abs(toCents(transaction.amount) ?? 0)
      const documentCents = [...shares.values()].reduce((t, c) => t + c, 0)
      const taxedCents = taxed.reduce((t, x) => t + x.totalCents, 0)
      const restCents = totalCents - documentCents - taxedCents
      if (restCents < 0) throw new ConflictError(`Le virement ${reference} porte moins que ses ${what}\u00a0: vérifiez-le.`)
      const description = transaction.label ?? `Virement Stripe ${reference}`
      const base = await payoutEntryBase(companyId, transaction)
      const side = (cents: number) => (refund ? { debitCents: cents, creditCents: 0 } : { debitCents: 0, creditCents: cents })

      const customerLines: GeneratedLine[] = []
      for (const [document, cents] of shares) {
        const toPay = refund ? await creditNoteToRefund(companyId, document.id, cents) : await invoiceToPay(companyId, document.id, cents)
        const one = await invoicePaymentEntry(companyId, { date: transaction.date, bankAccountId: transaction.bankAccountId, amountCents: cents }, toPay, description, refund ? 'debit' : 'credit')
        customerLines.push(one.lines[1])
      }

      matcher ??= await (await import('@/lib/transactions/rule-service')).loadRuleMatcher(companyId)
      const full = await prisma.bankTransaction.findUniqueOrThrow({ where: { id: transaction.id }, include: { bankAccount: { select: { name: true, iban: true } } } })
      const { pickRule } = await import('@/lib/transactions/rule-matcher')
      const match = pickRule(matcher(full))

      // The payments Stripe taxed: the sale (the rule's class 7 account, else 706) and the VAT by country and rate
      const taxedLines: GeneratedLine[] = []
      if (taxed.length > 0) {
        const salesCode = match ? ((await prisma.transactionRuleEntryLine.findFirst({ where: { ruleId: match.ruleId, rule: { companyId }, accountCode: { startsWith: '7' } }, orderBy: { order: 'asc' }, select: { accountCode: true } }))?.accountCode ?? DEFAULT_SALES.root) : DEFAULT_SALES.root
        const fiscalYear = { id: base.fiscalYearId, year: base.year }
        const sales = (await loadRootAccount(prisma, companyId, fiscalYear.id, salesCode)) ?? (await accountByRoot(prisma, companyId, fiscalYear, DEFAULT_SALES.root, DEFAULT_SALES.label, 'ce virement'))
        taxedLines.push({ accountId: sales.id, ...side(taxed.reduce((t, x) => t + x.rates.reduce((u, r) => u + r.baseCents, 0), 0)), description })
        const vat = new Map<string, number>()
        for (const tax of taxed) for (const rate of tax.rates) {
          if (rate.vatCents === 0) continue
          const key = `${tax.country ?? ''}|${rate.rateBp}`
          vat.set(key, (vat.get(key) ?? 0) + rate.vatCents)
        }
        for (const [key, cents] of vat) {
          const [country, rateBp] = key.split('|')
          const accountId = country
            ? await openedVatAccountId(prisma, companyId, fiscalYear, 'collectedOss')
            : (await accountByRoot(prisma, companyId, fiscalYear, COLLECTED_VAT.root, COLLECTED_VAT.label, 'ce virement')).id
          taxedLines.push({ accountId, ...side(cents), description: `${description}, TVA ${country ? `${country} ` : ''}${formatVatRate(Number(rateBp))}${country ? ' (guichet unique)' : ''}` })
        }
      }

      const restLines: GeneratedLine[] = []
      if (restCents > 0) {
        if (!match) throw new ConflictError(`Le reste du virement ${reference} (hors ${what}) n’a pas de règle\u00a0: passez-le à la main.`)
        const { prepareRuleEntry } = await import('@/lib/transactions/rule-executor')
        const prepared = await prepareRuleEntry(match.ruleId, transaction.id, companyId, { amountCents: restCents })
        if (!prepared.ok) throw new ConflictError(prepared.error)
        restLines.push(...prepared.lines.filter((l) => l.accountId !== prepared.bankAccountId))
      }
      const bankLine: GeneratedLine = { accountId: base.bankId, ...bankLineOf({ amountCents: totalCents, side: refund ? 'debit' : 'credit' }), description }
      await createEntryAndReconcile({
        companyId,
        transactionId: transaction.id,
        reference,
        fiscalYearId: base.fiscalYearId,
        journalId: base.journalId,
        date: base.date,
        description,
        lines: [bankLine, ...customerLines, ...taxedLines, ...restLines],
      })
      result.booked += 1
    } catch (error) {
      if (!(error instanceof AccountingError)) throw error
      result.failed.push({ invoiceNumber: numbers, chargeId: reference, reason: error.message })
    }
  }
}

type OkTax = Extract<StoredStripeTax, { kind: 'ok' }>

/** Fiscal year, journal and Stripe account of a payout line's entry. */
async function payoutEntryBase(companyId: string, transaction: { date: Date; bankAccountId: string }) {
  const day = toIsoDateUtc(transaction.date)
  const dateCheck = checkEntryDate(await fiscalYearPeriods(companyId), day)
  if (dateCheck.error !== null) throw new ValidationError(dateCheck.error)
  const fiscalYear = dateCheck.fiscalYear
  const bank = await resolveBankAccountLedger(companyId, fiscalYear.id, transaction.bankAccountId)
  if (!bank) throw new ValidationError(bankAccountMissingMessage(fiscalYear.year))
  const journal = await journalByCode(prisma, companyId, 'BQ', { create: { label: 'Banque' } })
  return { fiscalYearId: fiscalYear.id, year: fiscalYear.year, journalId: journal.id, bankId: bank.id, date: isoDateToUtc(day) }
}

/** Records the customer lines of validated payout entries (see the header) on their documents. */
async function recordPayoutLines(companyId: string, entryIds: readonly string[]): Promise<number> {
  const entries = await prisma.accountingEntry.findMany({
    where: { companyId, id: { in: [...entryIds] }, status: 'validated', sourceBankTransaction: { providerData: { path: ['payout'], not: Prisma.AnyNull } } },
    select: {
      id: true,
      sourceBankTransaction: { select: { side: true, providerData: true } },
      lines: { where: { OR: [CUSTOMER_CREDIT_LINE, CUSTOMER_DEBIT_LINE], invoicePayments: { none: {} } }, select: { id: true, debit: true, credit: true, auxiliaryAccountNumber: true } },
    },
  })
  let recorded = 0
  for (const entry of entries) {
    const source = entry.sourceBankTransaction
    if (!source) continue
    const items = (source.providerData as { transactions?: Array<{ source?: unknown }> } | null)?.transactions ?? []
    const refs = items.map((i) => i.source).filter((r): r is string => typeof r === 'string')
    const shares = documentsOfPayoutLine(source.providerData, source.side, await invoicesByCharge(companyId, refs))
    if (!shares) continue
    const left = new Map(shares)
    for (const line of entry.lines) {
      const cents = (parseCents(source.side === 'debit' ? line.debit : line.credit) ?? 0)
      if (cents <= 0) continue
      // The document of the same customer and the same share
      const document = [...left.keys()].find((d) => d.tiers.auxiliaryAccountNumber === line.auxiliaryAccountNumber && left.get(d) === cents)
      if (!document?.entryId) continue
      left.delete(document)
      try {
        await recordInvoicePayment(companyId, document.id, line.id, { source: 'stripe' })
        recorded += 1
      } catch (error) {
        if (!(error instanceof AccountingError)) throw error
        logger.warn('Could not record a Stripe payout payment', { companyId, entryId: entry.id, invoiceId: document.id, error })
      }
    }
  }
  return recorded
}

/**
 * Records on their Stripe invoice the payments booked by
 * bookStripeInvoicePayments whose entry is validated, among `entryIds`.
 * A refusal is logged, never thrown: the entry stays validated and the
 * payment can be recorded from the invoice page.
 */
export async function recordValidatedStripeInvoicePayments(companyId: string, entryIds: readonly string[]): Promise<number> {
  if (entryIds.length === 0) return 0
  const fromPayouts = await recordPayoutLines(companyId, entryIds)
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
  if (candidates.length === 0) {
    await letterStripeCreditNotes(companyId)
    await letterStripeCustomerBalance(companyId)
    return fromPayouts
  }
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
  // Then the invoices that a credit note settles with these payments
  await letterStripeCreditNotes(companyId)
  await letterStripeCustomerBalance(companyId)
  return fromPayouts + recorded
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

/**
 * Letters each Stripe invoice that its payments and one credit note settle
 * (see the header). Idempotent; a refusal is logged, never thrown.
 * Returns the invoices lettered.
 */
export async function letterStripeCreditNotes(companyId: string): Promise<number> {
  const notes = await prisma.invoice.findMany({
    where: {
      companyId,
      source: 'STRIPE',
      typeCode: '381',
      creditedInvoiceId: { not: null },
      // Credited to the customer balance: letterStripeCustomerBalance
      customerBalanceCents: 0,
      externalPaymentRefs: { isEmpty: true },
      payments: { none: {} },
      entry: { status: 'validated' },
    },
    select: {
      id: true,
      totalInclTax: true,
      tiers: { select: { auxiliaryAccountNumber: true } },
      entry: { select: { lines: { where: { ...CUSTOMER_CREDIT_LINE, letteringCode: null }, select: { id: true, accountId: true, auxiliaryAccountNumber: true } } } },
      creditedInvoice: {
        select: {
          id: true,
          number: true,
          totalInclTax: true,
          entry: { select: { status: true, lines: { where: { ...CUSTOMER_DEBIT_LINE, letteringCode: null }, select: { id: true, accountId: true, auxiliaryAccountNumber: true } } } },
          payments: { select: { amount: true, entryLine: { select: { id: true, accountId: true, letteringCode: true, accountingEntry: { select: { status: true } } } } } },
          creditNotes: { select: { id: true } },
        },
      },
    },
  })
  let lettered = 0
  for (const note of notes) {
    const invoice = note.creditedInvoice
    const aux = note.tiers.auxiliaryAccountNumber
    const noteLine = note.entry?.lines.find((l) => l.auxiliaryAccountNumber === aux)
    const invoiceLine = invoice?.entry?.lines.find((l) => l.auxiliaryAccountNumber === aux)
    if (!invoice || !noteLine || !invoiceLine || invoice.entry?.status !== 'validated') continue
    // One credit note per invoice: with several, which one settles it is the user's call
    if (invoice.creditNotes.length !== 1) continue
    const paymentLines = invoice.payments.map((p) => p.entryLine)
    if (paymentLines.some((l) => l.letteringCode || l.accountingEntry.status !== 'validated' || l.accountId !== invoiceLine.accountId)) continue
    if (noteLine.accountId !== invoiceLine.accountId) continue
    const paidCents = invoice.payments.reduce((t, p) => t + (parseCents(p.amount) ?? 0), 0)
    if (paidCents + (parseCents(note.totalInclTax) ?? 0) !== (parseCents(invoice.totalInclTax) ?? 0)) continue
    try {
      const { letterLines } = await import('@/lib/lettering/lettering.service')
      await letterLines(companyId, { accountId: invoiceLine.accountId, lineIds: [invoiceLine.id, noteLine.id, ...paymentLines.map((l) => l.id)] }, { source: 'invoice' })
      lettered += 1
    } catch (error) {
      if (!(error instanceof AccountingError)) throw error
      logger.warn('Could not letter a Stripe invoice with its credit note', { companyId, invoiceId: invoice.id, creditNoteId: note.id, error })
    }
  }
  return lettered
}

/**
 * Letters each Stripe invoice paid in part or in full from the customer
 * balance with its payments and the credit notes that funded that balance
 * (see the header). Idempotent; a refusal is logged, never thrown. Returns
 * the invoices lettered.
 */
export async function letterStripeCustomerBalance(companyId: string): Promise<number> {
  const invoices = await prisma.invoice.findMany({
    where: { companyId, source: 'STRIPE', typeCode: '380', customerBalanceCents: { gt: 0 } },
    orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
    select: {
      id: true,
      tiersId: true,
      issueDate: true,
      totalInclTax: true,
      customerBalanceCents: true,
      tiers: { select: { auxiliaryAccountNumber: true } },
      entry: { select: { status: true, lines: { where: CUSTOMER_DEBIT_LINE, select: { id: true, accountId: true, auxiliaryAccountNumber: true, letteringCode: true } } } },
      payments: { select: { amount: true, entryLine: { select: { id: true, accountId: true, letteringCode: true, accountingEntry: { select: { status: true } } } } } },
    },
  })
  if (invoices.length === 0) return 0
  const notes = await prisma.invoice.findMany({
    where: { companyId, source: 'STRIPE', typeCode: '381', customerBalanceCents: { gt: 0 }, tiersId: { in: [...new Set(invoices.map((i) => i.tiersId))] } },
    orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
    select: {
      id: true,
      tiersId: true,
      issueDate: true,
      totalInclTax: true,
      customerBalanceCents: true,
      entry: { select: { status: true, lines: { where: CUSTOMER_CREDIT_LINE, select: { id: true, accountId: true, auxiliaryAccountNumber: true, letteringCode: true } } } },
    },
  })
  let lettered = 0
  for (const tiersId of new Set(invoices.map((i) => i.tiersId))) {
    // The credit notes not yet lettered, oldest first: the credit still in the balance
    const pool = notes.filter((n) => n.tiersId === tiersId && !n.entry?.lines.some((l) => l.letteringCode))
    for (const invoice of invoices.filter((i) => i.tiersId === tiersId)) {
      const aux = invoice.tiers.auxiliaryAccountNumber
      const invoiceLine = invoice.entry?.lines.find((l) => l.auxiliaryAccountNumber === aux)
      if (invoiceLine?.letteringCode) continue
      // Anything undecided stops this customer: a later invoice cannot tell which credit is left
      if (!invoiceLine || invoice.entry?.status !== 'validated') break
      const paymentLines = invoice.payments.map((p) => p.entryLine)
      if (paymentLines.some((l) => l.letteringCode || l.accountingEntry.status !== 'validated' || l.accountId !== invoiceLine.accountId)) break
      const paidCents = invoice.payments.reduce((t, p) => t + (parseCents(p.amount) ?? 0), 0)
      if (paidCents + invoice.customerBalanceCents !== (parseCents(invoice.totalInclTax) ?? 0)) break
      const funding: string[] = []
      let fundedCents = 0
      while (fundedCents < invoice.customerBalanceCents && pool.length > 0) {
        const note = pool[0]
        const noteCents = parseCents(note.totalInclTax) ?? 0
        const noteLine = note.entry?.lines.find((l) => l.auxiliaryAccountNumber === aux)
        // A credit note in part refunded, or not yet validated, or issued after the invoice
        if (note.customerBalanceCents !== noteCents || note.entry?.status !== 'validated' || !noteLine || noteLine.accountId !== invoiceLine.accountId || note.issueDate > invoice.issueDate) break
        funding.push(noteLine.id)
        fundedCents += noteCents
        pool.shift()
      }
      if (fundedCents !== invoice.customerBalanceCents) break
      try {
        const { letterLines } = await import('@/lib/lettering/lettering.service')
        await letterLines(companyId, { accountId: invoiceLine.accountId, lineIds: [invoiceLine.id, ...funding, ...paymentLines.map((l) => l.id)] }, { source: 'invoice' })
        lettered += 1
      } catch (error) {
        if (!(error instanceof AccountingError)) throw error
        logger.warn('Could not letter a Stripe invoice with its customer balance', { companyId, invoiceId: invoice.id, error })
        break
      }
    }
  }
  return lettered
}
