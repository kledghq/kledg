/**
 * Figures of @kledg/law written into MCP tool descriptions and input hints,
 * for the day the server starts (lawToday). The values come from the law
 * calls (through the Kledg helpers that already wrap them); this file only
 * writes them the way an assistant types them.
 */

import { frenchVatRatesOn, vatRatesOfTerritory } from '@/lib/invoices/vat-rates'
import { formatEuros, lawToday } from '@/lib/utils/law-format'
import type * as Cgi_269 from '@kledg/law/Cgi_269'
import * as Cgi_272 from '@kledg/law/Cgi_272'
import * as Cgian2_242_nonies_a from '@kledg/law/Cgian2_242_nonies_a'
import * as Cgian4_28_00_a from '@kledg/law/Cgian4_28_00_a'
import * as Ordonnance_2025_1247_49 from '@kledg/law/Ordonnance_2025_1247_49'
import { cents, date, money, textInForce, UNIT } from '@kledg/law/valeurs'
import * as Pcg_1121_1 from '@kledg/law/Pcg_1121_1'
import * as Pcg2019_932_1 from '@kledg/law/Pcg2019_932_1'
import { roleAccount } from '@/lib/accounting/pcg-labels'

/** A rate in basis points as the number an assistant sends in percent: 550 gives "5.5". */
const percentInput = (bp: number) => String(bp / 100)

/**
 * The number of the account of the list of the PCG that records `role`
 * (`Pcg_1121_1.compteDuRole`, PCG art. 1121-1; `Pcg2019_932_1.compteDuRole`
 * where @kledg/law says that list does not hold yet) on `day`; throws when
 * @kledg/law holds no list that day.
 */
export function listedAccountNumber(role: Pcg_1121_1.Role['tag'], day: string = lawToday()): string {
  const account = roleAccount(Pcg_1121_1.compteDuRole({ dateAppreciationIn: date(day), roleIn: Pcg_1121_1.Role[role](UNIT) }), () => Pcg2019_932_1.compteDuRole({ dateAppreciationIn: date(day), roleIn: Pcg2019_932_1.Role[role](UNIT) }))
  if (!account) throw new Error(`PCG art. 1121-1: aucune règle de @kledg/law au ${day}`)
  return account.number
}

