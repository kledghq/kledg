/**
 * What the user records about the beneficial owners (lib/registers,
 * docs/registres.md): the dated controls the share register cannot tell
 * (CMF R561-1: votes, indirect holdings, control by other means, the legal
 * representative), replaced as a whole, and the declaration filed at the
 * registry for a change of the beneficial owners (CMF L561-46, R561-55),
 * with what it declared frozen. Kledg never files: the user does, through
 * the guichet unique.
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { writeAuditLog } from '@/lib/audit'
import { formatIsoDateFr, isoDateToUtc } from '@/lib/utils/date'
import { loadRegisterData, ownerPeriods } from './register-data'
import { ControlsBodySchema, DeclarationBodySchema, type ControlsBody, type DeclarationBody } from './schemas'

export async function saveBeneficialOwnerControls(companyId: string, input: ControlsBody, options: { userId?: string | null } = {}): Promise<{ count: number }> {
  const body = ControlsBodySchema.parse(input)
  const personIds = [...new Set(body.controls.flatMap((c) => (c.personId ? [c.personId] : [])))]
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:beneficial-owners:${companyId}`}))`
    if (personIds.length > 0) {
      const owned = await tx.person.count({ where: { id: { in: personIds }, companyId } })
      if (owned !== personIds.length) throw new NotFoundError('Personne introuvable parmi celles de la société')
    }
    await tx.beneficialOwnerControl.deleteMany({ where: { companyId } })
    if (body.controls.length > 0) {
      await tx.beneficialOwnerControl.createMany({
        data: body.controls.map((c) => ({
          companyId,
          personId: c.personId,
          name: c.name,
          criterion: c.criterion,
          percentBp: c.percentBp,
          description: c.description,
          nationality: c.nationality,
          startedOn: isoDateToUtc(c.startedOn),
          endedOn: c.endedOn ? isoDateToUtc(c.endedOn) : null,
          createdById: options.userId ?? null,
        })),
      })
    }
  })
  await writeAuditLog('info', `Beneficial owner controls saved (${body.controls.length})`, { action: 'SAVE_BENEFICIAL_OWNER_CONTROLS', companyId, metadata: { count: body.controls.length } })
  return { count: body.controls.length }
}

/**
 * Records (or with declaredOn null, removes the record of) the declaration
 * of a change of the beneficial owners: `effectiveOn` is the first day of a
 * period of the history; what is declared is that period's owners, frozen.
 */
export async function recordBeneficialOwnerDeclaration(companyId: string, input: DeclarationBody, options: { userId?: string | null; now?: Date } = {}): Promise<{ effectiveOn: string; declaredOn: string | null }> {
  const body = DeclarationBodySchema.parse(input)
  const today = todayParis(options.now)
  if (body.declaredOn === null) {
    const { count } = await prisma.beneficialOwnerDeclaration.deleteMany({ where: { companyId, effectiveOn: isoDateToUtc(body.effectiveOn) } })
    if (count === 0) throw new NotFoundError('Aucune déclaration enregistrée pour ce changement')
  } else {
    if (body.declaredOn > today) throw new ValidationError('La date de dépôt ne peut pas être dans le futur : indiquez-la une fois la déclaration faite.')
    const data = await loadRegisterData(prisma, companyId, today)
    const period = ownerPeriods(data, today).find((p) => p.effectiveOn === body.effectiveOn)
    if (!period) throw new NotFoundError(`Aucun changement des bénéficiaires effectifs au ${formatIsoDateFr(body.effectiveOn)}`)
    const owners = period.owners as unknown as Prisma.InputJsonValue
    await prisma.beneficialOwnerDeclaration.upsert({
      where: { companyId_effectiveOn: { companyId, effectiveOn: isoDateToUtc(body.effectiveOn) } },
      create: { companyId, effectiveOn: isoDateToUtc(body.effectiveOn), declaredOn: isoDateToUtc(body.declaredOn), owners, note: body.note, createdById: options.userId ?? null },
      update: { declaredOn: isoDateToUtc(body.declaredOn), owners, note: body.note },
    })
  }
  await writeAuditLog('info', `Beneficial owner declaration ${body.declaredOn ? 'recorded' : 'removed'} (${body.effectiveOn})`, { action: 'RECORD_BENEFICIAL_OWNER_DECLARATION', companyId, metadata: { effectiveOn: body.effectiveOn, declaredOn: body.declaredOn } })
  return { effectiveOn: body.effectiveOn, declaredOn: body.declaredOn }
}
