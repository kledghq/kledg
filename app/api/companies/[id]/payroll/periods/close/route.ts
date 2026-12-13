import { NextResponse } from 'next/server'
import { companyRoute } from '@/lib/api/route'
import { payrollCompany } from '@/lib/payroll/feature'
import { closePayPeriod } from '@/lib/payroll/pay-period.service'
import { PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { MonthBodySchema } from '@/lib/payroll/schemas'

/** POST /api/companies/[id]/payroll/periods/close { month }: closes the month; its payslips no longer change. */
export const POST = companyRoute(
  { company: payrollCompany(), permission: PAYROLL_WRITE, body: MonthBodySchema },
  async ({ companyId, body }) => NextResponse.json(await closePayPeriod(companyId, body)),
)
