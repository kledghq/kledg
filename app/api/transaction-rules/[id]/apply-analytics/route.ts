import { NextResponse } from 'next/server'
import { companyRoute, fromResource } from '@/lib/api/route'
import { companyOfRule } from '@/lib/api/resources'
import { ApplyRuleAnalyticsBodySchema, applyRuleAnalyticsToPast } from '@/lib/analytics/rule-analytics-past.service'

/**
 * POST /api/transaction-rules/[id]/apply-analytics: gives the rule's analytic
 * tags to the untagged class 6 and 7 lines of the entries already created
 * from the bank transactions it matches (docs/analytique.md). `dryRun` counts
 * them without writing. Changes tags of entries, so it needs entries:update.
 */
export const POST = companyRoute(
  { company: fromResource(companyOfRule), permission: { entries: ['update'] }, body: ApplyRuleAnalyticsBodySchema },
  async ({ params, companyId, body }) => NextResponse.json(await applyRuleAnalyticsToPast(companyId, params.id as string, body)),
)
