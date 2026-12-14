/**
 * The statement of the passenger cars of an exercice (CGI art. 54 bis;
 * vehicle-allocation-statement.ts): the view the Véhicules de tourisme page
 * and the MCP tool read (GET .../corporate-tax/vehicles/allocation-statement),
 * and its export as a PDF (lib/pdf/templates/vehicle-allocation-statement-pdf.tsx)
 * or a CSV (GET .../allocation-statement/export). Every query is scoped by
 * the company. Kledg never files it: it is attached to the return of results.
 */

import { renderToStream } from '@react-pdf/renderer'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { VehicleAllocationStatementPDF } from '@/lib/pdf/templates/vehicle-allocation-statement-pdf'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf } from '@/lib/utils/date'
import { depreciatedVehiclesOf } from './load-corporate-tax.service'
import { vehicleAllocationStatement, vehicleAllocationStatementCsv, type AllocationStatement } from './vehicle-allocation-statement'
import { loadVehicles } from './vehicle-register.service'

const MAX_FISCAL_YEARS = 100
const day = (value: Date) => calendarDayOf(value) as string

const fiscalYearId = z.string().trim().min(1, 'Exercice inconnu').max(64, 'Exercice inconnu')

export const AllocationStatementQuerySchema = z.object({ fiscalYearId: fiscalYearId.optional() })
export type AllocationStatementQuery = z.infer<typeof AllocationStatementQuerySchema>

export const AllocationStatementExportQuerySchema = z.object({
  fiscalYearId: z.string({ error: 'Indiquez l’exercice (fiscalYearId)' }).trim().min(1, 'Indiquez l’exercice (fiscalYearId)').max(64, 'Exercice inconnu'),
  format: z.enum(['pdf', 'csv'], { error: 'Format inconnu : pdf ou csv' }).default('pdf'),
})
export type AllocationStatementExportQuery = z.infer<typeof AllocationStatementExportQuerySchema>

export interface AllocationStatementView {
  fiscalYears: Array<{ id: string; year: number; startDate: string; endDate: string }>
  /** The statement of the exercice asked, else of the last one closed by today, else of the latest; null without a fiscal year. */
  statement: AllocationStatement | null
}

/** The statement of one exercice of the company (404 for a fiscal year of another company). */
export async function loadVehicleAllocationStatement(companyId: string, fiscalYearId: string): Promise<AllocationStatement> {
  const fy = await prisma.fiscalYear.findFirst({ where: { id: fiscalYearId, companyId }, select: { id: true, year: true, startDate: true, endDate: true } })
  if (!fy) throw new NotFoundError('Exercice introuvable')
  const fiscalYear = { id: fy.id, year: fy.year, startDate: day(fy.startDate), endDate: day(fy.endDate) }
  const vehicles = await loadVehicles(companyId)
  const depreciated = await depreciatedVehiclesOf(companyId, fiscalYear, vehicles)
  return vehicleAllocationStatement({ fiscalYear, vehicles, depreciated })
}

/** GET .../corporate-tax/vehicles/allocation-statement: the exercices and the statement of one. */
export async function loadVehicleAllocationStatementView(companyId: string, query: AllocationStatementQuery, options: { now?: Date } = {}): Promise<AllocationStatementView> {
  const rows = await prisma.fiscalYear.findMany({ where: { companyId }, orderBy: { startDate: 'desc' }, take: MAX_FISCAL_YEARS, select: { id: true, year: true, startDate: true, endDate: true } })
  const fiscalYears = rows.map((fy) => ({ id: fy.id, year: fy.year, startDate: day(fy.startDate), endDate: day(fy.endDate) }))
  const today = todayParis(options.now)
  const chosen = query.fiscalYearId ? fiscalYears.find((fy) => fy.id === query.fiscalYearId) : (fiscalYears.find((fy) => fy.endDate < today) ?? fiscalYears[0])
  if (query.fiscalYearId && !chosen) throw new NotFoundError('Exercice introuvable')
  return { fiscalYears, statement: chosen ? await loadVehicleAllocationStatement(companyId, chosen.id) : null }
}

async function renderPdf(document: Parameters<typeof renderToStream>[0]): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of await renderToStream(document)) {
    chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)))
  }
  return Buffer.concat(chunks)
}

export async function exportVehicleAllocationStatement(companyId: string, query: AllocationStatementExportQuery, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const [statement, company] = await Promise.all([loadVehicleAllocationStatement(companyId, query.fiscalYearId), prisma.company.findUnique({ where: { id: companyId }, select: { name: true, siren: true } })])
  if (!company) throw new NotFoundError('Société non trouvée')
  const base = `Etat_vehicules_54bis_${statement.fiscalYear.year}_${fileNamePart(company.name)}`
  if (query.format === 'csv') return { content: `﻿${vehicleAllocationStatementCsv(statement)}`, fileName: `${base}.csv`, contentType: 'text/csv; charset=utf-8' }
  return {
    content: await renderPdf(<VehicleAllocationStatementPDF statement={statement} company={company} generatedOn={todayParis(options.now)} />),
    fileName: `${base}.pdf`,
    contentType: PDF_CONTENT_TYPE,
  }
}
