import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportFeesReturn } from '@/lib/fees-return/export-fees-return.service'
import { FEES_RETURN_EXPORT } from '@/lib/fees-return/permissions'
import { FeesReturnExportQuerySchema } from '@/lib/fees-return/schemas'

/** GET /api/companies/[id]/fees-return/export?year=&format=pdf|csv: the DAS2 of the year as a PDF worksheet or a CSV of the online form's fields. */
export const GET = companyRoute({ company: fromParam(), permission: FEES_RETURN_EXPORT, query: FeesReturnExportQuerySchema }, async ({ companyId, query, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportFeesReturn(companyId, query))
})
