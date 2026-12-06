import { NextResponse } from 'next/server'
import { companyRoute, fromResource } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { companyOfEntry } from '@/lib/api/resources'
import { SetEntryAnalyticsBodySchema, getEntryAnalytics, setEntryAnalytics } from '@/lib/analytics/set-entry-analytics.service'

/** GET /api/entries/[id]/analytics: the lines with their analytic tags, the axes to choose from, the last changes. */
export const GET = companyRoute({ company: fromResource(companyOfEntry), permission: { entries: ['read'] } }, async ({ companyId, params }) =>
  NextResponse.json(await getEntryAnalytics(companyId, params.id as string), { headers: NO_CACHE_HEADERS }),
)

/**
 * PUT /api/entries/[id]/analytics { lines: [{ lineId, axes: [{ axisId, shares: [{ tagId, amountCents | percent }] }] }] }:
 * replaces the tags of the given lines on the given axes, on a draft or a
 * validated entry (tags are outside the ledger); refused once the fiscal
 * year is closed (409). Every change is logged with the shares before and after.
 */
export const PUT = companyRoute(
  { company: fromResource(companyOfEntry), permission: { entries: ['update'] }, body: SetEntryAnalyticsBodySchema },
  async ({ companyId, params, body }) => NextResponse.json(await setEntryAnalytics(companyId, params.id as string, body)),
)
