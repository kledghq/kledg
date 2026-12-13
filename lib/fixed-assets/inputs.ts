/**
 * Fields of a fixed asset as an API or the MCP server sends them, read the
 * same way on creation and on update: amounts as exact cents
 * (Decimal(15, 2), at most two decimals), rates, durations and coefficients
 * as decimal numbers ("33,33" accepted), dates as Date values. Invalid
 * values give a French ValidationError naming the field.
 */

import { ValidationError } from '@/lib/accounting/errors'
import { parseCents, type AmountInput } from '@/lib/utils/money'

/** A rate, duration or coefficient typed as a number or a decimal string ("33,33"); null when empty. */
export function decimalNumber(value: number | string | null | undefined, field: string): number | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) throw new ValidationError(`${field} invalide`)
    return value
  }
  const text = String(value).trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(text)) throw new ValidationError(`${field} invalide`)
  return Number(text)
}

/** Cents of a positive amount with at most two decimals; null when empty. */
export function amountCents(value: AmountInput, field: string): number | null {
  if (value === null || value === undefined || value === '') return null
  const cents = parseCents(value)
  if (cents === null || cents < 0) throw new ValidationError(`${field} : montant invalide (deux décimales au plus)`)
  return cents
}

/** A date field; null when empty. */
export function dateOf(value: string | Date | null | undefined, field: string): Date | null {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) throw new ValidationError(`${field} invalide`)
  return date
}

/**
 * How an asset entered the books (PCG art. 213-1: acquired for a price,
 * produced, acquired free of charge, exchanged; art. 213-2: contribution in
 * kind; art. 213-3: exchange). The values of fixed_assets.acquisitionType
 * and of `AcquisitionType` in lib/pcg/assets/initial-valuation.ts.
 */
export const ACQUISITION_TYPES = ['purchase', 'production', 'contribution', 'exchange', 'gift'] as const
export type FixedAssetAcquisitionType = (typeof ACQUISITION_TYPES)[number]

/** The entry mode typed by a form or an assistant; null when empty. */
export function acquisitionTypeOf(value: string | null | undefined): FixedAssetAcquisitionType | null {
  if (value === null || value === undefined || value === '') return null
  if (!(ACQUISITION_TYPES as readonly string[]).includes(value)) {
    throw new ValidationError("Mode d'entrée invalide : purchase (acquisition à titre onéreux), production, contribution (apport en nature), exchange (échange) ou gift (acquisition à titre gratuit).")
  }
  return value as FixedAssetAcquisitionType
}

/** A coefficient in whole percent, 0 to 100 (CGI ann. II art. 206: coefficients rounded up to the second decimal); null when empty. */
export function wholePercent(value: number | string | null | undefined, field: string): number | null {
  const n = decimalNumber(value, field)
  if (n === null) return null
  if (!Number.isInteger(n) || n > 100) throw new ValidationError(`${field} : un pourcentage entier de 0 à 100`)
  return n
}
