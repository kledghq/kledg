import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadPremises } from '@/lib/premises/load-premises.service'
import { createPremises } from '@/lib/premises/manage-premises.service'
import { PREMISES_READ, PREMISES_WRITE } from '@/lib/premises/permissions'
import { PremisesBodySchema, PremisesQuerySchema } from '@/lib/premises/schemas'

/**
 * GET /api/companies/[id]/premises?year=: the premises of the company and the declaration of rents DECLOYER of a year
 * of filing (premises rented on 1 January of it; the next one by default), with the rent and the due day.
 */
export const GET = companyRoute({ company: fromParam(), permission: PREMISES_READ, query: PremisesQuerySchema }, async ({ companyId, query }) =>
  NextResponse.json(await loadPremises(companyId, { year: query.year }), { headers: NO_CACHE_HEADERS }),
)

/** POST /api/companies/[id]/premises: records a premises the company occupies (address, surface, lease, lessor, rent). */
export const POST = companyRoute({ company: fromParam(), permission: PREMISES_WRITE, body: PremisesBodySchema }, async ({ companyId, body }) =>
  NextResponse.json(await createPremises(companyId, body), { status: 201 }),
)
