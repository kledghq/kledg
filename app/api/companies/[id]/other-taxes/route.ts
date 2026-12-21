import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadOtherTaxes, saveOtherTaxFacts } from '@/lib/other-taxes/load-other-taxes.service'
import { OTHER_TAXES_READ, OTHER_TAXES_WRITE } from '@/lib/other-taxes/permissions'
import { OtherTaxFactsBodySchema, OtherTaxesQuerySchema } from '@/lib/other-taxes/schemas'

/**
 * GET /api/companies/[id]/other-taxes?year=: the other taxes of a calendar year (C3S, tax on printed advertising,
 * insurance premium tax paid by the insured, incentive tax of large fleets, 3916-bis), each shown only when due.
 */
export const GET = companyRoute({ company: fromParam(), permission: OTHER_TAXES_READ, query: OtherTaxesQuerySchema }, async ({ companyId, query }) =>
  NextResponse.json(await loadOtherTaxes(companyId, { year: query.year }), { headers: NO_CACHE_HEADERS }),
)

/** PUT /api/companies/[id]/other-taxes?year=: records the facts the books do not hold (crypto-asset accounts abroad, insurers established abroad). */
export const PUT = companyRoute({ company: fromParam(), permission: OTHER_TAXES_WRITE, query: OtherTaxesQuerySchema, body: OtherTaxFactsBodySchema }, async ({ companyId, query, body }) =>
  NextResponse.json(await saveOtherTaxFacts(companyId, body, { year: query.year })),
)
