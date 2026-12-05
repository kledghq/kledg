/**
 * The Stripe app of the instance (#188, lib/banking/providers/stripe/app.ts):
 * its settings from the environment, the signed state, the install link and
 * the token requests, shaped like Stripe's docs
 * (https://docs.stripe.com/stripe-apps/api-authentication/oauth). No network.
 */

import { describe, expect, it } from 'vitest'
import {
  createStripeAppState,
  readStripeAppState,
  requestStripeAppToken,
  STRIPE_ACCESS_TOKEN_SECONDS,
  stripeAppConfig,
  StripeAppGrantError,
  stripeAppInstallUrl,
} from '../providers/stripe/app'

const KEY = 'k'.repeat(64)
const NOW = new Date('2026-12-05T10:00:00Z')
const ENV = { STRIPE_APP_CLIENT_ID: 'ca_0123456789abcdef', STRIPE_APP_SECRET_KEY: 'rk_live_0123456789abcdef' }
const CONFIG = stripeAppConfig(ENV)!
const STATE = { companyId: 'company1', userId: 'user1', integrationId: null, balanceAccount: '517' as const, granularity: 'payment' as const }

describe('stripeAppConfig', () => {
  it('is offered with a client id and a developer key, at the Marketplace install link by default', () => {
    expect(CONFIG).toEqual({ ...{ clientId: ENV.STRIPE_APP_CLIENT_ID, secretKey: ENV.STRIPE_APP_SECRET_KEY }, authorizeUrl: 'https://marketplace.stripe.com/oauth/v2/authorize' })
    expect(stripeAppConfig({ ...ENV, STRIPE_APP_SECRET_KEY: 'sk_test_0123456789abcdef' })?.secretKey).toBe('sk_test_0123456789abcdef')
  })

  it('is hidden without both settings, or with malformed ones', () => {
    expect(stripeAppConfig({})).toBeNull()
    expect(stripeAppConfig({ STRIPE_APP_CLIENT_ID: ENV.STRIPE_APP_CLIENT_ID })).toBeNull()
    expect(stripeAppConfig({ ...ENV, STRIPE_APP_CLIENT_ID: 'acct_123456789' })).toBeNull()
    expect(stripeAppConfig({ ...ENV, STRIPE_APP_SECRET_KEY: 'pk_live_0123456789abcdef' })).toBeNull()
  })

  it('takes a test install link of the app, on the Marketplace only (it receives the state)', () => {
    const test = 'https://marketplace.stripe.com/oauth/v2/chnlink_test123/authorize'
    expect(stripeAppConfig({ ...ENV, STRIPE_APP_AUTHORIZE_URL: test })?.authorizeUrl).toBe(test)
    expect(stripeAppConfig({ ...ENV, STRIPE_APP_AUTHORIZE_URL: 'https://evil.example/oauth' })).toBeNull()
    expect(stripeAppConfig({ ...ENV, STRIPE_APP_AUTHORIZE_URL: 'http://marketplace.stripe.com/oauth/v2/authorize' })).toBeNull()
  })
})

describe('the signed state', () => {
  it('carries the company, the user and the settings for ten minutes', () => {
    const state = createStripeAppState({ ...STATE, balanceAccount: '467', granularity: 'payout' }, KEY, NOW)
    expect(readStripeAppState(state, KEY, NOW)).toMatchObject({ companyId: 'company1', userId: 'user1', integrationId: null, balanceAccount: '467', granularity: 'payout' })
    expect(readStripeAppState(state, KEY, new Date(NOW.getTime() + 601_000))).toBeNull()
  })

  it('refuses a state altered, signed with another key, or malformed', () => {
    const state = createStripeAppState(STATE, KEY, NOW)
    const [payload, signature] = state.split('.')
    const forged = Buffer.from(JSON.stringify({ ...STATE, companyId: 'company2', expiresAt: NOW.getTime() + 60_000 })).toString('base64url')
    expect(readStripeAppState(`${forged}.${signature}`, KEY, NOW)).toBeNull()
    expect(readStripeAppState(state, 'x'.repeat(64), NOW)).toBeNull()
    expect(readStripeAppState(`${payload}`, KEY, NOW)).toBeNull()
    expect(readStripeAppState(null, KEY, NOW)).toBeNull()
  })
})

it('sends the user to the install link with the client id, the redirect URI and the state', () => {
  const url = new URL(stripeAppInstallUrl(CONFIG, 'the-state'))
  expect(url.origin + url.pathname).toBe('https://marketplace.stripe.com/oauth/v2/authorize')
  expect(url.searchParams.get('client_id')).toBe(ENV.STRIPE_APP_CLIENT_ID)
  expect(url.searchParams.get('redirect_uri')).toMatch(/\/api\/banking\/stripe\/callback$/)
  expect(url.searchParams.get('state')).toBe('the-state')
})

describe('requestStripeAppToken', () => {
  const answer = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

  it('exchanges a code with the developer key, and keeps the access token for less than its hour', async () => {
    const seen: Array<{ url: string; init: RequestInit }> = []
    const tokens = await requestStripeAppToken(
      CONFIG,
      { grant_type: 'authorization_code', code: 'ac_123' },
      {
        now: NOW,
        fetch: (async (url: string, init: RequestInit) => {
          seen.push({ url, init })
          return answer({ access_token: 'at_1', refresh_token: 'rt_1', stripe_user_id: 'acct_1', livemode: true, scope: 'stripe_apps', token_type: 'bearer' })()
        }) as typeof fetch,
      },
    )
    expect(seen[0].url).toBe('https://api.stripe.com/v1/oauth/token')
    expect(seen[0].init.method).toBe('POST')
    expect((seen[0].init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from(`${ENV.STRIPE_APP_SECRET_KEY}:`).toString('base64')}`)
    expect(seen[0].init.body).toBe('grant_type=authorization_code&code=ac_123')
    expect(tokens).toEqual({
      accessToken: 'at_1',
      refreshToken: 'rt_1',
      stripeUserId: 'acct_1',
      livemode: true,
      accessTokenExpiresAt: new Date(NOW.getTime() + STRIPE_ACCESS_TOKEN_SECONDS * 1000),
    })
    expect(STRIPE_ACCESS_TOKEN_SECONDS).toBeLessThan(3600)
  })

  it('names a refused grant (app uninstalled, token expired) so the user reconnects', async () => {
    const refused = answer({ error: 'invalid_grant', error_description: 'Refresh token expired' }, 400) as unknown as typeof fetch
    await expect(requestStripeAppToken(CONFIG, { grant_type: 'refresh_token', refresh_token: 'rt_old' }, { fetch: refused })).rejects.toBeInstanceOf(StripeAppGrantError)
  })

  it('refuses an answer without both tokens', async () => {
    const partial = answer({ access_token: 'at_1' }) as unknown as typeof fetch
    await expect(requestStripeAppToken(CONFIG, { grant_type: 'authorization_code', code: 'ac_1' }, { fetch: partial })).rejects.toThrow("jetons d'accès")
  })
})
