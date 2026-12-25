/**
 * Draft-level tool of the VAT returns (docs/declarations-tva.md):
 * prepare_vat_settlement prepares the settlement entry of a period's
 * return as a DRAFT, through the service of
 * POST /api/companies/[id]/vat-returns/settlement, with its right
 * (entries:create). Idempotent: a matching draft is kept, a stale draft is
 * replaced, a validated settlement is never touched. It never validates
 * the entry and never files the return: the user files it on
 * impots.gouv.fr, then validates the draft in Kledg.
 *
 * set_vat_return_adjustments saves what the return of a period asks and
 * the books do not hold (energy excise, taxes assimilées, payment group,
 * typed lines), through the service of
 * PUT /api/companies/[id]/vat-returns/adjustments, with the same right.
 *
 * manage_eu_goods_register records or deletes a movement of the register
 * of goods moved with another member state without a sale, through the
 * service of POST and DELETE .../vat-returns/eu-goods-register, same right.
 *
 * manage_vat_stock_regularisations records or deletes an event on stock or
 * services whose VAT was deducted, or prepares the draft entry of its
 * regularisation, through the services of POST and DELETE
 * .../vat-returns/stock-regularisations and POST .../[eventId]/entry, same
 * right.
 *
 * set_vat_instalments saves what the instalments of a year need and the
 * books do not hold (line 57 of the previous CA12, credit of line 52, a
 * reduced instalment), through the service of
 * PUT /api/companies/[id]/vat-returns/instalments, with the same right.
 */

import { z } from 'zod'
import { fromCents } from '@/lib/utils/money'
import { centsFromEuros, eurosInput, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { parseInput } from '@/lib/api/zod-fields'
import { saveVatAdjustments, VatAdjustmentsBodySchema } from '@/lib/vat-returns/adjustments.service'
import { saveVatInstalments, VatInstalmentsBodySchema } from '@/lib/vat-returns/instalments.service'
import { prepareVatSettlement } from '@/lib/vat-returns/prepare-vat-settlement.service'
import { PERIOD_KEY_PATTERN } from '@/lib/vat-returns/periods'
import { VAT_RETURN_WRITE } from '@/lib/vat-returns/permissions'
import { ValidationError } from '@/lib/accounting/errors'
import { EU_REGISTER_SITUATIONS } from '@/lib/vat-returns/eu-goods-register'
import { addEuGoodsMovement, deleteEuGoodsMovement, EuGoodsMovementBodySchema } from '@/lib/vat-returns/eu-goods-register.service'
import { addStockRegularisation, deleteStockRegularisation, prepareStockRegularisationEntry, StockRegularisationBodySchema } from '@/lib/vat-returns/stock-regularisations.service'
import { DISAPPEARANCE_CAUSES, STOCK_REGULARISATION_KINDS } from '@/lib/vat-returns/stock-regularisations'
import { draftTool, type RegisterDraftTool } from './define'
import { vatAccountsFor, vatSettlementAccounts, type Ca12Totals, type Ca3Totals } from '@kledg/law'
import * as Cgi287 from '@kledg/law/Cgi_287'
import { absent, cents, date, money, optional } from '@kledg/law/valeurs'
import { lineOf } from '@/lib/mcp/law-copy'
import { typedBaseLineCodes } from '@/lib/vat-returns/adjustments'
import { instalmentReduction } from '@/lib/vat-returns/law-missing'
import { lawToday } from '@/lib/utils/law-format'

/** VAT accounts of the settlement, from the PCG in @kledg/law (art. 1214-44 and the list of art. 1121-1). */
const vatAccount = (kind: Parameters<typeof vatAccountsFor>[0]) => {
  const accounts = vatAccountsFor(kind)
  return (accounts.subdivision ?? accounts.account).number
}
const SETTLEMENT = vatSettlementAccounts()

const prepareVatSettlementTool = draftTool({
  name: 'prepare_vat_settlement',
  title: 'Préparer l’écriture de liquidation de la TVA',
  summary:
    // The rounding accounts 658 / 758 are Kledg's choice (lib/vat-returns/settlement.ts), not a rule of the PCG
    `Prepares, as a DRAFT entry in the OD journal dated on the last day of the period, the settlement of the VAT return of a period (get_vat_return): debit of the collected VAT (${SETTLEMENT.debit.number}) and self-assessed VAT (${vatAccount('intraCommunityDue')}) of the period, credit of the deductible VAT (${vatAccount('deductibleFixedAssets')}, ${vatAccount('deductibleGoodsAndServices')}, ${vatAccount('transferredByOtherEntities')}), of the credit carried (${vatAccount('creditCarriedForward')}) and, on a CA12, of the acomptes (${vatAccount('simplifiedRegimeInstalments')}), then credit of ${vatAccount('toPay')} by the amount due on the form or debit of ${vatAccount('creditCarriedForward')} by the credit to carry; the rounding of the form to the euro goes to 658 or 758. Reference TVA-<form>-<period>. Idempotent: status unchanged when the draft already matches, replaced when a stale draft was deleted and prepared again, validated when the settlement is already validated (nothing changed), nothing when the period has no VAT.`,
  never: 'validates or posts an entry, files or submits a return, pays a tax, or changes a validated entry.',
  amounts: 'euros',
  input: {
    period: z.string().regex(PERIOD_KEY_PATTERN, 'Période invalide : aaaa-mm, aaaa-Tn ou aaaa.').describe('yyyy-mm (monthly CA3), yyyy-Tn (quarterly CA3) or yyyy (CA12), from get_vat_return. A CA12 of an exercice that does not end on 31 December, or of a start or end period of the régime simplifié, has the key listed by get_vat_return (exercice-yyyy-mm-dd, periode-yyyy-mm-dd-yyyy-mm-dd).'),
  },
  permission: VAT_RETURN_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const result = await prepareVatSettlement(args.companyId, args.period, { source: 'mcp' })
    return {
      status: result.status,
      entryId: result.entryId,
      lines: result.lines.map((l) => ({ account: l.code, label: l.label, debit: fromCents(l.debitCents), credit: fromCents(l.creditCents) })),
      changes: { status: result.status, entryId: result.entryId, entryNumber: result.entryNumber, reference: result.reference },
      reviewUrl: kledgPageUrl(args.companyId, result.entryId ? `entries/${result.entryId}` : `declarations-tva?periode=${args.period}`),
      message: result.message,
    }
  },
  audit: (args, result) => (result.status === 'created' || result.status === 'replaced' ? { period: args.period, entryId: result.entryId } : null),
})

