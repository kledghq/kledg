/**
 * The invoices of a company read for the tables of the payment delays of
 * its management report (payment-delays.ts, C. com. D441-6, I): those
 * posted and issued on or before the closing, with the payments recorded
 * on or before that day. Scoped by the company the caller resolved.
 */

import { prisma } from '@/lib/prisma'
import { calendarDayOf } from '@/lib/utils/date'
import { toCents } from '@/lib/utils/money'
import type { DelayInvoice } from './payment-delays'

/** Most invoices read at once (a bound, not a business rule). */
export const MAX_DELAY_INVOICES = 20_000

const day = (value: Date) => calendarDayOf(value) as string

/** The invoices for the tables at `closingDate`; `truncated` when there are more than MAX_DELAY_INVOICES. */
export async function loadDelayInvoices(companyId: string, closingDate: string): Promise<{ invoices: DelayInvoice[]; truncated: boolean }> {
  const closing = new Date(`${closingDate}T00:00:00Z`)
  const rows = await prisma.invoice.findMany({
    where: { companyId, entryId: { not: null }, writeOffEntryId: null, issueDate: { lte: closing } },
    orderBy: { issueDate: 'desc' },
    take: MAX_DELAY_INVOICES + 1,
    select: {
      direction: true,
      typeCode: true,
      issueDate: true,
      dueDate: true,
      totalInclTax: true,
      entry: { select: { lines: { where: { OR: [{ account: { code: { startsWith: '40' } } }, { account: { code: { startsWith: '41' } } }] }, select: { letteringCode: true } } } },
      payments: { select: { amount: true, entryLine: { select: { accountingEntry: { select: { date: true } } } } } },
    },
  })
  const invoices = rows.slice(0, MAX_DELAY_INVOICES).map((row): DelayInvoice => {
    const total = toCents(row.totalInclTax) ?? 0
    const paidCents = row.payments.reduce((s, p) => s + (toCents(p.amount) ?? 0), 0)
    const paidAtClosingCents = row.payments.filter((p) => day(p.entryLine.accountingEntry.date) <= closingDate).reduce((s, p) => s + (toCents(p.amount) ?? 0), 0)
    const lettered = row.entry?.lines.some((l) => l.letteringCode) ?? false
    return {
      direction: row.direction === 'SALE' ? 'SALE' : 'PURCHASE',
      creditNote: row.typeCode === '381',
      issueDate: day(row.issueDate),
      dueDate: day(row.dueDate),
      totalInclTaxCents: total,
      paidAtClosingCents,
      // Lettered without the whole recorded as payments: Kledg does not know the day it was paid
      paymentDayUnknown: lettered && paidCents < total,
    }
  })
  return { invoices, truncated: rows.length > MAX_DELAY_INVOICES }
}
