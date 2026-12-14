/**
 * The months of pay whose DSN mensuelle is still to send, for the deadlines
 * calendar (lib/deadlines/engine.ts, dsnDeadlines): each month computed in
 * Kledg whose DSN is not exported yet, and each month from the last one
 * computed or imported to `today`'s month during which a contract runs and
 * that is not computed yet. A month imported from a DSN was declared
 * already. The headcount sets the 5th or the 15th (CSS art. R243-6): the one
 * recorded on the month, else on the last month computed in Kledg, else the
 * number of contracts of the month.
 */
import { prisma } from '@/lib/prisma'
import { calendarDayOf, isoDateToUtc, lastDayOfMonth } from '@/lib/utils/date'
import { FIRST_PAYROLL_MONTH } from '../compute-payslip'

export interface DsnMonthFact {
  month: string
  headcount: number
  paymentDate: string | null
  /** Computed in Kledg (its DSN is to export); false: not computed yet. */
  computed: boolean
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
    .filter((p) => p.source !== 'dsn' && p.dsnExportedAt === null)
    .map((p) => ({ month: monthOf(p.month), headcount: p.headcount, paymentDate: calendarDayOf(p.paymentDate), computed: true }))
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
    out.push({ month, headcount: lastKledg?.headcount ?? running, paymentDate: null, computed: false })
  }
  return out
}
