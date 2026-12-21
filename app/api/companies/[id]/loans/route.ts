import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { loadLoans } from '@/lib/loans/load-loans.service'
import { createLoan } from '@/lib/loans/manage-loans.service'
import { LOANS_READ, LOANS_WRITE } from '@/lib/loans/permissions'
import { LoanBodySchema, LoansQuerySchema } from '@/lib/loans/schemas'

/**
 * GET /api/companies/[id]/loans?year=: the loans register and the declaration of loan contracts (2062) of a calendar
 * year (the previous one by default): the contracts to declare, the movements of the loan accounts, the due day.
 */
export const GET = companyRoute({ company: fromParam(), permission: LOANS_READ, query: LoansQuerySchema }, async ({ companyId, query }) =>
  NextResponse.json(await loadLoans(companyId, { year: query.year }), { headers: NO_CACHE_HEADERS }),
)

/** POST /api/companies/[id]/loans: records a loan the company received (lender, date, principal, rate, term, repayment). */
export const POST = companyRoute({ company: fromParam(), permission: LOANS_WRITE, body: LoanBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await createLoan(companyId, body, { userId: user.id }), { status: 201 }),
)
