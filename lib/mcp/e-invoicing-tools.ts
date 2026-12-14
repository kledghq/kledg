/**
 * Read tools of the e-invoicing reform (docs/facturation-electronique.md):
 * - get_e_invoicing: GET /api/companies/[id]/e-invoicing (category,
 *   obligations, dates, readiness checks) and, with from and to, GET
 *   .../e-invoicing/e-reporting (the e-reporting data of the range);
 * - get_e_invoice: GET /api/invoices/[id]/e-invoice/statuses (life cycle)
 *   with the checks of the e-invoice of a sale (EN 16931 and French rules).
 * The company guard checks the route's right first. Kledg is not a
 * plateforme agréée: it prepares files and data and transmits nothing.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { forAssistant } from '@/lib/mcp/euros'
import { loadEInvoicing } from '@/lib/e-invoicing/load-e-invoicing.service'
import { EReportingQuerySchema, loadEReporting } from '@/lib/e-invoicing/e-reporting.service'
import { checkEInvoice } from '@/lib/e-invoicing/export-e-invoice.service'
import { listInvoiceStatuses } from '@/lib/e-invoicing/lifecycle.service'
import { E_INVOICE_STATUS_READ, E_INVOICING_READ } from '@/lib/e-invoicing/permissions'

const companyId = z.string().min(1).max(64).describe('Company id, from list_companies.')
const ReadinessInput = z.object({
  companyId,
  from: z.string().max(10).optional().describe('With to: also the e-reporting data from this day, yyyy-mm-dd.'),
  to: z.string().max(10).optional().describe('With from: the last day of the e-reporting data (a year at most).'),
})
const InvoiceInput = z.object({ companyId, invoiceId: z.string().min(1).max(100).describe('A sales or purchase invoice, from list_invoices.') })

export function registerEInvoicingReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_e_invoicing',
    {
      title: 'Facturation électronique (réforme 2026-2027)',
      description: describeTool({
        summary:
          'The e-invoicing reform for the company (CGI art. 289 bis, 290, 290 A): its category (micro, PME, ETI, GE) from the figures of its reference fiscal year and its headcount, or the one the user chose; the dates of each obligation (receive e-invoices, issue them, transmit e-reporting data of sales to consumers and abroad, transmit receipts of services) and whether each is in force; the readiness checks (SIREN of the company and of its French business customers, reasons of 0 % lines, category, plateforme agréée chosen); the mentions the reform adds, the formats of the text on the day with those Kledg writes (writtenByKledg), the data an e-invoice carries and from when (invoiceData), the life cycle statuses with the mandatory ones for this company, the e-reporting periodicity of its VAT regime. With from and to: the e-reporting data of that range, split by period, each with the first (earliest) and last (dueOn) day of its transmission. The legal values come from @kledg/law; the BT-23 codes, the status codes and the transaction category codes are from the external specifications of the DGFiP. Export files with export_report (e_invoice, e_reporting).',
        access: 'read',
        permission: E_INVOICING_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd. Rates in percent.',
        never: 'transmits anything to a plateforme agréée or to the administration: Kledg is not a platform.',
      }),
      inputSchema: ReadinessInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(ReadinessInput, raw)
        await guard.require(args.companyId, E_INVOICING_READ)
        const view = await loadEInvoicing(args.companyId)
        const eReporting = args.from || args.to ? await loadEReporting(args.companyId, parseInput(EReportingQuerySchema, { from: args.from, to: args.to })) : undefined
        return json({ ...(forAssistant({ ...view, ...(eReporting && { eReporting }) }) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'facturation-electronique') })
      }),
  )

  server.registerTool(
    'get_e_invoice',
    {
      title: 'Facture électronique d’une facture',
      description: describeTool({
        summary:
          'For one invoice: its life cycle statuses (déposée, rejetée, refusée, approuvée, encaissée...), recorded from the platform or by the user, and the encaissée statuses Kledg derives from the payments of a sale of services with VAT on receipts; for a sale, also the checks of its e-invoice (EN 16931 business rules and French rules: blocking errors a platform would reject, warnings) and whether it can be exported (export_report e_invoice).',
        access: 'read',
        permission: E_INVOICE_STATUS_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
        never: 'deposits the invoice on a platform or sends a status.',
      }),
      inputSchema: InvoiceInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(InvoiceInput, raw)
        await guard.require(args.companyId, E_INVOICE_STATUS_READ)
        const statuses = await listInvoiceStatuses(args.companyId, args.invoiceId)
        const check = await checkEInvoice(args.companyId, args.invoiceId).catch(() => null)
        return json(forAssistant({ ...statuses, ...(check && { checks: { ready: check.ready, issues: check.issues } }) }))
      }),
  )
}
