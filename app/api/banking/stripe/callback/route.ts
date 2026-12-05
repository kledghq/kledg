import { companyRoute, NextResponse } from '@/lib/api/route'
import { fromStripeAppState } from '@/lib/api/bank-resolvers'
import { STRIPE_APP_CALLBACK_PATH, STRIPE_APP_COOKIE } from '@/lib/banking/providers/stripe/app'
import { finishStripeAppConnection, StripeAppCallbackSchema, type StripeAppOutcome } from '@/lib/banking/stripe-app-connection.service'
import { getAppUrl } from '@/lib/config'

export const dynamic = 'force-dynamic'

/** Back to the Banque page of the company, on this instance only. */
function backToBanking(companyId: string, outcome: StripeAppOutcome): NextResponse {
  const url = new URL(`/${encodeURIComponent(companyId)}/banking`, getAppUrl())
  url.searchParams.set('stripe', outcome)
  const response = NextResponse.redirect(url, 303)
  response.cookies.delete({ name: STRIPE_APP_COOKIE, path: STRIPE_APP_CALLBACK_PATH })
  return response
}

/**
 * GET /api/banking/stripe/callback?code=&state=
 * The redirect URI of the instance's Stripe app (its manifest's
 * allowed_redirect_uris, #188). Requires the session of the user who
 * started, with the banking manage permission, and the state cookie of this
 * browser. Always goes back to the Banque page (?stripe=connected|denied|
 * exists|other-account|error), except for a state that is not this user's (403).
 */
export const GET = companyRoute(
  { company: fromStripeAppState, permission: { banking: ['manage'] }, query: StripeAppCallbackSchema },
  async ({ request, query, companyId, user }) => {
    const outcome = await finishStripeAppConnection({
      companyId,
      userId: user.id,
      query,
      cookieState: request.cookies.get(STRIPE_APP_COOKIE)?.value ?? null,
    })
    return backToBanking(companyId, outcome)
  },
)
