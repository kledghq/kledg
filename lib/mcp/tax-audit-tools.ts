/**
 * Read tools of the tax audit page and of the standing checks
 * (docs/controle-fiscal.md): get_tax_audit, as GET /api/tax-audit, and
 * get_company_checks, as GET /api/company-checks, and
 * get_distribution_inquiries, as GET /api/tax-audit/distribution-inquiries,
 * get_ledger_archives, as GET /api/companies/[id]/ledger-archives (and its
 * verify route),
 * each with its permission
 * checked by the company guard first. The pack of documents for the
 * administration and the sealing of old invoices stay in Kledg
 * (route-coverage.ts).
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard } from '@/lib/mcp/company-access'
import { json, run } from '@/lib/mcp/tool-result'
import { parseInput } from '@/lib/api/zod-fields'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { fromCents } from '@/lib/utils/money'
import { getTaxAudit } from '@/lib/tax-audit/get-tax-audit.service'
import { TAX_AUDIT_READ } from '@/lib/tax-audit/permissions'
import { loadCompanyChecks } from '@/lib/company-checks/load-company-checks.service'
import { COMPANY_CHECKS_READ } from '@/lib/company-checks/permissions'
import { forAssistant } from '@/lib/mcp/euros'
import { loadDistributionInquiries } from '@/lib/tax-audit/manage-distribution-inquiries.service'
import { listLedgerArchives, verifyLedgerArchive } from '@/lib/accounting/integrity/ledger-archive.service'
import { LEDGER_ARCHIVE_READ } from '@/lib/accounting/integrity/archive-permissions'

const Input = z.object({ companyId: z.string().min(1).max(64).describe('Company id, from list_companies.') })

const ArchivesInput = Input.extend({ verifyArchiveId: z.string().min(1).max(64).optional().describe('Also verify this archive (id from archives).') })

export function registerTaxAuditTools(server: McpServer, guard: CompanyGuard) {
  server.registerTool(
    'get_tax_audit',
    {
      title: 'Contrôle fiscal et conservation',
      description: describeTool({
        summary:
          'What the company needs for a tax audit or a request of the administration (right of communication, LPF L81 and L85): where the instance stores its invoices (country from KLEDG_DATA_COUNTRY or the S3 region, status france, eu, check or unknown, whether the place is declared with the 2065, LPF L102 C), the integrity check of the invoices (posted invoices whose SHA-256 seal still matches, altered ones, unsealed ones posted before the seal; received e-invoice files checked against their SHA-256; required from 2027-01-01, LPF L102 B bis), the retention schedule of each fiscal year (C. com. L123-22, LPF L102 B), the fiscal years whose documents can be packed, the fine for refusing the communication (CGI 1734), and `audit`, the rules of an audit of the books today from @kledg/law: FEC handed over at the start of a vérification (LPF L47 A, I), days for the copies of options b and c (L47 A, II), days to send the FEC and months of the answer at an examen de comptabilité (L47 AA), FEC fines (CGI 1729 D), documentation of the processing presented (L13, IV); integrity also gives compliant (null before 2027). The ZIP pack (FEC, balance, grand livre, invoices, procedures) is downloaded in Kledg; its parts are export_fec and export_report.',
        access: 'read',
        permission: TAX_AUDIT_READ,
        amounts: 'euros',
        units: 'Dates as yyyy-mm-dd.',
        never: 'sends anything to the administration, seals or changes an invoice.',
      }),
      inputSchema: Input,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(Input, raw)
        await guard.require(args.companyId, TAX_AUDIT_READ)
        const view = await getTaxAudit(args.companyId)
        const { communicationFineCents, audit, ...rest } = view
        const { fecFine, ...auditRest } = audit
        // The fine of CGI 1734 is communicationFine below
        const auditInEuros = { ...auditRest, communicationFineCents: undefined, fecFine: { presentation: fromCents(fecFine.presentationCents), reassessmentRatePercent: fecFine.reassessmentRatePercent, transmission: fromCents(fecFine.transmissionCents) } }
        return json({ ...rest, audit: auditInEuros, communicationFine: fromCents(communicationFineCents), reviewUrl: kledgPageUrl(args.companyId, 'controle-fiscal') })
      }),
  )

  server.registerTool(
    'get_distribution_inquiries',
    {
      title: 'Demandes de l’article 117',
      description: describeTool({
        summary:
          'The requests of the tax administration to name the beneficiaries of an excess of distribution (CGI art. 117) recorded on the Contrôle fiscal page: received day, reference, period, amount stated, the day the answer is due (thirty days after receipt), status (open, late, answered), the beneficiaries with their address and the sums presumed distributed (the debit balances of the associés current accounts 455 at the closing of the exercices covered, CGI 111 a, attributed to the associé the account names or the associé unique; what no associé matches, and the excess stated beyond the accounts, is to attribute), and the fine at stake if they are not named (100 %, CGI 1759). The draft answer is export_report (article_117_answer); record_distribution_inquiry records a request or its answer.',
        access: 'read',
        permission: TAX_AUDIT_READ,
        amounts: 'euros',
        units: 'Dates as yyyy-mm-dd.',
        never: 'sends anything to the administration.',
      }),
      inputSchema: Input,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(Input, raw)
        await guard.require(args.companyId, TAX_AUDIT_READ)
        return json({ ...(forAssistant(await loadDistributionInquiries(args.companyId)) as Record<string, unknown>), reviewUrl: kledgPageUrl(args.companyId, 'controle-fiscal') })
      }),
  )

  server.registerTool(
    'get_company_checks',
    {
      title: 'Points de vigilance de la société',
      description: describeTool({
        summary:
          'Standing checks of the company from its books, also shown on its dashboard: no bank account known to Kledg (a commercial company holds one, C. com. L123-24), an associé current account (455) in debit over the current fiscal year (sums made available to an associé are presumed distributed, CGI 111 a, with the 30 days to name the beneficiary at an audit and the 100 % fine of CGI 117 and 1759; a loan to a président who is a natural person is forbidden, C. com. L227-12). Each check has id, severity, title, message in French, the page to act on and its sources.',
        access: 'read',
        permission: COMPANY_CHECKS_READ,
        amounts: 'none',
        units: 'Amounts inside the French messages.',
        never: 'records or changes anything.',
      }),
      inputSchema: Input,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(Input, raw)
        await guard.require(args.companyId, COMPANY_CHECKS_READ)
        const { checks } = await loadCompanyChecks(args.companyId)
        return json({ checks: checks.map((c) => ({ ...c, action: c.action ? { label: c.action.label, url: kledgPageUrl(args.companyId, c.action.path) } : null })) })
      }),
  )

  server.registerTool(
    'get_ledger_archives',
    {
      title: 'Archives du grand livre',
      description: describeTool({
        summary:
          'The archives of Kledg\'s own books by closed period (PCG 1031-3, C. com. L123-22, LPF L102 B and L47 A, I; CGI 1734 and 1729 D; not a cash system): for each archive the fiscal year, the period (first and last day), what closed it (period_lock or closing), the validated entries it holds, the file name, its SHA-256 and size, the day it is kept until (the later of C. com. L123-22 and LPF L102 B, from @kledg/law) and when it was made; archivable lists the closed periods not archived yet. With verifyArchiveId, verification says whether the ZIP still has its SHA-256, the entries of the period still match and the ledger of the year has no problem. cashRegister is about the company\'s own cash system (the till or software where it records sales to customers without an invoice), not Kledg: Kledg is accounting software, not a cash system, and gives no attestation nor certificate. Kledg does not know whether the company makes such sales, so the obligation applies only if it does. From cashRegisterSoftware, cashRegisterSoftwareFine and CASH_REGISTER_ATTESTATION_MODEL of @kledg/law (applicable false when no rule is held that day): exempt (franchise en base, CGI 286, II, 2), conditions (the four conditions the cash system must meet), the proof accepted (attestation of the cash-system publisher until 2026-12-31, certificate of an accredited body; from 2027-01-01 the certificate only, CIBS L216-40), attestationCheck (what part 1 signed by the publisher and part 2 signed by the company must hold, while the attestation is accepted), the fine per cash system (fine.perSoftware in euros, complyWithinDays), upcoming the rule of the next 1 January when the proof or the exemption changes. Archiving a period and downloading the ZIP stay in Kledg (Contrôle fiscal page).',
        access: 'read',
        permission: LEDGER_ARCHIVE_READ,
        amounts: 'euros',
        units: 'Dates as yyyy-mm-dd; sizes in bytes.',
        never: 'archives a period; gives, signs or sends any attestation or certificate for a cash system.',
      }),
      inputSchema: ArchivesInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(ArchivesInput, raw)
        await guard.require(args.companyId, LEDGER_ARCHIVE_READ)
        const view = await listLedgerArchives(args.companyId)
        const verification = args.verifyArchiveId ? await verifyLedgerArchive(args.companyId, args.verifyArchiveId) : undefined
        return json({ ...view, cashRegister: forAssistant(view.cashRegister), verification, reviewUrl: kledgPageUrl(args.companyId, 'controle-fiscal') })
      }),
  )
}
