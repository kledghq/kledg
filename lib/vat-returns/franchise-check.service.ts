/**
 * The check of the franchise en base ceilings for one company
 * (lib/vat-returns/franchise.ts): only for a company under the franchise
 * today (its VAT regime, lib/companies/vat-regime-on.ts). Reads the class 70
 * turnover of the previous and the current calendar year from the validated
 * entries, by day, in one bounded query (two years of days at most), and
 * takes off it the operations CGI art. 293 D, I (CIBS art. L233-14 and
 * L233-15 from 2027) leaves out, as far as the validated sales invoices
 * tell them: exempt lines (InvoiceLine.vatExemption) and sales taxed in
 * another member state (Invoice.vatCountry). Shown on the VAT returns page
 * and the Échéances page; never changes the regime.
 *
 * Every query is scoped by the company.
 */

import { prisma } from '@/lib/prisma'
import { todayParis } from '@/lib/accounting/entry-date'
import { calendarDayOf } from '@/lib/utils/date'
import { vatRegimeOn } from '@/lib/companies/vat-regime-on'
import { parseDeadlineSettings } from '@/lib/deadlines/settings'
import { checkFranchiseCeilings, franchiseTurnover, type FranchiseCheck } from './franchise'

export async function loadFranchiseCheck(companyId: string, now?: Date): Promise<FranchiseCheck | null> {
  const today = todayParis(now)
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { vatRegime: true, foundationDate: true, deadlineSettings: true } })
  if (!company) return null
  if (!(await vatRegimeOn(companyId, today, { fallback: company.vatRegime })).franchise) return null
  const year = Number(today.slice(0, 4))
  const rows = await prisma.$queryRaw<Array<{ day: Date; total: bigint | null; services: bigint | null }>>`
    SELECT e."date" AS day,
      round(sum(l."credit" - l."debit") * 100)::bigint AS total,
      round(sum(l."credit" - l."debit") FILTER (WHERE a."code" LIKE '704%' OR a."code" LIKE '705%' OR a."code" LIKE '706%') * 100)::bigint AS services
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated' AND a."code" LIKE '70%'
      AND e."date" >= ${new Date(`${year - 1}-01-01T00:00:00.000Z`)} AND e."date" <= ${new Date(`${today}T00:00:00.000Z`)}
    GROUP BY 1
  `
  // Left out of the French ceilings: exempt lines and sales located in another member state, on the class 70
  // accounts of validated sales invoices in euros, at the date of their entry; a credit note (381) comes back in.
  const leftOut = await prisma.$queryRaw<Array<{ day: Date; total: bigint | null; services: bigint | null }>>`
    SELECT e."date" AS day,
      round(sum(il."totalExclTax" * (CASE WHEN i."typeCode" = '381' THEN -1 ELSE 1 END)) * 100)::bigint AS total,
      round(sum(il."totalExclTax" * (CASE WHEN i."typeCode" = '381' THEN -1 ELSE 1 END))
        FILTER (WHERE il."accountCode" LIKE '704%' OR il."accountCode" LIKE '705%' OR il."accountCode" LIKE '706%') * 100)::bigint AS services
    FROM "invoice_lines" il
    JOIN "invoices" i ON i."id" = il."invoiceId"
    JOIN "accounting_entries" e ON e."id" = i."entryId"
    WHERE i."companyId" = ${companyId} AND e."companyId" = ${companyId} AND i."direction" = 'SALE' AND i."currency" = 'EUR'
      AND e."status" = 'validated' AND il."accountCode" LIKE '70%'
      AND (il."vatExemption" IS NOT NULL OR i."vatCountry" IS NOT NULL)
      AND e."date" >= ${new Date(`${year - 1}-01-01T00:00:00.000Z`)} AND e."date" <= ${new Date(`${today}T00:00:00.000Z`)}
    GROUP BY 1
  `
  const toDay = (r: { day: Date; total: bigint | null; services: bigint | null }) => ({ day: calendarDayOf(r.day) as string, totalCents: Number(r.total ?? 0), servicesCents: Number(r.services ?? 0) })
  const days = franchiseTurnover(rows.map(toDay), leftOut.map(toDay))
  const previous = days.filter((d) => d.day < `${year}-01-01`)
  return checkFranchiseCeilings({
    asOf: today,
    activity: parseDeadlineSettings(company.deadlineSettings).vatFranchiseActivity,
    activityStart: company.foundationDate ? (calendarDayOf(company.foundationDate) as string) : null,
    previousYear: {
      totalCents: previous.reduce((s, d) => s + d.totalCents, 0),
      servicesCents: previous.reduce((s, d) => s + d.servicesCents, 0),
    },
    currentYear: days.filter((d) => d.day >= `${year}-01-01`),
  })
}
