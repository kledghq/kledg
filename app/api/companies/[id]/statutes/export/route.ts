import { z } from 'zod'
import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { CHANGES_EXPORT } from '@/lib/company-changes/permissions'
import { exportStatutes } from '@/lib/company-changes/statutes.service'
import { enforceRateLimit } from '@/lib/rate-limit'

const Query = z.object({ format: z.enum(['pdf', 'md']).optional().default('pdf') })

/** GET /api/companies/[id]/statutes/export?format=pdf|md: the updated statuts, to certify and file with a change. */
export const GET = companyRoute({ company: fromParam(), permission: CHANGES_EXPORT, query: Query }, async ({ companyId, query, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportStatutes(companyId, query.format))
})
