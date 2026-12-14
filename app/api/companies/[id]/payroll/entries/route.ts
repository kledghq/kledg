import { NextResponse } from 'next/server'
import { companyRoute } from '@/lib/api/route'
import { payrollCompany } from '@/lib/payroll/feature'
import { PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { preparePayrollEntry } from '@/lib/payroll/prepare-payroll-entry.service'
import { PayrollEntryBodySchema } from '@/lib/payroll/schemas'

/** POST /api/companies/[id]/payroll/entries { month }: the payroll of the month as a DRAFT entry, never validated. Idempotent. */
export const POST = companyRoute(
  { company: payrollCompany(), permission: PAYROLL_WRITE, body: PayrollEntryBodySchema },
  async ({ companyId, body }) => {
    const result = await preparePayrollEntry(companyId, body)
    return NextResponse.json(result, { status: result.status === 'created' || result.status === 'replaced' ? 201 : 200 })
  },
)
