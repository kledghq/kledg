/**
 * Pay periods (docs/paie.md): the month's inputs that @kledg/law asks for
 * (notified AT/MP rate, versement mobilité rate, headcount), the variable
 * elements of each contract, and the payslip of every contract that covers
 * a day of the month, computed by computePayslip and stored with its items,
 * lines and year-to-date amounts.
 *
 * Months are computed in order within a year: the capped base and the
 * general reduction are regularised over the year from the payslips before
 * (computed in Kledg or imported from a DSN), so a month needs the month
 * before it, and a month followed by another month cannot be computed or
 * deleted again. A closed month is final: a correction goes into a later
 * month, as the regularisation does.
 *
 * Computing a month again replaces its payslips in one transaction, under
 * an advisory lock per company and month, so two computations never leave
 * a mix of both.
 */

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { addIsoDays, calendarDayOf, formatIsoDateFr, isoDateToUtc, lastDayOfMonth, parisIsoDay } from '@/lib/utils/date'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { computePayslip, EMPLOYEE_TERMINATION_ENDS, EMPTY_YEAR_TO_DATE, OFFICER_TERMINATION_ENDS, type ContractKind, type ExemptItem, type StoppageFacts, type TerminationEnd, FIRST_PAYROLL_MONTH, NO_ELEMENTS, type PayElements, type PayItem, type Payslip, type PayslipLine, type WithholdingKind, type YearToDate } from './compute-payslip'
import { taxDomicileAbroad } from './tax-domicile'
import { healthCoverActOf, healthCoverWaiverOf } from './health-cover'
import { dsnDeadlineOf, monthlyReplaceableUntil, type DsnDeadlineView } from './dsn/deadline'
import { contractKindOf, OFFICER_FORMS, officerOffice } from './officer'
import type { MealFacts } from './benefits-in-kind'
import { benefitsOf } from './manage-employees.service'
import { loadEmployerHeadcount } from './headcount.service'
import { salaryPaymentChecks, salaryPaymentMethodOf, type SalaryPaymentCheck } from './salary-payment'
import { previousPayOf } from './end-of-contract'
import { classificationOf, effectiveIdcc, type PayslipAgreement } from './collective-agreement'
import type { EmployerHeadcount } from './headcount'
import { ComputePayPeriodBodySchema, MonthBodySchema, PayPeriodQuerySchema, SavePayElementsBodySchema, type ComputePayPeriodBody, type MonthBody, type PayPeriodSettings, type SavePayElementsBody } from './schemas'

/** Contracts of one month at most (no batching yet). */
const MAX_CONTRACTS = 500

export type PayslipSource = 'kledg' | 'dsn'

/** What a payslip keeps beside its amount columns. */
export interface PayslipDetail {
  source: PayslipSource
  items: PayItem[]
  /** Sums paid outside the gross; empty for a month imported from a DSN or computed before they existed. */
  exemptItems: ExemptItem[]
  lines: PayslipLine[]
  notes: string[]
  yearToDate: YearToDate
  daysEmployed: number | null
  daysInMonth: number | null
  contractHours: number | null
  workedHours: number | null
  overtimeHours: number
  hourlySmicCents: number | null
  ceilingCents: number | null
  withholdingRateBp: number | null
  /** The prélèvement à la source, or the withholding of CGI art. 182 A of an employee domiciled abroad (2494-SD, not the DSN). */
  withholdingKind: WithholdingKind
  netBeforeTaxCents: number
  /** Montant net social; null for a month imported from a DSN that did not declare it. */
  socialNetCents: number | null
  /** Base of the taxe sur les salaires (CGI art. 231, 1); absent on a payslip computed before Kledg kept it, or imported from a DSN. */
  payrollTaxBaseCents?: number | null
  leaveDaysTaken: number
  overtimeExemptCents: number
  /** The collective agreement the payslip names and its minimum wage checked (C. trav. art. R3243-1, 4°); null: none, or a payslip computed before Kledg kept it. */
  agreement: PayslipAgreement | null
}

export interface PayslipView extends PayslipDetail {
  id: string
  month: string
  employeeId: string
  contractId: string
  employeeName: string
  grossCents: number
  employeeContributionsCents: number
  employerContributionsCents: number
  taxableCents: number
  withholdingCents: number
  benefitsInKindCents: number
  advanceCents: number
  netPayCents: number
  employerCostCents: number
  /** Date the pay is paid (C. trav. art. R3243-1, 9°): the one of the month, else its last day. */
  paymentDate: string
}

export interface PayContractView {
  contractId: string
  employeeId: string
  employeeName: string
  kind: ContractKind
  startDate: string
  endDate: string | null
  elements: PayElements
}

