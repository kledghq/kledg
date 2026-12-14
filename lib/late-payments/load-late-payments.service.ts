/**
 * The late payments of a company (docs/retards-de-paiement.md):
 * - its sales invoices to businesses paid after their due date, or due and
 *   still unpaid, with the penalties and the 40 € indemnity the customer owes
 *   (C. com. L441-10, II; D441-5), computed by rules.ts;
 * - its supplier invoices paid late or due and unpaid (L441-10, I; the fine
 *   of L441-16), and those whose due date goes beyond the general cap
 *   (maxPaymentDueDate of @kledg/law, lib/invoices/status.ts);
 * - whether the management report must give the payment delays of the
 *   suppliers and customers (paymentDelaysReport of @kledg/law, L441-14,
 *   D441-6): only when a statutory auditor certifies the accounts.
 *
 * Only posted invoices count: a draft has no due date the books know. A
 * credit note (381), a written off invoice and an invoice lettered without
 * any payment recorded (its payment day is not known) are left out.
 */

import type { Prisma } from '@prisma/client'
import { paymentDelaysReport } from '@kledg/law'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { calendarDayOf } from '@/lib/utils/date'
import { toCents } from '@/lib/utils/money'
import { maxDueDate } from '@/lib/invoices/status'
import { isProfessionalTiers, latePenalties, type LatePenalties, type PaymentOn } from './rules'
import { latePenaltyRate, paymentTermsFine, type LatePenaltyRate } from './law-missing'

/** Most invoices read at once (a bound, not a business rule). */
export const MAX_INVOICES = 5_000

const TIERS_LINE_WHERE = { OR: [{ account: { code: { startsWith: '40' } } }, { account: { code: { startsWith: '41' } } }] } satisfies Prisma.EntryLineWhereInput

const INVOICE_SELECT = {
  id: true,
  direction: true,
  number: true,
  issueDate: true,
  dueDate: true,
  totalInclTax: true,
  tiers: { select: { id: true, name: true, siren: true, vatNumber: true, email: true } },
  entry: { select: { lines: { where: TIERS_LINE_WHERE, select: { letteringCode: true } } } },
  payments: { select: { amount: true, entryLine: { select: { accountingEntry: { select: { date: true } } } } } },
} satisfies Prisma.InvoiceSelect

type InvoiceRow = Prisma.InvoiceGetPayload<{ select: typeof INVOICE_SELECT }>

export interface LateInvoice {
  invoiceId: string
  number: string | null
  tiers: { id: string; name: string; email: string | null }
  issueDate: string
  dueDate: string
  totalInclTaxCents: number
  /** The customer is a business (SIREN or VAT number known): the penalties and the indemnity apply. */
  professional: boolean
  late: LatePenalties
}

export interface SupplierInvoiceFlag extends LateInvoice {
  /** The due date goes beyond the general cap of L441-10, I (60 days, or 45 days end of month): the latest day it may carry. */
  beyondCap: string | null
}

export interface LatePaymentsView {
  asOf: string
  /** The rate of the conditions of sale (Company.latePenaltyRateBp), null: the legal rate. */
  agreedRateBp: number | null
  /** The rate that applies today. */
  rateToday: LatePenaltyRate
  customers: LateInvoice[]
  /** Totals of the customer invoices: penalties and indemnities due, all invoices together. */
  customerTotals: { penaltyCents: number; indemnityCents: number; outstandingCents: number }
  suppliers: SupplierInvoiceFlag[]
  supplierTotals: { lateCount: number; beyondCapCount: number; outstandingCents: number }
  /** Payment delays in the management report (paymentDelaysReport of @kledg/law); null when the law holds no version. */
  report: { required: boolean; certifiedAccounts: boolean; presentation: string } | null
  /** Highest administrative fine for terms beyond the caps (L441-16, a). */
  maxFineCents: number
}

const paymentsOf = (row: InvoiceRow): PaymentOn[] =>
  row.payments.map((p) => ({ date: calendarDayOf(p.entryLine.accountingEntry.date) as string, cents: toCents(p.amount) ?? 0 }))

/** Late, or due and unpaid, on `asOf`; null when on time, not yet due, or paid on a day Kledg does not know. */
export function lateOf(row: InvoiceRow, asOf: string, agreedRateBp: number | null): LateInvoice | null {
  const dueDate = calendarDayOf(row.dueDate) as string
  if (dueDate >= asOf) return null
  const total = toCents(row.totalInclTax) ?? 0
  if (total <= 0) return null
  const payments = paymentsOf(row)
  const paidCents = payments.reduce((s, p) => s + p.cents, 0)
  const lettered = row.entry?.lines.some((l) => l.letteringCode) ?? false
  // Lettered without the whole recorded as payments: Kledg does not know the day it was paid
  if (lettered && paidCents < total) return null
  const late = latePenalties({ amountCents: total, dueDate, payments, asOf, agreedRateBp })
  if (late.daysLate === 0) return null
  return {
    invoiceId: row.id,
    number: row.number,
    tiers: { id: row.tiers.id, name: row.tiers.name, email: row.tiers.email },
    issueDate: calendarDayOf(row.issueDate) as string,
    dueDate,
    totalInclTaxCents: total,
    professional: isProfessionalTiers(row.tiers),
    late,
  }
}

