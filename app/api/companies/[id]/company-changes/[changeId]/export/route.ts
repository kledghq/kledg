import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { exportChangeDossier } from '@/lib/company-changes/export-change.service'
import { CHANGES_EXPORT } from '@/lib/company-changes/permissions'
import { enforceRateLimit } from '@/lib/rate-limit'

/** GET /api/companies/[id]/company-changes/[changeId]/export: the dossier of the change as a PDF (decision, legal notice, documents to file). */
export const GET = companyRoute({ company: fromParam(), permission: CHANGES_EXPORT }, async ({ companyId, params, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportChangeDossier(companyId, params.changeId as string))
})
