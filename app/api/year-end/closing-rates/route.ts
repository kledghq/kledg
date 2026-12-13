import { NextResponse } from 'next/server'
import { companyRoute, fromBody } from '@/lib/api/route'
import { setClosingRate } from '@/lib/year-end/set-closing-rate.service'
import { SetClosingRateBodySchema } from '@/lib/year-end/schemas'

/**
 * PUT /api/year-end/closing-rates { companyId, fiscalYearId, currency, rate, globalPosition? }: records the
 * closing rate of a foreign currency for the fiscal year (euros for one unit, PCG art. 420-5 and 420-7) and
 * whether its unrealised losses and gains form an overall exchange position (PCG art. 420-6, 3°). A null
 * rate removes it. Books nothing: POST /api/year-end/entries prepares the entries from the rates recorded.
 */
export const PUT = companyRoute(
  { company: fromBody(), permission: { entries: ['create'] }, body: SetClosingRateBodySchema },
  async ({ companyId, body }) => NextResponse.json(await setClosingRate(companyId, body.fiscalYearId, { currency: body.currency, rate: body.rate, globalPosition: body.globalPosition })),
)
