import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadDividends } from '@/lib/dividends/load-dividends.service'
import { DIVIDENDS_READ, DIVIDENDS_WRITE } from '@/lib/dividends/permissions'
import { createDistribution } from '@/lib/dividends/save-distribution.service'
import { DistributionBodySchema } from '@/lib/dividends/schemas'

/**
 * GET /api/companies/[id]/dividends: the distributions voted with the share of each associé, the payments with
 * what was withheld, the 2777-SD of each month and the IFU of each year, with their deadlines and statuses.
 * Kledg prepares, the user files and pays on impots.gouv.fr.
 */
export const GET = companyRoute({ company: fromParam(), permission: DIVIDENDS_READ }, async ({ companyId }) =>
  NextResponse.json(await loadDividends(companyId), { headers: NO_CACHE_HEADERS }),
)

/**
 * POST /api/companies/[id]/dividends { fiscalYearId, decidedOn, beneficiaries: [{ id, shareholderId, name, kind,
 * resident, withholdingExempt, rateOverrideBp, grossCents }], note? }: records a distribution voted at the
 * approval of the accounts. Nothing is booked: the allocation of the result credits 457.
 */
export const POST = companyRoute({ company: fromParam(), permission: DIVIDENDS_WRITE, body: DistributionBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await createDistribution(companyId, body, { userId: user.id }), { status: 201 }),
)
