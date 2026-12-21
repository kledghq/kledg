/**
 * Corrects the registration facts of a transfer already inscribed in the
 * register of the movements of registered shares (GAPS 234): the case of
 * CGI art. 726, II and whether the company is a real-estate company (art.
 * 726, I, 2°). Those facts are not an inscription of the register (C. com.
 * R228-8): they only set the duty shareTransferDuty computes, the 2759 and
 * its deadline, so they change without a new movement. The other fields of
 * the movement stay as inscribed.
 */

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { lockCapitalTable } from '@/lib/companies/manage-shareholders.service'
import { shareTransferRegistration } from '@/lib/registration-duties/rules'
import { loadMovements } from './register-data'
import { holdingsAt, totalShares } from './share-ledger'
import { TransferRegistrationBodySchema, type TransferRegistrationBody } from './schemas'

export interface UpdatedTransferRegistration {
  id: string
  number: number
  /** The duty of the transfer with the new facts (shareTransferRegistration). */
  warnings: string[]
}

export async function updateTransferRegistration(companyId: string, movementId: string, input: TransferRegistrationBody): Promise<UpdatedTransferRegistration> {
  const body = TransferRegistrationBodySchema.parse(input)
  const result = await prisma.$transaction(async (tx) => {
    await lockCapitalTable(tx, companyId)
    const movements = await loadMovements(tx, companyId)
    const movement = movements.find((m) => m.id === movementId)
    if (!movement) throw new NotFoundError('Mouvement introuvable')
    if (movement.kind !== 'transfer') throw new ValidationError('Le cas d’enregistrement ne concerne qu’une cession.')
    await tx.shareMovement.update({ where: { id: movement.id }, data: { registrationFacts: body.registration ?? Prisma.DbNull } })
    const company = await tx.company.findUnique({ where: { id: companyId }, select: { legalType: true } })
    // The shares of the company just after the transfer, as when it was inscribed
    const total = totalShares(holdingsAt(movements.filter((m) => m.number <= movement.number)))
    const registration = shareTransferRegistration({
      date: movement.orderDate ?? movement.date,
      priceCents: movement.amountCents,
      legalType: company?.legalType ?? null,
      shares: movement.shares,
      totalShares: total,
      registration: body.registration,
    })
    return { id: movement.id, number: movement.number, warnings: [registration.message] }
  })
  await writeAuditLog('info', `Registration facts of share movement ${result.number} updated`, {
    action: 'UPDATE_SHARE_TRANSFER_REGISTRATION',
    companyId,
    metadata: { movementId: result.id, number: result.number, registration: body.registration },
  })
  return result
}
