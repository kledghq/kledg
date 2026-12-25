/**
 * Figures of @kledg/law written into MCP tool descriptions and input hints,
 * for the day the server starts (lawToday). The values come from the law
 * calls (through the Kledg helpers that already wrap them); this file only
 * writes them the way an assistant types them.
 */

import { frenchVatRatesOn, vatRatesOfTerritory } from '@/lib/invoices/vat-rates'
import { inForce, lawToday } from '@/lib/utils/law-format'
import { vatDueRule, vatRates, vatRecoveryOnUnpaidSale, type VatDueMoment, type VatOperation } from '@kledg/law'
import { compteDuRole, Role } from '@kledg/law/Pcg_1121_1'
import * as Pcg2019_932_1 from '@kledg/law/Pcg2019_932_1'
import { date, UNIT } from '@kledg/law/valeurs'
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
  inForce(vatRates({ asOf: day, territory: 'mainland' }), 'CGI art. 278 à 281 sexies')
  const rates = (vatRatesOfTerritory('mainland', day) ?? []).filter((bp) => withZero || bp !== 0)
  return orList(rates.map(percentInput))
}

/** The rates of Corsica and overseas that mainland France does not have, highest first ("13, 8.5, 1.75, 1.05, 0.9"). */
export function otherTerritoryVatRatesText(day: string = lawToday()): string {
  inForce(vatRates({ asOf: day, territory: 'overseas' }), 'CGI art. 296')
  const mainland = new Set(vatRatesOfTerritory('mainland', day) ?? [])
  return (frenchVatRatesOn(day) ?? []).filter((bp) => !mainland.has(bp)).map(percentInput).join(', ')
}

/** The moment the VAT of an operation becomes due, as vatDueRule of @kledg/law names it. */
const VAT_DUE_MOMENT: Record<VatDueMoment, string> = {
  supply: 'on the delivery of the goods or the performance of the service',
  payment: 'on each payment received',
  invoice: 'on the invoice',
  invoice_or_15th_of_next_month: 'on the invoice, at the latest on the 15th of the month after the operation',
}

/**
 * When the VAT of an operation becomes due on `day`, from vatDueRule of
 * @kledg/law, with the article it cites: "on the delivery of the goods or
 * the performance of the service (CGI, art. 269, 2, b bis)".
 */
export function vatDueText(operation: VatOperation, day: string = lawToday()): string {
  const rule = inForce(vatDueRule({ asOf: day, operation }), `exigibilité de la TVA (${operation})`)
  return `${VAT_DUE_MOMENT[rule.dueOn]} (${rule.sources.map((s) => s.label).join(', ')})`
}

/**
 * The VAT of a deposit (acompte) on `day`, from vatDueRule of @kledg/law:
 * for goods and for services, whether a payment received before the moment
 * the VAT becomes due makes its VAT due at once.
 */
export function depositVatText(day: string = lawToday()): string {
  const goods = inForce(vatDueRule({ asOf: day, operation: 'goods' }), 'exigibilité de la TVA (livraisons de biens)')
  const services = inForce(vatDueRule({ asOf: day, operation: 'services' }), 'exigibilité de la TVA (prestations de services)')
  const due = (rule: typeof goods) => (rule.advancePaymentsDue ? 'due when the deposit is paid' : `due ${VAT_DUE_MOMENT[rule.dueOn]}`)
  const cited = [...goods.sources, ...services.sources].map((s) => s.label).join(', ')
  return due(goods) === due(services) ? `its VAT ${due(goods)} (${cited})` : `its VAT ${due(goods)} for goods, ${due(services)} for services (${cited})`
}

/**
 * When the VAT collected on an unpaid sale is taken back on `day`, from
 * vatRecoveryOnUnpaidSale of @kledg/law, by event: the article it cites and
 * whether the first invoice must be corrected first.
 */
export function vatRecoveryText(day: string = lawToday()): string {
  const events = [
    ['irrecoverable', 'a receivable definitively irrecoverable'],
    ['court_ordered_liquidation', 'the liquidation judiciaire of the customer'],
  ] as const
  const parts = events.map(([event, label]) => {
    const rule = (corrected: boolean) => inForce(vatRecoveryOnUnpaidSale({ asOf: day, event, invoiceCorrected: corrected, vatCents: 0 }), 'régularisation de la TVA des créances impayées')
    const back = (corrected: boolean) => rule(corrected).recoverable
    const cited = rule(false).sources.map((s) => s.label).join(', ')
    const condition = back(false) ? 'taken back' : back(true) ? 'taken back only once the first invoice was corrected (a duplicate bearing the mention returned by the dry run, sent to the customer)' : 'not taken back'
    return `after ${label}, ${condition} (${cited})`
  })
  return parts.join('; ')
}

/** The number of a form line from the key a form function of @kledg/law gives it: lineOf<Ca3Totals>('line26') is "26". */
export function lineOf<T>(key: keyof T & `line${string}`): string {
  return key.slice(4)
}
