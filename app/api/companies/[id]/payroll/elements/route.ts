import { NextResponse } from 'next/server'
import { companyRoute } from '@/lib/api/route'
import { payrollCompany } from '@/lib/payroll/feature'
import { savePayElements } from '@/lib/payroll/pay-period.service'
import { PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { SavePayElementsBodySchema } from '@/lib/payroll/schemas'

/** PUT /api/companies/[id]/payroll/elements { month, contractId, elements }: the variable elements of a contract for a month. */
export const PUT = companyRoute(
  { company: payrollCompany(), permission: PAYROLL_WRITE, body: SavePayElementsBodySchema },
  async ({ companyId, body }) => NextResponse.json(await savePayElements(companyId, body)),
)
