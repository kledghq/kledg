/**
 * The yearly statement of the vehicles (état récapitulatif, CIBS art.
 * L. 421-164) of a calendar year as a PDF (lib/pdf/templates/vehicle-
 * statement-pdf.tsx) or a CSV with one row per vehicle
 * (vehicle-statement.ts). Kledg never sends it.
 */

import { renderToStream } from '@react-pdf/renderer'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { VehicleStatementPDF } from '@/lib/pdf/templates/vehicle-statement-pdf'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf, todayUtc } from '@/lib/utils/date'
import { loadVehicleTaxYear } from './vehicle-register.service'
import { vehicleStatement, vehicleStatementCsv } from './vehicle-statement'

export const VehicleStatementQuerySchema = z.object({
  year: z.coerce.number({ error: 'Indiquez l’année (year)' }).int('Année invalide').min(2022, 'Année invalide : les taxes datent de 2022').max(2100, 'Année invalide'),
  format: z.enum(['pdf', 'csv'], { error: 'Format inconnu : pdf ou csv' }).default('pdf'),
})
export type VehicleStatementQuery = z.infer<typeof VehicleStatementQuerySchema>

async function renderPdf(document: Parameters<typeof renderToStream>[0]): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of await renderToStream(document)) {
    chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)))
  }
  return Buffer.concat(chunks)
}

export async function exportVehicleStatement(companyId: string, query: VehicleStatementQuery, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const [loaded, company] = await Promise.all([loadVehicleTaxYear(companyId, query.year), prisma.company.findUnique({ where: { id: companyId }, select: { name: true, siren: true } })])
  if (!company) throw new NotFoundError('Société non trouvée')
  if (!loaded) throw new NotFoundError(`Aucun véhicule du registre n’a été utilisé en ${query.year}.`)
  const statement = vehicleStatement(loaded.vehicles, loaded.taxes)
  const base = `Vehicules_${query.year}_${fileNamePart(company.name)}`
  if (query.format === 'csv') return { content: `﻿${vehicleStatementCsv(statement)}`, fileName: `${base}.csv`, contentType: 'text/csv; charset=utf-8' }
  const generatedOn = calendarDayOf(todayUtc(options.now)) as string
  return {
    content: await renderPdf(<VehicleStatementPDF statement={statement} company={company} generatedOn={generatedOn} />),
    fileName: `${base}.pdf`,
    contentType: PDF_CONTENT_TYPE,
  }
}
