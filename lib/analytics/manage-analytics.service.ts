/**
 * Analytic axes and their tags (#197, docs/analytique.md): a company splits
 * its result along axes (Projet, Activité, Établissement...), each with its
 * tags. Lines of entries are given to tags by
 * set-entry-analytics.service.ts.
 *
 * Invariants owned here (the database repeats the structural ones):
 * - names are unique per company (axes) and per axis (tags), compared
 *   without case, so "Projet A" and "projet a" are one tag;
 * - a tag a line, a key or a rule uses is never deleted, nor its axis: it
 *   is archived, keeps its allocations and the report still shows it, but it
 *   takes no new line (the history of the analytic result stays whole);
 * - every lookup is scoped by company.
 */

import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLogInTx } from '@/lib/audit/in-transaction'
import { ANALYTIC_NAME_MAX, AXIS_NOT_FOUND, MAX_ANALYTIC_AXES, MAX_TAGS_PER_AXIS, TAG_NOT_FOUND } from './allocations'

export { AXIS_NOT_FOUND, TAG_NOT_FOUND } from './allocations'

const name = (label: string) =>
  z
    .string({ error: `Le nom ${label} est requis` })
    .trim()
    .min(1, `Le nom ${label} est requis`)
    .max(ANALYTIC_NAME_MAX, `${ANALYTIC_NAME_MAX} caractères au maximum`)

/** Body of POST /api/analytics/axes. */
export const CreateAxisBodySchema = z.object({
  name: name("de l'axe"),
  /** Tags created with the axis. */
  tags: z.array(name("de l'étiquette"), { error: 'Liste d’étiquettes invalide' }).max(50, '50 étiquettes au maximum à la création').optional(),
})
export type CreateAxisInput = z.infer<typeof CreateAxisBodySchema>

/** Body of PATCH /api/analytics/axes/[id] and /api/analytics/tags/[id]. */
export const UpdateAnalyticBodySchema = z.object({
  name: name('').optional(),
  archived: z.boolean({ error: 'archived est vrai ou faux' }).optional(),
})
export type UpdateAnalyticInput = z.infer<typeof UpdateAnalyticBodySchema>

/** Body of POST /api/analytics/axes/[id]/tags. */
export const CreateTagBodySchema = z.object({ name: name("de l'étiquette") })

export interface AnalyticTagView {
  id: string
  axisId: string
  name: string
  archived: boolean
  /** Lines given (in part) to the tag: a used tag is archived, never deleted. */
  lineCount: number
}

export interface AnalyticKeyView {
  id: string
  axisId: string
  name: string
  archived: boolean
  /** The split, by tag, in percent (two decimals). */
  shares: Array<{ tagId: string; tagName: string; percent: number }>
  /** Rules that apply the key to the entries they create. */
  ruleCount: number
}

export interface AnalyticAxisView {
  id: string
  name: string
  archived: boolean
  tags: AnalyticTagView[]
  /** Allocation keys of the axis (#197 phase 2), archived ones last. */
  keys: AnalyticKeyView[]
}

const sameName = (a: string, b: string) => a.localeCompare(b, 'fr', { sensitivity: 'accent' }) === 0

/**
 * The axes of the company with their tags, by name; archived ones last
 * (absent unless `includeArchived`).
 */
