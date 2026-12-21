/**
 * Draft-level tools (kledg:write) of the registers page (docs/registres.md):
 * - record_share_movement: POST /api/companies/[id]/registers/movements;
 * - update_share_transfer_registration: PATCH .../registers/movements/[movementId];
 * - open_share_register: POST .../registers/open;
 * - record_company_decision: POST .../registers/decisions;
 * - save_beneficial_owner_controls: PUT .../beneficial-owners/controls;
 * - record_beneficial_owner_declaration: PUT .../beneficial-owners/declarations.
 * None files a declaration or signs a decision. Cancelling the last
 * inscription is full control (cancel_register_entry).
 */

import { assistantInput, assistantShape, forAssistant, routeBody } from '@/lib/mcp/euros'
import { kledgPageUrl } from '@/lib/mcp/tool-meta'
import { REGISTERS_WRITE } from '@/lib/registers/permissions'
import { recordDecision } from '@/lib/registers/record-decision.service'
import { openShareRegister, recordShareMovement } from '@/lib/registers/record-share-movement.service'
import { updateTransferRegistration } from '@/lib/registers/update-transfer-registration.service'
import { recordBeneficialOwnerDeclaration, saveBeneficialOwnerControls } from '@/lib/registers/save-beneficial-owners.service'
import { ControlsBodySchema, DecisionBodySchema, DeclarationBodySchema, MovementBodySchema, OpenRegisterBodySchema, TransferRegistrationBodySchema } from '@/lib/registers/schemas'
import { z } from 'zod'
import { draftTool, type RegisterDraftTool } from './define'

const movementTool = draftTool({
  name: 'record_share_movement',
  title: 'Inscrire un mouvement de titres',
  summary:
    'Inscribes a movement in the register of the movements of registered shares at the next number, after the last one in date: subscription (to the subscriber, at the incorporation or a capital increase; decisionId of the decision of the increase from get_registers), transfer, gift or inheritance (from the holder to the beneficiary, with the day of the ordre de mouvement; for a transfer, registration {case taxable, repo, buyback-for-savings-plan-or-increase, safeguard-or-receivership, same-group or financial-transactions-tax of CGI art. 726, II, realEstateCompany for 5 %} sets the duty returned in warnings, shareTransferDuty), pledge (of shares of a holder, with the pledgee) or pledge-release (releasesId of the pledge), cancellation (a capital reduction). Holders are the shareholders of the company record (get_registers lists them; add a new associé on the company record first). A holder never gives more than its free, unpledged shares. The capital table (shares and percentage of each associé) and the share capital follow the register.',
  never: 'signs the ordre de mouvement, files the registration of a transfer or deletes anything.',
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd.',
  input: assistantShape(MovementBodySchema),
  permission: REGISTERS_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const { companyId, ...body } = args
    const result = await recordShareMovement(companyId, routeBody(MovementBodySchema, body), { userId: ctx.access.user.id })
    return { changes: result, reviewUrl: kledgPageUrl(companyId, 'registres'), message: `Mouvement n° ${result.number} inscrit.` }
  },
  audit: (args, result) => ({ kind: args.kind, movementId: (result.changes as { id: string }).id }),
})

const transferRegistrationTool = draftTool({
  name: 'update_share_transfer_registration',
  title: 'Corriger le cas d’enregistrement d’une cession',
  summary:
    'Corrects the registration facts of a transfer already inscribed in the register (movementId from get_registers): registration {case taxable, repo, buyback-for-savings-plan-or-increase, safeguard-or-receivership, same-group or financial-transactions-tax of CGI art. 726, II, realEstateCompany for 5 %}, or null for a taxable transfer. The duty and the 2759 deadline follow (shareTransferDuty), returned in warnings. The other fields of the movement stay as inscribed.',
  never: 'changes the inscription of the register, files the registration of the transfer or deletes anything.',
  amounts: 'none',
  input: { movementId: z.string().min(1).describe('The transfer, from get_registers.'), ...TransferRegistrationBodySchema.shape },
  permission: REGISTERS_WRITE,
  destructive: false,
  idempotent: true,
  async execute(args) {
    const { companyId, movementId, ...body } = args
    const result = await updateTransferRegistration(companyId, movementId, routeBody(TransferRegistrationBodySchema, body))
    return { changes: result, reviewUrl: kledgPageUrl(companyId, 'registres'), message: `Cas d’enregistrement du mouvement n° ${result.number} corrigé.` }
  },
  audit: (args) => ({ movementId: args.movementId }),
})

