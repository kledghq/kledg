import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { declareIncorporationSubscription } from '@/lib/company-changes/capital-payup.service'
import { loadCapitalPayUp } from '@/lib/company-changes/load-company-changes.service'
import { CHANGES_READ, CHANGES_WRITE } from '@/lib/company-changes/permissions'
import { SubscriptionBodySchema } from '@/lib/company-changes/schemas'

/** GET /api/companies/[id]/capital-payup: the cash capital not fully paid up, its calls, the deadline and the balances of 109 and 4562. */
export const GET = companyRoute({ company: fromParam(), permission: CHANGES_READ }, async ({ companyId }) => NextResponse.json(await loadCapitalPayUp(companyId)))

/** POST /api/companies/[id]/capital-payup { startsOn, nominalCents, paidAtSubscriptionCents }: records the cash capital the incorporation left unpaid. */
export const POST = companyRoute({ company: fromParam(), permission: CHANGES_WRITE, body: SubscriptionBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await declareIncorporationSubscription(companyId, body, { userId: user.id }), { status: 201 }),
)
