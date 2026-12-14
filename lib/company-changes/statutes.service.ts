/**
 * The text of the statuts kept in Kledg (CompanyStatutes) and the updated
 * statuts after the changes of the company (statutes.ts): read, saved by
 * the company administrators, exported as the copy certified by the
 * président that is filed with a change (C. com. R123-105, A123-45).
 */

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { todayParis } from '@/lib/accounting/entry-date'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { NotFoundError } from '@/lib/accounting/errors'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { renderDocumentPdf } from '@/lib/approval/documents/render'
import { renderMarkdown } from '@/lib/approval/documents/markdown'
import { writeAuditLog } from '@/lib/audit'
import { CHANGE_SELECT, loadChangeContext, MAX_CHANGES, storedChangeOf } from './load-company-changes.service'
import type { NoticeCompany } from './rules'
import { StatutesArticleSchema, updatedStatutes, type StatutesArticle, type StatutesBody, type UpdatedStatutes } from './statutes'
import { statutesDocument } from './documents'

export interface StatutesView {
  today: string
  company: NoticeCompany
  president: string | null
  soleAssociate: boolean
  /** The text on file; null until the company enters it. */
  statutes: { asOf: string; articles: StatutesArticle[]; updatedAt: string } | null
  /** The text with the changes decided after its version; null without a text on file. */
  updated: UpdatedStatutes | null
}

const articlesOf = (json: Prisma.JsonValue): StatutesArticle[] => (Array.isArray(json) ? json.flatMap((a) => { const r = StatutesArticleSchema.safeParse(a); return r.success ? [r.data] : [] }) : [])

export async function loadStatutes(companyId: string, options: { now?: Date } = {}): Promise<StatutesView> {
  const today = todayParis(options.now)
  const [ctx, row, changes] = await Promise.all([
    loadChangeContext(prisma, companyId, today, today),
    prisma.companyStatutes.findUnique({ where: { companyId }, select: { asOf: true, articles: true, updatedAt: true } }),
    prisma.companyChange.findMany({ where: { companyId }, orderBy: [{ effectiveOn: 'asc' }, { createdAt: 'asc' }], take: MAX_CHANGES, select: CHANGE_SELECT }),
  ])
  const { headquartersAddressId: _unused, ...company } = ctx.company
  void _unused
  const statutes = row ? { asOf: calendarDayOf(row.asOf) as string, articles: articlesOf(row.articles), updatedAt: row.updatedAt.toISOString() } : null
  return {
    today,
    company,
    president: ctx.presidentName,
    soleAssociate: ctx.soleAssociate,
    statutes,
    updated: statutes ? updatedStatutes(statutes, changes.map(storedChangeOf), { soleAssociate: ctx.soleAssociate }) : null,
  }
}

/** Saves the text of the statuts (a new version replaces the former one). */
export async function saveStatutes(companyId: string, body: StatutesBody, options: { userId: string; now?: Date }): Promise<StatutesView> {
  const data = { asOf: isoDateToUtc(body.asOf), articles: body.articles as unknown as Prisma.InputJsonValue }
  await prisma.companyStatutes.upsert({ where: { companyId }, create: { companyId, createdById: options.userId, ...data }, update: data })
  await writeAuditLog('info', 'Statutes saved', { action: 'UPDATE_COMPANY_STATUTES', companyId, metadata: { asOf: body.asOf, articles: body.articles.length } })
  return loadStatutes(companyId, options)
}

/** The updated statuts certified by the président, as a PDF or Markdown. */
export async function exportStatutes(companyId: string, format: 'pdf' | 'md' = 'pdf', options: { now?: Date } = {}): Promise<GeneratedFile> {
  const view = await loadStatutes(companyId, options)
  if (!view.updated) throw new NotFoundError('Aucun texte des statuts enregistré : saisissez-le sur la page Modifications de la société')
  const doc = statutesDocument(view.updated, view.company, view.president, view.today)
  await writeAuditLog('info', 'Updated statutes exported', { action: 'EXPORT_COMPANY_STATUTES', companyId, metadata: { asOf: view.updated.asOf, format } })
  if (format === 'md') return { content: renderMarkdown(doc), fileName: `${doc.fileName}.md`, contentType: 'text/markdown; charset=utf-8' }
  return { content: await renderDocumentPdf(doc), fileName: `${doc.fileName}.pdf`, contentType: PDF_CONTENT_TYPE }
}
