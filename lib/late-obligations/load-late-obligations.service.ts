/**
 * Loads the late obligations of a company (docs/obligations-en-retard.md):
 * every deadline of the calendar from the first fiscal year in Kledg (or the
 * foundation of the company, when later) to today, with its status in the declarations tracker (filed,
 * paid, mise en demeure received), then the pure assessment of assess.ts
 * (risk, procedure, actions, letter drafts), with what the assessment needs
 * besides the tracker: the form of the company (approval deadline), its
 * fiscal years (VAT reassessment) and, for each late DSN, the URSSAF
 * contributions and the employees of the payslips computed in Kledg (none
 * when the month is not computed: the page says what is not known). Used by
 * GET /api/companies/[id]/late-obligations, the MCP tool
 * list_late_obligations; the warning of the Échéances page counts the
 * same late deadlines (lib/deadlines/load-deadlines.service.ts).
 *
 * Every query is scoped by the company the caller resolved.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { approvalDeadlineFormOf, computeDeadlines } from '@/lib/deadlines/engine'
import { loadDeadlineContext, type CompanyContext } from '@/lib/deadlines/load-deadlines.service'
import { trackDeadlines } from '@/lib/declarations/load-declaration-statuses.service'
import type { TrackedDeadline } from '@/lib/declarations/status'
import { PAYSLIP_SELECT, toPayslipView } from '@/lib/payroll/pay-period.service'
import { isoDateToUtc } from '@/lib/utils/date'
import { assessLateObligations, lateObligationsFrom, type LateObligation, type LateObligationsSummary, type SocialFacts } from './assess'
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

/**
 * The payroll of the DSN months still open or late: the URSSAF contributions
 * (employee and employer parts of the lines the URSSAF collects) and the
 * employees of the payslips computed in Kledg. A month without payslips is
 * left out: its contributions and headcount are not known.
 */
async function socialFactsOf(companyId: string, tracked: readonly TrackedDeadline[], today: string): Promise<Record<string, SocialFacts>> {
  const dsn = tracked.filter((d) => d.ruleId === 'dsn' && !d.status.settled && d.status.lateAfter < today)
  const months = dsn.map((d) => d.id.slice('dsn:'.length)).filter((m) => /^\d{4}-\d{2}$/.test(m))
  if (months.length === 0) return {}
  const periods = await prisma.payrollPeriod.findMany({
    where: { companyId, month: { in: months.map((m) => isoDateToUtc(`${m}-01`)) } },
    select: { month: true, payslips: { select: PAYSLIP_SELECT } },
  })
  const out: Record<string, SocialFacts> = {}
  for (const period of periods) {
    if (period.payslips.length === 0) continue
    const payslips = period.payslips.map(toPayslipView)
    const contributionsCents = payslips.reduce((sum, p) => sum + p.lines.filter((l) => l.collector === 'urssaf').reduce((s, l) => s + l.employeeCents + l.employerCents, 0), 0)
    out[`dsn:${period.month.toISOString().slice(0, 7)}`] = { employees: payslips.length, contributionsCents }
  }
  return out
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
  const social = await socialFactsOf(companyId, tracked, today)
  const { items, summary } = assessLateObligations(tracked, today, letterhead, {
    approvalForm: approvalDeadlineFormOf(context.company.legalType ?? null),
    fiscalYears: context.fiscalYears,
    social,
  })
  return { today, company: letterhead, items, summary }
}
