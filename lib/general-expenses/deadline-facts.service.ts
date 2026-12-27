/**
 * The facts the deadlines need of the relevé des frais généraux (2067-SD)
 * and of the declaration of fees (DAS2), in a few grouped queries for every
 * exercice and year of the company (lib/deadlines/load-deadlines.service.ts
 * loads them with the rest of its context): no per-year loop of the page
 * services.
 *
 * - 2067: the status of each exercice from the same rules as the page
 *   (rules.ts), with the payslips grouped by employee and month, the
 *   balances of the category accounts by exercice (closing entries left
 *   out) and the amounts entered.
 * - DAS2: the calendar years where a supplier was billed, on the fee
 *   accounts, more than the threshold of the year. Billed, not paid: an
 *   approximation enough to show the deadline; the page counts the payments.
 */

import * as Cgi_240 from '@kledg/law/Cgi_240'
import { integer, money } from '@kledg/law/valeurs'
import { prisma } from '@/lib/prisma'
import { CLOSING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { calendarDayOf } from '@/lib/utils/date'
import { feesAccounts } from '@/lib/fees-return/law-missing'
import { generalExpensesAccounts } from './law-missing'
import { generalExpensesStatement, type PaidPerson, type StatementStatus } from './rules'
import { parseInputs } from './schemas'

const day = (value: Date) => calendarDayOf(value) as string
const MAX_ROWS = 20_000

interface FiscalYearRow {
  id: string
  startDate: Date
  endDate: Date
}

/** Status of the relevé of each exercice, by fiscal year id. */
export async function loadGeneralExpensesStatuses(companyId: string, fiscalYears: FiscalYearRow[], asOf: string): Promise<Record<string, StatementStatus>> {
  if (fiscalYears.length === 0) return {}
  const roots = generalExpensesAccounts(asOf)
  const like = (category: string) => roots.find((r) => r.category === category)?.roots.map((r) => `${r.number}%`) ?? []
  const pay = like('pay')
  const travel = like('travel')
  const gifts = like('gifts')
  const reception = like('reception')
  const all = [...pay, ...travel, ...gifts, ...reception]
  const [payslips, periods, balances, inputs] = await Promise.all([
    prisma.$queryRaw<Array<{ month: Date; employeeId: string; gross: bigint; bik: bigint }>>`
      SELECT p."month", s."employeeId", round(sum(s."gross") * 100)::bigint AS gross, round(sum(s."benefitsInKind") * 100)::bigint AS bik
      FROM "payslips" s JOIN "payroll_periods" p ON p."id" = s."payrollPeriodId"
      WHERE s."companyId" = ${companyId} AND p."companyId" = ${companyId}
      GROUP BY 1, 2
      LIMIT ${MAX_ROWS}
    `,
    prisma.payrollPeriod.findMany({ where: { companyId }, take: MAX_ROWS, select: { month: true, headcount: true } }),
    all.length
      ? prisma.$queryRaw<Array<{ fiscalYearId: string; code: string; cents: bigint }>>`
          SELECT e."fiscalYearId", a."code", round(sum(l."debit" - l."credit") * 100)::bigint AS cents
          FROM "entry_lines" l
          JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
          JOIN "accounts" a ON a."id" = l."accountId"
          JOIN "journals" j ON j."id" = e."journalId"
          WHERE e."companyId" = ${companyId} AND e."status" = 'validated' AND j."code" <> ${CLOSING_JOURNAL.code} AND a."code" LIKE ANY (${all})
          GROUP BY 1, 2
          LIMIT ${MAX_ROWS}
        `
      : Promise.resolve([]),
    prisma.generalExpensesStatement.findMany({ where: { companyId }, take: MAX_ROWS, select: { fiscalYearId: true, inputs: true } }),
  ])
  const startsWithAny = (code: string, patterns: string[]) => patterns.some((p) => code.startsWith(p.slice(0, -1)))
  const out: Record<string, StatementStatus> = {}
  for (const fy of fiscalYears) {
    const start = day(fy.startDate)
    const end = day(fy.endDate)
    const inFy = (d: Date) => day(d) >= start && day(d) <= end
    const persons = new Map<string, PaidPerson>()
    for (const p of payslips) {
      if (!inFy(p.month)) continue
      const person = persons.get(p.employeeId) ?? { id: p.employeeId, name: '', jobTitle: null, directPayCents: 0, benefitsInKindCents: 0 }
      person.directPayCents += Number(p.gross) - Number(p.bik)
      person.benefitsInKindCents += Number(p.bik)
      persons.set(p.employeeId, person)
    }
    const sum = (patterns: string[]) => balances.filter((b) => b.fiscalYearId === fy.id && startsWithAny(b.code, patterns)).reduce((s, b) => s + Number(b.cents), 0)
    const headcounts = periods.filter((p) => inFy(p.month)).map((p) => p.headcount)
    out[fy.id] = generalExpensesStatement({
      closing: end,
      employees: Math.max(persons.size, ...headcounts),
      persons: [...persons.values()],
      booksPayCents: sum(pay),
      books: { travelCents: Math.max(0, sum(travel)), giftsCents: Math.max(0, sum(gifts)), receptionCents: Math.max(0, sum(reception)) },
      inputs: parseInputs(inputs.find((i) => i.fiscalYearId === fy.id)?.inputs),
    }).status
  }
  return out
}

/** Calendar years in which a supplier was billed more than the DAS2 threshold on the fee accounts. */
export async function loadFeesReturnYears(companyId: string, asOf: string): Promise<number[]> {
  const patterns = feesAccounts(asOf).map((a) => `${a.number}%`)
  const rows = await prisma.$queryRaw<Array<{ year: number; aux: string; cents: bigint }>>`
    SELECT extract(year FROM e."date")::int AS year, s."auxiliaryAccountNumber" AS aux, round(sum(l."debit" - l."credit") * 100)::bigint AS cents
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    JOIN LATERAL (
      SELECT DISTINCT sl."auxiliaryAccountNumber" FROM "entry_lines" sl JOIN "accounts" sa ON sa."id" = sl."accountId"
      WHERE sl."accountingEntryId" = e."id" AND sa."code" LIKE '401%' AND sl."auxiliaryAccountNumber" IS NOT NULL
      LIMIT 1
    ) s ON true
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated' AND a."code" LIKE ANY (${patterns})
    GROUP BY 1, 2
    LIMIT ${MAX_ROWS}
  `
  const years = new Set<number>()
  for (const r of rows) {
    const law = Cgi_240.seuilDoctrinal({ anneeDeVersementIn: integer(r.year, 'year'), sommesVerseesIn: money(Number(r.cents), 'paidCents') })
    if (law.aDeclarer) years.add(r.year)
  }
  return [...years].sort()
}
