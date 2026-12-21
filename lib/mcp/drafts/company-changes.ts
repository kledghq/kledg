/**
 * Draft-level tools (kledg:write) of the page Modifications de la société
 * (docs/modifications-societe.md):
 * - record_company_change: POST /api/companies/[id]/company-changes;
 * - apply_company_change: POST .../company-changes/[changeId]/apply;
 * - record_company_change_formalities: PATCH .../company-changes/[changeId];
 * - record_unpaid_capital: POST .../capital-payup;
 * - record_capital_call: POST .../capital-payup/calls;
 * - record_capital_call_payment: PATCH .../capital-payup/calls/[callId];
 * - prepare_capital_entry: POST .../capital-payup/entries;
 * - save_statutes: PUT /api/companies/[id]/statutes.
 * None publishes a notice, files a formality or validates an entry.
 * Cancelling is full control (cancel_company_change).
 */

import { z } from 'zod'
import { assistantInput, assistantShape, forAssistant, routeBody } from '@/lib/mcp/euros'
import { kledgPageUrl } from '@/lib/mcp/tool-meta'
import { declareIncorporationSubscription, recordCallPayment, recordCapitalCall } from '@/lib/company-changes/capital-payup.service'
import { CHANGES_WRITE } from '@/lib/company-changes/permissions'
import { CapitalEntryBodySchema, prepareCapitalEntry } from '@/lib/company-changes/prepare-capital-entry.service'
import { applyCompanyChange, recordChangeFormalities, recordCompanyChange } from '@/lib/company-changes/record-company-change.service'
import { CallBodySchema, CallPaymentBodySchema, ChangeBodySchema, FormalitiesBodySchema, SubscriptionBodySchema } from '@/lib/company-changes/schemas'
import { saveStatutes } from '@/lib/company-changes/statutes.service'
import { StatutesBodySchema } from '@/lib/company-changes/statutes'
import { draftTool, type RegisterDraftTool } from './define'

const changeId = z.string().min(1).max(64).describe('The change, from get_company_changes.')
const callId = z.string().min(1).max(64).describe('The call, from get_company_changes (capital.subscriptions[].calls).')

const recordTool = draftTool({
  name: 'record_company_change',
  title: 'Enregistrer une modification de la société',
  summary:
    'Records a change of the company and inscribes its decision at the next number of the register of decisions (of the associé unique for a SASU, or of the président for a transfer of the seat in France when the statuts give the power, ratified only when the statuts say so: C. com. L225-36 does not reach an SAS): president (personId of the company record, else firstName and name: the person is created; the président in office ends the day before), seat (address; otherGreffe when the new seat is in the area of another tribunal de commerce), capital-increase (cash: newShares at the nominal value, premium per share, paidPerShare paid up at subscription, a quarter of the nominal at least, null when fully paid; subscribers by shareholderId, empty for an associé unique; refused while capital is unpaid, C. com. L225-131), capital-reduction (cancelledShares, reason losses or repayment; holders), name (newName), purpose (newPurpose, previousPurpose), statutes (articles, description; registrableAct transformation, capital-increase-in-kind or capital-increase-reserves when the modification is such an act, with article809 {object business, building-with-activity, building or other, threeYearHolding, vatBuilding} for a contribution in kind by a person not at IS: its registration and duty come from corporateActRegistration). decidedOn is not in the future; effectiveOn defaults to it. On its effective day the company data follows (seat address, name, share register and capital); the legal notice, the documents to file and the one-month deadline are returned by get_company_changes.',
  never: 'publishes the legal notice, files the change, signs the decision or changes the books.',
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd.',
  input: { change: assistantInput(ChangeBodySchema).describe('The change, by kind (see the summary).') },
  permission: CHANGES_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const result = await recordCompanyChange(args.companyId, routeBody(ChangeBodySchema, args.change), { userId: ctx.access.user.id })
    return { changes: result, reviewUrl: kledgPageUrl(args.companyId, 'modifications'), message: `Décision n° ${result.decisionNumber} inscrite${result.applied ? ', données de la société mises à jour' : ''}.` }
  },
  audit: (_args, result) => ({ changeId: (result.changes as { id: string }).id }),
})