export async function listAnalyticAxes(companyId: string, options: { includeArchived?: boolean } = {}): Promise<AnalyticAxisView[]> {
  const includeArchived = options.includeArchived ?? true
  const [axes, usage] = await Promise.all([
    prisma.analyticAxis.findMany({
      where: { companyId, ...(includeArchived ? {} : { archivedAt: null }) },
      select: {
        id: true,
        name: true,
        archivedAt: true,
        tags: { where: includeArchived ? {} : { archivedAt: null }, select: { id: true, axisId: true, name: true, archivedAt: true }, orderBy: { name: 'asc' } },
        keys: {
          where: includeArchived ? {} : { archivedAt: null },
          select: {
            id: true,
            axisId: true,
            name: true,
            archivedAt: true,
            shares: { select: { tagId: true, basisPoints: true, tag: { select: { name: true } } }, orderBy: { basisPoints: 'desc' } },
            _count: { select: { ruleAnalytics: true } },
          },
          orderBy: { name: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.entryLineAllocation.groupBy({ by: ['tagId'], where: { companyId }, _count: { _all: true } }),
  ])
  const lines = new Map(usage.map((u) => [u.tagId, u._count._all]))
  const byArchived = <T extends { archived: boolean }>(a: T, b: T) => Number(a.archived) - Number(b.archived)
  return axes
    .map((axis) => ({
      id: axis.id,
      name: axis.name,
      archived: axis.archivedAt !== null,
      tags: axis.tags
        .map((t) => ({ id: t.id, axisId: t.axisId, name: t.name, archived: t.archivedAt !== null, lineCount: lines.get(t.id) ?? 0 }))
        .sort(byArchived),
      keys: axis.keys
        .map((k) => ({
          id: k.id,
          axisId: k.axisId,
          name: k.name,
          archived: k.archivedAt !== null,
          shares: k.shares.map((sh) => ({ tagId: sh.tagId, tagName: sh.tag.name, percent: sh.basisPoints / 100 })),
          ruleCount: k._count.ruleAnalytics,
        }))
        .sort(byArchived),
    }))
    .sort(byArchived)
}

async function findAxis(companyId: string, axisId: string) {
  const axis = await prisma.analyticAxis.findFirst({ where: { id: axisId, companyId }, select: { id: true, name: true, archivedAt: true } })
  if (!axis) throw new NotFoundError(AXIS_NOT_FOUND)
  return axis
}

async function findTag(companyId: string, tagId: string) {
  const tag = await prisma.analyticTag.findFirst({
    where: { id: tagId, companyId },
    select: { id: true, axisId: true, name: true, archivedAt: true, axis: { select: { name: true, archivedAt: true } } },
  })
  if (!tag) throw new NotFoundError(TAG_NOT_FOUND)
  return tag
}

/**
 * Refuses to delete what a rule, an invoice or an expense report gives to
 * the entries it creates (an axis, a tag or a key).
 */
export async function assertNoRuleUses(
  tx: Prisma.TransactionClient,
  companyId: string,
  where: { axisId?: string; tagId?: string; keyId?: string },
  what: string,
): Promise<void> {
  const rules = await tx.transactionRuleAnalytic.findMany({ where: { companyId, ...where }, select: { rule: { select: { name: true } } }, take: 3 })
  if (rules.length > 0) {
    throw new ConflictError(
      `${what} sert à la règle d'affectation ${rules.map((r) => `« ${r.rule.name} »`).join(', ')}\u00a0: changez d'abord la règle, ou archivez plutôt.`,
    )
  }
  const [invoices, reports] = await Promise.all([tx.invoiceAnalytic.count({ where: { companyId, ...where } }), tx.expenseReportAnalytic.count({ where: { companyId, ...where } })])
  if (invoices + reports > 0) {
    const documents = [invoices > 0 && `${invoices} facture${invoices > 1 ? 's' : ''}`, reports > 0 && `${reports} note${reports > 1 ? 's' : ''} de frais`].filter(Boolean).join(' et ')
    throw new ConflictError(`${what} sert à ${documents}\u00a0: changez d'abord leurs étiquettes, ou archivez plutôt.`)
  }
  // A budget belongs to a tag (#197 phase 4), never to a key
  if (where.keyId) return
  const budgets = await tx.budget.count({ where: { companyId, ...(where.axisId && { axisId: where.axisId }), ...(where.tagId && { tagId: where.tagId }) } })
  if (budgets > 0) throw new ConflictError(`${what} a ${budgets} budget${budgets > 1 ? 's' : ''}\u00a0: supprimez-le${budgets > 1 ? 's' : ''} d'abord dans Budget, ou archivez plutôt.`)
}

function assertDistinct(names: string[], what: string) {
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      if (sameName(names[i], names[j])) throw new ValidationError(`${what} « ${names[j]} » est en double.`)
    }
  }
}

/** Creates an axis, with its first tags when given. */
export async function createAnalyticAxis(companyId: string, input: CreateAxisInput): Promise<AnalyticAxisView> {
  const tags = input.tags ?? []
  assertDistinct(tags, "L'étiquette")
  const axis = await prisma.$transaction(async (tx) => {
    // One writer per company at a time: the count and the name check stay true until the insert
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:analytic-axes:${companyId}`}))`
    const existing = await tx.analyticAxis.findMany({ where: { companyId }, select: { name: true } })
    if (existing.length >= MAX_ANALYTIC_AXES) throw new ConflictError(`${MAX_ANALYTIC_AXES} axes analytiques au maximum : archivez ou supprimez un axe inutilisé.`)
    if (existing.some((a) => sameName(a.name, input.name))) throw new ConflictError(`L'axe « ${input.name} » existe déjà.`)
    const created = await tx.analyticAxis.create({
      // The axis relation (axisId, companyId) gives each tag its company
      data:{ companyId, name: input.name, tags: { create: tags.map((tag) => ({ name: tag })) } },
      select: { id: true },
    })
    await writeAuditLogInTx(tx, 'info', `Analytic axis created: ${input.name}`, { action: 'ANALYTIC_AXIS_CREATE', companyId, metadata: { axisId: created.id, tags: tags.length } })
    return created
  })
  return (await listAnalyticAxes(companyId)).find((a) => a.id === axis.id)!
}

/** Renames an axis, or archives it (no new line goes to its tags) and brings it back. */
export async function updateAnalyticAxis(companyId: string, axisId: string, input: UpdateAnalyticInput): Promise<AnalyticAxisView> {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:analytic-axes:${companyId}`}))`
    const axis = await tx.analyticAxis.findFirst({ where: { id: axisId, companyId }, select: { name: true, archivedAt: true } })
    if (!axis) throw new NotFoundError(AXIS_NOT_FOUND)
    if (input.name !== undefined) {
      const others = await tx.analyticAxis.findMany({ where: { companyId, id: { not: axisId } }, select: { name: true } })
      if (others.some((a) => sameName(a.name, input.name!))) throw new ConflictError(`L'axe « ${input.name} » existe déjà.`)
    }
    await tx.analyticAxis.update({
      where: { id: axisId },
      data: {
        ...(input.name !== undefined && { name: input.name }),
        ...(input.archived !== undefined && { archivedAt: input.archived ? new Date() : null }),
      },
    })
    await writeAuditLogInTx(tx, 'info', 'Analytic axis updated', {
      action: 'ANALYTIC_AXIS_UPDATE',
      companyId,
      metadata: { axisId, ...input, before: { name: axis.name, archived: axis.archivedAt !== null } },
    })
  })
  return (await listAnalyticAxes(companyId)).find((a) => a.id === axisId)!
}

/** Deletes an axis none of whose tags is used (409 otherwise: archive it). */
export async function deleteAnalyticAxis(companyId: string, axisId: string): Promise<void> {
  const axis = await findAxis(companyId, axisId)
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:analytic-axes:${companyId}`}))`
    const used = await tx.entryLineAllocation.count({ where: { companyId, axisId } })
    if (used > 0) {
      throw new ConflictError(`L'axe « ${axis.name} » répartit déjà ${used} ligne${used > 1 ? 's' : ''} d'écriture : archivez-le plutôt, son historique reste dans les rapports.`)
    }
    await assertNoRuleUses(tx, companyId, { axisId }, `L'axe « ${axis.name} »`)
    // Its keys go with it
    await tx.analyticAxis.delete({ where: { id: axisId } })
    await writeAuditLogInTx(tx, 'info', `Analytic axis deleted: ${axis.name}`, { action: 'ANALYTIC_AXIS_DELETE', companyId, metadata: { axisId, name: axis.name } })
  })
}

