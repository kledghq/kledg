/**
 * What the tax audit page shows (docs/controle-fiscal.md): where the
 * instance stores the invoices (LPF L102 C, storage-place.ts), the check
 * of their integrity (LPF L102 B bis, lib/invoices/integrity.ts), the
 * retention schedule of the fiscal years (C. com. L123-22, LPF L102 B,
 * lib/accounting-procedures/retention.ts) and the fiscal years whose
 * documents can be packed for the administration (export-audit-pack), and
 * the rules of an audit of the books on that day (audit-rules.ts: the FEC
 * at a vérification or an examen de comptabilité, its fine, the
 * documentation of the processing, the fine of the right of communication).
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { retentionSchedule, type RetentionSchedule } from '@/lib/accounting-procedures/retention'
import { verifyInvoicesIntegrity, type InvoicesIntegrityReport } from '@/lib/invoices/verify-invoices-integrity.service'
import { calendarDayOf } from '@/lib/utils/date'
import { invoiceStoragePlace, type InvoiceStoragePlace } from './storage-place'
import { auditRules, invoiceIntegrityRule, type AuditRules } from './audit-rules'

export interface TaxAuditView {
  today: string
  storagePlace: InvoiceStoragePlace
  /** LPF L102 B bis: required from requiredFrom; compliant is null before it. */
  integrity: InvoicesIntegrityReport & { requiredFrom: string; required: boolean; compliant: boolean | null }
  retention: RetentionSchedule
  fiscalYears: Array<{ id: string; year: number; startDate: string; endDate: string; isClosed: boolean }>
  communicationFineCents: number
  audit: AuditRules
}

export async function getTaxAudit(companyId: string, options: { now?: Date } = {}): Promise<TaxAuditView> {
  const today = todayParis(options.now)
  const company = await prisma.company.findFirst({ where: { id: companyId }, select: { id: true } })
  if (!company) throw new NotFoundError('Société non trouvée')
  const [rows, integrity] = await Promise.all([
    prisma.fiscalYear.findMany({ where: { companyId }, select: { id: true, year: true, startDate: true, endDate: true, isClosed: true }, orderBy: { startDate: 'desc' }, take: 100 }),
    verifyInvoicesIntegrity(companyId),
  ])
  const fiscalYears = rows.map((fy) => ({ id: fy.id, year: fy.year, startDate: calendarDayOf(fy.startDate) as string, endDate: calendarDayOf(fy.endDate) as string, isClosed: fy.isClosed }))
  const rule = invoiceIntegrityRule({ asOf: today, unsealed: integrity.unsealed, alteredInvoices: integrity.altered.length, alteredFiles: integrity.files.altered.length })
  const audit = auditRules(today)
  return {
    today,
    storagePlace: invoiceStoragePlace(today),
    integrity: { ...integrity, required: rule.required, requiredFrom: rule.requiredFrom, compliant: rule.compliant },
    retention: retentionSchedule([...fiscalYears].reverse(), today),
    fiscalYears,
    communicationFineCents: audit.communicationFineCents,
    audit,
  }
}
