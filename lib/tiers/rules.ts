/**
 * Rules on the fields of a tiers, on plain values: the tiers form and the
 * server share it (named imports of @kledg/law only).
 *
 * - Auxiliary account number (FEC CompAuxNum, LPF art. A47 A-1): letters,
 *   digits, "-", "_" and ".", 17 characters at most (the length most
 *   accounting software reads), stored in uppercase.
 * - Collective account: a customer posts to 41 (411 Clients), a supplier to
 *   40 (401 Fournisseurs, 404 for fixed asset suppliers), PCG art. 1121-1.
 * - Default line account: expenses (class 6) or fixed assets (class 2) for a
 *   supplier, revenue (class 7) for a customer.
 */

import { accountNumber, purchaseInvoiceAccounts, salesInvoiceAccounts } from '@kledg/law'

export type TiersKindValue = 'CUSTOMER' | 'SUPPLIER'

export const TIERS_KIND_LABELS: Record<TiersKindValue, string> = { CUSTOMER: 'Client', SUPPLIER: 'Fournisseur' }

/**
 * Collective account used when the tiers names none (resolved in the fiscal
 * year: 411, 411000...): 411 Clients (PCG art. 1214-41), 401 Fournisseurs
 * (PCG art. 1214-40).
 */
export const DEFAULT_COLLECTIVE: Record<TiersKindValue, string> = {
  CUSTOMER: salesInvoiceAccounts().customer.number,
  SUPPLIER: purchaseInvoiceAccounts('goodsOrServices').supplier.number,
}

/** Two-digit account a collective account of the kind starts with: 41 for customers, 40 for suppliers (401, 404). */
const COLLECTIVE_PREFIX: Record<TiersKindValue, string> = {
  CUSTOMER: DEFAULT_COLLECTIVE.CUSTOMER.slice(0, 2),
  SUPPLIER: DEFAULT_COLLECTIVE.SUPPLIER.slice(0, 2),
}

/** Whether an account is a collective account of the kind: under 41 for customers, 40 for suppliers (the group of 411 and 401). */
export function isCollectiveAccountOf(kind: TiersKindValue, code: string): boolean {
  return code.startsWith(COLLECTIVE_PREFIX[kind])
}

export function normalizeAuxiliaryNumber(value: string): string {
  return value.trim().toUpperCase()
}

export function auxiliaryNumberError(value: string): string | null {
  if (!/^[A-Z0-9._-]{1,17}$/.test(value)) {
    return 'Le compte auxiliaire compte 17 caractères au plus : lettres, chiffres, tiret, point ou souligné (ex. C00012, DUPONT).'
  }
  return null
}

/** Why an account code does not fit this kind of tiers, null when it does. */
export function accountCodeError(kind: TiersKindValue, role: 'collective' | 'line', code: string): string | null {
  const number = /^[0-9][0-9A-Z]{1,19}$/.test(code) ? accountNumber(code) : null
  if (!number?.inFramework) return `Le compte ${code} n'est pas un numéro de compte valide.`
  if (role === 'collective') {
    const prefix = COLLECTIVE_PREFIX[kind]
    return code.startsWith(prefix)
      ? null
      : `Le compte collectif d'un ${kind === 'CUSTOMER' ? 'client' : 'fournisseur'} commence par ${prefix} (ex. ${DEFAULT_COLLECTIVE[kind]}).`
  }
  if (kind === 'CUSTOMER') return number.accountClass === 7 ? null : 'Le compte de vente d’un client est un compte de produits (classe 7, ex. 706).'
  return number.accountClass === 6 || number.accountClass === 2
    ? null
    : 'Le compte d’achat d’un fournisseur est un compte de charges (classe 6, ex. 6064) ou d’immobilisations (classe 2).'
}
