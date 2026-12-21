import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { IferBodySchema, IferQuerySchema } from '@/lib/local-taxes/ifer'
import { loadIfer, saveIferInstallations } from '@/lib/local-taxes/ifer.service'
import { LOCAL_TAXES_READ, LOCAL_TAXES_WRITE } from '@/lib/local-taxes/permissions'

/**
 * GET /api/companies/[id]/local-taxes/ifer?year=: the IFER of a calendar year (CGI art. 1519 D to 1519 H, @kledg/law
 * `ifer`) for the installations held on 1 January: tariff and amount of each, total, day of the 1447-M and the IFER
 * part of the CFE avis entered. Nothing computed when none is recorded.
 */
export const GET = companyRoute({ company: fromParam(), permission: LOCAL_TAXES_READ, query: IferQuerySchema }, async ({ companyId, query }) =>
  NextResponse.json(await loadIfer(companyId, { year: query.year }), { headers: NO_CACHE_HEADERS }),
)

/** PUT /api/companies/[id]/local-taxes/ifer { year, installations }: the installations held on 1 January replace those stored. */
export const PUT = companyRoute({ company: fromParam(), permission: LOCAL_TAXES_WRITE, body: IferBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await saveIferInstallations(companyId, body, { userId: user.id })),
)