/** The lines of the CA3 and CA12 named from the keys ca3Totals and ca12Totals give them. */
const ca3 = (key: keyof Ca3Totals & `line${string}`) => lineOf<Ca3Totals>(key)
const ca12 = (key: keyof Ca12Totals & `line${string}`) => lineOf<Ca12Totals>(key)
/** The totals of the energy excise credits found and due (3310-CA3-SD cadre B, 3517-S-SD cadre VI), lineX4 and lineZ4 of ca3Totals and ca12Totals. */
const EXCISE_LINES = { credit: ca3('lineX4'), due: ca3('lineZ4') }

const euroAmount = (line: string) => eurosInput.nullable().optional().describe(`${line} In euros (two decimals at most), never negative; null or absent: not answered, the line stays to fill by hand; 0: nothing to declare.`)

const setVatReturnAdjustmentsTool = draftTool({
  name: 'set_vat_return_adjustments',
  title: 'Saisir les montants hors comptabilité d’une déclaration de TVA',
  summary:
    `Saves, for the VAT return of a period (get_vat_return), what the form asks and neither the books nor the invoices hold: the energy excise credit found (line ${EXCISE_LINES.credit}, imputed on line ${ca3('lineX5')} within the VAT due), the energy excise due (line ${EXCISE_LINES.due}, carried to ${ca3('lineZ5')}), the taxes assimilées (CA3 line ${ca3('line29')}, total of annex 3310 A; CA12 line ${ca12('line55')}, total of its taxes assimilées), on a CA3 the membership of a group paying the VAT together (CGI art. 1693 ter: the credit goes to line ${ca3('lineAA')}, the total to pay to line ${ca3('lineAB')}) and the bases of the lines of operations the books cannot tell (CA3: ${typedBaseLineCodes('CA3').join(', ')}; CA12: ${typedBaseLineCodes('CA12').join(', ')}). get_vat_return then computes these lines and the totals (CA3 lines ${ca3('line28')} and ${ca3('line32')}, CA12 lines ${ca12('line54')} and ${ca12('line56')}) with ca3Totals and ca12Totals, source entered. The call REPLACES the amounts of the period as a whole: send every amount to keep; a call with the period alone removes them. Ask the user for the amounts: never guess them.`,
  never: 'files or submits a return, pays a tax, posts an entry or changes the books.',
  amounts: 'euros',
  input: {
    period: z.string().regex(PERIOD_KEY_PATTERN, 'Période invalide : aaaa-mm, aaaa-Tn ou aaaa.').describe('The period, from get_vat_return.'),
    exciseCredit: euroAmount(`Energy excise credit found (line ${EXCISE_LINES.credit}).`),
    exciseDue: euroAmount(`Energy excise due (line ${EXCISE_LINES.due}).`),
    assimilatedTaxes: euroAmount(`Taxes assimilées: CA3 line ${ca3('line29')}, CA12 line ${ca12('line55')}.`),
    groupMember: z.boolean().optional().describe('CA3 only: member of a group that opted for the consolidated payment of the VAT (CGI art. 1693 ter).'),
    baseLines: z.record(z.string().max(10), eurosInput).optional().describe('Bases excluding tax by line code, in euros, e.g. {"A5": 1234.5, "F6": 0}; a line left out is not answered.'),
  },
  permission: VAT_RETURN_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args, ctx) {
    const cents = (value: number | null | undefined, field: string) => (value === null || value === undefined ? null : centsFromEuros(value, field))
    const body = parseInput(VatAdjustmentsBodySchema, {
      period: args.period,
      exciseCreditCents: cents(args.exciseCredit, 'exciseCredit'),
      exciseDueCents: cents(args.exciseDue, 'exciseDue'),
      assimilatedTaxesCents: cents(args.assimilatedTaxes, 'assimilatedTaxes'),
      groupMember: args.groupMember,
      baseLines: Object.fromEntries(Object.entries(args.baseLines ?? {}).map(([code, value]) => [code, centsFromEuros(value, `baseLines.${code}`)])),
    })
    const saved = await saveVatAdjustments(args.companyId, body, { userId: ctx.access.user.id, source: 'mcp' })
    const euros = (value: number | null) => (value === null ? null : fromCents(value))
    const adjustments = {
      exciseCredit: euros(saved.exciseCreditCents),
      exciseDue: euros(saved.exciseDueCents),
      assimilatedTaxes: euros(saved.assimilatedTaxesCents),
      groupMember: saved.groupMember,
      baseLines: Object.fromEntries(Object.entries(saved.baseLines).map(([code, value]) => [code, fromCents(value)])),
    }
    return {
      period: saved.period,
      kept: saved.kept,
      adjustments,
      changes: { period: saved.period, kept: saved.kept, adjustments },
      reviewUrl: kledgPageUrl(args.companyId, `declarations-tva?periode=${saved.period}`),
      message: saved.kept ? 'Montants hors comptabilité enregistrés pour cette période. Relisez la déclaration : ses lignes et ses totaux les reprennent.' : 'Plus aucun montant hors comptabilité pour cette période.',
    }
  },
  audit: (args) => ({ period: args.period }),
})

