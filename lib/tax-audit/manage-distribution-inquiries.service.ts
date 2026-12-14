/**
 * Requests of CGI art. 117 (docs/controle-fiscal.md): the company records
 * the day it received a request to name the beneficiaries of an excess of
 * distribution, Kledg shows the thirty days to answer (deadline
 * 'reponse-117'), the presumed distributed amounts per beneficiary from the
 * associés' current accounts (distribution-inquiry.ts) and drafts the
 * answer (export-article-117-answer.service.tsx); the user records the day
 * the answer was sent. Every query is scoped by the company. Kledg sends
 * nothing.
 */

import { currentAccountAccounts } from '@kledg/law'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { writeAuditLog } from '@/lib/audit'
import { loadHolders } from '@/lib/registers/register-data'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { centsToDecimal, parseCents, toCents } from '@/lib/utils/money'
import { dueOnOf, inquiryFigures, type CurrentAccountClosing, type InquiryFigures, type InquiryHolder } from './distribution-inquiry'
import { excessDistributionBeneficiaries } from './law-missing'
import type { InquiryBody, InquiryUpdateBody } from './schemas'

export const INQUIRY_NOT_FOUND = 'Demande introuvable'
const MAX_INQUIRIES = 50
/** Exercices a request may cover: the one in progress on the day of receipt and the three before (LPF L169, the usual right of recovery). */
const EXERCICES_COVERED = 4

const day = (value: Date) => calendarDayOf(value) as string

export interface InquiryView extends InquiryFigures {
  id: string
  receivedOn: string
  reference: string | null
  period: string | null
  amountCents: number | null
  answeredOn: string | null
  note: string | null
}

export interface DistributionInquiriesView {
  today: string
  answerDays: number
  inquiries: InquiryView[]
}

const SELECT = { id: true, receivedOn: true, reference: true, period: true, amount: true, answeredOn: true, note: true } as const
type Row = { id: string; receivedOn: Date; reference: string | null; period: string | null; amount: { toString(): string } | null; answeredOn: Date | null; note: string | null }

/** The associés of the share register, with their address. */
async function loadInquiryHolders(companyId: string): Promise<InquiryHolder[]> {
  const holders = await loadHolders(prisma, companyId)
  return holders.map((h) => ({ id: h.id, name: h.name, address: h.person?.address ?? null, kind: h.kind }))
}

/**
 * The debit balances of the current accounts (455) at the closing of the
 * exercices each request covers (on the day of receipt for the exercice in
 * progress), drafts included like the standing check: one grouped query per
 * exercice and day.
 */
async function loadClosings(companyId: string, receivedDays: string[]): Promise<Map<string, CurrentAccountClosing[]>> {
  const partners = currentAccountAccounts().partners.number
  const fiscalYears = await prisma.fiscalYear.findMany({ where: { companyId }, select: { id: true, year: true, startDate: true, endDate: true }, orderBy: { startDate: 'desc' }, take: 100 })
  const plans = new Map(
    receivedDays.map((received) => [
      received,
      fiscalYears
        .filter((fy) => day(fy.startDate) <= received)
        .slice(0, EXERCICES_COVERED)
        .map((fy) => ({ fiscalYearId: fy.id, year: fy.year, asOf: day(fy.endDate) < received ? day(fy.endDate) : received })),
    ]),
  )
  const keys = new Map<string, { fiscalYearId: string; year: number; asOf: string }>()
  for (const list of plans.values()) for (const p of list) keys.set(`${p.fiscalYearId}|${p.asOf}`, p)
  const sums = await Promise.all(
    [...keys.entries()].map(async ([key, p]) => {
      const rows = await prisma.entryLine.groupBy({
        by: ['accountId'],
        where: { accountingEntry: { companyId, fiscalYearId: p.fiscalYearId, date: { lte: isoDateToUtc(p.asOf) } }, account: { code: { startsWith: partners } } },
        _sum: { debit: true, credit: true },
      })
      return [key, rows] as const
    }),
  )
  const accountIds = [...new Set(sums.flatMap(([, rows]) => rows.map((r) => r.accountId)))]
  const accounts = accountIds.length > 0 ? await prisma.account.findMany({ where: { companyId, id: { in: accountIds } }, select: { id: true, code: true, label: true } }) : []
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const closingsByKey = new Map<string, CurrentAccountClosing[]>(
    sums.map(([key, rows]) => {
      const p = keys.get(key)!
      return [
        key,
        rows.flatMap((r) => {
          const account = byId.get(r.accountId)
          if (!account) return []
          return [{ year: p.year, asOf: p.asOf, code: account.code, label: account.label, debitCents: (toCents(r._sum.debit) ?? 0) - (toCents(r._sum.credit) ?? 0) }]
        }),
      ]
    }),
  )
  return new Map([...plans.entries()].map(([received, list]) => [received, list.flatMap((p) => closingsByKey.get(`${p.fiscalYearId}|${p.asOf}`) ?? [])]))
}

