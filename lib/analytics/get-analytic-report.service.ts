/**
 * Analytic result of an axis over a fiscal year or a period of it (#197,
 * docs/analytique.md), and its Excel export.
 *
 * Same entries as the compte de résultat: the validated entries of the
 * fiscal year, closing entries excluded, on its class 6 and 7 accounts
 * (lib/reports/ledger/aggregate.ts, validatedLines). Each tag gets the
 * shares of the lines given to it; the rest of each account is "sans
 * étiquette", so the total is the result of the period.
 *
 * Views on the same figures, each reconciling with the result per tag:
 * - `monthly`: the result per tag and per calendar month of the period (the
 *   months of a row add up to its result);
 * - `compare`: the result per tag next to the previous fiscal year (the
 *   same days one year earlier when a part of the year is chosen);
 * - `crossAxisId`: the matrix of a second axis, tag A x tag B, whose rows
 *   are the result per tag of the axis and whose columns are the result per
 *   tag of the second axis, to the cent (lib/analytics/cross.ts).
 */

import ExcelJS from 'exceljs'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { getActiveFiscalYear } from '@/lib/accounting/fiscal-year-utils'
import { XLSX_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { validatedLines, type ValidatedLinesFilter } from '@/lib/reports/ledger/aggregate'
import { parseCalendarDay } from '@/lib/reports/ledger/query'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf, isoDateToUtc, toIsoDateUtc } from '@/lib/utils/date'
import { fromCents } from '@/lib/utils/money'
import { AXIS_NOT_FOUND } from './manage-analytics.service'
import {
  buildAnalyticComparison,
  buildAnalyticMonthly,
  buildAnalyticResult,
  monthLabel,
  monthsBetween,
  sameDayPreviousYear,
  type AnalyticComparisonResult,
  type AnalyticMonthly,
  type AnalyticResult,
} from './report'
import { CrossAccumulator, buildCrossResult, type AnalyticCrossResult, type AxisShare } from './cross'

const calendarDay = (label: string) =>
  z
    .string()
    .optional()
    .transform((value) => parseCalendarDay(value ?? null, label))

export const ANALYTIC_REPORT_VIEWS = ['total', 'monthly', 'compare'] as const
export type AnalyticReportView = (typeof ANALYTIC_REPORT_VIEWS)[number]

/**
 * ?axisId=&fiscalYearId=&startDate=&endDate= (the current fiscal year and
 * all of it by default), &view=total|monthly|compare, &crossAxisId= (a
 * second axis for the matrix).
 */
export const AnalyticReportQuerySchema = z.object({
  axisId: z.string({ error: "L'axe est requis : choisissez un axe analytique" }).min(1, "L'axe est requis : choisissez un axe analytique"),
  fiscalYearId: z.string().optional(),
  startDate: calendarDay('Date de début'),
  endDate: calendarDay('Date de fin'),
  view: z.enum(ANALYTIC_REPORT_VIEWS, { error: 'Vue inconnue : total, monthly ou compare' }).optional(),
  crossAxisId: z.string().min(1).max(64).optional(),
})
export type AnalyticReportQuery = z.infer<typeof AnalyticReportQuerySchema>

interface FiscalYearView {
  id: string
  year: number
  startDate: string
  endDate: string
  isClosed: boolean
}

interface PeriodView {
  startDate: string
  endDate: string
}

export interface AnalyticComparison extends Partial<AnalyticComparisonResult> {
  /** Null when the company has no fiscal year before this one. */
  previousFiscalYear: FiscalYearView | null
  previousPeriod: PeriodView | null
}

export interface AnalyticCross extends AnalyticCrossResult {
  /** The second axis, in columns. */
  axis: { id: string; name: string; archived: boolean }
}

export interface AnalyticReport extends AnalyticResult {
  axis: { id: string; name: string; archived: boolean }
  fiscalYear: FiscalYearView
  period: PeriodView
  view: AnalyticReportView
  /** With view=monthly. */
  monthly?: AnalyticMonthly
  /** With view=compare. */
  comparison?: AnalyticComparison
  /** With crossAxisId. */
  cross?: AnalyticCross
}

const toNumber = (value: bigint | number | null) => (value === null ? 0 : Number(value))

