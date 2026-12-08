/**
 * Allocation keys of an analytic axis (#197 phase 2, docs/analytique.md):
 * a reusable split of the axis between its tags ("Loyer : 50 % Lyon, 50 %
 * Paris"), applied to a line from the entry page, by the MCP tools or by an
 * assignment rule.
 *
 * Invariants owned here:
 * - a key is in percent with two decimals at most (stored in hundredths of
 *   a percent), its shares add up to exactly 100 %, each tag once, tags of
 *   its own axis only;
 * - applying a key copies its split onto the line: changing the key later
 *   leaves the lines already split as they are;
 * - an archived key is no longer offered nor applied by rules; a key a rule
 *   uses is not deleted (409);
 * - writes take the axes lock of the company (manage-analytics.service.ts),
 *   every lookup is scoped by company.
 */

import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLogInTx } from '@/lib/audit/in-transaction'
import { ANALYTIC_NAME_MAX, KEY_NOT_FOUND, MAX_SHARES_PER_AXIS, basisPointsOf } from './allocations'
import { AXIS_NOT_FOUND, assertNoRuleUses, listAnalyticAxes, type AnalyticKeyView } from './manage-analytics.service'

export { KEY_NOT_FOUND, keyToShares } from './allocations'
export const MAX_KEYS_PER_AXIS = 100

const KeyShareSchema = z.object({
  tagId: z.string({ error: "L'étiquette est requise" }).min(1, "L'étiquette est requise").max(64),
  percent: z.number({ error: 'Pourcentage invalide' }),
})

const keyName = z
  .string({ error: 'Le nom de la clé est requis' })
  .trim()
  .min(1, 'Le nom de la clé est requis')
  .max(ANALYTIC_NAME_MAX, `${ANALYTIC_NAME_MAX} caractères au maximum`)

const keyShares = z
  .array(KeyShareSchema, { error: 'Parts invalides' })
  .min(1, 'Donnez au moins une étiquette à la clé')
  .max(MAX_SHARES_PER_AXIS, `${MAX_SHARES_PER_AXIS} étiquettes au maximum par clé`)

/** Body of POST /api/analytics/axes/[id]/keys. */
export const CreateKeyBodySchema = z.object({ name: keyName, shares: keyShares })
export type CreateKeyInput = z.infer<typeof CreateKeyBodySchema>

/** Body of PATCH /api/analytics/keys/[id]: given shares replace the split. */
export const UpdateKeyBodySchema = z.object({
  name: keyName.optional(),
  archived: z.boolean({ error: 'archived est vrai ou faux' }).optional(),
  shares: keyShares.optional(),
})
export type UpdateKeyInput = z.infer<typeof UpdateKeyBodySchema>

const LOCK = (companyId: string) => `kledg:analytic-axes:${companyId}`
const sameName = (a: string, b: string) => a.localeCompare(b, 'fr', { sensitivity: 'accent' }) === 0


type Db = Prisma.TransactionClient

/** Checks a split against the axis: tags of the axis, active, each once, 100 % in all. Answers the rows in hundredths of a percent. */
async function sharesOf(tx: Db, companyId: string, axisId: string, shares: CreateKeyInput['shares']) {
  const tags = await tx.analyticTag.findMany({ where: { companyId, axisId, id: { in: shares.map((s) => s.tagId) } }, select: { id: true, name: true, archivedAt: true } })
  const byId = new Map(tags.map((t) => [t.id, t]))
  const seen = new Set<string>()
  const rows: Array<{ tagId: string; basisPoints: number }> = []
  for (const share of shares) {
    const tag = byId.get(share.tagId)
    if (!tag) throw new ValidationError("Une étiquette de la clé n'est pas de cet axe.")
    if (tag.archivedAt) throw new ConflictError(`L'étiquette « ${tag.name} » est archivée : elle n'entre plus dans une clé.`)
    if (seen.has(tag.id)) throw new ValidationError(`L'étiquette « ${tag.name} » apparaît deux fois dans la clé.`)
    seen.add(tag.id)
    const bp = basisPointsOf(share.percent)
    if (bp === null || bp <= 0 || bp > 10_000) throw new ValidationError(`« ${tag.name} » : chaque pourcentage est positif, avec deux décimales au plus.`)
    rows.push({ tagId: tag.id, basisPoints: bp })
  }
  const total = rows.reduce((a, r) => a + r.basisPoints, 0)
  if (total !== 10_000) throw new ValidationError(`Les parts de la clé font ${(total / 100).toLocaleString('fr-FR')} %, et non 100 %.`)
  return rows
}

