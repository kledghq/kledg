import { NextResponse } from 'next/server'
import { companyRoute, fromResource } from '@/lib/api/route'
import { companyOfAnalyticAxis } from '@/lib/api/resources'
import { CreateKeyBodySchema, createAnalyticKey } from '@/lib/analytics/manage-keys.service'

/** POST /api/analytics/axes/[id]/keys { name, shares: [{ tagId, percent }] }: a new allocation key of the axis, 100 % in all. */
export const POST = companyRoute(
  { company: fromResource(companyOfAnalyticAxis), permission: { ledger: ['manage'] }, body: CreateKeyBodySchema },
  async ({ companyId, params, body }) => NextResponse.json(await createAnalyticKey(companyId, params.id as string, body), { status: 201 }),
)
