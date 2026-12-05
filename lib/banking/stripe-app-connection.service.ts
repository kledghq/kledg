/**
 * Stripe connected in one click through the instance's Stripe app (#188,
 * lib/banking/providers/stripe/app.ts), instead of a restricted key:
 *
 * 1. startStripeAppConnection: the settings chosen in Kledg (balance
 *    account, granularity) go in a signed state, and the user goes to the
 *    app's install page at Stripe, where they choose the account and
 *    accept the app's read permissions.
 * 2. finishStripeAppConnection, from the callback: the state must match the
 *    cookie of the browser that started and be this user's; the code is
 *    exchanged for an access token and a refresh token, stored encrypted;
 *    a new connection gets its ledger account and its rules, as with a key
 *    (stripe-setup.service.ts), then the first sync runs.
 *
 * A reconnection (the app was uninstalled, or the refresh token expired
 * after a year without sync) keeps the connection and its accounts, but
 * only with the same Stripe account: another one would mix two balances.
 */

import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { ConflictError, ForbiddenError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { mergeSealed, requireEncryptionKey } from '@/lib/banking/credentials'
import { errorReason } from '@/lib/banking/errors'
import {
  createStripeAppState,
  readStripeAppState,
  requestStripeAppToken,
  stripeAppConfig,
  stripeAppInstallUrl,
  type StripeAppConfig,
  type StripeAppState,
} from '@/lib/banking/providers/stripe/app'
import { setUpStripeBooks } from '@/lib/banking/stripe-setup.service'
import { getEncryptionKey } from '@/lib/crypto/encryption-key'
import { StripeConnectionConfig } from '@/lib/integrations/create-integration.service'
import { syncIntegration } from '@/lib/integrations/sync'
import { IntegrationFeature } from '@/lib/integrations/types'
import { logger } from '@/lib/logger'
import { prisma } from '@/lib/prisma'

export const STRIPE_APP_UNAVAILABLE_MESSAGE =
  "La connexion en un clic n'est pas proposée sur cette instance : connectez Stripe avec une clé restreinte."

export const StartStripeAppSchema = z.object({
  companyId: z.string().min(1),
  /** The connection to reconnect; absent for a new one. */
  integrationId: z.string().min(1).max(100).optional(),
  balanceAccount: StripeConnectionConfig.shape.balanceAccount,
  granularity: StripeConnectionConfig.shape.granularity,
})
export type StartStripeAppInput = z.infer<typeof StartStripeAppSchema>

/** Whether this instance offers the Stripe app (the connection dialog shows its button). */
export function isStripeAppAvailable(): boolean {
  return stripeAppConfig() !== null
}

/** Step 1: the install URL at Stripe, and the state to keep in the browser's cookie. */
export async function startStripeAppConnection(
  companyId: string,
  userId: string,
  input: Omit<StartStripeAppInput, 'companyId'>,
  options: { config?: StripeAppConfig | null; now?: Date } = {},
): Promise<{ url: string; state: string }> {
  const config = options.config === undefined ? stripeAppConfig() : options.config
  if (!config) throw new ValidationError(STRIPE_APP_UNAVAILABLE_MESSAGE)
  const existing = await prisma.integration.findFirst({ where: { companyId, provider: 'STRIPE', type: 'BANKING' }, select: { id: true } })
  if (input.integrationId) {
    if (existing?.id !== input.integrationId) throw new ValidationError('Connexion Stripe introuvable : rechargez la page.')
  } else if (existing) {
    throw new ConflictError('Stripe est déjà connecté pour cette société : modifiez la connexion existante.')
  }
  const state = createStripeAppState(
    { companyId, userId, integrationId: input.integrationId ?? null, balanceAccount: input.balanceAccount, granularity: input.granularity },
    requireEncryptionKey(),
    options.now,
  )
  return { url: stripeAppInstallUrl(config, state), state }
}

/** Company of the state being completed (resolver of the callback route), or null. */
export function companyOfStripeAppState(state: string | null | undefined): string | null {
  const key = getEncryptionKey()
  return key ? (readStripeAppState(state, key)?.companyId ?? null) : null
}

/** Query of the callback: Stripe sends `code` and echoes `state` (no code when the user leaves). */
export const StripeAppCallbackSchema = z.object({
  code: z.string().max(512, "Code d'autorisation invalide.").optional(),
  state: z.string().max(2048).optional(),
})

/**
 * Where the callback sends the browser back (the Banque page, ?stripe=):
 * connected, denied (no code), exists (a connection was made meanwhile),
 * other-account (a reconnection to another Stripe account), error.
 */
export type StripeAppOutcome = 'connected' | 'denied' | 'exists' | 'other-account' | 'error'

const DENIED_STATE = "Cette connexion à Stripe n'a pas été commencée par vous dans ce navigateur : recommencez depuis la page Banque."

/** Credentials stored for a connection through the app (replacing a restricted key, if any). */
function appCredentials(tokens: Awaited<ReturnType<typeof requestStripeAppToken>>): Record<string, unknown> {
  return {
    auth: 'app',
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    accessTokenExpiresAt: tokens.accessTokenExpiresAt.toISOString(),
    stripeUserId: tokens.stripeUserId,
    livemode: tokens.livemode,
    secretKey: null,
  }
}

/** Stores the tokens: a new connection, or the same one reconnected. */
async function saveConnection(
  state: StripeAppState,
  tokens: Awaited<ReturnType<typeof requestStripeAppToken>>,
  encryptionKey: string,
): Promise<{ outcome: StripeAppOutcome; integrationId?: string; created?: boolean }> {
  const { companyId } = state
  return prisma.$transaction(async (tx) => {
    // Same lock as createIntegration: one Stripe connection per company
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:integration:${companyId}:STRIPE`}))`
    const existing = await tx.integration.findFirst({
      where: { companyId, provider: 'STRIPE', type: 'BANKING' },
      select: { id: true, credentials: true },
    })
    if (!state.integrationId) {
      if (existing) return { outcome: 'exists' }
      const created = await tx.integration.create({
        data: {
          companyId,
          provider: 'STRIPE',
          type: 'BANKING',
          name: 'Stripe',
          credentials: mergeSealed('STRIPE', {}, appCredentials(tokens), encryptionKey, companyId) as Prisma.InputJsonValue,
          credentialsEncrypted: true,
          status: 'active',
          config: StripeConnectionConfig.parse({ balanceAccount: state.balanceAccount, granularity: state.granularity }),
          featureConfigs: {
            create: [IntegrationFeature.BANKING_ACCOUNTS, IntegrationFeature.BANKING_TRANSACTIONS].map((feature) => ({ feature, enabled: true })),
          },
        },
        select: { id: true },
      })
      return { outcome: 'connected', integrationId: created.id, created: true }
    }
    if (existing?.id !== state.integrationId) return { outcome: 'error' }
    const storedAccount = (existing.credentials as { stripeUserId?: unknown } | null)?.stripeUserId
    if (typeof storedAccount === 'string' && tokens.stripeUserId && storedAccount !== tokens.stripeUserId) return { outcome: 'other-account' }
    await tx.integration.update({
      where: { id: existing.id },
      data: {
        credentials: mergeSealed('STRIPE', existing.credentials, appCredentials(tokens), encryptionKey, companyId) as Prisma.InputJsonValue,
        credentialsEncrypted: true,
        status: 'active',
      },
    })
    await tx.bankConnection.updateMany({ where: { integrationId: existing.id }, data: { status: 'active', lastSyncError: null } })
    return { outcome: 'connected', integrationId: existing.id, created: false }
  })
}

/**
 * Step 2, as the callback runs it: the browser always lands back on the
 * Banque page, so a failure becomes an outcome (its reason goes to the log);
 * a state that is not this user's, from this browser, is refused (403).
 */
export async function finishStripeAppConnection(input: {
  companyId: string
  userId: string
  query: z.infer<typeof StripeAppCallbackSchema>
  cookieState: string | null
  config?: StripeAppConfig | null
  fetch?: typeof fetch
  now?: Date
}): Promise<StripeAppOutcome> {
  const encryptionKey = requireEncryptionKey()
  const state = readStripeAppState(input.query.state, encryptionKey, input.now)
  if (!state || input.query.state !== input.cookieState || state.userId !== input.userId || state.companyId !== input.companyId) {
    throw new ForbiddenError(DENIED_STATE)
  }
  if (!input.query.code) return 'denied'
  const config = input.config === undefined ? stripeAppConfig() : input.config
  if (!config) return 'error'

  let saved: Awaited<ReturnType<typeof saveConnection>>
  try {
    const tokens = await requestStripeAppToken(config, { grant_type: 'authorization_code', code: input.query.code }, { fetch: input.fetch, now: input.now })
    saved = await saveConnection(state, tokens, encryptionKey)
  } catch (error) {
    logger.warn('[Stripe] App authorization failed', { companyId: input.companyId, reason: errorReason(error) })
    return 'error'
  }
  if (saved.outcome !== 'connected' || !saved.integrationId) return saved.outcome

  // A new connection: its ledger account and rules, before the first sync maps the account
  if (saved.created) await setUpStripeBooks(input.companyId, state.balanceAccount)
  await writeAuditLog('info', saved.created ? 'Stripe connected through the Stripe app' : 'Stripe reconnected through the Stripe app', {
    action: 'BANK_STRIPE_APP_CONNECT',
    companyId: input.companyId,
    metadata: { integrationId: saved.integrationId },
  })
  const sync = await syncIntegration(saved.integrationId, encryptionKey, [IntegrationFeature.BANKING_ACCOUNTS, IntegrationFeature.BANKING_TRANSACTIONS])
  if (!sync.success) logger.warn('[Stripe] First sync failed', { companyId: input.companyId, errors: sync.errors.length })
  return 'connected'
}