const openTool = draftTool({
  name: 'open_share_register',
  title: 'Ouvrir le registre des mouvements de titres',
  summary:
    'Opens the register from the capital table of the company record: one opening movement per associé with its number of shares, on the day given (the day the paper register is carried over, or the incorporation). Every associé with a percentage needs its number of shares and the nominal value must be known. Refused once the register has a movement.',
  never: 'deletes anything or changes the books.',
  amounts: 'none',
  units: 'Dates as yyyy-mm-dd.',
  input: OpenRegisterBodySchema.shape,
  permission: REGISTERS_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const { companyId, ...body } = args
    const result = await openShareRegister(companyId, routeBody(OpenRegisterBodySchema, body), { userId: ctx.access.user.id })
    return { changes: result, reviewUrl: kledgPageUrl(companyId, 'registres'), message: `Registre ouvert : ${result.created} compte(s).` }
  },
  audit: (args, result) => ({ date: args.date, created: (result.changes as { created: number }).created }),
})

const decisionTool = draftTool({
  name: 'record_company_decision',
  title: 'Inscrire une décision au registre des décisions',
  summary:
    'Inscribes a decision of the associés (of the associé unique for a SASU) at the next number of the register of decisions, its text frozen: accounts-approval (fiscalYearId: the decision written by the approval page, once approved and complete), dividend-distribution (distributionId from get_dividends), capital-increase, capital-reduction, president-appointment, president-revocation, regulated-agreement (an agreement between the company and its président or associé unique: mentioned in the register for a SASU), seat-transfer, share-transfer-approval, other (title and text). A decision is inscribed once taken: its day is not in the future.',
  never: 'signs the decision, files a formality or changes the books.',
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd.',
  input: { decision: assistantInput(DecisionBodySchema).describe('The decision, by kind (see the summary).') },
  permission: REGISTERS_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const result = await recordDecision(args.companyId, routeBody(DecisionBodySchema, args.decision), { userId: ctx.access.user.id })
    return { changes: result, reviewUrl: kledgPageUrl(args.companyId, 'registres#decisions'), message: `Décision n° ${result.number} inscrite.` }
  },
  audit: (_args, result) => ({ decisionId: (result.changes as { id: string }).id }),
})

const controlsTool = draftTool({
  name: 'save_beneficial_owner_controls',
  title: 'Indiquer les contrôles des bénéficiaires effectifs',
  summary:
    'Replaces the dated controls the share register cannot tell (the whole list each time; get_registers returns the current one): votes (percent of the votes when not one share one vote), indirect-capital (percent held through another company), de-facto-control or appointment-power (control by other means, C. com. L233-3), legal-representative (the natural person representing a président that is a legal person, or the legal representative when no one qualifies), identity (nationality of a person). Each with the person (personId of the company record, or a name), the start and the end.',
  never: 'files the declaration of the beneficial owners.',
  amounts: 'none',
  units: 'Dates as yyyy-mm-dd. Shares in percent.',
  input: assistantShape(ControlsBodySchema),
  permission: REGISTERS_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args, ctx) {
    const { companyId, ...body } = args
    const result = await saveBeneficialOwnerControls(companyId, routeBody(ControlsBodySchema, body), { userId: ctx.access.user.id })
    return { changes: result, reviewUrl: kledgPageUrl(companyId, 'registres#beneficiaires'), message: `${result.count} élément(s) enregistré(s).` }
  },
  audit: (_args, result) => ({ count: (result.changes as { count: number }).count }),
})

const declarationTool = draftTool({
  name: 'record_beneficial_owner_declaration',
  title: 'Noter le dépôt d’une déclaration des bénéficiaires effectifs',
  summary:
    'Records the day the company filed the declaration of a change of its beneficial owners on the guichet unique (effectiveOn: the day of the change, from the history of get_registers), which freezes what it declared; declaredOn null removes the record. Only once the user says it is filed.',
  never: 'files the declaration itself.',
  amounts: 'none',
  units: 'Dates as yyyy-mm-dd.',
  input: DeclarationBodySchema.shape,
  permission: REGISTERS_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args, ctx) {
    const { companyId, ...body } = args
    const result = await recordBeneficialOwnerDeclaration(companyId, routeBody(DeclarationBodySchema, body), { userId: ctx.access.user.id })
    return { changes: forAssistant(result), reviewUrl: kledgPageUrl(companyId, 'registres#beneficiaires'), message: result.declaredOn ? 'Dépôt noté.' : 'Dépôt retiré.' }
  },
  audit: (args) => ({ effectiveOn: args.effectiveOn, declaredOn: args.declaredOn }),
})

export function registerRegisterDraftTools(register: RegisterDraftTool) {
  register(movementTool)
  register(transferRegistrationTool)
  register(openTool)
  register(decisionTool)
  register(controlsTool)
  register(declarationTool)
}
