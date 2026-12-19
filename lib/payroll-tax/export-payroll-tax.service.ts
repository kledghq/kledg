/**
 * Exports the data of the 2502 of a year (payroll-tax-document.ts) as a PDF to print or a CSV to copy. Kledg
 * files nothing. Every query is scoped by the company.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { renderDocumentPdf } from '@/lib/approval/documents/render'
import { loadPayrollTax } from './load-payroll-tax.service'
import { payrollTaxCsv, payrollTaxDocument } from './payroll-tax-document'

export const PayrollTaxExportQuerySchema = z.object({
  year: z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2000, 'Année invalide').max(2100, 'Année invalide').optional(),
  format: z.enum(['pdf', 'csv'], { error: 'Format attendu : pdf ou csv' }).optional().default('pdf'),
})
export type PayrollTaxExportQuery = z.infer<typeof PayrollTaxExportQuerySchema>

export async function exportPayrollTax(companyId: string, query: PayrollTaxExportQuery): Promise<GeneratedFile> {
  const [view, company] = await Promise.all([
    loadPayrollTax(companyId, query.year === undefined ? {} : { year: query.year }),
    prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { name: true, siren: true } }),
  ])
  const doc = payrollTaxDocument(view, company)
  if (query.format === 'csv') return { content: `\ufeff${payrollTaxCsv(view)}`, fileName: `${doc.fileName}.csv`, contentType: 'text/csv; charset=utf-8' }
  return { content: await renderDocumentPdf(doc), fileName: `${doc.fileName}.pdf`, contentType: PDF_CONTENT_TYPE }
}
