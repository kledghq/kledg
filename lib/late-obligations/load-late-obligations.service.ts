/**
 * Loads the late obligations of a company (docs/obligations-en-retard.md):
 * every deadline of the calendar from the first fiscal year in Kledg (or the
 * foundation of the company, when later) to today, with its status in the declarations tracker (filed,
 * paid, mise en demeure received), then the pure assessment of assess.ts
 * (risk, procedure, actions, letter drafts). Used by
 * GET /api/companies/[id]/late-obligations, the MCP tool
 * list_late_obligations; the warning of the Échéances page counts the
 * same late deadlines (lib/deadlines/load-deadlines.service.ts).
 *
 * Every query is scoped by the company the caller resolved.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { computeDeadlines } from '@/lib/deadlines/engine'
import { loadDeadlineContext, type CompanyContext } from '@/lib/deadlines/load-deadlines.service'
import { trackDeadlines } from '@/lib/declarations/load-declaration-statuses.service'
import type { TrackedDeadline } from '@/lib/declarations/status'
import { assessLateObligations, lateObligationsFrom, type LateObligation, type LateObligationsSummary } from './assess'
import type { CompanyLetterhead } from './letters'

export interface LateObligationsView {
  today: string
  company: CompanyLetterhead
  items: LateObligation[]
  summary: LateObligationsSummary
}

/** The deadlines of the company due by `today`, with their status: from its first fiscal year in Kledg (its foundation when later). */
async function trackedUntil(companyId: string, context: CompanyContext, today: string): Promise<TrackedDeadline[]> {
  return trackDeadlines(companyId, context, computeDeadlines({ ...context, from: lateObligationsFrom(context, today), to: today }), today)
}

export async function loadLateObligations(companyId: string, now?: Date): Promise<LateObligationsView> {
  const today = todayParis(now)
  const [context, company] = await Promise.all([
    loadDeadlineContext(companyId),
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true, siren: true, address: { select: { street: true, street2: true, postalCode: true, city: true } } } }),
  ])
  if (!company) throw new NotFoundError('Société introuvable')
  const letterhead: CompanyLetterhead = {
    name: company.name,
    siren: company.siren || null,
    address: company.address ? [company.address.street, company.address.street2, `${company.address.postalCode} ${company.address.city}`].filter(Boolean).join(', ') : null,
  }
  const tracked = await trackedUntil(companyId, context, today)
  const { items, summary } = assessLateObligations(tracked, today, letterhead)
  return { today, company: letterhead, items, summary }
}
