/**
 * Lines to tag (#197, docs/analytique.md): the charge and produit lines of
 * a fiscal year without a tag on an axis, to tag many at once.
 *
 * Tagging entry by entry does not scale to the books of a year: the list
 * shows the lines an axis has not split yet (or all of them, or the tagged
 * ones), filtered by period, account and text, and tagLines gives a tag or
 * an allocation key of the axis to the lines chosen. Each entry is changed
 * through setEntryAnalytics, with its checks (closed fiscal year, archived
 * tag or key, the company's own ids) and its audit row: an entry refused
 * does not stop the others, it is reported with its reason.
 *
 * Closing entries (journal CL) are left out: they move the balances of
 * classes 6 and 7 to the result, and the analytic report leaves them out too.
 */

import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, handleError } from '@/lib/accounting/errors'
import { CLOSING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { getActiveFiscalYear } from '@/lib/accounting/fiscal-year-utils'
import { parseCalendarDay } from '@/lib/reports/ledger/query'
import { toIsoDateUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { ANALYTIC_ACCOUNT_CLASSES, lineAmountCents } from './allocations'
import { AXIS_NOT_FOUND } from './manage-analytics.service'
import { setEntryAnalytics } from './set-entry-analytics.service'

export const LINES_PAGE_SIZE = 50
/** Lines of one tagging request: each entry is a transaction of its own. */
export const MAX_LINES_TO_TAG = 200

const calendarDay = (label: string) =>
  z
    .string()
    .optional()
    .transform((value) => parseCalendarDay(value ?? null, label))

/** ?axisId=&fiscalYearId=&startDate=&endDate=&account=&search=&show=&page= */
export const LinesToTagQuerySchema = z.object({
  axisId: z.string({ error: "L'axe est requis : choisissez un axe analytique" }).min(1, "L'axe est requis : choisissez un axe analytique").max(64),
  fiscalYearId: z.string().max(64).optional(),
  startDate: calendarDay('Date de début'),
  endDate: calendarDay('Date de fin'),
  /** Start of the account number, e.g. 6 or 6226. */
  account: z
    .string()
    .trim()
    .regex(/^[67]\d{0,9}$/, 'Compte : un numéro de compte de charges (6) ou de produits (7)')
    .optional(),
  /** Text of the line, the entry, its reference or its third party. */
  search: z.string().trim().max(80).optional(),
  /** untagged (default): no tag on the axis yet; tagged; all. */
  show: z.enum(['untagged', 'tagged', 'all']).default('untagged'),
  page: z.coerce.number().int().min(1).max(1000).default(1),
})
export type LinesToTagQuery = z.infer<typeof LinesToTagQuerySchema>

export interface LineToTag {
  lineId: string
  entryId: string
  entryNumber: string
  date: string
  status: string
  journalCode: string
  accountCode: string
  accountLabel: string
  /** The line's label, else the entry's. */
  label: string | null
  thirdParty: string | null
  /** Debit minus credit, in cents. */
  amountCents: number
  /** Its tags on the axis (empty when untagged). */
  tags: Array<{ tagId: string; tagName: string; amountCents: number }>
}

export interface LinesToTag {
  axis: { id: string; name: string; archived: boolean }
  fiscalYear: { id: string; year: number; isClosed: boolean }
  lines: LineToTag[]
  /** Lines matching the filters, all pages. */
  total: number
  /** Their amount (debit minus credit), in cents. */
  totalCents: number
  page: number
  pageSize: number
}

const cents = (value: Prisma.Decimal | null | undefined) => (value ? (parseCents(value.toString()) ?? 0) : 0)

/** The class 6 and 7 lines of the fiscal year, tagged or not on the axis, newest first. */
export async function listLinesToTag(companyId: string, query: LinesToTagQuery): Promise<LinesToTag> {
  const axis = await prisma.analyticAxis.findFirst({ where: { id: query.axisId, companyId }, select: { id: true, name: true, archivedAt: true } })
  if (!axis) throw new NotFoundError(AXIS_NOT_FOUND)
  const fiscalYear = query.fiscalYearId
    ? await prisma.fiscalYear.findFirst({ where: { id: query.fiscalYearId, companyId }, select: { id: true, year: true, isClosed: true } })
    : await getActiveFiscalYear(companyId)
  if (!fiscalYear) {
    if (query.fiscalYearId) throw new NotFoundError('Exercice fiscal introuvable')
    throw new ConflictError("Aucun exercice ouvert : choisissez l'exercice.")
  }

  const search = query.search || undefined
  const where: Prisma.EntryLineWhereInput = {
    accountFiscalYearId: fiscalYear.id,
    account: query.account
      ? { code: { startsWith: query.account } }
      : { OR: ANALYTIC_ACCOUNT_CLASSES.map((c) => ({ code: { startsWith: c } })) },
    accountingEntry: {
      companyId,
      fiscalYearId: fiscalYear.id,
      journal: { code: { not: CLOSING_JOURNAL.code } },
      ...((query.startDate || query.endDate) && {
        date: { ...(query.startDate && { gte: query.startDate }), ...(query.endDate && { lte: query.endDate }) },
      }),
    },
    ...(query.show === 'untagged' && { allocations: { none: { axisId: axis.id } } }),
    ...(query.show === 'tagged' && { allocations: { some: { axisId: axis.id } } }),
    ...(search && {
      OR: [
        { description: { contains: search, mode: 'insensitive' } },
        { auxiliaryAccountLabel: { contains: search, mode: 'insensitive' } },
        { accountingEntry: { description: { contains: search, mode: 'insensitive' } } },
        { accountingEntry: { reference: { contains: search, mode: 'insensitive' } } },
        { accountingEntry: { entryNumber: { contains: search, mode: 'insensitive' } } },
      ],
    }),
  }

  const [rows, aggregate] = await Promise.all([
    prisma.entryLine.findMany({
      where,
      select: {
        id: true,
        debit: true,
        credit: true,
        description: true,
        auxiliaryAccountLabel: true,
        account: { select: { code: true, label: true } },
        accountingEntry: { select: { id: true, entryNumber: true, date: true, status: true, description: true, journal: { select: { code: true } } } },
        allocations: { where: { axisId: axis.id }, select: { tagId: true, amount: true, tag: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
      },
      orderBy: [{ accountingEntry: { date: 'desc' } }, { accountingEntry: { entryNumber: 'desc' } }, { id: 'asc' }],
      skip: (query.page - 1) * LINES_PAGE_SIZE,
      take: LINES_PAGE_SIZE,
    }),
    prisma.entryLine.aggregate({ where, _count: { _all: true }, _sum: { debit: true, credit: true } }),
  ])

  return {
    axis: { id: axis.id, name: axis.name, archived: axis.archivedAt !== null },
    fiscalYear: { id: fiscalYear.id, year: fiscalYear.year, isClosed: fiscalYear.isClosed },
    lines: rows.map((row) => ({
      lineId: row.id,
      entryId: row.accountingEntry.id,
      entryNumber: row.accountingEntry.entryNumber,
      date: toIsoDateUtc(row.accountingEntry.date),
      status: row.accountingEntry.status,
      journalCode: row.accountingEntry.journal.code,
      accountCode: row.account.code,
      accountLabel: row.account.label,
      label: row.description || row.accountingEntry.description,
      thirdParty: row.auxiliaryAccountLabel,
      amountCents: lineAmountCents(cents(row.debit), cents(row.credit)),
      tags: row.allocations.map((a) => ({ tagId: a.tagId, tagName: a.tag.name, amountCents: cents(a.amount) })),
    })),
    total: aggregate._count._all,
    totalCents: lineAmountCents(cents(aggregate._sum.debit), cents(aggregate._sum.credit)),
    page: query.page,
    pageSize: LINES_PAGE_SIZE,
  }
}

/** Body of POST /api/analytics/lines/tag: a tag or a key of the axis for the lines chosen. */
export const TagLinesBodySchema = z
  .object({
    axisId: z.string({ error: "L'axe est requis" }).min(1, "L'axe est requis").max(64),
    lineIds: z
      .array(z.string().min(1).max(64), { error: 'Lignes invalides' })
      .min(1, 'Choisissez au moins une ligne')
      .max(MAX_LINES_TO_TAG, `${MAX_LINES_TO_TAG} lignes au maximum à la fois`),
    tagId: z.string().min(1).max(64).optional(),
    keyId: z.string().min(1).max(64).optional(),
  })
  .refine((b) => (b.tagId === undefined) !== (b.keyId === undefined), { error: 'Donnez une étiquette ou une clé de répartition (une des deux).' })
export type TagLinesInput = z.infer<typeof TagLinesBodySchema>

export interface TagLinesResult {
  /** Lines now tagged as asked (already so included). */
  tagged: number
  /** Entries changed. */
  entries: number
  /** Entries refused, with the reason; their lines kept their tags. */
  failed: Array<{ entryId: string; entryNumber: string; lines: number; error: string }>
}

/**
 * Gives the tag (100 %) or the split of the key to the lines, replacing
 * their tags on that axis; other axes are kept. Entry by entry, so one
 * refusal (a closed fiscal year, a line that is not a charge or a produit)
 * leaves the other entries tagged.
 */
export async function tagLines(companyId: string, input: TagLinesInput): Promise<TagLinesResult> {
  const lineIds = [...new Set(input.lineIds)]
  const lines = await prisma.entryLine.findMany({
    where: { id: { in: lineIds }, accountingEntry: { companyId } },
    select: { id: true, accountingEntry: { select: { id: true, entryNumber: true, date: true } } },
  })
  // A line of another company or that does not exist is not confirmed: the same answer for both
  if (lines.length !== lineIds.length) throw new NotFoundError("Une des lignes est introuvable : rechargez la liste.")

  const byEntry = new Map<string, { entryNumber: string; date: Date; lineIds: string[] }>()
  for (const line of lines) {
    const entry = line.accountingEntry
    const group = byEntry.get(entry.id) ?? { entryNumber: entry.entryNumber, date: entry.date, lineIds: [] }
    group.lineIds.push(line.id)
    byEntry.set(entry.id, group)
  }

  const axis = input.keyId ? { axisId: input.axisId, keyId: input.keyId } : { axisId: input.axisId, shares: [{ tagId: input.tagId!, percent: 100 }] }
  const result: TagLinesResult = { tagged: 0, entries: 0, failed: [] }
  // Oldest first, as the entries were written
  const entries = [...byEntry.entries()].sort(([, a], [, b]) => a.date.getTime() - b.date.getTime() || a.entryNumber.localeCompare(b.entryNumber))
  for (const [entryId, group] of entries) {
    try {
      await setEntryAnalytics(companyId, entryId, { lines: group.lineIds.map((lineId) => ({ lineId, axes: [axis] })) })
      result.tagged += group.lineIds.length
      result.entries += 1
    } catch (error) {
      // The same tag or key for every entry: one that is missing or of another company stops at the first entry
      if (error instanceof NotFoundError) throw error
      const { message, statusCode } = handleError(error)
      if (statusCode >= 500) throw error
      result.failed.push({ entryId, entryNumber: group.entryNumber, lines: group.lineIds.length, error: message })
    }
  }
  return result
}
