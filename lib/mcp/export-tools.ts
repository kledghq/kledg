/**
 * Read tool of the file exports: export_report, one tool for every
 * export route (balance sheet and income statement PDF and Excel, annexe,
 * fixed asset movements, corporate tax, statement of the vehicles, VAT return, local taxes, dividends,
 * relevé des frais généraux (2067), DAS2, e-invoice, e-reporting,
 * remuneration, bilan pédagogique et financier, financial indicators, aged and auxiliary balances, journal,
 * cash forecast, group). For each report, the same rule as its route:
 * - the company guard with the route's right (reports:export, the
 *   *_EXPORT constants of each feature), so the connection's grant and the
 *   user's role apply; the group exports check each subsidiary read through
 *   the guard too (mcpGroupAccess);
 * - the route's own query schema parses the parameters (same French
 *   messages), then the same service generates the file;
 * - the export rate limit of the routes.
 * The file is returned as an MCP embedded resource (lib/mcp/file-result.ts):
 * no download URL is ever created.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { CompanyGuard, McpAccess } from '@/lib/mcp/company-access'
import { run } from '@/lib/mcp/tool-result'
import { READ_ONLY, describeTool } from '@/lib/mcp/tool-meta'
import { fileResult, MAX_MCP_FILE_BYTES } from '@/lib/mcp/file-result'
import { mcpGroupAccess } from '@/lib/mcp/corporate-tax-tools'
import { exportVehicleStatement, VehicleStatementQuerySchema } from '@/lib/corporate-tax/export-vehicle-statement.service'
import { AllocationStatementExportQuerySchema, exportVehicleAllocationStatement } from '@/lib/corporate-tax/export-vehicle-allocation-statement.service'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportArticle117Answer } from '@/lib/tax-audit/export-article-117-answer.service'
import { TAX_AUDIT_EXPORT } from '@/lib/tax-audit/permissions'
import type { GeneratedFile } from '@/lib/api/download'
import type { Permission } from '@/lib/rbac/authorize'
import type { GroupAccess } from '@/lib/management-fees/access'
import { StatementExportQuerySchema, StatementQuerySchema, JournalReportQuerySchema } from '@/lib/reports/report-query'
import {
  exportBalanceSheetExcel,
  exportBalanceSheetPdf,
  exportIncomeStatementExcel,
  exportIncomeStatementPdf,
  exportJournalExcel,
} from '@/lib/reports/export-reports.service'
import { AnnexeExportQuerySchema } from '@/lib/annexe/schemas'
import { exportAnnexe } from '@/lib/annexe/export-annexe.service'
import { exportAccountingProcedures } from '@/lib/accounting-procedures/export-accounting-procedures.service'
import { PROCEDURES_EXPORT } from '@/lib/accounting-procedures/permissions'
import { ProceduresExportQuerySchema } from '@/lib/accounting-procedures/schemas'
import { exportFixedAssetMovements, FixedAssetExportQuerySchema } from '@/lib/annexe/export-fixed-asset-movements.service'
import { exportLiasse, LiasseExportQuerySchema } from '@/lib/liasse/export-liasse.service'
import { CorporateTaxExportQuerySchema, exportCorporateTax } from '@/lib/corporate-tax/export-corporate-tax.service'
import { CORPORATE_TAX_EXPORT } from '@/lib/corporate-tax/permissions'
import { exportVatReturn, VatReturnExportQuerySchema } from '@/lib/vat-returns/export-vat-return.service'
import { exportOssReturn, OssReturnExportQuerySchema } from '@/lib/vat-returns/export-oss-return.service'
import { VAT_RETURN_EXPORT } from '@/lib/vat-returns/permissions'
import { exportLocalTaxes, LocalTaxesExportQuerySchema } from '@/lib/local-taxes/export-local-taxes.service'
import { exportTrainingReport, TrainingReportExportQuerySchema } from '@/lib/training-report/export-training-report.service'
import { TRAINING_REPORT_EXPORT } from '@/lib/training-report/permissions'
import { LOCAL_TAXES_EXPORT } from '@/lib/local-taxes/permissions'
import { exportDividends } from '@/lib/dividends/export-dividends.service'
import { DIVIDENDS_EXPORT } from '@/lib/dividends/permissions'
import { DividendsExportQuerySchema } from '@/lib/dividends/schemas'
import { exportGeneralExpenses } from '@/lib/general-expenses/export-general-expenses.service'
import { GENERAL_EXPENSES_EXPORT } from '@/lib/general-expenses/permissions'
import { GeneralExpensesQuerySchema } from '@/lib/general-expenses/schemas'
import { exportFeesReturn } from '@/lib/fees-return/export-fees-return.service'
import { exportForm2494 } from '@/lib/invoices/export-form-2494.service'
import { FORM_2494_EXPORT } from '@/lib/invoices/form-2494-permissions'
import { Form2494ExportQuerySchema } from '@/lib/invoices/form-2494-schemas'
import { FEES_RETURN_EXPORT } from '@/lib/fees-return/permissions'
import { FeesReturnExportQuerySchema } from '@/lib/fees-return/schemas'
import { exportLoansReturn } from '@/lib/loans/export-loans-return.service'
import { LOANS_EXPORT } from '@/lib/loans/permissions'
import { LoansExportQuerySchema } from '@/lib/loans/schemas'
import { exportDecloyer } from '@/lib/premises/export-decloyer.service'
import { CfeDeclarationQuerySchema, exportCfeDeclaration } from '@/lib/local-taxes/cfe-declaration.service'
import { PREMISES_EXPORT } from '@/lib/premises/permissions'
import { PremisesExportQuerySchema } from '@/lib/premises/schemas'
import { E_INVOICE_FORMATS, exportEInvoice } from '@/lib/e-invoicing/export-e-invoice.service'
import { exportEReporting } from '@/lib/e-invoicing/e-reporting.service'
import { E_INVOICING_EXPORT } from '@/lib/e-invoicing/permissions'
import { exportRegisters } from '@/lib/registers/export-registers.service'
import { exportChangeDossier } from '@/lib/company-changes/export-change.service'
import { exportStatutes } from '@/lib/company-changes/statutes.service'
import { CHANGES_EXPORT } from '@/lib/company-changes/permissions'
import { exportLatePaymentReminder } from '@/lib/late-payments/export-reminder.service'
import { LATE_PAYMENTS_EXPORT } from '@/lib/late-payments/permissions'
import { REGISTERS_EXPORT } from '@/lib/registers/permissions'
import { RegistersExportQuerySchema, SmeStatementQuerySchema } from '@/lib/registers/schemas'
import { exportSmeStatement } from '@/lib/registers/sme-statements.service'
import { exportRemuneration, RemunerationExportQuerySchema } from '@/lib/remuneration/export-remuneration.service'
import { REMUNERATION_EXPORT } from '@/lib/remuneration/permissions'
import {
  exportFinancialIndicators,
  FinancialIndicatorsExportQuerySchema,
} from '@/lib/reports/financial-indicators/export-financial-indicators.service'
import { AgedBalanceQuerySchema, AuxiliaryBalanceQuerySchema } from '@/lib/reports/third-parties/get-third-party-reports.service'
import { exportAgedBalanceExcel, exportAuxiliaryBalanceExcel } from '@/lib/reports/third-parties/export-third-party-reports.service'
import { exportGroup, GROUP_REPORTS, GroupExportQuerySchema } from '@/lib/group/export-group.service'
import { CashForecastQuerySchema } from '@/lib/cash-forecast/load-cash-forecast.service'
import { exportCashForecast } from '@/lib/cash-forecast/export-cash-forecast.service'
import { AnalyticReportQuerySchema, exportAnalyticReportExcel } from '@/lib/analytics/get-analytic-report.service'

const REPORT_EXPORT: Permission = { reports: ['export'] }

interface ExportDefinition {
  /** The right of the route, checked in the company. */
  permission: Permission
  /** The route's query schema and its service. */
  generate: (companyId: string, query: Record<string, string>, group: GroupAccess) => Promise<GeneratedFile>
}

