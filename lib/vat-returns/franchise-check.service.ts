/**
 * The check of the franchise en base ceilings for one company
 * (lib/vat-returns/franchise.ts): only for a company under the franchise
 * today (its VAT regime, lib/companies/vat-regime-on.ts). Reads the class 70
 * turnover of the two previous calendar years and of the current one from
 * the validated entries, by day, in one bounded query (three years of days
 * at most; the year before last decides the higher ceilings of CGI art. 293
 * B, I before 2025), and
 * takes off it the operations CGI art. 293 D, I (CIBS art. L233-14 and
 * L233-15 from 2027) leaves out, as far as the validated sales invoices
 * tell them: exempt lines (InvoiceLine.vatExemption) and sales taxed in
 * another member state (Invoice.vatCountry); and the class 70 accounts the
 * company marked "excluded" on the deduction coefficient page, invoiced or
 * not (franchise.ts, withoutExcludedAccounts). Shown on the VAT returns page
 * and the Échéances page; never changes the regime.
 *
 * Every query is scoped by the company.
 */

import { prisma } from '@/lib/prisma'
import { todayParis } from '@/lib/accounting/entry-date'
import { calendarDayOf } from '@/lib/utils/date'
import { vatRegimeOn } from '@/lib/companies/vat-regime-on'
import { parseDeadlineSettings } from '@/lib/deadlines/settings'
import { checkFranchiseCeilings, franchiseTurnover, withoutExcludedAccounts, type FranchiseCheck } from './franchise'

/** Class 70 amounts of one account on one day, as the queries below group them. */
interface Row {
  day: Date
  account: string
  total: bigint | null
}

/** A row left out of the French ceilings: `elsewhere` for a sale located in another member state. */
interface LeftOutRow extends Row {
  elsewhere: boolean
}

export async function loadFranchiseCheck(companyId: string, now?: Date): Promise<FranchiseCheck | null> {
  const today = todayParis(now)
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { vatRegime: true, foundationDate: true, deadlineSettings: true } })
  if (!company) return null
  if (!(await vatRegimeOn(companyId, today, { fallback: company.vatRegime })).franchise) return null
  const year = Number(today.slice(0, 4))
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT e."date" AS day, a."code" AS account,
      round(sum(l."credit" - l."debit") * 100)::bigint AS total
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated' AND a."code" LIKE '70%'
      AND e."date" >= ${new Date(`${year - 2}-01-01T00:00:00.000Z`)} AND e."date" <= ${new Date(`${today}T00:00:00.000Z`)}
    GROUP BY 1, 2
  `
  // Left out of the French ceilings: exempt lines and sales located in another member state, on the class 70
  // accounts of validated sales invoices in euros, at the date of their entry; a credit note (381) comes back in.
  const leftOut = await prisma.$queryRaw<LeftOutRow[]>`
    SELECT e."date" AS day, il."accountCode" AS account, (i."vatCountry" IS NOT NULL) AS elsewhere,
      round(sum(il."totalExclTax" * (CASE WHEN i."typeCode" = '381' THEN -1 ELSE 1 END)) * 100)::bigint AS total
    FROM "invoice_lines" il
    JOIN "invoices" i ON i."id" = il."invoiceId"
    JOIN "accounting_entries" e ON e."id" = i."entryId"
    WHERE i."companyId" = ${companyId} AND e."companyId" = ${companyId} AND i."direction" = 'SALE' AND i."currency" = 'EUR'
      AND e."status" = 'validated' AND il."accountCode" LIKE '70%'
      AND (il."vatExemption" IS NOT NULL OR i."vatCountry" IS NOT NULL)
      AND e."date" >= ${new Date(`${year - 2}-01-01T00:00:00.000Z`)} AND e."date" <= ${new Date(`${today}T00:00:00.000Z`)}
    GROUP BY 1, 2, 3
  `
  // The accounts marked "excluded" on the deduction coefficient page: the only marker of a sale booked without an invoice
  const settings = await prisma.revenueAccountSetting.findMany({ where: { companyId, vatTreatment: { not: null } }, select: { accountCode: true, vatTreatment: true } })
  const toRow = (r: Row) => ({ day: calendarDayOf(r.day) as string, accountCode: r.account, totalCents: Number(r.total ?? 0) })
  const days = franchiseTurnover(
    withoutExcludedAccounts(rows.map(toRow), settings),
    withoutExcludedAccounts(leftOut.map(toRow), settings),
    withoutExcludedAccounts(leftOut.filter((r) => r.elsewhere).map(toRow), settings),
  )
  const previous = days.filter((d) => d.day >= `${year - 1}-01-01` && d.day < `${year}-01-01`)
  const beforeLast = days.filter((d) => d.day < `${year - 1}-01-01`)
  return checkFranchiseCeilings({
    asOf: today,
    activity: parseDeadlineSettings(company.deadlineSettings).vatFranchiseActivity,
    activityStart: company.foundationDate ? (calendarDayOf(company.foundationDate) as string) : null,
    previousYear: {
      totalCents: previous.reduce((s, d) => s + d.totalCents, 0),
      servicesCents: previous.reduce((s, d) => s + d.servicesCents, 0),
    },
    yearBeforeLast: {
      totalCents: beforeLast.reduce((s, d) => s + d.totalCents, 0),
      servicesCents: beforeLast.reduce((s, d) => s + d.servicesCents, 0),
    },
    currentYear: days.filter((d) => d.day >= `${year}-01-01`),
  })
}

/**
 * The day the franchise en base ended, when a ceiling was exceeded on or
 * before `day` (yyyy-mm-dd) while the regime still says franchise: the
 * check of the ceilings run as of that day (loadFranchiseCheck,
 * `franchiseEligibility` of @kledg/law). From that day the operations bear
 * VAT (CGI art. 293 B, II; CIBS art. L233-3 from 2027), even before the user
 * records the new regime. Null: the franchise holds on `day`, or the company
 * is not under it. The sale that passes the ceiling counts once booked.
 */
export async function franchiseEndedOn(companyId: string, day: string): Promise<string | null> {
  const check = await loadFranchiseCheck(companyId, new Date(`${day}T12:00:00.000Z`))
  return check?.endsOn && check.endsOn <= day ? check.endsOn : null
}