export interface PayPeriodView {
  month: string
  status: 'none' | 'open' | 'closed'
  source: PayslipSource | null
  settings: PayPeriodSettings | null
  /** The settings of the last month computed before, to fill the form of a new month. */
  defaults: PayPeriodSettings | null
  contracts: PayContractView[]
  payslips: PayslipView[]
  draft: { reference: string; status: 'none' | 'draft' | 'validated'; entryId: string | null; entryNumber: string | null }
  /** Last day to send the DSN of the month, once a headcount is known; null otherwise. */
  dsnDeadline: DsnDeadlineView | null
  /** When the DSN of the month was last exported (ISO time), not counting test files; null: not yet, or computed again since. */
  dsnExportedAt: string | null
  /**
   * Day the filing of the DSN on net-entreprises.fr was recorded in the declarations tracker (deadline dsn:<month>,
   * lib/declarations), yyyy-mm-dd; null: not recorded. The export is a step, the filing settles the deadline.
   */
  dsnFiledOn: string | null
  /**
   * Last day the DSN of the month can be replaced (annule et remplace intégral, the day before its due date), and so
   * the last day a month closed by its DSN can be reopened; null without a headcount.
   */
  replaceableUntil: string | null
  /** The work-accident rate notified through the compte AT/MP that applies to the month (settings), the default of its rate. */
  notifiedAccidentRate: { rateBp: number; from: string } | null
  /**
   * The headcount of the year of the month under CSS art. L130-1 computed by Kledg (average of the months of the year
   * before, from the contracts, else the settings) and the thresholds it crosses: the default of the month's headcount.
   */
  employerHeadcount: EmployerHeadcount
  /** What the payment of the month breaks (cash above the limit, a month without pay), C. trav. art. L3241-1, L3242-1. */
  paymentChecks: SalaryPaymentCheck[]
}

/** A month of the payroll as the month pickers list it. */
export interface PayMonthView {
  month: string
  status: 'none' | 'open' | 'closed'
  source: PayslipSource | null
  payslips: number
  dsnExportedAt: string | null
}


export const payrollReference = (month: string) => `PAIE-${month}`

export const monthBounds = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  const last = `${month}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}`
  return { first: `${month}-01`, last }
}

export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

const cents = (v: { toString(): string }) => parseCents(v) ?? 0
const monthOf = (d: Date) => (calendarDayOf(d) as string).slice(0, 7)
const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

export function parseDetail(json: unknown): PayslipDetail {
  const d = (json ?? {}) as Partial<PayslipDetail>
  const num = (v: unknown) => (typeof v === 'number' ? v : null)
  return {
    source: d.source === 'dsn' ? 'dsn' : 'kledg',
    items: asArray(d.items),
    exemptItems: asArray(d.exemptItems),
    lines: asArray(d.lines),
    notes: asArray(d.notes),
    yearToDate: { ...EMPTY_YEAR_TO_DATE, ...(d.yearToDate ?? {}) },
    daysEmployed: num(d.daysEmployed),
    daysInMonth: num(d.daysInMonth),
    contractHours: num(d.contractHours),
    workedHours: num(d.workedHours),
    overtimeHours: num(d.overtimeHours) ?? 0,
    hourlySmicCents: num(d.hourlySmicCents),
    ceilingCents: num(d.ceilingCents),
    withholdingRateBp: num(d.withholdingRateBp),
    withholdingKind: d.withholdingKind === 'non-resident' ? 'non-resident' : 'pas',
    netBeforeTaxCents: num(d.netBeforeTaxCents) ?? 0,
    socialNetCents: num(d.socialNetCents),
    leaveDaysTaken: num(d.leaveDaysTaken) ?? 0,
    overtimeExemptCents: num(d.overtimeExemptCents) ?? 0,
    agreement: d.agreement && typeof d.agreement === 'object' ? d.agreement : null,
  }
}

export function detailOf(payslip: Payslip): PayslipDetail {
  return {
    source: 'kledg',
    items: payslip.items,
    exemptItems: payslip.exemptItems,
    lines: payslip.lines,
    notes: payslip.notes,
    yearToDate: payslip.yearToDate,
    daysEmployed: payslip.daysEmployed,
    daysInMonth: payslip.daysInMonth,
    contractHours: payslip.contractHours,
    workedHours: payslip.workedHours,
    overtimeHours: payslip.overtimeHours,
    hourlySmicCents: payslip.hourlySmicCents,
    ceilingCents: payslip.ceilingCents,
    withholdingRateBp: payslip.withholdingRateBp,
    withholdingKind: payslip.withholdingKind,
    netBeforeTaxCents: payslip.netBeforeTaxCents,
    socialNetCents: payslip.socialNetCents,
    payrollTaxBaseCents: payslip.payrollTaxBaseCents,
    leaveDaysTaken: payslip.leaveDaysTaken,
    overtimeExemptCents: payslip.overtimeExemptCents,
    agreement: payslip.agreement,
  }
}

export const PAYSLIP_SELECT = {
  id: true,
  employeeId: true,
  contractId: true,
  gross: true,
  employeeContributions: true,
  employerContributions: true,
  taxable: true,
  withholding: true,
  benefitsInKind: true,
  advance: true,
  netPay: true,
  employerCost: true,
  detail: true,
  payrollPeriod: { select: { month: true, paymentDate: true } },
  employee: { select: { firstName: true, lastName: true, cashPaymentRequested: true, fortnightAdvanceRequested: true } },
  contract: { select: { kind: true } },
} as const

type Amount = { toString(): string }
type PayslipRow = {
  id: string
  employeeId: string
  contractId: string
  gross: Amount
  employeeContributions: Amount
  employerContributions: Amount
  taxable: Amount
  withholding: Amount
  benefitsInKind: Amount
  advance: Amount
  netPay: Amount
  employerCost: Amount
  detail: unknown
  payrollPeriod: { month: Date; paymentDate?: Date | null }
  employee: { firstName: string; lastName: string }
}

