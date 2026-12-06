/**
 * Analytic result of an axis over a fiscal year or a period of it (#197,
 * docs/analytique.md), and its Excel export.
 *
 * Same entries as the compte de résultat: the validated entries of the
 * fiscal year, closing entries excluded, on its class 6 and 7 accounts
 * (lib/reports/ledger/aggregate.ts, validatedLines). Each tag gets the
 * shares of the lines given to it; the rest of each account is "sans
 * étiquette", so the total is the result of the period.
 */

import ExcelJS from 'exceljs'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { getActiveFiscalYear } from '@/lib/accounting/fiscal-year-utils'
import { XLSX_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { validatedLines } from '@/lib/reports/ledger/aggregate'
import { parseCalendarDay } from '@/lib/reports/ledger/query'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf, toIsoDateUtc } from '@/lib/utils/date'
import { fromCents } from '@/lib/utils/money'
import { AXIS_NOT_FOUND } from './manage-analytics.service'
import { buildAnalyticResult, type AnalyticResult } from './report'

const calendarDay = (label: string) =>
  z
    .string()
    .optional()
    .transform((value) => parseCalendarDay(value ?? null, label))

/** ?axisId=&fiscalYearId=&startDate=&endDate= (the current fiscal year and all of it by default). */
export const AnalyticReportQuerySchema = z.object({
  axisId: z.string({ error: "L'axe est requis\u00a0: choisissez un axe analytique" }).min(1, "L'axe est requis\u00a0: choisissez un axe analytique"),
  fiscalYearId: z.string().optional(),
  startDate: calendarDay('Date de début'),
  endDate: calendarDay('Date de fin'),
})
export type AnalyticReportQuery = z.infer<typeof AnalyticReportQuerySchema>

export interface AnalyticReport extends AnalyticResult {
  axis: { id: string; name: string; archived: boolean }
  fiscalYear: { id: string; year: number; startDate: string; endDate: string; isClosed: boolean }
  period: { startDate: string; endDate: string }
}

const toNumber = (value: bigint | number | null) => (value === null ? 0 : Number(value))

export async function getAnalyticReport(companyId: string, query: AnalyticReportQuery): Promise<AnalyticReport> {
  const axis = await prisma.analyticAxis.findFirst({
    where: { id: query.axisId, companyId },
    select: { id: true, name: true, archivedAt: true, tags: { select: { id: true, name: true, archivedAt: true } } },
  })
  if (!axis) throw new NotFoundError(AXIS_NOT_FOUND)
  const fiscalYear = query.fiscalYearId
    ? await prisma.fiscalYear.findFirst({ where: { id: query.fiscalYearId, companyId } })
    : await getActiveFiscalYear(companyId)
  if (!fiscalYear) {
    if (query.fiscalYearId) throw new NotFoundError('Exercice fiscal introuvable')
    throw new ConflictError("Aucun exercice ouvert : choisissez l'exercice du rapport.")
  }
  const from = query.startDate ?? fiscalYear.startDate
  const to = query.endDate ?? fiscalYear.endDate
  if (from > to) throw new ValidationError('La date de début est après la date de fin.')

  const filter = { companyId, fiscalYearId: fiscalYear.id, from, to, excludeClosingEntries: true }
  const [accountRows, allocationRows] = await Promise.all([
    prisma.$queryRaw<Array<{ accountId: string; total: bigint | null }>>`
      SELECT l."accountId" AS "accountId", SUM((l."debit" - l."credit") * 100)::bigint AS total
      ${validatedLines(filter)}
      GROUP BY l."accountId"
    `,
    prisma.$queryRaw<Array<{ tagId: string; accountId: string; total: bigint | null }>>`
      SELECT al."tagId" AS "tagId", v."accountId" AS "accountId", SUM(al."amount" * 100)::bigint AS total
      FROM "entry_line_allocations" al
      JOIN (SELECT l."id", l."accountId" ${validatedLines(filter)}) v ON v."id" = al."entryLineId"
      WHERE al."axisId" = ${axis.id} AND al."companyId" = ${companyId}
      GROUP BY al."tagId", v."accountId"
    `,
  ])
  const accounts = await prisma.account.findMany({
    where: { companyId, fiscalYearId: fiscalYear.id, id: { in: accountRows.map((r) => r.accountId) }, OR: [{ code: { startsWith: '6' } }, { code: { startsWith: '7' } }] },
    select: { id: true, code: true, label: true },
  })
  const totals = new Map(accountRows.map((r) => [r.accountId, toNumber(r.total)]))
  const result = buildAnalyticResult({
    accounts: accounts.map((a) => ({ accountId: a.id, code: a.code, label: a.label, totalCents: totals.get(a.id) ?? 0 })),
    allocations: allocationRows.map((r) => ({ tagId: r.tagId, accountId: r.accountId, cents: toNumber(r.total) })),
    tags: axis.tags.map((t) => ({ id: t.id, name: t.name, archived: t.archivedAt !== null })),
    unallocatedLabel: `Sans étiquette (${axis.name})`,
  })
  return {
    axis: { id: axis.id, name: axis.name, archived: axis.archivedAt !== null },
    fiscalYear: {
      id: fiscalYear.id,
      year: fiscalYear.year,
      startDate: calendarDayOf(fiscalYear.startDate)!,
      endDate: calendarDayOf(fiscalYear.endDate)!,
      isClosed: fiscalYear.isClosed,
    },
    period: { startDate: toIsoDateUtc(from), endDate: toIsoDateUtc(to) },
    ...result,
  }
}