async function certifiedAccounts(companyId: string): Promise<boolean> {
  const approval = await prisma.accountsApproval.findFirst({ where: { companyId }, orderBy: { updatedAt: 'desc' }, select: { details: true } })
  return (approval?.details as Record<string, unknown> | null)?.hasAuditor === true
}

export async function loadLatePayments(companyId: string, options: { now?: Date } = {}): Promise<LatePaymentsView> {
  const asOf = todayParis(options.now)
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { latePenaltyRateBp: true, legalType: true } })
  if (!company) throw new NotFoundError('Société non trouvée')
  const agreedRateBp = company.latePenaltyRateBp
  const rows = await prisma.invoice.findMany({
    where: { companyId, entryId: { not: null }, writeOffEntryId: null, typeCode: { not: '381' }, dueDate: { lt: new Date(`${asOf}T00:00:00Z`) } },
    orderBy: { dueDate: 'asc' },
    take: MAX_INVOICES,
    select: INVOICE_SELECT,
  })
  const customers: LateInvoice[] = []
  const suppliers: SupplierInvoiceFlag[] = []
  for (const row of rows) {
    if (row.direction === 'SALE') {
      const late = lateOf(row, asOf, agreedRateBp)
      // Kledg computes what a business owes; a consumer owes neither (L441-10 governs dealings between professionals)
      if (late && late.professional) customers.push(late)
    } else {
      // The supplier's own rate is not known: the legal one
      const late = lateOf(row, asOf, null)
      const cap = maxDueDate(calendarDayOf(row.issueDate) as string)
      const due = calendarDayOf(row.dueDate) as string
      const beyondCap = cap !== null && due > cap ? cap : null
      if (late) suppliers.push({ ...late, beyondCap })
    }
  }
  // Supplier invoices not late yet whose due date already goes beyond the cap
  const futurePurchases = await prisma.invoice.findMany({
    where: { companyId, direction: 'PURCHASE', entryId: { not: null }, typeCode: { not: '381' }, dueDate: { gte: new Date(`${asOf}T00:00:00Z`) } },
    orderBy: { dueDate: 'asc' },
    take: MAX_INVOICES,
    select: INVOICE_SELECT,
  })
  for (const row of futurePurchases) {
    const issue = calendarDayOf(row.issueDate) as string
    const due = calendarDayOf(row.dueDate) as string
    const cap = maxDueDate(issue)
    if (cap === null || due <= cap) continue
    const total = toCents(row.totalInclTax) ?? 0
    suppliers.push({
      invoiceId: row.id,
      number: row.number,
      tiers: { id: row.tiers.id, name: row.tiers.name, email: row.tiers.email },
      issueDate: issue,
      dueDate: due,
      totalInclTaxCents: total,
      professional: isProfessionalTiers(row.tiers),
      late: latePenalties({ amountCents: total, dueDate: due, payments: paymentsOf(row), asOf, agreedRateBp: null }),
      beyondCap: cap,
    })
  }
  const certified = await certifiedAccounts(companyId)
  const law = paymentDelaysReport({ asOf, certifiedAccounts: certified })
  return {
    asOf,
    agreedRateBp,
    rateToday: latePenaltyRate({ day: asOf, agreedRateBp }),
    customers,
    customerTotals: {
      penaltyCents: customers.reduce((s, c) => s + c.late.penaltyCents, 0),
      indemnityCents: customers.reduce((s, c) => s + (c.late.indemnityCents ?? 0), 0),
      outstandingCents: customers.reduce((s, c) => s + c.late.outstandingCents, 0),
    },
    suppliers,
    supplierTotals: {
      lateCount: suppliers.filter((s) => s.late.daysLate > 0).length,
      beyondCapCount: suppliers.filter((s) => s.beyondCap !== null).length,
      outstandingCents: suppliers.reduce((s, c) => s + c.late.outstandingCents, 0),
    },
    report: law.applicable ? { required: law.required, certifiedAccounts: certified, presentation: law.presentation } : null,
    maxFineCents: paymentTermsFine({ legalPerson: company.legalType !== 'EI' }).maxFineCents,
  }
}