async function keyView(companyId: string, keyId: string): Promise<AnalyticKeyView> {
  for (const axis of await listAnalyticAxes(companyId)) {
    const key = axis.keys.find((k) => k.id === keyId)
    if (key) return key
  }
  throw new NotFoundError(KEY_NOT_FOUND)
}

/** Creates a key on an axis that is not archived. */
export async function createAnalyticKey(companyId: string, axisId: string, input: CreateKeyInput): Promise<AnalyticKeyView> {
  const key = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LOCK(companyId)}))`
    const axis = await tx.analyticAxis.findFirst({ where: { id: axisId, companyId }, select: { name: true, archivedAt: true, keys: { select: { name: true } } } })
    if (!axis) throw new NotFoundError(AXIS_NOT_FOUND)
    if (axis.archivedAt) throw new ConflictError(`L'axe « ${axis.name} » est archivé : rétablissez-le pour y ajouter une clé.`)
    if (axis.keys.length >= MAX_KEYS_PER_AXIS) throw new ConflictError(`${MAX_KEYS_PER_AXIS} clés au maximum par axe.`)
    if (axis.keys.some((k) => sameName(k.name, input.name))) throw new ConflictError(`La clé « ${input.name} » existe déjà sur l'axe « ${axis.name} ».`)
    const rows = await sharesOf(tx, companyId, axisId, input.shares)
    // The key relation (keyId, axisId, companyId) gives each share its axis and company
    const created = await tx.analyticKey.create({ data: { companyId, axisId, name: input.name, shares: { create: rows.map((r) => ({ tagId: r.tagId, basisPoints: r.basisPoints })) } }, select: { id: true } })
    await writeAuditLogInTx(tx, 'info', `Analytic key created: ${input.name}`, { action: 'ANALYTIC_KEY_CREATE', companyId, metadata: { axisId, keyId: created.id, shares: input.shares } })
    return created
  })
  return keyView(companyId, key.id)
}

/** Renames a key, replaces its split, or archives it and brings it back. */
export async function updateAnalyticKey(companyId: string, keyId: string, input: UpdateKeyInput): Promise<AnalyticKeyView> {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LOCK(companyId)}))`
    const key = await tx.analyticKey.findFirst({
      where: { id: keyId, companyId },
      select: { id: true, axisId: true, name: true, archivedAt: true, axis: { select: { name: true } }, shares: { select: { tagId: true, basisPoints: true } } },
    })
    if (!key) throw new NotFoundError(KEY_NOT_FOUND)
    if (input.name !== undefined) {
      const others = await tx.analyticKey.findMany({ where: { axisId: key.axisId, id: { not: keyId } }, select: { name: true } })
      if (others.some((k) => sameName(k.name, input.name!))) throw new ConflictError(`La clé « ${input.name} » existe déjà sur l'axe « ${key.axis.name} ».`)
    }
    if (input.shares !== undefined) {
      const rows = await sharesOf(tx, companyId, key.axisId, input.shares)
      await tx.analyticKeyShare.deleteMany({ where: { keyId } })
      await tx.analyticKeyShare.createMany({ data: rows.map((r) => ({ companyId, keyId, axisId: key.axisId, tagId: r.tagId, basisPoints: r.basisPoints })) })
    }
    await tx.analyticKey.update({
      where: { id: keyId },
      data: {
        ...(input.name !== undefined && { name: input.name }),
        ...(input.archived !== undefined && { archivedAt: input.archived ? new Date() : null }),
        // A new split is a change of the key even when name and status stay
        updatedAt: new Date(),
      },
    })
    // The split before: rules apply the key as it is when they run, so its history matters
    await writeAuditLogInTx(tx, 'info', 'Analytic key updated', {
      action: 'ANALYTIC_KEY_UPDATE',
      companyId,
      metadata: { keyId, ...input, before: { name: key.name, archived: key.archivedAt !== null, shares: key.shares } },
    })
  })
  return keyView(companyId, keyId)
}

/** Deletes a key no rule uses (409 otherwise). Lines it split keep their tags. */
export async function deleteAnalyticKey(companyId: string, keyId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LOCK(companyId)}))`
    const key = await tx.analyticKey.findFirst({ where: { id: keyId, companyId }, select: { name: true, shares: { select: { tagId: true, basisPoints: true } } } })
    if (!key) throw new NotFoundError(KEY_NOT_FOUND)
    await assertNoRuleUses(tx, companyId, { keyId }, `La clé « ${key.name} »`)
    await tx.analyticKey.delete({ where: { id: keyId } })
    await writeAuditLogInTx(tx, 'info', `Analytic key deleted: ${key.name}`, { action: 'ANALYTIC_KEY_DELETE', companyId, metadata: { keyId, name: key.name, shares: key.shares } })
  })
}
