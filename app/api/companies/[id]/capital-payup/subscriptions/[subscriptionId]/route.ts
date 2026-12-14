import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { deleteIncorporationSubscription } from '@/lib/company-changes/capital-payup.service'
import { CHANGES_WRITE } from '@/lib/company-changes/permissions'

/** DELETE /api/companies/[id]/capital-payup/subscriptions/[subscriptionId]: removes the unpaid incorporation capital entered by error (no call decided). */
export const DELETE = companyRoute({ company: fromParam(), permission: CHANGES_WRITE }, async ({ companyId, params }) =>
  NextResponse.json(await deleteIncorporationSubscription(companyId, params.subscriptionId as string)),
)
