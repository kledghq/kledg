import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadFeesReturn } from '@/lib/fees-return/load-fees-return.service'
import { FEES_RETURN_READ } from '@/lib/fees-return/permissions'
import { FeesReturnQuerySchema } from '@/lib/fees-return/schemas'

/**
 * GET /api/companies/[id]/fees-return?year=: the declaration of fees (DAS2) of a calendar year (the previous one by
 * default): the amounts paid to each beneficiary by category, its identity, the threshold and the due day. Kledg
 * prepares, the company files on impots.gouv.fr.
 */
export const GET = companyRoute({ company: fromParam(), permission: FEES_RETURN_READ, query: FeesReturnQuerySchema }, async ({ companyId, query }) =>
  NextResponse.json(await loadFeesReturn(companyId, { year: query.year }), { headers: NO_CACHE_HEADERS }),
)