type AxisWithTags = { id: string; name: string; archivedAt: Date | null; tags: Array<{ id: string; name: string; archivedAt: Date | null }> }

async function findAxis(companyId: string, axisId: string): Promise<AxisWithTags> {
  const axis = await prisma.analyticAxis.findFirst({
    where: { id: axisId, companyId },
    select: { id: true, name: true, archivedAt: true, tags: { select: { id: true, name: true, archivedAt: true } } },
  })
  if (!axis) throw new NotFoundError(AXIS_NOT_FOUND)
  return axis
}

const untaggedLabel = (axis: { name: string }) => `Sans étiquette (${axis.name})`
const tagsOf = (axis: AxisWithTags) => axis.tags.map((t) => ({ id: t.id, name: t.name, archived: t.archivedAt !== null }))
const fiscalYearView = (fy: { id: string; year: number; startDate: Date; endDate: Date; isClosed: boolean }): FiscalYearView => ({
  id: fy.id,
  year: fy.year,
  startDate: calendarDayOf(fy.startDate)!,
  endDate: calendarDayOf(fy.endDate)!,
  isClosed: fy.isClosed,
})

/** The lines of the report: validated entries of the period, closing entries excluded. */
function scopeOf(companyId: string, fiscalYearId: string, from: Date, to: Date): ValidatedLinesFilter {
  return { companyId, fiscalYearId, from, to, excludeClosingEntries: true }
}

/** SQL condition: the line `l` is on a class 6 or 7 account (the only ones with shares). */
const ON_RESULT_ACCOUNT = Prisma.sql`EXISTS (SELECT 1 FROM "accounts" acc WHERE acc."id" = l."accountId" AND (acc."code" LIKE '6%' OR acc."code" LIKE '7%'))`

async function resultAccounts(scope: ValidatedLinesFilter, ids: string[]) {
  if (ids.length === 0) return []
  return prisma.account.findMany({
    where: { companyId: scope.companyId, fiscalYearId: scope.fiscalYearId, id: { in: ids }, OR: [{ code: { startsWith: '6' } }, { code: { startsWith: '7' } }] },
    select: { id: true, code: true, label: true },
  })
}

/** The result per tag of an axis over the lines of a scope. */
async function periodResult(scope: ValidatedLinesFilter, axis: AxisWithTags): Promise<AnalyticResult> {
  const [accountRows, allocationRows] = await Promise.all([
    prisma.$queryRaw<Array<{ accountId: string; total: bigint | null }>>`
      SELECT l."accountId" AS "accountId", SUM((l."debit" - l."credit") * 100)::bigint AS total
      ${validatedLines(scope)}
      GROUP BY l."accountId"
    `,
    prisma.$queryRaw<Array<{ tagId: string; accountId: string; total: bigint | null }>>`
      SELECT al."tagId" AS "tagId", v."accountId" AS "accountId", SUM(al."amount" * 100)::bigint AS total
      FROM "entry_line_allocations" al
      JOIN (SELECT l."id", l."accountId" ${validatedLines(scope)}) v ON v."id" = al."entryLineId"
      WHERE al."axisId" = ${axis.id} AND al."companyId" = ${scope.companyId}
      GROUP BY al."tagId", v."accountId"
    `,
  ])
  const accounts = await resultAccounts(scope, accountRows.map((r) => r.accountId))
  const totals = new Map(accountRows.map((r) => [r.accountId, toNumber(r.total)]))
  return buildAnalyticResult({
    accounts: accounts.map((a) => ({ accountId: a.id, code: a.code, label: a.label, totalCents: totals.get(a.id) ?? 0 })),
    allocations: allocationRows.map((r) => ({ tagId: r.tagId, accountId: r.accountId, cents: toNumber(r.total) })),
    tags: tagsOf(axis),
    unallocatedLabel: untaggedLabel(axis),
  })
}

/**
 * The result per tag of each calendar month of the period: the totals of
 * periodResult grouped by month of the entry date, like
 * sumAccountTotalsByMonth (dates at midnight UTC, so `to_char` reads the
 * calendar day's month whatever the session timezone), the tag shares
 * included in the same query shape.
 */
