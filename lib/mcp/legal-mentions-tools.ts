/**
 * Read tool of the Mentions légales page (docs/mentions-legales.md):
 * get_legal_mentions, as GET /api/companies/[id]/legal-mentions, with
 * settings:read checked by the company guard first. The city of the greffe
 * is saved with update_company_settings (section company, rcsCity).
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { loadLegalMentions } from '@/lib/legal-mentions/load-legal-mentions.service'
import { LEGAL_MENTIONS_READ } from '@/lib/legal-mentions/permissions'

const Input = z.object({ companyId: z.string().min(1).max(64).describe('Company id, from list_companies.') })

export function registerLegalMentionsReadTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_legal_mentions',
    {
      title: 'Mentions légales de la société',
      description: describeTool({
        summary:
          'The identity mentions the company states on its invoices, credit notes, order forms, price lists, advertising, letters and website (C. com. R123-237, R123-238): its name, legal form and share capital, SIREN followed by "RCS" and the city of the greffe, registered seat, and the VAT number its invoices carry (CGI ann. II art. 242 nonies A, I, 2°); legalInfo, the line Kledg prints on its e-invoices and annual accounts; the texts ready to copy, texts.publisher being the publisher notice of its website (LCEN art. 1-1: name, seat, phone, registration, capital, director of the publication, host; what Kledg does not hold between brackets); the missing fields with what to fill (the city of the greffe is saved with update_company_settings, section company, rcsCity; the other fields on the company record). qontoInvoicing: invoices issued through Qonto take the identity from the Qonto invoicing settings, to check against these texts.',
        access: 'read',
        permission: LEGAL_MENTIONS_READ,
        amounts: 'none',
        units: 'Texts in French (the share capital is part of a text).',
        never: 'changes the company record or a document already issued.',
      }),
      inputSchema: Input,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(Input, raw)
        await guard.require(args.companyId, LEGAL_MENTIONS_READ)
        return json({ ...(await loadLegalMentions(args.companyId)), reviewUrl: kledgPageUrl(args.companyId, 'mentions-legales') })
      }),
  )
}
