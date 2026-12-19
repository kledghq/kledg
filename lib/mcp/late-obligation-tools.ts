/**
 * Read tool of the late obligations (lib/late-obligations, page Obligations
 * en retard): list_late_obligations. Same rule as
 * GET /api/companies/[id]/late-obligations: the company guard with
 * DECLARATIONS_READ (reports:read), then the service. A mise en demeure
 * received is recorded with mark_declaration (formalNoticeReceivedOn).
 * list_corrective_returns: the filed returns Kledg prepares and the drafts
 * of their correction (GET /api/companies/[id]/corrective-returns, same
 * right); prepare_corrective_return (lib/mcp/drafts) drafts one.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { forAssistant } from '@/lib/mcp/euros'
import { DECLARATIONS_READ } from '@/lib/declarations/permissions'
import { loadLateObligations } from '@/lib/late-obligations/load-late-obligations.service'
import { loadCorrectiveReturns } from '@/lib/late-obligations/corrective-returns.service'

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
  server.registerTool(
    'list_corrective_returns',
    {
      title: 'Déclarations rectificatives',
      description: describeTool({
        summary:
          'Lists the returns Kledg prepares that were filed (CA3, CA12, 2065 with the liasse and the 2572, 1447-C, 1447-M, DAS2, 2777) and the corrections: state draft (prepared by the user or with prepare_corrective_return), proposed (Kledg found entries of the period validated after the filing and the duties it computes now differ from the ones filed, or cannot be computed yet) or dismissed. For each: filed and computed duties, the correction (corrected duties, conduct, first offence, omissions, day the user filed it) and the assessment from @kledg/law: difference and direction (more-duties, less-duties, no-change, no-duties, unknown), lines (duties, late interest with the 50 % reduction of a spontaneous corrective return, CGI 1727 V; inaccuracy surcharge by conduct, CGI 1729; fine of CGI 1729 B for a 1447, fine of CGI 1736, I, 1 on the sums left out of a DAS2), audit (the interest with the 30 % of LPF L62 had the error been regularised in an audit), rightToError (CRPA L123-1), correctBy (reassessment limit), claimBy (claim deadline when in the company\'s favour), steps. filed lists the returns without a correction the user can mark wrong. A line with law.available false has no amount: say Kledg does not compute it.',
        access: 'read',
        permission: DECLARATIONS_READ,
        amounts: 'euros',
        units: 'Dates as yyyy-mm-dd, amounts in euros.',
        never: 'files a corrective return, pays a tax or contacts the administration.',
      }),
      inputSchema: z.object({ companyId: z.string().describe('Company id, from list_companies.') }),
      annotations: READ_ONLY,
    },
    (args) =>
      run(async () => {
        await guard.require(args.companyId, DECLARATIONS_READ)
        const view = await loadCorrectiveReturns(args.companyId)
        return json(forAssistant({ ...view, reviewUrl: kledgPageUrl(args.companyId, 'obligations-en-retard') }))
      }),
  )
}
