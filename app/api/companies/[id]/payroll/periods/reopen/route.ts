import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { reopenPayPeriod } from '@/lib/payroll/pay-period.service'
import { PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { MonthBodySchema } from '@/lib/payroll/schemas'

/** POST /api/companies/[id]/payroll/periods/reopen { month }: reopens the last month, closed by its DSN, until the day before the DSN is due, to correct it and replace its DSN. */
export const POST = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, body: MonthBodySchema },
  async ({ companyId, body }) => NextResponse.json(await reopenPayPeriod(companyId, body)),
)
