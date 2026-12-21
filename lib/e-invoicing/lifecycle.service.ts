/**
 * The life cycle statuses of an invoice: the ones recorded (from the
 * platform, typed by the user), and the "encaissée" statuses Kledg derives
 * from the payments matched with a sale of services (lifecycle.ts). Scoped
 * by the company: an invoice of another company is a 404.
 */

import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { calendarDay } from '@/lib/api/zod-fields'
import { todayParis } from '@/lib/accounting/entry-date'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { LIFECYCLE_STATUSES, type LifecycleStatus } from './law-missing'
import { derivedReceipts, statusLabel, statusRefusal } from './lifecycle'

export const RecordStatusBodySchema = z.object({
  status: z.enum(LIFECYCLE_STATUSES, { error: 'Statut inconnu' }),
  occurredOn: calendarDay('Date du statut invalide'),
  reason: z.string().trim().max(500, '500 caractères au plus').nullable().optional(),
  amountCents: z.number().int().positive().nullable().optional(),
})
export type RecordStatusBody = z.infer<typeof RecordStatusBodySchema>

export interface StatusEventView {
  id: string | null
  status: LifecycleStatus
  label: string
  occurredOn: string
  source: 'platform' | 'user' | 'kledg'
  reason: string | null
  amountCents: number | null
}

const INVOICE_SELECT = {
  id: true,
  direction: true,
  typeCode: true,
  number: true,
  totalInclTax: true,
  lines: { select: { nature: true, vatRateBp: true, totalExclTax: true } },
  vatBreakdown: { select: { vatRateBp: true, baseAmount: true, vatAmount: true } },
  payments: { select: { amount: true, entryLine: { select: { accountingEntry: { select: { date: true } } } } } },
} satisfies Prisma.InvoiceSelect

type InvoiceRow = Prisma.InvoiceGetPayload<{ select: typeof INVOICE_SELECT }>

const cents = (v: { toString(): string } | null) => parseCents(v) ?? 0

/** The "encaissée" statuses of a sale of services, from its payments (none with the option for debits). */
export function receiptStatuses(invoice: InvoiceRow, debitsOption: boolean): StatusEventView[] {
  if (invoice.direction !== 'SALE' || invoice.typeCode === '381') return []
  return derivedReceipts({
    payments: invoice.payments.map((p) => ({ paidOn: calendarDayOf(p.entryLine?.accountingEntry.date ?? null) ?? '', amountCents: cents(p.amount) })).filter((p) => p.paidOn),
    lines: invoice.lines.map((l) => ({ nature: l.nature, vatRateBp: l.vatRateBp, totalExclTaxCents: cents(l.totalExclTax) })),
    breakdown: invoice.vatBreakdown.map((b) => ({ vatRateBp: b.vatRateBp, baseCents: cents(b.baseAmount), vatCents: cents(b.vatAmount) })),
    totalInclTaxCents: cents(invoice.totalInclTax),
    debitsOption,
  }).map((r) => ({ id: null, status: 'encaissee', label: statusLabel('encaissee'), occurredOn: r.paidOn, source: 'kledg', reason: null, amountCents: r.amountCents }))
}

async function loadInvoice(companyId: string, invoiceId: string) {
  const invoice = await prisma.invoice.findFirst({ where: { id: invoiceId, companyId }, select: INVOICE_SELECT })
  if (!invoice) throw new NotFoundError('Facture introuvable')
  return invoice
}

export async function listInvoiceStatuses(companyId: string, invoiceId: string): Promise<{ invoiceId: string; statuses: StatusEventView[] }> {
  // The invoice first: a 404 before any other read
  const invoice = await loadInvoice(companyId, invoiceId)
  const [company, events] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { servicesVatOnDebits: true } }),
    prisma.eInvoiceStatusEvent.findMany({ where: { companyId, invoiceId }, orderBy: [{ occurredOn: 'asc' }, { createdAt: 'asc' }] }),
  ])
  const recorded: StatusEventView[] = events.map((e) => ({
    id: e.id,
    status: e.status as LifecycleStatus,
    label: statusLabel(e.status),
    occurredOn: calendarDayOf(e.occurredOn) as string,
    source: e.source as StatusEventView['source'],
    reason: e.reason,
    amountCents: e.amount === null ? null : cents(e.amount),
  }))
  // A receipt already recorded (by the platform or the user) on the same day is not derived again
  const derived = receiptStatuses(invoice, company?.servicesVatOnDebits ?? false).filter((d) => !recorded.some((r) => r.status === 'encaissee' && r.occurredOn === d.occurredOn))
  const statuses = [...recorded, ...derived].sort((a, b) => a.occurredOn.localeCompare(b.occurredOn))
  return { invoiceId, statuses }
}

/** Records a status the user read on the platform (source "user"), or one the connector received (source "platform", with its ref). */
export async function recordInvoiceStatus(
  companyId: string,
  invoiceId: string,
  body: RecordStatusBody,
  options: { userId?: string | null; source?: 'user' | 'platform'; platformRef?: string | null } = {},
): Promise<StatusEventView> {
  const invoice = await loadInvoice(companyId, invoiceId)
  const reason = body.reason?.trim() || null
  const amountCents = body.amountCents ?? null
  const refusal = statusRefusal({ direction: invoice.direction, status: body.status, reason, amountCents })
  if (refusal) throw new ValidationError(refusal)
  if (body.occurredOn > todayParis()) throw new ValidationError('La date du statut ne peut pas être dans le futur.')
  try {
    const row = await prisma.eInvoiceStatusEvent.create({
      data: {
        companyId,
        invoiceId,
        status: body.status,
        occurredOn: isoDateToUtc(body.occurredOn),
        source: options.source ?? 'user',
        reason,
        amount: amountCents === null ? null : centsToDecimal(amountCents),
        platformRef: options.platformRef ?? null,
        createdById: options.userId ?? null,
      },
    })
    await writeAuditLog('info', `E-invoice status recorded (${body.status})`, { action: 'RECORD_E_INVOICE_STATUS', companyId, metadata: { invoiceId, eventId: row.id, status: body.status, source: row.source } })
    return { id: row.id, status: body.status, label: statusLabel(body.status), occurredOn: body.occurredOn, source: row.source as StatusEventView['source'], reason, amountCents }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictError('Ce statut de la plateforme est déjà enregistré.')
    throw error
  }
}

export async function deleteInvoiceStatus(companyId: string, invoiceId: string, eventId: string): Promise<{ id: string }> {
  const row = await prisma.eInvoiceStatusEvent.findFirst({ where: { id: eventId, companyId, invoiceId }, select: { id: true, source: true, status: true } })
  if (!row) throw new NotFoundError('Statut introuvable')
  if (row.source === 'platform') throw new ValidationError('Un statut reçu de la plateforme ne se supprime pas.')
  await prisma.eInvoiceStatusEvent.delete({ where: { id: row.id } })
  await writeAuditLog('info', `E-invoice status deleted (${row.status})`, { action: 'DELETE_E_INVOICE_STATUS', companyId, metadata: { invoiceId, eventId } })
  return { id: row.id }
}
