/**
 * The declaration of loan contracts (2062) of a year as a PDF worksheet
 * (lib/pdf/templates/loans-return-pdf.tsx), the fields of the form for each
 * contract to declare. Kledg never files it.
 */

import { renderToStream } from '@react-pdf/renderer'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { LoansReturnPDF } from '@/lib/pdf/templates/loans-return-pdf'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { loadLoans } from './load-loans.service'
import type { LoansExportQuery } from './schemas'

async function renderPdf(document: Parameters<typeof renderToStream>[0]): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of await renderToStream(document)) {
    chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)))
  }
  return Buffer.concat(chunks)
}

export async function exportLoansReturn(companyId: string, query: LoansExportQuery, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const view = await loadLoans(companyId, { year: query.year, now: options.now })
  const generatedOn = calendarDayOf(todayUtc(options.now)) as string
  return {
    content: await renderPdf(<LoansReturnPDF view={view} generatedOn={generatedOn} />),
    fileName: `2062_${query.year}_${fileNamePart(view.company.name)}.pdf`,
    contentType: PDF_CONTENT_TYPE,
  }
}
