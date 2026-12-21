/**
 * Rules on the fields of a tiers, on plain values: the tiers form and the
 * server share it (named imports of @kledg/law only).
 *
 * - Auxiliary account number (FEC CompAuxNum, LPF art. A47 A-1): letters,
 *   digits, "-", "_" and ".", 17 characters at most (the length most
 *   accounting software reads), stored in uppercase.
 * - Collective account: a customer posts to 41 (411 Clients), a supplier to
 *   40 (401 Fournisseurs, 404 for fixed asset suppliers), PCG art. 1121-1
 *   (listedAccountFor of @kledg/law).
 * - Default line account: expenses (class 6) or fixed assets (class 2) for a
 *   supplier, revenue (class 7) for a customer.
 */

import { accountNumber, listedAccountFor, purchaseInvoiceAccounts, salesInvoiceAccounts } from '@kledg/law'

export type TiersKindValue = 'CUSTOMER' | 'SUPPLIER'

/**
 * What a supplier's record says of the withholding at source on its
 * invoices when it has no establishment in France (CGI art. 182 B, 182 A
 * bis; lib/invoices/non-resident-withholding.ts); null: nothing said, Kledg
 * warns and books nothing.
 */
export const NON_RESIDENT_WITHHOLDING_CHOICES = ['withhold', 'artist', 'sports', 'treaty'] as const
export type NonResidentWithholdingChoice = (typeof NON_RESIDENT_WITHHOLDING_CHOICES)[number]

export const NON_RESIDENT_WITHHOLDING_LABELS: Record<NonResidentWithholdingChoice, string> = {
  withhold: 'Retenue à la source (CGI, art. 182 B)',
  artist: 'Artiste du spectacle\u00a0: retenue de l’article 182 A bis',
  sports: 'Sportif\u00a0: retenue de l’article 182 B, d',
  treaty: 'Convention fiscale\u00a0: pas de retenue',
}

export const isNonResidentWithholdingChoice = (value: unknown): value is NonResidentWithholdingChoice =>
  typeof value === 'string' && (NON_RESIDENT_WITHHOLDING_CHOICES as readonly string[]).includes(value)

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

/** The calendar day in France, the day the list of accounts is read on when no date is given. */
function parisToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

/**
 * Two-digit account a collective account of the kind starts with, from the
 * list of accounts in force on `asOf` (listedAccountFor of @kledg/law, PCG
 * art. 1121-1, 932-1 before 2025): 41 Clients et comptes rattachés, 40
 * Fournisseurs et comptes rattachés (401, 404). Null when Kledg holds no
 * list for that day (before 2019).
 */
export function collectivePrefixOf(kind: TiersKindValue, asOf: string = parisToday()): string | null {
  const heading = listedAccountFor(kind === 'CUSTOMER' ? 'customers' : 'suppliers', asOf)
  return heading.applicable ? heading.account.number : null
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
export function accountCodeError(kind: TiersKindValue, role: 'collective' | 'line', code: string, asOf?: string): string | null {
  const number = /^[0-9][0-9A-Z]{1,19}$/.test(code) ? accountNumber(code) : null
  if (!number?.inFramework) return `Le compte ${code} n'est pas un numéro de compte valide.`
  if (role === 'collective') {
    const prefix = collectivePrefixOf(kind, asOf)
    if (prefix === null) return `Kledg ne connaît pas la liste des comptes du PCG en vigueur à cette date : le compte collectif ${code} ne peut pas être vérifié.`
    return code.startsWith(prefix)
      ? null
      : `Le compte collectif d'un ${kind === 'CUSTOMER' ? 'client' : 'fournisseur'} commence par ${prefix} (ex. ${DEFAULT_COLLECTIVE[kind]}).`
  }
  if (kind === 'CUSTOMER') return number.accountClass === 7 ? null : 'Le compte de vente d’un client est un compte de produits (classe 7, ex. 706).'
  return number.accountClass === 6 || number.accountClass === 2
    ? null
    : 'Le compte d’achat d’un fournisseur est un compte de charges (classe 6, ex. 6064) ou d’immobilisations (classe 2).'
}
