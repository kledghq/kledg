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

export interface AnalyticMonthlyRow {
  tagId: string | null
  name: string
  archived: boolean
  /** Result of each month of `months`, in cents. */
  monthsCents: number[]
  /** Sum of the months: the result of the period. */
  resultatCents: number
}

export interface AnalyticMonthly {
  /** Calendar months of the period, `yyyy-mm`. */
  months: string[]
  rows: AnalyticMonthlyRow[]
  totals: { monthsCents: number[]; resultatCents: number }
}

/** The calendar months (`yyyy-mm`) from the month of `from` to the month of `to`, both ISO days. */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = []
  let year = Number(from.slice(0, 4))
  let month = Number(from.slice(5, 7))
  const last = to.slice(0, 7)
  for (;;) {
    const key = `${year}-${String(month).padStart(2, '0')}`
    if (key > last) break
    months.push(key)
    month += 1
    if (month > 12) {
      month = 1
      year += 1
    }
  }
  return months
}

const MONTHS_FR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

/** A `yyyy-mm` month as French readers write it: "mars 2026". */
export function monthLabel(month: string): string {
  return `${MONTHS_FR[Number(month.slice(5, 7)) - 1] ?? month.slice(5, 7)} ${month.slice(0, 4)}`
}

const keyOf = (tagId: string | null) => tagId ?? ''
const untaggedLast = (a: { tagId: string | null; name: string }, b: { tagId: string | null; name: string }) =>
  a.tagId === null ? 1 : b.tagId === null ? -1 : a.name.localeCompare(b.name, 'fr')

/**
 * The result per tag and per month: each month is its own analytic result
 * (buildAnalyticResult over the month's totals), so a month's rows add up
 * to the month's result and each row's months add up to its result over the
 * period. Rows follow the report of the period; a row found only in some
 * months (amounts that cancel out over the period) is added.
 */
export function buildAnalyticMonthly(period: AnalyticResult, months: Array<{ month: string; result: AnalyticResult }>): AnalyticMonthly {
  const headers = period.rows.map((r) => ({ tagId: r.tagId, name: r.name, archived: r.archived }))
  for (const { result } of months) {
    for (const row of result.rows) {
      if (row.resultatCents !== 0 && !headers.some((h) => keyOf(h.tagId) === keyOf(row.tagId))) headers.push({ tagId: row.tagId, name: row.name, archived: row.archived })
    }
  }
  headers.sort(untaggedLast)
  const byMonth = months.map(({ result }) => new Map(result.rows.map((r) => [keyOf(r.tagId), r.resultatCents])))
  const rows = headers.map((h) => {
    const monthsCents = byMonth.map((m) => m.get(keyOf(h.tagId)) ?? 0)
    return { ...h, monthsCents, resultatCents: monthsCents.reduce((s, v) => s + v, 0) }
  })
  const monthsCents = byMonth.map((_, i) => rows.reduce((s, r) => s + r.monthsCents[i], 0))
  return { months: months.map((m) => m.month), rows, totals: { monthsCents, resultatCents: monthsCents.reduce((s, v) => s + v, 0) } }
}

export interface AnalyticAmounts {
  produitsCents: number
  chargesCents: number
  resultatCents: number
}

export interface AnalyticComparisonRow {
  tagId: string | null
  name: string
  archived: boolean
  current: AnalyticAmounts
  previous: AnalyticAmounts
  /** Result of the period minus the result of the previous one. */
  variationCents: number
}

export interface AnalyticComparisonResult {
  rows: AnalyticComparisonRow[]
  totals: { current: AnalyticAmounts; previous: AnalyticAmounts; variationCents: number }
}

const ZERO: AnalyticAmounts = { produitsCents: 0, chargesCents: 0, resultatCents: 0 }
const amountsOf = (r: AnalyticAmounts): AnalyticAmounts => ({ produitsCents: r.produitsCents, chargesCents: r.chargesCents, resultatCents: r.resultatCents })

/**
 * The result per tag of a period next to the previous one (N and N-1): the
 * tags of either period (tags belong to the axis, not to a fiscal year, so
 * a tag is the same row in both years), "sans étiquette" last.
 */
export function buildAnalyticComparison(current: AnalyticResult, previous: AnalyticResult): AnalyticComparisonResult {
  const previousByKey = new Map(previous.rows.map((r) => [keyOf(r.tagId), r]))
  const currentByKey = new Map(current.rows.map((r) => [keyOf(r.tagId), r]))
  const headers = [...current.rows, ...previous.rows.filter((r) => !currentByKey.has(keyOf(r.tagId)))]
    .map((r) => ({ tagId: r.tagId, name: r.name, archived: r.archived }))
    .sort(untaggedLast)
  const rows = headers.map((h) => {
    const n = currentByKey.get(keyOf(h.tagId))
    const n1 = previousByKey.get(keyOf(h.tagId))
    const cur = n ? amountsOf(n) : ZERO
    const prev = n1 ? amountsOf(n1) : ZERO
    return { ...h, current: cur, previous: prev, variationCents: cur.resultatCents - prev.resultatCents }
  })
  return {
    rows,
    totals: { current: amountsOf(current.totals), previous: amountsOf(previous.totals), variationCents: current.totals.resultatCents - previous.totals.resultatCents },
  }
}

/**
 * The same days one year earlier (29 February becomes 28 February), for
 * the comparison of a part of a fiscal year with the same part of the
 * previous one. ISO days in and out.
 */
export function sameDayPreviousYear(day: string): string {
  const year = Number(day.slice(0, 4)) - 1
  const monthDay = day.slice(5)
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  return `${String(year).padStart(4, '0')}-${monthDay === '02-29' && !leap ? '02-28' : monthDay}`
}
