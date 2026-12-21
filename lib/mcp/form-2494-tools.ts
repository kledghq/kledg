/**
 * Read tool of the 2494-SD (lib/invoices/form-2494.service.ts):
 * get_form_2494 as GET /api/companies/[id]/non-resident-withholding, with
 * the right of the route (payroll rights: it names the employees domiciled
 * abroad and their pay), the company guard first. Kledg never files the
 * return nor pays the withholdings.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { forAssistant } from '@/lib/mcp/euros'
import { loadForm2494 } from '@/lib/invoices/form-2494.service'
import { FORM_2494_READ } from '@/lib/invoices/form-2494-permissions'
import { QUARTER_KEY_PATTERN } from '@/lib/invoices/form-2494'

const Input = z.object({
  companyId: z.string().min(1).max(64).describe('Company id, from list_companies.'),
  quarter: z.string().regex(QUARTER_KEY_PATTERN, 'Trimestre invalide\u00a0: aaaa-Tn attendu.').optional().describe('Calendar quarter of the payments, yyyy-Tn; the last quarter ended by default.'),
})

export function registerForm2494ReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_form_2494',
    {
      title: 'Déclaration 2494-SD des retenues à la source (non-résidents)',
      description: describeTool({
        summary:
          'The 2494-SD of a calendar quarter, the return of the withholdings at source on sums paid to non-residents, filled by form2494 of @kledg/law: page 3 the salaries of the employees and président domiciled abroad (CGI art. 182 A; column 3 net before withholding, 4 base, 6 to 8 the parts at 0, 12 and 20 %, 9 to 11 the withholding), page 4 each purchase whose withholding is booked on 4425 (CGI art. 182 A bis artistic, 182 B fees, royalties, services, sports; line from form2494LineOf: gross, base, rate, column 6 artistic or sports, column 7 other), page 1 the totals and the total to pay, the due date (15th of the month after the quarter) and the surcharge of a cheque. rows names the beneficiary of each line; warnings lists withholdings due and not booked, amounts booked that differ, rules not held; quarters lists the quarters with a withholding. form is null when nothing was withheld; notHeld when @kledg/law holds no form of the year. Export the PDF worksheet or the CSV with export_report (report form_2494, period yyyy-Tn).',
        access: 'read',
        permission: FORM_2494_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd. Rates in percent.',
        never: 'files the return, pays a withholding, posts an entry or changes the books.',
      }),
      inputSchema: Input,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(Input, raw)
        await guard.require(args.companyId, FORM_2494_READ)
        const view = await loadForm2494(args.companyId, { quarter: args.quarter })
        return json({ ...(forAssistant(view) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, `retenues-non-residents?trimestre=${view.key}`) })
      }),
  )
}
