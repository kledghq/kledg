/**
 * Access token of a Stripe connection made through the Stripe app (#188,
 * lib/banking/providers/stripe/app.ts).
 *
 * An access token lasts one hour; renewing it rotates the refresh token, and
 * the previous one expires. Two renewals at once (a sync and an import of
 * invoices, two instances of the app) would each send the same refresh
 * token, and the second would fail. So the renewal runs under a lock of the
 * integration row (SELECT ... FOR UPDATE), and reads the credentials again
 * once it holds it: a renewal that waited finds the token the first one
 * stored, and uses it. The new tokens are stored in the same transaction.
 */

import type { Prisma } from '@prisma/client'
import { ValidationError } from '@/lib/accounting/errors'
import { mergeSealed, openCredentials, requireEncryptionKey } from '@/lib/banking/credentials'
import { requestStripeAppToken, stripeAppConfig, type StripeAppConfig } from '@/lib/banking/providers/stripe/app'
import { prisma } from '@/lib/prisma'

/** A token closer than this to its expiry is renewed first. */
const MARGIN_MS = 2 * 60_000

export const STRIPE_APP_NOT_CONFIGURED_MESSAGE =
  "Cette connexion Stripe passe par l'application Stripe de l'instance, qui n'est plus configurée : reconnectez Stripe avec une clé restreinte depuis la page Banque."

/** Stored credentials of a connection made through the app. */
export function isStripeAppCredentials(credentials: Record<string, unknown>): boolean {
  return credentials.auth === 'app'
}

/**
 * A valid access token of the connection, renewed when it expires within
 * two minutes. `config` and `fetch` are for tests.
 */
export async function stripeAppAccessToken(
  integrationId: string,
  companyId: string,
  options: { config?: StripeAppConfig | null; fetch?: typeof fetch; now?: () => Date; encryptionKey?: string } = {},
): Promise<string> {
  const now = options.now ?? (() => new Date())
  const encryptionKey = options.encryptionKey ?? requireEncryptionKey()
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "integrations" WHERE "id" = ${integrationId} AND "companyId" = ${companyId} FOR UPDATE`
      const integration = await tx.integration.findFirst({
        where: { id: integrationId, companyId, provider: 'STRIPE' },
        select: { credentials: true, credentialsEncrypted: true },
      })
      if (!integration) throw new ValidationError("Connexion Stripe introuvable : reconnectez Stripe depuis la page Banque.")
      const credentials = openCredentials('STRIPE', integration.credentials, integration.credentialsEncrypted, encryptionKey, companyId)
      const expiresAt = typeof credentials.accessTokenExpiresAt === 'string' ? Date.parse(credentials.accessTokenExpiresAt) : NaN
      if (typeof credentials.accessToken === 'string' && credentials.accessToken && expiresAt - MARGIN_MS > now().getTime()) {
        return credentials.accessToken
      }
      const config = options.config === undefined ? stripeAppConfig() : options.config
      if (!config) throw new ValidationError(STRIPE_APP_NOT_CONFIGURED_MESSAGE)
      if (typeof credentials.refreshToken !== 'string' || !credentials.refreshToken) {
        throw new ValidationError("La connexion Stripe n'a plus de jeton de renouvellement : reconnectez Stripe depuis la page Banque.")
      }
      const tokens = await requestStripeAppToken(config, { grant_type: 'refresh_token', refresh_token: credentials.refreshToken }, { fetch: options.fetch, now: now() })
      await tx.integration.update({
        where: { id: integrationId },
        data: {
          credentials: mergeSealed(
            'STRIPE',
            integration.credentials,
            { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, accessTokenExpiresAt: tokens.accessTokenExpiresAt.toISOString() },
            encryptionKey,
            companyId,
          ) as Prisma.InputJsonValue,
          credentialsEncrypted: true,
        },
      })
      return tokens.accessToken
    },
    // The renewal is one HTTP call (bankFetch times out first); a second caller waits for it
    { maxWait: 30_000, timeout: 45_000 },
  )
}
