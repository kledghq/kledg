/**
 * The premises of the company (docs/locaux-decloyer.md): records a premises
 * it occupies, changes it, removes it. Scoped by company; a premises of
 * another company is "introuvable". Nothing here touches the books.
 */

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { centsToDecimal } from '@/lib/utils/money'
import { isoDateToUtc } from '@/lib/utils/date'
import { PREMISES_SELECT, premisesOf, type PremisesRow } from './load-premises.service'
import { PremisesBodySchema, type PremisesBody } from './schemas'

const NOT_FOUND = 'Local introuvable'

function dataOf(body: PremisesBody) {
  return {
    label: body.label,
    street: body.street,
    postalCode: body.postalCode,
    city: body.city,
    occupancy: body.occupancy,
    lessorName: body.lessorName ?? null,
    localId: body.localId,
    surfaceM2: body.surfaceM2,
    areaByUse: body.areaByUse ?? Prisma.DbNull,
    startOn: isoDateToUtc(body.startOn),
    endOn: body.endOn ? isoDateToUtc(body.endOn) : null,
    annualRent: body.annualRentCents === null || body.annualRentCents === undefined ? null : centsToDecimal(body.annualRentCents),
    rentAccountCode: body.rentAccountCode,
    note: body.note ?? null,
    realEstate: body.realEstate ?? Prisma.DbNull,
  }
}

export async function createPremises(companyId: string, input: PremisesBody): Promise<PremisesRow> {
  const body = PremisesBodySchema.parse(input)
  const row = await prisma.premises.create({ data: { companyId, ...dataOf(body) }, select: PREMISES_SELECT })
  await writeAuditLog('info', 'Premises recorded', { action: 'CREATE_PREMISES', companyId, metadata: { premisesId: row.id, occupancy: row.occupancy } })
  return premisesOf(row)
}

export async function updatePremises(companyId: string, premisesId: string, input: PremisesBody): Promise<PremisesRow> {
  const body = PremisesBodySchema.parse(input)
  const existing = await prisma.premises.findFirst({ where: { id: premisesId, companyId }, select: { id: true } })
  if (!existing) throw new NotFoundError(NOT_FOUND)
  const row = await prisma.premises.update({ where: { id: existing.id }, data: dataOf(body), select: PREMISES_SELECT })
  await writeAuditLog('info', 'Premises updated', { action: 'UPDATE_PREMISES', companyId, metadata: { premisesId: row.id, occupancy: row.occupancy } })
  return premisesOf(row)
}

export async function deletePremises(companyId: string, premisesId: string): Promise<void> {
  const { count } = await prisma.premises.deleteMany({ where: { id: premisesId, companyId } })
  if (count === 0) throw new NotFoundError(NOT_FOUND)
  await writeAuditLog('info', 'Premises deleted', { action: 'DELETE_PREMISES', companyId, metadata: { premisesId } })
}
