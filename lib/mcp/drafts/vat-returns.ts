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
 */

import { z } from 'zod'
import { fromCents } from '@/lib/utils/money'
import { centsFromEuros, eurosInput, kledgPageUrl } from '@/lib/mcp/tool-meta'
import { parseInput } from '@/lib/api/zod-fields'
import { saveVatAdjustments, VatAdjustmentsBodySchema } from '@/lib/vat-returns/adjustments.service'
import { prepareVatSettlement } from '@/lib/vat-returns/prepare-vat-settlement.service'
import { PERIOD_KEY_PATTERN } from '@/lib/vat-returns/periods'
import { VAT_RETURN_WRITE } from '@/lib/vat-returns/permissions'
import { draftTool, type RegisterDraftTool } from './define'
import { vatAccountsFor, vatSettlementAccounts, type Ca12Totals, type Ca3Totals } from '@kledg/law'
import { lineOf } from '@/lib/mcp/law-copy'
import { typedBaseLineCodes } from '@/lib/vat-returns/adjustments'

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
    // LAW-MISSING: account 44563 (TVA transférée par d'autres entreprises) and the rounding accounts 658 / 758, PCG art. 1121-1 list of accounts: no function in @kledg/law 0.11.0
    `Prepares, as a DRAFT entry in the OD journal dated on the last day of the period, the settlement of the VAT return of a period (get_vat_return): debit of the collected VAT (${SETTLEMENT.debit.number}) and self-assessed VAT (${vatAccount('intraCommunityDue')}) of the period, credit of the deductible VAT (${vatAccount('deductibleFixedAssets')}, ${vatAccount('deductibleGoodsAndServices')}, 44563), of the credit carried (${vatAccount('creditCarriedForward')}) and, on a CA12, of the acomptes (${vatAccount('simplifiedRegimeInstalments')}), then credit of ${vatAccount('toPay')} by the amount due on the form or debit of ${vatAccount('creditCarriedForward')} by the credit to carry; the rounding of the form to the euro goes to 658 or 758. Reference TVA-<form>-<period>. Idempotent: status unchanged when the draft already matches, replaced when a stale draft was deleted and prepared again, validated when the settlement is already validated (nothing changed), nothing when the period has no VAT.`,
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
// LAW-MISSING: the line codes X4 and Z4 of the CA3 and CA12 (energy excise credit found and due), forms 3310-CA3-SD and 3517-S-SD: ca3Totals and ca12Totals take them as exciseCreditCents and exciseDueCents, with no line key
const EXCISE_LINES = { credit: 'X4', due: 'Z4' }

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

export function registerVatReturnDraftTools(register: RegisterDraftTool): void {
  register(prepareVatSettlementTool)
  register(setVatReturnAdjustmentsTool)
}
