import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadAnnualPayroll, saveAnnualFacts } from '@/lib/payroll/annual/annual.service'
import { AnnualPayrollQuerySchema, SaveAnnualFactsBodySchema } from '@/lib/payroll/annual/facts'
import { PAYROLL_READ, PAYROLL_WRITE } from '@/lib/payroll/permissions'

/** GET /api/companies/[id]/payroll/annual?year=2026: the yearly and headcount-threshold obligations of a calendar year (OETH, participation, value sharing, PEEC, CSA, foreign workers, C2P, BTP paid leave fund, apprenticeship contracts). */
export const GET = companyRoute(
  { company: fromParam(), permission: PAYROLL_READ, query: AnnualPayrollQuerySchema },
  async ({ companyId, query }) => NextResponse.json(await loadAnnualPayroll(companyId, query), { headers: NO_CACHE_HEADERS }),
)

/** PUT /api/companies/[id]/payroll/annual { year, facts }: saves the facts of a year the payroll does not hold, and returns the obligations computed again. */
export const PUT = companyRoute(
  { company: fromParam(), permission: PAYROLL_WRITE, body: SaveAnnualFactsBodySchema },
  async ({ companyId, body }) => NextResponse.json(await saveAnnualFacts(companyId, body)),
)
