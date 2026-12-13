import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { EReportingExportQuerySchema, exportEReporting } from '@/lib/e-invoicing/e-reporting.service'
import { E_INVOICING_EXPORT } from '@/lib/e-invoicing/permissions'

/** GET /api/companies/[id]/e-invoicing/e-reporting/export?from=&to=&format=json|csv: the e-reporting data as a file, for the plateforme agréée. */
export const GET = companyRoute({ company: fromParam(), permission: E_INVOICING_EXPORT, query: EReportingExportQuerySchema }, async ({ companyId, query, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportEReporting(companyId, query))
})
