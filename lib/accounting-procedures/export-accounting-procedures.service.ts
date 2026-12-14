/**
 * The description of the accounting procedures as a file (C. com. art.
 * R123-172): PDF to keep with the books, or Markdown for the company to
 * complete (how paper documents are filed, who backs up a self-hosted
 * instance). Exported with reports:export, rate limited like every
 * generated file.
 */

import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { renderMarkdown } from '@/lib/approval/documents/markdown'
import { renderDocumentPdf } from '@/lib/approval/documents/render'
import { getAccountingProcedures } from './get-accounting-procedures.service'

const MARKDOWN_CONTENT_TYPE = 'text/markdown; charset=utf-8'

export async function exportAccountingProcedures(companyId: string, format: 'pdf' | 'md', now?: Date): Promise<GeneratedFile> {
  const { document } = await getAccountingProcedures(companyId, now)
  if (format === 'md') return { content: renderMarkdown(document), fileName: `${document.fileName}.md`, contentType: MARKDOWN_CONTENT_TYPE }
  return { content: await renderDocumentPdf(document), fileName: `${document.fileName}.pdf`, contentType: PDF_CONTENT_TYPE }
}
