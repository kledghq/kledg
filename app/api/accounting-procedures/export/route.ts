import { companyRoute, fromQuery } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportAccountingProcedures } from '@/lib/accounting-procedures/export-accounting-procedures.service'
import { PROCEDURES_EXPORT } from '@/lib/accounting-procedures/permissions'
import { ProceduresExportQuerySchema } from '@/lib/accounting-procedures/schemas'

/** GET /api/accounting-procedures/export?companyId=&format=pdf|md: the description of the accounting procedures as a file (C. com. art. R123-172). */
export const GET = companyRoute({ company: fromQuery(), permission: PROCEDURES_EXPORT, query: ProceduresExportQuerySchema }, async ({ companyId, user, query }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportAccountingProcedures(companyId, query.format))
})
