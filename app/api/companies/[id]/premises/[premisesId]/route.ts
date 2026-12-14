import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { deletePremises, updatePremises } from '@/lib/premises/manage-premises.service'
import { PREMISES_WRITE } from '@/lib/premises/permissions'
import { PremisesBodySchema } from '@/lib/premises/schemas'

/** PUT /api/companies/[id]/premises/[premisesId]: replaces what is recorded of a premises. */
export const PUT = companyRoute({ company: fromParam(), permission: PREMISES_WRITE, body: PremisesBodySchema }, async ({ companyId, params, body }) =>
  NextResponse.json(await updatePremises(companyId, params.premisesId as string, body)),
)

/** DELETE /api/companies/[id]/premises/[premisesId]: removes a premises. */
export const DELETE = companyRoute({ company: fromParam(), permission: PREMISES_WRITE }, async ({ companyId, params }) => {
  await deletePremises(companyId, params.premisesId as string)
  return new NextResponse(null, { status: 204 })
})
