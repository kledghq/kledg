/**
 * The vehicles a company does not hold but whose costs it bears: the car of
 * the président (or of an employee) reimbursed by mileage allowances (CIBS
 * art. L. 421-95, 2°). Pure, server side; the register
 * (vehicle-register.service.ts) applies it to its lines.
 *
 * - The taxes of the vehicle are those of art. L. 421-107 over the period
 *   during which its costs are reimbursable (BOI-AIS-MOB-10-30-10 § 120),
 *   multiplied by the percentage of art. L. 421-110 for the kilometres
 *   reimbursed in the year: 0 % up to 15 000 km, then 25, 50, 75 and 100 %
 *   beyond 45 000 km (@kledg/law `companyBorneVehicleShare`). The
 *   kilometres are those of the natural person, all the vehicles they used
 *   added up (BOI § 260 to 280).
 * - The cumulated taxes of these vehicles are then lowered by 15 000 € (art.
 *   L. 421-111, `companyBorneVehicleMinoration`), never below 0 and never on
 *   the taxes of the vehicles the company holds (BOI-AIS-MOB-10-30-20 § 30
 *   to 50). The de minimis ceiling the minoration counts against is not
 *   checked (vehiclesNotCovered); the split between the two taxes is
 *   law-missing.ts `companyBorneMinorationSplit`.
 */

import { companyBorneVehicleMinoration, companyBorneVehicleShare, type LawSource } from '@kledg/law'
import { companyBorneMinorationSplit } from './law-missing'
import { mulDivRound } from './rules'

/** The share of the taxes of a reimbursed vehicle for `yearlyKm` kilometres of its user in `year`; null when the law holds no rule that year (before 2022). */
export function reimbursedShare(year: number, yearlyKm: number): { percent: number; sources: LawSource[] } | null {
  const law = companyBorneVehicleShare({ asOf: `${year}-12-31`, yearlyKm })
  return law.applicable ? { percent: law.percent, sources: law.sources } : null
}

/** A tax of the year weighted by the share (cents, rounded half away from zero). */
export const weighted = (cents: number, percent: number) => mulDivRound(cents, percent, 100)

export interface ReimbursedMinoration {
  /** The cumulated taxes of the reimbursed vehicles, weighted, before the minoration. */
  cumulatedCents: number
  minorationCents: number
  /** What is due on them after it, split between the two taxes. */
  co2Cents: number
  pollutantsCents: number
  sources: LawSource[]
}

/** The minoration of art. L. 421-111 on the weighted taxes of the reimbursed vehicles of `year`; null when the law holds no rule that year. */
export function reimbursedMinoration(year: number, taxes: { co2Cents: number; pollutantsCents: number }): ReimbursedMinoration | null {
  const cumulatedCents = taxes.co2Cents + taxes.pollutantsCents
  const law = companyBorneVehicleMinoration({ asOf: `${year}-12-31`, cumulatedTaxesCents: cumulatedCents })
  if (!law.applicable) return null
  const reduction = cumulatedCents - law.dueCents
  const split = companyBorneMinorationSplit({ ...taxes, minorationCents: reduction })
  return { cumulatedCents, minorationCents: law.minorationCents, co2Cents: split.co2Cents, pollutantsCents: split.pollutantsCents, sources: law.sources }
}
