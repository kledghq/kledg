import { NextResponse } from 'next/server'
import { companyRoute, fromBody } from '@/lib/api/route'
import { prepareYearEndEntries } from '@/lib/year-end/prepare-year-end-entries.service'
import { PrepareYearEndBodySchema } from '@/lib/year-end/schemas'

/**
 * POST /api/year-end/entries { companyId, fiscalYearId, closingRates? }: prepares the dotations, reprises and
 * grant transfers of the closing as draft entries (nothing validated), and the conversion of the foreign
 * currencies whose closing rate is given (PCG art. 420-5, 420-7). Idempotent.
 */
export const POST = companyRoute(
  { company: fromBody(), permission: { entries: ['create'] }, body: PrepareYearEndBodySchema },
  async ({ companyId, body }) => NextResponse.json(await prepareYearEndEntries(companyId, body.fiscalYearId, { closingRates: body.closingRates }), { status: 201 }),
)
