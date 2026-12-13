import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { savePayElements } from '@/lib/payroll/pay-period.service'
import { PAYROLL_WRITE } from '@/lib/payroll/permissions'
import { SavePayElementsBodySchema } from '@/lib/payroll/schemas'

/** PUT /api/companies/[id]/payroll/elements { month, contractId, elements }: the variable elements of a contract for a month. */
export const PUT = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, body: SavePayElementsBodySchema },
  async ({ companyId, body }) => NextResponse.json(await savePayElements(companyId, body)),
)
