import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportDecloyer } from '@/lib/premises/export-decloyer.service'
import { PREMISES_EXPORT } from '@/lib/premises/permissions'
import { PremisesExportQuerySchema } from '@/lib/premises/schemas'

/** GET /api/companies/[id]/premises/export?year=: the DECLOYER worksheet of a year of filing (PDF). */
export const GET = companyRoute({ company: fromParam(), permission: PREMISES_EXPORT, query: PremisesExportQuerySchema }, async ({ companyId, query, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportDecloyer(companyId, query))
})