/** An export: the route's schema parses the query (French messages), then its service runs. */
function exportOf<S extends z.ZodType>(
  permission: Permission,
  schema: S,
  generate: (companyId: string, query: z.output<S>, group: GroupAccess) => Promise<GeneratedFile>,
): ExportDefinition {
  return { permission, generate: async (companyId, query, group) => generate(companyId, schema.parse(query), group) }
}

/** Every export route, by report name (route in the comment). */
const EXPORTS = {
  /** GET /api/companies/[id]/balance-sheet/export-pdf */
  balance_sheet_pdf: exportOf(REPORT_EXPORT, StatementQuerySchema, (companyId, query) => exportBalanceSheetPdf(companyId, query)),
  /** GET /api/companies/[id]/balance-sheet/export-excel */
  balance_sheet_excel: exportOf(REPORT_EXPORT, StatementExportQuerySchema, (companyId, query) => exportBalanceSheetExcel(companyId, query)),
  /** GET /api/companies/[id]/income-statement/export-pdf */
  income_statement_pdf: exportOf(REPORT_EXPORT, StatementQuerySchema, (companyId, query) => exportIncomeStatementPdf(companyId, query)),
  /** GET /api/companies/[id]/income-statement/export-excel */
  income_statement_excel: exportOf(REPORT_EXPORT, StatementQuerySchema, (companyId, query) => exportIncomeStatementExcel(companyId, query)),
  /** GET /api/accounting-procedures/export */
  accounting_procedures: exportOf(PROCEDURES_EXPORT, ProceduresExportQuerySchema, (companyId, query) => exportAccountingProcedures(companyId, query.format)),
  /** GET /api/annexe/export */
  annexe: exportOf(REPORT_EXPORT, AnnexeExportQuerySchema, (companyId, query, group) => exportAnnexe(companyId, query.fiscalYearId, query.format, group)),
  /** GET /api/reports/fixed-asset-movements/export */
  fixed_asset_movements: exportOf(REPORT_EXPORT, FixedAssetExportQuerySchema, (companyId, query) => exportFixedAssetMovements(companyId, query)),
  /** GET /api/reports/liasse/export */
  liasse: exportOf(REPORT_EXPORT, LiasseExportQuerySchema, (companyId, query, group) => exportLiasse(companyId, query, group)),
  /** GET /api/companies/[id]/corporate-tax/export */
  corporate_tax: exportOf(CORPORATE_TAX_EXPORT, CorporateTaxExportQuerySchema, (companyId, query, group) => exportCorporateTax(companyId, query, { access: group })),
  /** GET /api/companies/[id]/corporate-tax/vehicles/statement */
  vehicles: exportOf(CORPORATE_TAX_EXPORT, VehicleStatementQuerySchema, (companyId, query) => exportVehicleStatement(companyId, query)),
  /** GET /api/companies/[id]/corporate-tax/vehicles/allocation-statement/export */
  vehicle_allocation_statement: exportOf(CORPORATE_TAX_EXPORT, AllocationStatementExportQuerySchema, (companyId, query) => exportVehicleAllocationStatement(companyId, query)),
  /** GET /api/companies/[id]/vat-returns/export */
  vat_return: exportOf(VAT_RETURN_EXPORT, VatReturnExportQuerySchema, (companyId, query) => exportVatReturn(companyId, query)),
  /** GET /api/companies/[id]/vat-returns/oss/export (the quarter in `period`, yyyy-Tn) */
  oss_return: exportOf(VAT_RETURN_EXPORT, z.object({ period: OssReturnExportQuerySchema.shape.quarter }), (companyId, query) => exportOssReturn(companyId, { quarter: query.period })),
  /** GET /api/companies/[id]/local-taxes/export */
  local_taxes: exportOf(LOCAL_TAXES_EXPORT, LocalTaxesExportQuerySchema, (companyId, query) => exportLocalTaxes(companyId, query)),
  /** GET /api/companies/[id]/local-taxes/cfe-declaration */
  cfe_declaration: exportOf(LOCAL_TAXES_EXPORT, CfeDeclarationQuerySchema, (companyId, query) => exportCfeDeclaration(companyId, query)),
  /** GET /api/companies/[id]/dividends/export */
  dividends: exportOf(DIVIDENDS_EXPORT, DividendsExportQuerySchema, (companyId, query) => exportDividends(companyId, query)),
  /** GET /api/companies/[id]/general-expenses/export (payroll rights: names and pay) */
  general_expenses: exportOf(GENERAL_EXPENSES_EXPORT, GeneralExpensesQuerySchema, (companyId, query) => exportGeneralExpenses(companyId, query)),
  /** GET /api/companies/[id]/fees-return/export */
  fees_return: exportOf(FEES_RETURN_EXPORT, FeesReturnExportQuerySchema, (companyId, query) => exportFeesReturn(companyId, query)),
  /** GET /api/companies/[id]/non-resident-withholding/export (the quarter in `period`, yyyy-Tn; payroll rights) */
  form_2494: exportOf(FORM_2494_EXPORT, z.object({ period: Form2494ExportQuerySchema.shape.quarter, format: Form2494ExportQuerySchema.shape.format }), (companyId, query) => exportForm2494(companyId, { quarter: query.period, format: query.format })),
  /** GET /api/companies/[id]/loans/export */
  loans_return: exportOf(LOANS_EXPORT, LoansExportQuerySchema, (companyId, query) => exportLoansReturn(companyId, query)),
  /** GET /api/companies/[id]/premises/export */
  decloyer: exportOf(PREMISES_EXPORT, PremisesExportQuerySchema, (companyId, query) => exportDecloyer(companyId, query)),
  /** GET /api/invoices/[id]/e-invoice (the invoice of the company: another company's is a 404) */
  e_invoice: exportOf(E_INVOICING_EXPORT, z.object({ invoiceId: z.string({ error: 'Indiquez la facture (invoiceId)' }).min(1).max(100), format: z.enum(E_INVOICE_FORMATS).default('factur-x') }), (companyId, query) =>
    exportEInvoice(companyId, query.invoiceId, query.format),
  ),
  /** GET /api/companies/[id]/e-invoicing/e-reporting/export */
  e_reporting: exportOf(E_INVOICING_EXPORT, z.object({ startDate: z.string({ error: 'Indiquez le premier jour (startDate)' }), endDate: z.string({ error: 'Indiquez le dernier jour (endDate)' }), format: z.enum(['json', 'csv']).default('json') }), (companyId, query) =>
    exportEReporting(companyId, { from: query.startDate, to: query.endDate, format: query.format }),
  ),
  /** GET /api/companies/[id]/registers/export */
  registers: exportOf(REGISTERS_EXPORT, RegistersExportQuerySchema, (companyId, query) => exportRegisters(companyId, query)),
  /** GET /api/companies/[id]/registers/movements/[movementId]/sme-statement */
  sme_statement: exportOf(REGISTERS_EXPORT, SmeStatementQuerySchema.extend({ movementId: z.string({ error: 'Indiquez la souscription (movementId)' }).min(1).max(100) }), (companyId, query) => exportSmeStatement(companyId, query.movementId, query)),
  /** GET /api/tax-audit/distribution-inquiries/[id]/answer (draft answer to a request of CGI art. 117) */
  article_117_answer: exportOf(TAX_AUDIT_EXPORT, z.object({ inquiryId: z.string({ error: 'Indiquez la demande (inquiryId)' }).min(1).max(100) }), (companyId, query) => exportArticle117Answer(companyId, query.inquiryId)),
  /** GET /api/companies/[id]/company-changes/[changeId]/export */
  company_change: exportOf(CHANGES_EXPORT, z.object({ changeId: z.string({ error: 'Indiquez la modification (changeId)' }).min(1).max(100) }), (companyId, query) => exportChangeDossier(companyId, query.changeId)),
  /** GET /api/companies/[id]/late-payments/[invoiceId]/reminder */
  statutes: exportOf(CHANGES_EXPORT, z.object({ format: z.enum(['pdf', 'md']).default('pdf') }), (companyId, query) => exportStatutes(companyId, query.format)),
  late_payment_reminder: exportOf(LATE_PAYMENTS_EXPORT, z.object({ invoiceId: z.string({ error: 'Indiquez la facture (invoiceId)' }).min(1).max(100), format: z.enum(['pdf', 'md']).default('pdf') }), (companyId, query) =>
    exportLatePaymentReminder(companyId, query.invoiceId, query.format),
  ),
  /** GET /api/companies/[id]/training-report/export */
  training_report: exportOf(TRAINING_REPORT_EXPORT, TrainingReportExportQuerySchema, (companyId, query) => exportTrainingReport(companyId, query)),
  /** GET /api/companies/[id]/remuneration/export */
  remuneration: exportOf(REMUNERATION_EXPORT, RemunerationExportQuerySchema, (companyId, query) => exportRemuneration(companyId, query)),
  /** GET /api/reports/financial-indicators/export */
  financial_indicators: exportOf(REPORT_EXPORT, FinancialIndicatorsExportQuerySchema, (companyId, query) => exportFinancialIndicators(companyId, query)),
  /** GET /api/reports/aged-balance/export-excel */
  aged_balance_excel: exportOf(REPORT_EXPORT, AgedBalanceQuerySchema, (companyId, query) => exportAgedBalanceExcel(companyId, query)),
  /** GET /api/reports/auxiliary-balance/export-excel */
  auxiliary_balance_excel: exportOf(REPORT_EXPORT, AuxiliaryBalanceQuerySchema, (companyId, query) => exportAuxiliaryBalanceExcel(companyId, query)),
  /** GET /api/reports/journal/export-excel */
  journal_excel: exportOf(REPORT_EXPORT, JournalReportQuerySchema, (companyId, query) => exportJournalExcel(companyId, query)),
  /** GET /api/reports/analytic/export-excel */
  analytic_excel: exportOf(REPORT_EXPORT, AnalyticReportQuerySchema, (companyId, query) => exportAnalyticReportExcel(companyId, query)),
  /** GET /api/cash-forecast/export (reports:export and banking:read) */
  cash_forecast: exportOf({ reports: ['export'], banking: ['read'] }, CashForecastQuerySchema, (companyId, query) => exportCashForecast(companyId, query)),
  /** GET /api/group/export (reports:export in the holding, reports:read in each subsidiary read) */
  group: exportOf(REPORT_EXPORT, GroupExportQuerySchema, (companyId, query, group) => exportGroup(companyId, query, group)),
} satisfies Record<string, ExportDefinition>