export function toPayslipView(p: PayslipRow): PayslipView {
  return {
    id: p.id,
    month: monthOf(p.payrollPeriod.month),
    paymentDate: calendarDayOf(p.payrollPeriod.paymentDate ?? null) ?? monthBounds(monthOf(p.payrollPeriod.month)).last,
    employeeId: p.employeeId,
    contractId: p.contractId,
    employeeName: `${p.employee.firstName} ${p.employee.lastName}`,
    grossCents: cents(p.gross),
    employeeContributionsCents: cents(p.employeeContributions),
    employerContributionsCents: cents(p.employerContributions),
    taxableCents: cents(p.taxable),
    withholdingCents: cents(p.withholding),
    benefitsInKindCents: cents(p.benefitsInKind),
    advanceCents: cents(p.advance),
    netPayCents: cents(p.netPay),
    employerCostCents: cents(p.employerCost),
    ...parseDetail(p.detail),
  }
}

type ElementsRow = {
  absenceHours: Amount
  absenceDays: number
  weeklyOvertime: unknown
  bonus: Amount
  benefitInKind: Amount
  meals?: unknown
  advance: Amount
  leaveDaysTaken: Amount
  endIndemnityOwed: boolean
  transportPassCost?: Amount
  terminationIndemnity?: Amount
  terminationConventional?: Amount
  terminationPensionEntitled?: boolean
  terminationKind?: string | null
  incentiveBonus?: Amount
  profitSharing?: Amount
  sickAllowances?: Amount
  leaveDaysOwed?: Amount | null
}

const TERMINATION_ENDS: readonly TerminationEnd[] = [...EMPLOYEE_TERMINATION_ENDS, ...OFFICER_TERMINATION_ENDS]

/** The meals of the month stored on the pay elements, null when none. */
function mealsOf(value: unknown): MealFacts | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const m = value as Partial<MealFacts>
  return typeof m.count === 'number' && m.count > 0 ? { count: m.count, contributionPerMealCents: m.contributionPerMealCents ?? 0, canteen: m.canteen === true } : null
}
function elementsOf(row: ElementsRow | undefined): PayElements {
  if (!row) return NO_ELEMENTS
  return {
    absenceHours: Number(row.absenceHours),
    absenceDays: row.absenceDays,
    weeklyOvertimeHours: asArray<unknown>(row.weeklyOvertime).filter((h): h is number => typeof h === 'number'),
    bonusCents: cents(row.bonus),
    benefitInKindCents: cents(row.benefitInKind),
    meals: mealsOf(row.meals),
    advanceCents: cents(row.advance),
    leaveDaysTaken: Number(row.leaveDaysTaken),
    endIndemnityOwed: row.endIndemnityOwed,
    transportPassCostCents: row.transportPassCost ? cents(row.transportPassCost) : 0,
    terminationIndemnityCents: row.terminationIndemnity ? cents(row.terminationIndemnity) : 0,
    terminationConventionalCents: row.terminationConventional ? cents(row.terminationConventional) : 0,
    terminationPensionEntitled: row.terminationPensionEntitled === true,
    terminationKind: TERMINATION_ENDS.find((k) => k === row.terminationKind) ?? null,
    incentiveBonusCents: row.incentiveBonus ? cents(row.incentiveBonus) : 0,
    profitSharingCents: row.profitSharing ? cents(row.profitSharing) : 0,
    sickAllowancesCents: row.sickAllowances ? cents(row.sickAllowances) : 0,
    leaveDaysOwed: row.leaveDaysOwed ? Number(row.leaveDaysOwed) : 0,
  }
}

const PERIOD_SETTINGS = { headcount: true, accidentRateBp: true, mobilityRateBp: true, mobilityPopulation: true, paymentDate: true, paymentMethod: true } as const
function settingsOf(p: { headcount: number; accidentRateBp: number | null; mobilityRateBp: number; mobilityPopulation: number | null; paymentDate: Date | null; paymentMethod: string } | null): PayPeriodSettings | null {
  if (!p || p.accidentRateBp === null) return null
  return { headcount: p.headcount, accidentRateBp: p.accidentRateBp, mobilityRateBp: p.mobilityRateBp, mobilityPopulation: p.mobilityPopulation, paymentDate: calendarDayOf(p.paymentDate), paymentMethod: salaryPaymentMethodOf(p.paymentMethod) }
}

/** Contracts that cover a day of the month, oldest first within an employee. */
async function contractsOfMonth(companyId: string, month: string) {
  const { first, last } = monthBounds(month)
  return prisma.employmentContract.findMany({
    where: { companyId, startDate: { lte: isoDateToUtc(last) }, OR: [{ endDate: null }, { endDate: { gte: isoDateToUtc(first) } }] },
    select: { id: true, employeeId: true, kind: true, executive: true, officerDeathCover: true, startDate: true, endDate: true, monthlyGross: true, workingTimeShare: true, withholdingRateBp: true, benefits: true, idcc: true, agreementCategory: true, agreementCoefficient: true, agreementLevel: true, agreementEchelon: true, agreementWelcomePeriod: true, workingTimeArrangement: true, endReason: true, employee: { select: { firstName: true, lastName: true, birthDate: true, taxCountry: true, healthCoverWaiver: true, healthCoverWaiverProof: true, healthCoverWaiverInAct: true, healthCoverWaiverUntil: true } } },
    orderBy: [{ employee: { lastName: 'asc' } }, { employee: { firstName: 'asc' } }, { employeeId: 'asc' }, { startDate: 'asc' }],
    take: MAX_CONTRACTS,
  })
}

