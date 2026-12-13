/**
 * Saves what the books do not say for the relevé des frais généraux of an
 * exercice (docs/frais-generaux.md): the vehicles and property used
 * outside the premises (3°), and the amounts that replace those of the
 * accounts for the travel, gifts and reception costs. One row per exercice,
 * replaced as a whole (upsert on its unique fiscal year): two saves of the
 * same body leave the same row. Nothing is booked.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import type { GeneralExpensesInputs } from './rules'
import { GeneralExpensesBodySchema, type GeneralExpensesBody } from './schemas'

export async function saveGeneralExpensesInputs(companyId: string, input: GeneralExpensesBody, options: { userId?: string | null } = {}): Promise<{ fiscalYearId: string; inputs: GeneralExpensesInputs }> {
  const { fiscalYearId, ...inputs } = GeneralExpensesBodySchema.parse(input)
  const fy = await prisma.fiscalYear.findFirst({ where: { id: fiscalYearId, companyId }, select: { id: true, year: true } })
  if (!fy) throw new NotFoundError('Exercice fiscal introuvable')
  await prisma.generalExpensesStatement.upsert({
    where: { fiscalYearId: fy.id },
    create: { companyId, fiscalYearId: fy.id, inputs, updatedById: options.userId ?? null },
    update: { inputs, updatedById: options.userId ?? null },
    select: { id: true },
  })
  await writeAuditLog('info', `General expenses statement inputs saved (${fy.year})`, {
    action: 'SAVE_GENERAL_EXPENSES_INPUTS',
    companyId,
    metadata: { fiscalYearId: fy.id, entered: Object.entries(inputs).filter(([k, v]) => k !== 'note' && v !== null).map(([k]) => k) },
  })
  return { fiscalYearId: fy.id, inputs }
}
