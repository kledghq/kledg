/**
 * Stripe connected through the instance's Stripe app (#188), against
 * PostgreSQL, with Stripe's HTTP API mocked (no network): the install
 * creates the connection with its tokens encrypted, its ledger account and
 * its first sync; a reconnection keeps the connection, only with the same
 * Stripe account; a state that is not this user's, from this browser, is
 * refused; the access token is renewed when it expires, with the rotated
 * refresh token stored, and two renewals at once make one call to Stripe.
 * Fictitious data.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('stripe_app')
  process.env.ENCRYPTION_KEY ??= 'a'.repeat(64)
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let connection: typeof import('../stripe-app-connection.service')
let token: typeof import('../stripe-app-token')
let app: typeof import('../providers/stripe/app')
let credentials: typeof import('../credentials')

const CONFIG = { clientId: 'ca_0123456789abcdef', secretKey: 'rk_live_0123456789abcdef', authorizeUrl: 'https://marketplace.stripe.com/oauth/v2/authorize' }
const NOW = new Date('2026-12-05T10:00:00Z')
const USER = 'user-stripe-app'

let issued = 0
let stripeAccount = 'acct_1'
const calls: Array<{ url: string; init: RequestInit }> = []

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** Stripe: the token endpoint (a new pair at each call) and the balance read by the first sync. */
async function stripeMock(url: string, init: RequestInit): Promise<Response> {
  calls.push({ url, init })
  const parsed = new URL(url)
  if (parsed.pathname === '/v1/oauth/token') {
    issued++
    // Slow enough for a second renewal to arrive while the first holds the lock
    await new Promise((resolve) => setTimeout(resolve, 50))
    const grant = new URLSearchParams(String(init.body))
    if (grant.get('refresh_token') === 'rt_revoked') return json({ error: 'invalid_grant', error_description: 'revoked' }, 400)
    return json({ access_token: `at_${issued}`, refresh_token: `rt_${issued}`, stripe_user_id: stripeAccount, livemode: true, scope: 'stripe_apps', token_type: 'bearer' })
  }
  if (parsed.pathname === '/v1/balance') return json({ object: 'balance', available: [{ amount: 12345, currency: 'eur' }], pending: [], livemode: true })
  if (parsed.pathname === '/v1/balance_transactions') return json({ object: 'list', data: [], has_more: false })
  return json({ error: { message: 'not found' } }, 404)
}