/** The exemption of the acomptes of the simplified regime (CGI art. 287, 3) and the margin of a reduction (law-missing.ts) on the day the server starts. */
const INSTALMENT_EXEMPTION = (() => {
  const asOf = date(lawToday())
  const inForce = Cgi287.texteApplicableRegimeSimplifie({ dateAppreciationIn: asOf, finExerciceTransitoireIn: absent }).texte.tag !== 'AucunTexte'
  const threshold = inForce ? optional(Cgi287.acomptesRegimeSimplifie({ dateAppreciationIn: asOf, finExerciceTransitoireIn: absent, taxeDueExercicePrecedentIn: money(0) }).seuilDispense) : null
  return threshold !== null ? `${cents(threshold) / 100} euros` : 'the threshold of the law'
})()
const REDUCTION_MARGIN = (() => {
  const reduction = instalmentReduction({ year: Number(lawToday().slice(0, 4)) })
  return reduction ? `${reduction.marginPercent} %` : 'the margin of CGI art. 287, 3'
})()

const setVatInstalmentsTool = draftTool({
  name: 'set_vat_instalments',
  title: 'Saisir la base des acomptes de TVA',
  summary: `Saves, for the July and December VAT instalments of the réel simplifié of a year (get_vat_instalments), what Kledg cannot know: previousVat, line ${ca12('line57')} of the CA12 of the previous year when that CA12 is not recorded as filed in Kledg (it decides the instalments: none under ${INSTALMENT_EXEMPTION}, CGI art. 287, 3); credit, line ${ca12('line52')} of that CA12 set against the instalments (form 3516, line 02 of the first 3514); july and december, an instalment the company reduces (modulation: allowed when the tax of the half-year is at least ${REDUCTION_MARGIN} below the instalment, by a dated and signed declaration; a reduction proven unjustified bears the surcharge of CGI art. 1731 on the part left unpaid, given as reductionSurcharge, and interest); estimatedYearVat, the VAT the company estimates for the year, which line 04 of each 3514 (suspension, notice point D) compares with the instalments already paid (44581 in the books, else the notices before), given as suspension. The deadline calendar then keeps or drops the instalments and states their amount. The call REPLACES the year's amounts as a whole: send every amount to keep; a call with the year alone removes them. Ask the user for the amounts: never guess them.`,
  never: 'files a 3514, sends a reduction declaration, pays a tax, posts an entry or changes the books.',
  amounts: 'euros',
  input: {
    year: z.number().int().min(2000).max(2100).describe('Calendar year of the instalments, e.g. 2026 (base: the CA12 of 2025); none from 2027.'),
    previousVat: euroAmount(`Line ${ca12('line57')} of the CA12 of the previous year.`),
    credit: euroAmount(`Line ${ca12('line52')} of that CA12, credit set against the instalments.`),
    july: euroAmount('Reduced instalment of July paid instead of the one due.'),
    december: euroAmount('Reduced instalment of December paid instead of the one due.'),
    estimatedYearVat: euroAmount('VAT the company estimates for the year, for line 04 of the 3514 (suspension of the instalments).'),
  },
  permission: VAT_RETURN_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args, ctx) {
    const cents = (value: number | null | undefined, field: string) => (value === null || value === undefined ? null : centsFromEuros(value, field))
    const body = parseInput(VatInstalmentsBodySchema, {
      year: args.year,
      previousVatCents: cents(args.previousVat, 'previousVat'),
      creditCents: cents(args.credit, 'credit'),
      julyCents: cents(args.july, 'july'),
      decemberCents: cents(args.december, 'december'),
      estimatedYearVatCents: cents(args.estimatedYearVat, 'estimatedYearVat'),
    })
    const saved = await saveVatInstalments(args.companyId, body, { userId: ctx.access.user.id, source: 'mcp' })
    const instalments = {
      previousVat: saved.previousVatEuros,
      source: saved.source,
      exempt: saved.exempt,
      notices: saved.notices.map((n) => ({ month: n.month, due: n.dueEuros, reduced: n.reducedEuros, line02: n.line02, line03: n.line03, reductionSurcharge: n.reductionSurchargeEuros, suspension: n.suspension })),
    }
    return {
      year: saved.year,
      ...instalments,
      warnings: saved.warnings,
      changes: { year: saved.year, ...instalments },
      reviewUrl: kledgPageUrl(args.companyId, `declarations-tva?periode=${saved.year - 1}`),
      message: saved.previousVatEuros === null ? 'Montants enregistrés ; la TVA de l’année précédente (ligne 57) reste inconnue.' : saved.exempt ? 'Aucun acompte dû cette année : la TVA de l’année précédente est sous le seuil.' : 'Acomptes enregistrés : le calendrier des échéances les reprend.',
    }
  },
  audit: (args) => ({ year: args.year }),
})

const registerDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ')

const manageEuGoodsRegisterTool = draftTool({
  name: 'manage_eu_goods_register',
  title: 'Registre des biens déplacés entre États membres',
  summary:
    'Records or deletes a movement of the register of the company\'s own goods moved with another member state without a sale (CGI art. 286 quater until 2026; CIBS art. L216-42 for goods sent and L216-43 for goods received from 2027), which no invoice shows. action add: situation (sentForTemporaryUseOrWorks: goods sent for a temporary use or for works; callOffStockSent / callOffStockReceived: call-off stock; processing: goods received for processing; worksOnGoodsReceived: goods received for works or an expertise), memberState (ISO code of the other member state), movedOn, description of the goods, and optionally quantity, value excluding VAT, counterparty (name and VAT number) and closedOn (the goods come back, are sold from the stock or leave after the works). action delete: movementId from get_eu_goods_register. Returns the register with, for each movement, whether the register is due on its day (euGoodsRegister of @kledg/law). Ask the user for the facts: never guess them.',
  never: 'files or submits a return or a statement, posts an entry or changes the books.',
  amounts: 'euros',
  units: 'Amounts in euros with cents. Dates as yyyy-mm-dd.',
  input: {
    action: z.enum(['add', 'delete']),
    movementId: z.string().max(64).optional().describe('delete: the movement, from get_eu_goods_register.'),
    situation: z.enum(EU_REGISTER_SITUATIONS).optional(),
    memberState: z.string().max(2).optional().describe('ISO 3166-1 alpha-2 code of the other member state (DE, IT...).'),
    movedOn: registerDay.optional().describe('Day the goods are sent or received.'),
    description: z.string().max(500).optional().describe('The goods.'),
    quantity: z.string().max(100).nullable().optional(),
    value: eurosInput.nullable().optional().describe('Value excluding VAT, in euros; null: not known.'),
    counterparty: z.string().max(200).nullable().optional().describe('Customer of the call-off stock, worker or owner of the goods: name and VAT number.'),
    closedOn: registerDay.nullable().optional(),
  },
  permission: VAT_RETURN_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const reviewUrl = kledgPageUrl(args.companyId, 'declarations-tva')
    if (args.action === 'delete') {
      if (!args.movementId) throw new ValidationError('movementId est requis pour supprimer un mouvement.')
      await deleteEuGoodsMovement(args.companyId, args.movementId)
      return { changes: { deleted: args.movementId }, reviewUrl, message: 'Mouvement supprimé du registre.' }
    }
    const body = parseInput(EuGoodsMovementBodySchema, {
      situation: args.situation,
      memberState: args.memberState,
      movedOn: args.movedOn,
      description: args.description,
      quantity: args.quantity,
      valueCents: args.value === null || args.value === undefined ? args.value : centsFromEuros(args.value, 'value'),
      counterparty: args.counterparty,
      closedOn: args.closedOn,
    })
    const view = await addEuGoodsMovement(args.companyId, body, { userId: ctx.access.user.id })
    const created = view.entries.find((e) => e.movedOn === body.movedOn && e.description === body.description) ?? null
    return {
      changes: { added: created ? { id: created.id, situation: created.situation, memberState: created.memberState, movedOn: created.movedOn, registerRequired: created.required } : null },
      reviewUrl,
      message: 'Mouvement enregistré dans le registre des biens déplacés entre États membres.',
    }
  },
  audit: (args) => ({ action: args.action, movementId: args.movementId ?? null }),
})

