import { NextResponse } from 'next/server'
import { companyRoute } from '@/lib/api/route'
import { payrollCompany } from '@/lib/payroll/feature'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { computePayPeriod, deletePayPeriod, loadPayPeriod } from '@/lib/payroll/pay-period.service'
import { PAYROLL_READ, PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { ComputePayPeriodBodySchema, PayPeriodQuerySchema } from '@/lib/payroll/schemas'

/** GET /api/companies/[id]/payroll/periods?month=2026-03: the inputs of the month, its contracts and elements, its payslips and the draft entry. */
export const GET = companyRoute(
  { company: payrollCompany(), permission: PAYROLL_READ, query: PayPeriodQuerySchema },
  async ({ companyId, query }) => NextResponse.json(await loadPayPeriod(companyId, query), { headers: NO_CACHE_HEADERS }),
)

/** PUT /api/companies/[id]/payroll/periods { month, settings }: saves the inputs and computes the payslips of the month again. */
export const PUT = companyRoute(
  { company: payrollCompany(), permission: PAYROLL_WRITE, body: ComputePayPeriodBodySchema },
  async ({ companyId, body }) => NextResponse.json(await computePayPeriod(companyId, body)),
)

/** DELETE /api/companies/[id]/payroll/periods?month=2026-03: deletes the payslips of the last month, when it is open. */
export const DELETE = companyRoute(
  { company: payrollCompany(), permission: PAYROLL_WRITE, query: PayPeriodQuerySchema },
  async ({ companyId, query }) => NextResponse.json(await deletePayPeriod(companyId, query)),
)
