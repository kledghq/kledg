import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { recordCapitalCall } from '@/lib/company-changes/capital-payup.service'
import { CHANGES_WRITE } from '@/lib/company-changes/permissions'
import { CallBodySchema } from '@/lib/company-changes/schemas'

/** POST /api/companies/[id]/capital-payup/calls { subscriptionId, decidedOn, amountCents, payBy }: a call of the président, inscribed in the register of decisions. */
export const POST = companyRoute({ company: fromParam(), permission: CHANGES_WRITE, body: CallBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await recordCapitalCall(companyId, body, { userId: user.id }), { status: 201 }),
)
