/**
 * Employees of the payroll draft and their employment contracts
 * (docs/paie.md). An employee is created with the contract its payslips
 * are computed from, in one transaction. Bounded list, scoped by company.
 */

import { prisma } from '@/lib/prisma'
import { writeAuditLog } from '@/lib/audit'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
import { CreateEmployeeBodySchema, type CreateEmployeeBody } from './schemas'

/** Employees listed at most (the draft has no paging yet). */
const MAX_EMPLOYEES = 500

export interface EmployeeContractView {
  id: string
  kind: 'permanent' | 'fixed_term'
  executive: boolean
  startDate: string
  endDate: string | null
  monthlyGrossCents: number
  workingTimeShare: number
  withholdingRateBp: number | null
}

export interface EmployeeView {
  id: string
  firstName: string
  lastName: string
  jobTitle: string | null
  contracts: EmployeeContractView[]
}

const SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  jobTitle: true,
  contracts: {
    select: { id: true, kind: true, executive: true, startDate: true, endDate: true, monthlyGross: true, workingTimeShare: true, withholdingRateBp: true },
    orderBy: { startDate: 'desc' as const },
    take: 20,
  },
} as const

type Row = { id: string; firstName: string; lastName: string; jobTitle: string | null; contracts: Array<{ id: string; kind: string; executive: boolean; startDate: Date; endDate: Date | null; monthlyGross: { toString(): string }; workingTimeShare: { toString(): string }; withholdingRateBp: number | null }> }

function toView(row: Row): EmployeeView {
  return {
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    jobTitle: row.jobTitle,
    contracts: row.contracts.map((c) => ({
      id: c.id,
      kind: c.kind === 'fixed_term' ? 'fixed_term' : 'permanent',
      executive: c.executive,
      startDate: calendarDayOf(c.startDate) as string,
      endDate: calendarDayOf(c.endDate),
      monthlyGrossCents: parseCents(c.monthlyGross) ?? 0,
      workingTimeShare: Number(c.workingTimeShare),
      withholdingRateBp: c.withholdingRateBp,
    })),
  }
}

export async function listEmployees(companyId: string): Promise<{ employees: EmployeeView[] }> {
  const rows = await prisma.employee.findMany({ where: { companyId }, select: SELECT, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }], take: MAX_EMPLOYEES })
  return { employees: rows.map(toView) }
}

export async function createEmployee(companyId: string, input: CreateEmployeeBody): Promise<EmployeeView> {
  const body = CreateEmployeeBodySchema.parse(input)
  const c = body.contract
  const row = await prisma.employee.create({
    data: {
      companyId,
      firstName: body.firstName,
      lastName: body.lastName,
      jobTitle: body.jobTitle,
      contracts: {
        create: {
          companyId,
          kind: c.kind,
          executive: c.executive,
          startDate: isoDateToUtc(c.startDate),
          endDate: c.endDate ? isoDateToUtc(c.endDate) : null,
          monthlyGross: centsToDecimal(c.monthlyGrossCents),
          workingTimeShare: c.workingTimeShare,
          withholdingRateBp: c.withholdingRateBp,
        },
      },
    },
    select: SELECT,
  })
  // Ids only: names and pay are personal data.
  await writeAuditLog('info', 'Employee created', { action: 'CREATE_EMPLOYEE', companyId, metadata: { employeeId: row.id, contractId: row.contracts[0]?.id } })
  return toView(row)
}
