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
import { loadAgreementsReview } from '@/lib/registers/review-agreements.service'
import { loadSmeStatements } from '@/lib/registers/sme-statements.service'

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

  const AgreementsInput = Input.extend({ fiscalYearId: z.string().min(1).max(100).describe('Fiscal year id, from list_fiscal_years.') })
  server.registerTool(
    'get_agreements_review',
    {
      title: 'Conventions avec le président ou l’associé unique',
      description: describeTool({
        summary:
          'The agreements of an SAS or SASU with its président or its associé unique that the books of an exercice reveal: advances credited to the current account of the associé (455), the interest charged on it (6615), purchases from a supplier named as the président or the associé; for each, whether a mention of the register of decisions (decision regulated-agreement) covers it, and otherwise the body of the decision to inscribe with record_company_decision (C. com. L227-10, al. 4: with one associé the agreements are only mentioned in the register; L227-11: ordinary operations on normal terms are not concerned, the user judges). Also a debit balance of the current account of a président who is a natural person: a loan prohibited on pain of nullity (L227-12, L225-43).',
        access: 'read',
        permission: REGISTERS_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
        never: 'inscribes a decision or changes the books.',
      }),
      inputSchema: AgreementsInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(AgreementsInput, raw)
        await guard.require(args.companyId, REGISTERS_READ)
        return json({ ...(forAssistant(await loadAgreementsReview(args.companyId, args.fiscalYearId)) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'registres') })
      }),
  )
  server.registerTool(
    'get_sme_statements',
    {
      title: 'États individuels IR-PME des souscriptions en numéraire',
      description: describeTool({
        summary:
          'The cash subscriptions of natural persons inscribed in the share register (subscriptions to a capital increase, and the opening of the register on the creation day: the capital initial) and, for each, the état individuel the company delivers so the subscriber can claim the IR-PME reduction (CGI art. 199 terdecies-0 A; ann. III art. 46 AI bis): subscriber, shares, price, payments (from the cash capital paid at the subscription and the calls paid, shared by shares), amount still to pay up, the conditions of the A and C of the article with met true, false or null (to answer) as Kledg pre-fills them and why, the day proposed to deliver it (deliverBy: the texts set none) and warnings (an associé subscribing to an increase only gets the reduction for a follow-on investment). Generate the PDF with export_report (report sme_statement, movementId, every condition in yes or no).',
        access: 'read',
        permission: REGISTERS_READ,
        amounts: 'euros',
        units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
        never: 'decides whether a condition is met when Kledg cannot tell, delivers the état or files anything.',
      }),
      inputSchema: Input,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(Input, raw)
        await guard.require(args.companyId, REGISTERS_READ)
        const view = await loadSmeStatements(args.companyId)
        return json({ ...(forAssistant(view) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'registres') })
      }),
  )
}
