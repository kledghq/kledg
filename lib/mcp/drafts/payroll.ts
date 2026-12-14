/**
 * Draft-level tools of the payroll (docs/paie.md), each through the service
 * of its route with the route's right (entries:create):
 * - create_employee: POST /api/companies/[id]/payroll/employees;
 * - update_employee: PATCH .../payroll/employees;
 * - save_payroll_settings: PUT .../payroll/settings;
 * - save_pay_elements: PUT .../payroll/elements;
 * - compute_pay_period: PUT .../payroll/periods;
 * - delete_pay_period: DELETE .../payroll/periods;
 * - prepare_payroll_entry: POST .../payroll/entries (DRAFT entry).
 * Closing a month and importing a DSN are full control tools
 * (lib/mcp/full-control/payroll.ts). None files a DSN or pays.
 */

import { assistantShape, forAssistant, routeBody } from '@/lib/mcp/euros'
import { kledgPageUrl } from '@/lib/mcp/tool-meta'
import { createEmployee, updateEmployee } from '@/lib/payroll/manage-employees.service'
import { savePayrollSettings } from '@/lib/payroll/payroll-settings.service'
import { computePayPeriod, deletePayPeriod, savePayElements } from '@/lib/payroll/pay-period.service'
import { preparePayrollEntry } from '@/lib/payroll/prepare-payroll-entry.service'
import { PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { ComputePayPeriodBodySchema, CreateEmployeeBodySchema, MonthBodySchema, PayrollEntryBodySchema, PayrollSettingsBodySchema, SavePayElementsBodySchema, UpdateEmployeeBodySchema } from '@/lib/payroll/schemas'
import { draftTool, type RegisterDraftTool } from './define'

const PAGE = 'paie'

const createEmployeeTool = draftTool({
  name: 'create_employee',
  title: 'Ajouter un salarié',
  summary:
    'Adds an employee with the identity the DSN declares (names, job, matricule, NIR without its key, birth date, place, department and country, address) and a first contract: kind (permanent, fixed_term with its end date, or corporate_officer: the mandat social of the président of a SAS or SASU or an officer of a SA, assimilé salarié, paid without unemployment insurance nor réduction générale), executive, start date, monthly gross (euros), working time share (1 for full time), withholding rate (percent sent by the DGFiP; null for the neutral rate), contract number, statut conventionnel, PCS-ESE, IDCC, motif de recours of a CDD. A NIR already used in the company is refused (409).',
  never: 'computes a payslip or files anything.',
  amounts: 'euros',
  input: assistantShape(CreateEmployeeBodySchema),
  permission: PAYROLL_WRITE,
  destructive: false,
  idempotent: false,
  async execute(args) {
    const { companyId, ...body } = args
    const employee = await createEmployee(companyId, routeBody(CreateEmployeeBodySchema, body))
    return { changes: forAssistant(employee), reviewUrl: kledgPageUrl(companyId, PAGE), message: `Salarié ${employee.firstName} ${employee.lastName} ajouté.` }
  },
  audit: (_args, result) => ({ employeeId: (result.changes as { id?: string }).id ?? null }),
})

const updateEmployeeTool = draftTool({
  name: 'update_employee',
  title: 'Modifier un salarié',
  summary:
    'Changes an employee (from get_payroll section employees) and, with contract, one of its contracts: end date and end reason (S21.G00.62.002 code), executive, monthly gross (euros), working time share, withholding rate (percent), IDCC, PCS-ESE, statut conventionnel, motif de recours. An absent field is left unchanged. Months already computed keep their payslips until they are computed again.',
  never: 'recomputes a month or files anything.',
  amounts: 'euros',
  input: assistantShape(UpdateEmployeeBodySchema),
  permission: PAYROLL_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, ...body } = args
    const employee = await updateEmployee(companyId, routeBody(UpdateEmployeeBodySchema, body))
    return { changes: forAssistant(employee), reviewUrl: kledgPageUrl(companyId, PAGE), message: `Salarié ${employee.firstName} ${employee.lastName} modifié.` }
  },
  audit: (args) => ({ employeeId: args.employeeId }),
})

const savePayrollSettingsTool = draftTool({
  name: 'save_payroll_settings',
  title: 'Régler la paie et la DSN',
  summary:
    'Records the payroll settings as a whole: the establishment declared (from get_company_settings; null: the main one), the DSN contact (name, email, phone), the SIRET of the URSSAF and of the AGIRC-ARRCO group, the IBAN debited for the payments the DSN orders, the AT risk code, the INSEE code of the commune of the establishment (needed when a versement mobilité is due; not the postal code), the death-cover contract of cadres (contract reference, DSN code of the insurer, delegate only if the insurer asks), and the annual headcounts of the five previous years (most recent first; CSS art. L130-1, II).',
  never: 'files a DSN or pays.',
  amounts: 'none',
  input: assistantShape(PayrollSettingsBodySchema),
  permission: PAYROLL_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, ...body } = args
    const settings = await savePayrollSettings(companyId, routeBody(PayrollSettingsBodySchema, body))
    return { changes: forAssistant(settings), reviewUrl: kledgPageUrl(companyId, PAGE), message: 'Réglages de la paie enregistrés.' }
  },
  audit: () => ({}),
})

