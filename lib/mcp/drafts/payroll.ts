/**
 * Draft-level tools of the payroll (docs/paie.md), each through the service
 * of its route with the route's right (entries:create):
 * - create_employee: POST /api/companies/[id]/payroll/employees;
 * - update_employee: PATCH .../payroll/employees;
 * - save_payroll_settings: PUT .../payroll/settings;
 * - save_pay_elements: PUT .../payroll/elements;
 * - compute_pay_period: PUT .../payroll/periods;
 * - delete_pay_period: DELETE .../payroll/periods;
 * - prepare_payroll_entry: POST .../payroll/entries (DRAFT entry);
 * - save_work_stoppage, update_work_stoppage, delete_work_stoppage:
 *   POST, PATCH, DELETE .../payroll/stoppages;
 * - save_equity_gain, update_equity_gain, delete_equity_gain: POST, PATCH,
 *   DELETE .../payroll/equity-gains;
 * - save_payroll_annual_facts: PUT .../payroll/annual.
 * Closing or reopening a month and importing a DSN are full control tools
 * (lib/mcp/full-control/payroll.ts). None files a DSN or pays.
 */

import { assistantShape, forAssistant, routeBody } from '@/lib/mcp/euros'
import { kledgPageUrl } from '@/lib/mcp/tool-meta'
import { createEmployee, updateEmployee } from '@/lib/payroll/manage-employees.service'
import { savePayrollSettings } from '@/lib/payroll/payroll-settings.service'
import { computePayPeriod, deletePayPeriod, savePayElements } from '@/lib/payroll/pay-period.service'
import { preparePayrollEntry } from '@/lib/payroll/prepare-payroll-entry.service'
import { PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { createWorkStoppage, deleteWorkStoppage, updateWorkStoppage } from '@/lib/payroll/dsn/dsn-events.service'
import { createEquityGain, deleteEquityGain, updateEquityGain } from '@/lib/payroll/equity-gains.service'
import { saveAnnualFacts } from '@/lib/payroll/annual/annual.service'
import { SaveAnnualFactsBodySchema } from '@/lib/payroll/annual/facts'
import { ComputePayPeriodBodySchema, EquityGainBodySchema, EquityGainQuerySchema, UpdateEquityGainBodySchema, CreateEmployeeBodySchema, MonthBodySchema, PayrollEntryBodySchema, PayrollSettingsBodySchema, SavePayElementsBodySchema, UpdateEmployeeBodySchema, UpdateWorkStoppageBodySchema, WorkStoppageBodySchema, WorkStoppageQuerySchema } from '@/lib/payroll/schemas'
import { draftTool, type RegisterDraftTool } from './define'

const PAGE = 'paie'

const createEmployeeTool = draftTool({
  name: 'create_employee',
  title: 'Ajouter un salarié',
  summary:
    'Adds an employee with the identity the DSN declares (names, job, matricule, NIR without its key, birth date, place, department and country, address) and a first contract: kind (permanent, fixed_term with its end date, or corporate_officer: the mandat social of the président of a SAS or SASU or an officer of a SA, assimilé salarié, paid without unemployment insurance nor réduction générale), executive, start date, monthly gross (euros), working time share (1 for full time), withholding rate (percent sent by the DGFiP; null for the neutral rate), contract number, statut conventionnel, PCS-ESE, IDCC (omitted: the IDCC of the payroll settings), the classification in the grid of the agreement (agreementCategory etam or ic and agreementCoefficient for IDCC 1486 Syntec, with workingTimeArrangement standard, missions or forfait-jours; agreementLevel and agreementEchelon for IDCC 1979 HCR; agreementLevel and agreementWelcomePeriod for IDCC 2216), motif de recours of a CDD. A NIR already used in the company is refused (409). warnings: an employment contract for the président who is the sole associé (no subordination, so the contract is at risk).',
  never: 'computes a payslip or files anything.',
  amounts: 'euros',
  input: assistantShape(CreateEmployeeBodySchema),
  permission: PAYROLL_WRITE,
  destructive: false,
  idempotent: false,
  async execute(args) {
    const { companyId, ...body } = args
    const employee = await createEmployee(companyId, routeBody(CreateEmployeeBodySchema, body))
    return { changes: forAssistant(employee), reviewUrl: kledgPageUrl(companyId, PAGE), message: [`Salarié ${employee.firstName} ${employee.lastName} ajouté.`, ...(employee.warnings ?? [])].join(' ') }
  },
  audit: (_args, result) => ({ employeeId: (result.changes as { id?: string }).id ?? null }),
})

const updateEmployeeTool = draftTool({
  name: 'update_employee',
  title: 'Modifier un salarié',
  summary:
    'Changes an employee (from get_payroll section employees) and, with contract, one of its contracts: end date and end reason (S21.G00.62.002 code), executive, monthly gross (euros), working time share, withholding rate (percent), IDCC, the classification in the grid of the agreement (agreementCategory, agreementCoefficient, agreementLevel, agreementEchelon, agreementWelcomePeriod, workingTimeArrangement; the payslip checks the minimum wage of IDCC 1486, 1979 and 2216 through @kledg/law), PCS-ESE, statut conventionnel, motif de recours, benefits (benefits in kind valued each month under the arrêté du 25 février 2025: housing with its rooms, vehicle with the day provided, flat or actual method, leased or bought and its cost in euros, fuel, electric reduction; NTIC tools; null removes them all). An absent field is left unchanged. Months already computed keep their payslips until they are computed again.',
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
    'Records the payroll settings as a whole: the establishment declared (from get_company_settings; null: the main one), the DSN contact (name, email, phone), the SIRET of the URSSAF and of the AGIRC-ARRCO group, the IBAN debited for the payments the DSN orders, the AT risk code, the INSEE code of the commune of the establishment (needed when a versement mobilité is due; not the postal code), the death-cover contract of cadres (contract reference, DSN code of the insurer, delegate only if the insurer asks), the annual headcounts of the five previous years (most recent first; CSS art. L130-1, II), the IDCC of the collective agreement of the main activity (idcc; 9999 without one; the default of the contracts that name none; C. trav. art. L2261-2), and the revaluation rates of the benefits in kind, one percent per year from 2026 (arrêté du 25 février 2025, art. 8; without the rate of a year, a payslip valuing meals or housing that year is refused).',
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
    'Records the variable elements of a contract for a month, replacing them: unpaid absence (hours, and calendar days for the ceiling), overtime or complementary hours week by week (six weeks at most), bonus, meals provided in the month (count, employee contribution per meal in euros, canteen; valued under the arrêté du 25 février 2025, art. 1), another benefit in kind at its value and advance already paid (euros), paid leave days taken, and whether the end-of-contract indemnity of a CDD is owed. Refused on a closed month. Then compute_pay_period computes the month.',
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

const STOPPAGE_FACTS =
  'reason (S21.G00.60.001: 01 maladie, 02 maternité, 03 paternité, 04 accident de trajet, 05 maladie professionnelle, 06 accident du travail, 07 femme enceinte dispensée, 09 adoption, 19 deuil d’enfant, 20 congé supplémentaire de naissance), last day worked, expected end, the day the employer learned of it, the day of the accident (required for 04, 05 and 06), subrogation and its dates, and an early return with its reason (01 normale, 03 temps partiel pour raison personnelle)'

const saveWorkStoppageTool = draftTool({
  name: 'save_work_stoppage',
  title: 'Saisir un arrêt de travail',
  summary: `Records the work stoppage of an employee's contract (not a mandat social), for its DSN signalement: ${STOPPAGE_FACTS}. Export the signalement with export_payroll_file file signal. Read them with get_payroll section events.`,
  never: 'files the signalement, changes a payslip or pays daily allowances.',
  amounts: 'none',
  input: WorkStoppageBodySchema.shape,
  permission: PAYROLL_WRITE,
  destructive: false,
  idempotent: false,
  async execute(args) {
    const { companyId, ...body } = args
    const view = await createWorkStoppage(companyId, routeBody(WorkStoppageBodySchema, body))
    return { changes: { stoppageId: view.id, employee: view.employeeName, lastWorkedDay: view.lastWorkedDay }, reviewUrl: kledgPageUrl(companyId, `${PAGE}/dsn`), message: `Arrêt de ${view.employeeName} enregistré.` }
  },
  audit: (args) => ({ contractId: args.contractId }),
})

const updateWorkStoppageTool = draftTool({
  name: 'update_work_stoppage',
  title: 'Modifier un arrêt de travail',
  summary: `Changes a work stoppage, its early return for instance (an absent field is left unchanged): ${STOPPAGE_FACTS}. A signalement already sent is corrected by exporting it again (it replaces the one sent).`,
  never: 'files the signalement or changes a payslip.',
  amounts: 'none',
  input: UpdateWorkStoppageBodySchema.shape,
  permission: PAYROLL_WRITE,
  destructive: false,
  idempotent: true,
  async execute(args) {
    const { companyId, ...body } = args
    const view = await updateWorkStoppage(companyId, routeBody(UpdateWorkStoppageBodySchema, body))
    return { changes: { stoppageId: view.id, returnDate: view.returnDate, earlyReturn: view.earlyReturn }, reviewUrl: kledgPageUrl(companyId, `${PAGE}/dsn`), message: `Arrêt de ${view.employeeName} modifié.` }
  },
  audit: (args) => ({ stoppageId: args.stoppageId }),
})

const deleteWorkStoppageTool = draftTool({
  name: 'delete_work_stoppage',
  title: 'Supprimer un arrêt de travail',
  summary: 'Deletes a work stoppage entered by mistake. Refused once its signalement was exported (409): a signalement of a stoppage is replaced, never cancelled.',
  never: 'deletes a stoppage already signalled or a DSN file.',
  amounts: 'none',
  input: WorkStoppageQuerySchema.shape,
  permission: PAYROLL_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args) {
    await deleteWorkStoppage(args.companyId, args.stoppageId)
    return { changes: { stoppageId: args.stoppageId, deleted: true }, reviewUrl: kledgPageUrl(args.companyId, `${PAGE}/dsn`), message: 'Arrêt supprimé.' }
  },
  audit: (args) => ({ stoppageId: args.stoppageId }),
})

const EQUITY_FACTS =
  'beneficiary (employeeId from get_payroll section employees, or a name), plan (stock_options, free_shares, bspce), grant date (options and free shares), day of the exercise or of the final acquisition, day of the sale of the shares, gain (euros), non-resident at the sale, three years in the company (BSPCE), gain carried by the DSN (no duplicate to the tax office), shares on an account kept by another institution (which then owes the withholding)'

const saveEquityGainTool = draftTool({
  name: 'save_equity_gain',
  title: 'Saisir une levée de stock-options, d’actions gratuites ou de BSPCE',
  summary: `Records an exercise of options or BSPCE or a final acquisition of free shares: ${EQUITY_FACTS}. Kledg then dates the individual statement due by 1 March of the next year (CGI ann. III art. 38 septdecies, 41 V bis) and, for a non-resident who sold, computes the withholding of CGI art. 182 A ter and its 2494-BIS-SD (CGI art. 1671 A), from @kledg/law; read them with get_payroll section equity-gains and list_tax_deadlines.`,
  never: 'sends the statement, files the 2494-BIS-SD or pays the withholding.',
  amounts: 'euros',
  input: assistantShape(EquityGainBodySchema),
  permission: PAYROLL_WRITE,
  destructive: false,
  idempotent: false,
  async execute(args) {
    const { companyId, ...body } = args
    const { id } = await createEquityGain(companyId, routeBody(EquityGainBodySchema, body))
    return { changes: { equityGainId: id }, reviewUrl: kledgPageUrl(companyId, `${PAGE}/salaries`), message: 'Levée enregistrée.' }
  },
  audit: (_args, result) => ({ equityGainId: (result.changes as { equityGainId?: string }).equityGainId ?? null }),
})

const updateEquityGainTool = draftTool({
  name: 'update_equity_gain',
  title: 'Modifier une levée de stock-options, d’actions gratuites ou de BSPCE',
  summary: `Replaces the facts of an exercise or acquisition (from get_payroll section equity-gains), the sale and the gain for instance: ${EQUITY_FACTS}.`,
  never: 'sends the statement, files the 2494-BIS-SD or pays the withholding.',
  amounts: 'euros',
  input: assistantShape(UpdateEquityGainBodySchema),
  permission: PAYROLL_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, ...body } = args
    const { id } = await updateEquityGain(companyId, routeBody(UpdateEquityGainBodySchema, body))
    return { changes: { equityGainId: id }, reviewUrl: kledgPageUrl(companyId, `${PAGE}/salaries`), message: 'Levée modifiée.' }
  },
  audit: (args) => ({ equityGainId: args.equityGainId }),
})

