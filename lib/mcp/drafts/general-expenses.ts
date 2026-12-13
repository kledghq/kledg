/**
 * Draft-level tools (kledg:write) of the relevé des frais généraux
 * (docs/frais-generaux.md) and of the declaration of fees (docs/das2.md):
 * - save_general_expenses_inputs: PUT /api/companies/[id]/general-expenses
 *   (the amounts the books do not give, for one fiscal year);
 * - save_fees_return_beneficiary: PUT .../fees-return/beneficiaries/[tiersId]
 *   (profession of a beneficiary, or leaving it out).
 * Neither books nor files anything.
 */

import { z } from 'zod'
import { assistantShape, routeBody } from '@/lib/mcp/euros'
import { kledgPageUrl } from '@/lib/mcp/tool-meta'
import { GENERAL_EXPENSES_WRITE } from '@/lib/general-expenses/permissions'
import { saveGeneralExpensesInputs } from '@/lib/general-expenses/save-general-expenses.service'
import { GeneralExpensesBodySchema } from '@/lib/general-expenses/schemas'
import { FEES_RETURN_WRITE } from '@/lib/fees-return/permissions'
import { saveFeesBeneficiary } from '@/lib/fees-return/save-fees-beneficiary.service'
import { FeesBeneficiaryBodySchema } from '@/lib/fees-return/schemas'
import { draftTool, type RegisterDraftTool } from './define'

const inputsTool = draftTool({
  name: 'save_general_expenses_inputs',
  title: 'Saisir les montants du relevé des frais généraux',
  summary:
    'Saves, for one fiscal year (fiscalYearId from list_fiscal_years), what the books do not give for the relevé des frais généraux (2067-SD): vehiclesAndProperty (costs of the vehicles and property the best-paid persons use outside the premises, depreciation included), travel, gifts and reception spent for them, and a note. null leaves Kledg reading the accounts (travel 6251 and 6256, gifts 6234, reception 6257; nothing for vehicles). Replaces the amounts saved for that year. Read the result with get_general_expenses_statement.',
  never: 'books, files or deletes anything.',
  amounts: 'euros',
  input: assistantShape(GeneralExpensesBodySchema),
  permission: GENERAL_EXPENSES_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args, ctx) {
    const { companyId, ...body } = args
    const saved = await saveGeneralExpensesInputs(companyId, routeBody(GeneralExpensesBodySchema, body), { userId: ctx.access.user.id })
    return { changes: { fiscalYearId: saved.fiscalYearId }, reviewUrl: kledgPageUrl(companyId, 'frais-generaux'), message: 'Montants du relevé des frais généraux enregistrés.' }
  },
  audit: (args) => ({ fiscalYearId: args.fiscalYearId }),
})

const beneficiaryTool = draftTool({
  name: 'save_fees_return_beneficiary',
  title: 'Compléter un bénéficiaire de la DAS2',
  summary:
    'For a supplier of the declaration of fees (tiersId from get_fees_return), saves its profession or quality (the declaration names it), and whether it is left out of the declaration (excluded true, with a note saying why: sums the doctrine excuses, a supplier that is not paid fees). Fields left out keep their value. The name, SIRET and address come from the tiers record.',
  never: 'books, files or deletes anything.',
  amounts: 'none',
  input: { tiersId: z.string().min(1).max(64).describe('The supplier, from get_fees_return (beneficiaries[].tiers.id).'), ...FeesBeneficiaryBodySchema.shape },
  permission: FEES_RETURN_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, tiersId, ...body } = args
    const saved = await saveFeesBeneficiary(companyId, tiersId, FeesBeneficiaryBodySchema.parse(body))
    return { changes: saved, reviewUrl: kledgPageUrl(companyId, 'honoraires-das2'), message: 'Bénéficiaire enregistré.' }
  },
  audit: (args) => ({ tiersId: args.tiersId }),
})

export function registerGeneralExpensesDraftTools(register: RegisterDraftTool) {
  register(inputsTool)
  register(beneficiaryTool)
}
