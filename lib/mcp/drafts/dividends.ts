/**
 * Draft-level tools (kledg:write) of the dividends page (docs/dividendes.md):
 * - record_dividend_distribution: POST /api/companies/[id]/dividends
 *   (create) and PUT .../dividends/[distributionId] (update);
 * - record_dividend_payment: POST .../dividends/payments (the payment and
 *   its DRAFT entry);
 * - prepare_2777_entry: POST .../dividends/2777-entry (DRAFT entry).
 * None validates an entry, files a 2777 or an IFU, or pays: the user does,
 * on impots.gouv.fr and from the bank. Deleting is full control
 * (delete_dividend_items).
 */

import { z } from 'zod'
import * as Pcg_1214_45 from '@kledg/law/Pcg_1214_45'
import { UNIT } from '@kledg/law/valeurs'
import * as Pcg_1215_51 from '@kledg/law/Pcg_1215_51'
import { ValidationError } from '@/lib/accounting/errors'
import { assistantShape, forAssistant, routeBody } from '@/lib/mcp/euros'
import { kledgPageUrl } from '@/lib/mcp/tool-meta'
import { withholdingAccounts } from '@/lib/dividends/law-missing'
import { DIVIDENDS_WRITE } from '@/lib/dividends/permissions'
import { prepare2777Entry } from '@/lib/dividends/prepare-2777-entry.service'
import { recordDividendPayment } from '@/lib/dividends/record-dividend-payment.service'
import { createDistribution, updateDistribution } from '@/lib/dividends/save-distribution.service'
import { DistributionBodySchema, Form2777EntryBodySchema, PaymentBodySchema } from '@/lib/dividends/schemas'
import { lawToday } from '@/lib/utils/law-format'
import { draftTool, type RegisterDraftTool } from './define'

/** Accounts the descriptions name, from @kledg/law (PCG art. 1214-45, 1215-51) and law-missing.ts, on the day the server starts. */
const PAYABLE = String(Pcg_1214_45.dividendesAPayer({ origineIn: Pcg_1214_45.Origine.ResultatDeLExercice(UNIT), distributionInterditeIn: false }).compteCredite)
const BANK = String(Pcg_1215_51.soldesBancaires({ soldesIn: [] }).compte)
const WITHHELD = withholdingAccounts(lawToday())

const distributionTool = draftTool({
  name: 'record_dividend_distribution',
  title: 'Enregistrer une distribution de dividendes',
  summary:
    `Records the dividends voted at the approval of the accounts of a fiscal year (action create), or replaces one (action update, distributionId from get_dividends): the day of the decision (after the closing) and, for each associé, an id of your choice (letters, digits, - or _), the shareholder id when it is one of the company record (get_dividends lists them), name, kind natural or legal, resident (domiciled in France), withholdingExempt (a natural person who asked the exemption from the prélèvement forfaitaire of CGI art. 117 quater, with then referenceIncome, the revenu fiscal de référence of two years before the payment, jointTaxation for a couple and exemptionRequestedOn, the day of the request: @kledg/law grants it under its threshold when asked by 30 November of the year before; or a non-resident exempt under a treaty or CGI art. 119 ter), nonCooperativeState (paid outside France in a non-cooperative State or territory of CGI art. 238-0 A: the 75 % of CGI art. 187, 2, from @kledg/law, for a non-resident and for a resident too, CGI art. 119 bis, 2, instead of the prélèvement forfaitaire), rateOverride (the treaty rate of a non-resident in percent, null for the rate of CGI art. 187 unless a treaty applies), treatyFormsHeld (the company holds the forms 5000 and 5001 the beneficiary filled and its tax office certified: without them the rate of CGI art. 187 applies, never the treaty rate; Kledg cannot fill the beneficiary's part) and the gross dividend. Nothing is booked: the allocation of the result credits ${PAYABLE}. A beneficiary already paid keeps at least what it was paid.`,
  never: 'books, pays, files or deletes anything.',
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd. Rates in percent.',
  input: {
    action: z.enum(['create', 'update']),
    distributionId: z.string().max(64).optional().describe('update: the distribution, from get_dividends.'),
    ...assistantShape(DistributionBodySchema),
  },
  permission: DIVIDENDS_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const { companyId, action, distributionId, ...body } = args
    const parsed = routeBody(DistributionBodySchema, body)
    if (action === 'update' && !distributionId) throw new ValidationError('Indiquez la distribution à modifier (distributionId)')
    const saved = action === 'update' ? await updateDistribution(companyId, distributionId as string, parsed) : await createDistribution(companyId, parsed, { userId: ctx.access.user.id })
    return { changes: saved, reviewUrl: kledgPageUrl(companyId, 'dividendes'), message: action === 'update' ? 'Distribution modifiée.' : 'Distribution enregistrée.' }
  },
  audit: (args, result) => ({ action: args.action, distributionId: (result.changes as { id: string }).id }),
})

const paymentTool = draftTool({
  name: 'record_dividend_payment',
  title: 'Enregistrer le paiement d’un dividende',
  summary: `Records the payment of a dividend to one beneficiary of a distribution (distributionId and beneficiaryId from get_dividends, day paid, gross amount, at most what is left to pay it): Kledg computes what is withheld on that day (prélèvement forfaitaire non libératoire and prélèvements sociaux for a natural person domiciled in France, retenue à la source for a non-resident) and prepares the entry as a DRAFT: debit ${PAYABLE} gross, credit ${WITHHELD.incomeTax.number} and ${WITHHELD.socialLevies.number} withheld, credit ${BANK} net. The amounts withheld go on the 2777 of the month (get_dividends).`,
  never: 'pays the dividend, validates the entry, files or pays the 2777.',
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd.',
  input: assistantShape(PaymentBodySchema),
  permission: DIVIDENDS_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const { companyId, ...body } = args
    const result = await recordDividendPayment(companyId, routeBody(PaymentBodySchema, body), { userId: ctx.access.user.id })
    return { changes: forAssistant(result), reviewUrl: kledgPageUrl(companyId, 'dividendes'), message: result.message }
  },
  audit: (args, result) => ({ distributionId: args.distributionId, beneficiaryId: args.beneficiaryId, paymentId: (result.changes as { id?: string }).id ?? null }),
})

const form2777Tool = draftTool({
  name: 'prepare_2777_entry',
  title: 'Préparer l’écriture de paiement de la 2777',
  summary: `Prepares the payment of the 2777-SD of a month (yyyy-mm) as a DRAFT entry on its due day: debit ${WITHHELD.incomeTax.number} and ${WITHHELD.socialLevies.number} with the amounts withheld on the dividends paid that month, credit ${BANK} with the total of the form in whole euros, the rounding to ${WITHHELD.roundingCharge.number} or ${WITHHELD.roundingIncome.number}. A matching draft is kept, a stale one replaced, a validated entry left alone.`,
  never: 'files or pays the 2777, or validates the entry.',
  amounts: 'euros',
  input: Form2777EntryBodySchema.shape,
  permission: DIVIDENDS_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, ...body } = args
    const result = await prepare2777Entry(companyId, routeBody(Form2777EntryBodySchema, body), { source: 'mcp' })
    return { changes: forAssistant(result), reviewUrl: kledgPageUrl(companyId, 'dividendes'), message: result.message }
  },
  audit: (args, result) => ({ month: args.month, entryId: (result.changes as { entryId?: string | null }).entryId ?? null }),
})

export function registerDividendDraftTools(register: RegisterDraftTool) {
  register(distributionTool)
  register(paymentTool)
  register(form2777Tool)
}