/** Adds a tag to an axis that is not archived. */
export async function createAnalyticTag(companyId: string, axisId: string, input: { name: string }): Promise<AnalyticTagView> {
  const tag = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:analytic-axes:${companyId}`}))`
    const axis = await tx.analyticAxis.findFirst({ where: { id: axisId, companyId }, select: { name: true, archivedAt: true, tags: { select: { name: true } } } })
    if (!axis) throw new NotFoundError(AXIS_NOT_FOUND)
    if (axis.archivedAt) throw new ConflictError(`L'axe « ${axis.name} » est archivé : rétablissez-le pour y ajouter une étiquette.`)
    if (axis.tags.length >= MAX_TAGS_PER_AXIS) throw new ConflictError(`${MAX_TAGS_PER_AXIS} étiquettes au maximum par axe.`)
    if (axis.tags.some((t) => sameName(t.name, input.name))) throw new ConflictError(`L'étiquette « ${input.name} » existe déjà sur l'axe « ${axis.name} ».`)
    const created = await tx.analyticTag.create({ data: { companyId, axisId, name: input.name }, select: { id: true, axisId: true, name: true } })
    await writeAuditLogInTx(tx, 'info', `Analytic tag created: ${input.name}`, { action: 'ANALYTIC_TAG_CREATE', companyId, metadata: { axisId, tagId: created.id } })
    return created
  })
  return { ...tag, archived: false, lineCount: 0 }
}

