/**
 * Accounts of the PCG read from @kledg/law, for the invoice postings. Pure
 * module (named imports of @kledg/law only).
 *
 * - vatAccount: the subdivision of 4456 or 4457 PCG art. 1214-44 and the
 *   list of art. 1121-1 name for a VAT movement (`vatAccountsFor`);
 * - listedAccount: an account of the list of art. 1121-1 with its label
 *   there (`pcgAccount`);
 * - openedSubdivision: a subdivision the list does not name, which an
 *   entity may open under art. 1131-1 (44574, 44579, 44588), checked
 *   against its parent (`pcgAccount`).
 * Each throws when the law does not give the account: a posting never
 * falls back to a number of its own.
 */

import { pcgAccount, vatAccountsFor, type VatAccountKind } from '@kledg/law'

export interface LedgerAccountDef {
  root: string
  label: string
}

/** First day of the list of accounts of PCG art. 1121-1 that Kledg reads (ANC 2022-06). */
const PCG_LIST_DAY = '2025-01-01'

/** The subdivision of the list for a VAT movement (44571, 44562, 44566...). */
export function vatAccount(kind: VatAccountKind): LedgerAccountDef {
  const { subdivision } = vatAccountsFor(kind)
  if (!subdivision) throw new Error(`PCG art. 1214-44 names no subdivision for ${kind}`)
  return { root: subdivision.number, label: subdivision.label }
}

/** An account of the list of PCG art. 1121-1, with its label there. */
export function listedAccount(code: string): LedgerAccountDef {
  const account = pcgAccount(code, PCG_LIST_DAY)
  if (!account.applicable || !account.inList || !account.label) throw new Error(`${code} is not in the list of PCG art. 1121-1`)
  return { root: account.number, label: account.label }
}

/** A subdivision of `parent` the list does not name, opened by Kledg with `label` (PCG art. 1131-1). */
export function openedSubdivision(code: string, parent: string, label: string): LedgerAccountDef {
  const account = pcgAccount(code, PCG_LIST_DAY)
  if (!account.applicable || !account.subdivisionAllowed || account.parent?.number !== parent) throw new Error(`${code} is not a subdivision of ${parent} an entity may open (PCG art. 1131-1)`)
  return { root: account.number, label }
}
