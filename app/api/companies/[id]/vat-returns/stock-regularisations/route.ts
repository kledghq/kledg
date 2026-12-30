import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { addStockRegularisation, loadStockRegularisations, StockRegularisationBodySchema } from '@/lib/vat-returns/stock-regularisations.service'
import { VAT_RETURN_READ, VAT_RETURN_WRITE } from '@/lib/vat-returns/permissions'

/** GET /api/companies/[id]/vat-returns/stock-regularisations: the events on stock and services whose VAT was deducted, with the VAT to pay back or to deduct, its deadline and its line (Cibs_l211_45.consommationFinale, Cibs_l221_17.disparition, Cibs_l224_8.complementOuMinoration of @kledg/law). */
export const GET = companyRoute({ company: fromParam(), permission: VAT_RETURN_READ }, async ({ companyId }) => NextResponse.json(await loadStockRegularisations(companyId), { headers: NO_CACHE_HEADERS }))

/** POST /api/companies/[id]/vat-returns/stock-regularisations { eventOn, kind, cause?, proven?, proof?, usedOrSoldBefore?, lossInTheBusiness?, deductiblePercent?, vatCents, description }: records an event. */
export const POST = companyRoute(
  { company: fromParam(), permission: VAT_RETURN_WRITE, body: StockRegularisationBodySchema },
  async ({ companyId, body, user }) => NextResponse.json(await addStockRegularisation(companyId, body, { userId: user.id }), { status: 201 }),
)
