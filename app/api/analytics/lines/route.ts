import { NextResponse } from 'next/server'
import { companyRoute, fromQuery } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { LinesToTagQuerySchema, listLinesToTag } from '@/lib/analytics/lines-to-tag.service'

/** GET ?companyId=&axisId=&fiscalYearId=&startDate=&endDate=&account=&search=&show=&page=: charge and produit lines to tag on an axis. */
export const GET = companyRoute(
  { company: fromQuery(), permission: { entries: ['read'] }, query: LinesToTagQuerySchema },
  async ({ companyId, query }) => NextResponse.json(await listLinesToTag(companyId, query), { headers: NO_CACHE_HEADERS }),
)
