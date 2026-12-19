/**
 * Read tools of the payroll (docs/paie.md), each through the service of
 * its route with the route's right (entries:create: salaries are personal
 * data, even reading them needs it):
 * - get_payroll: GET .../payroll/employees, GET .../payroll/settings,
 *   GET .../payroll/months (the months and their status),
 *   GET .../payroll/periods (a month with its payslips) and
 *   GET .../payroll/stoppages (work stoppages and ends of contract) and
 *   GET .../payroll/equity-gains (stock options, free shares and BSPCE) and
 *   GET .../payroll/annual (yearly and headcount-threshold obligations) and
 *   GET .../payroll/end-of-contract (format json: the end of a contract);
 * - export_payroll_file: GET .../payroll/payslips (payslip PDF) and
 *   GET .../payroll/dsn (DSN mensuelle of a month) and
 *   GET .../payroll/dsn/signals (signalement d'évènement) and
 *   GET .../payroll/end-of-contract (format pdf: its draft documents), returned as an embedded
 *   resource (lib/mcp/file-result.ts), with the export rate limit.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { ValidationError } from '@/lib/accounting/errors'
import type { CompanyGuard, McpAccess } from '@/lib/mcp/company-access'
import { forAssistant } from '@/lib/mcp/euros'
import { fileResult } from '@/lib/mcp/file-result'
import { json, run } from '@/lib/mcp/tool-result'
import { READ_ONLY, describeTool, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { parseInput } from '@/lib/api/zod-fields'
import { enforceRateLimit } from '@/lib/rate-limit'
import { listEmployees } from '@/lib/payroll/manage-employees.service'
import { listEquityGains } from '@/lib/payroll/equity-gains.service'
import { loadAnnualPayroll } from '@/lib/payroll/annual/annual.service'
import { loadPayrollSettings } from '@/lib/payroll/payroll-settings.service'
import { listPayMonths, loadPayPeriod } from '@/lib/payroll/pay-period.service'
import { parisIsoDay } from '@/lib/utils/date'
import { exportPayslip } from '@/lib/payroll/export-payslip.service'
import { exportDsn } from '@/lib/payroll/dsn/dsn.service'
import { exportSignal, listDsnEvents } from '@/lib/payroll/dsn/dsn-events.service'
import { PAYROLL_READ, PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { endOfContract, loadEndOfContract } from '@/lib/payroll/end-of-contract-documents.service'
import type { GeneratedFile } from '@/lib/api/download'

const companyId = z.string().min(1, 'La société est requise').describe('Company id, from list_companies.')
const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois invalide (AAAA-MM)')
  .describe('Month, yyyy-mm.')

const GetPayrollInput = z.strictObject({
  companyId,
  section: z
    .enum(['employees', 'settings', 'months', 'period', 'events', 'equity-gains', 'annual', 'end-of-contract'], { error: 'Section inconnue : employees, settings, months, period, events, equity-gains, annual ou end-of-contract' })
    .describe('employees: employees and contracts; settings: DSN settings; months: the months and their status; period: a month with its payslips; events: work stoppages and ends of contract with their signalements; equity-gains: stock options, free shares and BSPCE with their statement and withholding; annual: the yearly and headcount-threshold obligations of a calendar year; end-of-contract: the end of one contract (contractId) with what its documents say, its collective agreement and the conventional notice (agreementNotice, IDCC 1486).'),
  month: month.optional().describe('period: the month, yyyy-mm (required).'),
  year: z.number().int().min(2020).max(2100).optional().describe('annual: the calendar year (default: the current one).'),
  contractId: z.string().min(1).max(64).optional().describe('end-of-contract: the contract id, from get_payroll section events (required).'),
})

const ExportPayrollInput = z.strictObject({
  companyId,
  file: z.enum(['payslip', 'dsn', 'signal', 'end_of_contract'], { error: 'Fichier inconnu : payslip, dsn, signal ou end_of_contract' }).describe('payslip: the PDF of one payslip; dsn: the DSN mensuelle of a month computed in Kledg; signal: a signalement d’évènement; end_of_contract: a draft document of the end of a contract (PDF).'),
  document: z.enum(['certificate', 'receipt', 'france-travail']).optional().describe('end_of_contract: certificate (certificat de travail, C. trav. D1234-6, with the portabilité of CSS L911-8), receipt (reçu pour solde de tout compte, L1234-20, from the last payslip) or france-travail (the data of the attestation employeur, R1234-9) (required, with id the contract id).'),
  kind: z.enum(['work_stoppage', 'work_return', 'end_of_contract']).optional().describe('signal: work_stoppage (nature 04) or work_return (05, an early return) with the stoppage id, end_of_contract (07) with the contract id (required).'),
  id: z.string().min(1).max(100).optional().describe('signal: the stoppage id or, for end_of_contract, the contract id, from get_payroll section events (required).'),
  cancel: z.boolean().optional().describe('signal end_of_contract: cancels the signalement sent (type 04).'),
  payslipId: z.string().min(1).max(100).optional().describe('payslip: the payslip id, from get_payroll section period (required).'),
  month: month.optional().describe('dsn: the month, yyyy-mm (required).'),
  test: z.boolean().optional().describe('dsn and signal: a test file (S10.G00.00.005 = 01), true by default.'),
})

export function registerPayrollReadTools(server: McpServer, access: McpAccess, guard: CompanyGuard) {
  server.registerTool(
    'get_payroll',
    {
      title: 'Paie',
      description: describeTool({
        summary:
          'The payroll of a company (docs/paie.md). section employees: employees with their DSN identity (NIR, birth) and contracts (CDI or CDD, dates, monthly gross, working time share, withholding rate and the identifier of a rate sent by the DGFiP, contract number, statut conventionnel, PCS-ESE, IDCC, classification in the grid of the agreement (agreementCategory, agreementCoefficient, agreementLevel, agreementEchelon, agreementWelcomePeriod, workingTimeArrangement), end reason). section settings: the IDCC of the collective agreement of the main activity (idcc), establishment declared and the INSEE code of its commune, DSN contact, SIRET of the URSSAF and of the AGIRC-ARRCO group, IBAN, AT risk code, death-cover contract and insurer, headcounts of the five previous years, the compte AT/MP (accidentAccountOpenedOn) and the rate it notified with the day it applies from (the default rate of the months). section months: each month from the first one computed or imported, most recent first, with its status, source, payslip count and when its DSN was exported, and current, the month to work on (the first one computed in Kledg and not closed, else the next). section period with month: status (none, open, closed), source (kledg computed, dsn imported), the inputs of the month, the contracts with their variable elements, every payslip (items, contributions by line with base, rates, amounts, the version and the sources of the rule of @kledg/law, year-to-date amounts, notes, and agreement: the collective agreement named with its KALI url, whether @kledg/law holds it (IDCC 1486, 1979, 2216), the classification, the minimum wage of the classification against the base pay and the shortfall, and for IDCC 1486 the yearly pay floor of réalisation de missions or forfait jours) the draft payroll entry, dsnExportedAt (a month computed in Kledg closes only once its DSN is exported) and replaceableUntil (the last day its DSN can be replaced, and a closed month reopened). section events: the work stoppages (reason, dates, subrogation, early return) and the contracts with an end date, each with the last signalement exported (order number, day, normal, replace or cancel). section equity-gains: the exercises of stock options and BSPCE and final acquisitions of free shares, each with its individual statement (due day, duplicate to the tax office, copy to the account keeper; CGI ann. III art. 38 septdecies, 41 V bis) and, for a beneficiary not domiciled in France who sold, the withholding of CGI art. 182 A ter (rate or tariff, amount, final or not, 2494-BIS-SD and due day, or the account keeper withholds), from @kledg/law. section annual with year: the average headcounts of the year and the six before (CSS art. L130-1, from the contracts of the payroll, else the headcounts of the settings), the facts the company entered for the year, and each obligation with applies (true, false, or null when Kledg cannot tell), the reason (threshold and headcount), the amount, the deadlines and the sources of @kledg/law: employment of disabled workers (C. trav. L5212-1, D5212-2 to D5212-24, declared in the DSN of the period D5212-8 sets, April of the next year since 2023), participation (L3322-2, reserve of L3324-1), value sharing of 11 employees (loi n° 2023-1107 art. 5), construction effort (CCH L313-1, L313-4: investment and 2485-SD), contribution supplémentaire à l’apprentissage (L6242-1), tax on foreign workers (CESEDA L436-10, D436-1, D436-2), exposures of the compte professionnel de prévention (D4163-2; declared at the latest with the December pay, or the last pay of a contract of one month or more ended in the year, correctable until 5 or 15 April of the next year, R4163-8), BTP paid leave fund (D3141-12), filing of apprenticeship contracts with the OPCO (D6224-1). An employee’s taxCountry other than France puts its pay under the withholding of CGI art. 182 A instead of the PAS (payslip withholdingKind non-resident, account 4425, 2494-SD). Each payslip also lists exemptItems, the sums paid outside the gross (transport passes refunded at half of their cost, C. trav. art. R3261-1; the part of an indemnity of rupture excluded from contributions, CSS art. L242-1, II, 7°, from its part not taxable that Kledg computes under CGI art. 80 duodecies (elements terminationConventionalCents and terminationPensionEntitled; the notes give the taxable part and the part in the CSG base of CSS art. L136-1-1, III, 5°), with the employer contribution of L137-12 on a rupture conventionnelle or a mise à la retraite; intéressement and participation with their forfait social, L137-15), the employer’s sick pay of a work stoppage (item maintien-salaire, C. trav. art. L1226-1, D1226-1 to D1226-5) and the collective health cover (line mutuelle, its employer share checked against L911-7, the waivers of D911-2 and R242-1-6, the portabilité of L911-8 in the notes). Each employee carries its healthCoverWaiver and healthCoverWaiverCheck (allowed, rule); each work stoppage of section events its sickPay (entitled, waiting days, days at 90 % and two thirds, guarantee); each equity gain its employerContribution (CSS art. L137-13, amount and dueMonth of the DSN) and employeeContribution (L137-14). The settings carry the health cover (healthCoverMonthly, healthCoverEmployer, healthCoverAct); its employer share, and the deductible prévoyance contributions above their limit, are added to the net taxable pay (CGI art. 83, 1° quater). The section employees also carries notices: an unpaid président (no DSN, no contributions, no social protection; SAS dividends bear no social contributions), the compte AT/MP not opened or no rate notified for the year.',
        access: 'read',
        permission: PAYROLL_READ,
        amounts: 'euros',
        units: 'Amounts in euros; rates in percents; days as yyyy-mm-dd.',
        never: 'computes, closes or changes a month, or files a DSN.',
      }),
      inputSchema: GetPayrollInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(GetPayrollInput, raw)
        await guard.require(args.companyId, PAYROLL_READ)
        if (args.section === 'employees') return json({ ...(forAssistant(await listEmployees(args.companyId)) as object), reviewUrl: kledgPageUrl(args.companyId, 'paie') })
        if (args.section === 'settings') return json({ ...(forAssistant(await loadPayrollSettings(args.companyId)) as object), reviewUrl: kledgPageUrl(args.companyId, 'paie') })
        if (args.section === 'equity-gains') return json({ ...(forAssistant(await listEquityGains(args.companyId)) as object), reviewUrl: kledgPageUrl(args.companyId, 'paie/salaries') })
        if (args.section === 'annual') return json({ ...(forAssistant(await loadAnnualPayroll(args.companyId, args.year === undefined ? {} : { year: args.year })) as object), reviewUrl: kledgPageUrl(args.companyId, 'paie') })
        if (args.section === 'events') return json({ ...(forAssistant(await listDsnEvents(args.companyId)) as object), reviewUrl: kledgPageUrl(args.companyId, 'paie/dsn') })
        if (args.section === 'months') return json({ ...(forAssistant(await listPayMonths(args.companyId, parisIsoDay(new Date()))) as object), reviewUrl: kledgPageUrl(args.companyId, 'paie') })
        if (args.section === 'end-of-contract') {
          if (!args.contractId) throw new ValidationError('Contrat requis (contractId) pour la section end-of-contract.')
          return json({ ...(forAssistant(await loadEndOfContract(args.companyId, args.contractId)) as object), reviewUrl: kledgPageUrl(args.companyId, 'paie/dsn') })
        }
        if (!args.month) throw new ValidationError('Mois requis (AAAA-MM) pour la section period.')
        return json({ ...(forAssistant(await loadPayPeriod(args.companyId, { month: args.month })) as object), reviewUrl: kledgPageUrl(args.companyId, 'paie') })
      }),
  )

  server.registerTool(
    'export_payroll_file',
    {
      title: 'Exporter un bulletin ou la DSN',
      description: describeTool({
        summary:
          'Generates a payroll file exactly as its button in Kledg (same service, same checks) and returns it as an embedded resource (base64 blob with its MIME type and file name). file payslip: the PDF of a payslip computed in Kledg (mentions of C. trav. art. R3243-1). file dsn: the DSN mensuelle of a month computed in Kledg (norm P26V01, ISO-8859-1), refused with the list of what is missing; its warnings list what the file leaves out. A DSN exported again after a real one replaces it (annule et remplace intégral, type 03), until the day before its due date. file signal: a signalement d’évènement written from Kledg’s data (work stoppage, early return, end of contract with the pay of its last month); exported again, it replaces the last one sent; cancel withdraws the one of an end of contract. Every file is kept in Kledg with its order number; it must be checked with DSN-val and filed on net-entreprises.fr by the user.',
        access: 'read',
        permission: PAYROLL_WRITE,
        amounts: 'euros',
        units: 'Amounts in the files are in euros.',
        never: 'files the DSN, pays contributions, or creates a download link.',
      }),
      inputSchema: ExportPayrollInput,
      annotations: READ_ONLY,
    },
    (raw: unknown) =>
      run(async () => {
        const args = parseInput(ExportPayrollInput, raw)
        await guard.require(args.companyId, PAYROLL_WRITE)
        await enforceRateLimit('export', access.user.id)
        if (args.file === 'payslip') {
          if (!args.payslipId) throw new ValidationError('Bulletin requis (payslipId).')
          return fileResult(await exportPayslip(args.companyId, args.payslipId), `companies/${args.companyId}/payroll/payslips/${args.payslipId}`)
        }
        if (args.file === 'end_of_contract') {
          if (!args.id || !args.document) throw new ValidationError('Document de fin de contrat requis : id (le contrat) et document.')
          return fileResult((await endOfContract(args.companyId, { contractId: args.id, document: args.document, format: 'pdf' })) as GeneratedFile, `companies/${args.companyId}/payroll/end-of-contract/${args.id}/${args.document}`)
        }
        if (args.file === 'signal') {
          if (!args.kind || !args.id) throw new ValidationError('Signalement requis : kind et id.')
          const { file, warnings } = await exportSignal(args.companyId, { kind: args.kind, id: args.id, test: args.test ?? true, cancel: args.cancel ?? false })
          return fileResult(file, `companies/${args.companyId}/payroll/dsn/signals/${args.kind}/${args.id}`, { kind: args.kind, warnings })
        }
        if (!args.month) throw new ValidationError('Mois requis (AAAA-MM) pour la DSN.')
        const { file, warnings } = await exportDsn(args.companyId, { month: args.month, test: args.test ?? true })
        return fileResult(file, `companies/${args.companyId}/payroll/dsn/${args.month}`, { month: args.month, warnings })
      }),
  )
}
