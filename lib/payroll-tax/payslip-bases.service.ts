/**
 * The bases of the taxe sur les salaires the payroll of Kledg gives (CGI art. 231, 1: the base of the CSG on
 * activity income before the abatement for professional expenses, kept on each payslip computed by Kledg as
 * payrollTaxBaseCents), by employee and month, and the annual base of each employee the 2502 takes: its payslips
 * plus what the employer entered for the months outside Kledg. Every query is scoped by the company.
 */

import { prisma } from '@/lib/prisma'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import type { PayrollTaxData } from './schemas'
import { exemptPayOf } from './rules'

export interface PayslipBases {
  employeeId: string
  label: string
  /** Base of each month (yyyy-mm) of the year. */
  months: Record<string, number>
  totalCents: number
  /** Months whose payslip does not hold the base (imported from a DSN, or computed before Kledg kept it): their gross is taken. */
  grossMonths: string[]
}

/** The bases of the payslips of `year`, by employee. */
export async function payslipBasesOf(companyId: string, year: number): Promise<PayslipBases[]> {
  const payslips = await prisma.payslip.findMany({
    where: { companyId, payrollPeriod: { month: { gte: isoDateToUtc(`${year}-01-01`), lte: isoDateToUtc(`${year}-12-01`) } } },
    select: { employeeId: true, gross: true, detail: true, employee: { select: { firstName: true, lastName: true } }, payrollPeriod: { select: { month: true } } },
    orderBy: [{ employeeId: 'asc' }],
    take: 500 * 12,
  })
  const byEmployee = new Map<string, PayslipBases>()
  for (const p of payslips) {
    const kept = (p.detail as { payrollTaxBaseCents?: unknown } | null)?.payrollTaxBaseCents
    const base = typeof kept === 'number' && Number.isInteger(kept) && kept >= 0 ? kept : null
    const entry = byEmployee.get(p.employeeId) ?? { employeeId: p.employeeId, label: `${p.employee.firstName} ${p.employee.lastName}`, months: {}, totalCents: 0, grossMonths: [] }
    const cents = base ?? parseCents(p.gross) ?? 0
    const month = (calendarDayOf(p.payrollPeriod.month) as string).slice(0, 7)
    entry.months[month] = (entry.months[month] ?? 0) + cents
    entry.totalCents += cents
    if (base === null && !entry.grossMonths.includes(month)) entry.grossMonths.push(month)
    byEmployee.set(p.employeeId, entry)
  }
  return [...byEmployee.values()]
}

export interface EmployeeBase {
  /** The row of the data, or `payroll:<employeeId>` for an employee of the payroll the employer did not enter. */
  id: string
  label: string
  employeeId: string | null
  payslipsCents: number
  enteredCents: number
  /** Part of the pay exempt (CGI art. 231 bis), taken off the total. */
  exemptCents: number
  totalCents: number
  /** Distinct sector the employee is assigned to; null: the common staff, or a single sector. */
  sectorId: string | null
}

/**
 * The annual base of each employee of `year`: an employee of the payroll takes the bases of its payslips plus the pay
 * entered on its row (months outside Kledg); a row without an employee of the payroll is taken as entered. The parts
 * of the pay the employer qualifies as exempt (CGI art. 231 bis, @kledg/law Cgi_231_bis_d.exoneration, Cgi_231_bis_n.exoneration, Cgi_231_bis_r.exoneration) are taken off.
 */
export function employeeBasesOf(year: number, entered: PayrollTaxData['employees'], payslips: readonly PayslipBases[]): EmployeeBase[] {
  const rows: EmployeeBase[] = []
  const linked = new Set<string>()
  for (const e of entered) {
    const fromPayroll = e.employeeId ? payslips.find((p) => p.employeeId === e.employeeId) : undefined
    if (e.employeeId) linked.add(e.employeeId)
    const payslipsCents = fromPayroll?.totalCents ?? 0
    const exemptCents = exemptPayOf(year, payslipsCents + e.baseCents, e.exemptions ?? [])
    rows.push({ id: e.id, label: e.label, employeeId: e.employeeId, payslipsCents, enteredCents: e.baseCents, exemptCents, totalCents: payslipsCents + e.baseCents - exemptCents, sectorId: e.sectorId ?? null })
  }
  for (const p of payslips) {
    if (linked.has(p.employeeId)) continue
    rows.push({ id: `payroll:${p.employeeId}`, label: p.label, employeeId: p.employeeId, payslipsCents: p.totalCents, enteredCents: 0, exemptCents: 0, totalCents: p.totalCents, sectorId: null })
  }
  return rows
}

/**
 * The bases of the payslips by employee and month the relevés 2501 take (CGI ann. II art. 142): the exempt sums the
 * employer dated (`month`) taken off the month they were paid in, by @kledg/law Cgi_231_bis_d.exoneration, Cgi_231_bis_n.exoneration, Cgi_231_bis_r.exoneration (exemptPayOf, never
 * more than the base of the month). Undated exemptions are taken off the 2502 only.
 */
export function releveBasesOf(year: number, entered: PayrollTaxData['employees'], payslips: readonly PayslipBases[]): Array<Record<string, number>> {
  return payslips.map((p) => {
    const row = entered.find((e) => e.employeeId === p.employeeId)
    const months = { ...p.months }
    for (const [month, base] of Object.entries(months)) {
      const dated = (row?.exemptions ?? []).filter((x) => x.month === month)
      if (dated.length > 0) months[month] = base - exemptPayOf(year, base, dated)
    }
    return months
  })
}

/** Exempt sums of the year not dated to a month: the relevés 2501 do not take them off. */
export const undatedExemptions = (entered: PayrollTaxData['employees']) => entered.some((e) => (e.exemptions ?? []).some((x) => x.payCents > 0 && !x.month))
