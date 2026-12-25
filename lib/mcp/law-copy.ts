/**
 * Figures of @kledg/law written into MCP tool descriptions and input hints,
 * for the day the server starts (lawToday). The values come from the law
 * calls (through the Kledg helpers that already wrap them); this file only
 * writes them the way an assistant types them.
 */

import { frenchVatRatesOn, vatRatesOfTerritory } from '@/lib/invoices/vat-rates'
import { lawToday } from '@/lib/utils/law-format'
import * as Cgi269 from '@kledg/law/Cgi_269'
import * as Cgi272 from '@kledg/law/Cgi_272'
import * as CibsL2142 from '@kledg/law/Cibs_l214_2'
import * as CibsL2143 from '@kledg/law/Cibs_l214_3'
import * as CibsL2146 from '@kledg/law/Cibs_l214_6'
import * as CibsL2147 from '@kledg/law/Cibs_l214_7'
import * as CibsL21414 from '@kledg/law/Cibs_l214_14'
import { date, money, UNIT } from '@kledg/law/valeurs'
import { compteDuRole, Role } from '@kledg/law/Pcg_1121_1'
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
export function listedAccountNumber(role: Role['tag'], day: string = lawToday()): string {
  const account = roleAccount(compteDuRole({ dateAppreciationIn: date(day), roleIn: Role[role](UNIT) }), () => Pcg2019_932_1.compteDuRole({ dateAppreciationIn: date(day), roleIn: Pcg2019_932_1.Role[role](UNIT) }))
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
const VAT_DUE_MOMENT: Record<Cgi269.Moment['tag'], string> = {
  FaitGenerateur: 'on the delivery of the goods or the performance of the service',
  Encaissement: 'on each payment received',
  Debit: 'on the invoice',
  QuinzeDuMoisSuivant: 'on the invoice, at the latest on the 15th of the month after the operation',
}

const CGI_269_OPERATION = { goods: Cgi269.Operation.LivraisonDeBiens, services: Cgi269.Operation.PrestationDeServices, reverse_charged_services: Cgi269.Operation.PrestationDueParLePreneur, intra_eu_acquisition: Cgi269.Operation.AcquisitionIntracommunautaire } as const
const CGI_269_PARAGRAPH: Record<VatOperation, string> = { goods: '2, a', services: '2, c', reverse_charged_services: '2, b bis', intra_eu_acquisition: '2, d' }

/**
 * When the VAT of an operation becomes due on `day` (without the option for
 * debits), whether an advance payment makes it due at once, and the article;
 * throws when @kledg/law holds no text that day.
 */
function vatDue(operation: VatOperation, day: string, rule: string): { dueOn: Cgi269.Moment['tag']; advancePaymentsDue: boolean; source: string } {
  const dateAppreciationIn = date(day)
  const inForceOn = (m: { texteApplicable: (i: { dateAppreciationIn: typeof dateAppreciationIn }) => { texte: { tag: string } } }) => m.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte'
  // LAW-IN-KLEDG: when VAT is due, CIBS art. L214-2, L214-3, L214-6 and L214-7 from 2027, CGI art. 269, 2 until 2026
  if (operation === 'goods' && inForceOn(CibsL2142)) return { dueOn: 'FaitGenerateur', advancePaymentsDue: CibsL2142.exigibiliteLivraison({ dateAppreciationIn }).exigibleALaPerceptionAnticipee, source: 'CIBS, art. L214-2' }
  if (operation === 'services' && inForceOn(CibsL2146)) {
    const r = CibsL2146.exigibilitePrestation({ dateAppreciationIn, optionDebitsIn: false })
    return { dueOn: r.exigibleALEmissionDeLaFacture ? 'Debit' : 'Encaissement', advancePaymentsDue: r.exigibleALaPerception, source: 'CIBS, art. L214-6' }
  }
  if (operation === 'reverse_charged_services' && inForceOn(CibsL2147)) return { dueOn: 'FaitGenerateur', advancePaymentsDue: CibsL2147.exigibiliteServiceEtranger({ dateAppreciationIn }).exigibleALaPerceptionAnticipee, source: 'CIBS, art. L214-7' }
  if (operation === 'intra_eu_acquisition' && inForceOn(CibsL2143)) return { dueOn: 'QuinzeDuMoisSuivant', advancePaymentsDue: false, source: 'CIBS, art. L214-3' }
  if (!inForceOn(Cgi269)) throw new Error(`${rule}: aucune règle de @kledg/law au ${day}`)
  const r = Cgi269.exigibilite({ dateAppreciationIn, operationIn: CGI_269_OPERATION[operation](UNIT), optionDebitsIn: false })
  return { dueOn: r.moment.tag, advancePaymentsDue: r.acompteExigible, source: `CGI, art. 269, ${CGI_269_PARAGRAPH[operation]}` }
}

/**
 * When the VAT of an operation becomes due on `day`, from @kledg/law
 * (Cgi_269.exigibilite; the CIBS from 2027), with the article: "on the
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
    // LAW-IN-KLEDG: VAT taken back on an unpaid sale, CIBS art. L214-14 from 2027 (irrecoverable), CGI art. 272, 1 until 2026 and for the liquidation judiciaire
    const cibs = event === 'irrecoverable' && CibsL21414.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte'
    if (!cibs && Cgi272.texteApplicable({ dateAppreciationIn }).texte.tag === 'AucunTexte') throw new Error(`régularisation de la TVA des créances impayées: aucune règle de @kledg/law au ${day}`)
    const back = (corrected: boolean) =>
      cibs
        ? CibsL21414.minorationIrrecouvrabilite({ dateAppreciationIn, irrecouvrabiliteConstateeIn: true, taxeIn: money(0) }).exigible
        : Cgi272.recuperationTaxe({ dateAppreciationIn, evenementIn: (event === 'irrecoverable' ? Cgi272.Evenement.CreanceDefinitivementIrrecouvrable : Cgi272.Evenement.LiquidationJudiciairePrononcee)(UNIT), factureRectifieeIn: corrected, taxeIn: money(0) }).recuperable
    const cited = cibs ? 'CIBS, art. L214-14' : 'CGI, art. 272, 1'
    const condition = back(false) ? 'taken back' : back(true) ? 'taken back only once the first invoice was corrected (a duplicate bearing the mention returned by the dry run, sent to the customer)' : 'not taken back'
    return `after ${label}, ${condition} (${cited})`
  })
  return parts.join('; ')
}