/** Renames a tag, or archives it and brings it back. */
export async function updateAnalyticTag(companyId: string, tagId: string, input: UpdateAnalyticInput): Promise<AnalyticTagView> {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:analytic-axes:${companyId}`}))`
    const tag = await tx.analyticTag.findFirst({ where: { id: tagId, companyId }, select: { axisId: true, name: true, archivedAt: true, axis: { select: { name: true } } } })
    if (!tag) throw new NotFoundError(TAG_NOT_FOUND)
    if (input.name !== undefined) {
      const others = await tx.analyticTag.findMany({ where: { axisId: tag.axisId, id: { not: tagId } }, select: { name: true } })
      if (others.some((t) => sameName(t.name, input.name!))) throw new ConflictError(`L'étiquette « ${input.name} » existe déjà sur l'axe « ${tag.axis.name} ».`)
    }
    await tx.analyticTag.update({
      where: { id: tagId },
      data: {
        ...(input.name !== undefined && { name: input.name }),
        ...(input.archived !== undefined && { archivedAt: input.archived ? new Date() : null }),
      },
    })
    await writeAuditLogInTx(tx, 'info', 'Analytic tag updated', {
      action: 'ANALYTIC_TAG_UPDATE',
      companyId,
      metadata: { tagId, ...input, before: { name: tag.name, archived: tag.archivedAt !== null } },
    })
  })
  const tag = await findTag(companyId, tagId)
  const lineCount = await prisma.entryLineAllocation.count({ where: { companyId, tagId } })
  return { id: tag.id, axisId: tag.axisId, name: tag.name, archived: tag.archivedAt !== null, lineCount }
}

/** Deletes a tag no line uses (409 otherwise: archive it). */
export async function deleteAnalyticTag(companyId: string, tagId: string): Promise<void> {
  const tag = await findTag(companyId, tagId)
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:analytic-axes:${companyId}`}))`
    const used = await tx.entryLineAllocation.count({ where: { companyId, tagId } })
    if (used > 0) {
      throw new ConflictError(`L'étiquette « ${tag.name} » répartit déjà ${used} ligne${used > 1 ? 's' : ''} d'écriture : archivez-la plutôt, son historique reste dans les rapports.`)
    }
    const keys = await tx.analyticKey.findMany({ where: { companyId, shares: { some: { tagId } } }, select: { name: true } })
    if (keys.length > 0) {
      throw new ConflictError(`L'étiquette « ${tag.name} » fait partie de la clé ${keys.map((k) => `« ${k.name} »`).join(', ')} : retirez-la de la clé, ou archivez l'étiquette.`)
    }
    await assertNoRuleUses(tx, companyId, { tagId }, `L'étiquette « ${tag.name} »`)
    await tx.analyticTag.delete({ where: { id: tagId } })
    await writeAuditLogInTx(tx, 'info', `Analytic tag deleted: ${tag.name}`, { action: 'ANALYTIC_TAG_DELETE', companyId, metadata: { tagId, axisId: tag.axisId, name: tag.name } })
  })
}