type ContractRow = Awaited<ReturnType<typeof contractsOfMonth>>[number]
const contractView = (c: ContractRow, elements: PayElements): PayContractView => ({
  contractId: c.id,
  employeeId: c.employeeId,
  employeeName: `${c.employee.firstName} ${c.employee.lastName}`,
  kind: contractKindOf(c.kind),
  startDate: calendarDayOf(c.startDate) as string,
  endDate: calendarDayOf(c.endDate),
  elements,
})

export async function loadPayPeriod(companyId: string, query: { month: string }): Promise<PayPeriodView> {
  const { month } = PayPeriodQuerySchema.parse(query)
  const firstDay = isoDateToUtc(monthBounds(month).first)
  const reference = payrollReference(month)
  const [period, before, contracts, elements, entry, payrollSettings, filing, employerHeadcount] = await Promise.all([
    prisma.payrollPeriod.findUnique({
      where: { companyId_month: { companyId, month: firstDay } },
      select: { ...PERIOD_SETTINGS, status: true, source: true, dsnExportedAt: true, payslips: { select: PAYSLIP_SELECT, orderBy: [{ employee: { lastName: 'asc' } }, { employee: { firstName: 'asc' } }], take: MAX_CONTRACTS } },
    }),
    prisma.payrollPeriod.findFirst({ where: { companyId, month: { lt: firstDay }, source: 'kledg' }, select: { ...PERIOD_SETTINGS, month: true }, orderBy: { month: 'desc' } }),
    contractsOfMonth(companyId, month),
    prisma.payElement.findMany({ where: { companyId, month: firstDay }, take: MAX_CONTRACTS }),
    prisma.accountingEntry.findFirst({ where: { companyId, reference }, select: { id: true, status: true, entryNumber: true }, orderBy: { createdAt: 'desc' } }),
    prisma.payrollSettings.findUnique({ where: { companyId }, select: { notifiedAccidentRateBp: true, notifiedAccidentRateFrom: true } }),
    prisma.declarationStatus.findUnique({ where: { companyId_deadlineId: { companyId, deadlineId: `dsn:${month}` } }, select: { filedOn: true } }),
    loadEmployerHeadcount(companyId, Number(month.slice(0, 4))),
  ])
  const notifiedFrom = calendarDayOf(payrollSettings?.notifiedAccidentRateFrom ?? null)
  const notifiedAccidentRate =
    payrollSettings?.notifiedAccidentRateBp !== null && payrollSettings?.notifiedAccidentRateBp !== undefined && notifiedFrom && notifiedFrom <= monthBounds(month).last ? { rateBp: payrollSettings.notifiedAccidentRateBp, from: notifiedFrom } : null
  // The headcount computed for the year (CSS art. L130-1) wins over the one of the month before, which may be of another year.
  const computedHeadcount = employerHeadcount.payslipHeadcount
  const previous = before ? { ...(settingsOf(before) as PayPeriodSettings), paymentDate: null, ...(computedHeadcount !== null ? { headcount: computedHeadcount } : {}) } : null
  const defaults: PayPeriodSettings | null = notifiedAccidentRate
    ? { ...(previous ?? { headcount: computedHeadcount ?? contracts.length, mobilityRateBp: 0, mobilityPopulation: null, paymentDate: null, paymentMethod: 'transfer' as const }), accidentRateBp: notifiedAccidentRate.rateBp }
    : previous
  const byContract = new Map(elements.map((e) => [e.contractId, e]))
  return {
    month,
    status: period ? (period.status === 'closed' ? 'closed' : 'open') : 'none',
    source: period ? (period.source === 'dsn' ? 'dsn' : 'kledg') : null,
    settings: settingsOf(period),
    // A payment date belongs to its month: not carried over; the notified AT/MP rate wins over the one of the month before.
    defaults,
    contracts: contracts.map((c) => contractView(c, elementsOf(byContract.get(c.id)))),
    payslips: (period?.payslips ?? []).map(toPayslipView),
    draft: { reference, status: entry ? (entry.status === 'validated' ? 'validated' : 'draft') : 'none', entryId: entry?.id ?? null, entryNumber: entry?.entryNumber ?? null },
    dsnDeadline: dsnDeadlineOf(month, period?.headcount ?? before?.headcount ?? null, calendarDayOf(period?.paymentDate ?? null)),
    replaceableUntil: monthlyReplaceableUntil(month, period?.headcount ?? before?.headcount ?? null, calendarDayOf(period?.paymentDate ?? null)),
    dsnExportedAt: period?.dsnExportedAt?.toISOString() ?? null,
    dsnFiledOn: calendarDayOf(filing?.filedOn ?? null),
    notifiedAccidentRate,
    employerHeadcount,
    paymentChecks: period
      ? salaryPaymentChecks({
          month,
          paymentDate: calendarDayOf(period.paymentDate),
          // L3242-1 counts the month from the payment before: the one of the month before, when Kledg recorded it.
          previousPaymentDate: before && monthOf(before.month) === previousMonth(month) ? calendarDayOf(before.paymentDate) : null,
          method: salaryPaymentMethodOf(period.paymentMethod),
          payslips: period.payslips.map((p) => ({
            employeeName: `${p.employee.firstName} ${p.employee.lastName}`,
            netPayCents: cents(p.netPay),
            advanceCents: cents(p.advance),
            cashRequested: p.employee.cashPaymentRequested,
            advanceRequested: p.employee.fortnightAdvanceRequested,
            contractKind: p.contract.kind,
          })),
        })
      : [],
  }
}