const manageVatStockRegularisationsTool = draftTool({
  name: 'manage_vat_stock_regularisations',
  title: 'Régularisations de TVA sur stocks et services',
  summary:
    'Records or deletes an event on goods other than fixed assets (stock, overheads) or on services whose VAT was deducted, or prepares the DRAFT entry that books its regularisation; @kledg/law (vatRegularisationNonFixedAssets: CGI ann. II art. 207, IV, 2 and VI until 2026; CIBS art. L221-17, L224-8, L211-45 from 2027) computes the VAT to pay back or to deduct. action add: eventOn, kind (disappearance: the goods disappeared, give cause destruction, breakage, theft, loss or unknown, proven and the proof kept; untaxedUse: they serve an operation not taxed or without a right to deduct; taxableUse: goods in stock not deducted come to serve taxed operations, deductiblePercent the coefficient of the change; cessation: goods held when the activity stops, from 2027 a deemed supply), deductedVat (the VAT deducted on them; taxableUse: the VAT borne), description, and optionally usedOrSoldBefore (until 2026, goods used or sold before their destruction) and lossInTheBusiness (from 2027). action delete: eventId from get_vat_stock_regularisations (refused once its entry is validated). action prepare_entry: eventId; the draft, journal OD, dated the day of the event, reference REGUL-STOCK-<id>: VAT to pay back debit 658 credit 44566 (CA3 line 15, CA12 line 18), VAT to deduct debit 44566 credit 758 (CA3 line 21, CA12 line 25); nothing for an exempt event or a deemed supply. Ask the user for the facts: never guess them.',
  never: 'validates or posts an entry, files or submits a return, or changes a validated entry.',
  amounts: 'euros',
  units: 'Amounts in euros with cents. Dates as yyyy-mm-dd. deductiblePercent in whole percent.',
  input: {
    action: z.enum(['add', 'delete', 'prepare_entry']),
    eventId: z.string().max(64).optional().describe('delete and prepare_entry: the event, from get_vat_stock_regularisations.'),
    eventOn: registerDay.optional().describe('Day of the event.'),
    kind: z.enum(STOCK_REGULARISATION_KINDS).optional(),
    cause: z.enum(DISAPPEARANCE_CAUSES).nullable().optional().describe('disappearance: its cause.'),
    proven: z.boolean().optional().describe('The destruction or the theft is proven.'),
    proof: z.string().max(500).nullable().optional().describe('The proof kept: procès-verbal de destruction, dépôt de plainte, constat.'),
    usedOrSoldBefore: z.boolean().optional(),
    lossInTheBusiness: z.boolean().optional(),
    deductiblePercent: z.number().int().min(0).max(100).nullable().optional(),
    deductedVat: eurosInput.optional().describe('VAT deducted on the goods or services, in euros.'),
    description: z.string().max(500).optional().describe('The goods or services.'),
  },
  permission: VAT_RETURN_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const reviewUrl = kledgPageUrl(args.companyId, 'declarations-tva')
    if (args.action === 'delete' || args.action === 'prepare_entry') {
      if (!args.eventId) throw new ValidationError('eventId est requis.')
      if (args.action === 'delete') {
        await deleteStockRegularisation(args.companyId, args.eventId)
        return { changes: { deleted: args.eventId }, reviewUrl, message: 'Régularisation supprimée.' }
      }
      const result = await prepareStockRegularisationEntry(args.companyId, args.eventId, { source: 'mcp' })
      return {
        status: result.status,
        entryId: result.entryId,
        lines: result.lines.map((l) => ({ account: l.code, label: l.label, debit: fromCents(l.debitCents), credit: fromCents(l.creditCents) })),
        changes: { status: result.status, entryId: result.entryId, entryNumber: result.entryNumber, reference: result.reference },
        reviewUrl: result.entryId ? kledgPageUrl(args.companyId, `entries/${result.entryId}`) : reviewUrl,
        message: result.message,
      }
    }
    const body = parseInput(StockRegularisationBodySchema, {
      eventOn: args.eventOn,
      kind: args.kind,
      cause: args.cause,
      proven: args.proven,
      proof: args.proof,
      usedOrSoldBefore: args.usedOrSoldBefore,
      lossInTheBusiness: args.lossInTheBusiness,
      deductiblePercent: args.deductiblePercent,
      vatCents: args.deductedVat === undefined ? undefined : centsFromEuros(args.deductedVat, 'deductedVat'),
      description: args.description,
    })
    const view = await addStockRegularisation(args.companyId, body, { userId: ctx.access.user.id })
    const created = view.events.find((e) => e.eventOn === body.eventOn && e.description === body.description) ?? null
    return {
      changes: created ? { added: { id: created.id, repayment: fromCents(created.repaymentCents), additionalDeduction: fromCents(created.additionalDeductionCents), exempt: created.exempt, deemedSupply: created.deemedSupply, deadline: created.deadline, ca3Line: created.ca3Line, ca12Line: created.ca12Line } } : { added: null },
      reviewUrl,
      message: created?.explanation ?? 'Régularisation enregistrée.',
    }
  },
  audit: (args) => ({ action: args.action, eventId: args.eventId ?? null }),
})

export function registerVatReturnDraftTools(register: RegisterDraftTool): void {
  register(prepareVatSettlementTool)
  register(setVatReturnAdjustmentsTool)
  register(setVatInstalmentsTool)
  register(manageEuGoodsRegisterTool)
  register(manageVatStockRegularisationsTool)
}
