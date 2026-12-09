/**
 * Analytic tags given by assignment rules (#197 phase 2) and by invoices and
 * expense reports (phase 3), docs/analytique.md: per axis, one tag or one
 * allocation key, given to the class 6 and 7 lines of the draft entries they
 * create (rule-executor.ts applyRule, simple mode, reconciliation, posting).
 *
 * - Saved with the rule (manage-rules.service.ts): the axis, tag and key are
 *   of the rule's company, the tag or key of that axis, none archived.
 * - Applied in the transaction that creates the entry, written to the audit
 *   log like a change made by hand (ANALYTIC_ALLOCATIONS_UPDATE, with the
 *   rule as source). What was archived since the rule was saved is skipped:
 *   the line stays without tag on that axis and shows as "sans étiquette".
 * - A key is copied onto the line when the rule applies: changing the key
 *   later leaves the entries already created as they are.
 */

import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLogInTx } from '@/lib/audit/in-transaction'
import { centsToDecimal, parseCents } from '@/lib/utils/money'
// Only pure modules here: the rule executor imports this file, and must not load the services (audit, session)
import { ANALYTIC_CHANGE_ACTION, AXIS_NOT_FOUND, KEY_NOT_FOUND, TAG_NOT_FOUND, isAnalyticAccount, keyToShares, lineAmountCents, sharesInCents, type ShareInput } from './allocations'

type Db = Prisma.TransactionClient

/** One axis of a rule: a tag (all of each line) or a key (a split). */
export const RuleAnalyticSchema = z
  .object({
    axisId: z.string({ error: "L'axe est requis" }).min(1).max(64),
    tagId: z.string().min(1).max(64).nullable().optional(),
    keyId: z.string().min(1).max(64).nullable().optional(),
  })
  .refine((a) => !a.tagId !== !a.keyId, { error: 'Pour chaque axe de la règle, choisissez une étiquette ou une clé de répartition (une des deux).' })
export type RuleAnalyticInput = z.infer<typeof RuleAnalyticSchema>

/** Included with a rule: its axes with the names of the tag or key. */
export const RULE_ANALYTICS_INCLUDE = {
  orderBy: { axisId: 'asc' },
  include: {
    axis: { select: { name: true, archivedAt: true } },
    tag: { select: { name: true, archivedAt: true } },
    key: { select: { name: true, archivedAt: true } },
  },
} satisfies Prisma.TransactionRule$analyticsArgs

/**
 * Checks the analytic tags of a rule or a document: axes once each, of the
 * company and active, the tag or key of that axis and active. Answers the
 * rows to store.
 */
export async function checkAnalyticTargets(db: Db, companyId: string, analytics: RuleAnalyticInput[], what = 'la règle'): Promise<Array<{ axisId: string; tagId: string | null; keyId: string | null }>> {
  const axisIds = new Set<string>()
  for (const a of analytics) {
    if (axisIds.has(a.axisId)) throw new ValidationError(`Un axe apparaît deux fois dans ${what} : une étiquette ou une clé par axe.`)
    axisIds.add(a.axisId)
  }
  const [axes, tags, keys] = await Promise.all([
    db.analyticAxis.findMany({ where: { companyId, id: { in: [...axisIds] } }, select: { id: true, name: true, archivedAt: true } }),
    db.analyticTag.findMany({ where: { companyId, id: { in: analytics.flatMap((a) => (a.tagId ? [a.tagId] : [])) } }, select: { id: true, axisId: true, name: true, archivedAt: true } }),
    db.analyticKey.findMany({ where: { companyId, id: { in: analytics.flatMap((a) => (a.keyId ? [a.keyId] : [])) } }, select: { id: true, axisId: true, name: true, archivedAt: true } }),
  ])
  const axisById = new Map(axes.map((a) => [a.id, a]))
  const tagById = new Map(tags.map((t) => [t.id, t]))
  const keyById = new Map(keys.map((k) => [k.id, k]))
  const rows: Array<{ axisId: string; tagId: string | null; keyId: string | null }> = []
  for (const a of analytics) {
    const axis = axisById.get(a.axisId)
    if (!axis) throw new NotFoundError(AXIS_NOT_FOUND)
    if (axis.archivedAt) throw new ConflictError(`L'axe « ${axis.name} » est archivé.`)
    const target = a.tagId ? tagById.get(a.tagId) : keyById.get(a.keyId!)
    if (!target) throw new NotFoundError(a.tagId ? TAG_NOT_FOUND : KEY_NOT_FOUND)
    const what = a.tagId ? `L'étiquette « ${target.name} »` : `La clé « ${target.name} »`
    if (target.axisId !== axis.id) throw new ValidationError(`${what} n'est pas de l'axe « ${axis.name} ».`)
    if (target.archivedAt) throw new ConflictError(`${what} est archivée.`)
    rows.push({ axisId: axis.id, tagId: a.tagId ?? null, keyId: a.keyId ?? null })
  }
  return rows
}

