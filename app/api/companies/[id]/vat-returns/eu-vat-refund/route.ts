import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { EuVatRefundQuerySchema, loadEuVatRefund } from '@/lib/vat-returns/eu-vat-refund.service'
import { VAT_RETURN_READ } from '@/lib/vat-returns/permissions'

/** GET /api/companies/[id]/vat-returns/eu-vat-refund?year=2026: the refund claim of the VAT paid in other member states for a calendar year, by state of refund (CGI art. 289 D), the previous year by default. Kledg lists, the user files. */
export const GET = companyRoute(
  { company: fromParam(), permission: VAT_RETURN_READ, query: EuVatRefundQuerySchema },
  async ({ companyId, query }) => NextResponse.json(await loadEuVatRefund(companyId, query), { headers: NO_CACHE_HEADERS }),
)
