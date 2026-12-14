import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { cancelCapitalCall, recordCallPayment } from '@/lib/company-changes/capital-payup.service'
import { CHANGES_WRITE } from '@/lib/company-changes/permissions'
import { CallPaymentBodySchema } from '@/lib/company-changes/schemas'

/** PATCH /api/companies/[id]/capital-payup/calls/[callId] { paidOn }: records (or removes) the payment of a call. */
export const PATCH = companyRoute({ company: fromParam(), permission: CHANGES_WRITE, body: CallPaymentBodySchema }, async ({ companyId, params, body }) =>
  NextResponse.json(await recordCallPayment(companyId, params.callId as string, body)),
)

/** DELETE /api/companies/[id]/capital-payup/calls/[callId]: cancels a call recorded by error, with its decision (the last of the register). */
export const DELETE = companyRoute({ company: fromParam(), permission: CHANGES_WRITE }, async ({ companyId, params }) => NextResponse.json(await cancelCapitalCall(companyId, params.callId as string)))
