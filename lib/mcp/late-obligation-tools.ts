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
          'Lists the deadlines of the calendar the company missed or met late (a return not filed or filed after its day, a tax or contribution not paid or paid late), for every fiscal year up to today. For each: the states (not-filed, filed-late, not-paid, paid-late), days late, the penalty regime, the risk today (late interest, surcharges, fines, each with its rule of @kledg/law and its sources) and at 30, 90 and 180 days if nothing is done, the next step of the administration (mise en demeure, taxation d\'office, forced recovery, reassessment period, personal liability of the président), the actions (file or pay where, regularise spontaneously, record a mise en demeure, payment plan, remission, contest) and the drafts of the letters (payment plan, gracious remission) as text the user completes and sends. A rule not published yet in @kledg/law has available false and no amount: never invent one; summary.missingRules lists them. Record a mise en demeure received with mark_declaration (formalNoticeReceivedOn).',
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
