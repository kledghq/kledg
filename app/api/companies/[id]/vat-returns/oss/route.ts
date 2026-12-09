import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadOssReturn, OssReturnQuerySchema } from '@/lib/vat-returns/oss-return.service'
import { VAT_RETURN_READ } from '@/lib/vat-returns/permissions'

/** GET /api/companies/[id]/vat-returns/oss?quarter=2026-T3: the OSS return of a quarter (sales taxed in another member state, #190), the last quarter ended by default. Kledg prepares, the user files. */
export const GET = companyRoute(
  { company: fromParam(), permission: VAT_RETURN_READ, query: OssReturnQuerySchema },
  async ({ companyId, query }) => NextResponse.json(await loadOssReturn(companyId, query), { headers: NO_CACHE_HEADERS }),
)
