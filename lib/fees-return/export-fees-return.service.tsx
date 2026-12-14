/**
 * The declaration of fees (DAS2) of a year as a PDF worksheet
 * (lib/pdf/templates/fees-return-pdf.tsx) or as a CSV with one row per
 * beneficiary declared and the fields of the online form (identity,
 * profession, address, one column per category), to copy into the
 * professional space of impots.gouv.fr. Kledg never files it. The file of
 * the TD/bilatéral procedure (DGFiP specifications) is not produced: its
 * record layout is not in Kledg.
 */

import { renderToStream } from '@react-pdf/renderer'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { FeesReturnPDF } from '@/lib/pdf/templates/fees-return-pdf'
import { buildCsv } from '@/lib/reports/csv-safe'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { centsToFecAmount } from '@/lib/utils/money'
import { addressText, loadFeesReturn, type FeesReturnView } from './load-fees-return.service'
import type { FeesReturnExportQuery } from './schemas'

async function renderPdf(document: Parameters<typeof renderToStream>[0]): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of await renderToStream(document)) {
    chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)))
  }
  return Buffer.concat(chunks)
}

/** One row per beneficiary declared: identity, then one amount per category (decimal comma), then the total. */
export function feesReturnCsv(view: FeesReturnView): string {
  const header = ['Compte auxiliaire', 'Nom ou raison sociale', 'SIRET', 'SIREN', 'Profession ou qualité', 'Adresse', ...view.natures.map((n) => n.label), 'Total']
  const rows = view.beneficiaries
    .filter((b) => b.declared)
    .map((b) => [b.auxiliary, b.name, b.tiers?.siret ?? '', b.tiers?.siren ?? '', b.tiers?.profession ?? '', b.tiers?.address ?? '', ...view.natures.map((n) => centsToFecAmount(b.amounts[n.nature])), centsToFecAmount(b.totalCents)])
  return buildCsv([header, ...rows])
}

export async function exportFeesReturn(companyId: string, query: FeesReturnExportQuery, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const [view, company] = await Promise.all([
    loadFeesReturn(companyId, { year: query.year, now: options.now }),
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true, siren: true, address: { select: { street: true, street2: true, postalCode: true, city: true, country: true } } } }),
  ])
  if (!company) throw new NotFoundError('Société non trouvée')
  const base = `DAS2_${query.year}_${fileNamePart(company.name)}`
  if (query.format === 'csv') return { content: `﻿${feesReturnCsv(view)}`, fileName: `${base}.csv`, contentType: 'text/csv; charset=utf-8' }
  const generatedOn = calendarDayOf(todayUtc(options.now)) as string
  return {
    content: await renderPdf(<FeesReturnPDF view={view} company={{ name: company.name, siren: company.siren, address: addressText(company.address) }} generatedOn={generatedOn} />),
    fileName: `${base}.pdf`,
    contentType: PDF_CONTENT_TYPE,
  }
}