const applyTool = draftTool({
  name: 'apply_company_change',
  title: 'Mettre à jour les données de la société',
  summary:
    'Brings the company data in line with a recorded change once its effective day has come (a reduction by repayment: after the twenty days of opposition of the creditors from the filing, C. com. L225-205): the address of the seat and of the main establishment, the name, the share register and the capital (subscriptions or cancellations linked to the decision; the register is opened from the capital table when empty).',
  never: 'publishes the legal notice, files the change or changes the books.',
  amounts: 'none',
  units: 'Dates as yyyy-mm-dd.',
  input: { changeId },
  permission: CHANGES_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const result = await applyCompanyChange(args.companyId, args.changeId, { userId: ctx.access.user.id })
    return { changes: result, reviewUrl: kledgPageUrl(args.companyId, 'modifications'), message: 'Données de la société mises à jour.' }
  },
  audit: (args) => ({ changeId: args.changeId }),
})

const formalitiesTool = draftTool({
  name: 'record_company_change_formalities',
  title: 'Noter l’annonce légale et le dépôt d’une modification',
  summary:
    'Records the day the legal notice of a change was published (noticePublishedOn, noticeMedium: the newspaper or service) and the day the change was filed on the guichet unique (filedOn); null removes a record. Only once the user says it is done; the filing follows the notice.',
  never: 'publishes the notice or files the change itself.',
  amounts: 'none',
  units: 'Dates as yyyy-mm-dd.',
  input: { changeId, ...FormalitiesBodySchema.shape },
  permission: CHANGES_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, changeId: id, ...body } = args
    const result = await recordChangeFormalities(companyId, id, routeBody(FormalitiesBodySchema, body))
    return { changes: result, reviewUrl: kledgPageUrl(companyId, 'modifications'), message: 'Formalités notées.' }
  },
  audit: (args) => ({ changeId: args.changeId, noticePublishedOn: args.noticePublishedOn ?? null, filedOn: args.filedOn ?? null }),
})

const subscriptionTool = draftTool({
  name: 'record_unpaid_capital',
  title: 'Suivre le capital non libéré de la constitution',
  summary:
    'Records the cash capital subscribed at the incorporation and not fully paid up: startsOn (the registration of the company, start of the five years), nominal (capital subscribed in cash), paidAtSubscription (half of it at least, C. com. L225-3). An increase partly paid is recorded with record_company_change. One per company.',
  never: 'changes the books or the capital table.',
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd.',
  input: assistantShape(SubscriptionBodySchema),
  permission: CHANGES_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const { companyId, ...body } = args
    const result = await declareIncorporationSubscription(companyId, routeBody(SubscriptionBodySchema, body), { userId: ctx.access.user.id })
    return { changes: result, reviewUrl: kledgPageUrl(companyId, 'modifications#capital'), message: 'Capital non libéré enregistré.' }
  },
  audit: (_args, result) => ({ subscriptionId: (result.changes as { id: string }).id }),
})

const callTool = draftTool({
  name: 'record_capital_call',
  title: 'Appeler le capital non libéré',
  summary:
    'Records a call of the président on the capital not called yet (subscriptionId from get_company_changes), with the amount and the day the associés pay by, and inscribes the decision of the président at the next number of the register of decisions (presidentName defaults to the président of the register). The whole capital is paid up within five years (C. com. L225-3, L225-144).',
  never: 'collects the funds, signs the decision or changes the books.',
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd.',
  input: assistantShape(CallBodySchema),
  permission: CHANGES_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const { companyId, ...body } = args
    const result = await recordCapitalCall(companyId, routeBody(CallBodySchema, body), { userId: ctx.access.user.id })
    return { changes: result, reviewUrl: kledgPageUrl(companyId, 'modifications#capital'), message: `Appel inscrit (décision n° ${result.decisionNumber}).` }
  },
  audit: (_args, result) => ({ callId: (result.changes as { id: string }).id }),
})

