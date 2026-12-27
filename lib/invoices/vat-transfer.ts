/**
 * VAT waiting for the payment of an invoice of services:
 * - a sale: the VAT is due on receipt of the price (CGI art. 269, 2, c),
 *   it waits in 44574 and moves to 44571 when paid, declared on the return
 *   of the month of the payment;
 * - a purchase: the VAT is deductible once paid (the right to deduct arises
 *   when the tax is due at the supplier: CGI art. 271, I, 2 until
 *   2026-12-31, CIBS art. L222-2 from 2027-01-01), it waits in 44588 and
 *   moves to 44566 when paid (#120), or to 44562 for the part of the fixed
 *   assets that are services (posting-plan.ts). A supplier that opted for
 *   debits is deducted on the invoice (posting-plan.ts).
 * - from 2027-01-01, the right to deduct is due once the tax is due AND the
 *   buyer holds the invoice (CIBS art. L224-2,
 *   https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525059;
 *   Cibs_l224_2 of @kledg/law): a purchase paid before the date of its
 *   invoice (an advance payment) moves its VAT on the day of the invoice,
 *   not of the payment. Before 2027 the invoice is a condition of the
 *   deduction, not of its date (CGI art. 271, II): the payment day stays.
 *
 * Sources: CGI art. 269, 2, c
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044983827),
 * whose first paragraph stays in force after 2027-01-01 (ordonnance
 * 2025-1247, art. 15), with CIBS art. L214-6
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525647)
 * from that day; CGI art. 271, I, 2
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053545646)
 * until 2026-12-31, then CIBS art. L222-2
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525181).
 *
 * The move is a draft OD entry dated on the payment (createVatTransfer),
 * created with each payment recorded on the invoice
 * (invoice-payments.service.ts) and, for an invoice settled by lettering in
 * Lettrage (by hand or automatic), when the lettering covers it
 * (transferVatOfLetteredInvoicesInTx, #121): the VAT not moved yet moves on
 * the day of the latest payment of the group, through a payment recorded on
 * a payment line of the group. A day in a closed period moves to the first
 * open day, the payment day kept as the date of document (PCG art. 1031-4).
 */

import type { Prisma } from '@prisma/client'
import * as Cibs_l224_2 from '@kledg/law/Cibs_l224_2'
import { date } from '@kledg/law/valeurs'
import { ensureJournal } from '@/lib/accounting/fiscal-year-closure/ledger'
import { assertEntryWritableInFiscalYear, GUARDED_FISCAL_YEAR_SELECT } from '@/lib/accounting/entry-guards'
import { createEntryInTx } from '@/lib/accounting/services/entry-lifecycle.service'
import { bookingDayInTx } from '@/lib/accounting/period-lock/booking-day'
import { calendarDayOf } from '@/lib/utils/date'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { accountByRoot } from './ledger-accounts'
import { DEPOSIT_INVOICE_TYPE, fixedAssetsPartOfTransfer, pendingPurchaseVatWeights } from './posting-plan'
import { pendingDeductibleAccountId, VAT_ACCOUNT_ROOTS } from './post-invoice.service'

type Direction = 'SALE' | 'PURCHASE'
type AmountLine = { debit: { toString(): string }; credit: { toString(): string } }

const cents = (value: { toString(): string }) => parseCents(value) ?? 0

/** Root of the account the VAT of an invoice waits on: 44574 (sale) or 44588 (purchase). */
export function pendingVatRoot(direction: Direction): string {
  return direction === 'SALE' ? VAT_ACCOUNT_ROOTS.collectedPending.root : VAT_ACCOUNT_ROOTS.deductiblePending.root
}

/** VAT waiting on the pending account, from lines of that account: credit of 44574, debit of 44588. */
export function pendingVatOf(direction: Direction, lines: readonly AmountLine[]): number {
  return lines.reduce((sum, l) => sum + (direction === 'SALE' ? cents(l.credit) - cents(l.debit) : cents(l.debit) - cents(l.credit)), 0)
}

/** What createVatTransfer needs to know of the invoice. */
export interface TransferInvoice {
  number: string
  direction: Direction
  /**
   * Purchase: the invoice's entry (dated on the invoice). From 2027 a
   * payment before that day moves its VAT on that day (CIBS art. L224-2).
   */
  entry?: { date: Date; fiscalYearId: string } | null
  /** Purchase: part of the share that is VAT of fixed assets, moved to 44562 (fixedAssetsPartInTx). */
  fixedAssetsCents?: number
}

