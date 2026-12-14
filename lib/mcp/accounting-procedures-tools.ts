/**
 * Read tool of the description of the accounting procedures
 * (docs/procedures-comptables.md): get_accounting_procedures, as GET
 * /api/accounting-procedures, with reports:export checked by the company
 * guard first. The file (pdf or md) is export_report, report
 * accounting_procedures.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool } from '@/lib/mcp/tool-meta'
import { renderMarkdown } from '@/lib/approval/documents/markdown'
import { getAccountingProcedures } from '@/lib/accounting-procedures/get-accounting-procedures.service'
import { PROCEDURES_EXPORT } from '@/lib/accounting-procedures/permissions'

const Input = z.object({ companyId: z.string().min(1).max(64).describe('Company id, from list_companies.') })

export function registerAccountingProceduresTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_accounting_procedures',
    {
      title: 'Description des procédures comptables',
      description: describeTool({
        summary:
          'The description of the accounting procedures and organisation the company keeps with its books (C. com. art. R123-172), written by Kledg from its settings and books: members and roles, journals and numbering, origin of the entries, validation and integrity, closing of the periods (automatic closing setting) and fiscal years, receipts kept and the retention schedule of each fiscal year (books ten years, C. com. L123-22; tax right of communication, LPF L102 B: ten years for documents whose period expires after 2027-01-01, loi n° 2026-534 art. 36 II), restitution through the FEC. Returns required, retention (per fiscal year: books and tax keepUntil, electronicFormUntil) and the document as Markdown. The PDF is export_report with report accounting_procedures.',
        access: 'read',
        permission: PROCEDURES_EXPORT,
        amounts: 'none',
        units: 'Dates as yyyy-mm-dd; the document is in French.',
        never: 'changes a setting or files anything.',
      }),
      inputSchema: Input,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(Input, raw)
        await guard.require(args.companyId, PROCEDURES_EXPORT)
        const view = await getAccountingProcedures(args.companyId)
        return json({ required: view.required, retention: view.retention, markdown: renderMarkdown(view.document) })
      }),
  )
}
