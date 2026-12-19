/**
 * Corrective returns (docs/obligations-en-retard.md): the returns Kledg
 * prepares that were filed (CA3, CA12, 2065 with its liasse and 2572,
 * 1447-C and 1447-M, DAS2, 2777), with the drafts of their correction.
 *
 * A correction is either marked by the user (PUT .../corrective-returns) or
 * proposed by Kledg: entries of the period were validated after the filing
 * and the amount Kledg computes now (the CA3 or CA12 worksheet,
 * vatReturnForDeadline; the IS worksheet, buildCorporateTax) differs from
 * the one filed (vat_return_filings, corporate_tax_returns). A proposal set
 * aside (dismissed) comes back only when the books change the amount again.
 * Each one is assessed by the pure assessCorrection (corrective-return.ts,
 * @kledg/law). Drafts only: Kledg never files. Every query is scoped by the
 * company the caller resolved.
 */

import type { TaxConduct } from '@kledg/law'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { centsField, optionalCalendarDay, optionalText } from '@/lib/api/zod-fields'
import { writeAuditLog } from '@/lib/audit'
import { buildCorporateTax } from '@/lib/corporate-tax/load-corporate-tax.service'
import { trackDeadlines } from '@/lib/declarations/load-declaration-statuses.service'
import { DEADLINE_ID_PATTERN } from '@/lib/declarations/mark-declaration.service'
import type { TrackedDeadline } from '@/lib/declarations/status'
import { computeDeadlines } from '@/lib/deadlines/engine'
import { loadDeadlineContext } from '@/lib/deadlines/load-deadlines.service'
import { addIsoDays, calendarDayOf } from '@/lib/utils/date'
import { centsToDecimal, toCents } from '@/lib/utils/money'
import { vatReturnForDeadline } from '@/lib/vat-returns/vat-return-for-deadline.service'
import { CONDUCTS, CORRECTABLE_RULES, assessCorrection, type CorrectionAssessment, type CorrectionFacts } from './corrective-return'

/** How far back the filed returns are read: the reassessment limit of three years and the year in course. */
const YEARS_BACK = 4
/** At most this many periods are recomputed per load (each one builds a worksheet). */
const MAX_RECOMPUTED = 8

const day = (value: Date) => calendarDayOf(value) as string

export interface CorrectiveReturnItem {
  deadlineId: string
  ruleId: string
  label: string
  form: string
  filedOn: string
  /** Stored draft, a proposal Kledg makes (books changed after filing), or a filed return that can be corrected. */
  state: 'draft' | 'proposed' | 'dismissed'
  origin: 'user' | 'books'
  /** Validated entries of the period after the filing (proposals). */
  changedEntries: number
  /** Duties as filed and as Kledg computes them now, cents; null when not known. */
  filedCents: number | null
  computedCents: number | null
  correction: {
    correctedCents: number | null
    conduct: TaxConduct
    firstOffence: boolean
    omissions: number
    reason: string | null
    correctionFiledOn: string | null
  }
  assessment: CorrectionAssessment
}

export interface CorrectiveReturnsView {
  today: string
  /** Drafts and proposals first, then the filed returns the user can mark. */
  items: CorrectiveReturnItem[]
  /** The filed returns without a correction, the user can mark one wrong. */
  filed: Array<{ deadlineId: string; label: string; form: string; filedOn: string; filedCents: number | null }>
}

const CorrectionIdField = z.string({ error: 'L’échéance est requise' }).trim().max(100, 'Échéance inconnue').regex(DEADLINE_ID_PATTERN, 'Échéance inconnue')

