import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportLoansReturn } from '@/lib/loans/export-loans-return.service'
import { LOANS_EXPORT } from '@/lib/loans/permissions'
import { LoansExportQuerySchema } from '@/lib/loans/schemas'

/** GET /api/companies/[id]/loans/export?year=: the 2062 worksheet of the contracts concluded in the year (PDF). */
export const GET = companyRoute({ company: fromParam(), permission: LOANS_EXPORT, query: LoansExportQuerySchema }, async ({ companyId, query, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportLoansReturn(companyId, query))
})
