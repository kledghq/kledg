/**
 * Connection in one click through a Stripe app with OAuth, read only (#188).
 *
 * Stripe Connect OAuth for Standard platforms now asks for `read_write`;
 * only a Stripe app gets a read-only access, limited to the permissions of
 * its manifest (https://docs.stripe.com/connect/oauth-reference,
 * https://docs.stripe.com/stripe-apps/api-authentication/oauth). Each
 * instance that wants the button creates its own public app
 * (deploy/stripe-app/stripe-app.json, docs/connexions-bancaires.md) and sets:
 * - STRIPE_APP_CLIENT_ID: the app's client id (ca_...);
 * - STRIPE_APP_SECRET_KEY: a key of the app's developer account that
 *   exchanges codes and refreshes tokens, a restricted key with the
 *   Connect OAuth permission in write (rk_live_...) or the secret key;
 * - STRIPE_APP_AUTHORIZE_URL (optional): the install link of the app, by
 *   default https://marketplace.stripe.com/oauth/v2/authorize; the test
 *   links of the app's external test (Dashboard, "External test" tab) go
 *   here until Stripe has reviewed the app.
 * Without the first two, the button is hidden: the restricted key stays.
 *
 * The flow (same page of the Stripe docs):
 * - install link with client_id, redirect_uri (one of the manifest's
 *   allowed_redirect_uris, matched exactly) and state, which Stripe echoes;
 * - POST /v1/oauth/token grant_type=authorization_code with the code (one
 *   use, 5 minutes), authenticated with the developer key: access token of
 *   one hour, refresh token of one year;
 * - POST /v1/oauth/token grant_type=refresh_token: a new access token and
 *   a new refresh token, the previous one expires. The rotation is why
 *   renewals run one at a time per connection (stripe-app-token.ts).
 * The access token then reads the API like a restricted key.
 *
 * The state needs no storage: it carries the company, the user, the
 * settings chosen in Kledg and an expiry, signed with the instance key, and
 * goes both in the URL and in an HttpOnly cookie of the browser that
 * started (as lib/receipts/mailbox/oauth.ts).
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { ExternalServiceError } from '@/lib/accounting/errors'
import { bankFetch } from '@/lib/banking/http'
import { providerError } from '@/lib/banking/errors'
import { getAppUrl } from '@/lib/config'

const STRIPE_TOKEN_URL = 'https://api.stripe.com/v1/oauth/token'
const DEFAULT_AUTHORIZE_URL = 'https://marketplace.stripe.com/oauth/v2/authorize'

export const STRIPE_APP_CALLBACK_PATH = '/api/banking/stripe/callback'
/** Cookie holding the state on the user's browser during the install. */
export const STRIPE_APP_COOKIE = 'kledg_stripe_app'
/** The install must be completed within 10 minutes. */
export const STRIPE_APP_TTL_SECONDS = 600
/** Lifetime of an access token (one hour, Stripe docs), less a margin. */
export const STRIPE_ACCESS_TOKEN_SECONDS = 55 * 60

export interface StripeAppConfig {
  clientId: string
  secretKey: string
  authorizeUrl: string
}

type Env = Record<string, string | undefined>

const CLIENT_ID = /^ca_[A-Za-z0-9]{8,}$/
const SECRET_KEY = /^(rk|sk)_(live|test)_[A-Za-z0-9]{10,}$/

/** The install link: Stripe's own, never another host (it receives the state). */
function authorizeUrlOf(value: string | undefined): string | null {
  const raw = value?.trim()
  if (!raw) return DEFAULT_AUTHORIZE_URL
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' || url.hostname !== 'marketplace.stripe.com' || url.search || url.hash) return null
    return url.toString()
  } catch {
    return null
  }
}

/** The Stripe app of this instance, or null when it offers none (or its settings are malformed). */
export function stripeAppConfig(source: Env = process.env): StripeAppConfig | null {
  const clientId = source.STRIPE_APP_CLIENT_ID?.trim()
  const secretKey = source.STRIPE_APP_SECRET_KEY?.trim()
  if (!clientId || !secretKey || !CLIENT_ID.test(clientId) || !SECRET_KEY.test(secretKey)) return null
  const authorizeUrl = authorizeUrlOf(source.STRIPE_APP_AUTHORIZE_URL)
  if (!authorizeUrl) return null
  return { clientId, secretKey, authorizeUrl }
}

export const stripeAppRedirectUri = () => `${getAppUrl()}${STRIPE_APP_CALLBACK_PATH}`