export const CorrectiveReturnBodySchema = z.object({
  deadlineId: CorrectionIdField,
  correctedCents: centsField().nullable().optional(),
  conduct: z.enum(CONDUCTS as [TaxConduct, ...TaxConduct[]], { error: 'Nature de l’erreur inconnue' }).optional(),
  firstOffence: z.boolean({ error: 'Indiquez s’il s’agit d’une première erreur' }).optional(),
  omissions: z.number({ error: 'Nombre d’omissions invalide' }).int('Nombre d’omissions invalide').min(0).max(10_000).optional(),
  reason: optionalText(1000),
  correctionFiledOn: optionalCalendarDay('Date de dépôt invalide'),
  status: z.enum(['draft', 'dismissed'], { error: 'Statut inconnu' }).optional(),
})
export type CorrectiveReturnBody = z.input<typeof CorrectiveReturnBodySchema>

export const CorrectiveReturnQuerySchema = z.object({ deadlineId: CorrectionIdField })

interface FiledReturn {
  deadline: TrackedDeadline
  filedOn: string
  paidOn: string | null
  dueDate: string
  periodStart: string
  periodEnd: string
  fiscalYearEnd: string | null
  filedCents: number | null
  base: { filedCents: number } | null
  fiscalYearId: string | null
  rollCollectionDate: string | null
}

/** The filed returns Kledg can correct, with what was filed. */
async function filedReturnsOf(companyId: string, today: string): Promise<FiledReturn[]> {
  const context = await loadDeadlineContext(companyId)
  const from = `${Number(today.slice(0, 4)) - YEARS_BACK}-01-01`
  const deadlines = computeDeadlines({ ...context, from, to: today })
  const tracked = await trackDeadlines(companyId, context, deadlines, today)
  const byId = new Map(tracked.map((d) => [d.id, d]))
  const filed = tracked.filter((d) => CORRECTABLE_RULES[d.ruleId] && d.status.filedOn)
  if (filed.length === 0) return []
  const keyOf = (id: string) => id.slice(id.indexOf(':') + 1)
  const [vat, is, local] = await Promise.all([
    prisma.vatReturnFiling.findMany({ where: { companyId, periodKey: { in: filed.filter((d) => d.ruleId.startsWith('tva-')).map((d) => keyOf(d.id)) } }, select: { periodKey: true, periodStart: true, periodEnd: true, amountDue: true, creditAmount: true } }),
    prisma.corporateTaxReturn.findMany({ where: { companyId, filedOn: { not: null } }, select: { fiscalYearId: true, corporateTax: true, resultBeforeDeficits: true, deficitsImputed: true } }),
    prisma.localTaxYear.findMany({ where: { companyId }, select: { year: true, cfeNoticeOn: true } }),
  ])
  const fyOfEnd = (end: string) => context.fiscalYears.find((fy) => fy.endDate === end) ?? null
  const fyOfDay = (d: string) => context.fiscalYears.find((fy) => fy.startDate <= d && d <= fy.endDate) ?? null
  return filed.map((d) => {
    const key = keyOf(d.id)
    const base: FiledReturn = {
      deadline: d,
      filedOn: d.status.filedOn as string,
      paidOn: d.status.paidOn,
      dueDate: d.status.lateAfter,
      periodStart: d.legalDate,
      periodEnd: d.legalDate,
      fiscalYearEnd: null,
      filedCents: CORRECTABLE_RULES[d.ruleId].duties ? d.status.amountCents : null,
      base: null,
      fiscalYearId: null,
      rollCollectionDate: null,
    }
    if (d.ruleId.startsWith('tva-')) {
      const row = vat.find((v) => v.periodKey === key)
      if (row) {
        base.periodStart = day(row.periodStart)
        base.periodEnd = day(row.periodEnd)
        base.filedCents = (toCents(row.amountDue) ?? 0) - (toCents(row.creditAmount) ?? 0)
        // VAT is paid with the return (CGI art. 1692)
        base.paidOn = d.status.paidOn ?? base.filedOn
        const fy = fyOfDay(base.periodEnd)
        base.fiscalYearEnd = fy && !fy.endDate.endsWith('-12-31') ? fy.endDate : null
      }
    } else if (d.ruleId === 'liasse') {
      const fy = fyOfEnd(key)
      const row = fy ? is.find((r) => r.fiscalYearId === fy.id) : undefined
      base.fiscalYearId = fy?.id ?? null
      base.periodStart = fy?.startDate ?? key
      base.periodEnd = key
      base.filedCents = row?.corporateTax != null ? toCents(row.corporateTax) : null
      base.base = row?.resultBeforeDeficits != null ? { filedCents: Math.max((toCents(row.resultBeforeDeficits) ?? 0) - (toCents(row.deficitsImputed) ?? 0), 0) } : null
      // The IS is paid with the relevé de solde (2572), the deadline is-solde of the same closing
      const solde = byId.get(`is-solde:${key}`)
      if (solde) {
        base.dueDate = solde.status.lateAfter
        base.paidOn = solde.status.paidOn
      }
    } else if (d.ruleId.startsWith('cfe-1447')) {
      const year = Number(key.slice(0, 4))
      base.periodStart = `${year}-01-01`
      base.periodEnd = `${year}-12-31`
      const notice = local.find((l) => l.year === year + 1)?.cfeNoticeOn
      base.rollCollectionDate = notice ? day(notice) : null
    } else if (d.ruleId === 'das2') {
      base.periodStart = `${key.slice(0, 4)}-01-01`
      base.periodEnd = `${key.slice(0, 4)}-12-31`
    } else if (d.ruleId === 'dividendes-2777') {
      base.periodStart = `${key.slice(0, 7)}-01`
      base.periodEnd = d.legalDate
      base.paidOn = d.status.paidOn ?? base.filedOn
    }
    return base
  })
}

