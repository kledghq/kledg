/**
 * What the user enters for a beneficiary of the declaration of fees
 * (docs/das2.md): its profession or quality, which the declaration names
 * (BOI-BIC-DECLA-30-70-20 § 380) and the tiers record lacks, and whether it
 * is left out (sums the doctrine excuses, a supplier that is not paid fees,
 * with a note saying why). One row per tiers, upserted: the same body twice
 * leaves the same row. Fields left out of the body keep their value.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { writeAuditLog } from '@/lib/audit'
import { FeesBeneficiaryBodySchema, type FeesBeneficiaryBody } from './schemas'

export interface SavedFeesBeneficiary {
  tiersId: string
  profession: string | null
  excluded: boolean
  note: string | null
}

export async function saveFeesBeneficiary(companyId: string, tiersId: string, input: FeesBeneficiaryBody): Promise<SavedFeesBeneficiary> {
  const body = FeesBeneficiaryBodySchema.parse(input)
  const tiers = await prisma.tiers.findFirst({ where: { id: tiersId, companyId }, select: { id: true } })
  if (!tiers) throw new NotFoundError('Tiers introuvable')
  const data = {
    ...(body.profession !== undefined ? { profession: body.profession } : {}),
    ...(body.excluded !== undefined ? { excluded: body.excluded } : {}),
    ...(body.note !== undefined ? { note: body.note } : {}),
  }
  const row = await prisma.feesReturnBeneficiary.upsert({
    where: { companyId_tiersId: { companyId, tiersId: tiers.id } },
    create: { companyId, tiersId: tiers.id, ...data },
    update: data,
    select: { tiersId: true, profession: true, excluded: true, note: true },
  })
  await writeAuditLog('info', 'Fees return beneficiary saved', {
    action: 'SAVE_FEES_RETURN_BENEFICIARY',
    companyId,
    metadata: { tiersId: tiers.id, excluded: row.excluded, profession: row.profession !== null },
  })
  return row
}