/** Settings chosen in Kledg before the install, applied when it completes. */
export interface StripeAppState {
  companyId: string
  userId: string
  /** The connection to reconnect, or null for a new one. */
  integrationId: string | null
  balanceAccount: '517' | '467'
  granularity: 'payment' | 'payout'
  /** Expiry, in milliseconds since the epoch. */
  expiresAt: number
}

const sign = (payload: string, key: string) => createHmac('sha256', key).update(`kledg-stripe-app:state:${payload}`).digest('base64url')

/** A signed state: base64url(JSON).signature. */
export function createStripeAppState(state: Omit<StripeAppState, 'expiresAt'>, key: string, now: Date = new Date()): string {
  const body = { ...state, expiresAt: now.getTime() + STRIPE_APP_TTL_SECONDS * 1000, nonce: randomBytes(16).toString('base64url') }
  const payload = Buffer.from(JSON.stringify(body)).toString('base64url')
  return `${payload}.${sign(payload, key)}`
}

const StateBody = z.object({
  companyId: z.string().min(1).max(100),
  userId: z.string().min(1).max(100),
  integrationId: z.string().min(1).max(100).nullable(),
  balanceAccount: z.enum(['517', '467']),
  granularity: z.enum(['payment', 'payout']),
  expiresAt: z.number(),
})

/** The state when its signature holds and it has not expired; null otherwise. */
export function readStripeAppState(value: string | null | undefined, key: string, now: Date = new Date()): StripeAppState | null {
  if (!value || value.length > 2048) return null
  const [payload, signature, extra] = value.split('.')
  if (!payload || !signature || extra !== undefined) return null
  const expected = Buffer.from(sign(payload, key))
  const given = Buffer.from(signature)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
  try {
    const body = StateBody.safeParse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')))
    if (!body.success || body.data.expiresAt <= now.getTime()) return null
    return body.data
  } catch {
    return null
  }
}

export function stripeAppInstallUrl(config: StripeAppConfig, state: string): string {
  const url = new URL(config.authorizeUrl)
  url.searchParams.set('client_id', config.clientId)
  url.searchParams.set('redirect_uri', stripeAppRedirectUri())
  url.searchParams.set('state', state)
  return url.toString()
}

const TokenSchema = z.looseObject({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  stripe_user_id: z.string().min(1).nullish(),
  livemode: z.boolean().nullish(),
})

export interface StripeAppTokens {
  accessToken: string
  refreshToken: string
  accessTokenExpiresAt: Date
  /** The connected account (acct_...); absent on some renewals. */
  stripeUserId: string | null
  livemode: boolean | null
}

/** A code or refresh token Stripe no longer accepts: the app was uninstalled, or the token expired. */
export class StripeAppGrantError extends ExternalServiceError {
  constructor() {
    super("Stripe n'accepte plus l'autorisation de Kledg (application désinstallée ou accès expiré) : reconnectez Stripe depuis la page Banque.")
    this.name = 'StripeAppGrantError'
  }
}

/** POST /v1/oauth/token with the developer key (HTTP basic, the key as user name). */
export async function requestStripeAppToken(
  config: StripeAppConfig,
  grant: { grant_type: 'authorization_code'; code: string } | { grant_type: 'refresh_token'; refresh_token: string },
  options: { fetch?: typeof fetch; now?: Date } = {},
): Promise<StripeAppTokens> {
  const now = options.now ?? new Date()
  const response = await bankFetch('Stripe', options.fetch ?? fetch, STRIPE_TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.secretKey}:`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams(grant).toString(),
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = body as { error?: string | { code?: string; message?: string }; error_description?: string } | null
    const code = typeof error?.error === 'string' ? error.error : error?.error?.code
    if (code === 'invalid_grant') throw new StripeAppGrantError()
    const detail = typeof error?.error === 'string' ? error.error_description : error?.error?.message
    throw providerError({ provider: 'Stripe', status: response.status, code, detail, operation: `oauth_${grant.grant_type}` })
  }
  const tokens = TokenSchema.safeParse(body)
  if (!tokens.success) throw new ExternalServiceError("Stripe n'a pas renvoyé de jetons d'accès : réessayez.")
  return {
    accessToken: tokens.data.access_token,
    refreshToken: tokens.data.refresh_token,
    accessTokenExpiresAt: new Date(now.getTime() + STRIPE_ACCESS_TOKEN_SECONDS * 1000),
    stripeUserId: tokens.data.stripe_user_id ?? null,
    livemode: tokens.data.livemode ?? null,
  }
}
