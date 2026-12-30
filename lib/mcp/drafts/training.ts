/**
 * Draft-level tools of training organisations and of the taxes of an
 * exempt activity (docs/organisme-de-formation.md), each through the
 * service of its route with the route's right (entries:create):
 * - save_vat_deduction_settings: PUT /api/companies/[id]/vat-deduction;
 * - prepare_vat_coefficient_regularisation: POST .../vat-deduction/regularisation (DRAFT entry) and,
 *   with fixedAssets, POST .../vat-deduction/fixed-assets (DRAFT entries of the fixed assets);
 * - save_training_report: PUT /api/companies/[id]/training-report;
 * - save_training_origins: PUT /api/companies/[id]/training-report/origins;
 * - save_payroll_tax: PUT /api/companies/[id]/payroll-tax;
 * - prepare_payroll_tax_entry: POST .../payroll-tax/entries (DRAFT entry).
 * None validates an entry, files a return or a BPF, or pays.
 */

import { z } from 'zod'
import { assistantShape, forAssistant, routeBody } from '@/lib/mcp/euros'
import { kledgPageUrl } from '@/lib/mcp/tool-meta'
import { SaveVatDeductionBodySchema, saveVatDeduction } from '@/lib/vat-deduction/save-vat-deduction.service'
import { VatRegularisationBodySchema, prepareVatRegularisation } from '@/lib/vat-deduction/prepare-regularisation.service'
import { FixedAssetVatRegularisationBodySchema, prepareFixedAssetVatRegularisation } from '@/lib/vat-deduction/prepare-fixed-asset-regularisation.service'
import { VAT_DEDUCTION_WRITE } from '@/lib/vat-deduction/permissions'
import { SaveTrainingOriginsBodySchema, SaveTrainingReportBodySchema, saveTrainingOrigins, saveTrainingReport } from '@/lib/training-report/save-training-report.service'
import { TRAINING_ORIGINS } from '@/lib/training-report/origins'
import { TRAINING_REPORT_WRITE } from '@/lib/training-report/permissions'
import { SavePayrollTaxBodySchema, savePayrollTax } from '@/lib/payroll-tax/save-payroll-tax.service'
import { PayrollTaxEntryBodySchema, preparePayrollTaxEntry } from '@/lib/payroll-tax/prepare-payroll-tax-entry.service'
import { PAYROLL_TAX_WRITE } from '@/lib/payroll-tax/permissions'
import { draftTool, type RegisterDraftTool } from './define'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import * as Securite_sociale_l136_2 from '@kledg/law/Securite_sociale_l136_2'
import { date, optional, UNIT } from '@kledg/law/valeurs'
import { heldScope } from '@/lib/law/held'
import { bpOf } from '@/lib/law/numbers'
import { regularisationLine } from '@/lib/vat-deduction/rules'
import { formatBp, lawToday } from '@/lib/utils/law-format'
import { listedAccountNumber } from '@/lib/mcp/law-copy'

/** Accounts and figures of the descriptions, from @kledg/law (PCG art. 1214-44; CSS L136-2) on the day the server starts. */
const subdivision = (kind: Pcg_1214_44.Taxe['tag']) => {
  const accounts = Pcg_1214_44.compteDeTaxe({ taxeIn: Pcg_1214_44.Taxe[kind](UNIT) })
  return String(optional(accounts.subdivision) ?? accounts.compte)
}
const VAT_GOODS = subdivision('DeductibleSurAutresBiensEtServices')
const VAT_FIXED_ASSETS = subdivision('DeductibleSurImmobilisations')
const CA3_COMPLEMENT = regularisationLine('CA3', 1).code
const CA3_REPAY = regularisationLine('CA3', -1).code
const PAYROLL_TAX_ACCOUNTS = Pcg_1214_44.autresImpots({ impotIn: Pcg_1214_44.AutreImpot.TaxeSurLesSalaires(UNIT) })
// The counterparts of a VAT regularisation are Kledg's choice (no text fixes them); their numbers are those of the list of the PCG
const OTHER_INCOME = listedAccountNumber('AutresProduitsDeGestion')
const OTHER_CHARGES = listedAccountNumber('AutresChargesDeGestion')
const NON_RECOVERABLE_TAX = listedAccountNumber('TaxeSurLeChiffreDAffairesNonRecuperable')
// The rate of the reduction of the CSG base for professional expenses (CSS L136-2, I), from its parameters
const CSG_REDUCTION = formatBp(bpOf(heldScope(Securite_sociale_l136_2, 'CSS art. L136-2', lawToday(), () => Securite_sociale_l136_2.parametresReduction({ dateAppreciationIn: date(lawToday()) })).taux))

