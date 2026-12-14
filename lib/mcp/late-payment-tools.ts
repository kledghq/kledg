/**
 * Read tool of the late payments (docs/retards-de-paiement.md):
 * get_late_payments, as GET /api/companies/[id]/late-payments, with
 * reports:read checked by the company guard first. The reminder of an
 * invoice is export_report (report late_payment_reminder). Kledg never
 * sends a reminder.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool } from '@/lib/mcp/tool-meta'
import { forAssistant } from '@/lib/mcp/euros'
import { loadLatePayments } from '@/lib/late-payments/load-late-payments.service'
import { LATE_PAYMENTS_READ } from '@/lib/late-payments/permissions'

const Input = z.object({ companyId: z.string().min(1).max(64).describe('Company id, from list_companies.') })

export function registerLatePaymentReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_late_payments',
    {
      title: 'Retards de paiement',
      description: describeTool({
        summary:
          'The late payments between businesses: the sales invoices to a business customer (SIREN or VAT number known) paid after their due date or due and unpaid, with the late payment penalties period by period (rate of the conditions of sale, at least three times the legal interest rate, else the ECB refinancing rate of the semester plus 10 points, C. com. L441-10, II) and the fixed recovery indemnity of 40 € (D441-5), due without any reminder; the supplier invoices the company paid late or still owes after their due date, and those whose due date goes beyond the general cap of 60 days or 45 days end of month (L441-10, I; administrative fine of L441-16); whether the management report must give the payment delays (L441-14, D441-6: only with certified accounts). Export the reminder of a customer invoice with export_report (report late_payment_reminder, invoiceId, pdf or md).',
        access: 'read',
        permission: LATE_PAYMENTS_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Rates in basis points a year (1240 = 12,40 %). Dates as yyyy-mm-dd.',
        never: 'sends a reminder, invoices or books the penalties, or contacts a customer or a supplier.',
      }),
      inputSchema: Input,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(Input, raw)
        await guard.require(args.companyId, LATE_PAYMENTS_READ)
        return json(forAssistant(await loadLatePayments(args.companyId)))
      }),
  )
}