const deleteEquityGainTool = draftTool({
  name: 'delete_equity_gain',
  title: 'Supprimer une levée de stock-options, d’actions gratuites ou de BSPCE',
  summary: 'Deletes an exercise or acquisition entered by mistake, with the statement and withholding Kledg dated for it.',
  never: 'deletes anything else.',
  amounts: 'none',
  input: EquityGainQuerySchema.shape,
  permission: PAYROLL_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args) {
    await deleteEquityGain(args.companyId, args.equityGainId)
    return { changes: { equityGainId: args.equityGainId, deleted: true }, reviewUrl: kledgPageUrl(args.companyId, `${PAGE}/salaries`), message: 'Levée supprimée.' }
  },
  audit: (args) => ({ equityGainId: args.equityGainId }),
})

const saveAnnualFactsTool = draftTool({
  name: 'save_payroll_annual_facts',
  title: 'Saisir les données annuelles des obligations liées à l’effectif',
  summary:
    'Replaces the facts of a calendar year that the payroll does not hold, for the yearly and headcount-threshold obligations (read them first with get_payroll section annual): beneficiaries of the employment obligation of disabled workers under 50 and from 50, sheltered-sector contracts net of costs, deductible expenses, jobs requiring particular aptitude, no action for three years (C. trav. D5212-3, D5212-20 to D5212-24); work-study employees of the year and the year before (L6242-1); construction effort invested and surplus carried (CCH L313-1); a value-sharing scheme in place; BTP activity, main activity under another agreement, agreement of D3141-15; exposures to risk factors by employee (nights, hours, peaks, interventions, D4163-2); foreign workers hired (first work day, taxable event, contract months, monthly gross in euros, seasonal, young professional, language assistant, exempt); apprenticeship contracts (name, start). Returns the obligations computed again by @kledg/law.',
  never: 'files a DSN, a 2485-SD or a VAT annex, pays anything or sends a contract to the OPCO.',
  amounts: 'euros',
  input: assistantShape(SaveAnnualFactsBodySchema),
  permission: PAYROLL_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, ...body } = args
    const view = await saveAnnualFacts(companyId, routeBody(SaveAnnualFactsBodySchema, body))
    return { changes: forAssistant({ year: view.year, obligations: view.obligations }), reviewUrl: kledgPageUrl(companyId, PAGE), message: `Données ${view.year} enregistrées.` }
  },
  audit: (args) => ({ year: (args as { year?: number }).year ?? null }),
})

export function registerPayrollDraftTools(register: RegisterDraftTool): void {
  register(saveAnnualFactsTool)
  register(saveEquityGainTool)
  register(updateEquityGainTool)
  register(deleteEquityGainTool)
  register(saveWorkStoppageTool)
  register(updateWorkStoppageTool)
  register(deleteWorkStoppageTool)
  register(createEmployeeTool)
  register(updateEmployeeTool)
  register(savePayrollSettingsTool)
  register(savePayElementsTool)
  register(computePayPeriodTool)
  register(deletePayPeriodTool)
  register(preparePayrollEntryTool)
}