const ORIGIN_LIST = TRAINING_ORIGINS.map((o) => `${o.code} (${o.line ? `ligne ${o.line}` : 'hors formation'})`).join(', ')

const saveVatDeductionTool = draftTool({
  name: 'save_vat_deduction_settings',
  title: 'Régler le coefficient de déduction de TVA',
  summary:
    'Records what the books cannot tell about the coefficient de déduction (CGI ann. II art. 205 to 207): partialVatDeduction (the company makes taxed and exempt operations), for a year the estimated coefficient de taxation of a first year, the coefficient d’assujettissement, the VAT borne in the year (euros, null derives it), a note, and the VAT treatment of revenue accounts or roots (taxable, exempt, excluded; null returns to the automatic reading). Only the fields given change. Read the result with get_vat_deduction_coefficient. Postings made earlier do not change.',
  never: 'posts or changes an entry, or files a return.',
  amounts: 'euros',
  input: assistantShape(SaveVatDeductionBodySchema),
  permission: VAT_DEDUCTION_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args, ctx) {
    const { companyId, ...body } = args
    const saved = await saveVatDeduction(companyId, routeBody(SaveVatDeductionBodySchema, body), { userId: ctx.access.user.id })
    return { changes: saved, reviewUrl: kledgPageUrl(companyId, 'coefficient-tva'), message: 'Réglages du coefficient de déduction enregistrés.' }
  },
  audit: (args) => ({ year: args.year ?? null }),
})

const prepareRegularisationTool = draftTool({
  name: 'prepare_vat_coefficient_regularisation',
  title: 'Préparer la régularisation du coefficient de déduction',
  summary:
    `Prepares, as a DRAFT entry in the OD journal dated 31 March of the following year, the regularisation of the coefficient de déduction of a finished calendar year: complement of deduction (${VAT_GOODS} / ${OTHER_INCOME}, CA3 line ${CA3_COMPLEMENT}) or VAT to pay back (${OTHER_CHARGES} / ${VAT_GOODS}, CA3 line ${CA3_REPAY}), definitive coefficient x VAT borne - VAT actually deducted in the year (CGI ann. II art. 207, I). Reference COEF-TVA-<year>. With fixedAssets true, prepares instead the yearly regularisations of the VAT deducted on fixed assets (CGI ann. II art. 207, II, then CIBS art. L223-25 for the years it governs), which that draft leaves out: one DRAFT for the complements (${VAT_FIXED_ASSETS} / ${OTHER_INCOME}, reference COEF-TVA-IMMO-<year>-COMP) and one for the VAT to pay back (${NON_RECOVERABLE_TAX} / ${VAT_FIXED_ASSETS}, COEF-TVA-IMMO-<year>-REV). Idempotent: unchanged, replaced, deleted, validated (nothing changed) or nothing.`,
  never: 'validates the entry, files the return or pays.',
  amounts: 'euros',
  input: { ...VatRegularisationBodySchema.shape, fixedAssets: z.boolean().optional().describe('True: the regularisations of the fixed assets of the year instead of the one of the coefficient.') },
  permission: VAT_DEDUCTION_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, fixedAssets, ...body } = args
    if (fixedAssets) {
      const result = await prepareFixedAssetVatRegularisation(companyId, routeBody(FixedAssetVatRegularisationBodySchema, body), { source: 'mcp' })
      const entryId = result.drafts.find((d) => d.entryId)?.entryId ?? null
      return { changes: { ...(forAssistant(result) as object), entryId }, reviewUrl: kledgPageUrl(companyId, 'coefficient-tva'), message: result.message }
    }
    const result = await prepareVatRegularisation(companyId, routeBody(VatRegularisationBodySchema, body), { source: 'mcp' })
    return { changes: forAssistant(result), reviewUrl: kledgPageUrl(companyId, result.entryId ? `entries/${result.entryId}` : 'coefficient-tva'), message: result.message }
  },
  audit: (args, result) => ({ year: args.year, entryId: (result.changes as { entryId?: string | null }).entryId ?? null }),
})

