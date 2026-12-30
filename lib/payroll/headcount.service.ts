/**
 * The headcounts of a company by calendar year (CSS art. L130-1, R130-1),
 * read once for the payroll pages, the payslips and the yearly obligations
 * (lib/payroll/annual): the average of the months of a year from the
 * employment contracts of the payroll (lib/annexe/headcount.ts, which calls
 * Securite_sociale_r130_1.partDuSalarie and Securite_sociale_r130_1.effectifAnnuel of @kledg/law), else the
 * headcounts entered in the payroll settings, else 0 before the company
 * existed, else unknown. ./headcount.ts turns them into the headcount of the
 * pay of a year and the thresholds it crosses.
 *
 * Every query is scoped by the company the caller resolved.
 */

import { prisma } from '@/lib/prisma'
import { addIsoDays, addIsoMonths, calendarDayOf } from '@/lib/utils/date'
import { todayParis } from '@/lib/accounting/entry-date'
import * as Securite_sociale_r130_1 from '@kledg/law/Securite_sociale_r130_1'
import { date, integer, textInForce } from '@kledg/law/valeurs'
import { quantity, quantityOf } from '@/lib/law/numbers'
import { averageHeadcount, type ContractSpan } from '@/lib/annexe/headcount'
import { employerHeadcountOf, type EmployerHeadcount, type YearHeadcount } from './headcount'

/** Contracts read at most (a small company holds a few dozen). */
const MAX_CONTRACTS = 5_000

export interface CompanyPayrollData {
  contracts: ContractSpan[]
  previousHeadcounts: number[]
  foundedYear: number | null
  /** Calendar years with a salary (641) booked. */
  salariesByYear: Map<number, number>
  /** Calendar years the fiscal years of Kledg cover. */
  bookYears: Set<number>
}

const day = (d: Date) => calendarDayOf(d) as string

export async function loadCompanyPayrollData(companyId: string): Promise<CompanyPayrollData> {
  const [company, contracts, settings, fiscalYears, salaries] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { foundationDate: true } }),
    prisma.employmentContract.findMany({ where: { companyId }, select: { kind: true, startDate: true, endDate: true, workingTimeShare: true }, take: MAX_CONTRACTS }),
    prisma.payrollSettings.findUnique({ where: { companyId }, select: { previousHeadcounts: true } }),
    prisma.fiscalYear.findMany({ where: { companyId }, select: { startDate: true, endDate: true } }),
    prisma.$queryRaw<Array<{ year: number; cents: bigint }>>`
      SELECT extract(year FROM e."date")::int AS year, round(sum(l."debit" - l."credit") * 100)::bigint AS cents
      FROM "entry_lines" l
      JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
      JOIN "accounts" a ON a."id" = l."accountId"
      WHERE e."companyId" = ${companyId} AND e."status" = 'validated' AND a."code" LIKE '641%'
      GROUP BY 1
    `,
  ])
  const bookYears = new Set<number>()
  for (const fy of fiscalYears) for (let y = fy.startDate.getUTCFullYear(); y <= fy.endDate.getUTCFullYear(); y++) bookYears.add(y)
  return {
    contracts: contracts.map((c) => ({ kind: c.kind, startDate: day(c.startDate), endDate: c.endDate ? day(c.endDate) : null, workingTimeShare: Number(c.workingTimeShare.toString()) })),
    previousHeadcounts: settings?.previousHeadcounts ?? [],
    foundedYear: company?.foundationDate ? company.foundationDate.getUTCFullYear() : null,
    salariesByYear: new Map(salaries.map((r) => [r.year, Number(r.cents)])),
    bookYears,
  }
}

/**
 * The average headcount of a calendar year: computed from the contracts when the payroll of Kledg holds one in the
 * year (or the books cover the year with no salary), else the headcount entered in the payroll settings (the five
 * calendar years before the current one, most recent first), else 0 before the company existed, else unknown.
 */
