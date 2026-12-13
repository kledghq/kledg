/**
 * Figures of @kledg/law written into MCP tool descriptions and input hints,
 * for the day the server starts (lawToday). The values come from the law
 * calls (through the Kledg helpers that already wrap them); this file only
 * writes them the way an assistant types them.
 */

import { frenchVatRatesOn, vatRatesOfTerritory } from '@/lib/invoices/vat-rates'
import { inForce, lawToday } from '@/lib/utils/law-format'
import { vatRates } from '@kledg/law'

/** A rate in basis points as the number an assistant sends in percent: 550 gives "5.5". */
const percentInput = (bp: number) => String(bp / 100)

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
