import { NextResponse } from 'next/server'
import { companyRoute, fromResource } from '@/lib/api/route'
import { companyOfAnalyticAxis } from '@/lib/api/resources'
import { CreateTagBodySchema, createAnalyticTag } from '@/lib/analytics/manage-analytics.service'

/** POST /api/analytics/axes/[id]/tags { name }: a new tag on an axis that is not archived. */
export const POST = companyRoute(
  { company: fromResource(companyOfAnalyticAxis), permission: { ledger: ['manage'] }, body: CreateTagBodySchema },
  async ({ companyId, params, body }) => NextResponse.json(await createAnalyticTag(companyId, params.id as string, body), { status: 201 }),
)
