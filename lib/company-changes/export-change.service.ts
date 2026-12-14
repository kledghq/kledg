/**
 * The dossier of a change as a PDF (documents.ts): the decision as
 * inscribed, the legal notice, the documents to file and the deadline.
 */

import { prisma } from '@/lib/prisma'
import { todayParis } from '@/lib/accounting/entry-date'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { renderDocumentPdf } from '@/lib/approval/documents/render'
import { writeAuditLog } from '@/lib/audit'
import { changeDossier } from './documents'
import { loadCompanyChanges } from './load-company-changes.service'
import { NotFoundError } from '@/lib/accounting/errors'
import { decisionBlocks } from './rules'

export async function exportChangeDossier(companyId: string, changeId: string, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const view = await loadCompanyChanges(companyId, options.now)
  const change = view.changes.find((c) => c.id === changeId)
  if (!change) throw new NotFoundError('Modification introuvable')
  const decision = change.decisionId ? await prisma.companyDecision.findFirst({ where: { id: change.decisionId, companyId }, select: { number: true, title: true, blocks: true } }) : null
  const doc = changeDossier(change, view.company, decision ? { number: decision.number, title: decision.title, blocks: decisionBlocks(decision.blocks) } : null, todayParis(options.now))
  await writeAuditLog('info', `Company change dossier exported (${changeId})`, { action: 'EXPORT_COMPANY_CHANGE', companyId, metadata: { changeId } })
  return { content: await renderDocumentPdf(doc), fileName: `${doc.fileName}.pdf`, contentType: PDF_CONTENT_TYPE }
}
