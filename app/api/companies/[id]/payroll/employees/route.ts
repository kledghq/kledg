import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { createEmployee, listEmployees } from '@/lib/payroll/manage-employees.service'
import { PAYROLL_READ, PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { CreateEmployeeBodySchema } from '@/lib/payroll/schemas'

/** GET /api/companies/[id]/payroll/employees: the employees of the payroll draft with their contracts. */
export const GET = companyRoute({ company: fromParam(), permission: PAYROLL_READ }, async ({ companyId }) => NextResponse.json(await listEmployees(companyId), { headers: NO_CACHE_HEADERS }))

/** POST /api/companies/[id]/payroll/employees { firstName, lastName, jobTitle, contract }: an employee and its contract. */
export const POST = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, body: CreateEmployeeBodySchema },
  async ({ companyId, body }) => NextResponse.json(await createEmployee(companyId, body), { status: 201 }),
)
