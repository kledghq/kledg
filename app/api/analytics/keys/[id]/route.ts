import { NextResponse } from 'next/server'
import { companyRoute, fromResource } from '@/lib/api/route'
import { companyOfAnalyticKey } from '@/lib/api/resources'
import { UpdateKeyBodySchema, deleteAnalyticKey, updateAnalyticKey } from '@/lib/analytics/manage-keys.service'

/** PATCH /api/analytics/keys/[id] { name?, shares?, archived? }: renames a key, replaces its split, archives it or brings it back. */
export const PATCH = companyRoute(
  { company: fromResource(companyOfAnalyticKey), permission: { ledger: ['manage'] }, body: UpdateKeyBodySchema },
  async ({ companyId, params, body }) => NextResponse.json(await updateAnalyticKey(companyId, params.id as string, body)),
)

/** DELETE /api/analytics/keys/[id]: deletes a key no rule uses (409 otherwise). Lines it split keep their tags. */
export const DELETE = companyRoute({ company: fromResource(companyOfAnalyticKey), permission: { ledger: ['manage'] } }, async ({ companyId, params }) => {
  await deleteAnalyticKey(companyId, params.id as string)
  return new NextResponse(null, { status: 204 })
})
