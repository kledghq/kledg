import { companyRoute, fromResource } from '@/lib/api/route'
import { downloadResponse } from '@/lib/api/download'
import { companyOfInvoice } from '@/lib/api/resources'
import { enforceRateLimit } from '@/lib/rate-limit'
import { EInvoiceExportQuerySchema, exportEInvoice } from '@/lib/e-invoicing/export-e-invoice.service'
import { E_INVOICING_EXPORT } from '@/lib/e-invoicing/permissions'

/**
 * GET /api/invoices/[id]/e-invoice?format=factur-x|cii|ubl: the e-invoice of a sale (EN 16931), 400 with the
 * rules broken when it would be rejected. Kledg gives the file; the user deposits it on the plateforme agréée.
 */
export const GET = companyRoute(
  { company: fromResource(companyOfInvoice), permission: E_INVOICING_EXPORT, query: EInvoiceExportQuerySchema },
  async ({ companyId, params, query, user }) => {
    await enforceRateLimit('export', user.id)
    return downloadResponse(await exportEInvoice(companyId, params.id as string, query.format))
  },
)
