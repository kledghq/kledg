import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { REGISTERS_EXPORT } from '@/lib/registers/permissions'
import { SmeStatementQuerySchema } from '@/lib/registers/schemas'
import { exportSmeStatement } from '@/lib/registers/sme-statements.service'

/**
 * GET /api/companies/[id]/registers/movements/[movementId]/sme-statement?yes=A1a,C7,C8&no=A1b,...:
 * the état individuel IR-PME of a cash subscription of a natural person
 * (CGI ann. III art. 46 AI bis), every condition answered, as a PDF.
 */
export const GET = companyRoute({ company: fromParam(), permission: REGISTERS_EXPORT, query: SmeStatementQuerySchema }, async ({ companyId, params, query, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportSmeStatement(companyId, params.movementId as string, query))
})
