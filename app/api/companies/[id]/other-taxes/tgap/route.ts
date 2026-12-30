import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { OTHER_TAXES_READ, OTHER_TAXES_WRITE } from '@/lib/other-taxes/permissions'
import { TgapBodySchema, TgapQuerySchema } from '@/lib/other-taxes/tgap'
import { loadTgap, saveTgapFacts } from '@/lib/other-taxes/tgap.service'

/**
 * GET /api/companies/[id]/other-taxes/tgap?year=: the TGAP and the taxes on waste of a calendar year from the
 * activity recorded (@kledg/law Cgi_299.redevable, Douanes_266_sexies.redevable, Cgi_299_quater.tarifTgap, Douanes_266_nonies.tarifTgap, Cibs_l433_45.operationTaxee, Cibs_l433_74.operationTaxee, Cibs_l433_57.tarifStockage, Cgi_299_septies.declaration, Douanes_266_undecies.declaration): liability by component, rate and
 * amount by operation, the return, its day and the instalments. Nothing computed when no activity is recorded.
 */
export const GET = companyRoute({ company: fromParam(), permission: OTHER_TAXES_READ, query: TgapQuerySchema }, async ({ companyId, query }) =>
  NextResponse.json(await loadTgap(companyId, { year: query.year }), { headers: NO_CACHE_HEADERS }),
)

/** PUT /api/companies/[id]/other-taxes/tgap { year, components, lines, waste }: the facts of the year replace those stored. */
export const PUT = companyRoute({ company: fromParam(), permission: OTHER_TAXES_WRITE, body: TgapBodySchema }, async ({ companyId, body }) =>
  NextResponse.json(await saveTgapFacts(companyId, body)),
)