describe.skipIf(!available)('Stripe app connection (PostgreSQL, mocked Stripe API)', () => {
  let books: Books

  beforeAll(async () => {
    await prepareTestDatabase('stripe_app')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    connection = await import('../stripe-app-connection.service')
    token = await import('../stripe-app-token')
    app = await import('../providers/stripe/app')
    credentials = await import('../credentials')
  })

  beforeEach(async () => {
    process.env.RATE_LIMIT_DISABLED = 'true'
    issued = 0
    stripeAccount = 'acct_1'
    calls.length = 0
    vi.stubGlobal('fetch', vi.fn(stripeMock))
    await prepareTestDatabase('stripe_app')
    books = await seedBooks(prisma, svc, { siren: '900000401', slug: 'stripe-app' })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.RATE_LIMIT_DISABLED
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  const stored = async (integrationId: string) => {
    const row = await prisma.integration.findUniqueOrThrow({ where: { id: integrationId } })
    return { row, plain: credentials.openCredentials('STRIPE', row.credentials, row.credentialsEncrypted, process.env.ENCRYPTION_KEY!, books.companyId) }
  }

  /** Starts as the user, then comes back from Stripe with a code. */
  const install = async (input: { integrationId?: string; balanceAccount?: '517' | '467' } = {}) => {
    const { url, state } = await connection.startStripeAppConnection(
      books.companyId,
      USER,
      { integrationId: input.integrationId, balanceAccount: input.balanceAccount ?? '517', granularity: 'payment' },
      { config: CONFIG },
    )
    expect(new URL(url).searchParams.get('state')).toBe(state)
    return connection.finishStripeAppConnection({ companyId: books.companyId, userId: USER, query: { code: 'ac_1', state }, cookieState: state, config: CONFIG })
  }

  it('connects in one click: tokens encrypted, the 517100 account, the first sync with the access token', async () => {
    expect(await install()).toBe('connected')
    const integration = await prisma.integration.findFirstOrThrow({ where: { companyId: books.companyId, provider: 'STRIPE' } })
    const { row, plain } = await stored(integration.id)
    expect(row).toMatchObject({ status: 'active', credentialsEncrypted: true, config: { balanceAccount: '517', granularity: 'payment' } })
    expect(plain).toMatchObject({ auth: 'app', accessToken: 'at_1', refreshToken: 'rt_1', stripeUserId: 'acct_1', livemode: true })
    // Sealed at rest: the stored JSON holds neither token
    expect(JSON.stringify(row.credentials)).not.toMatch(/at_1|rt_1/)
    expect(await prisma.account.count({ where: { companyId: books.companyId, code: '517100' } })).toBe(1)
    const account = await prisma.bankAccount.findFirstOrThrow({ where: { bankConnection: { integrationId: integration.id } } })
    expect(account).toMatchObject({ externalAccountId: 'EUR', ledgerAccountCode: '517100' })
    const balance = calls.find((c) => new URL(c.url).pathname === '/v1/balance')!
    expect((balance.init.headers as Record<string, string>).Authorization).toBe('Bearer at_1')
  })

  it('refuses a state from another user or without this browser’s cookie, and a second connection', async () => {
    const { state } = await connection.startStripeAppConnection(books.companyId, USER, { balanceAccount: '517', granularity: 'payment' }, { config: CONFIG })
    await expect(
      connection.finishStripeAppConnection({ companyId: books.companyId, userId: 'someone-else', query: { code: 'ac_1', state }, cookieState: state, config: CONFIG }),
    ).rejects.toMatchObject({ statusCode: 403 })
    await expect(
      connection.finishStripeAppConnection({ companyId: books.companyId, userId: USER, query: { code: 'ac_1', state }, cookieState: null, config: CONFIG }),
    ).rejects.toMatchObject({ statusCode: 403 })
    expect(issued).toBe(0)

    expect(await connection.finishStripeAppConnection({ companyId: books.companyId, userId: USER, query: { state }, cookieState: state, config: CONFIG })).toBe('denied')
    expect(await install()).toBe('connected')
    await expect(connection.startStripeAppConnection(books.companyId, USER, { balanceAccount: '517', granularity: 'payment' }, { config: CONFIG })).rejects.toMatchObject({ statusCode: 409 })
    await expect(connection.startStripeAppConnection(books.companyId, USER, { balanceAccount: '517', granularity: 'payment' }, { config: null })).rejects.toMatchObject({ statusCode: 400 })
  })

  it('reconnects the same Stripe account, and refuses another one', async () => {
    await install()
    const integration = await prisma.integration.findFirstOrThrow({ where: { companyId: books.companyId, provider: 'STRIPE' } })
    expect(await install({ integrationId: integration.id })).toBe('connected')
    expect((await stored(integration.id)).plain).toMatchObject({ accessToken: 'at_2', refreshToken: 'rt_2' })

    stripeAccount = 'acct_other'
    expect(await install({ integrationId: integration.id })).toBe('other-account')
    expect((await stored(integration.id)).plain).toMatchObject({ refreshToken: 'rt_2', stripeUserId: 'acct_1' })
    expect(await prisma.integration.count({ where: { companyId: books.companyId, provider: 'STRIPE' } })).toBe(1)
  })

  it('replaces a restricted key when a key connection moves to the app', async () => {
    const integration = await prisma.integration.create({
      data: {
        companyId: books.companyId,
        provider: 'STRIPE',
        type: 'BANKING',
        name: 'Stripe',
        status: 'active',
        credentials: credentials.sealCredentials('STRIPE', { secretKey: 'rk_live_0123456789abcdef' }, process.env.ENCRYPTION_KEY!, books.companyId) as object,
        credentialsEncrypted: true,
        config: { balanceAccount: '517', granularity: 'payment' },
      },
    })
    expect(await install({ integrationId: integration.id })).toBe('connected')
    const { plain } = await stored(integration.id)
    expect(plain.secretKey).toBeUndefined()
    expect(plain).toMatchObject({ auth: 'app', accessToken: 'at_1' })
  })

  describe('stripeAppAccessToken', () => {
    const connect = async (accessTokenExpiresAt: Date, refreshToken = 'rt_0') =>
      prisma.integration.create({
        data: {
          companyId: books.companyId,
          provider: 'STRIPE',
          type: 'BANKING',
          name: 'Stripe',
          status: 'active',
          credentials: credentials.sealCredentials(
            'STRIPE',
            { auth: 'app', accessToken: 'at_0', refreshToken, accessTokenExpiresAt: accessTokenExpiresAt.toISOString() },
            process.env.ENCRYPTION_KEY!,
            books.companyId,
          ) as object,
          credentialsEncrypted: true,
        },
      })
    const at = (date: Date) => ({ config: CONFIG, now: () => date })

    it('uses the stored token while it is valid, and renews it within two minutes of its expiry, storing the new refresh token', async () => {
      const integration = await connect(new Date(NOW.getTime() + 30 * 60_000))
      expect(await token.stripeAppAccessToken(integration.id, books.companyId, at(NOW))).toBe('at_0')
      expect(issued).toBe(0)

      expect(await token.stripeAppAccessToken(integration.id, books.companyId, at(new Date(NOW.getTime() + 29 * 60_000)))).toBe('at_1')
      const call = calls.find((c) => new URL(c.url).pathname === '/v1/oauth/token')!
      expect(String(call.init.body)).toBe('grant_type=refresh_token&refresh_token=rt_0')
      expect((await stored(integration.id)).plain).toMatchObject({ accessToken: 'at_1', refreshToken: 'rt_1' })
    })

    it('renews once when two reads need a token at the same time (the refresh token rotates)', async () => {
      const integration = await connect(new Date(NOW.getTime() - 60_000))
      const tokens = await Promise.all([token.stripeAppAccessToken(integration.id, books.companyId, at(NOW)), token.stripeAppAccessToken(integration.id, books.companyId, at(NOW))])
      expect(tokens).toEqual(['at_1', 'at_1'])
      expect(issued).toBe(1)
    })

    it('asks to reconnect when Stripe refuses the refresh token, or the instance no longer has its app', async () => {
      const revoked = await connect(new Date(NOW.getTime() - 60_000), 'rt_revoked')
      await expect(token.stripeAppAccessToken(revoked.id, books.companyId, at(NOW))).rejects.toBeInstanceOf(app.StripeAppGrantError)
      await prisma.integration.delete({ where: { id: revoked.id } })
      const orphan = await connect(new Date(NOW.getTime() - 60_000))
      await expect(token.stripeAppAccessToken(orphan.id, books.companyId, { config: null, now: () => NOW })).rejects.toThrow(token.STRIPE_APP_NOT_CONFIGURED_MESSAGE)
    })
  })
})
