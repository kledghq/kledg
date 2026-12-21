/**
 * What the employer enters for the taxe sur les salaires of a year
 * (payroll_tax_years): the annual base of each employee, the association
 * abattement, a rapport entered, the tax of the year before. Replaced as a
 * whole; the computation is then written with it (liability, frequency,
 * amount) for the deadline calendar, which reads no books. Kledg never
 * files nor pays.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { buildPayrollTax, computedOf } from './load-payroll-tax.service'
import { PayrollTaxDataSchema, type PayrollTaxComputed } from './schemas'

export const SavePayrollTaxBodySchema = z.object({
  year: z.number({ error: 'L’année est requise' }).int('Année invalide').min(2000, 'Année invalide').max(2100, 'Année invalide'),
  data: PayrollTaxDataSchema,
})
export type SavePayrollTaxBody = z.input<typeof SavePayrollTaxBodySchema>

export async function savePayrollTax(companyId: string, input: SavePayrollTaxBody, options: { userId?: string; now?: Date } = {}): Promise<{ year: number; computed: PayrollTaxComputed }> {
  const body = SavePayrollTaxBodySchema.parse(input)
  if (new Set(body.data.employees.map((e) => e.id)).size !== body.data.employees.length) throw new ValidationError('Deux salariés ont le même identifiant.')
  if (new Set(body.data.sectors.map((x) => x.id)).size !== body.data.sectors.length) throw new ValidationError('Deux secteurs ont le même identifiant.')
  const sectorIds = new Set(body.data.sectors.map((x) => x.id))
  const unknownSector = body.data.employees.find((e) => e.sectorId !== null && !sectorIds.has(e.sectorId))
  if (unknownSector) throw new ValidationError(`${unknownSector.label}\u00a0: secteur inconnu.`)
  const outOfYear = body.data.employees.find((e) => e.exemptions.some((x) => x.month !== null && x.month.slice(0, 4) !== String(body.year)))
  if (outOfYear) throw new ValidationError(`${outOfYear.label}\u00a0: le mois d’une exonération n’est pas dans l’année ${body.year}.`)
  const where = { companyId_year: { companyId, year: body.year } }
  // The calendar reads the computation of the saved data (liability, frequency from the year before):
  // computed from the body first, then data and computation written together in one statement, so a
  // concurrent save or a failure never leaves inputs with the computation of other inputs, or none.
  const { view, core } = await buildPayrollTax(companyId, { year: body.year }, { now: options.now, data: body.data })
  const computed = computedOf(core, view.frequency, body.data.event && body.data.event.date.slice(0, 4) === String(body.year) ? body.data.event : null, body.data.association)
  const stored = { ...body.data, computed }
  await prisma.payrollTaxYear.upsert({ where, create: { companyId, year: body.year, data: stored, createdById: options.userId ?? null }, update: { data: stored } })
  await writeAuditLog('info', `Payroll tax of ${body.year} saved`, {
    action: 'SAVE_PAYROLL_TAX',
    companyId,
    metadata: { year: body.year, employees: body.data.employees.length, dueCents: computed.dueCents },
  })
  return { year: body.year, computed }
}