/** The duties Kledg computes now for a VAT return or the IS of an exercice; null when the worksheet cannot tell (drafts, checks). */
async function computedCentsOf(companyId: string, r: FiledReturn, now?: Date): Promise<{ cents: number | null; baseCents: number | null }> {
  if (r.deadline.ruleId.startsWith('tva-')) {
    const vat = await vatReturnForDeadline(companyId, r.deadline, now)
    return { cents: vat?.amountCents ?? null, baseCents: null }
  }
  if (r.deadline.ruleId === 'liasse' && r.fiscalYearId) {
    try {
      const { view } = await buildCorporateTax(companyId, { fiscalYearId: r.fiscalYearId }, { now, access: null })
      if (view.status !== 'ready' || !view.computation) return { cents: null, baseCents: null }
      return { cents: view.computation.corporateTaxCents, baseCents: view.computation.taxableProfitCents }
    } catch (error) {
      if (error instanceof ValidationError) return { cents: null, baseCents: null }
      throw error
    }
  }
  return { cents: null, baseCents: null }
}

/** Validated entries of each period after its return was filed (the day after the filing onwards). */
async function changedEntriesOf(companyId: string, returns: readonly FiledReturn[]): Promise<Map<string, number>> {
  const watched = returns.filter((r) => r.deadline.ruleId.startsWith('tva-') || r.deadline.ruleId === 'liasse')
  const out = new Map<string, number>()
  if (watched.length === 0) return out
  const earliest = watched.map((r) => r.filedOn).sort()[0]
  const entries = await prisma.accountingEntry.findMany({
    where: { companyId, status: 'validated', validatedAt: { gte: new Date(`${addIsoDays(earliest, 1)}T00:00:00Z`) } },
    select: { date: true, validatedAt: true },
    take: 5_000,
  })
  for (const r of watched) {
    const after = `${addIsoDays(r.filedOn, 1)}T00:00:00.000Z`
    const count = entries.filter((e) => e.validatedAt && e.validatedAt.toISOString() >= after && day(e.date) >= r.periodStart && day(e.date) <= r.periodEnd).length
    if (count > 0) out.set(r.deadline.id, count)
  }
  return out
}