const savePayElementsTool = draftTool({
  name: 'save_pay_elements',
  title: 'Saisir les éléments variables du mois',
  summary:
    'Records the variable elements of a contract for a month, replacing them: unpaid absence (hours, and calendar days for the ceiling), overtime or complementary hours week by week (six weeks at most), bonus, benefit in kind and advance already paid (euros), paid leave days taken, and whether the end-of-contract indemnity of a CDD is owed. Refused on a closed month. Then compute_pay_period computes the month.',
  never: 'computes or closes the month.',
  amounts: 'euros',
  input: assistantShape(SavePayElementsBodySchema),
  permission: PAYROLL_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, ...body } = args
    const saved = await savePayElements(companyId, routeBody(SavePayElementsBodySchema, body))
    return { changes: forAssistant(saved), reviewUrl: kledgPageUrl(companyId, PAGE), message: `Éléments de ${args.month} enregistrés.` }
  },
  audit: (args) => ({ month: args.month, contractId: args.contractId }),
})

const computePayPeriodTool = draftTool({
  name: 'compute_pay_period',
  title: 'Calculer la paie du mois',
  summary:
    'Computes the payslip of every contract that covers a day of the month with the rules of @kledg/law, from the inputs of the month (annual headcount, AT/MP rate notified, versement mobilité rate and population, rates in percent) and the variable elements, and replaces the payslips of the month. Months follow each other within a year (the year-to-date amounts regularise the capped base and the réduction générale): the month before must be computed or imported, and a month followed by another, closed, or imported from a DSN is refused (409). Read the result with get_payroll section period.',
  never: 'closes the month, posts an entry or files a DSN.',
  amounts: 'euros',
  input: assistantShape(ComputePayPeriodBodySchema),
  permission: PAYROLL_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, ...body } = args
    const view = await computePayPeriod(companyId, routeBody(ComputePayPeriodBodySchema, body))
    return { changes: { month: view.month, payslips: view.payslips.length, gross: forAssistant({ totalCents: view.payslips.reduce((s, p) => s + p.grossCents, 0) }) }, reviewUrl: kledgPageUrl(companyId, PAGE), message: `Paie de ${view.month} calculée : ${view.payslips.length} bulletin(s).` }
  },
  audit: (args) => ({ month: args.month }),
})

const deletePayPeriodTool = draftTool({
  name: 'delete_pay_period',
  title: 'Supprimer les bulletins du mois',
  summary: 'Deletes the payslips of the last open month (its variable elements stay). Refused on a closed month, a month imported from a DSN, or a month followed by another (409).',
  never: 'deletes a closed month, an imported month, or an entry.',
  amounts: 'none',
  input: MonthBodySchema.shape,
  permission: PAYROLL_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args) {
    const { companyId, ...body } = args
    await deletePayPeriod(companyId, routeBody(MonthBodySchema, body))
    return { changes: { month: args.month, deleted: true }, reviewUrl: kledgPageUrl(companyId, PAGE), message: `Bulletins de ${args.month} supprimés.` }
  },
  audit: (args) => ({ month: args.month }),
})

const preparePayrollEntryTool = draftTool({
  name: 'prepare_payroll_entry',
  title: 'Préparer l’écriture de paie',
  summary:
    'Prepares the payroll entry of a month computed in Kledg as a DRAFT entry in the OD journal on the last day of the month, reference PAIE-<yyyy-mm>: gross less benefits in kind (6411), employer contributions by organism (645x, 633x), net pay (421), advances (425), contributions due (431, 437) and withholding (4421). Idempotent: unchanged, replaced, or left alone once validated. Refused for a month never computed or imported from a DSN (409).',
  never: 'validates the entry, files a DSN or pays.',
  amounts: 'euros',
  input: PayrollEntryBodySchema.shape,
  permission: PAYROLL_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, ...body } = args
    const result = await preparePayrollEntry(companyId, routeBody(PayrollEntryBodySchema, body))
    return { changes: forAssistant(result), reviewUrl: kledgPageUrl(companyId, result.entryId ? `entries/${result.entryId}` : PAGE), message: result.message }
  },
  audit: (args, result) => ({ month: args.month, entryId: (result.changes as { entryId?: string | null }).entryId ?? null }),
})

export function registerPayrollDraftTools(register: RegisterDraftTool): void {
  register(createEmployeeTool)
  register(updateEmployeeTool)
  register(savePayrollSettingsTool)
  register(savePayElementsTool)
  register(computePayPeriodTool)
  register(deletePayPeriodTool)
  register(preparePayrollEntryTool)
}
