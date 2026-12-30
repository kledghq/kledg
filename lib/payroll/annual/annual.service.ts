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
import { sumAccountTotalsByMonth } from '@/lib/reports/ledger/aggregate'
import type { PreviousMentions } from '@/lib/company-changes/rules'
import { heldScope, LawNotHeldError } from '@/lib/law/held'
import * as Travail_d3324_4 from '@kledg/law/Travail_d3324_4'
import { cents, date, money } from '@kledg/law/valeurs'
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
/** Sociétés de personnes (SNC, SCS, société civile) and the entreprise individuelle of C. trav. art. D3324-4, al. 2: the current accounts of the associés or of the exploitant are added. */
const PARTNERSHIP_FORMS = new Set(['SNC', 'SCS', 'SCI', 'EI'])

/** What the capitaux propres of C. trav. art. D3324-4 are read from: the closing balances, the capital changes of the year, the quarter-end balances of 455. */
export interface EquityFacts {
  startDate: string
  endDate: string
  /** Balances of the accounts of the year, without its closing entries. */
  accounts: readonly AccountTotals[]
  legalType: string | null
  /** The capital increases and reductions effective in the year (CompanyChange), with the capital before them and the premium of an increase. */
  capitalChanges: ReadonlyArray<{ effectiveOn: string; capitalBeforeCents: number; premiumCents: number }>
  /** Balances of the current accounts of the associés (455), credit positive, at the end of each civil quarter wholly in the year. */
  currentAccountsCents: readonly number[]
}

/**
 * Capitaux propres retenus of the special participation reserve, from
 * Travail_d3324_4.capitauxPropres (C. trav. art. D3324-4), on the closing
 * balances: capital 101 (and 108 for an entreprise individuelle),
 * premiums 104, reserves 106, report à nouveau 11, provisions
 * réglementées 14; the result of the year and the subsidies are not in
 * them. Reserves also hold the écarts de réévaluation (105) and the écart
 * d'équivalence (107), as before the text was called: the text names
 * neither, the owner decides (GAPS.md). Kledg holds no figure of the
 * provisions that bore the tax, the net assets abroad nor the debts due
 * beyond a year: 0.
 */
export function participationEquity(f: EquityFacts): number {
  const of = (...prefixes: string[]) => balanceOf(f.accounts, (c) => prefixes.some((p) => c.startsWith(p)))
  const soleProprietor = f.legalType === 'EI'
  const capital = of('101', ...(soleProprietor ? ['108'] : []))
  const premiums = of('104')
  // The premiums before a change: those of the closing less the premiums of the increases effective from that day in the year
  const changes = f.capitalChanges.filter((c) => c.effectiveOn > f.startDate && c.effectiveOn <= f.endDate)
  const variations = changes.map((c) => ({
    dateDEffet: date(c.effectiveOn),
    capitalAvant: money(c.capitalBeforeCents, 'capitalBeforeCents'),
    primesAvant: money(premiums - changes.filter((d) => d.effectiveOn >= c.effectiveOn).reduce((sum, d) => sum + d.premiumCents, 0), 'primesAvant'),
  }))
  const law = heldScope(
    Travail_d3324_4,
    'le code du travail, art. D3324-4',
    f.endDate,
    () =>
      Travail_d3324_4.capitauxPropres({
        dateAppreciationIn: date(f.endDate),
        debutDeLExerciceIn: date(f.startDate),
        capitalIn: money(capital, 'capital'),
        primesLieesAuCapitalSocialIn: money(premiums, 'premiums'),
        reservesIn: money(of('105', '106', '107'), 'reserves'),
        reportANouveauIn: money(of('11'), 'reportANouveau'),
        provisionsAyantSupporteLImpotIn: money(0),
        provisionsReglementeesIn: money(of('14'), 'provisionsReglementees'),
        variationsDuCapitalIn: variations,
        societeDePersonnesOuEntrepriseIndividuelleIn: f.legalType !== null && PARTNERSHIP_FORMS.has(f.legalType),
        soldesDesComptesCourantsIn: f.currentAccountsCents.map((c) => money(c, 'currentAccounts')),
        actifNetALEtrangerIn: money(0),
        dettesAPlusDUnAnIn: money(0),
      }),
  )
  if (!law.applicable) throw new LawNotHeldError('le code du travail, art. D3324-4', f.endDate)
  return cents(law.capitauxPropresRetenus)
}