export async function loadCorrectiveReturns(companyId: string, now?: Date): Promise<CorrectiveReturnsView> {
  const today = todayParis(now)
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } })
  if (!company) throw new NotFoundError('Société introuvable')
  const [returns, stored] = await Promise.all([
    filedReturnsOf(companyId, today),
    prisma.correctiveReturn.findMany({ where: { companyId }, orderBy: { createdAt: 'asc' }, take: 500 }),
  ])
  const storedOf = new Map(stored.map((s) => [s.deadlineId, s]))
  const changed = await changedEntriesOf(companyId, returns)

  // Recompute the returns marked or whose books changed (the most recent first, bounded)
  const toCompute = returns
    .filter((r) => changed.has(r.deadline.id) || storedOf.get(r.deadline.id)?.status === 'draft')
    .filter((r) => r.deadline.ruleId.startsWith('tva-') || r.deadline.ruleId === 'liasse')
    .sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))
    .slice(0, MAX_RECOMPUTED)
  const computed = new Map<string, { cents: number | null; baseCents: number | null }>()
  for (const r of toCompute) computed.set(r.deadline.id, await computedCentsOf(companyId, r, now))

  const items: CorrectiveReturnItem[] = []
  const filedList: CorrectiveReturnsView['filed'] = []
  for (const r of returns) {
    const row = storedOf.get(r.deadline.id)
    const now_ = computed.get(r.deadline.id) ?? { cents: null, baseCents: null }
    const differs = now_.cents !== null && r.filedCents !== null && now_.cents !== r.filedCents
    const storedCorrected = row?.correctedAmount != null ? toCents(row.correctedAmount) : null
    let state: CorrectiveReturnItem['state'] | null = null
    if (row?.status === 'draft') state = 'draft'
    else if (changed.has(r.deadline.id) && (differs || now_.cents === null)) {
      // A proposal set aside stays aside until the books give another amount
      state = row?.status === 'dismissed' && storedCorrected === now_.cents ? null : 'proposed'
    }
    if (state === null) {
      filedList.push({ deadlineId: r.deadline.id, label: r.deadline.label, form: r.deadline.form, filedOn: r.filedOn, filedCents: r.filedCents })
      continue
    }
    const correction = {
      correctedCents: state === 'draft' ? (storedCorrected ?? now_.cents) : now_.cents,
      conduct: ((state === 'draft' && row?.conduct) || 'good-faith') as TaxConduct,
      firstOffence: state === 'draft' ? (row?.firstOffence ?? true) : true,
      omissions: state === 'draft' ? (row?.omissions ?? 0) : 0,
      reason: state === 'draft' ? (row?.reason ?? null) : null,
      correctionFiledOn: state === 'draft' && row?.correctionFiledOn ? day(row.correctionFiledOn) : null,
    }
    const facts: CorrectionFacts = {
      deadlineId: r.deadline.id,
      ruleId: r.deadline.ruleId,
      label: r.deadline.label,
      filingDueDate: r.deadline.status.lateAfter,
      dueDate: r.dueDate,
      filedOn: r.filedOn,
      paidOn: r.paidOn,
      filedCents: r.filedCents,
      correctedCents: correction.correctedCents,
      periodEnd: r.periodEnd,
      fiscalYearEnd: r.fiscalYearEnd,
      conduct: correction.conduct,
      firstOffence: correction.firstOffence,
      omissions: correction.omissions,
      correctionFiledOn: correction.correctionFiledOn,
      base: r.base && now_.baseCents !== null ? { filedCents: r.base.filedCents, correctedCents: now_.baseCents } : null,
      rollCollectionDate: r.rollCollectionDate,
    }
    items.push({
      deadlineId: r.deadline.id,
      ruleId: r.deadline.ruleId,
      label: r.deadline.label,
      form: r.deadline.form,
      filedOn: r.filedOn,
      state,
      origin: state === 'draft' ? ((row?.origin as 'user' | 'books') ?? 'user') : 'books',
      changedEntries: changed.get(r.deadline.id) ?? 0,
      filedCents: r.filedCents,
      computedCents: now_.cents,
      correction,
      assessment: assessCorrection(facts, today),
    })
  }
  items.sort((a, b) => Number(a.state !== 'draft') - Number(b.state !== 'draft') || b.filedOn.localeCompare(a.filedOn))
  filedList.sort((a, b) => b.filedOn.localeCompare(a.filedOn))
  return { today, items, filed: filedList }
}