export type ExportReport = keyof typeof EXPORTS
const REPORTS = Object.keys(EXPORTS) as [ExportReport, ...ExportReport[]]

const text = (max: number) => z.string().max(max)

const InputSchema = z.object({
  companyId: z.string().describe('Company id, from list_companies (the holding for report group).'),
  report: z.enum(REPORTS, { error: 'Rapport inconnu' }).describe('The file to generate.'),
  fiscalYearId: text(100).optional().describe('Fiscal year id, from list_fiscal_years. Required for balance_sheet_*, income_statement_*, annexe, fixed_asset_movements, liasse, general_expenses and vehicle_allocation_statement; optional elsewhere (current or latest year; training_report: the last closed one).'),
  previousFiscalYearId: text(100).optional().describe('balance_sheet_excel: the N-1 column.'),
  variant: z.enum(['complete', 'simplified']).optional().describe('balance_sheet_*, income_statement_*: layout (complete by default).'),
  invoiceId: text(100).optional().describe('e_invoice: the sales invoice, from list_invoices; late_payment_reminder: the late customer invoice, from get_late_payments.'),
  format: text(10).optional().describe('e_invoice: factur-x, cii or ubl; e_reporting: json or csv; annexe, late_payment_reminder, statutes, accounting_procedures: pdf or md; fixed_asset_movements, liasse, corporate_tax, vehicles, vehicle_allocation_statement, vat_return, local_taxes, remuneration, fees_return, form_2494: pdf or csv; financial_indicators, group: csv or xlsx. The default of the route otherwise.'),
  startDate: text(30).optional().describe('e_reporting, auxiliary_balance_excel, journal_excel, analytic_excel, group (transactions): first day, yyyy-mm-dd.'),
  endDate: text(30).optional().describe('e_reporting, auxiliary_balance_excel, journal_excel, analytic_excel, group (transactions): last day, yyyy-mm-dd.'),
  axisId: text(100).optional().describe('analytic_excel: the analytic axis, from list_analytic_axes (required).'),
  view: z.enum(['total', 'monthly', 'compare']).optional().describe('analytic_excel: monthly adds the sheet of the result per month, compare the sheet against the previous fiscal year.'),
  crossAxisId: text(100).optional().describe('analytic_excel: a second analytic axis, adds the sheet of the cross matrix.'),
  asOf: text(30).optional().describe('aged_balance_excel: the day of the aged balance, yyyy-mm-dd.'),
  journalId: text(100).optional().describe('journal_excel: one journal (all journals by default).'),
  period: text(20).optional().describe('vat_return: the period, yyyy-mm, yyyy-Tn or yyyy (the next return due by default); oss_return: the quarter, yyyy-Tn (the last quarter ended by default); form_2494 (required): the quarter of the payments, yyyy-Tn.'),
  year: z.number().int().optional().describe('local_taxes: the year; vehicles (required): the calendar year of the statement of the vehicles (état récapitulatif, CIBS art. L. 421-164, from 2022); dividends with document ifu, fees_return (required): the year of the payments; loans_return (required): the year of the contracts; decloyer (required): the year of filing; cfe_declaration (required): the year of the creation or of the change.'),
  form: z.enum(['C', 'M']).optional().describe('cfe_declaration (required): C for the 1447-C-SD (creation of the company or of an establishment), M for the 1447-M-SD (changes of the year).'),
  document: z
    .enum(['2777', 'ifu', 'movements', 'accounts', 'transfer-order', 'beneficial-owners', 'decisions'])
    .optional()
    .describe('dividends: 2777 (the 2777-SD of a month, with month) or ifu (the IFU of a year, with year); registers: movements (register of the movements of shares), accounts (account of each holder), transfer-order (ordre de mouvement, with movementId), beneficial-owners (information document for the declaration), decisions (register of decisions).'),
  movementId: text(100).optional().describe('registers with document transfer-order: the movement, from get_registers; sme_statement (required): the subscription, from get_sme_statements.'),
  yes: text(500).optional().describe('sme_statement: the conditions met, comma separated ids (A1a, A1b, A1c, C1 to C10, from get_sme_statements).'),
  no: text(500).optional().describe('sme_statement: the conditions not met, comma separated ids; every condition is in yes or no.'),
  changeId: text(100).optional().describe('company_change: the change, from get_company_changes.'),
  inquiryId: text(100).optional().describe('article_117_answer: the request of CGI art. 117, from get_distribution_inquiries.'),
  month: text(7).optional().describe('dividends with document 2777: the month of the payments, yyyy-mm.'),
  beneficiaryId: text(100).optional().describe('dividends with document ifu: only the copy of this beneficiary (its id or its shareholder id, from get_dividends).'),
  deadline: text(60).optional().describe('corporate_tax: a deadline id from list_tax_deadlines (is-acompte, is-solde, liasse).'),
  scenarioId: text(100).optional().describe('remuneration: a saved scenario.'),
  basis: text(20).optional().describe('remuneration: current, projection or closed.'),
  inputs: text(4000).optional().describe('remuneration: the inputs changed, as JSON (same as simulate_remuneration).'),
  horizon: text(3).optional().describe('cash_forecast: 3, 6 or 12 months (the saved horizon by default).'),
  granularity: text(10).optional().describe('cash_forecast: month or week.'),
  components: text(200).optional().describe('cash_forecast: components counted, comma separated (receivables, payables, taxes, recurring, budget, trend); the saved ones by default.'),
  groupReport: z.enum(GROUP_REPORTS).optional().describe('group: which group report (combined by default).'),
  groupFilters: z
    .record(z.string().max(40), text(200))
    .optional()
    .describe('group: other options of the group report, as in the API (prefix, account, company, search, side, reconciled, provisions, asset_sales, waivers, financial_charges, other).'),
})

