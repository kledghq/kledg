/**
 * The dated international returns of each exercice whose facts are typed on
 * the IS page (international.ts internationalDeadlines): the 2257-SD and the
 * 2083-SD. The turnover (accounts 70, credit balance) and the gross assets
 * (classes 2 to 5 debit balances, depreciation and impairment left out) are
 * read from the validated entries of the exercice, closing entries left out,
 * in one grouped query (lib/deadlines/load-deadlines.service.ts calls it).
 */

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { CLOSING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { calendarDayOf } from '@/lib/utils/date'
import { grossAssetsCents, internationalDeadlines, parseInternationalFacts, type InternationalDeadline } from './international'

const day = (value: Date) => calendarDayOf(value) as string
/** Exercices read at most. */
const MAX_RETURNS = 50
const MAX_ROWS = 20_000

export async function loadInternationalDeadlines(companyId: string): Promise<InternationalDeadline[]> {
  const returns = await prisma.corporateTaxReturn.findMany({
    where: { companyId, NOT: { international: { equals: {} } } },
    take: MAX_RETURNS,
    select: { fiscalYearId: true, international: true, fiscalYear: { select: { startDate: true, endDate: true } } },
  })
  const typed = returns.map((r) => ({ ...r, facts: parseInternationalFacts(r.international) })).filter((r) => Object.keys(r.facts).length > 0)
  if (typed.length === 0) return []
  const ids = typed.map((r) => r.fiscalYearId)
  const balances = await prisma.$queryRaw<Array<{ fiscalYearId: string; code: string; debit: bigint; credit: bigint }>>`
    SELECT e."fiscalYearId", a."code", round(sum(l."debit") * 100)::bigint AS debit, round(sum(l."credit") * 100)::bigint AS credit
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    JOIN "journals" j ON j."id" = e."journalId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated' AND j."code" <> ${CLOSING_JOURNAL.code}
      AND e."fiscalYearId" IN (${Prisma.join(ids)}) AND a."code" ~ '^[2-57]'
    GROUP BY 1, 2
    LIMIT ${MAX_ROWS}
  `
  return typed.flatMap((r) => {
    const accounts = balances.filter((b) => b.fiscalYearId === r.fiscalYearId).map((b) => ({ code: b.code, debitCents: Number(b.debit), creditCents: Number(b.credit) }))
    const turnoverCents = accounts.filter((a) => a.code.startsWith('70')).reduce((sum, a) => sum + a.creditCents - a.debitCents, 0)
    return internationalDeadlines(r.facts, { startDate: day(r.fiscalYear.startDate), closingDate: day(r.fiscalYear.endDate), turnoverCents, grossAssetsCents: grossAssetsCents(accounts) })
  })
}
