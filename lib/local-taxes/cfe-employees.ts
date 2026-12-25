/**
 * The employees of the 1447-C-SD (cadre B1, renvoi 2; cadre B2, renvoi 6),
 * from the employment contracts of the payroll: those employed full time
 * all the calendar year count one each, the others the days of the year
 * they were under contract, times their working time share, over the days
 * of the year (`salariesDeLAnnee` of the Cfe1447c modules). The mandat social of the
 * président is not a contract of employment. Pure, client-safe.
 */

import * as Cfe1447c2025 from '@kledg/law/Cfe1447c_2025_declaration'
import * as Cfe1447c2026 from '@kledg/law/Cfe1447c_2026_declaration'
import { decimal, decimalOf, integer } from '@kledg/law/valeurs'
import { nearestHeldMillesime } from '@/lib/forms/millesime'
import { isoDateToUtc } from '@/lib/utils/date'

export interface ContractOfYear {
  /** yyyy-mm-dd. */
  startDate: string
  /** yyyy-mm-dd, null while it runs. */
  endDate: string | null
  /** Contractual working time over the legal one, 1 for full time. */
  workingTimeShare: number
}

const DAY_MS = 86_400_000
const daysFromTo = (from: string, to: string) => Math.round((isoDateToUtc(to).getTime() - isoDateToUtc(from).getTime()) / DAY_MS) + 1

/**
 * The employees of `year` for the 1447-C of the millésime `millesime` (the
 * nearest one @kledg/law holds), at two decimals as the box takes them;
 * null when @kledg/law holds no 1447-C.
 */
export function employeesOfYear1447(year: number, millesime: number, contracts: readonly ContractOfYear[]): number | null {
  const first = `${year}-01-01`
  const last = `${year}-12-31`
  const daysOfYear = daysFromTo(first, last)
  let fullYearFullTime = 0
  let otherWork = 0
  for (const c of contracts) {
    const from = c.startDate > first ? c.startDate : first
    const to = c.endDate !== null && c.endDate < last ? c.endDate : last
    if (from > to) continue
    const days = daysFromTo(from, to)
    if (days === daysOfYear && c.workingTimeShare >= 1) fullYearFullTime += 1
    else otherWork += days * Math.min(Math.max(c.workingTimeShare, 0), 1)
  }
  // LAW-IN-KLEDG: the millésimes of the 1447-C-SD held (2025 and 2026), each to its module
  const forms = { 2025: Cfe1447c2025.salariesDeLAnnee, 2026: Cfe1447c2026.salariesDeLAnnee } as const
  const held = nearestHeldMillesime(millesime, (m) => m in forms)
  if (!held) return null
  const r = forms[held.millesime as keyof typeof forms]({
    salariesATempsPleinTouteLAnneeIn: integer(fullYearFullTime, 'fullYearFullTime'),
    travailDesAutresSalariesIn: decimal(otherWork),
    dureeMoyenneAnnuelleDeTravailIn: decimal(daysOfYear),
  })
  return Math.round(decimalOf(r.salaries) * 100) / 100
}
