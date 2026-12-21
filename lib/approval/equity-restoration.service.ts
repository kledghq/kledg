/**
 * At the close by which the equity had to be restored after the accounts of
 * an earlier exercice showed it below half the capital (equity.ts, C. com.
 * L225-248 by L227-1, L223-42): the earlier approved exercice whose
 * restoration deadline falls in this exercice, and whether the equity of
 * this one is back to half the capital. Read by the approval of the
 * accounts of this exercice.
 */

import { prisma } from '@/lib/prisma'
import { ValidationError } from '@/lib/accounting/errors'
import { calendarDayOf } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { loadYearBalances } from '@/lib/accounting/fiscal-year-closure/ledger'
import { CLOSING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { approvalFormOf, equityBelowHalfCapital, equityFromBalances, equityRestoration, type EquityRestoration } from './equity'

const safeguardOf = (details: unknown) => Boolean(details && typeof details === 'object' && !Array.isArray(details) && (details as Record<string, unknown>).safeguardProceedings === true)

export async function loadEquityRestoration(
  companyId: string,
  fiscalYear: { id: string; startDate: string; endDate: string },
  current: { equityCents: number; capitalCents: number | null },
): Promise<EquityRestoration | null> {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true, shareCapital: true } })
  const form = approvalFormOf(company?.legalType ?? null)
  if (!form || form === 'SCI' || current.capitalCents === null || current.capitalCents <= 0) return null
  const [years, approvals] = await Promise.all([
    prisma.fiscalYear.findMany({ where: { companyId }, orderBy: { startDate: 'asc' }, take: 100, select: { id: true, year: true, startDate: true, endDate: true } }),
    prisma.accountsApproval.findMany({ where: { companyId, approvedOn: { not: null } }, take: 100, select: { fiscalYearId: true, approvedOn: true, details: true } }),
  ])
  const spans = years.map((y) => ({ startDate: calendarDayOf(y.startDate) as string, endDate: calendarDayOf(y.endDate) as string }))
  const recorded = company?.shareCapital ? parseCents(company.shareCapital.toString()) : null
  // The earlier exercices, closest first: those whose deadline falls in this exercice
  const earlier = years.filter((y) => (calendarDayOf(y.endDate) as string) < fiscalYear.startDate).reverse()
  for (const fy of earlier.slice(0, 4)) {
    const approval = approvals.find((a) => a.fiscalYearId === fy.id)
    if (!approval?.approvedOn) continue
    const rows = await loadYearBalances(prisma, companyId, fy.id, { excludeJournalCodes: [CLOSING_JOURNAL.code] })
    const endDate = calendarDayOf(fy.endDate) as string
    let read: { equityCents: number; capitalCents: number }
    try {
      read = equityFromBalances(rows, endDate)
    } catch (error) {
      // A year before the balance sheet model Kledg holds (ValidationError): not read, the approval page still loads
      if (error instanceof ValidationError) continue
      throw error
    }
    const { equityCents, capitalCents } = read
    const alert = equityBelowHalfCapital({
      form,
      capitalCents: recorded ?? (capitalCents > 0 ? capitalCents : null),
      equityCents,
      fiscalYear: { startDate: calendarDayOf(fy.startDate) as string, endDate },
      approvedOn: calendarDayOf(approval.approvedOn) as string,
      followingYears: spans,
      inSafeguardOrReceivership: safeguardOf(approval.details),
    })
    if (!alert || alert.restoreBy < fiscalYear.startDate || alert.restoreBy > fiscalYear.endDate) continue
    return equityRestoration({ form, notedYear: fy.year, restoreBy: alert.restoreBy, capitalCents: current.capitalCents, equityCents: current.equityCents, reductionVersion: alert.capitalReduction !== null })
  }
  return null
}
