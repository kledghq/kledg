import { companyRoute, fromQuery } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportArticle117Answer } from '@/lib/tax-audit/export-article-117-answer.service'
import { TAX_AUDIT_EXPORT } from '@/lib/tax-audit/permissions'

/** GET /api/tax-audit/distribution-inquiries/[id]/answer?companyId=: the draft answer to a request of CGI art. 117, as a PDF letter. Kledg sends nothing. */
export const GET = companyRoute({ company: fromQuery(), permission: TAX_AUDIT_EXPORT }, async ({ companyId, params, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportArticle117Answer(companyId, params.id as string))
})
