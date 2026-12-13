import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportDividends } from '@/lib/dividends/export-dividends.service'
import { DIVIDENDS_EXPORT } from '@/lib/dividends/permissions'
import { DividendsExportQuerySchema } from '@/lib/dividends/schemas'

/** GET /api/companies/[id]/dividends/export?document=2777&month= | document=ifu&year=[&beneficiaryId=]: the 2777-SD or the IFU as a PDF. */
export const GET = companyRoute({ company: fromParam(), permission: DIVIDENDS_EXPORT, query: DividendsExportQuerySchema }, async ({ companyId, query, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportDividends(companyId, query))
})
