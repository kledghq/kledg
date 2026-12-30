/**
 * The transfers of a universality of goods recorded with the sale of a
 * fixed asset (FixedAsset.disposalUniversalityTransfer, recorded by
 * record-disposal.service.ts), read by `vatBusinessTransferOf` (lib/registration-duties/law.ts)
 * (CGI art. 257 bis until 2026; CIBS art. L211-107 and L211-108 from 2027):
 * whether the buyer continues the company. The deadline calendar takes the
 * last one as the day of the cessation when none is recorded (CGI art.
 * 287, 4, lib/deadlines/engine.ts).
 */

import { vatBusinessTransferOf } from '@/lib/registration-duties/law'
import { prisma } from '@/lib/prisma'
import { calendarDayOf } from '@/lib/utils/date'

export interface BusinessTransfer {
  day: string
  /** The beneficiary continues the transferor, its regularisations included (vatBusinessTransferOf); false on a day the law holds no rule for. */
  beneficiaryContinues: boolean
}

/** The days of the transfers, the last first; one per day. */
export async function loadBusinessTransfers(companyId: string): Promise<BusinessTransfer[]> {
  const rows = await prisma.fixedAsset.findMany({
    where: { companyId, disposalKind: 'sale', disposalUniversalityTransfer: true, disposalDate: { not: null } },
    select: { disposalDate: true, disposalBuyerLiableToVat: true },
    orderBy: { disposalDate: 'desc' },
    take: 50,
  })
  const byDay = new Map<string, BusinessTransfer>()
  for (const row of rows) {
    const day = calendarDayOf(row.disposalDate) as string
    if (byDay.has(day)) continue
    const law = vatBusinessTransferOf({ asOf: day, continuesActivity: true, sufficientForAutonomousActivity: true, betweenTaxablePersons: row.disposalBuyerLiableToVat !== false })
    byDay.set(day, { day, beneficiaryContinues: law !== null && law.noSupply && law.beneficiaryContinues })
  }
  return [...byDay.values()]
}
