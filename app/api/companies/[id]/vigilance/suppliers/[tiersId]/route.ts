import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { saveSupplierVigilance } from '@/lib/vigilance/manage-vigilance.service'
import { VIGILANCE_WRITE } from '@/lib/vigilance/permissions'
import { SupplierVigilanceBodySchema } from '@/lib/vigilance/schemas'

/**
 * PUT /api/companies/[id]/vigilance/suppliers/[tiersId] { notConcerned?, registrationNotRequired?, note? }: what the
 * user says of a supplier for the obligation of vigilance. Fields left out keep their value.
 */
export const PUT = companyRoute({ company: fromParam(), permission: VIGILANCE_WRITE, body: SupplierVigilanceBodySchema }, async ({ companyId, params, body }) =>
  NextResponse.json(await saveSupplierVigilance(companyId, params.tiersId as string, body)),
)
