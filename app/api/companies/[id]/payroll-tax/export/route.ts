import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { PayrollTaxExportQuerySchema, exportPayrollTax } from '@/lib/payroll-tax/export-payroll-tax.service'

/** GET /api/companies/[id]/payroll-tax/export?year=&format=pdf|csv: the data of the 2502 and the relevés 2501 of a year, to copy on impots.gouv.fr. */
export const GET = companyRoute({ company: fromParam(), permission: { reports: ['export'] }, query: PayrollTaxExportQuerySchema }, async ({ companyId, user, query }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportPayrollTax(companyId, query))
})
