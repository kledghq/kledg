/**
 * The facts of the CFE the deadline calendar and the local taxes page read
 * from the premises the company records (lib/premises): the premises as the
 * CFE sees them (establishments by commune), the declarations 1447-C and
 * 1447-M they call for, the years whose acompte cannot be due on the
 * minimum base. One bounded query, scoped by company.
 */

import { prisma } from '@/lib/prisma'
import { calendarDayOf } from '@/lib/utils/date'
import { MAX_PREMISES } from '@/lib/premises/load-premises.service'
import type { Occupancy } from '@/lib/premises/law-missing'
import { areaByUseOf } from '@/lib/premises/schemas'
import { cfeDeclarationEventsBetween, type CfeDeclarationEvent, type CfePremises } from './establishments'
import { cfeInstalmentNotDueYears } from './cfe-check'

const day = (value: Date) => calendarDayOf(value) as string

/** The premises of the company, as the CFE reads them. */
export async function loadCfePremises(companyId: string): Promise<CfePremises[]> {
  const rows = await prisma.premises.findMany({
    where: { companyId },
    orderBy: [{ startOn: 'asc' }, { createdAt: 'asc' }],
    take: MAX_PREMISES,
    select: { id: true, label: true, street: true, postalCode: true, city: true, occupancy: true, startOn: true, endOn: true, surfaceM2: true, localId: true, areaByUse: true },
  })
  return rows.map((r) => ({ ...r, occupancy: r.occupancy as Occupancy, startOn: day(r.startOn), endOn: r.endOn ? day(r.endOn) : null, areaByUse: areaByUseOf(r.areaByUse) }))
}

export interface CfeDeadlineFacts {
  cfeDeclarations: CfeDeclarationEvent[]
  cfeInstalmentNotDueYears: number[]
}

/** Years covered around `today`: the deadline pages look a few years back and one ahead. */
const YEARS_BACK = 6
const YEARS_AHEAD = 2

/** The CFE facts of the calendar from the premises, the foundation, the turnover by calendar year and the exercices. */
export function cfeDeadlineFacts(input: {
  premises: CfePremises[]
  foundationYear: number | null
  salesCentsByYear: Record<number, number>
  exercices: Array<{ startDate: string; endDate: string }>
  today: string
}): CfeDeadlineFacts {
  const current = Number(input.today.slice(0, 4))
  const from = current - YEARS_BACK
  const to = current + YEARS_AHEAD
  return {
    cfeDeclarations: cfeDeclarationEventsBetween(input.premises, input.foundationYear, from, to),
    cfeInstalmentNotDueYears: cfeInstalmentNotDueYears({ premises: input.premises, foundationYear: input.foundationYear, salesCentsByYear: input.salesCentsByYear, exercices: input.exercices, from, to }),
  }
}
