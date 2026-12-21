/**
 * The e-reporting data of a company over a range of days: loads its sales
 * and their payments, and builds the report (e-reporting.ts). Scoped by the
 * company. Kledg prepares the data; it transmits nothing.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { calendarDay } from '@/lib/api/zod-fields'
import type { GeneratedFile } from '@/lib/api/download'
import { parseDeadlineSettings } from '@/lib/deadlines/settings'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { todayParis } from '@/lib/accounting/entry-date'
import { buildEReport, eReportCsv, eReportJson, eReportingInForce, E_REPORTING_TEXTS_MESSAGE, reportingRegime, type EReport, type ReportableInvoice } from './e-reporting'

const MAX_RANGE_DAYS = 366

export const EReportingQuerySchema = z
  .object({ from: calendarDay('Date de début invalide'), to: calendarDay('Date de fin invalide') })
  .refine((q) => q.from <= q.to, { message: 'La date de début doit précéder la date de fin', path: ['to'] })
  .refine((q) => (isoDateToUtc(q.to).getTime() - isoDateToUtc(q.from).getTime()) / 86_400_000 < MAX_RANGE_DAYS, { message: 'Une année au plus', path: ['to'] })
export type EReportingQuery = z.infer<typeof EReportingQuerySchema>

export const EReportingExportQuerySchema = z.object({ from: calendarDay('Date de début invalide'), to: calendarDay('Date de fin invalide'), format: z.enum(['json', 'csv']).default('json') })

const cents = (v: { toString(): string } | null) => parseCents(v) ?? 0

export async function loadEReporting(companyId: string, query: EReportingQuery): Promise<EReport> {
  if (query.from > query.to) throw new ValidationError('La date de début doit précéder la date de fin')
  if (!eReportingInForce(query.to)) throw new ValidationError(E_REPORTING_TEXTS_MESSAGE)
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { vatRegime: true, servicesVatOnDebits: true, deadlineSettings: true } })
  if (!company) throw new NotFoundError('Entreprise introuvable')
  const regime = reportingRegime({ vatRegime: company.vatRegime, quarterlyCa3: parseDeadlineSettings(company.deadlineSettings).vatCa3Frequency === 'quarterly' })
  const from = isoDateToUtc(query.from)
  const to = isoDateToUtc(query.to)
  // Sales issued in the range, and sales of services paid in it (their receipts are reported when received)
  const rows = await prisma.invoice.findMany({
    where: {
      companyId,
      direction: 'SALE',
      number: { not: null },
      OR: [{ issueDate: { gte: from, lte: to } }, { payments: { some: { entryLine: { accountingEntry: { date: { gte: from, lte: to } } } } } }],
    },
    orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
    select: {
      id: true,
      number: true,
      typeCode: true,
      issueDate: true,
      totalExclTax: true,
      totalVat: true,
      totalInclTax: true,
      buyerSiren: true,
      buyerVatNumber: true,
      tiers: { select: { name: true, siren: true, vatNumber: true, address: { select: { country: true } } } },
      lines: { select: { nature: true, vatRateBp: true, totalExclTax: true, vatExemption: true } },
      vatBreakdown: { select: { vatRateBp: true, baseAmount: true, vatAmount: true } },
      payments: { select: { amount: true, entryLine: { select: { accountingEntry: { select: { date: true } } } } } },
    },
  })
  const invoices: ReportableInvoice[] = rows.map((r) => ({
    id: r.id,
    number: r.number,
    typeCode: r.typeCode,
    issueDate: calendarDayOf(r.issueDate) as string,
    customer: { name: r.tiers?.name ?? 'Client', siren: r.tiers?.siren ?? r.buyerSiren, vatNumber: r.tiers?.vatNumber ?? r.buyerVatNumber, country: r.tiers?.address?.country ?? null },
    lines: r.lines.map((l) => ({ nature: l.nature, vatRateBp: l.vatRateBp, totalExclTaxCents: cents(l.totalExclTax), vatExemption: l.vatExemption })),
    breakdown: r.vatBreakdown.map((b) => ({ vatRateBp: b.vatRateBp, baseCents: cents(b.baseAmount), vatCents: cents(b.vatAmount) })),
    totalExclTaxCents: cents(r.totalExclTax),
    totalVatCents: cents(r.totalVat),
    totalInclTaxCents: cents(r.totalInclTax),
    payments: r.payments.flatMap((p) => {
      const paidOn = calendarDayOf(p.entryLine?.accountingEntry.date ?? null)
      return paidOn ? [{ paidOn, amountCents: cents(p.amount) }] : []
    }),
  }))
  return buildEReport({ regime, from: query.from, to: query.to, invoices, debitsOption: company.servicesVatOnDebits })
}

export async function exportEReporting(companyId: string, query: z.infer<typeof EReportingExportQuerySchema>, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const parsed = EReportingQuerySchema.safeParse({ from: query.from, to: query.to })
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Période invalide')
  const report = await loadEReporting(companyId, parsed.data)
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { name: true, siren: true } })
  const base = `e-reporting-${fileNamePart(company?.name)}-${query.from}-${query.to}`
  if (query.format === 'csv') return { content: '﻿' + eReportCsv(report), fileName: `${base}.csv`, contentType: 'text/csv; charset=utf-8' }
  const json = eReportJson(report, { siren: company?.siren ?? null, name: company?.name ?? '' }, todayParis(options.now))
  return { content: JSON.stringify(json, null, 2), fileName: `${base}.json`, contentType: 'application/json' }
}
