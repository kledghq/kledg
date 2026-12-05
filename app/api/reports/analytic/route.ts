import { NextResponse } from 'next/server'
import { companyRoute, fromQuery } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { AnalyticReportQuerySchema, getAnalyticReport } from '@/lib/analytics/get-analytic-report.service'

/** GET ?companyId=&axisId=&fiscalYearId=&startDate=&endDate=: the result per tag of an axis (validated entries, closing excluded). */
export const GET = companyRoute(
  { company: fromQuery(), permission: { reports: ['read'] }, query: AnalyticReportQuerySchema },
  async ({ companyId, query }) => NextResponse.json(await getAnalyticReport(companyId, query), { headers: NO_CACHE_HEADERS }),
)
