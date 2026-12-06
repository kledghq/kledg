import { NextResponse } from 'next/server'
import { companyRoute, fromResource } from '@/lib/api/route'
import { companyOfAnalyticAxis } from '@/lib/api/resources'
import { UpdateAnalyticBodySchema, deleteAnalyticAxis, updateAnalyticAxis } from '@/lib/analytics/manage-analytics.service'

/** PATCH /api/analytics/axes/[id] { name?, archived? }: renames an axis, archives it or brings it back. */
export const PATCH = companyRoute(
  { company: fromResource(companyOfAnalyticAxis), permission: { ledger: ['manage'] }, body: UpdateAnalyticBodySchema },
  async ({ companyId, params, body }) => NextResponse.json(await updateAnalyticAxis(companyId, params.id as string, body)),
)

/** DELETE /api/analytics/axes/[id]: deletes an axis whose tags split no line (409 otherwise: archive it). */
export const DELETE = companyRoute({ company: fromResource(companyOfAnalyticAxis), permission: { ledger: ['manage'] } }, async ({ companyId, params }) => {
  await deleteAnalyticAxis(companyId, params.id as string)
  return new NextResponse(null, { status: 204 })
})
