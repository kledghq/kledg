import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { EuStatementsQuerySchema, loadEuStatements } from '@/lib/vat-returns/eu-statements.service'
import { VAT_RETURN_READ } from '@/lib/vat-returns/permissions'

/** GET /api/companies/[id]/vat-returns/eu-statements?month=2026-03: the états récapitulatifs of a month (intra-EU supplies of goods, déclaration européenne de services), per customer and VAT number, the month before today by default. Kledg lists, the user files. */
export const GET = companyRoute(
  { company: fromParam(), permission: VAT_RETURN_READ, query: EuStatementsQuerySchema },
  async ({ companyId, query }) => NextResponse.json(await loadEuStatements(companyId, query), { headers: NO_CACHE_HEADERS }),
)
