/**
 * Read tool of the dividends page (docs/dividendes.md): get_dividends, as
 * GET /api/companies/[id]/dividends, with reports:read checked by the
 * company guard first. Kledg never files nor pays: the user files the
 * 2777 and the IFU and pays on impots.gouv.fr.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { forAssistant } from '@/lib/mcp/euros'
import { loadDividends } from '@/lib/dividends/load-dividends.service'
import { DIVIDENDS_READ } from '@/lib/dividends/permissions'

const Input = z.object({ companyId: z.string().min(1).max(64).describe('Company id, from list_companies.') })

export function registerDividendReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_dividends',
    {
      title: 'Dividendes (distributions, 2777, IFU)',
      description: describeTool({
        summary:
          'The dividends of the company: each distribution voted (fiscal year, day of the decision, gross share of each associé, what is paid and left, the last day to pay it, nine months after the closing, C. com. L232-13, and what the allocation of the result credited to 457), each payment with what was withheld (prélèvement forfaitaire non libératoire, CSG, CRDS, prélèvement de solidarité, retenue à la source) and its entry, the 2777-SD of each month with a withholding (lines by code with base and amount in whole euros, total QR, what was withheld in the books, due day, status), the IFU of each year (zones per beneficiary with the 2042 box they feed, in whole euros, due day, status), the associés of the company record, the rates of today and the exemption conditions for the next payments. Export the 2777 or the IFU with export_report (report dividends).',
        access: 'read',
        permission: DIVIDENDS_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd. Rates in percent.',
        never: 'files a 2777 or an IFU, pays, posts an entry or changes the books.',
      }),
      inputSchema: Input,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(Input, raw)
        await guard.require(args.companyId, DIVIDENDS_READ)
        const view = await loadDividends(args.companyId)
        return json({ ...(forAssistant(view) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'dividendes') })
      }),
  )
}