const paymentTool = draftTool({
  name: 'record_capital_call_payment',
  title: 'Noter le versement d’un appel du capital',
  summary: 'Records the day the associés paid a call of the capital (paidOn), or removes it (null; its draft entry goes with it). Only once the funds are received.',
  never: 'collects the funds or changes the books.',
  amounts: 'none',
  units: 'Dates as yyyy-mm-dd.',
  input: { callId, ...CallPaymentBodySchema.shape },
  permission: CHANGES_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, callId: id, ...body } = args
    const result = await recordCallPayment(companyId, id, routeBody(CallPaymentBodySchema, body))
    return { changes: forAssistant(result), reviewUrl: kledgPageUrl(companyId, 'modifications#capital'), message: body.paidOn ? 'Versement noté.' : 'Versement retiré.' }
  },
  audit: (args) => ({ callId: args.callId, paidOn: args.paidOn }),
})

const entryTool = draftTool({
  name: 'prepare_capital_entry',
  title: 'Préparer l’écriture d’une étape du capital',
  summary:
    'Prepares as a draft the entry of a step of the capital: change (a cash capital increase: bank, 109 for the part not called, 1013, 1011, 1041; a reduction: 1013 against 119 or 4567), call (4562 against 109, 1011 to 1012) or payment of a call (bank against 4562, 1012 to 1013). Idempotent: a draft that no longer matches is replaced, a validated entry is left alone.',
  never: 'validates the entry.',
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd.',
  input: { entry: assistantInput(CapitalEntryBodySchema).describe('kind change with changeId, or kind call or payment with callId.') },
  permission: CHANGES_WRITE,
  destructive: false,
  idempotent: true,
  async execute(args) {
    const result = await prepareCapitalEntry(args.companyId, routeBody(CapitalEntryBodySchema, args.entry), { source: 'mcp' })
    return { changes: forAssistant(result), reviewUrl: kledgPageUrl(args.companyId, 'modifications#capital'), message: result.message }
  },
  audit: (_args, result) => ({ reference: (result.changes as { reference: string }).reference }),
})

const statutesTool = draftTool({
  name: 'save_statutes',
  title: 'Enregistrer le texte des statuts',
  summary:
    'Saves the text of the statuts as the user gives it (a new version replaces the former): asOf, the day of the version (the incorporation or the last update filed), and the articles in order (number, title, text; paragraphs separated by a blank line), each with the clause it fixes when it is one Kledg rewrites after a change (form, name, purpose, seat, contributions, capital, president; null otherwise). Kledg then rewrites those articles for every change effective after asOf and get_statutes returns the updated text; export it with export_report (report statutes).',
  never: 'certifies, signs or files the statuts.',
  amounts: 'none',
  units: 'Dates as yyyy-mm-dd.',
  input: { statutes: StatutesBodySchema.describe('{ asOf, articles: [{ number, title, text, clause }] }') },
  permission: CHANGES_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args, ctx) {
    const result = await saveStatutes(args.companyId, routeBody(StatutesBodySchema, args.statutes), { userId: ctx.access.user.id })
    return { changes: forAssistant(result), reviewUrl: kledgPageUrl(args.companyId, 'modifications'), message: `Texte des statuts enregistré (${result.statutes?.articles.length ?? 0} articles).` }
  },
  audit: (args) => ({ asOf: (args.statutes as { asOf: string }).asOf }),
})

export function registerCompanyChangeDraftTools(register: RegisterDraftTool) {
  register(recordTool)
  register(applyTool)
  register(formalitiesTool)
  register(subscriptionTool)
  register(callTool)
  register(paymentTool)
  register(entryTool)
  register(statutesTool)
}
