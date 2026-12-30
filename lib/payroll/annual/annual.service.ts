/**
 * The yearly and headcount-threshold payroll obligations of a company
 * (./obligations.ts, from @kledg/law): reads the headcounts (the contracts
 * of the payroll through lib/annexe/headcount.ts, else the headcounts of
 * the previous years in the payroll settings), the pay of the year
 * (payslips, else account 641), the books (value added, equity, tax result
 * and turnover) and the facts the company entered (PayrollAnnualFacts), and
 * saves those facts. Kledg files, sends and pays nothing.
 */

import { prisma } from '@/lib/prisma'
import { writeAuditLog } from '@/lib/audit'
import { todayParis } from '@/lib/accounting/entry-date'
import { calendarDayOf } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { employerHeadcountFrom, loadCompanyPayrollData, yearHeadcounts, type CompanyPayrollData } from '../headcount.service'
import type { EmployerHeadcount } from '../headcount'
import { vatRegimeOn } from '@/lib/companies/vat-regime-on'
import { loadStatementAccounts } from '@/lib/reports/statements/load'
import { computeSig } from '@/lib/reports/financial-indicators/sig'
import { estimateCorporateTax, taxResultOf } from '@/lib/corporate-tax/load-corporate-tax.service'
import { loadPayrollTax } from '@/lib/payroll-tax/load-payroll-tax.service'
import type { AccountTotals } from '@/lib/reports/statements/allocation'
import { AnnualPayrollQuerySchema, parseAnnualFacts, SaveAnnualFactsBodySchema, type AnnualPayrollQuery, type PayrollAnnualFacts, type SaveAnnualFactsBody } from './facts'
import { annualPayrollObligations, type AnnualPayrollDeadline, type AnnualPayrollInput, type AnnualPayrollResult, type ExerciseFacts } from './obligations'

/** Contracts and payslips read at most (a small company holds a few dozen). */
const MAX_CONTRACTS = 5_000
/** Years before the one shown whose headcounts the thresholds read (five, and the year before for L130-1). */
const HISTORY = 6
/** Years of deadlines the calendar shows, before the current one. */
const DEADLINE_YEARS = 2

export interface AnnualPayrollView extends AnnualPayrollResult {
  facts: PayrollAnnualFacts
  /** The years the page offers, most recent first. */
  years: number[]
  /** The year is not over: headcounts and pay count the contracts as they stand. */
  inProgress: boolean
  /** The headcount of the pay of the year under CSS art. L130-1 (average of the year before) and the thresholds it crosses. */
  employer: EmployerHeadcount
}

const day = (d: Date) => calendarDayOf(d) as string

const KLEDG_VAT: Record<string, AnnualPayrollInput['vatRegime']> = { normal: 'normal', real: 'normal', mini_real: 'normal', simplified: 'simplified' }

/** Gross pay of the payslips of a span, else the salaries booked (641); null when neither is known. */
async function payOf(companyId: string, from: string, to: string, salariesBooked: number | null): Promise<number | null> {
  const rows = await prisma.payslip.findMany({
    where: { companyId, payrollPeriod: { month: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } } },
    select: { gross: true },
    take: MAX_CONTRACTS * 12,
  })
  if (rows.length) return rows.reduce((sum, r) => sum + (parseCents(r.gross.toString()) ?? 0), 0)
  return salariesBooked
}

const balanceOf = (accounts: readonly AccountTotals[], test: (code: string) => boolean) => accounts.filter((a) => test(a.code)).reduce((sum, a) => sum + a.creditCents - a.debitCents, 0)
/** Capitaux propres of C. trav. art. D3324-4: capital, premiums, reserves, report à nouveau and provisions réglementées, not the result of the year nor the subsidies. */
// LAW-MISSING: C. trav. art. D3324-4 (the capitaux propres of the special participation reserve) is not in Catala; Travail_l3324_1.reserveSpeciale takes them as input
const equityOf = (accounts: readonly AccountTotals[]) => balanceOf(accounts, (c) => (c.startsWith('10') && !c.startsWith('109')) || c.startsWith('11') || c.startsWith('14'))

type Fy = { id: string; startDate: Date; endDate: Date }

async function participationFinancials(companyId: string, fy: Fy): Promise<ExerciseFacts['participation']> {
  const [accounts, result, tax] = await Promise.all([loadStatementAccounts(companyId, fy), taxResultOf(companyId, fy.id), estimateCorporateTax(companyId, fy.id)])
  if (!result) return null
  const salaries = await payOf(companyId, day(fy.startDate), day(fy.endDate), -balanceOf(accounts, (c) => c.startsWith('641')))
  return { netProfitCents: result.resultCents - (tax?.totalCents ?? 0), equityCents: equityOf(accounts), salariesCents: salaries ?? 0, valueAddedCents: computeSig(accounts).valeurAjouteeCents }
}

async function lastThreeExercises(companyId: string, fy: Fy): Promise<ExerciseFacts['lastThree']> {
  const previous = await prisma.fiscalYear.findMany({ where: { companyId, endDate: { lt: fy.startDate } }, orderBy: { endDate: 'desc' }, take: 3, select: { id: true, startDate: true, endDate: true } })
  if (previous.length < 3) return null
  const profitsCents: number[] = []
  const turnoversCents: number[] = []
  for (const p of previous) {
    const [result, accounts] = await Promise.all([taxResultOf(companyId, p.id), loadStatementAccounts(companyId, p)])
    if (!result) return null
    profitsCents.push(result.resultCents)
    turnoversCents.push(computeSig(accounts).chiffreAffairesCents)
  }
  return { profitsCents, turnoversCents }
}

