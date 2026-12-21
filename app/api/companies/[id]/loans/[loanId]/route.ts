import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { deleteLoan, updateLoan } from '@/lib/loans/manage-loans.service'
import { LOANS_WRITE } from '@/lib/loans/permissions'
import { LoanBodySchema } from '@/lib/loans/schemas'

/** PUT /api/companies/[id]/loans/[loanId]: replaces the terms of a loan of the register. */
export const PUT = companyRoute({ company: fromParam(), permission: LOANS_WRITE, body: LoanBodySchema }, async ({ companyId, params, body }) =>
  NextResponse.json(await updateLoan(companyId, params.loanId as string, body)),
)

/** DELETE /api/companies/[id]/loans/[loanId]: removes a loan from the register (the books are not touched). */
export const DELETE = companyRoute({ company: fromParam(), permission: LOANS_WRITE }, async ({ companyId, params }) => {
  await deleteLoan(companyId, params.loanId as string)
  return new NextResponse(null, { status: 204 })
})