const saveTrainingReportTool = draftTool({
  name: 'save_training_report',
  title: 'Saisir le bilan pédagogique et financier',
  summary:
    'Records the frames of the bilan pédagogique et financier of a fiscal year the books cannot give (cerfa 10443*17): distanceLearning (frame B), charges overrides in euros (frame D; null keeps the books), trainers internal and external (frame E, count and hours), trainees by type (F-1), subcontracted (F-2), objectives (F-3), specialities, one row per three digit NSF code (F-4: the form keeps the five main ones and adds up the rest; otherSpecialities only holds a total saved without codes, leave it at zero), entrusted (G), note. The data replaces the stored frames as a whole: read them first with get_training_report.',
  never: 'files the BPF on Mon Activité Formation or changes the books.',
  amounts: 'euros',
  input: assistantShape(SaveTrainingReportBodySchema),
  permission: TRAINING_REPORT_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args, ctx) {
    const { companyId, ...body } = args
    const saved = await saveTrainingReport(companyId, routeBody(SaveTrainingReportBodySchema, body), { userId: ctx.access.user.id })
    return { changes: saved, reviewUrl: kledgPageUrl(companyId, `bilan-pedagogique-financier?exercice=${saved.fiscalYearId}`), message: 'Bilan pédagogique et financier enregistré.' }
  },
  audit: (args) => ({ fiscalYearId: args.fiscalYearId }),
})

const saveTrainingOriginsTool = draftTool({
  name: 'save_training_origins',
  title: 'Affecter les recettes aux lignes du BPF',
  summary: `Assigns the origin (frame C line of the bilan pédagogique et financier) of revenue accounts or roots (accounts: accountCode, trainingOrigin) and of customers (customers: tiersId from get_training_report, trainingOrigin); a customer wins over its account; null returns to "to assign". Origins: ${ORIGIN_LIST}.`,
  never: 'changes an entry or files anything.',
  amounts: 'none',
  input: { accounts: z.array(z.object({ accountCode: z.string(), trainingOrigin: z.string().nullable() })).max(200).optional(), customers: z.array(z.object({ tiersId: z.string(), trainingOrigin: z.string().nullable() })).max(500).optional() },
  permission: TRAINING_REPORT_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, ...body } = args
    const saved = await saveTrainingOrigins(companyId, routeBody(SaveTrainingOriginsBodySchema, body))
    return { changes: saved, reviewUrl: kledgPageUrl(companyId, 'bilan-pedagogique-financier'), message: 'Origines des recettes enregistrées.' }
  },
  audit: (args) => ({ accounts: args.accounts?.length ?? 0, customers: args.customers?.length ?? 0 }),
})

