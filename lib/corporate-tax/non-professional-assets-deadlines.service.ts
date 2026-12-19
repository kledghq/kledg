/**
 * The payment of the taxe sur les actifs non professionnels (CGI art. 235
 * ter C) of each exercice whose base is typed on the IS page
 * (non-professional-assets.ts nonProfessionalAssetsDeadline): one query on
 * corporate_tax_returns (lib/deadlines/load-deadlines.service.ts calls it).
 */

import { prisma } from '@/lib/prisma'
import { calendarDayOf } from '@/lib/utils/date'
import { nonProfessionalAssetsDeadline, parseNonProfessionalAssetsFacts, type NonProfessionalAssetsDeadline } from './non-professional-assets'

/** Exercices read at most. */
const MAX_RETURNS = 50

export async function loadNonProfessionalAssetsDeadlines(companyId: string): Promise<NonProfessionalAssetsDeadline[]> {
  const returns = await prisma.corporateTaxReturn.findMany({
    where: { companyId, NOT: { nonProfessionalAssets: { equals: {} } } },
    take: MAX_RETURNS,
    select: { nonProfessionalAssets: true, fiscalYear: { select: { endDate: true } } },
  })
  return returns.flatMap((r) => {
    const deadline = nonProfessionalAssetsDeadline(calendarDayOf(r.fiscalYear.endDate) as string, parseNonProfessionalAssetsFacts(r.nonProfessionalAssets))
    return deadline ? [deadline] : []
  })
}