/**
 * The entry (day and fiscal year) the VAT of a payment moves on: the
 * payment, or, for a purchase from 2027-01-01 paid before the day of its
 * invoice, the invoice (the buyer does not hold it before, CIBS art.
 * L224-2, 2°, a).
 */
export function transferDayOf(
  direction: Direction,
  payment: { date: Date; fiscalYearId: string },
  invoiceEntry: { date: Date; fiscalYearId: string } | null | undefined,
): { date: Date; fiscalYearId: string } {
  if (direction !== 'PURCHASE' || !invoiceEntry) return payment
  const paymentDay = calendarDayOf(payment.date)!
  const invoiceDay = calendarDayOf(invoiceEntry.date)!
  if (invoiceDay <= paymentDay) return payment
  // Read on the day of the invoice: the first day the two conditions can both hold
  return Cibs_l224_2.texteApplicable({ dateAppreciationIn: date(invoiceDay) }).texte.tag !== 'AucunTexte' ? invoiceEntry : payment
}

/**
 * Draft OD entry moving `shareCents` of waiting VAT: debit 44574, credit
 * 44571 for a sale; debit 44566 (and 44562 for the fixed assets' part),
 * credit 44588 for a purchase. A negative share (a credit note) swaps the
 * sides.
 */
export async function createVatTransfer(
  tx: Prisma.TransactionClient,
  companyId: string,
  paymentEntry: { date: Date; fiscalYearId: string },
  invoice: TransferInvoice,
  shareCents: number,
): Promise<string> {
  const on = transferDayOf(invoice.direction, paymentEntry, invoice.entry)
  const fiscalYear = await tx.fiscalYear.findFirst({ where: { id: on.fiscalYearId, companyId }, select: GUARDED_FISCAL_YEAR_SELECT })
  const booking = await bookingDayInTx(tx, on.fiscalYearId, calendarDayOf(on.date)!)
  assertEntryWritableInFiscalYear(fiscalYear, booking.date, 'create')
  const journal = await ensureJournal(tx, companyId, { code: 'OD', label: 'Opérations diverses' })
  const sale = invoice.direction === 'SALE'
  const sign = shareCents < 0 ? -1 : 1
  const total = Math.abs(shareCents)
  // Part of a purchase's share that is VAT of fixed assets: same side as the share, never more than it
  const fixedAssets = sale ? 0 : Math.min(Math.max(sign * (invoice.fixedAssetsCents ?? 0), 0), total)
  const description = (sale ? `TVA exigible à l’encaissement, facture ${invoice.number}` : `TVA déductible au paiement, facture ${invoice.number}`).slice(0, 250)
  // Accounts of a positive share: [amount, debited account], then the credited account
  let debits: Array<[number, string]>
  let creditAccount: string
  if (sale) {
    debits = [[total, (await accountByRoot(tx, companyId, fiscalYear!, VAT_ACCOUNT_ROOTS.collectedPending.root, VAT_ACCOUNT_ROOTS.collectedPending.label)).id]]
    creditAccount = (await accountByRoot(tx, companyId, fiscalYear!, VAT_ACCOUNT_ROOTS.collected.root, VAT_ACCOUNT_ROOTS.collected.label)).id
  } else {
    debits = []
    if (total - fixedAssets > 0) {
      debits.push([total - fixedAssets, (await accountByRoot(tx, companyId, fiscalYear!, VAT_ACCOUNT_ROOTS.deductible.root, VAT_ACCOUNT_ROOTS.deductible.label)).id])
    }
    if (fixedAssets > 0) {
      debits.push([fixedAssets, (await accountByRoot(tx, companyId, fiscalYear!, VAT_ACCOUNT_ROOTS.deductibleFixedAssets.root, VAT_ACCOUNT_ROOTS.deductibleFixedAssets.label)).id])
    }
    creditAccount = await pendingDeductibleAccountId(tx, companyId, fiscalYear!)
  }
  const positive = sign > 0
  const amountOf = (cents: number, debit: boolean) => (debit === positive ? { debit: centsToDecimal(cents), credit: '0' } : { debit: '0', credit: centsToDecimal(cents) })
  const lines = [
    ...debits.map(([cents, accountId]) => ({ accountId, ...amountOf(cents, true), description })),
    { accountId: creditAccount, ...amountOf(total, false), description },
  ]
  const entry = await createEntryInTx(tx, {
    companyId,
    journalId: journal.id,
    fiscalYearId: fiscalYear!.id,
    date: booking.date,
    pieceDate: booking.pieceDate,
    description,
    reference: invoice.number.slice(0, 200),
    status: 'draft',
    // A credit note: the debit line first, as every entry
    lines: positive ? lines : [...lines].reverse(),
  })
  return entry.id
}

