/**
 * Draft-level write tools (kledg:write): prepare work a person reviews in
 * Kledg. registerKledgTools (lib/mcp/tools.ts) calls this only when the
 * connection may write; every tool is registered through
 * registerDraftTool (define.ts), which checks the company guard with the
 * tool's rights on each call and writes the audit log.
 */

import type { McpServer } from '@modelcontextprotocol/server'
import type { CompanyGuard, McpAccess } from '@/lib/mcp/company-access'
import { registerDraftTool, type RegisterDraftTool } from './define'
import { registerBudgetDraftTools } from './budgets'
import { registerYearEndDraftTools } from './year-end'
import { registerExpenseReportDraftTools } from './expense-reports'
import { registerApprovalDraftTools } from './approval'
import { registerAnnexeDraftTools } from './annexe'
import { registerLiasseDraftTools } from './liasse'
import { registerSimpleModeDraftTools } from './simple-mode'
import { registerVatReturnDraftTools } from './vat-returns'
import { registerCorporateTaxDraftTools } from './corporate-tax'
import { registerRecordDraftTools } from './records'
import { registerDividendDraftTools } from './dividends'
import { registerGeneralExpensesDraftTools } from './general-expenses'
import { registerSmallReturnsDraftTools } from './small-returns'
import { registerEInvoicingDraftTools } from './e-invoicing'
import { registerRegisterDraftTools } from './registers'
import { registerCompanyChangeDraftTools } from './company-changes'
import { registerRemunerationDraftTools } from './remuneration'
import { registerTrainingDraftTools } from './training'
import { registerAnalyticsDraftTools } from './analytics'
import { registerPayrollDraftTools } from './payroll'
import { registerTaxAuditDraftTools } from './tax-audit'
import { registerCorrectiveReturnDraftTools } from './corrective-returns'

export function registerDraftTools(server: McpServer, access: McpAccess, guard: CompanyGuard): void {
  if (!access.canWrite) return
  const register: RegisterDraftTool = (tool) => registerDraftTool(server, access, guard, tool)
  registerBudgetDraftTools(register)
  registerYearEndDraftTools(register)
  registerExpenseReportDraftTools(register)
  registerApprovalDraftTools(register)
  registerAnnexeDraftTools(register)
  registerLiasseDraftTools(register)
  registerSimpleModeDraftTools(register)
  registerVatReturnDraftTools(register)
  registerCorporateTaxDraftTools(register)
  registerRecordDraftTools(register)
  registerDividendDraftTools(register)
  registerGeneralExpensesDraftTools(register)
  registerSmallReturnsDraftTools(register)
  registerEInvoicingDraftTools(register)
  registerRegisterDraftTools(register)
  registerCompanyChangeDraftTools(register)
  registerRemunerationDraftTools(register)
  registerTrainingDraftTools(register)
  registerAnalyticsDraftTools(register)
  registerPayrollDraftTools(register)
  registerTaxAuditDraftTools(register)
  registerCorrectiveReturnDraftTools(register)
}
