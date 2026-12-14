/**
 * Read tool of the page Modifications de la société
 * (docs/modifications-societe.md): get_company_changes, as
 * GET /api/companies/[id]/company-changes and GET .../capital-payup, with
 * reports:read checked by the company guard first. Kledg never publishes
 * the legal notice nor files the change.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { forAssistant } from '@/lib/mcp/euros'
import { loadCapitalPayUp, loadCompanyChanges } from '@/lib/company-changes/load-company-changes.service'
import { CHANGES_READ } from '@/lib/company-changes/permissions'
import { loadStatutes } from '@/lib/company-changes/statutes.service'

const Input = z.object({ companyId: z.string().min(1).max(64).describe('Company id, from list_companies.') })

export function registerCompanyChangeReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_company_changes',
    {
      title: 'Modifications de la société et capital non libéré',
      description: describeTool({
        summary:
          'The changes of the company (président, registered seat, cash capital increase, capital reduction, name, purpose, other statuts), each with its decision in the register of decisions, the mentions it replaced, its step (decided, applied to the company data, legal notice published, filed on the guichet unique), the text of the legal notice to publish (C. com. R210-9), the documents to file (R123-105, A123-45), the last day to file (one month after the decision, R123-66) and why the company data does not follow it yet; and the cash capital subscribed and not fully paid up (incorporation: half at least paid, L225-3; increase: a quarter and the whole premium, L225-144), with its calls by the président, their payment, the last day of the five years and the balances of 109 and 4562 in the books. Export the dossier of a change with export_report (report company_change).',
        access: 'read',
        permission: CHANGES_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
        never: 'publishes a legal notice, files a formality, signs a decision or changes the books.',
      }),
      inputSchema: Input,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(Input, raw)
        await guard.require(args.companyId, CHANGES_READ)
        const [changes, capital] = await Promise.all([loadCompanyChanges(args.companyId), loadCapitalPayUp(args.companyId)])
        return json({ ...(forAssistant(changes) as Record<string, unknown>), capital: forAssistant(capital), reviewUrl: kledgPageUrl(args.companyId, 'modifications') })
      }),
  )
  server.registerTool(
    'get_statutes',
    {
      title: 'Statuts mis à jour',
      description: describeTool({
        summary:
          'The text of the statuts on file (saved with save_statutes: the day of its version and the articles, each tagged with the clause it fixes) and the updated statuts: the articles of the name, purpose, seat, capital, contributions and président rewritten for every change of the company effective after the version, the changes taken into account, the articles each rewrote, and the gaps (an amendment of kind statutes whose text Kledg does not write, a clause not tagged) to fill before the président certifies the copy filed with the change (C. com. R123-105, A123-45). statutes is null until the text is saved. Export the updated text with export_report (report statutes).',
        access: 'read',
        permission: CHANGES_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
        never: 'certifies, signs or files the statuts.',
      }),
      inputSchema: Input,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(Input, raw)
        await guard.require(args.companyId, CHANGES_READ)
        return json({ ...(forAssistant(await loadStatutes(args.companyId)) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'modifications') })
      }),
  )
}
