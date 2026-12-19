import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportOssReturn, OssReturnExportQuerySchema } from '@/lib/vat-returns/export-oss-return.service'
import { VAT_RETURN_EXPORT } from '@/lib/vat-returns/permissions'

/** GET /api/companies/[id]/vat-returns/oss/export?quarter=2026-T3: the OSS return of a quarter as a CSV file, to enter on the one-stop shop of impots.gouv.fr. Kledg never files. */
export const GET = companyRoute(
  { company: fromParam(), permission: VAT_RETURN_EXPORT, query: OssReturnExportQuerySchema },
  async ({ companyId, query, user }) => {
    await enforceRateLimit('export', user.id)
    return downloadResponse(await exportOssReturn(companyId, query))
  },
)