/** Replaces the analytic tags of a rule (an empty list removes them). */
export async function replaceRuleAnalyticsInTx(db: Db, companyId: string, ruleId: string, analytics: RuleAnalyticInput[]): Promise<void> {
  const rows = await checkAnalyticTargets(db, companyId, analytics)
  await db.transactionRuleAnalytic.deleteMany({ where: { ruleId, companyId } })
  if (rows.length > 0) await db.transactionRuleAnalytic.createMany({ data: rows.map((r) => ({ companyId, ruleId, ...r })) })
}

/** What gives tags to an entry it creates, named in the audit log and the history of the entry. */
export type AnalyticSource =
  | { kind: 'rule'; ruleId: string; ruleName: string }
  | { kind: 'invoice'; invoiceId: string; number: string }
  | { kind: 'expense_report'; reportId: string; number: string }
  /** A CSV file of tags (import-analytics.service.ts): the file name, as sent. */
  | { kind: 'import'; fileName: string }

/** Included with a stored target (rule, invoice, report): what applying it needs. */
export const ANALYTIC_TARGET_INCLUDE = {
  axis: { select: { name: true, archivedAt: true } },
  tag: { select: { id: true, name: true, archivedAt: true } },
  key: { select: { id: true, name: true, archivedAt: true, shares: { select: { tagId: true, basisPoints: true, tag: { select: { name: true, archivedAt: true } } }, orderBy: { basisPoints: 'desc' } } } },
} as const

export interface AnalyticTarget {
  axisId: string
  axis: { name: string; archivedAt: Date | null }
  tag: { id: string; name: string; archivedAt: Date | null } | null
  key: { id: string; name: string; archivedAt: Date | null; shares: Array<{ tagId: string; basisPoints: number; tag: { name: string; archivedAt: Date | null } }> } | null
}

const cents = (value: Prisma.Decimal) => parseCents(value.toString()) ?? 0

/**
 * Tags the class 6 and 7 lines of an entry a rule just created, as the rule
 * says. In the caller's transaction; answers the number of lines tagged.
 */
export async function applyRuleAnalyticsInTx(db: Db, companyId: string, ruleId: string, entryId: string): Promise<number> {
  const rule = await db.transactionRule.findFirst({ where: { id: ruleId, companyId }, select: { name: true, analytics: { include: ANALYTIC_TARGET_INCLUDE } } })
  if (!rule) return 0
  return applyAnalyticTargetsInTx(db, companyId, entryId, rule.analytics, { kind: 'rule', ruleId, ruleName: rule.name })
}

const SOURCE_LABEL: Record<AnalyticSource['kind'], (source: AnalyticSource) => string> = {
  rule: (s) => `rule ${(s as { ruleName: string }).ruleName}`,
  invoice: (s) => `invoice ${(s as { number: string }).number}`,
  expense_report: (s) => `expense report ${(s as { number: string }).number}`,
  import: (s) => `import of ${(s as { fileName: string }).fileName}`,
}