/**
 * Part of `shareCents`, the VAT a payment moves out of 44588, that is VAT
 * of fixed assets and goes to 44562: the proportion of the invoice's
 * services that are fixed assets (class 2 account or fixed asset flag), the
 * payment completing the invoice (`last`) taking what is left of their part.
 * 0 for a sale and for an invoice without such a line.
 */
export async function fixedAssetsPartInTx(
  tx: Prisma.TransactionClient,
  invoice: { id: string; direction: Direction },
  input: { pendingCents: number; shareCents: number; transferEntryIds: readonly string[]; last: boolean },
): Promise<number> {
  if (invoice.direction !== 'PURCHASE' || input.shareCents === 0) return 0
  const row = await tx.invoice.findUnique({
    where: { id: invoice.id },
    select: {
      typeCode: true,
      issueDate: true,
      tiers: { select: { defaultAccountCode: true, vatOnDebits: true } },
      lines: { select: { totalExclTax: true, vatRateBp: true, nature: true, fixedAsset: true, accountCode: true } },
    },
  })
  if (!row) return 0
  const weights = pendingPurchaseVatWeights(
    row.lines.map((line) => ({
      totalExclTaxCents: cents(line.totalExclTax),
      vatRateBp: line.vatRateBp,
      nature: line.nature,
      // Same rule as the posting: a class 2 account is a fixed asset (post-invoice.service.ts)
      fixedAsset: line.fixedAsset || (line.accountCode ?? row.tiers.defaultAccountCode ?? '').startsWith('2'),
    })),
    // The VAT of the goods of a deposit invoice waits for the payment too
    { issueDate: calendarDayOf(row.issueDate) as string, deposit: row.typeCode === DEPOSIT_INVOICE_TYPE, supplierVatOnDebits: row.tiers.vatOnDebits },
  )
  if (weights.fixedAssets <= 0) return 0
  const moved = input.transferEntryIds.length
    ? await tx.entryLine.findMany({
        where: { accountingEntryId: { in: [...input.transferEntryIds] }, account: { code: { startsWith: VAT_ACCOUNT_ROOTS.deductibleFixedAssets.root } } },
        select: { debit: true, credit: true },
      })
    : []
  const movedFixedAssetsCents = moved.reduce((sum, l) => sum + cents(l.debit) - cents(l.credit), 0)
  return fixedAssetsPartOfTransfer({ weights, pendingCents: input.pendingCents, shareCents: input.shareCents, movedFixedAssetsCents, last: input.last })
}

/** VAT of an invoice already moved by the transfers of its payments (lines of the pending account). */
export async function movedVatCents(tx: Prisma.TransactionClient, direction: Direction, transferEntryIds: readonly string[]): Promise<number> {
  if (transferEntryIds.length === 0) return 0
  const lines = await tx.entryLine.findMany({
    where: { accountingEntryId: { in: [...transferEntryIds] }, account: { code: { startsWith: pendingVatRoot(direction) } } },
    select: { debit: true, credit: true },
  })
  return -pendingVatOf(direction, lines)
}

/**
 * After a lettering group is written: each invoice whose tiers line is in
 * the group and whose VAT still waits gets the rest of it moved, with a
 * payment recorded on the latest payment line of the group not recorded on
 * an invoice yet. An invoice lettered with a credit note of the same
 * customer (a credit note deducted before payment, or credited to the
 * customer balance and used by a later invoice) is settled by offset: the
 * price is paid, and the credit note's reduction given back, the day the
 * later document of the group exists. Each document's VAT still waiting
 * then moves on the latest day of the group's entries (CGI art. 269, 2, c,
 * payment by offset; reduction once the price is given back: CGI art. 272,
 * 1 until 2026-12-31, CIBS art. L214-12 from 2027-01-01),
 * recorded as a payment on its own line of the group. Any other group
 * without such a line (a payment already recorded on another invoice)
 * moves nothing: the VAT return flags paid invoices whose VAT still waits.
 */