/** "a, b, c or d". */
const orList = (items: readonly string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`)

/**
 * The VAT rates of mainland France on a day as percent inputs, highest
 * first ("20, 10, 5.5, 2.1 or 0"); withZero adds the 0 Kledg writes for a
 * line without VAT. Throws when @kledg/law holds no rates that day.
 */
export function mainlandVatRatesText(withZero: boolean, day: string = lawToday()): string {
  const all = vatRatesOfTerritory('mainland', day)
  if (all === null) throw new Error(`CGI art. 278 à 281 sexies: aucune règle de @kledg/law au ${day}`)
  const rates = all.filter((bp) => withZero || bp !== 0)
  return orList(rates.map(percentInput))
}

/** The rates of Corsica and overseas that mainland France does not have, highest first ("13, 8.5, 1.75, 1.05, 0.9"). */
export function otherTerritoryVatRatesText(day: string = lawToday()): string {
  if (vatRatesOfTerritory('overseas', day) === null) throw new Error(`CGI art. 296: aucune règle de @kledg/law au ${day}`)
  const mainland = new Set(vatRatesOfTerritory('mainland', day) ?? [])
  return (frenchVatRatesOn(day) ?? []).filter((bp) => !mainland.has(bp)).map(percentInput).join(', ')
}

/**
 * - goods: a supply of goods (CGI 269, 2, a; CIBS L214-2);
 * - services: a supply of services taxed at the supplier (269, 2, c; L214-6);
 * - reverse_charged_services: services whose VAT the customer owes (269, 2, b bis; L214-7);
 * - intra_eu_acquisition: an intra-Community acquisition of goods (269, 2, d; L214-3).
 */
export type VatOperation = 'goods' | 'services' | 'reverse_charged_services' | 'intra_eu_acquisition'

/** The moment the VAT of an operation becomes due, as Cgi_269 of @kledg/law names it. */
const VAT_DUE_MOMENT: Record<Cgi_269.Moment['tag'], string> = {
  FaitGenerateur: 'on the delivery of the goods or the performance of the service',
  Encaissement: 'on each payment received',
  Debit: 'on the invoice',
  QuinzeDuMoisSuivant: 'on the invoice, at the latest on the 15th of the month after the operation',
}

const VAT_DUE_OPERATION = { goods: Ordonnance_2025_1247_49.OperationExigibilite.Livraison, services: Ordonnance_2025_1247_49.OperationExigibilite.Prestation, reverse_charged_services: Ordonnance_2025_1247_49.OperationExigibilite.PrestationDueParLePreneur } as const
const CGI_269_PARAGRAPH: Record<Exclude<VatOperation, 'intra_eu_acquisition'>, string> = { goods: '2, a', services: '2, c', reverse_charged_services: '2, b bis' }
const CIBS_PARAGRAPH: Record<Exclude<VatOperation, 'intra_eu_acquisition'>, string> = { goods: 'L214-2', services: 'L214-6', reverse_charged_services: 'L214-7' }

/**
 * When the VAT of an operation becomes due on `day` (without the option for
 * debits), whether an advance payment makes it due at once, and the article;
 * throws when @kledg/law holds no text that day.
 */
function vatDue(operation: VatOperation, day: string, rule: string): { dueOn: Cgi_269.Moment['tag']; advancePaymentsDue: boolean; source: string } {
  const dateAppreciationIn = date(day)
  if (operation === 'intra_eu_acquisition') {
    const r = Ordonnance_2025_1247_49.exigibiliteIntracommunautaire({ dateAppreciationIn, dateFaitGenerateurIn: dateAppreciationIn, factureDelivreeIn: false, dateFactureIn: dateAppreciationIn, factureAcompteIn: false, transfertIn: false })
    if (r.code.tag === 'AucunCode') throw new Error(`${rule}: aucune règle de @kledg/law au ${day}`)
    return { dueOn: r.moment.tag, advancePaymentsDue: r.acompteExigible, source: r.code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? 'CIBS, art. L214-3' : 'CGI, art. 269, 2, d' }
  }
  const r = Ordonnance_2025_1247_49.exigibilite({ dateAppreciationIn, operationIn: VAT_DUE_OPERATION[operation](UNIT), optionDebitsIn: false })
  if (r.code.tag === 'AucunCode') throw new Error(`${rule}: aucune règle de @kledg/law au ${day}`)
  return { dueOn: r.moment.tag, advancePaymentsDue: r.acompteExigible, source: r.code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? `CIBS, art. ${CIBS_PARAGRAPH[operation]}` : `CGI, art. 269, ${CGI_269_PARAGRAPH[operation]}` }
}

/**
 * When the VAT of an operation becomes due on `day`, from @kledg/law
 * (Ordonnance_2025_1247_49.exigibilite and .exigibiliteIntracommunautaire), with the article: "on the
 * delivery of the goods or the performance of the service (CGI, art. 269,
 * 2, b bis)".
 */
export function vatDueText(operation: VatOperation, day: string = lawToday()): string {
  const rule = vatDue(operation, day, `exigibilité de la TVA (${operation})`)
  return `${VAT_DUE_MOMENT[rule.dueOn]} (${rule.source})`
}

/**
 * The VAT of a deposit (acompte) on `day`, from @kledg/law (Cgi_269.exigibilite;
 * the CIBS from 2027): for goods and for services, whether a payment received
 * before the moment the VAT becomes due makes its VAT due at once.
 */
export function depositVatText(day: string = lawToday()): string {
  const goods = vatDue('goods', day, 'exigibilité de la TVA (livraisons de biens)')
  const services = vatDue('services', day, 'exigibilité de la TVA (prestations de services)')
  const due = (rule: typeof goods) => (rule.advancePaymentsDue ? 'due when the deposit is paid' : `due ${VAT_DUE_MOMENT[rule.dueOn]}`)
  const cited = [goods.source, services.source].join(', ')
  return due(goods) === due(services) ? `its VAT ${due(goods)} (${cited})` : `its VAT ${due(goods)} for goods, ${due(services)} for services (${cited})`
}

/**
 * When the VAT collected on an unpaid sale is taken back on `day`, from
 * @kledg/law (Cgi_272.recuperationTaxe; Cibs_l214_14.minorationIrrecouvrabilite
 * from 2027 for an irrecoverable receivable), by event: the article it cites
 * and whether the first invoice must be corrected first.
 */
export function vatRecoveryText(day: string = lawToday()): string {
  const dateAppreciationIn = date(day)
  const events = [
    ['irrecoverable', 'a receivable definitively irrecoverable'],
    ['court_ordered_liquidation', 'the liquidation judiciaire of the customer'],
  ] as const
  const parts = events.map(([event, label]) => {
    const rule = (corrected: boolean) => Ordonnance_2025_1247_49.recuperationTaxeImpaye({ dateAppreciationIn, evenementIn: (event === 'irrecoverable' ? Cgi_272.Evenement.CreanceDefinitivementIrrecouvrable : Cgi_272.Evenement.LiquidationJudiciairePrononcee)(UNIT), factureRectifieeIn: corrected, accordDesPartiesIn: false, constatDuJugeIn: false, taxeIn: money(0) })
    const { code } = rule(false)
    if (code.tag === 'AucunCode') throw new Error(`régularisation de la TVA des créances impayées: aucune règle de @kledg/law au ${day}`)
    const back = (corrected: boolean) => rule(corrected).recuperable
    const cited = code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? 'CIBS, art. L214-14' : 'CGI, art. 272, 1'
    const condition = back(false) ? 'taken back' : back(true) ? 'taken back only once the first invoice was corrected (a duplicate bearing the mention returned by the dry run, sent to the customer)' : 'not taken back'
    return `after ${label}, ${condition} (${cited})`
  })
  return parts.join('; ')
}

/**
 * The amount excluding VAT up to which a ticket or simplified invoice gives the
 * right to deduct on `day` ("150,00 €"), from @kledg/law
 * (Cgian2_242_nonies_a.mentionsAllegees); throws when it holds no version that day.
 */
export function simplifiedInvoiceCeilingText(day: string = lawToday()): string {
  if (!textInForce(Cgian2_242_nonies_a, day)) throw new Error(`CGI ann. II art. 242 nonies A: aucune règle de @kledg/law au ${day}`)
  const r = Cgian2_242_nonies_a.mentionsAllegees({ dateAppreciationIn: date(day), montantHorsTaxeIn: money(0), facture289I5In: false, emetteurEnFranchiseIn: false, livraison258A258BIn: false, livraisonExoneree262Ter298SexiesIn: false, operation289_0Ii1In: false })
  return formatEuros(cents(r.seuil))
}

/**
 * The ceiling including VAT of the gifts of very low value per beneficiary and
 * per year on `day` ("73,00 €"), from @kledg/law (Cgian4_28_00_a.cadeauTresFaibleValeur);
 * throws when it holds no version that day.
 */
export function giftCeilingText(day: string = lawToday()): string {
  if (!textInForce(Cgian4_28_00_a, day)) throw new Error(`CGI ann. IV art. 28-00 A: aucune règle de @kledg/law au ${day}`)
  return formatEuros(cents(Cgian4_28_00_a.cadeauTresFaibleValeur({ dateAppreciationIn: date(day), valeurToutesTaxesComprisesIn: money(0) }).plafond))
}