const MONTHS_LISTED = 60
function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

/**
 * The months of the payroll, most recent first, from the first month computed or imported to the month to work on,
 * and that month: the first one computed in Kledg and not closed, else the month after the last one, else
 * `today`'s month (not before January 2026, the first month Kledg computes).
 */
export async function listPayMonths(companyId: string, today: string): Promise<{ current: string; months: PayMonthView[] }> {
  const periods = await prisma.payrollPeriod.findMany({
    where: { companyId },
    select: { month: true, status: true, source: true, dsnExportedAt: true, _count: { select: { payslips: true } } },
    orderBy: { month: 'asc' },
    take: MONTHS_LISTED * 2,
  })
  const byMonth = new Map(periods.map((p) => [monthOf(p.month), p]))
  const open = periods.find((p) => p.status !== 'closed' && p.source !== 'dsn')
  const last = periods.at(-1)
  const todayMonth = today.slice(0, 7) < FIRST_PAYROLL_MONTH ? FIRST_PAYROLL_MONTH : today.slice(0, 7)
  const current = open ? monthOf(open.month) : last ? nextMonth(monthOf(last.month)) : todayMonth
  const first = periods[0] ? monthOf(periods[0].month) : current
  const end = current > todayMonth ? current : todayMonth
  const months: PayMonthView[] = []
  for (let m = first < end ? first : end; m <= end && months.length < MONTHS_LISTED * 2; m = nextMonth(m)) {
    const p = byMonth.get(m)
    months.push({ month: m, status: p ? (p.status === 'closed' ? 'closed' : 'open') : 'none', source: p ? (p.source === 'dsn' ? 'dsn' : 'kledg') : null, payslips: p?._count.payslips ?? 0, dsnExportedAt: p?.dsnExportedAt?.toISOString() ?? null })
  }
  return { current, months: months.reverse().slice(0, MONTHS_LISTED) }
}

async function periodOf(companyId: string, month: string) {
  return prisma.payrollPeriod.findUnique({ where: { companyId_month: { companyId, month: isoDateToUtc(`${month}-01`) } }, select: { id: true, status: true, source: true, dsnExportedAt: true } })
}

const CLOSED = (month: string) => `La paie de ${month} est clôturée : une correction se fait sur un mois suivant.`

/** A month whose payslips may change: not closed, and no later month computed or imported. */
async function assertChangeable(companyId: string, month: string) {
  const period = await periodOf(companyId, month)
  if (period?.status === 'closed') throw new ConflictError(CLOSED(month))
  const later = await prisma.payrollPeriod.findFirst({ where: { companyId, month: { gt: isoDateToUtc(`${month}-01`) } }, select: { month: true }, orderBy: { month: 'asc' } })
  if (later) throw new ConflictError(`La paie de ${monthOf(later.month)} existe déjà : les cumuls de l’année en dépendent. Supprimez d’abord les mois suivants.`)
  return period
}

export async function savePayElements(companyId: string, input: SavePayElementsBody): Promise<PayContractView> {
  const { month, contractId, elements } = SavePayElementsBodySchema.parse(input)
  const period = await periodOf(companyId, month)
  if (period?.status === 'closed') throw new ConflictError(`La paie de ${month} est clôturée : ses éléments ne changent plus.`)
  const contract = (await contractsOfMonth(companyId, month)).find((c) => c.id === contractId)
  if (!contract) throw new NotFoundError(`Aucun contrat de ce salarié ne couvre ${month}.`)
  if (elements.terminationIndemnityCents > 0 && !elements.terminationKind) {
    throw new ValidationError(
      contract.kind === 'corporate_officer'
        ? 'Indiquez comment le mandat a pris fin : départ contraint (révocation, non-renouvellement imposé) ou autre départ.'
        : 'Indiquez comment le contrat a pris fin : rupture conventionnelle, mise à la retraite ou licenciement.',
    )
  }
  const firstDay = isoDateToUtc(`${month}-01`)
  const data = {
    absenceHours: elements.absenceHours,
    absenceDays: elements.absenceDays,
    weeklyOvertime: elements.weeklyOvertimeHours,
    bonus: centsToDecimal(elements.bonusCents),
    benefitInKind: centsToDecimal(elements.benefitInKindCents),
    meals: elements.meals && elements.meals.count > 0 ? elements.meals : Prisma.DbNull,
    advance: centsToDecimal(elements.advanceCents),
    leaveDaysTaken: elements.leaveDaysTaken,
    endIndemnityOwed: elements.endIndemnityOwed,
    transportPassCost: centsToDecimal(elements.transportPassCostCents),
    terminationIndemnity: centsToDecimal(elements.terminationIndemnityCents),
    terminationConventional: centsToDecimal(elements.terminationIndemnityCents > 0 ? elements.terminationConventionalCents : 0),
    terminationPensionEntitled: elements.terminationIndemnityCents > 0 && elements.terminationKind === 'agreed_termination' && elements.terminationPensionEntitled,
    terminationKind: elements.terminationIndemnityCents > 0 ? elements.terminationKind : null,
    incentiveBonus: centsToDecimal(elements.incentiveBonusCents),
    profitSharing: centsToDecimal(elements.profitSharingCents),
    sickAllowances: centsToDecimal(elements.sickAllowancesCents),
    leaveDaysOwed: elements.leaveDaysOwed > 0 ? elements.leaveDaysOwed : null,
  }
  await prisma.payElement.upsert({ where: { contractId_month: { contractId, month: firstDay } }, create: { companyId, contractId, month: firstDay, ...data }, update: data, select: { id: true } })
  await writeAuditLog('info', `Pay elements of ${month} saved`, { action: 'SAVE_PAY_ELEMENTS', companyId, metadata: { month, contractId } })
  return contractView(contract, elements)
}