/** Creates or updates the draft correction of a filed return (or sets a proposal aside). Kledg never files it. */
export async function saveCorrectiveReturn(companyId: string, body: z.output<typeof CorrectiveReturnBodySchema>, options: { userId?: string; now?: Date; source?: 'web' | 'mcp' } = {}): Promise<CorrectiveReturnItem | null> {
  const today = todayParis(options.now)
  const ruleId = body.deadlineId.slice(0, body.deadlineId.indexOf(':'))
  if (!CORRECTABLE_RULES[ruleId]) throw new ValidationError('Kledg ne prépare pas de déclaration rectificative pour cette échéance.')
  const filed = (await filedReturnsOf(companyId, today)).find((r) => r.deadline.id === body.deadlineId)
  if (!filed) throw new ValidationError('Cette déclaration n’est pas enregistrée comme déposée\u00a0: indiquez d’abord sa date de dépôt.')
  if (body.correctionFiledOn && (body.correctionFiledOn < filed.filedOn || body.correctionFiledOn > today)) throw new ValidationError('La date de dépôt de la rectificative doit suivre celle de la déclaration, sans être dans le futur.')
  const status = body.status ?? 'draft'
  const computed = status === 'dismissed' ? await computedCentsOf(companyId, filed, options.now) : null
  const existing = await prisma.correctiveReturn.findUnique({ where: { companyId_deadlineId: { companyId, deadlineId: body.deadlineId } } })
  const corrected = body.correctedCents !== undefined ? body.correctedCents : computed ? computed.cents : undefined
  const data = {
    status,
    ...(corrected !== undefined ? { correctedAmount: corrected === null ? null : centsToDecimal(corrected) } : {}),
    filedAmount: filed.filedCents === null ? null : centsToDecimal(filed.filedCents),
    ...(body.conduct !== undefined ? { conduct: body.conduct } : {}),
    ...(body.firstOffence !== undefined ? { firstOffence: body.firstOffence } : {}),
    ...(body.omissions !== undefined ? { omissions: body.omissions } : {}),
    ...(body.reason !== undefined ? { reason: body.reason } : {}),
    ...(body.correctionFiledOn !== undefined ? { correctionFiledOn: body.correctionFiledOn ? new Date(`${body.correctionFiledOn}T00:00:00Z`) : null } : {}),
  }
  const changed = (await changedEntriesOf(companyId, [filed])).has(filed.deadline.id)
  await prisma.correctiveReturn.upsert({
    where: { companyId_deadlineId: { companyId, deadlineId: body.deadlineId } },
    create: { companyId, deadlineId: body.deadlineId, origin: changed ? 'books' : 'user', createdById: options.userId ?? null, ...data },
    update: data,
  })
  await writeAuditLog('info', `Corrective return of ${body.deadlineId} ${status === 'dismissed' ? 'set aside' : existing ? 'updated' : 'drafted'}`, {
    action: status === 'dismissed' ? 'DISMISS_CORRECTIVE_RETURN' : 'DRAFT_CORRECTIVE_RETURN',
    companyId,
    metadata: { deadlineId: body.deadlineId, source: options.source ?? 'web' },
  })
  const view = await loadCorrectiveReturns(companyId, options.now)
  return view.items.find((i) => i.deadlineId === body.deadlineId) ?? null
}

/** Removes the draft (or the dismissal) of a correction. */
/** Idempotent: removing a draft that is not there changes nothing. */
export async function deleteCorrectiveReturn(companyId: string, deadlineId: string): Promise<{ deadlineId: string; removed: boolean }> {
  const { count } = await prisma.correctiveReturn.deleteMany({ where: { companyId, deadlineId } })
  if (count === 0) return { deadlineId, removed: false }
  await writeAuditLog('info', `Corrective return of ${deadlineId} removed`, { action: 'DELETE_CORRECTIVE_RETURN', companyId, metadata: { deadlineId } })
  return { deadlineId, removed: true }
}
