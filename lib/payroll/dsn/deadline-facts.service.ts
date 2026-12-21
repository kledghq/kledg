/**
 * The months of pay whose DSN mensuelle Kledg tracks, for the deadlines
 * calendar (lib/deadlines/engine.ts, dsnDeadlines): each month computed in
 * Kledg, with the day its DSN was exported (an export is not a filing: the
 * deadline is settled only once the filing on net-entreprises.fr is
 * recorded in the declarations tracker, lib/declarations), and each month from the last one
 * computed or imported to `today`'s month during which a contract runs and
 * that is not computed yet. A month imported from a DSN was declared
 * already. The headcount sets the 5th or the 15th (CSS art. R243-6): the one
 * recorded on the month, else on the last month computed in Kledg, else the
 * number of contracts of the month.
 */
import { prisma } from '@/lib/prisma'
import { parisDayOf } from '@/lib/accounting/entry-date'
import { calendarDayOf, isoDateToUtc, lastDayOfMonth } from '@/lib/utils/date'
import { FIRST_PAYROLL_MONTH } from '../compute-payslip'
import { listDsnEvents } from './dsn-events.service'

export interface DsnMonthFact {
  month: string
  headcount: number
  paymentDate: string | null
  /** Computed in Kledg (its DSN is to export); false: not computed yet. */
  computed: boolean
  /** Day the DSN file was last exported (not a test file), yyyy-mm-dd; null: not exported. Filing it is a separate step. */
  exportedOn: string | null
}

const MAX_MONTHS = 36

const monthOf = (d: Date) => (calendarDayOf(d) as string).slice(0, 7)
function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

export async function loadDsnMonths(companyId: string, today: string): Promise<DsnMonthFact[]> {
  const [periods, contracts] = await Promise.all([
    prisma.payrollPeriod.findMany({
      where: { companyId },
      select: { month: true, source: true, headcount: true, paymentDate: true, dsnExportedAt: true },
      orderBy: { month: 'desc' },
      take: MAX_MONTHS,
    }),
    prisma.employmentContract.findMany({ where: { companyId }, select: { startDate: true, endDate: true }, take: 500 }),
  ])
  const out: DsnMonthFact[] = periods
    .filter((p) => p.source !== 'dsn')
    .map((p) => ({ month: monthOf(p.month), headcount: p.headcount, paymentDate: calendarDayOf(p.paymentDate), computed: true, exportedOn: p.dsnExportedAt ? parisDayOf(p.dsnExportedAt) : null }))
  const lastKledg = periods.find((p) => p.source !== 'dsn')
  const todayMonth = today.slice(0, 7)
  let month = periods[0] ? nextMonth(monthOf(periods[0].month)) : FIRST_PAYROLL_MONTH
  if (month < FIRST_PAYROLL_MONTH) month = FIRST_PAYROLL_MONTH
  for (let guard = 0; month <= todayMonth && guard < MAX_MONTHS; guard++, month = nextMonth(month)) {
    const [y, m] = month.split('-').map(Number)
    const first = isoDateToUtc(`${month}-01`)
    const last = isoDateToUtc(`${month}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}`)
    const running = contracts.filter((c) => c.startDate <= last && (c.endDate === null || c.endDate >= first)).length
    if (running === 0) continue
    out.push({ month, headcount: lastKledg?.headcount ?? running, paymentDate: null, computed: false, exportedOn: null })
  }
  return out
}

export interface DsnEventFact {
  key: string
  label: string
  deadline: string
  shortDeadline: boolean
  /** Day the signalement was last exported (yyyy-mm-dd); null: not exported. Filing it is a separate step. */
  exportedOn: string | null
}

/**
 * The signalements d'évènement Kledg tracks, for the deadlines calendar (lib/deadlines/engine.ts,
 * dsnEventDeadlines): each work stoppage, early return and end of contract with a deadline, with the day its
 * signalement was exported, if it was (a cancelled signalement of an end counts as not exported). An export is
 * not a filing: the deadline is settled only once the filing on net-entreprises.fr is recorded in the declarations
 * tracker (lib/declarations), as for the DSN mensuelle.
 */
export async function loadDsnEventDeadlines(companyId: string): Promise<DsnEventFact[]> {
  const { stoppages, contractEnds } = await listDsnEvents(companyId)
  const out: DsnEventFact[] = []
  for (const s of stoppages) {
    if (s.stoppageDeadline) out.push({ key: `stoppage:${s.id}`, label: `Signalement de l’arrêt de ${s.employeeName}`, deadline: s.stoppageDeadline.deadline, shortDeadline: s.stoppageDeadline.shortDeadline, exportedOn: s.stoppageSignal?.createdOn ?? null })
    if (s.earlyReturn && s.returnDeadline) out.push({ key: `return:${s.id}`, label: `Signalement de la reprise de ${s.employeeName}`, deadline: s.returnDeadline.deadline, shortDeadline: s.returnDeadline.shortDeadline, exportedOn: s.returnSignal?.createdOn ?? null })
  }
  for (const c of contractEnds) {
    if (c.deadline) out.push({ key: `end:${c.contractId}`, label: `Signalement de la fin du contrat de ${c.employeeName}`, deadline: c.deadline.deadline, shortDeadline: c.deadline.shortDeadline, exportedOn: c.signal && c.signal.type !== 'cancel' ? c.signal.createdOn : null })
  }
  return out
}
