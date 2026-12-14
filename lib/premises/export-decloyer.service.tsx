/**
 * The declaration of rents DECLOYER of a year of filing as a PDF worksheet
 * (lib/pdf/templates/decloyer-pdf.tsx). Kledg never files it.
 */

import { renderToStream } from '@react-pdf/renderer'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { DecloyerPDF } from '@/lib/pdf/templates/decloyer-pdf'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { loadPremises } from './load-premises.service'
import type { PremisesExportQuery } from './schemas'

async function renderPdf(document: Parameters<typeof renderToStream>[0]): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of await renderToStream(document)) {
    chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)))
  }
  return Buffer.concat(chunks)
}

export async function exportDecloyer(companyId: string, query: PremisesExportQuery, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const view = await loadPremises(companyId, { year: query.year, now: options.now })
  const generatedOn = calendarDayOf(todayUtc(options.now)) as string
  return {
    content: await renderPdf(<DecloyerPDF view={view} generatedOn={generatedOn} />),
    fileName: `DECLOYER_${query.year}_${fileNamePart(view.company.name)}.pdf`,
    contentType: PDF_CONTENT_TYPE,
  }
}
