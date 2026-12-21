/**
 * The agreements with the président or the associé unique the books reveal
 * over an exercice (agreements.ts, C. com. L227-10, L227-11, L227-12): the
 * current account of the associé (455) and its interest (6615), the
 * purchases from a supplier named as one of them, against the mentions of
 * the register of decisions. Read by the approval of the accounts, the
 * registers page and the assistant.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { calendarDayOf } from '@/lib/utils/date'
import { toCents } from '@/lib/utils/money'
import { holdingsAt } from './share-ledger'
import { isSoleAssociate, loadRegisterData } from './register-data'
import { namesMatch, reviewAgreements, type AgreementsReview, type RelatedParty } from './agreements'

const MAX_LINES = 10_000
const MAX_PURCHASES = 5_000

export async function loadAgreementsReview(companyId: string, fiscalYearId: string, options: { now?: Date } = {}): Promise<AgreementsReview & { fiscalYear: { id: string; year: number; startDate: string; endDate: string } }> {
  const today = todayParis(options.now)
  const fy = await prisma.fiscalYear.findFirst({ where: { id: fiscalYearId, companyId }, select: { id: true, year: true, startDate: true, endDate: true } })
  if (!fy) throw new NotFoundError('Exercice comptable introuvable')
  const fiscalYear = { startDate: calendarDayOf(fy.startDate) as string, endDate: calendarDayOf(fy.endDate) as string }
  const asOf = fiscalYear.endDate < today ? fiscalYear.endDate : today
  const data = await loadRegisterData(prisma, companyId, today)
  const parties: RelatedParty[] = []
  const president = data.boInput.representatives.filter((r) => r.from <= asOf && (r.to === null || r.to >= asOf)).at(-1)
  if (president) parties.push({ name: president.person.name, role: 'president', naturalPerson: !president.legalPerson })
  const holdings = holdingsAt(data.movements, asOf)
  const holders = data.movements.length > 0 ? data.holders.filter((h) => (holdings.get(h.id)?.shares ?? 0) > 0) : data.holders.filter((h) => h.sharePercentHundredths > 0 || (h.numberOfShares ?? 0) > 0)
  const sole = isSoleAssociate(data, asOf)
  if (sole && holders[0]) parties.push({ name: holders[0].name, role: 'sole-associate', naturalPerson: holders[0].kind === 'natural' })
  const range = { gte: fy.startDate, lte: fy.endDate }
  const [lines, purchases] = await Promise.all([
    prisma.entryLine.findMany({
      where: { accountingEntry: { companyId, date: range }, OR: [{ account: { code: { startsWith: '455' } } }, { account: { code: { startsWith: '6615' } } }] },
      select: { debit: true, credit: true, account: { select: { code: true } }, accountingEntry: { select: { date: true } } },
      take: MAX_LINES,
    }),
    prisma.invoice.findMany({
      where: { companyId, direction: 'PURCHASE', entryId: { not: null }, typeCode: { not: '381' }, issueDate: range },
      select: { issueDate: true, totalInclTax: true, tiers: { select: { name: true } } },
      take: MAX_PURCHASES,
    }),
  ])
  const review = reviewAgreements({
    soleAssociate: sole,
    fiscalYear,
    parties,
    lines: lines.map((l) => ({ date: calendarDayOf(l.accountingEntry.date) as string, accountCode: l.account.code, debitCents: toCents(l.debit) ?? 0, creditCents: toCents(l.credit) ?? 0 })),
    purchases: purchases
      .filter((p) => parties.some((party) => namesMatch(p.tiers.name, party.name)))
      .map((p) => ({ tiersName: p.tiers.name, date: calendarDayOf(p.issueDate) as string, totalInclTaxCents: toCents(p.totalInclTax) ?? 0 })),
    decisions: data.decisions
      .filter((d) => d.kind === 'regulated-agreement')
      .map((d) => ({ number: d.number, decidedOn: d.decidedOn, counterparty: String(d.details.counterparty ?? ''), description: String(d.details.description ?? '') })),
  })
  return { ...review, fiscalYear: { id: fy.id, year: fy.year, ...fiscalYear } }
}