/** The obligations of a year from the data of the company; `data` read once for several years. */
async function computeYear(companyId: string, year: number, today: string, data: CompanyPayrollData): Promise<{ result: AnnualPayrollResult; facts: PayrollAnnualFacts }> {
  const currentYear = Number(today.slice(0, 4))
  const headcounts = yearHeadcounts(data, year, year - HISTORY - 1, currentYear)
  const [row, periods, vat, fy] = await Promise.all([
    prisma.payrollAnnualFacts.findUnique({ where: { companyId_year: { companyId, year } }, select: { facts: true } }),
    prisma.payrollPeriod.findMany({ where: { companyId, month: { gte: new Date(`${year}-01-01T00:00:00Z`), lte: new Date(`${year}-12-01T00:00:00Z`) } }, select: { month: true, paymentDate: true } }),
    vatRegimeOn(companyId, `${year}-12-31`),
    prisma.fiscalYear.findFirst({ where: { companyId, startDate: { gte: new Date(`${year}-01-01T00:00:00Z`), lte: new Date(`${year}-12-31T00:00:00Z`) } }, orderBy: { startDate: 'asc' }, select: { id: true, startDate: true, endDate: true } }),
  ])
  const facts = parseAnnualFacts(row?.facts)
  const booked = data.salariesByYear.get(year) ?? (data.bookYears.has(year) ? 0 : null)
  const input: AnnualPayrollInput = {
    year,
    headcounts,
    facts,
    payCents: await payOf(companyId, `${year}-01-01`, `${year}-12-01`, booked),
    paidInSameMonth: periods.every((p) => p.paymentDate === null || day(p.paymentDate).slice(0, 7) === day(p.month).slice(0, 7)),
    vatRegime: KLEDG_VAT[vat.regime ?? ''] ?? 'other',
    payrollTaxLiable: null,
    exercise: fy ? { startDate: day(fy.startDate), endDate: day(fy.endDate), participation: null, lastThree: null } : null,
  }
  let result = annualPayrollObligations(input)
  const { needs } = result
  if (needs.payrollTax || needs.participationFinancials || needs.valueSharingProfits) {
    if (needs.payrollTax) {
      const liability = (await loadPayrollTax(companyId, { year })).liability
      input.payrollTaxLiable = liability === 'liable' ? true : liability === 'unknown' ? null : false
    }
    if (fy && input.exercise && needs.participationFinancials) input.exercise.participation = await participationFinancials(companyId, fy)
    if (fy && input.exercise && needs.valueSharingProfits) input.exercise.lastThree = await lastThreeExercises(companyId, fy)
    result = annualPayrollObligations(input)
  }
  return { result, facts }
}

export async function loadAnnualPayroll(companyId: string, query: AnnualPayrollQuery = {}): Promise<AnnualPayrollView> {
  const today = todayParis()
  const currentYear = Number(today.slice(0, 4))
  const { year = currentYear } = AnnualPayrollQuerySchema.parse(query)
  const data = await loadCompanyPayrollData(companyId)
  const { result, facts } = await computeYear(companyId, year, today, data)
  const first = Math.min(currentYear, ...data.contracts.map((c) => Number(c.startDate.slice(0, 4))).filter((y) => y >= currentYear - 5))
  const years: number[] = []
  for (let y = currentYear; y >= first; y--) years.push(y)
  if (!years.includes(year)) years.push(year)
  return { ...result, facts, years: years.sort((a, b) => b - a), inProgress: year >= currentYear, employer: employerHeadcountFrom(data, year, currentYear) }
}

/** The deadlines of the obligations of the current year and the two before, for the calendar (DeadlineInput.lawDated). */
export async function loadAnnualPayrollDeadlines(companyId: string): Promise<AnnualPayrollDeadline[]> {
  const today = todayParis()
  const currentYear = Number(today.slice(0, 4))
  const [data, factYears] = await Promise.all([loadCompanyPayrollData(companyId), prisma.payrollAnnualFacts.findMany({ where: { companyId }, select: { year: true } })])
  const years = new Set<number>(factYears.map((f) => f.year).filter((y) => y >= currentYear - DEADLINE_YEARS && y <= currentYear))
  for (let y = currentYear - DEADLINE_YEARS; y <= currentYear; y++) if (data.contracts.some((c) => c.startDate <= `${y}-12-31` && (c.endDate === null || c.endDate >= `${y}-01-01`))) years.add(y)
  const out: AnnualPayrollDeadline[] = []
  for (const y of [...years].sort()) out.push(...(await computeYear(companyId, y, today, data)).result.deadlines)
  return out
}

export async function saveAnnualFacts(companyId: string, input: SaveAnnualFactsBody): Promise<AnnualPayrollView> {
  const { year, facts } = SaveAnnualFactsBodySchema.parse(input)
  await prisma.payrollAnnualFacts.upsert({ where: { companyId_year: { companyId, year } }, create: { companyId, year, facts }, update: { facts }, select: { id: true } })
  await writeAuditLog('info', `Payroll annual facts of ${year} saved`, { action: 'SAVE_PAYROLL_ANNUAL_FACTS', companyId, metadata: { year } })
  return loadAnnualPayroll(companyId, { year })
}