/** The last day of each civil quarter wholly in [start, end], as `yyyy-mm` of its last month. */
export function quarterEndMonths(start: string, end: string): string[] {
  const out: string[] = []
  for (let y = Number(start.slice(0, 4)); y <= Number(end.slice(0, 4)); y++) {
    for (const m of [3, 6, 9, 12]) {
      const first = `${y}-${String(m - 2).padStart(2, '0')}-01`
      const last = calendarDayOf(new Date(Date.UTC(y, m, 0))) as string
      if (first >= start && last <= end) out.push(`${y}-${String(m).padStart(2, '0')}`)
    }
  }
  return out
}

async function equityFacts(companyId: string, fy: Fy, accounts: readonly AccountTotals[]): Promise<EquityFacts> {
  const [startDate, endDate] = [day(fy.startDate), day(fy.endDate)]
  const [company, changes] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true } }),
    prisma.companyChange.findMany({ where: { companyId, kind: { in: ['capital-increase', 'capital-reduction'] }, effectiveOn: { gt: fy.startDate, lte: fy.endDate } }, select: { kind: true, effectiveOn: true, details: true, previous: true } }),
  ])
  const legalType = company?.legalType ?? null
  // A change whose capital before it was not recorded is left out: the capital of the closing counts for the whole year
  const capitalChanges = changes.flatMap((c) => {
    const before = (c.previous as PreviousMentions | null)?.capitalCents
    if (typeof before !== 'number') return []
    const premium = c.kind === 'capital-increase' ? Number((c.details as { premiumCents?: unknown } | null)?.premiumCents ?? 0) : 0
    return [{ effectiveOn: day(c.effectiveOn), capitalBeforeCents: before, premiumCents: Number.isFinite(premium) ? premium : 0 }]
  })
  let currentAccountsCents: number[] = []
  const currentAccountIds = new Set(accounts.filter((a) => a.code.startsWith('455') && a.accountId).map((a) => a.accountId as string))
  if (legalType !== null && PARTNERSHIP_FORMS.has(legalType) && currentAccountIds.size > 0) {
    const monthly = (await sumAccountTotalsByMonth({ companyId, fiscalYearId: fy.id, excludeClosingEntries: true })).filter((r) => currentAccountIds.has(r.accountId))
    currentAccountsCents = quarterEndMonths(startDate, endDate).map((q) => monthly.filter((r) => r.month <= q).reduce((sum, r) => sum + r.creditCents - r.debitCents, 0))
  }
  return { startDate, endDate, accounts, legalType, capitalChanges, currentAccountsCents }
}

type Fy = { id: string; startDate: Date; endDate: Date }

async function participationFinancials(companyId: string, fy: Fy): Promise<ExerciseFacts['participation']> {
  const [accounts, result, tax] = await Promise.all([loadStatementAccounts(companyId, fy), taxResultOf(companyId, fy.id), estimateCorporateTax(companyId, fy.id)])
  if (!result) return null
  const salaries = await payOf(companyId, day(fy.startDate), day(fy.endDate), -balanceOf(accounts, (c) => c.startsWith('641')))
  return { netProfitCents: result.resultCents - (tax?.totalCents ?? 0), equityCents: participationEquity(await equityFacts(companyId, fy, accounts)), salariesCents: salaries ?? 0, valueAddedCents: computeSig(accounts).valeurAjouteeCents }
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
