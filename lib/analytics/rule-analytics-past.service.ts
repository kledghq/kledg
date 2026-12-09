/**
 * A rule's tags given to the entries it would have tagged (#197,
 * docs/analytique.md): a rule that gets analytic tags tags the entries it
 * creates from then on; this gives the same tags to the entries already
 * created from the bank transactions it matches.
 *
 * - Entries: those created from a bank transaction (reconciliation, simple
 *   mode, rule executor: AccountingEntry.sourceBankTransactionId) whose
 *   transaction matches the rule's conditions (rule-matcher.ts, this rule
 *   alone), in the fiscal years still open, the closing entry left out.
 * - Lines: the class 6 and 7 lines with no tag yet on an axis of the rule. A
 *   line already tagged on that axis, by hand or otherwise, is left as it is:
 *   applying never replaces a tag.
 * - Each entry in its own transaction, row locked, written to the audit log
 *   with the rule as source (applyAnalyticTargetsInTx), like an entry the
 *   rule creates. A preview (dryRun) counts without writing.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError } from '@/lib/accounting/errors'
import { CLOSING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { findMatchingRules } from '@/lib/transactions/rule-matcher'
import { isAnalyticAccount } from './allocations'
import { ANALYTIC_TARGET_INCLUDE, applyAnalyticTargetsInTx } from './rule-analytics'

/** Entries tagged in one call; the answer says how many remain. */
export const MAX_ENTRIES_PER_RUN = 500
const BATCH = 1000

export const ApplyRuleAnalyticsBodySchema = z.object({
  /** Only this fiscal year (open); all the open ones by default. */
  fiscalYearId: z.string().max(64).optional(),
  /** Count only, write nothing. */
  dryRun: z.boolean().default(false),
})
export type ApplyRuleAnalyticsInput = z.infer<typeof ApplyRuleAnalyticsBodySchema>

export interface ApplyRuleAnalyticsResult {
  /** Entries whose transaction the rule matches and that have a line to tag. */
  entries: number
  /** Lines to tag (dryRun) or tagged. */
  lines: number
  /** Entries left for another call (beyond MAX_ENTRIES_PER_RUN). */
  remaining: number
  dryRun: boolean
}

/** Applies (or counts) the rule's tags on the untagged lines of the entries its transactions created. */
export async function applyRuleAnalyticsToPast(companyId: string, ruleId: string, input: ApplyRuleAnalyticsInput): Promise<ApplyRuleAnalyticsResult> {
  const rule = await prisma.transactionRule.findFirst({
    where: { id: ruleId, companyId },
    select: { id: true, name: true, priority: true, autoCreate: true, conditions: true, analytics: { include: ANALYTIC_TARGET_INCLUDE } },
  })
  if (!rule) throw new NotFoundError('Règle introuvable')
  if (rule.analytics.length === 0) throw new ConflictError("La règle ne donne aucune étiquette analytique : choisissez une étiquette ou une clé pour un axe, puis enregistrez-la.")
  // What was archived since the rule was saved gives no tag to past entries either
  const targets = rule.analytics.filter(
    (a) => !a.axis.archivedAt && (a.tag ? !a.tag.archivedAt : a.key ? !a.key.archivedAt && !a.key.shares.some((s) => s.tag.archivedAt) : false),
  )
  if (targets.length === 0) throw new ConflictError('Les étiquettes de la règle sont archivées : elles ne reçoivent plus de nouvelle ligne.')
  if (rule.conditions.length === 0) throw new ConflictError("La règle n'a aucune condition : elle ne reconnaît aucune opération.")
  if (input.fiscalYearId) {
    const fy = await prisma.fiscalYear.findFirst({ where: { id: input.fiscalYearId, companyId }, select: { isClosed: true, year: true } })
    if (!fy) throw new NotFoundError('Exercice fiscal introuvable')
    if (fy.isClosed) throw new ConflictError(`L'exercice ${fy.year} est clôturé : les étiquettes de ses écritures ne changent plus.`)
  }
  const axisIds = targets.map((t) => t.axisId)

  // Entries with at least one class 6/7 line untagged on an axis of the rule, read in batches
  const matched: Array<{ entryId: string; lines: number }> = []
  let cursor: string | undefined
  for (;;) {
    const page = await prisma.accountingEntry.findMany({
      where: {
        companyId,
        sourceBankTransactionId: { not: null },
        fiscalYear: { isClosed: false, ...(input.fiscalYearId && { id: input.fiscalYearId }) },
        journal: { code: { not: CLOSING_JOURNAL.code } },
      },
      select: {
        id: true,
        sourceBankTransaction: {
          select: { label: true, reference: true, counterpartyName: true, category: true, cashflowCategory: true, cashflowSubcategory: true, operationType: true, side: true, status: true, amount: true },
        },
        lines: { select: { account: { select: { code: true } }, debit: true, credit: true, allocations: { where: { axisId: { in: axisIds } }, select: { axisId: true } } } },
      },
      orderBy: { id: 'asc' },
      take: BATCH,
      ...(cursor && { skip: 1, cursor: { id: cursor } }),
    })
    if (page.length === 0) break
    cursor = page[page.length - 1].id
    for (const entry of page) {
      const transaction = entry.sourceBankTransaction
      if (!transaction || findMatchingRules([rule], transaction).length === 0) continue
      let lines = 0
      for (const line of entry.lines) {
        if (!isAnalyticAccount(line.account.code) || line.debit.equals(line.credit)) continue
        const tagged = new Set(line.allocations.map((a) => a.axisId))
        if (axisIds.some((axisId) => !tagged.has(axisId))) lines += 1
      }
      if (lines > 0) matched.push({ entryId: entry.id, lines })
    }
    if (page.length < BATCH) break
  }

  if (input.dryRun) {
    return { entries: matched.length, lines: matched.reduce((n, m) => n + m.lines, 0), remaining: 0, dryRun: true }
  }
  const run = matched.slice(0, MAX_ENTRIES_PER_RUN)
  let lines = 0
  let entries = 0
  for (const { entryId } of run) {
    const tagged = await prisma.$transaction(async (tx) => {
      // One change of an entry's tags at a time, and none once its fiscal year is closed
      await tx.$queryRaw`SELECT "id" FROM "accounting_entries" WHERE "id" = ${entryId} AND "companyId" = ${companyId} FOR UPDATE`
      const open = await tx.accountingEntry.count({ where: { id: entryId, companyId, fiscalYear: { isClosed: false } } })
      if (open === 0) return 0
      return applyAnalyticTargetsInTx(tx, companyId, entryId, targets, { kind: 'rule', ruleId: rule.id, ruleName: rule.name }, { onlyUntagged: true })
    })
    lines += tagged
    if (tagged > 0) entries += 1
  }
  return { entries, lines, remaining: matched.length - run.length, dryRun: false }
}
