import { NextResponse } from 'next/server'
import { companyRoute, fromResource } from '@/lib/api/route'
import { companyOfAnalyticTag } from '@/lib/api/resources'
import { UpdateAnalyticBodySchema, deleteAnalyticTag, updateAnalyticTag } from '@/lib/analytics/manage-analytics.service'

/** PATCH /api/analytics/tags/[id] { name?, archived? }: renames a tag, archives it or brings it back. */
export const PATCH = companyRoute(
  { company: fromResource(companyOfAnalyticTag), permission: { ledger: ['manage'] }, body: UpdateAnalyticBodySchema },
  async ({ companyId, params, body }) => NextResponse.json(await updateAnalyticTag(companyId, params.id as string, body)),
)

/** DELETE /api/analytics/tags/[id]: deletes a tag no line uses (409 otherwise: archive it). */
export const DELETE = companyRoute({ company: fromResource(companyOfAnalyticTag), permission: { ledger: ['manage'] } }, async ({ companyId, params }) => {
  await deleteAnalyticTag(companyId, params.id as string)
  return new NextResponse(null, { status: 204 })
})
