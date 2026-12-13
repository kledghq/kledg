/**
 * A pay period of the payroll draft (docs/paie.md): the month's inputs that
 * @kledg/law asks for (hourly SMIC, notified AT/MP rate, versement mobilité
 * rate, headcount), and the payslip of every contract that covers the
 * whole month, computed by computePayslip and stored with its lines.
 *
 * Computing a month again replaces its payslips in one transaction, under
 * an advisory lock per company and month, so two computations never leave
 * a mix of both. Contracts that start or end within the month are listed as
 * skipped: the draft does not prorate a month (docs/paie.md, not covered).
 */

import { prisma } from '@/lib/prisma'
import { ConflictError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { calendarDayOf, isoDateToUtc, lastDayOfMonth } from '@/lib/utils/date'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { computePayslip, type Payslip, type PayslipLine } from './compute-payslip'
import { ComputePayPeriodBodySchema, PayPeriodQuerySchema, type ComputePayPeriodBody, type PayPeriodSettings } from './schemas'

/** Contracts computed at most in one month (the draft has no batching yet). */
const MAX_CONTRACTS = 500

export interface PayslipView {
  id: string
  employeeId: string
  contractId: string
  employeeName: string
  grossCents: number
  employeeContributionsCents: number
  employerContributionsCents: number
  taxableCents: number
  withholdingCents: number
  netPayCents: number
  employerCostCents: number
  lines: PayslipLine[]
  notes: string[]
}

export interface PayPeriodView {
  month: string
  settings: PayPeriodSettings | null
  payslips: PayslipView[]
  skipped: Array<{ contractId: string; employeeName: string; reason: string }>
  draft: { reference: string; status: 'none' | 'draft' | 'validated'; entryId: string | null; entryNumber: string | null }
}

export const payrollReference = (month: string) => `PAIE-${month}`

export const monthBounds = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  const last = `${month}-${String(lastDayOfMonth(y, m)).padStart(2, '0')}`
  return { first: `${month}-01`, last }
}

type StoredDetail = { lines: PayslipLine[]; notes: string[] }
function parseDetail(json: unknown): StoredDetail {
  const d = (json ?? {}) as Partial<StoredDetail>
  return { lines: Array.isArray(d.lines) ? d.lines : [], notes: Array.isArray(d.notes) ? d.notes : [] }
}

const cents = (v: { toString(): string }) => parseCents(v) ?? 0

export async function loadPayPeriod(companyId: string, query: { month: string }): Promise<PayPeriodView> {
  const { month } = PayPeriodQuerySchema.parse(query)
  const { first } = monthBounds(month)
  const reference = payrollReference(month)
  const [period, entry] = await Promise.all([
    prisma.payrollPeriod.findUnique({
      where: { companyId_month: { companyId, month: isoDateToUtc(first) } },
      select: {
        hourlySmic: true,
        headcount: true,
        elevenOrMore: true,
        accidentRateBp: true,
        mobilityRateBp: true,
        mobilityPopulation: true,
        payslips: {
          select: {
            id: true,
            employeeId: true,
            contractId: true,
            gross: true,
            employeeContributions: true,
            employerContributions: true,
            taxable: true,
            withholding: true,
            netPay: true,
            employerCost: true,
            detail: true,
            employee: { select: { firstName: true, lastName: true } },
          },
          orderBy: [{ employee: { lastName: 'asc' } }, { employee: { firstName: 'asc' } }],
          take: MAX_CONTRACTS,
        },
      },
    }),
    prisma.accountingEntry.findFirst({ where: { companyId, reference }, select: { id: true, status: true, entryNumber: true }, orderBy: { createdAt: 'desc' } }),
  ])
  return {
    month,
    settings: period
      ? {
          hourlySmicCents: cents(period.hourlySmic),
          headcount: period.headcount,
          elevenOrMore: period.elevenOrMore,
          accidentRateBp: period.accidentRateBp,
          mobilityRateBp: period.mobilityRateBp,
          mobilityPopulation: period.mobilityPopulation,
        }
      : null,
    payslips: (period?.payslips ?? []).map((p) => ({
      id: p.id,
      employeeId: p.employeeId,
      contractId: p.contractId,
      employeeName: `${p.employee.firstName} ${p.employee.lastName}`,
      grossCents: cents(p.gross),
      employeeContributionsCents: cents(p.employeeContributions),
      employerContributionsCents: cents(p.employerContributions),
      taxableCents: cents(p.taxable),
      withholdingCents: cents(p.withholding),
      netPayCents: cents(p.netPay),
      employerCostCents: cents(p.employerCost),
      ...parseDetail(p.detail),
    })),
    skipped: [],
    draft: { reference, status: entry ? (entry.status === 'validated' ? 'validated' : 'draft') : 'none', entryId: entry?.id ?? null, entryNumber: entry?.entryNumber ?? null },
  }
}

