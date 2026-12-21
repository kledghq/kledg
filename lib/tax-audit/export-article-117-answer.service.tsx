/**
 * The draft answer to a request of CGI art. 117 as a PDF letter
 * (lib/pdf/templates/article-117-answer-pdf.tsx): the beneficiaries of
 * manage-distribution-inquiries.service.ts, the company and its président
 * from the register of decisions. Kledg never sends it.
 */

import { renderToStream } from '@react-pdf/renderer'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { Article117AnswerPDF } from '@/lib/pdf/templates/article-117-answer-pdf'
import { addressText, loadRegisterData } from '@/lib/registers/register-data'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { loadDistributionInquiry } from './manage-distribution-inquiries.service'

async function renderPdf(document: Parameters<typeof renderToStream>[0]): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of await renderToStream(document)) {
    chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)))
  }
  return Buffer.concat(chunks)
}

export async function exportArticle117Answer(companyId: string, inquiryId: string, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const today = todayParis(options.now)
  const [company, inquiry, register] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true, siren: true, address: { select: { street: true, street2: true, postalCode: true, city: true, country: true } } } }),
    loadDistributionInquiry(companyId, inquiryId, options),
    loadRegisterData(prisma, companyId, today),
  ])
  if (!company) throw new NotFoundError('Société non trouvée')
  const president = register.boInput.representatives.filter((r) => r.from <= today && (r.to === null || r.to >= today)).at(-1)
  return {
    content: await renderPdf(
      <Article117AnswerPDF inquiry={inquiry} company={{ name: company.name, siren: company.siren, address: addressText(company.address) }} president={president?.person.name ?? null} generatedOn={today} />,
    ),
    fileName: `Reponse_article_117_${inquiry.receivedOn}_${fileNamePart(company.name)}.pdf`,
    contentType: PDF_CONTENT_TYPE,
  }
}