export async function computePayPeriod(companyId: string, input: ComputePayPeriodBody): Promise<PayPeriodView> {
  const { month, settings } = ComputePayPeriodBodySchema.parse(input)
  if (month < FIRST_PAYROLL_MONTH) throw new ValidationError('La paie de Kledg commence en janvier 2026 : importez les DSN des mois antérieurs.')
  const existing = await assertChangeable(companyId, month)
  if (existing?.source === 'dsn') throw new ConflictError(`La paie de ${month} vient d’une DSN importée : elle n’est pas recalculée.`)
  const year = month.slice(0, 4)
  const firstDay = isoDateToUtc(`${month}-01`)
  const yearStart = isoDateToUtc(`${year}-01-01`)

  const contracts = await contractsOfMonth(companyId, month)
  // The year to date needs the month before, when a contract covered it.
  const before = previousMonth(month)
  if (before.startsWith(year) && !(await periodOf(companyId, before)) && (await contractsOfMonth(companyId, before)).length) {
    throw new ConflictError(`Calculez ou importez d’abord la paie de ${before} : les cumuls de l’année en dépendent.`)
  }

  const contractIds = contracts.map((c) => c.id)
  const employeeIds = [...new Set(contracts.map((c) => c.employeeId))]
  const [elements, settingsRow, earlier] = await Promise.all([
    prisma.payElement.findMany({ where: { companyId, month: firstDay, contractId: { in: contractIds } } }),
    prisma.payrollSettings.findUnique({ where: { companyId }, select: { previousHeadcounts: true, benefitRevaluationRatesBp: true, healthCoverMonthly: true, healthCoverEmployer: true, healthCoverAct: true, idcc: true } }),
    // Payslips before this month: the year to date of each employee, the gross of each contract.
    prisma.payslip.findMany({
      where: { companyId, OR: [{ employeeId: { in: employeeIds } }, { contractId: { in: contractIds } }], payrollPeriod: { month: { lt: firstDay } } },
      select: { employeeId: true, contractId: true, gross: true, detail: true, payrollPeriod: { select: { month: true } } },
      orderBy: { payrollPeriod: { month: 'asc' } },
      take: 50_000,
    }),
  ])
  // Work stoppages of the contracts begun in the year before the month or later, and the daily allowances recorded on
  // their earlier months (the sick pay continues across months, C. trav. art. D1226-1 to D1226-5).
  const stoppageRows = await prisma.workStoppage.findMany({
    where: { companyId, contractId: { in: contractIds }, lastWorkedDay: { gte: isoDateToUtc(`${Number(year) - 2}-01-01`), lte: isoDateToUtc(monthBounds(month).last) } },
    select: { id: true, contractId: true, reason: true, lastWorkedDay: true, expectedEndDate: true, returnDate: true, certifiedWithin48Hours: true },
    orderBy: { lastWorkedDay: 'asc' },
    take: 5_000,
  })
  const allowanceRows = stoppageRows.length
    ? await prisma.payElement.findMany({ where: { companyId, contractId: { in: [...new Set(stoppageRows.map((s) => s.contractId))] }, month: { lt: firstDay }, sickAllowances: { gt: 0 } }, select: { contractId: true, month: true, sickAllowances: true }, take: 5_000 })
    : []
  const stoppagesByContract = new Map<string, StoppageFacts[]>()
  for (const s of stoppageRows) {
    const lastWorked = calendarDayOf(s.lastWorkedDay) as string
    // The allowances of the months from the one the stoppage starts in, before this month.
    const firstMonth = addIsoDays(lastWorked, 1).slice(0, 7)
    const allowancesBeforeCents = allowanceRows.filter((a) => a.contractId === s.contractId && monthOf(a.month) >= firstMonth).reduce((sum, a) => sum + cents(a.sickAllowances), 0)
    const list = stoppagesByContract.get(s.contractId) ?? []
    list.push({ id: s.id, reason: s.reason, lastWorkedDay: lastWorked, expectedEndDate: calendarDayOf(s.expectedEndDate) as string, returnDate: calendarDayOf(s.returnDate), certifiedWithin48Hours: s.certifiedWithin48Hours, allowancesBeforeCents })
    stoppagesByContract.set(s.contractId, list)
  }
  const elementsByContract = new Map(elements.map((e) => [e.contractId, e]))
  const yearToDate = new Map<string, YearToDate>()
  const contractGross = new Map<string, number>()
  const contractMonths = new Map<string, Array<{ month: string; cents: number }>>()
  for (const p of earlier) {
    contractGross.set(p.contractId, (contractGross.get(p.contractId) ?? 0) + cents(p.gross))
    contractMonths.set(p.contractId, [...(contractMonths.get(p.contractId) ?? []), { month: monthOf(p.payrollPeriod.month), cents: cents(p.gross) }])
    if (p.payrollPeriod.month >= yearStart) yearToDate.set(p.employeeId, parseDetail(p.detail).yearToDate)
  }

  // Computed before the transaction: pure, and a missing rule stops here with its French message.
  const healthCover =
    settingsRow?.healthCoverMonthly && cents(settingsRow.healthCoverMonthly) > 0
      ? { monthlyCents: cents(settingsRow.healthCoverMonthly), employerCents: settingsRow.healthCoverEmployer ? cents(settingsRow.healthCoverEmployer) : 0, act: healthCoverActOf(settingsRow.healthCoverAct) }
      : null
  // The headcounts of the five years before (CSS art. L130-1, II) computed from the contracts and the settings; the
  // list entered in the settings when one of these years is unknown.
  const computedHeadcount = await loadEmployerHeadcount(companyId, Number(year))
  // The month that takes the headcount Kledg computed gives its decimals to the rules that take them (FNAL, AT/MP, forfait social).
  const employer = { ...settings, annualHeadcount: computedHeadcount.payslipHeadcount === settings.headcount ? computedHeadcount.headcount : null, previousHeadcounts: computedHeadcount.previousFiveYears ?? settingsRow?.previousHeadcounts ?? [], benefitRevaluationRatesBp: settingsRow?.benefitRevaluationRatesBp ?? [], healthCover }
  const office = contracts.some((c) => c.kind === 'corporate_officer') ? officerOffice((await prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true } }))?.legalType) : null
  if (contracts.some((c) => c.kind === 'corporate_officer') && !office) throw new ValidationError(OFFICER_FORMS)
  const computed: Array<{ contract: ContractRow; payslip: Payslip }> = []
  for (const c of contracts) {
    const payslip = computePayslip({
      month,
      contract: {
        kind: contractKindOf(c.kind),
        ...(office && { office }),
        executive: c.executive,
        officerDeathCover: c.officerDeathCover,
        startDate: calendarDayOf(c.startDate) as string,
        endDate: calendarDayOf(c.endDate),
        monthlyGrossCents: cents(c.monthlyGross),
        workingTimeShare: Number(c.workingTimeShare),
        withholdingRateBp: c.withholdingRateBp,
        benefits: benefitsOf(c.benefits),
        idcc: effectiveIdcc(c.idcc, settingsRow?.idcc),
        classification: classificationOf(c),
        endReason: c.endReason,
      },
      employer,
      elements: elementsOf(elementsByContract.get(c.id)),
      yearToDate: yearToDate.get(c.employeeId) ?? EMPTY_YEAR_TO_DATE,
      contractGrossToDateCents: contractGross.get(c.id) ?? 0,
      taxDomicileAbroad: taxDomicileAbroad(c.employee.taxCountry),
      healthCoverWaiver: healthCoverWaiverOf({ ...c.employee, healthCoverWaiverUntil: calendarDayOf(c.employee.healthCoverWaiverUntil) }),
      stoppages: stoppagesByContract.get(c.id) ?? [],
      employeeBirthDate: calendarDayOf(c.employee.birthDate),
      previousPay: previousPayOf(contractMonths.get(c.id) ?? [], month, calendarDayOf(c.endDate)),
    })
    // Two contracts of the same employee in the month: the second continues the year of the first.
    yearToDate.set(c.employeeId, payslip.yearToDate)
    computed.push({ contract: c, payslip })
  }

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:payroll-period:${companyId}:${month}`}))`
    const current = await tx.payrollPeriod.findUnique({ where: { companyId_month: { companyId, month: firstDay } }, select: { status: true } })
    if (current?.status === 'closed') throw new ConflictError(CLOSED(month))
    // Computed again, the month needs a new DSN before it closes.
    const data = { headcount: settings.headcount, accidentRateBp: settings.accidentRateBp, mobilityRateBp: settings.mobilityRateBp, mobilityPopulation: settings.mobilityPopulation, paymentDate: settings.paymentDate ? isoDateToUtc(settings.paymentDate) : null, paymentMethod: settings.paymentMethod, dsnExportedAt: null }
    const period = await tx.payrollPeriod.upsert({ where: { companyId_month: { companyId, month: firstDay } }, create: { companyId, month: firstDay, source: 'kledg', ...data }, update: data, select: { id: true } })
    await tx.payslip.deleteMany({ where: { companyId, payrollPeriodId: period.id } })
    if (computed.length) {
      await tx.payslip.createMany({
        data: computed.map(({ contract, payslip }) => ({
          companyId,
          payrollPeriodId: period.id,
          employeeId: contract.employeeId,
          contractId: contract.id,
          gross: centsToDecimal(payslip.grossCents),
          employeeContributions: centsToDecimal(payslip.employeeContributionsCents),
          employerContributions: centsToDecimal(payslip.employerContributionsCents),
          taxable: centsToDecimal(payslip.taxableCents),
          withholding: centsToDecimal(payslip.withholdingCents),
          benefitsInKind: centsToDecimal(payslip.benefitsInKindCents),
          advance: centsToDecimal(payslip.advanceCents),
          exempt: centsToDecimal(payslip.exemptItems.reduce((sum, i) => sum + i.amountCents, 0)),
          netPay: centsToDecimal(payslip.netPayCents),
          employerCost: centsToDecimal(payslip.employerCostCents),
          detail: detailOf(payslip) as object,
        })),
      })
    }
  })

  await writeAuditLog('info', `Pay period ${month} computed`, { action: 'COMPUTE_PAY_PERIOD', companyId, metadata: { month, payslips: computed.length } })
  return loadPayPeriod(companyId, { month })
}