const savePayrollTaxTool = draftTool({
  name: 'save_payroll_tax',
  title: 'Saisir les rémunérations de la taxe sur les salaires',
  summary:
    `Records the taxe sur les salaires data of a calendar year the books cannot give: the annual base of each employee (euros; the remunerations retained for the CSG on activity income, without the ${CSG_REDUCTION} abatement; with employeeId, an employee of the payroll of Kledg, whose payslips give the base: base is then the pay of the months outside Kledg only; exemptions: the parts of the employee's pay of the year exempt as a whole, by kind, partial_activity_or_unemployment CGI art. 231 bis D, cae_or_contrat_avenir 231 bis N, cfa_teacher 231 bis R, reserved_capital_increase 231 bis S, technical_industrial_centre 231 bis U, consular_school_staff 231 bis V, with pay in euros and month, yyyy-mm, the month it was paid in, taken off the relevé 2501 of its period too; null: off the base of the 2502 only; sectorId: the distinct sector the employee is permanently and exclusively assigned to, null for the common staff), sectors (distinct sectors of activity for VAT, three at most, BOI-TPS-TS-20-30 § 190: id, label, the receipts of the year before of the sector, totalReceipts and nonDeductibleReceipts in euros; each gives its own rapport, applied to the pay of its staff, the common staff keeps the general rapport; empty: one sector), association (abattement of CGI art. 1679 A), the share of the receipts without a right to deduct entered in percent, two decimals at most (ratioPercent, e.g. 10.4: liable above the share of CGI art. 231, 1; null: from the books of the year before), the tax of the year before when Kledg does not hold it, the territory (mainland, or an overseas department with its single rate), vatGroup (member of a VAT group: the group’s turnover of the year before that opens a right to deduct and its taxable turnover, euros; CGI art. 231 A), event (transfer or end of business, or death of the employer, in the year, with its day: the annual return is then due earlier, CGI ann. III art. 369, 4, the day given by get_payroll_tax), surplus (how the surplus of line 21 of the 2502 is used, euros: refund line 22, imputation line 22 bis, carryForward line 23, which counts on line 18 of the next year; null: not said), a note. Replaces the year as a whole; the computation is then written for the deadline calendar. Read it with get_payroll_tax.`,
  never: 'files a relevé or a declaration, pays, or posts an entry (prepare_payroll_tax_entry prepares it as a draft).',
  amounts: 'euros',
  input: assistantShape(SavePayrollTaxBodySchema),
  permission: PAYROLL_TAX_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args, ctx) {
    const { companyId, ...body } = args
    const saved = await savePayrollTax(companyId, routeBody(SavePayrollTaxBodySchema, body), { userId: ctx.access.user.id })
    return { changes: forAssistant(saved), reviewUrl: kledgPageUrl(companyId, `taxe-sur-les-salaires?annee=${saved.year}`), message: 'Taxe sur les salaires enregistrée.' }
  },
  audit: (args) => ({ year: args.year }),
})

const preparePayrollTaxTool = draftTool({
  name: 'prepare_payroll_tax_entry',
  title: 'Préparer l’écriture de taxe sur les salaires',
  summary:
    `Prepares the taxe sur les salaires of a year as a DRAFT entry in the OD journal dated 31 December: debit ${PAYROLL_TAX_ACCOUNTS.compteDeCharge}, credit ${PAYROLL_TAX_ACCOUNTS.compteCredite}. Reference TS-<year>. Idempotent: unchanged, replaced, validated (nothing changed) or nothing when no tax is due.`,
  never: 'validates the entry, files or pays anything.',
  amounts: 'euros',
  input: PayrollTaxEntryBodySchema.shape,
  permission: PAYROLL_TAX_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, ...body } = args
    const result = await preparePayrollTaxEntry(companyId, routeBody(PayrollTaxEntryBodySchema, body), { source: 'mcp' })
    return { changes: forAssistant(result), reviewUrl: kledgPageUrl(companyId, result.entryId ? `entries/${result.entryId}` : 'taxe-sur-les-salaires'), message: result.message }
  },
  audit: (args, result) => ({ year: args.year, entryId: (result.changes as { entryId?: string | null }).entryId ?? null }),
})

export function registerTrainingDraftTools(register: RegisterDraftTool): void {
  register(saveVatDeductionTool)
  register(prepareRegularisationTool)
  register(saveTrainingReportTool)
  register(saveTrainingOriginsTool)
  register(savePayrollTaxTool)
  register(preparePayrollTaxTool)
}