async function monthlyResults(scope: ValidatedLinesFilter, axis: AxisWithTags, months: string[]): Promise<Array<{ month: string; result: AnalyticResult }>> {
  const [accountRows, allocationRows] = await Promise.all([
    prisma.$queryRaw<Array<{ accountId: string; month: string; total: bigint | null }>>`
      SELECT l."accountId" AS "accountId", to_char(e."date", 'YYYY-MM') AS month, SUM((l."debit" - l."credit") * 100)::bigint AS total
      ${validatedLines(scope)}
      GROUP BY 1, 2
    `,
    prisma.$queryRaw<Array<{ tagId: string; accountId: string; month: string; total: bigint | null }>>`
      SELECT al."tagId" AS "tagId", v."accountId" AS "accountId", v.month AS month, SUM(al."amount" * 100)::bigint AS total
      FROM "entry_line_allocations" al
      JOIN (SELECT l."id", l."accountId", to_char(e."date", 'YYYY-MM') AS month ${validatedLines(scope)}) v ON v."id" = al."entryLineId"
      WHERE al."axisId" = ${axis.id} AND al."companyId" = ${scope.companyId}
      GROUP BY 1, 2, 3
    `,
  ])
  const accounts = await resultAccounts(scope, [...new Set(accountRows.map((r) => r.accountId))])
  return months.map((month) => {
    const totals = new Map(accountRows.filter((r) => r.month === month).map((r) => [r.accountId, toNumber(r.total)]))
    return {
      month,
      result: buildAnalyticResult({
        accounts: accounts.map((a) => ({ accountId: a.id, code: a.code, label: a.label, totalCents: totals.get(a.id) ?? 0 })),
        allocations: allocationRows.filter((r) => r.month === month).map((r) => ({ tagId: r.tagId, accountId: r.accountId, cents: toNumber(r.total) })),
        tags: tagsOf(axis),
        unallocatedLabel: untaggedLabel(axis),
      }),
    }
  })
}

/** Lines read per query by crossMatrix: the memory used stays bounded whatever the size of the year. */
export const CROSS_BATCH_SIZE = 2000

const parseShares = (values: string[]): AxisShare[] =>
  values.map((value) => {
    const [key, cents] = value.split(':')
    return { key, cents: Number(cents) }
  })

/**
 * The matrix of two axes over the lines of a scope. A line with a share on
 * neither axis goes whole to (sans étiquette, sans étiquette), summed by
 * PostgreSQL. The other lines are read in batches of CROSS_BATCH_SIZE (by
 * id) with their shares on both axes and split by crossSplitLine, whose
 * rounding keeps the rows and the columns equal to the single-axis results.
 */
async function crossMatrix(scope: ValidatedLinesFilter, axisA: AxisWithTags, axisB: AxisWithTags, batchSize: number): Promise<CrossAccumulator> {
  const cells = new CrossAccumulator()
  const { companyId } = scope
  const shared = Prisma.sql`EXISTS (SELECT 1 FROM "entry_line_allocations" x WHERE x."entryLineId" = l."id" AND x."companyId" = ${companyId} AND x."axisId" IN (${axisA.id}, ${axisB.id}))`
  const [untouched] = await prisma.$queryRaw<Array<{ total: bigint | null }>>`
    SELECT SUM((l."debit" - l."credit") * 100)::bigint AS total
    ${validatedLines(scope)}
      AND ${ON_RESULT_ACCOUNT}
      AND NOT ${shared}
  `
  cells.add('', '', toNumber(untouched?.total ?? null))

  const sharesOf = (axisId: string) => Prisma.sql`ARRAY(
    SELECT x."tagId" || ':' || ((x."amount" * 100)::bigint)::text
    FROM "entry_line_allocations" x
    WHERE x."entryLineId" = l."id" AND x."companyId" = ${companyId} AND x."axisId" = ${axisId}
    ORDER BY x."tagId"
  )`
  let cursor = ''
  for (;;) {
    const lines = await prisma.$queryRaw<Array<{ id: string; amount: bigint; sharesA: string[]; sharesB: string[] }>>`
      SELECT l."id" AS id, ((l."debit" - l."credit") * 100)::bigint AS amount, ${sharesOf(axisA.id)} AS "sharesA", ${sharesOf(axisB.id)} AS "sharesB"
      ${validatedLines(scope)}
        AND ${ON_RESULT_ACCOUNT}
        AND ${shared}
        AND l."id" > ${cursor}
      ORDER BY l."id"
      LIMIT ${batchSize}
    `
    for (const line of lines) cells.addLine(Number(line.amount), parseShares(line.sharesA), parseShares(line.sharesB))
    if (lines.length < batchSize) break
    cursor = lines[lines.length - 1].id
  }
  return cells
}