function viewsOf(rows: Row[], holders: InquiryHolder[], closings: Map<string, CurrentAccountClosing[]>, today: string): InquiryView[] {
  return rows.map((r) => {
    const receivedOn = day(r.receivedOn)
    const amountCents = r.amount === null ? null : parseCents(r.amount.toString())
    const answeredOn = r.answeredOn ? day(r.answeredOn) : null
    return {
      id: r.id,
      receivedOn,
      reference: r.reference,
      period: r.period,
      amountCents,
      answeredOn,
      note: r.note,
      ...inquiryFigures({ dueOn: dueOnOf(receivedOn), answeredOn, today, statedCents: amountCents, holders, closings: closings.get(receivedOn) ?? [] }),
    }
  })
}

export async function loadDistributionInquiries(companyId: string, options: { now?: Date } = {}): Promise<DistributionInquiriesView> {
  const today = todayParis(options.now)
  const [rows, holders] = await Promise.all([
    prisma.distributionInquiry.findMany({ where: { companyId }, orderBy: { receivedOn: 'desc' }, take: MAX_INQUIRIES, select: SELECT }),
    loadInquiryHolders(companyId),
  ])
  const closings = await loadClosings(companyId, [...new Set(rows.map((r) => day(r.receivedOn)))])
  return { today, answerDays: excessDistributionBeneficiaries().answerDays, inquiries: viewsOf(rows, holders, closings, today) }
}

export async function loadDistributionInquiry(companyId: string, inquiryId: string, options: { now?: Date } = {}): Promise<InquiryView> {
  const today = todayParis(options.now)
  const row = await prisma.distributionInquiry.findFirst({ where: { id: inquiryId, companyId }, select: SELECT })
  if (!row) throw new NotFoundError(INQUIRY_NOT_FOUND)
  const [holders, closings] = await Promise.all([loadInquiryHolders(companyId), loadClosings(companyId, [day(row.receivedOn)])])
  return viewsOf([row], holders, closings, today)[0]
}

function assertDays(receivedOn: string, answeredOn: string | null | undefined, today: string) {
  if (receivedOn > today) throw new ValidationError('La date de réception ne peut pas être dans le futur.')
  if (answeredOn && answeredOn > today) throw new ValidationError('La date de réponse ne peut pas être dans le futur.')
  if (answeredOn && answeredOn < receivedOn) throw new ValidationError('La réponse ne peut pas précéder la réception de la demande.')
}

export async function recordDistributionInquiry(companyId: string, body: InquiryBody, options: { userId?: string | null; now?: Date } = {}): Promise<InquiryView> {
  assertDays(body.receivedOn, null, todayParis(options.now))
  const count = await prisma.distributionInquiry.count({ where: { companyId } })
  if (count >= MAX_INQUIRIES) throw new ConflictError(`${MAX_INQUIRIES} demandes au plus par société.`)
  const created = await prisma.distributionInquiry.create({
    data: {
      companyId,
      receivedOn: isoDateToUtc(body.receivedOn),
      reference: body.reference ?? null,
      period: body.period ?? null,
      amount: body.amountCents == null ? null : centsToDecimal(body.amountCents),
      note: body.note ?? null,
      createdById: options.userId ?? null,
    },
    select: { id: true },
  })
  await writeAuditLog('info', 'Article 117 request recorded', { action: 'RECORD_DISTRIBUTION_INQUIRY', companyId, metadata: { inquiryId: created.id, receivedOn: body.receivedOn } })
  return loadDistributionInquiry(companyId, created.id, options)
}

export async function updateDistributionInquiry(companyId: string, inquiryId: string, body: InquiryUpdateBody, options: { now?: Date } = {}): Promise<InquiryView> {
  const row = await prisma.distributionInquiry.findFirst({ where: { id: inquiryId, companyId }, select: { receivedOn: true, answeredOn: true } })
  if (!row) throw new NotFoundError(INQUIRY_NOT_FOUND)
  const receivedOn = body.receivedOn ?? day(row.receivedOn)
  const answeredOn = body.answeredOn !== undefined ? body.answeredOn : row.answeredOn ? day(row.answeredOn) : null
  assertDays(receivedOn, answeredOn, todayParis(options.now))
  await prisma.distributionInquiry.update({
    where: { id: inquiryId },
    data: {
      ...(body.receivedOn !== undefined ? { receivedOn: isoDateToUtc(body.receivedOn) } : {}),
      ...(body.answeredOn !== undefined ? { answeredOn: body.answeredOn ? isoDateToUtc(body.answeredOn) : null } : {}),
      ...(body.reference !== undefined ? { reference: body.reference } : {}),
      ...(body.period !== undefined ? { period: body.period } : {}),
      ...(body.amountCents !== undefined ? { amount: body.amountCents === null ? null : centsToDecimal(body.amountCents) } : {}),
      ...(body.note !== undefined ? { note: body.note } : {}),
    },
  })
  await writeAuditLog('info', 'Article 117 request updated', { action: 'UPDATE_DISTRIBUTION_INQUIRY', companyId, metadata: { inquiryId, answeredOn } })
  return loadDistributionInquiry(companyId, inquiryId, options)
}

export async function deleteDistributionInquiry(companyId: string, inquiryId: string): Promise<{ id: string }> {
  const { count } = await prisma.distributionInquiry.deleteMany({ where: { id: inquiryId, companyId } })
  if (count === 0) throw new NotFoundError(INQUIRY_NOT_FOUND)
  await writeAuditLog('info', 'Article 117 request deleted', { action: 'DELETE_DISTRIBUTION_INQUIRY', companyId, metadata: { inquiryId } })
  return { id: inquiryId }
}
