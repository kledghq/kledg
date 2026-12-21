/**
 * Loads the late obligations of a company (docs/obligations-en-retard.md):
 * every deadline of the calendar from the first fiscal year in Kledg (or the
 * foundation of the company, when later) to today, with its status in the declarations tracker (filed,
 * paid, mise en demeure received), then the pure assessment of assess.ts
 * (risk, procedure, actions, letter drafts), with what the assessment needs
 * besides the tracker: the form of the company (approval deadline), its
 * fiscal years (VAT reassessment) and, for each late DSN, the URSSAF
 * contributions and the employees of the payslips computed in Kledg (none
 * when the month is not computed: the page says what is not known) and, for
 * each CFE, the day its roll was put into collection and the sums of the
 * avis entered on the Impôts locaux page; for each DAS2 and IFU, the fees
 * and dividends of the year read in Kledg. Used by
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
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { toCents } from '@/lib/utils/money'
import { cfeSchedule, cfeYearSituation, type CfeAvis } from '@/lib/local-taxes/cfe'
import { loadIfuOfYear } from '@/lib/dividends/load-dividends.service'
import { loadFeesReturn } from '@/lib/fees-return/load-fees-return.service'
import { assessLateObligations, lateObligationsFrom, type LateContext, type LateObligation, type LateObligationsSummary, type SocialFacts, type ThirdPartySums } from './assess'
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

/**
 * What the Impôts locaux page holds of each CFE late or paid late
 * (LocalTaxYear): the day its roll was put into collection, read on the avis
 * entered (null without avis: assess.ts estimates it), and the sums due, the
 * acompte and the balance of the avis (cfeSchedule, CGI art. 1679
 * quinquies), used when the tracker holds no amount.
 */
async function cfeFactsOf(companyId: string, tracked: readonly TrackedDeadline[], foundationYear: number | null): Promise<NonNullable<LateContext['cfe']>> {
  const yearOf = (d: TrackedDeadline) => Number(d.id.slice(d.id.indexOf(':') + 1))
  const years = [...new Set(tracked.filter((d) => d.ruleId === 'cfe' || d.ruleId === 'cfe-acompte').map(yearOf).filter(Number.isInteger))]
  if (years.length === 0) return {}
  const rows = await prisma.localTaxYear.findMany({
    where: { companyId, year: { in: [...years, ...years.map((y) => y - 1)] } },
    select: { year: true, cfeNoticeOn: true, cfeTotal: true, cfeAcompte: true },
  })
  const avisOf = (year: number): CfeAvis | null => {
    const row = rows.find((r) => r.year === year)
    return row?.cfeTotal != null ? { totalCents: toCents(row.cfeTotal) ?? 0, acompteCents: row.cfeAcompte == null ? null : (toCents(row.cfeAcompte) ?? 0) } : null
  }
  return Object.fromEntries(
    years.map((year) => {
      const row = rows.find((r) => r.year === year)
      const schedule = cfeSchedule(year, avisOf(year), avisOf(year - 1), cfeYearSituation(year, foundationYear))
      return [
        year,
        {
          rollCollectionDate: row?.cfeNoticeOn ? (calendarDayOf(row.cfeNoticeOn) as string) : null,
          balanceCents: schedule.balanceCents,
          acompteCents: schedule.acompteFrom === 'unknown' ? null : schedule.acompteCents,
        },
      ]
    }),
  )
}

/**
 * The sums of each DAS2 and IFU late or filed late, read in Kledg (GAPS 264):
 * the fees of the beneficiaries to declare (loadFeesReturn: above the
 * threshold, not left out) and the dividends paid in the year (loadIfuOfYear).
 * Only for the deadlines whose tracker holds no amount; a year with nothing
 * read gives no entry, so the page still asks for the sums.
 */
async function thirdPartyFactsOf(companyId: string, tracked: readonly TrackedDeadline[], today: string, now?: Date): Promise<NonNullable<LateContext['thirdParty']>> {
  const late = tracked.filter((d) => (d.ruleId === 'das2' || d.ruleId === 'dividendes-ifu') && d.status.amountCents === null && !d.status.notDue && d.status.lateAfter < today)
  const read = await Promise.all(
    late.map(async (d): Promise<[string, { declaredCents: number; from: ThirdPartySums }] | null> => {
      const year = Number(d.id.slice(d.id.indexOf(':') + 1))
      if (!Number.isInteger(year)) return null
      if (d.ruleId === 'das2') {
        const fees = await loadFeesReturn(companyId, { year, now })
        return fees.declaredCount > 0 ? [d.id, { declaredCents: fees.totals.all, from: 'fees' }] : null
      }
      const ifu = await loadIfuOfYear(companyId, year)
      const gross = ifu ? ifu.beneficiaries.reduce((sum, b) => sum + b.grossCents, 0) : 0
      return gross > 0 ? [d.id, { declaredCents: gross, from: 'dividends' }] : null
    }),
  )
  return Object.fromEntries(read.filter((r) => r !== null))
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
  const [social, cfe, thirdParty] = await Promise.all([
    socialFactsOf(companyId, tracked, today),
    cfeFactsOf(companyId, tracked, context.company.foundationDate ? Number(context.company.foundationDate.slice(0, 4)) : null),
    thirdPartyFactsOf(companyId, tracked, today, now),
  ])
  const { items, summary } = assessLateObligations(tracked, today, letterhead, {
    approvalForm: approvalDeadlineFormOf(context.company.legalType ?? null),
    fiscalYears: context.fiscalYears,
    social,
    cfe,
    thirdParty,
  })
  return { today, company: letterhead, items, summary }
}
