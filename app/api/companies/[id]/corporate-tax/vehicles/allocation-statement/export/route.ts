import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { AllocationStatementExportQuerySchema, exportVehicleAllocationStatement } from '@/lib/corporate-tax/export-vehicle-allocation-statement.service'
import { CORPORATE_TAX_EXPORT } from '@/lib/corporate-tax/permissions'

/** GET /api/companies/[id]/corporate-tax/vehicles/allocation-statement/export?fiscalYearId=&format=pdf|csv: the statement of CGI art. 54 bis to attach to the return of results. */
export const GET = companyRoute({ company: fromParam(), permission: CORPORATE_TAX_EXPORT, query: AllocationStatementExportQuerySchema }, async ({ companyId, query, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportVehicleAllocationStatement(companyId, query))
})
