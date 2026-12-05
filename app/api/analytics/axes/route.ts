import { NextResponse } from 'next/server'
import { companyRoute, fromBody, fromQuery } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { CreateAxisBodySchema, createAnalyticAxis, listAnalyticAxes } from '@/lib/analytics/manage-analytics.service'

/** GET /api/analytics/axes?companyId=: the analytic axes with their tags and the number of lines each tag splits. */
export const GET = companyRoute({ company: fromQuery(), permission: { entries: ['read'] } }, async ({ companyId }) =>
  NextResponse.json(await listAnalyticAxes(companyId), { headers: NO_CACHE_HEADERS }),
)

/** POST /api/analytics/axes { companyId, name, tags? }: a new axis (Projet, Activité...), with its first tags. */
export const POST = companyRoute(
  { company: fromBody(), permission: { ledger: ['manage'] }, body: CreateAxisBodySchema },
  async ({ companyId, body }) => NextResponse.json(await createAnalyticAxis(companyId, body), { status: 201 }),
)