export async function computePayPeriod(companyId: string, input: ComputePayPeriodBody): Promise<PayPeriodView> {
  const { month, settings } = ComputePayPeriodBodySchema.parse(input)
  const { first, last } = monthBounds(month)
  const firstDay = isoDateToUtc(first)
  const lastDay = isoDateToUtc(last)

  const contracts = await prisma.employmentContract.findMany({
    where: { companyId, startDate: { lte: lastDay }, OR: [{ endDate: null }, { endDate: { gte: firstDay } }] },
    select: { id: true, employeeId: true, kind: true, executive: true, startDate: true, endDate: true, monthlyGross: true, workingTimeShare: true, withholdingRateBp: true, employee: { select: { firstName: true, lastName: true } } },
    take: MAX_CONTRACTS,
  })

  // Computed before the transaction: pure, and a missing rule stops here with its French message.
  const skipped: PayPeriodView['skipped'] = []
  const computed: Array<{ contract: (typeof contracts)[number]; payslip: Payslip }> = []
  for (const c of contracts) {
    const employeeName = `${c.employee.firstName} ${c.employee.lastName}`
    const start = calendarDayOf(c.startDate) as string
    const end = calendarDayOf(c.endDate)
    if (start > first || (end !== null && end < last)) {
      skipped.push({ contractId: c.id, employeeName, reason: 'Entrée ou sortie en cours de mois : le brouillon ne calcule pas les mois incomplets.' })
      continue
    }
    const payslip = computePayslip({
      month,
      contract: {
        kind: c.kind === 'fixed_term' ? 'fixed_term' : 'permanent',
        executive: c.executive,
        monthlyGrossCents: cents(c.monthlyGross),
        workingTimeShare: Number(c.workingTimeShare),
        withholdingRateBp: c.withholdingRateBp,
      },
      employer: settings,
    })
    computed.push({ contract: c, payslip })
  }

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:payroll-period:${companyId}:${month}`}))`
    const data = {
      hourlySmic: centsToDecimal(settings.hourlySmicCents),
      headcount: settings.headcount,
      elevenOrMore: settings.elevenOrMore,
      accidentRateBp: settings.accidentRateBp,
      mobilityRateBp: settings.mobilityRateBp,
      mobilityPopulation: settings.mobilityPopulation,
    }
    const period = await tx.payrollPeriod.upsert({
      where: { companyId_month: { companyId, month: firstDay } },
      create: { companyId, month: firstDay, ...data },
      update: data,
      select: { id: true },
    })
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
          netPay: centsToDecimal(payslip.netPayCents),
          employerCost: centsToDecimal(payslip.employerCostCents),
          detail: { lines: payslip.lines, notes: payslip.notes } as object,
        })),
      })
    }
  })

  await writeAuditLog('info', `Pay period ${month} computed`, { action: 'COMPUTE_PAY_PERIOD', companyId, metadata: { month, payslips: computed.length, skipped: skipped.length } })
  const view = await loadPayPeriod(companyId, { month })
  return { ...view, skipped }
}

/** The stored payslips of a month, for the payroll entry; a conflict (409) when the month was never computed. */
export async function payslipsOfMonth(companyId: string, month: string) {
  const view = await loadPayPeriod(companyId, { month })
  if (!view.settings) throw new ConflictError(`La paie de ${month} n’a pas été calculée : calculez-la avant de préparer l’écriture.`)
  return view
}
