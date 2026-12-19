/**
 * The customer or supplier of a manual entry line (#268). Like the lines a
 * posted invoice writes (lib/invoices/posting-plan.ts), a line links to its
 * tiers by the FEC auxiliary account (EntryLine.auxiliaryAccountNumber, the
 * tiers number, and auxiliaryAccountLabel, its name): lettering, the
 * auxiliary balance and the aged balance group lines by that number.
 *
 * - A customer goes on a 41 account (411 Clients, 419...), a supplier on a
 *   40 account (401 Fournisseurs, 404, 408...), PCG art. 932-1.
 * - The collective account of a tiers is the code set on it, else the 411
 *   or 401 root of the chart (lib/accounting/root-account.ts), the account
 *   its invoices post to (lib/invoices/post-invoice.service.ts).
 *
 * Pure: the entry form and the server share it.
 */

import { pickRootAccount } from '@/lib/accounting/root-account'
import { DEFAULT_COLLECTIVE, type TiersKindValue } from '@/lib/tiers/rules'

/** The kind of tiers an account takes, null for an account that is not a customer or supplier account. */
export function tiersKindOfAccount(code: string | null | undefined): TiersKindValue | null {
  if (!code) return null
  if (code.startsWith('41')) return 'CUSTOMER'
  if (code.startsWith('40')) return 'SUPPLIER'
  return null
}

/** The account of the chart a tiers posts to, null when the chart has none. */
export function collectiveAccountOfTiers<T extends { code: string }>(
  tiers: { kind: TiersKindValue; collectiveAccountCode?: string | null },
  chart: readonly T[],
): T | null {
  if (tiers.collectiveAccountCode) return chart.find((a) => a.code === tiers.collectiveAccountCode) ?? null
  return pickRootAccount(DEFAULT_COLLECTIVE[tiers.kind], chart)
}
