/**
 * The analytic result of one axis (#197, docs/analytique.md), on plain
 * values: for each tag, its produits (class 7), its charges (class 6) and
 * its result, with the detail per account; what no tag received is the
 * "sans étiquette" row, so the rows always add up to the result of the
 * income statement over the same entries.
 */

import { analyticSideOf } from './allocations'

export interface AccountTotal {
  accountId: string
  code: string
  label: string
  /** Debit minus credit of the account's lines, in cents. */
  totalCents: number
}

export interface TagAllocationTotal {
  tagId: string
  accountId: string
  /** Debit minus credit of the shares, in cents. */
  cents: number
}

export interface ReportTag {
  id: string
  name: string
  archived: boolean
}

export interface AnalyticAccountRow {
  code: string
  label: string
  side: 'charges' | 'produits'
  /** Positive when the account works the usual way: a charge debited, a produit credited. */
  amountCents: number
}

export interface AnalyticReportRow {
  /** Null for the row of what no tag received. */
  tagId: string | null
  name: string
  archived: boolean
  produitsCents: number
  chargesCents: number
  /** Produits minus charges. */
  resultatCents: number
  accounts: AnalyticAccountRow[]
}

export interface AnalyticResult {
  rows: AnalyticReportRow[]
  totals: { produitsCents: number; chargesCents: number; resultatCents: number }
}

function rowOf(tagId: string | null, name: string, archived: boolean, amounts: Map<string, number>, accounts: Map<string, AccountTotal>): AnalyticReportRow {
  const rows: AnalyticAccountRow[] = []
  let produitsCents = 0
  let chargesCents = 0
  for (const [accountId, cents] of amounts) {
    const account = accounts.get(accountId)
    if (!account || cents === 0) continue
    const side = analyticSideOf(account.code)
    if (!side) continue
    const amountCents = side === 'charges' ? cents : -cents
    if (side === 'charges') chargesCents += amountCents
    else produitsCents += amountCents
    rows.push({ code: account.code, label: account.label, side, amountCents })
  }
  rows.sort((a, b) => a.code.localeCompare(b.code))
  return { tagId, name, archived, produitsCents, chargesCents, resultatCents: produitsCents - chargesCents, accounts: rows }
}

export function buildAnalyticResult(input: {
  accounts: AccountTotal[]
  allocations: TagAllocationTotal[]
  tags: ReportTag[]
  unallocatedLabel: string
}): AnalyticResult {
  const accounts = new Map(input.accounts.filter((a) => analyticSideOf(a.code)).map((a) => [a.accountId, a]))
  const byTag = new Map<string, Map<string, number>>()
  const allocatedByAccount = new Map<string, number>()
  for (const a of input.allocations) {
    if (!accounts.has(a.accountId)) continue
    const amounts = byTag.get(a.tagId) ?? new Map<string, number>()
    amounts.set(a.accountId, (amounts.get(a.accountId) ?? 0) + a.cents)
    byTag.set(a.tagId, amounts)
    allocatedByAccount.set(a.accountId, (allocatedByAccount.get(a.accountId) ?? 0) + a.cents)
  }

  const rows = input.tags
    .map((tag) => rowOf(tag.id, tag.name, tag.archived, byTag.get(tag.id) ?? new Map(), accounts))
    // An archived tag with nothing in the period is left out; an active one shows at zero
    .filter((row) => !row.archived || row.accounts.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))

  const unallocated = new Map<string, number>()
  for (const account of accounts.values()) unallocated.set(account.accountId, account.totalCents - (allocatedByAccount.get(account.accountId) ?? 0))
  const rest = rowOf(null, input.unallocatedLabel, false, unallocated, accounts)
  if (rest.accounts.length > 0) rows.push(rest)

  const totals = rows.reduce(
    (t, r) => ({ produitsCents: t.produitsCents + r.produitsCents, chargesCents: t.chargesCents + r.chargesCents, resultatCents: t.resultatCents + r.resultatCents }),
    { produitsCents: 0, chargesCents: 0, resultatCents: 0 },
  )
  return { rows, totals }
}