const EUROS = '#,##0.00;-#,##0.00'

/** The report as an Excel workbook: one sheet per tag total, one with the detail per account. */
export async function generateAnalyticReportExcel(report: AnalyticReport): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  const title = `Résultat analytique, axe ${report.axis.name}, du ${report.period.startDate} au ${report.period.endDate} (exercice ${report.fiscalYear.year})`

  const summary = workbook.addWorksheet('Résultat par étiquette')
  summary.addRow([title]).font = { bold: true }
  summary.addRow([])
  summary.addRow(['Étiquette', 'Produits', 'Charges', 'Résultat']).font = { bold: true }
  for (const row of report.rows) {
    summary.addRow([row.archived ? `${row.name} (archivée)` : row.name, fromCents(row.produitsCents), fromCents(row.chargesCents), fromCents(row.resultatCents)])
  }
  summary.addRow(['Total', fromCents(report.totals.produitsCents), fromCents(report.totals.chargesCents), fromCents(report.totals.resultatCents)]).font = { bold: true }
  summary.columns = [{ width: 40 }, { width: 16, style: { numFmt: EUROS } }, { width: 16, style: { numFmt: EUROS } }, { width: 16, style: { numFmt: EUROS } }]

  const detail = workbook.addWorksheet('Détail par compte')
  detail.addRow([title]).font = { bold: true }
  detail.addRow([])
  detail.addRow(['Étiquette', 'Compte', 'Libellé', 'Produits', 'Charges']).font = { bold: true }
  for (const row of report.rows) {
    for (const account of row.accounts) {
      const amount = fromCents(account.amountCents)
      detail.addRow([row.name, account.code, account.label, account.side === 'produits' ? amount : null, account.side === 'charges' ? amount : null])
    }
  }
  detail.columns = [{ width: 32 }, { width: 12 }, { width: 40 }, { width: 16, style: { numFmt: EUROS } }, { width: 16, style: { numFmt: EUROS } }]

  return Buffer.from((await workbook.xlsx.writeBuffer()) as ArrayBuffer)
}

/** GET /api/reports/analytic/export-excel: the report of the screen as a workbook named after the company and the axis. */
export async function exportAnalyticReportExcel(companyId: string, query: AnalyticReportQuery, now = new Date()): Promise<GeneratedFile> {
  const report = await getAnalyticReport(companyId, query)
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { name: true } })
  const content = await generateAnalyticReportExcel(report)
  return {
    content,
    fileName: `Analytique_${fileNamePart(report.axis.name)}_${fileNamePart(company?.name)}_${toIsoDateUtc(now)}.xlsx`,
    contentType: XLSX_CONTENT_TYPE,
  }
}
