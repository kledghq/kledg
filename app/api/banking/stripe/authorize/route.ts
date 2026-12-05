import { companyRoute, fromBody, NextResponse } from '@/lib/api/route'
import { guardBankConnect } from '@/lib/banking/guard'
import { STRIPE_APP_CALLBACK_PATH, STRIPE_APP_COOKIE, STRIPE_APP_TTL_SECONDS } from '@/lib/banking/providers/stripe/app'
import { StartStripeAppSchema, startStripeAppConnection } from '@/lib/banking/stripe-app-connection.service'
import { getAppUrl } from '@/lib/config'

export const dynamic = 'force-dynamic'

/**
 * POST /api/banking/stripe/authorize { companyId, integrationId?, balanceAccount, granularity }
 * Starts the connection through the instance's Stripe app (#188): returns
 * the install URL at Stripe. The state is signed, bound to this user, and
 * kept in an HttpOnly cookie that only the callback reads.
 */
export const POST = companyRoute(
  { company: fromBody(), permission: { banking: ['manage'] }, body: StartStripeAppSchema },
  async ({ request, companyId, user, body }) => {
    await guardBankConnect(request, companyId, user)
    const { url, state } = await startStripeAppConnection(companyId, user.id, body)
    const response = NextResponse.json({ url })
    response.cookies.set(STRIPE_APP_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: getAppUrl().startsWith('https://'),
      path: STRIPE_APP_CALLBACK_PATH,
      maxAge: STRIPE_APP_TTL_SECONDS,
    })
    return response
  },
)
