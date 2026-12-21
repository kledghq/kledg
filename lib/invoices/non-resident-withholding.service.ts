/**
 * The withholding at source on a purchase invoice from a supplier with no
 * establishment in France (non-resident-withholding.ts), read with the
 * other invoices of the same supplier in the same month: the threshold of
 * CGI art. 1671 A is on the month's withholding for one beneficiary. Kledg
 * takes the day of the invoice for the day of the payment.
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { isNonResidentWithholdingChoice } from '@/lib/tiers/rules'
import { calendarDayOf } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { isInvoiceWithholdingChoice, purchaseWithholdingOf, type PurchaseWithholding } from './non-resident-withholding'

type Db = Prisma.TransactionClient | typeof prisma

/** Other invoices of the supplier read in a month, at most. */
const MAX_MONTH_INVOICES = 500

export const WITHHOLDING_INVOICE_SELECT = {
  id: true,
  direction: true,
  typeCode: true,
  issueDate: true,
  sellerVatNumber: true,
  nonResidentWithholding: true,
  tiers: { select: { id: true, defaultAccountCode: true, vatNumber: true, nonResidentWithholding: true, nonCooperativeState: true, address: { select: { country: true } } } },
  lines: { select: { totalExclTax: true, accountCode: true, nature: true } },
} satisfies Prisma.InvoiceSelect

export type WithholdingInvoice = Prisma.InvoiceGetPayload<{ select: typeof WITHHOLDING_INVOICE_SELECT }>

const inputOf = (invoice: WithholdingInvoice, otherMonthWithholdingCents: number) => ({
  day: calendarDayOf(invoice.issueDate) as string,
  direction: invoice.direction,
  typeCode: invoice.typeCode,
  supplier: {
    country: invoice.tiers.address?.country ?? null,
    vatNumber: invoice.sellerVatNumber ?? invoice.tiers.vatNumber,
    choice: isNonResidentWithholdingChoice(invoice.tiers.nonResidentWithholding) ? invoice.tiers.nonResidentWithholding : null,
    nonCooperativeState: invoice.tiers.nonCooperativeState,
  },
  invoiceChoice: isInvoiceWithholdingChoice(invoice.nonResidentWithholding) ? invoice.nonResidentWithholding : null,
  // A line without an account takes the supplier's default one, as posting does
  lines: invoice.lines.map((l) => ({ totalExclTaxCents: parseCents(l.totalExclTax) ?? 0, accountCode: l.accountCode ?? invoice.tiers.defaultAccountCode, nature: l.nature })),
  otherMonthWithholdingCents,
})

/** The withholding on `invoice`, with the other invoices of its supplier in the same month for the threshold; null when none can be due. */
export async function invoiceWithholding(db: Db, companyId: string, invoice: WithholdingInvoice): Promise<PurchaseWithholding | null> {
  const alone = purchaseWithholdingOf(inputOf(invoice, 0))
  if (!alone || alone.status !== 'due') return alone
  const day = calendarDayOf(invoice.issueDate) as string
  const [year, month] = day.split('-').map(Number)
  const from = new Date(Date.UTC(year, month - 1, 1))
  const to = new Date(Date.UTC(year, month, 1))
  const others = await db.invoice.findMany({
    where: { companyId, tiersId: invoice.tiers.id, direction: 'PURCHASE', id: { not: invoice.id }, issueDate: { gte: from, lt: to } },
    select: WITHHOLDING_INVOICE_SELECT,
    orderBy: { issueDate: 'asc' },
    take: MAX_MONTH_INVOICES,
  })
  const otherCents = others.reduce((sum, other) => {
    const w = purchaseWithholdingOf(inputOf(other, 0))
    return sum + (w?.status === 'due' ? w.withholdingCents : 0)
  }, 0)
  return otherCents === 0 ? alone : purchaseWithholdingOf(inputOf(invoice, otherCents))
}
