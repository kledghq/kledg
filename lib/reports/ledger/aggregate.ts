/**
 * Account totals of a fiscal year computed by PostgreSQL (GROUP BY account,
 * SUM in cents), instead of loading every entry line into the server.
 *
 * Exactness: amounts are Decimal(15, 2); `SUM(x * 100)` over them is an exact
 * integer numeric, cast to bigint (exact up to 9.2e18 cents) and read as a JS
 * number (exact up to 2^53 cents, 90 trillion euros). No floating point
 * euros are ever summed.
 *
 * Semantics shared by every report (and checked against the line by line
 * implementation by lib/reports/__tests__/aggregate-differential.db.test.ts):
 * - only validated entries of the fiscal year count, on the accounts of that
 *   fiscal year (accounts and entries belong to one fiscal year); the
 *   drafts too only on request (includeDrafts, the preview of
 *   lib/reports/draft-preview.ts);
 * - dates are calendar days stored at midnight UTC: bounds are compared as
 *   UTC timestamps (startOfDay / endOfDay), never through the session timezone;
 * - closing entries (journal CL, reserved to the closing, see
 *   lib/accounting/fiscal-year-closure/constants.ts) are excluded on request;
 * - opening balances (ledger): the opening entry (journal AN) and every entry
 *   dated before the period.
 */

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { CLOSING_JOURNAL, OPENING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'

type Db = Pick<Prisma.TransactionClient, '$queryRaw'>

/**
 * A UTC instant as a `timestamp(3)` literal. Prisma stores DateTime columns as
 * timestamp without time zone holding UTC; casting the ISO text keeps the
 * comparison independent of the database session timezone.
 */
export function sqlTimestamp(date: Date): Prisma.Sql {
  return Prisma.sql`CAST(${date.toISOString().slice(0, 23)} AS timestamp(3))`
}

/**
 * SQL condition on the status of the entry `e`: validated entries, and the
 * drafts too when asked (report preview, lib/reports/draft-preview.ts). The
 * default is the exact condition the reports always used.
 */
export function entryStatusSql(includeDrafts?: boolean): Prisma.Sql {
  return includeDrafts ? Prisma.sql`e."status" IN ('validated', 'draft')` : Prisma.sql`e."status" = 'validated'`
}

/** SQL condition: the entry `e` (joined with its journal `j`) is a closing entry (isClosingEntry). */
export const IS_CLOSING = Prisma.sql`(j."code" = ${CLOSING_JOURNAL.code})`

/** With drafts: one more column, whether a draft entry has a line in the group (none by default, so the query is unchanged). */
const draftFlagSql = (includeDrafts?: boolean): Prisma.Sql =>
  includeDrafts ? Prisma.sql`, BOOL_OR(e."status" = 'draft') AS "hasDrafts"` : Prisma.empty

const toNumber = (value: bigint | number | null): number => (value === null ? 0 : Number(value))

export interface AccountTotalsCents {
  accountId: string
  debitCents: number
  creditCents: number
  /** Only with includeDrafts: a draft entry has a line on the account. */
  hasDrafts?: boolean
}

export interface ValidatedLinesFilter {
  companyId: string
  fiscalYearId: string
  from?: Date
  to?: Date
  excludeClosingEntries?: boolean
  /** Only this account. */
  accountId?: string
  /** Only the share of the lines a tag received (alias `al`, see lineAmountsSql). */
  analyticTag?: AnalyticTagFilter
  /** The draft entries too (report preview, lib/reports/draft-preview.ts); validated entries only by default. */
  includeDrafts?: boolean
}

/**
 * FROM and WHERE of every account total: the lines `l` of the validated
 * entries `e` (journal `j`) of the fiscal year, on its accounts, dated within
 * [from, to] (both optional, inclusive). One definition, so the yearly and
 * the monthly totals can never disagree.
 */
export function validatedLines({ companyId, fiscalYearId, from, to, excludeClosingEntries, accountId, analyticTag, includeDrafts }: ValidatedLinesFilter): Prisma.Sql {
  return Prisma.sql`
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "journals" j ON j."id" = e."journalId"
    ${lineAmountsSql(companyId, analyticTag).join}
    WHERE l."accountFiscalYearId" = ${fiscalYearId}
      AND e."companyId" = ${companyId}
      AND e."fiscalYearId" = ${fiscalYearId}
      AND ${entryStatusSql(includeDrafts)}
      ${accountId ? Prisma.sql`AND l."accountId" = ${accountId}` : Prisma.empty}
      ${from ? Prisma.sql`AND e."date" >= ${sqlTimestamp(from)}` : Prisma.empty}
      ${to ? Prisma.sql`AND e."date" <= ${sqlTimestamp(to)}` : Prisma.empty}
      ${excludeClosingEntries ? Prisma.sql`AND NOT ${IS_CLOSING}` : Prisma.empty}
  `
}

/**
 * Debit and credit totals per account of the fiscal year, in cents, over the
 * validated entries dated within [from, to] (both optional, inclusive).
 * Accounts without a line are absent.
 */
export async function sumAccountTotals(params: ValidatedLinesFilter, db: Db = prisma): Promise<AccountTotalsCents[]> {
  const amount = lineAmountsSql(params.companyId, params.analyticTag)
  const rows = await db.$queryRaw<Array<{ accountId: string; debit: bigint | null; credit: bigint | null; hasDrafts?: boolean | null }>>`
    SELECT l."accountId" AS "accountId",
           SUM(${amount.debit} * 100)::bigint AS debit,
           SUM(${amount.credit} * 100)::bigint AS credit
           ${draftFlagSql(params.includeDrafts)}
    ${validatedLines(params)}
    GROUP BY l."accountId"
  `
  return rows.map((r) => ({
    accountId: r.accountId,
    debitCents: toNumber(r.debit),
    creditCents: toNumber(r.credit),
    ...(params.includeDrafts && { hasDrafts: r.hasDrafts === true }),
  }))
}

export interface MonthlyAccountTotalsCents extends AccountTotalsCents {
  /** Calendar month of the entries, `yyyy-mm`. */
  month: string
}

/**
 * The totals of sumAccountTotals split by calendar month of the entry date
 * (budget against the books, lib/budgets). Dates are stored at midnight UTC
 * in a timestamp without time zone, so the month read by `to_char` is the
 * calendar day's month whatever the session timezone. The months of an
 * account add up to its sumAccountTotals row.
 */
export async function sumAccountTotalsByMonth(params: ValidatedLinesFilter, db: Db = prisma): Promise<MonthlyAccountTotalsCents[]> {
  // With a tag: its share of each line (budget of a tag, lib/budgets)
  const amount = lineAmountsSql(params.companyId, params.analyticTag)
  const rows = await db.$queryRaw<Array<{ accountId: string; month: string; debit: bigint | null; credit: bigint | null }>>`
    SELECT l."accountId" AS "accountId",
           to_char(e."date", 'YYYY-MM') AS month,
           SUM(${amount.debit} * 100)::bigint AS debit,
           SUM(${amount.credit} * 100)::bigint AS credit
    ${validatedLines(params)}
    GROUP BY 1, 2
  `
  return rows.map((r) => ({ accountId: r.accountId, month: r.month, debitCents: toNumber(r.debit), creditCents: toNumber(r.credit) }))
}

export interface LedgerTotalsCents {
  accountId: string
  /** Opening balance (debit - credit): journal AN and entries before the period. */
  openingCents: number
  /** Movements of the period (journal AN excluded). */
  debitCents: number
  creditCents: number
  /** Only with includeDrafts: a draft entry dated up to the end of the period has a line on the account. */
  hasDrafts?: boolean
}

/**
 * Only the share of the lines a tag of an axis received (#197): lines
 * without that tag are left out. With `tagId` UNTAGGED, what no tag of the
 * axis received: the "Sans étiquette" row of the analytic report.
 */
export interface AnalyticTagFilter {
  axisId: string
  tagId: string
}

/** `tagId` of the filter on what no tag of the axis received (not a tag id: those are cuids). */
export const UNTAGGED = 'none'

/**
 * The amounts of a line, or of its share for a tag: the share is signed like
 * the line (debit minus credit), so its positive part is a debit and its
 * negative part a credit. Without a filter, the line as it is.
 *
 * Untagged on an axis: the class 6 and 7 lines (the only ones the analytic
 * report splits) minus what the tags of the axis received, when something
 * is left, closing entries excluded like the report (`j` is the journal of
 * the entry, joined before). A line is split whole or not at all, so this
 * is the lines of the axis's "Sans étiquette" row, at their full amount.
 */
export function lineAmountsSql(companyId: string, tag?: AnalyticTagFilter) {
  if (!tag) return { join: Prisma.empty, debit: Prisma.sql`l."debit"`, credit: Prisma.sql`l."credit"` }
  if (tag.tagId === UNTAGGED) {
    const rest = Prisma.sql`(l."debit" - l."credit" - al."allocated")`
    return {
      join: Prisma.sql`JOIN "accounts" al_acc ON al_acc."id" = l."accountId" AND (al_acc."code" LIKE '6%' OR al_acc."code" LIKE '7%') AND j."code" <> ${CLOSING_JOURNAL.code}
        JOIN LATERAL (
          SELECT COALESCE(SUM(x."amount"), 0) AS "allocated"
          FROM "entry_line_allocations" x
          WHERE x."entryLineId" = l."id" AND x."companyId" = ${companyId} AND x."axisId" = ${tag.axisId}
        ) al ON (l."debit" - l."credit") <> al."allocated"`,
      debit: Prisma.sql`GREATEST(${rest}, 0)`,
      credit: Prisma.sql`GREATEST(-${rest}, 0)`,
    }
  }
  return {
    join: Prisma.sql`JOIN "entry_line_allocations" al ON al."entryLineId" = l."id" AND al."companyId" = ${companyId} AND al."axisId" = ${tag.axisId} AND al."tagId" = ${tag.tagId}`,
    debit: Prisma.sql`GREATEST(al."amount", 0)`,
    credit: Prisma.sql`GREATEST(-al."amount", 0)`,
  }
}

/**
 * Opening balance and period movements per account of the fiscal year, for
 * the period [periodStart, periodEnd]: what the trial balance needs, in one
 * aggregate. Accounts with at least one validated line up to periodEnd are
 * present (as in the line by line ledger), even when their totals are zero.
 */
export async function sumLedgerTotals(
  params: { companyId: string; fiscalYearId: string; periodStart: Date; periodEnd: Date; analyticTag?: AnalyticTagFilter; includeDrafts?: boolean },
  db: Db = prisma,
): Promise<LedgerTotalsCents[]> {
  const { companyId, fiscalYearId, periodStart, periodEnd } = params
  const amount = lineAmountsSql(companyId, params.analyticTag)
  const opening = Prisma.sql`(j."code" = ${OPENING_JOURNAL.code} OR e."date" < ${sqlTimestamp(periodStart)})`
  const rows = await db.$queryRaw<Array<{ accountId: string; opening: bigint | null; debit: bigint | null; credit: bigint | null; hasDrafts?: boolean | null }>>`
    SELECT l."accountId" AS "accountId",
           SUM(CASE WHEN ${opening} THEN (${amount.debit} - ${amount.credit}) * 100 ELSE 0 END)::bigint AS opening,
           SUM(CASE WHEN ${opening} THEN 0 ELSE ${amount.debit} * 100 END)::bigint AS debit,
           SUM(CASE WHEN ${opening} THEN 0 ELSE ${amount.credit} * 100 END)::bigint AS credit
           ${draftFlagSql(params.includeDrafts)}
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "journals" j ON j."id" = e."journalId"
    ${amount.join}
    WHERE l."accountFiscalYearId" = ${fiscalYearId}
      AND e."companyId" = ${companyId}
      AND e."fiscalYearId" = ${fiscalYearId}
      AND ${entryStatusSql(params.includeDrafts)}
      AND e."date" <= ${sqlTimestamp(periodEnd)}
    GROUP BY l."accountId"
  `
  return rows.map((r) => ({
    accountId: r.accountId,
    openingCents: toNumber(r.opening),
    debitCents: toNumber(r.debit),
    creditCents: toNumber(r.credit),
    ...(params.includeDrafts && { hasDrafts: r.hasDrafts === true }),
  }))
}