export async function transferVatOfLetteredInvoicesInTx(tx: Prisma.TransactionClient, companyId: string, lineIds: readonly string[]): Promise<void> {
  const invoices = await tx.invoice.findMany({
    where: { companyId, entry: { lines: { some: { id: { in: [...lineIds] } } } } },
    select: {
      id: true,
      number: true,
      direction: true,
      typeCode: true,
      totalInclTax: true,
      entryId: true,
      entry: { select: { date: true, fiscalYearId: true, lines: { select: { id: true, debit: true, credit: true, account: { select: { code: true } } } } } },
      payments: { select: { amount: true, vatTransferEntryId: true } },
    },
  })
  if (invoices.length === 0) return
  const invoiceEntryIds = new Set(invoices.map((i) => i.entryId).filter((id): id is string => !!id))
  const groupLineIds = new Set(lineIds)
  // Settled by offset: documents of both kinds, same direction, in the group
  const offsetDay = await offsetDayOf(tx, invoices, lineIds)

  for (const invoice of invoices) {
    const root = pendingVatRoot(invoice.direction)
    const pendingCents = pendingVatOf(invoice.direction, (invoice.entry?.lines ?? []).filter((l) => l.account.code.startsWith(root)))
    if (pendingCents === 0) continue
    const transferIds = invoice.payments.map((p) => p.vatTransferEntryId).filter((id): id is string => !!id)
    const restCents = pendingCents - (await movedVatCents(tx, invoice.direction, transferIds))
    if (restCents === 0) continue
    const target: TransferInvoice = {
      number: invoice.number ?? '',
      direction: invoice.direction,
      entry: invoice.entry,
      fixedAssetsCents: await fixedAssetsPartInTx(tx, invoice, { pendingCents, shareCents: restCents, transferEntryIds: transferIds, last: true }),
    }

    // The latest payment of the group not recorded on an invoice: the day the price was paid
    const [payment] = await tx.entryLine.findMany({
      where: { id: { in: [...lineIds] }, accountingEntryId: { notIn: [...invoiceEntryIds] }, invoicePayments: { none: {} } },
      select: { id: true, accountingEntry: { select: { date: true, fiscalYearId: true } } },
      orderBy: [{ accountingEntry: { date: 'desc' } }, { id: 'asc' }],
      take: 1,
    })
    const paidCents = invoice.payments.reduce((sum, p) => sum + cents(p.amount), 0)
    if (!payment) {
      const ownLine = invoice.entry?.lines.find((l) => groupLineIds.has(l.id))
      const offset = offsetDay.get(invoice.direction)
      if (!ownLine || !offset) continue
      const vatTransferEntryId = await createVatTransfer(tx, companyId, offset, target, restCents)
      await tx.invoicePayment.create({
        data: { invoiceId: invoice.id, entryLineId: ownLine.id, amount: centsToDecimal(Math.max(0, cents(invoice.totalInclTax) - paidCents)), vatTransferEntryId },
      })
      continue
    }
    const vatTransferEntryId = await createVatTransfer(tx, companyId, payment.accountingEntry, target, restCents)
    await tx.invoicePayment.create({
      data: {
        invoiceId: invoice.id,
        entryLineId: payment.id,
        amount: centsToDecimal(Math.max(0, cents(invoice.totalInclTax) - paidCents)),
        vatTransferEntryId,
      },
    })
  }
}

/**
 * Per direction, the day (and fiscal year) a lettering group settles its
 * invoices and credit notes by offset: the latest entry of the group, when
 * the group holds both an invoice and a credit note of that direction.
 */
async function offsetDayOf(
  tx: Prisma.TransactionClient,
  invoices: ReadonlyArray<{ direction: Direction; typeCode: string }>,
  lineIds: readonly string[],
): Promise<Map<Direction, { date: Date; fiscalYearId: string }>> {
  const days = new Map<Direction, { date: Date; fiscalYearId: string }>()
  const directions = (['SALE', 'PURCHASE'] as const).filter(
    (d) => invoices.some((i) => i.direction === d && i.typeCode === '381') && invoices.some((i) => i.direction === d && i.typeCode !== '381'),
  )
  if (directions.length === 0) return days
  const [latest] = await tx.entryLine.findMany({
    where: { id: { in: [...lineIds] } },
    select: { accountingEntry: { select: { date: true, fiscalYearId: true } } },
    orderBy: [{ accountingEntry: { date: 'desc' } }, { id: 'asc' }],
    take: 1,
  })
  if (latest) for (const d of directions) days.set(d, latest.accountingEntry)
  return days
}
