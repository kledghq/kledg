import { companyRoute, fromQuery } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { AnalyticReportQuerySchema, exportAnalyticReportExcel } from '@/lib/analytics/get-analytic-report.service'

/** GET ?companyId=&axisId=&fiscalYearId=&startDate=&endDate=: the result per tag as an Excel workbook. */
export const GET = companyRoute(
  { company: fromQuery(), permission: { reports: ['export'] }, query: AnalyticReportQuerySchema },
  async ({ companyId, query, user }) => {
    await enforceRateLimit('export', user.id)
    return downloadResponse(await exportAnalyticReportExcel(companyId, query))
  },
)
