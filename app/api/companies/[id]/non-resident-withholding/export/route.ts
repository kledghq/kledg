import { companyRoute, fromParam } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { enforceRateLimit } from '@/lib/rate-limit'
import { exportForm2494 } from '@/lib/invoices/export-form-2494.service'
import { FORM_2494_EXPORT } from '@/lib/invoices/form-2494-permissions'
import { Form2494ExportQuerySchema } from '@/lib/invoices/form-2494-schemas'

/** GET /api/companies/[id]/non-resident-withholding/export?quarter=yyyy-Tn&format=pdf|csv: the 2494-SD of a quarter as a PDF worksheet or a CSV of its lines. */
export const GET = companyRoute({ company: fromParam(), permission: FORM_2494_EXPORT, query: Form2494ExportQuerySchema }, async ({ companyId, query, user }) => {
  await enforceRateLimit('export', user.id)
  return downloadResponse(await exportForm2494(companyId, query))
})