export async function getAnalyticReport(companyId: string, query: AnalyticReportQuery, options: { crossBatchSize?: number } = {}): Promise<AnalyticReport> {
  const axis = await findAxis(companyId, query.axisId)
  if (query.crossAxisId === axis.id) throw new ValidationError('Choisissez un second axe différent du premier pour le croisement.')
  const crossAxis = query.crossAxisId ? await findAxis(companyId, query.crossAxisId) : null
  const fiscalYear = query.fiscalYearId
    ? await prisma.fiscalYear.findFirst({ where: { id: query.fiscalYearId, companyId } })
    : await getActiveFiscalYear(companyId)
  if (!fiscalYear) {
    if (query.fiscalYearId) throw new NotFoundError('Exercice fiscal introuvable')
    throw new ConflictError("Aucun exercice ouvert\u00a0: choisissez l'exercice du rapport.")
  }
  const from = query.startDate ?? fiscalYear.startDate
  const to = query.endDate ?? fiscalYear.endDate
  if (from > to) throw new ValidationError('La date de début est après la date de fin.')
  const period = { startDate: toIsoDateUtc(from), endDate: toIsoDateUtc(to) }
  const view = query.view ?? 'total'

  const scope = scopeOf(companyId, fiscalYear.id, from, to)
  const result = await periodResult(scope, axis)
  const report: AnalyticReport = {
    axis: { id: axis.id, name: axis.name, archived: axis.archivedAt !== null },
    fiscalYear: fiscalYearView(fiscalYear),
    period,
    view,
    ...result,
  }

  if (view === 'monthly') {
    report.monthly = buildAnalyticMonthly(result, await monthlyResults(scope, axis, monthsBetween(period.startDate, period.endDate)))
  }

  if (view === 'compare') {
    const previous = await prisma.fiscalYear.findFirst({ where: { companyId, endDate: { lt: fiscalYear.startDate } }, orderBy: { endDate: 'desc' } })
    if (!previous) {
      report.comparison = { previousFiscalYear: null, previousPeriod: null }
    } else {
      const previousYear = fiscalYearView(previous)
      // The whole previous year, or the same days one year earlier within it
      const wholeYear = !query.startDate && !query.endDate
      const clamp = (day: string) => (day < previousYear.startDate ? previousYear.startDate : day > previousYear.endDate ? previousYear.endDate : day)
      const previousPeriod = wholeYear
        ? { startDate: previousYear.startDate, endDate: previousYear.endDate }
        : { startDate: clamp(sameDayPreviousYear(period.startDate)), endDate: clamp(sameDayPreviousYear(period.endDate)) }
      const previousResult = await periodResult(scopeOf(companyId, previous.id, isoDateToUtc(previousPeriod.startDate), isoDateToUtc(previousPeriod.endDate)), axis)
      report.comparison = { previousFiscalYear: previousYear, previousPeriod, ...buildAnalyticComparison(result, previousResult) }
    }
  }

  if (crossAxis) {
    const [crossAxisResult, cells] = await Promise.all([periodResult(scope, crossAxis), crossMatrix(scope, axis, crossAxis, options.crossBatchSize ?? CROSS_BATCH_SIZE)])
    const tagNames = new Map([...tagsOf(axis), ...tagsOf(crossAxis)].map((t) => [t.id, { name: t.name, archived: t.archived }]))
    report.cross = {
      axis: { id: crossAxis.id, name: crossAxis.name, archived: crossAxis.archivedAt !== null },
      ...buildCrossResult({
        cells,
        headersA: result.rows,
        headersB: crossAxisResult.rows,
        untaggedA: untaggedLabel(axis),
        untaggedB: untaggedLabel(crossAxis),
        tagNames,
      }),
    }
  }
  return report
}