export async function closePayPeriod(companyId: string, input: MonthBody): Promise<PayPeriodView> {
  const { month } = MonthBodySchema.parse(input)
  const period = await periodOf(companyId, month)
  if (!period) throw new ConflictError(`La paie de ${month} n’a pas été calculée : calculez-la avant de la clôturer.`)
  if (period.status === 'closed') throw new ConflictError(`La paie de ${month} est déjà clôturée.`)
  const open = await prisma.payrollPeriod.findFirst({ where: { companyId, status: 'open', month: { lt: isoDateToUtc(`${month}-01`) } }, select: { month: true }, orderBy: { month: 'asc' } })
  if (open) throw new ConflictError(`Clôturez d’abord la paie de ${monthOf(open.month)}.`)
  // The DSN of the month is due with its pay (CSS art. L133-5-3): a month computed in Kledg closes once it is exported.
  if (period.source === 'kledg' && period.dsnExportedAt === null) throw new ConflictError(`Exportez la DSN de ${month} avant de clôturer le mois : une fois clôturé, il ne change plus.`)
  await prisma.payrollPeriod.update({ where: { id: period.id }, data: { status: 'closed', closedAt: new Date() } })
  await writeAuditLog('info', `Pay period ${month} closed`, { action: 'CLOSE_PAY_PERIOD', companyId, metadata: { month } })
  return loadPayPeriod(companyId, { month })
}

