/**
 * Read tool of the late obligations (lib/late-obligations, page Obligations
 * en retard): list_late_obligations. Same rule as
 * GET /api/companies/[id]/late-obligations: the company guard with
 * DECLARATIONS_READ (reports:read), then the service. A mise en demeure
 * received is recorded with mark_declaration (formalNoticeReceivedOn).
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { forAssistant } from '@/lib/mcp/euros'
import { DECLARATIONS_READ } from '@/lib/declarations/permissions'
import { loadLateObligations } from '@/lib/late-obligations/load-late-obligations.service'

export function registerLateObligationTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'list_late_obligations',
    {
      title: 'Obligations en retard',
      description: describeTool({
        summary:
          'Lists the deadlines of the calendar the company missed or met late (a return not filed or filed after its day, a tax or contribution not paid or paid late, a DSN, the approval of the accounts), for every fiscal year up to today. For each: the states (not-filed, filed-late, not-paid, paid-late), days late, the penalty regime; the risk today (late interest, filing and payment surcharges, fines, URSSAF surcharges, DSN penalty, each with its stage, the day it next grows and the amount then, its rule of @kledg/law and its sources) and at 30, 90 and 180 days if nothing is done; the procedure (mise en demeure, taxation d\'office, forced recovery, reassessment limit, injunction, approval extension); the actions (file or pay where, regularise, correct a filed return with the droit à l\'erreur, record a mise en demeure, payment plan, remission or transaction, contest with the réclamation deadline); remission (what a request can obtain); exposure (the président\'s personal liability, LPF L267, and the tax fraud offence of CGI 1741 as information only, never an accusation); the drafts of the letters as text the user completes and sends. A case @kledg/law gives no rule for has law.available false, reason no-rule and no amount: say Kledg does not compute it, never invent a figure; summary.notComputed lists them. A line with minimum true is a floor (the DSN headcount is not known); needsAmount means the amount due is not recorded. Record a mise en demeure received with mark_declaration (formalNoticeReceivedOn).',
        access: 'read',
        permission: DECLARATIONS_READ,
        amounts: 'euros',
        units: 'Dates as yyyy-mm-dd, delays in days, amounts in euros.',
        never: 'files a return, pays a tax, sends a letter or contacts the administration.',
      }),
      inputSchema: z.object({
        companyId: z.string().describe('Company id, from list_companies.'),
        openOnly: z.boolean().default(false).describe('true: only the obligations still to file or to pay.'),
        includeLetters: z.boolean().default(false).describe('true: include the text of the letter drafts (long).'),
      }),
      annotations: READ_ONLY,
    },
    (args) =>
      run(async () => {
        await guard.require(args.companyId, DECLARATIONS_READ)
        const view = await loadLateObligations(args.companyId)
        const items = view.items
          .filter((item) => !args.openOnly || item.open)
          .map((item) => ({ ...item, letters: args.includeLetters ? item.letters : item.letters.map(({ kind, title, fileName }) => ({ kind, title, fileName })) }))
        return json(forAssistant({ today: view.today, summary: view.summary, items, reviewUrl: kledgPageUrl(args.companyId, 'obligations-en-retard') }))
      }),
  )
}
