/**
 * The 2494-SD of a quarter as a PDF worksheet
 * (lib/pdf/templates/form-2494-pdf.tsx) or a CSV with one row per line of
 * pages 3 and 4 (beneficiary, reference, day, the columns of the form), to
 * copy onto the form. Kledg never files it nor pays the withholdings.
 */

import { renderToStream } from '@react-pdf/renderer'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { Form2494PDF } from '@/lib/pdf/templates/form-2494-pdf'
import { buildCsv } from '@/lib/reports/csv-safe'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { centsToFecAmount } from '@/lib/utils/money'
import { loadForm2494, type Form2494View } from './form-2494.service'
import type { Form2494ExportQuery } from './form-2494-schemas'

async function renderPdf(document: Parameters<typeof renderToStream>[0]): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of await renderToStream(document)) chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)))
  return Buffer.concat(chunks)
}

/** One row per line of pages 3 and 4, in the columns of the form (Ras2494_2026_declaration.declaration of @kledg/law), then the totals of page 1. */
export function form2494Csv(view: Form2494View): string {
  const f = view.form
  const header = ['Page', 'Bénéficiaire', 'Référence', 'Date', 'Colonne 3', 'Colonne 4', 'Colonne 5 (taux)', 'Colonne 6', 'Colonne 7', 'Colonne 8', 'Colonne 9', 'Colonne 10', 'Colonne 11']
  if (!f) return buildCsv([header])
  const page3 = view.rows.filter((r) => r.page === 3)
  const page4 = view.rows.filter((r) => r.page === 4)
  const rows = [
    ...f.page3.map((l, i) => ['3', page3[i]?.beneficiary ?? '', page3[i]?.reference ?? '', page3[i]?.day ?? '', centsToFecAmount(l.column3Cents), centsToFecAmount(l.column4Cents), '', centsToFecAmount(l.column6Cents), centsToFecAmount(l.column7Cents), centsToFecAmount(l.column8Cents), centsToFecAmount(l.column9Cents), centsToFecAmount(l.column10Cents), centsToFecAmount(l.column11Cents)]),
    ...f.page4.map((l, i) => ['4', page4[i]?.beneficiary ?? '', page4[i]?.reference ?? '', page4[i]?.day ?? '', centsToFecAmount(l.column3Cents), centsToFecAmount(l.column4Cents), String(l.column5Percent).replace('.', ','), centsToFecAmount(l.column6Cents), centsToFecAmount(l.column7Cents), '', '', '', '']),
    ['1', 'Salaires, pensions et rentes viagères', '', '', '', '', '', '', '', '', '', '', centsToFecAmount(f.salariesCents)],
    ['1', 'Prestations artistiques ou sportives', '', '', '', '', '', centsToFecAmount(f.artisticOrSportsCents), '', '', '', '', ''],
    ['1', 'Autres revenus', '', '', '', '', '', '', centsToFecAmount(f.otherIncomeCents), '', '', '', ''],
    ['1', `Total à payer au plus tard le ${f.dueDate}`, '', '', centsToFecAmount(f.totalCents), '', '', '', '', '', '', '', ''],
  ]
  return buildCsv([header, ...rows])
}

export async function exportForm2494(companyId: string, query: Form2494ExportQuery, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const [view, company] = await Promise.all([loadForm2494(companyId, { quarter: query.quarter }), prisma.company.findUnique({ where: { id: companyId }, select: { name: true, siren: true } })])
  if (!company) throw new NotFoundError('Société non trouvée')
  const base = `2494-SD_${query.quarter}_${fileNamePart(company.name)}`
  if (query.format === 'csv') return { content: `\uFEFF${form2494Csv(view)}`, fileName: `${base}.csv`, contentType: 'text/csv; charset=utf-8' }
  const generatedOn = calendarDayOf(todayUtc(options.now)) as string
  return { content: await renderPdf(<Form2494PDF view={view} company={company} generatedOn={generatedOn} />), fileName: `${base}.pdf`, contentType: PDF_CONTENT_TYPE }
}
