import { companyRoute, fromQuery } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportAuditPack } from '@/lib/tax-audit/export-audit-pack.service'
import { TAX_AUDIT_EXPORT } from '@/lib/tax-audit/permissions'
import { AuditPackQuerySchema } from '@/lib/tax-audit/schemas'

/** GET /api/tax-audit/pack?companyId=&fiscalYearId=: the documents of a fiscal year for the tax administration, as a ZIP (LPF L81, L85, L47 A). */
export const GET = companyRoute({ company: fromQuery(), permission: TAX_AUDIT_EXPORT, query: AuditPackQuerySchema }, async ({ companyId, user, query }) => {
  await enforceRateLimit('export', user.id)
  const pack = await exportAuditPack(companyId, query.fiscalYearId)
  return downloadResponse({ content: pack.content, fileName: pack.fileName, contentType: pack.contentType })
})
