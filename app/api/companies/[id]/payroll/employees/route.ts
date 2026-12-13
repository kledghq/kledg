import { NextResponse } from 'next/server'
import { companyRoute } from '@/lib/api/route'
import { payrollCompany } from '@/lib/payroll/feature'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { createEmployee, listEmployees, updateEmployee } from '@/lib/payroll/manage-employees.service'
import { PAYROLL_READ, PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { CreateEmployeeBodySchema, UpdateEmployeeBodySchema } from '@/lib/payroll/schemas'

/** GET /api/companies/[id]/payroll/employees: the employees with their identity and contracts. */
export const GET = companyRoute({ company: payrollCompany(), permission: PAYROLL_READ }, async ({ companyId }) => NextResponse.json(await listEmployees(companyId), { headers: NO_CACHE_HEADERS }))

/** POST /api/companies/[id]/payroll/employees { firstName, lastName, ..., contract }: an employee and its contract. */
export const POST = companyRoute(
  { company: payrollCompany(), permission: PAYROLL_WRITE, body: CreateEmployeeBodySchema },
  async ({ companyId, body }) => NextResponse.json(await createEmployee(companyId, body), { status: 201 }),
)

/** PATCH /api/companies/[id]/payroll/employees { employeeId, ..., contract?: { contractId, ... } }: changes an employee and one of its contracts. */
export const PATCH = companyRoute(
  { company: payrollCompany(), permission: PAYROLL_WRITE, body: UpdateEmployeeBodySchema },
  async ({ companyId, body }) => NextResponse.json(await updateEmployee(companyId, body)),
)
