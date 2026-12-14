import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { AllocationStatementQuerySchema, loadVehicleAllocationStatementView } from '@/lib/corporate-tax/export-vehicle-allocation-statement.service'
import { CORPORATE_TAX_READ } from '@/lib/corporate-tax/permissions'

/** GET /api/companies/[id]/corporate-tax/vehicles/allocation-statement?fiscalYearId=: the statement of the passenger cars of an exercice (CGI art. 54 bis). */
export const GET = companyRoute({ company: fromParam(), permission: CORPORATE_TAX_READ, query: AllocationStatementQuerySchema }, async ({ companyId, query }) => {
  return NextResponse.json(await loadVehicleAllocationStatementView(companyId, query), { headers: NO_CACHE_HEADERS })
})
