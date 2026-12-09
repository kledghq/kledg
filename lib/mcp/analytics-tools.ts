/**
 * Read tools of analytic accounting (#197, docs/analytique.md):
 * list_analytic_axes (axes and tags, with their ids for set_entry_analytics),
 * get_entry_analytics (the tags of each line of an entry) and
 * get_analytic_report (the result per tag of an axis, per month, against
 * the previous fiscal year, crossed with a second axis). Same rights as the
 * web UI: the company guard, then the services scope everything by company.
 * Amounts in euros.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { READ_ONLY, describeTool } from '@/lib/mcp/tool-meta'
import { parseInput } from '@/lib/api/zod-fields'
import { listAnalyticAxes } from '@/lib/analytics/manage-analytics.service'
import { getEntryAnalytics } from '@/lib/analytics/set-entry-analytics.service'
import { LinesToTagQuerySchema, listLinesToTag } from '@/lib/analytics/lines-to-tag.service'
import { ANALYTIC_REPORT_VIEWS, AnalyticReportQuerySchema, getAnalyticReport } from '@/lib/analytics/get-analytic-report.service'
import { shareToPercent } from '@/lib/analytics/allocations'
import { fromCents } from '@/lib/utils/money'

const companyId = z.string().describe('Company id, from list_companies.')
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format attendu\u00a0: AAAA-MM-JJ')
const NEVER_WRITES = 'changes the tags, the entries or the books (read only).'

export function registerAnalyticsReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'list_analytic_axes',
    {
      title: 'Axes et étiquettes analytiques',
      description: describeTool({
        summary:
          'Lists the analytic axes of a company (Projet, Activité, Établissement...) with their tags: ids (for set_entry_analytics and get_analytic_report), names, whether archived (an archived tag keeps its lines but takes no new one) and the number of entry lines each tag splits; per axis also its allocation keys (keyId for set_entry_analytics, split in percent, rules using it).',
        access: 'read',
        permission: { entries: ['read'] },
        amounts: 'none',
        never: NEVER_WRITES,
      }),
      inputSchema: z.object({ companyId, includeArchived: z.boolean().default(false).describe('true: also list archived axes and tags.') }),
      annotations: READ_ONLY,
    },
    (args) =>
      run(async () => {
        await guard.require(args.companyId, { entries: ['read'] })
        return json({ axes: await listAnalyticAxes(args.companyId, { includeArchived: args.includeArchived }) })
      }),
  )

  server.registerTool(
    'list_lines_to_tag',
    {
      title: 'Lignes à étiqueter',
      description: describeTool({
        summary:
          'Lists the charge and produit lines (classes 6 and 7) of a fiscal year by their tags on an axis, newest first, 50 per page: by default the lines with no tag on the axis yet. Each line: lineId (for tag_lines and set_entry_analytics), entry id and number, date, status, account, label, third party, amount (debit minus credit) and its tags on the axis. Also the number of lines and their total for the filters. Closing entries are left out.',
        access: 'read',
        permission: { entries: ['read'] },
        amounts: 'euros',
        never: NEVER_WRITES,
      }),
      inputSchema: z.object({
        companyId,
        axisId: z.string().min(1).max(64).describe('Axis id, from list_analytic_axes.'),
        fiscalYearId: z.string().max(64).optional().describe('Fiscal year id, from list_fiscal_years. Defaults to the current fiscal year.'),
        startDate: isoDate.optional().describe('First day, within the fiscal year.'),
        endDate: isoDate.optional().describe('Last day.'),
        account: z.string().max(10).optional().describe('Start of the account number, e.g. "6" or "6226".'),
        search: z.string().max(80).optional().describe('Text in the line or entry label, the reference, the third party or the entry number.'),
        show: z.enum(['untagged', 'tagged', 'all']).default('untagged').describe('untagged (default), tagged or all lines.'),
        page: z.number().int().min(1).max(1000).default(1),
      }),
      annotations: READ_ONLY,
    },
    (args) =>
      run(async () => {
        await guard.require(args.companyId, { entries: ['read'] })
        const { companyId: id, ...rest } = args
        const list = await listLinesToTag(id, parseInput(LinesToTagQuerySchema, rest))
        return json({
          axis: list.axis,
          fiscalYear: list.fiscalYear,
          total: list.total,
          totalAmount: fromCents(list.totalCents),
          page: list.page,
          pages: Math.max(1, Math.ceil(list.total / list.pageSize)),
          lines: list.lines.map(({ amountCents, tags, ...line }) => ({
            ...line,
            amount: fromCents(amountCents),
            tags: tags.map((t) => ({ tagId: t.tagId, tag: t.tagName, amount: fromCents(t.amountCents) })),
          })),
        })
      }),
  )

  server.registerTool(
    'get_entry_analytics',
    {
      title: 'Étiquettes analytiques d’une écriture',
      description: describeTool({
        summary:
          'The lines of an entry with their analytic tags: line id (for set_entry_analytics), account, label, amount (debit minus credit), whether it can be tagged (class 6 or 7 accounts only), and per axis the tags with their share in euros and percent. Also says whether the tags may still change (no longer once the fiscal year is closed) and lists the last changes.',
        access: 'read',
        permission: { entries: ['read'] },
        amounts: 'euros',
        never: NEVER_WRITES,
      }),
      inputSchema: z.object({ companyId, entryId: z.string().min(1).describe('Entry id, from search_entries or list_entries.') }),
      annotations: READ_ONLY,
    },
    (args) =>
      run(async () => {
        await guard.require(args.companyId, { entries: ['read'] })
        const analytics = await getEntryAnalytics(args.companyId, args.entryId)
        const axisName = new Map(analytics.axes.map((a) => [a.id, a.name]))
        return json({
          entryId: analytics.entryId,
          entryNumber: analytics.entryNumber,
          status: analytics.status,
          editable: analytics.editable,
          lines: analytics.lines.map((l) => ({
            lineId: l.id,
            account: l.accountCode,
            accountLabel: l.accountLabel,
            label: l.description,
            amount: fromCents(l.amountCents),
            taggable: l.eligible,
            tags: l.allocations.map((a) => ({
              axisId: a.axisId,
              axis: axisName.get(a.axisId) ?? null,
              tagId: a.tagId,
              tag: a.tagName,
              amount: fromCents(a.amountCents),
              percent: shareToPercent(a.amountCents, l.amountCents),
            })),
          })),
          history: analytics.history.slice(0, 5),
        })
      }),
  )

  server.registerTool(
    'get_analytic_report',
    {
      title: 'Résultat analytique',
      description: describeTool({
        summary:
          'The result per tag of an analytic axis over a fiscal year (or a period of it): for each tag its produits (class 7), charges (class 6) and result, with the detail per account; what no tag received is the "Sans étiquette" row, so the rows add up to the result of the income statement (validated entries, closing entries excluded). view monthly adds the result per tag and per calendar month (each row\'s months add up to its result); view compare adds the result per tag of the previous fiscal year (the same days one year earlier when a part of the year is asked) and the variation, or previousFiscalYear null when there is none. crossAxisId adds the matrix of the results of each pair (tag of the axis, tag of the second axis), "Sans étiquette" on both sides, whose row totals are the results of this axis and column totals those of the second axis, to the cent. The lines behind a row are the general ledger filtered with get_ledger_report (axisId, tagId; tagId none for the "Sans étiquette" row).',
        access: 'read',
        permission: { reports: ['read'] },
        amounts: 'euros',
        units: 'Dates as yyyy-mm-dd.',
        never: NEVER_WRITES,
      }),
      inputSchema: z.object({
        companyId,
        axisId: z.string().min(1).describe('Axis id, from list_analytic_axes.'),
        fiscalYearId: z.string().optional().describe('Fiscal year id, from list_fiscal_years. Defaults to the current fiscal year.'),
        startDate: isoDate.optional().describe('First day counted, within the fiscal year. Defaults to its first day.'),
        endDate: isoDate.optional().describe('Last day counted. Defaults to the last day of the fiscal year.'),
        detail: z.boolean().default(false).describe('true: also return the amount of each account per tag.'),
        view: z.enum(ANALYTIC_REPORT_VIEWS).default('total').describe('total (default): the result per tag; monthly: also per month; compare: also against the previous fiscal year.'),
        crossAxisId: z.string().min(1).max(64).optional().describe('A second axis id, from list_analytic_axes: also return the cross matrix of both axes.'),
      }),
      annotations: READ_ONLY,
    },
    (args) =>
      run(async () => {
        await guard.require(args.companyId, { reports: ['read'] })
        const query = parseInput(AnalyticReportQuerySchema, {
          axisId: args.axisId,
          fiscalYearId: args.fiscalYearId,
          startDate: args.startDate,
          endDate: args.endDate,
          view: args.view,
          crossAxisId: args.crossAxisId,
        })
        const report = await getAnalyticReport(args.companyId, query)
        const amounts = (a: { produitsCents: number; chargesCents: number; resultatCents: number }) => ({ produits: fromCents(a.produitsCents), charges: fromCents(a.chargesCents), resultat: fromCents(a.resultatCents) })
        const { monthly, comparison, cross } = report
        return json({
          axis: report.axis,
          fiscalYear: report.fiscalYear,
          period: report.period,
          rows: report.rows.map((r) => ({
            tagId: r.tagId,
            tag: r.name,
            archived: r.archived,
            produits: fromCents(r.produitsCents),
            charges: fromCents(r.chargesCents),
            resultat: fromCents(r.resultatCents),
            ...(args.detail ? { accounts: r.accounts.map((a) => ({ account: a.code, label: a.label, side: a.side, amount: fromCents(a.amountCents) })) } : {}),
          })),
          totals: amounts(report.totals),
          ...(monthly && {
            monthly: {
              months: monthly.months,
              rows: monthly.rows.map((r) => ({ tagId: r.tagId, tag: r.name, archived: r.archived, resultatByMonth: r.monthsCents.map(fromCents), resultat: fromCents(r.resultatCents) })),
              totals: { resultatByMonth: monthly.totals.monthsCents.map(fromCents), resultat: fromCents(monthly.totals.resultatCents) },
            },
          }),
          ...(comparison && {
            comparison: {
              previousFiscalYear: comparison.previousFiscalYear,
              previousPeriod: comparison.previousPeriod,
              ...(comparison.rows &&
                comparison.totals && {
                  rows: comparison.rows.map((r) => ({ tagId: r.tagId, tag: r.name, archived: r.archived, current: amounts(r.current), previous: amounts(r.previous), variation: fromCents(r.variationCents) })),
                  totals: { current: amounts(comparison.totals.current), previous: amounts(comparison.totals.previous), variation: fromCents(comparison.totals.variationCents) },
                }),
            },
          }),
          ...(cross && {
            cross: {
              axis: cross.axis,
              columns: cross.columns.map((c) => ({ tagId: c.tagId, tag: c.name, archived: c.archived })),
              rows: cross.rows.map((r) => ({ tagId: r.tagId, tag: r.name, archived: r.archived, resultatByColumn: r.cellsCents.map(fromCents), resultat: fromCents(r.resultatCents) })),
              totals: { resultatByColumn: cross.totals.cellsCents.map(fromCents), resultat: fromCents(cross.totals.resultatCents) },
            },
          }),
        })
      }),
  )
}
