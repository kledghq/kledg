/**
 * Read tools of the relevé des frais généraux (docs/frais-generaux.md) and
 * of the declaration of fees (docs/das2.md): get_general_expenses_statement
 * as GET /api/companies/[id]/general-expenses (payroll rights: it names
 * the best-paid persons and their pay) and get_fees_return as GET
 * /api/companies/[id]/fees-return (reports:read), with the company guard
 * first. Kledg never files either: the user does, on impots.gouv.fr.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { forAssistant } from '@/lib/mcp/euros'
import { fromCents } from '@/lib/utils/money'
import { loadGeneralExpenses } from '@/lib/general-expenses/load-general-expenses.service'
import { GENERAL_EXPENSES_READ } from '@/lib/general-expenses/permissions'
import { GeneralExpensesQuerySchema } from '@/lib/general-expenses/schemas'
import { loadFeesReturn, type FeesReturnView } from '@/lib/fees-return/load-fees-return.service'
import { FEES_RETURN_READ } from '@/lib/fees-return/permissions'
import { FeesReturnQuerySchema } from '@/lib/fees-return/schemas'

const companyId = z.string().min(1).max(64).describe('Company id, from list_companies.')
const GeneralExpensesInput = z.object({ companyId, fiscalYearId: GeneralExpensesQuerySchema.shape.fiscalYearId.describe('Fiscal year id, from list_fiscal_years.') })
const FeesReturnInput = z.object({ companyId, year: z.number().int().min(2000).max(2100).optional().describe('Calendar year of the payments; the previous year by default.') })

/** The amounts by category of the DAS2 (keyed by category, not by a *Cents name forAssistant converts) in euros. */
const eurosOf = (record: Record<string, number>) => Object.fromEntries(Object.entries(record).map(([key, cents]) => [key, fromCents(cents)]))

function feesReturnForAssistant(view: FeesReturnView) {
  return {
    ...(forAssistant({ ...view, totals: undefined, beneficiaries: undefined, unidentified: undefined }) as Record<string, unknown>),
    totals: eurosOf(view.totals),
    beneficiaries: view.beneficiaries.map((b) => ({ ...(forAssistant({ ...b, amounts: undefined }) as Record<string, unknown>), amounts: eurosOf(b.amounts) })),
    unidentified: view.unidentified.map((u) => ({ ...(forAssistant({ ...u, amounts: undefined }) as Record<string, unknown>), amounts: eurosOf(u.amounts) })),
  }
}

export function registerGeneralExpensesReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_general_expenses_statement',
    {
      title: 'Relevé des frais généraux (2067)',
      description: describeTool({
        summary:
          'The relevé détaillé des frais généraux (2067-SD, CGI art. 54 quater) of a fiscal year and of the previous one: whether it is due (required, not-required, to-check, not-held) and why, the five categories of CGI ann. IV art. 4 J (pay of the 5 or 10 best-paid persons, travel, vehicles and property outside the premises, gifts, reception) with their amount, threshold and origin (payslips, accounts, entered), the best-paid persons by name with their direct pay and benefits in kind from the payslips, the amounts the user entered, the 2067-SD as @kledg/law fills it (form: millesime used and requestedMillesime, the one of the closing; when the form of that year is not published yet, the nearest one held is filled and a warning says so), the due day (with the 2065) and warnings. Save the amounts the books do not give with save_general_expenses_inputs; export the PDF worksheet with export_report (report general_expenses).',
        access: 'read',
        permission: GENERAL_EXPENSES_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
        never: 'files the relevé, posts an entry or changes the books.',
      }),
      inputSchema: GeneralExpensesInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(GeneralExpensesInput, raw)
        await guard.require(args.companyId, GENERAL_EXPENSES_READ)
        const view = await loadGeneralExpenses(args.companyId, args.fiscalYearId)
        return json({ ...(forAssistant(view) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'frais-generaux') })
      }),
  )

  server.registerTool(
    'get_fees_return',
    {
      title: 'Honoraires versés (DAS2)',
      description: describeTool({
        summary:
          'The declaration of fees (DAS2, CGI art. 240 and 241) of a calendar year: for each supplier billed on the fee accounts (6226 fees, 6221 and 6222 commissions, 6228 other, 6516 author rights, 6511 inventor rights, 653 directors fees, 625 reimbursed costs on a fee invoice), the amounts paid in the year by category, VAT included, its identity (tiers record: name, SIRET or SIREN, address; profession entered), whether it is above the threshold of the year and declared, what is missing; the fees paid without a supplier account; the totals, the threshold, the due day and the fines. Enter a profession or leave a supplier out with save_fees_return_beneficiary; export the PDF worksheet or the CSV of the online form with export_report (report fees_return).',
        access: 'read',
        permission: FEES_RETURN_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
        never: 'files the DAS2, posts an entry or changes the books.',
      }),
      inputSchema: FeesReturnInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(FeesReturnInput, raw)
        await guard.require(args.companyId, FEES_RETURN_READ)
        const query = FeesReturnQuerySchema.parse({ year: args.year })
        const view = await loadFeesReturn(args.companyId, { year: query.year })
        return json({ ...feesReturnForAssistant(view), reviewUrl: kledgPageUrl(args.companyId, 'honoraires-das2') })
      }),
  )
}