const EUROS = '#,##0.00;-#,##0.00'
const euroColumns = (count: number) => Array.from({ length: count }, () => ({ width: 16, style: { numFmt: EUROS } }))
const tagLabel = (row: { name: string; archived: boolean }) => (row.archived ? `${row.name} (archivée)` : row.name)

/** The report as an Excel workbook: the result per tag, the detail per account, and the sheet of each view asked. */
export async function generateAnalyticReportExcel(report: AnalyticReport): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  const title = `Résultat analytique, axe ${report.axis.name}, du ${report.period.startDate} au ${report.period.endDate} (exercice ${report.fiscalYear.year})`

  const summary = workbook.addWorksheet('Résultat par étiquette')
  summary.addRow([title]).font = { bold: true }
  summary.addRow([])
  summary.addRow(['Étiquette', 'Produits', 'Charges', 'Résultat']).font = { bold: true }
  for (const row of report.rows) {
    summary.addRow([tagLabel(row), fromCents(row.produitsCents), fromCents(row.chargesCents), fromCents(row.resultatCents)])
  }
  summary.addRow(['Total', fromCents(report.totals.produitsCents), fromCents(report.totals.chargesCents), fromCents(report.totals.resultatCents)]).font = { bold: true }
  summary.columns = [{ width: 40 }, ...euroColumns(3)]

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
  detail.columns = [{ width: 32 }, { width: 12 }, { width: 40 }, ...euroColumns(2)]

  if (report.monthly) {
    const monthly = report.monthly
    const sheet = workbook.addWorksheet('Résultat par mois')
    sheet.addRow([title]).font = { bold: true }
    sheet.addRow([])
    sheet.addRow(['Étiquette', ...monthly.months.map(monthLabel), 'Total']).font = { bold: true }
    for (const row of monthly.rows) sheet.addRow([tagLabel(row), ...row.monthsCents.map(fromCents), fromCents(row.resultatCents)])
    sheet.addRow(['Total', ...monthly.totals.monthsCents.map(fromCents), fromCents(monthly.totals.resultatCents)]).font = { bold: true }
    sheet.columns = [{ width: 40 }, ...euroColumns(monthly.months.length + 1)]
  }

  const comparison = report.comparison
  if (comparison?.previousFiscalYear && comparison.previousPeriod && comparison.rows && comparison.totals) {
    const sheet = workbook.addWorksheet('Comparaison N-1')
    sheet.addRow([`${title}, comparé au ${comparison.previousPeriod.startDate} au ${comparison.previousPeriod.endDate} (exercice ${comparison.previousFiscalYear.year})`]).font = { bold: true }
    sheet.addRow([])
    sheet.addRow(['Étiquette', 'Produits N', 'Charges N', 'Résultat N', 'Produits N-1', 'Charges N-1', 'Résultat N-1', 'Variation du résultat']).font = { bold: true }
    for (const row of comparison.rows) {
      sheet.addRow([
        tagLabel(row),
        ...[row.current.produitsCents, row.current.chargesCents, row.current.resultatCents, row.previous.produitsCents, row.previous.chargesCents, row.previous.resultatCents, row.variationCents].map(fromCents),
      ])
    }
    const t = comparison.totals
    sheet.addRow(['Total', ...[t.current.produitsCents, t.current.chargesCents, t.current.resultatCents, t.previous.produitsCents, t.previous.chargesCents, t.previous.resultatCents, t.variationCents].map(fromCents)]).font = { bold: true }
    sheet.columns = [{ width: 40 }, ...euroColumns(7)]
  }

  if (report.cross) {
    const cross = report.cross
    const sheet = workbook.addWorksheet('Croisement')
    sheet.addRow([`${title}, croisé avec l'axe ${cross.axis.name} (résultat)`]).font = { bold: true }
    sheet.addRow([])
    sheet.addRow([`${report.axis.name} / ${cross.axis.name}`, ...cross.columns.map(tagLabel), 'Total']).font = { bold: true }
    for (const row of cross.rows) sheet.addRow([tagLabel(row), ...row.cellsCents.map(fromCents), fromCents(row.resultatCents)])
    sheet.addRow(['Total', ...cross.totals.cellsCents.map(fromCents), fromCents(cross.totals.resultatCents)]).font = { bold: true }
    sheet.columns = [{ width: 40 }, ...euroColumns(cross.columns.length + 1)]
  }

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
