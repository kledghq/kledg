import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadEInvoicing, saveEInvoicingSettings, SaveEInvoicingSettingsBodySchema } from '@/lib/e-invoicing/load-e-invoicing.service'
import { E_INVOICING_READ, E_INVOICING_SETTINGS } from '@/lib/e-invoicing/permissions'

/**
 * GET /api/companies/[id]/e-invoicing: the company's category for the e-invoicing reform and the figures of its
 * reference fiscal year, the obligations (reception, issuance, e-reporting) with their dates, the readiness
 * checks, the mentions, formats and statuses. Kledg prepares the files; it is not a plateforme agréée.
 */
export const GET = companyRoute({ company: fromParam(), permission: E_INVOICING_READ }, async ({ companyId }) =>
  NextResponse.json(await loadEInvoicing(companyId), { headers: NO_CACHE_HEADERS }),
)

/** PUT /api/companies/[id]/e-invoicing { headcount, category, singleTaxableMember, platformName }: the settings of the reform. */
export const PUT = companyRoute({ company: fromParam(), permission: E_INVOICING_SETTINGS, body: SaveEInvoicingSettingsBodySchema }, async ({ companyId, body }) =>
  NextResponse.json(await saveEInvoicingSettings(companyId, body)),
)
