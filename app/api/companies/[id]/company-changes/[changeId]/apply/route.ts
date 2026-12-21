import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { CHANGES_WRITE } from '@/lib/company-changes/permissions'
import { applyCompanyChange } from '@/lib/company-changes/record-company-change.service'

/** POST /api/companies/[id]/company-changes/[changeId]/apply: brings the company data in line with the change once its effective day has come. */
export const POST = companyRoute({ company: fromParam(), permission: CHANGES_WRITE }, async ({ companyId, params, user }) =>
  NextResponse.json(await applyCompanyChange(companyId, params.changeId as string, { userId: user.id })),
)
