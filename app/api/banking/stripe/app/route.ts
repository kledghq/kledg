import { companyRoute, fromQuery, NextResponse } from '@/lib/api/route'
import { isStripeAppAvailable } from '@/lib/banking/stripe-app-connection.service'

export const dynamic = 'force-dynamic'

/**
 * GET /api/banking/stripe/app?companyId=
 * Whether this instance offers the connection in one click through its
 * Stripe app (#188, STRIPE_APP_CLIENT_ID and STRIPE_APP_SECRET_KEY): the
 * Stripe dialog then shows its button.
 */
export const GET = companyRoute({ company: fromQuery(), permission: { banking: ['read'] } }, async () =>
  NextResponse.json({ available: isStripeAppAvailable() }),
)