export function yearHeadcount(data: CompanyPayrollData, year: number, currentYear: number): YearHeadcount | null {
  const span = { startDate: `${year}-01-01`, endDate: `${year}-12-31` }
  const inYear = data.contracts.some((c) => c.startDate <= span.endDate && (c.endDate === null || c.endDate >= span.startDate))
  if (data.foundedYear !== null && year < data.foundedYear) return { value: 0, from: 'none' }
  if (inYear) {
    const value = averageHeadcount(span, data.contracts, (data.salariesByYear.get(year) ?? 0) !== 0)
    return value === null ? null : { value, from: 'payroll' }
  }
  const entered = data.previousHeadcounts[currentYear - 1 - year]
  if (entered !== undefined) return { value: entered, from: 'settings' }
  if (data.bookYears.has(year) && (data.salariesByYear.get(year) ?? 0) === 0) return { value: 0, from: 'payroll' }
  return null
}

/** The averages of the calendar years `from` back to `to`. */
export function yearHeadcounts(data: CompanyPayrollData, from: number, to: number, currentYear: number): Record<number, YearHeadcount | null> {
  const out: Record<number, YearHeadcount | null> = {}
  for (let y = from; y >= to; y--) out[y] = yearHeadcount(data, y, currentYear)
  return out
}

/**
 * The year of the employer's first hire and the headcount on the last day of its month (CSS art. L130-1, I), when
 * the contracts of Kledg show it: the first employment contract starts in `year` and the year before had no
 * employee (an average of 0, or before the company existed). Each employee present counts for its part of a whole
 * month, Securite_sociale_r130_1.partDuSalarie of @kledg/law (R130-1, II: its working time; a reading, L130-1, I
 * says "l'effectif présent le dernier jour du mois"). Null otherwise, and when R130-1 is not in force that day.
 */
export function firstHireOf(data: CompanyPayrollData, year: number, previous: YearHeadcount | null): { headcountAtEndOfMonth: number } | null {
  const employees = data.contracts.filter((c) => c.kind !== 'corporate_officer')
  if (!employees.length || previous === null || previous.value !== 0) return null
  const first = employees.reduce((min, c) => (c.startDate < min ? c.startDate : min), employees[0].startDate)
  if (Number(first.slice(0, 4)) !== year) return null
  const monthEnd = addIsoDays(addIsoMonths(`${first.slice(0, 7)}-01`, 1), -1)
  const present = employees.filter((c) => c.startDate <= monthEnd && (c.endDate === null || c.endDate >= monthEnd))
  if (!textInForce(Securite_sociale_r130_1, monthEnd)) return null
  const daysInMonth = integer(Number(monthEnd.slice(8, 10)), 'daysInMonth')
  const part = (c: ContractSpan) => quantityOf(Securite_sociale_r130_1.partDuSalarie({ dateAppreciationIn: date(monthEnd), quotiteIn: quantity(c.workingTimeShare, 'workingTimeShare'), joursEmployesIn: daysInMonth, joursDuMoisIn: daysInMonth }).part)
  return { headcountAtEndOfMonth: Math.round(present.reduce((sum, c) => sum + part(c), 0) * 100) / 100 }
}

/** The headcount of the pay of `year` (the average of the year before, or the first hire's) and the thresholds it crosses. */
export function employerHeadcountFrom(data: CompanyPayrollData, year: number, currentYear: number): EmployerHeadcount {
  const averages = yearHeadcounts(data, year - 1, year - 6, currentYear)
  return employerHeadcountOf(year, averages, firstHireOf(data, year, averages[year - 1] ?? null))
}

export async function loadEmployerHeadcount(companyId: string, year: number, options: { today?: string } = {}): Promise<EmployerHeadcount> {
  const currentYear = Number((options.today ?? todayParis()).slice(0, 4))
  return employerHeadcountFrom(await loadCompanyPayrollData(companyId), year, currentYear)
}