type Input = z.infer<typeof InputSchema>

/** The query string of the route, from the tool's arguments (strings, like a URL query). */
export function exportQuery(args: Input): Record<string, string> {
  const { companyId: _companyId, report: _report, groupReport, groupFilters, year, ...rest } = args
  void _companyId
  void _report
  const query: Record<string, string> = {}
  for (const [key, value] of Object.entries(groupFilters ?? {})) if (key !== 'companyId') query[key] = value
  for (const [key, value] of Object.entries(rest)) if (value !== undefined) query[key] = String(value)
  if (year !== undefined) query.year = String(year)
  if (groupReport) query.report = groupReport
  return query
}

export function registerExportTools(server: McpServer, access: McpAccess, guard: CompanyGuard) {
  server.registerTool(
    'export_report',
    {
      title: 'Exporter un état en fichier',
      description: describeTool({
        summary: `Generates the file of a report, exactly as its download button in Kledg (same service, same checks), and returns it in the result as an embedded resource (base64 blob with its MIME type and file name): balance_sheet_pdf, balance_sheet_excel, income_statement_pdf, income_statement_excel, annexe (pdf or md), accounting_procedures (description of the accounting procedures, C. com. R123-172; pdf or md), fixed_asset_movements (2054, 2055, 2033-C; pdf or csv), liasse (liasse fiscale of the regime, box by box; pdf or csv), vehicle_allocation_statement (statement of the passenger cars of an exercice to attach to the return of results, CGI art. 54 bis; pdf or csv), corporate_tax, vat_return, local_taxes, remuneration (pdf or csv), oss_return (the one-stop shop return of a quarter by member state and rate, csv, to enter on impots.gouv.fr), dividends (2777-SD of a month or IFU of a year, pdf), general_expenses (relevé des frais généraux 2067-SD of a fiscal year, pdf worksheet), fees_return (DAS2 of a calendar year: pdf worksheet or csv of the online form's fields), form_2494 (2494-SD of the withholdings at source on non-residents of a quarter, with period yyyy-Tn: pdf worksheet or csv of its lines), loans_return (declaration of loan contracts 2062 of a calendar year, pdf worksheet), decloyer (declaration of rents DECLOYER of a year of filing, pdf worksheet), cfe_declaration (declaration of CFE 1447-C-SD or 1447-M-SD of a year, from the premises: pdf worksheet), e_invoice (the e-invoice of a sale: Factur-X PDF/A-3, CII or UBL, EN 16931; refused with the rules broken), e_reporting (the e-reporting data of a range of days; json or csv), registers (share movements, holder accounts, ordre de mouvement, beneficial owners, decisions; pdf), sme_statement (état individuel IR-PME of a cash subscription of a natural person, CGI ann. III art. 46 AI bis; pdf, with movementId and every condition in yes or no), article_117_answer (draft answer to a request of CGI art. 117 naming the beneficiaries of an excess of distribution; pdf letter, with inquiryId), company_change (the dossier of a change of the company: decision, legal notice, documents to file; pdf, with changeId), statutes (the updated statuts to certify and file with a change; pdf or md), late_payment_reminder (the reminder of a customer invoice paid late, with its penalties and indemnity; pdf or md, with invoiceId), training_report (bilan pédagogique et financier, csv), financial_indicators (csv or xlsx), aged_balance_excel, auxiliary_balance_excel, journal_excel, analytic_excel (result per tag of an analytic axis), cash_forecast (csv), group (holding and subsidiaries; csv or xlsx). Files above ${MAX_MCP_FILE_BYTES / 1024 / 1024} MB are refused: the user downloads them from Kledg. To read the figures, prefer the matching read tool (get_balance_sheet, get_vat_return...).`,
        access: 'read',
        permission: REPORT_EXPORT,
        amounts: 'euros',
        units: 'Amounts in the file are in euros. Dates as yyyy-mm-dd.',
        never: 'creates a download link or a public URL, files a return, or changes anything (read only).',
      }),
      inputSchema: InputSchema,
      annotations: READ_ONLY,
    },
    (args) =>
      run(async () => {
        const definition = EXPORTS[args.report]
        await guard.require(args.companyId, definition.permission)
        await enforceRateLimit('export', access.user.id)
        const file = await definition.generate(args.companyId, exportQuery(args), mcpGroupAccess(access, guard))
        return fileResult(file, `companies/${args.companyId}/exports/${args.report}`, { report: args.report })
      }),
  )
}
