import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { EReportingQuerySchema, loadEReporting } from '@/lib/e-invoicing/e-reporting.service'
import { E_INVOICING_READ } from '@/lib/e-invoicing/permissions'

/**
 * GET /api/companies/[id]/e-invoicing/e-reporting?from=&to=: the e-reporting data of the period (sales to
 * consumers by day, category and rate; international sales invoice by invoice; receipts of services by day and
 * rate), split in the periods of the company's VAT regime. Nothing is transmitted.
 */
export const GET = companyRoute({ company: fromParam(), permission: E_INVOICING_READ, query: EReportingQuerySchema }, async ({ companyId, query }) =>
  NextResponse.json(await loadEReporting(companyId, query), { headers: NO_CACHE_HEADERS }),
)
