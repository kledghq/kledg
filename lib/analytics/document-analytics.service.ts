/**
 * Analytic tags of invoices and expense reports (#197 phase 3,
 * docs/analytique.md): per axis, one tag or one allocation key, given to the
 * class 6 and 7 lines of the document's entry when it is posted
 * (post-invoice.service.ts, post-expense-report.service.ts).
 *
 * - Kept on the document, not on its lines: the lines are rewritten on
 *   every edit, the tags stay.
 * - Changed only while the document is not posted (409 after): the entry
 *   then holds the tags, line by line, and they change on the entry page.
 *   Unposting and posting again gives the document's tags again.
 * - Same checks as the tags of a rule (rule-analytics.ts): axes once each,
 *   of the company, tags and keys of their axis, nothing archived.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError } from '@/lib/accounting/errors'
import { writeAuditLogInTx } from '@/lib/audit/in-transaction'
import { RULE_ANALYTICS_INCLUDE, RuleAnalyticSchema, checkAnalyticTargets, type RuleAnalyticInput } from './rule-analytics'

export type AnalyticDocumentKind = 'invoice' | 'expense_report'

/** Body of PUT /api/invoices/[id]/analytics and /api/expense-reports/[id]/analytics: replaces the tags of the document. */
export const DocumentAnalyticsBodySchema = z.object({
  analytics: z.array(RuleAnalyticSchema, { error: 'Étiquettes invalides' }).max(20),
})

/** One axis of a document, with the names to show. */
export interface DocumentAnalyticView {
  axisId: string
  axisName: string
  tagId: string | null
  keyId: string | null
  /** Name of the tag or key. */
  name: string
  /** The axis, tag or key was archived since: posting skips it. */
  archived: boolean
}

export interface DocumentAnalytics {
  /** False once the document is posted: its entry holds the tags. */
  editable: boolean
  entryId: string | null
  analytics: DocumentAnalyticView[]
}

const WHAT: Record<AnalyticDocumentKind, { notFound: string; label: string; posted: string }> = {
  invoice: {
    notFound: 'Facture introuvable',
    label: 'la facture',
    posted: 'La facture est comptabilisée : changez les étiquettes sur son écriture, ou décomptabilisez-la d’abord.',
  },
  expense_report: {
    notFound: 'Note de frais introuvable',
    label: 'la note de frais',
    posted: 'La note de frais est comptabilisée : changez les étiquettes sur son écriture, ou décomptabilisez-la d’abord.',
  },
}

type Row = Awaited<ReturnType<typeof loadRows>>[number]

function loadRows(kind: AnalyticDocumentKind, companyId: string, id: string) {
  return kind === 'invoice'
    ? prisma.invoiceAnalytic.findMany({ where: { invoiceId: id, companyId }, ...RULE_ANALYTICS_INCLUDE })
    : prisma.expenseReportAnalytic.findMany({ where: { reportId: id, companyId }, ...RULE_ANALYTICS_INCLUDE })
}

function view(row: Row): DocumentAnalyticView {
  const target = row.tag ?? row.key
  return {
    axisId: row.axisId,
    axisName: row.axis.name,
    tagId: row.tagId,
    keyId: row.keyId,
    name: target?.name ?? '',
    archived: !!row.axis.archivedAt || !!target?.archivedAt,
  }
}

async function documentOf(kind: AnalyticDocumentKind, companyId: string, id: string) {
  const document =
    kind === 'invoice'
      ? await prisma.invoice.findFirst({ where: { id, companyId }, select: { entryId: true } })
      : await prisma.expenseReport.findFirst({ where: { id, companyId }, select: { entryId: true } })
  if (!document) throw new NotFoundError(WHAT[kind].notFound)
  return document
}

/** The tags of an invoice or an expense report of the company. */
export async function getDocumentAnalytics(kind: AnalyticDocumentKind, companyId: string, id: string): Promise<DocumentAnalytics> {
  const document = await documentOf(kind, companyId, id)
  const rows = await loadRows(kind, companyId, id)
  return { editable: document.entryId === null, entryId: document.entryId, analytics: rows.map(view) }
}

/** Replaces the tags of a document not posted yet (an empty list removes them). */
export async function setDocumentAnalytics(kind: AnalyticDocumentKind, companyId: string, id: string, analytics: RuleAnalyticInput[]): Promise<DocumentAnalytics> {
  await prisma.$transaction(async (tx) => {
    // The row lock orders this change with posting, which locks the document too
    const locked =
      kind === 'invoice'
        ? await tx.$queryRaw<Array<{ entryId: string | null }>>`SELECT "entryId" FROM "invoices" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR UPDATE`
        : await tx.$queryRaw<Array<{ entryId: string | null }>>`SELECT "entryId" FROM "expense_reports" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR UPDATE`
    if (locked.length === 0) throw new NotFoundError(WHAT[kind].notFound)
    if (locked[0].entryId) throw new ConflictError(WHAT[kind].posted)
    const rows = await checkAnalyticTargets(tx, companyId, analytics, WHAT[kind].label)
    const select = { axisId: true, tagId: true, keyId: true }
    const before =
      kind === 'invoice'
        ? await tx.invoiceAnalytic.findMany({ where: { invoiceId: id, companyId }, select })
        : await tx.expenseReportAnalytic.findMany({ where: { reportId: id, companyId }, select })
    if (kind === 'invoice') {
      await tx.invoiceAnalytic.deleteMany({ where: { invoiceId: id, companyId } })
      if (rows.length > 0) await tx.invoiceAnalytic.createMany({ data: rows.map((r) => ({ companyId, invoiceId: id, ...r })) })
    } else {
      await tx.expenseReportAnalytic.deleteMany({ where: { reportId: id, companyId } })
      if (rows.length > 0) await tx.expenseReportAnalytic.createMany({ data: rows.map((r) => ({ companyId, reportId: id, ...r })) })
    }
    await writeAuditLogInTx(tx, 'info', `Analytic tags of ${kind} ${id} set`, { action: 'ANALYTIC_DOCUMENT_UPDATE', companyId, metadata: { kind, id, before, analytics } })
  })
  return getDocumentAnalytics(kind, companyId, id)
}
