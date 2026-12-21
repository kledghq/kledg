/**
 * The relevé des frais généraux (2067-SD) of an exercice as a PDF
 * worksheet (lib/pdf/templates/general-expenses-pdf.tsx), from the same
 * view as the page. A worksheet, never the official form.
 */

import { renderToStream } from '@react-pdf/renderer'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { GeneralExpensesPDF } from '@/lib/pdf/templates/general-expenses-pdf'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { loadGeneralExpenses } from './load-general-expenses.service'
import type { GeneralExpensesQuery } from './schemas'

async function renderPdf(document: Parameters<typeof renderToStream>[0]): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of await renderToStream(document)) {
    chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)))
  }
  return Buffer.concat(chunks)
}

export async function exportGeneralExpenses(companyId: string, query: GeneralExpensesQuery, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const [view, company] = await Promise.all([
    loadGeneralExpenses(companyId, query.fiscalYearId),
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true, siren: true } }),
  ])
  if (!company) throw new NotFoundError('Société non trouvée')
  const generatedOn = calendarDayOf(todayUtc(options.now)) as string
  return {
    content: await renderPdf(<GeneralExpensesPDF view={view} company={company} generatedOn={generatedOn} />),
    fileName: `2067_${view.current.fiscalYear.year}_${fileNamePart(company.name)}.pdf`,
    contentType: PDF_CONTENT_TYPE,
  }
}