/**
 * Gives the targets (a tag or a key per axis) to the class 6 and 7 lines of
 * an entry just created, in the caller's transaction, written to the audit
 * log like a change made by hand with its source. What was archived since
 * the targets were saved is skipped and noted. With `onlyUntagged` (an
 * entry already in the books), a line that has tags on an axis is left as it
 * is on that axis. Answers the number of lines tagged.
 */
export async function applyAnalyticTargetsInTx(
  db: Db,
  companyId: string,
  entryId: string,
  analytics: AnalyticTarget[],
  source: AnalyticSource,
  options: { onlyUntagged?: boolean } = {},
): Promise<number> {
  if (analytics.length === 0) return 0
  const entry = await db.accountingEntry.findFirst({
    where: { id: entryId, companyId },
    select: { entryNumber: true, status: true, lines: { select: { id: true, debit: true, credit: true, account: { select: { code: true } }, allocations: { select: { axisId: true } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
  })
  if (!entry) return 0

  const creates: Prisma.EntryLineAllocationCreateManyInput[] = []
  const changes: Array<Record<string, unknown>> = []
  const skipped: string[] = []
  const tagged = new Set<string>()
  for (const a of analytics) {
    if (a.axis.archivedAt) {
      skipped.push(`axe « ${a.axis.name} » archivé`)
      continue
    }
    let shares: ShareInput[]
    let names: Map<string, string>
    if (a.tag) {
      if (a.tag.archivedAt) {
        skipped.push(`étiquette « ${a.tag.name} » archivée`)
        continue
      }
      shares = [{ tagId: a.tag.id, percent: 100 }]
      names = new Map([[a.tag.id, a.tag.name]])
    } else if (a.key) {
      if (a.key.archivedAt || a.key.shares.some((s) => s.tag.archivedAt)) {
        skipped.push(`clé « ${a.key.name} » archivée ou avec une étiquette archivée`)
        continue
      }
      shares = keyToShares(a.key)
      names = new Map(a.key.shares.map((s) => [s.tagId, s.tag.name]))
    } else continue

    for (const line of entry.lines) {
      if (!isAnalyticAccount(line.account.code)) continue
      // An entry already in the books: a line tagged on the axis keeps its tags
      if (options.onlyUntagged && line.allocations.some((x) => x.axisId === a.axisId)) continue
      const amount = lineAmountCents(cents(line.debit), cents(line.credit))
      if (amount === 0) continue
      const split = sharesInCents(amount, shares)
      // A line too small for the key (a share rounded to zero) stays without tag on this axis
      if ('error' in split) continue
      const after = shares.map((s, i) => ({ tagId: s.tagId, tagName: names.get(s.tagId)!, amountCents: split.cents[i] }))
      for (const share of after) {
        creates.push({ companyId, entryLineId: line.id, axisId: a.axisId, tagId: share.tagId, amount: new Prisma.Decimal(centsToDecimal(share.amountCents)) })
      }
      changes.push({ lineId: line.id, accountCode: line.account.code, axisId: a.axisId, axisName: a.axis.name, ...(a.key && { keyName: a.key.name }), before: [], after })
      tagged.add(line.id)
    }
  }
  if (creates.length > 0) await db.entryLineAllocation.createMany({ data: creates })
  if (changes.length > 0 || skipped.length > 0) {
    await writeAuditLogInTx(db, 'info', `Analytic tags set by ${SOURCE_LABEL[source.kind](source)} on entry ${entry.entryNumber}`, {
      action: ANALYTIC_CHANGE_ACTION,
      companyId,
      metadata: { entryId, entryNumber: entry.entryNumber, status: entry.status, source, changes, ...(skipped.length > 0 && { skipped }) },
    })
  }
  return tagged.size
}
