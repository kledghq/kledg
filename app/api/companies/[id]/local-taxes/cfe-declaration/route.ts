import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { CfeDeclarationQuerySchema, exportCfeDeclaration } from '@/lib/local-taxes/cfe-declaration.service'
import { LOCAL_TAXES_EXPORT } from '@/lib/local-taxes/permissions'

/**
 * GET /api/companies/[id]/local-taxes/cfe-declaration?year=&form=C|M: the worksheet of the 1447-C-SD of a creation in
 * `year` or of the 1447-M-SD of the changes of `year`, as a PDF. Kledg never files it.
 */
export const GET = companyRoute(
  { company: fromParam(), permission: LOCAL_TAXES_EXPORT, query: CfeDeclarationQuerySchema },
  async ({ companyId, query, user }) => {
    await enforceRateLimit('export', user.id)
    return downloadResponse(await exportCfeDeclaration(companyId, query))
  },
)
