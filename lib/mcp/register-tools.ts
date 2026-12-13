/**
 * Read tool of the registers page (docs/registres.md): get_registers, as
 * GET /api/companies/[id]/registers, with reports:read checked by the
 * company guard first. Kledg never files: the declaration of the
 * beneficial owners is made by the company on the guichet unique.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { forAssistant } from '@/lib/mcp/euros'
import { loadRegisters } from '@/lib/registers/load-registers.service'
import { REGISTERS_READ } from '@/lib/registers/permissions'

const Input = z.object({ companyId: z.string().min(1).max(64).describe('Company id, from list_companies.') })

export function registerRegisterReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_registers',
    {
      title: 'Registres légaux (titres, bénéficiaires effectifs, décisions)',
      description: describeTool({
        summary:
          'The legal registers of the company: the register of the movements of registered shares in the order of inscription (number, day, kind: opening, subscription, transfer, gift, inheritance, pledge, pledge-release, cancellation; holders; shares and their numbers; price) and the account of each holder with its running balance (C. com. R228-8, CMF R211-3); the beneficial owners derived from it and from the controls entered (direct and indirect capital or votes above the threshold, control by other means, else the legal representative; CMF R561-1), their history with, for each change, the last day to file the declaration modificative and whether it is recorded as filed; the register of decisions of the associés (C. com. L227-9), each numbered with its frozen text, and the approvals of the accounts and distributions of dividends still to inscribe; the warnings when the capital table, the register and the decisions disagree. Export the registers with export_report (report registers).',
        access: 'read',
        permission: REGISTERS_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd. Shares of capital and thresholds in percent.',
        never: 'files the declaration of the beneficial owners, signs a decision or changes the books.',
      }),
      inputSchema: Input,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(Input, raw)
        await guard.require(args.companyId, REGISTERS_READ)
        const view = await loadRegisters(args.companyId)
        return json({ ...(forAssistant(view) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'registres') })
      }),
  )
}
