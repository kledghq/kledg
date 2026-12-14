import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportVehicleStatement, VehicleStatementQuerySchema } from '@/lib/corporate-tax/export-vehicle-statement.service'
import { CORPORATE_TAX_EXPORT } from '@/lib/corporate-tax/permissions'

/** GET /api/companies/[id]/corporate-tax/vehicles/statement?year=&format=pdf|csv: the yearly statement of the vehicles (CIBS art. L. 421-164). */
export const GET = companyRoute({ company: fromParam(), permission: CORPORATE_TAX_EXPORT, query: VehicleStatementQuerySchema }, async ({ companyId, query, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportVehicleStatement(companyId, query))
})