/**
 * Reopens a month closed by its DSN, to correct it before its due date: computed again, its DSN is exported again
 * and replaces the one sent (annule et remplace intégral, cahier technique §1.4.3.3). Only the last month of the
 * payroll, computed in Kledg, until the day before the due date of its DSN; after it, a correction goes into the pay
 * of a later month. The files already exported stay in dsn_files.
 */
export async function reopenPayPeriod(companyId: string, input: MonthBody, options: { now?: Date } = {}): Promise<PayPeriodView> {
  const { month } = MonthBodySchema.parse(input)
  const firstDay = isoDateToUtc(`${month}-01`)
  const period = await prisma.payrollPeriod.findUnique({ where: { companyId_month: { companyId, month: firstDay } }, select: { id: true, status: true, source: true, headcount: true, paymentDate: true } })
  if (!period || period.status !== 'closed') throw new ConflictError(`La paie de ${month} n’est pas clôturée.`)
  if (period.source === 'dsn') throw new ConflictError(`La paie de ${month} vient d’une DSN importée : elle ne se rouvre pas dans Kledg.`)
  const later = await prisma.payrollPeriod.findFirst({ where: { companyId, month: { gt: firstDay } }, select: { month: true }, orderBy: { month: 'asc' } })
  if (later) throw new ConflictError(`La paie de ${monthOf(later.month)} existe déjà : corrigez ${month} dans la paie d’un mois suivant.`)
  const until = monthlyReplaceableUntil(month, period.headcount, calendarDayOf(period.paymentDate))
  const today = parisIsoDay(options.now ?? new Date())
  if (until && today > until) throw new ConflictError(`La DSN de ${month} ne se remplace plus après le ${formatIsoDateFr(until)} (veille de son échéance) : corrigez ce mois dans la paie d’un mois suivant.`)
  await prisma.payrollPeriod.update({ where: { id: period.id }, data: { status: 'open', closedAt: null }, select: { id: true } })
  await writeAuditLog('info', `Pay period ${month} reopened`, { action: 'REOPEN_PAY_PERIOD', companyId, metadata: { month, replaceableUntil: until } })
  return loadPayPeriod(companyId, { month })
}

/** Deletes the payslips of an open month that no later month follows; its pay elements stay. */
export async function deletePayPeriod(companyId: string, input: MonthBody): Promise<PayPeriodView> {
  const { month } = MonthBodySchema.parse(input)
  const period = await assertChangeable(companyId, month)
  if (!period) throw new ConflictError(`La paie de ${month} n’a pas été calculée : il n’y a pas de bulletins à supprimer.`)
  await prisma.payrollPeriod.delete({ where: { id: period.id } })
  await writeAuditLog('info', `Pay period ${month} deleted`, { action: 'DELETE_PAY_PERIOD', companyId, metadata: { month } })
  return loadPayPeriod(companyId, { month })
}

/** The stored payslips of a month, for the payroll entry and the DSN; a conflict (409) when the month was never computed. */
export async function payslipsOfMonth(companyId: string, month: string) {
  const view = await loadPayPeriod(companyId, { month })
  if (view.status === 'none') throw new ConflictError(`La paie de ${month} n’a pas été calculée : calculez-la d’abord.`)
  return view
}

export async function loadPayslip(companyId: string, payslipId: string): Promise<PayslipView> {
  const row = await prisma.payslip.findFirst({ where: { id: payslipId, companyId }, select: PAYSLIP_SELECT })
  if (!row) throw new NotFoundError('Bulletin introuvable')
  return toPayslipView(row)
}
