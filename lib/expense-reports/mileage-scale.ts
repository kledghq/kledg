/**
 * Mileage allowances (indemnités kilométriques) by the official scale.
 * The line editor and the server share this module; the scale is
 * `mileageAllowance` of @kledg/law (named import, tree-shaken).
 *
 * The scale ("barème forfaitaire" of CGI art. 83, 3°) is CGI annexe IV,
 * art. 6 B, set by a yearly arrêté that amends the article; the scale of
 * the income of a year is the one in force on 31 December of the next
 * year (@kledg/law holds it from the income of 2012). An allowance paid by
 * the employer within the scale is presumed to be used as intended and is
 * not subject to contributions (URSSAF, Indemnités kilométriques; arrêté
 * du 4 septembre 2025 on professional expenses, JORFTEXT000052198430).
 * Electric vehicles: the amount is increased by 20 % (art. 6 B, II), which
 * the law adds.
 *
 * The bands are annual: the distance d of the formulas is the distance of
 * the year with that vehicle. A trip is paid the difference between the
 * yearly amounts of the law at the cumulative distance after it and before
 * it, so the trips of a year always sum to the amount of the year's
 * distance, whatever their order.
 */

import { mileageAllowance as lawMileageAllowance, type MileageVehicle } from '@kledg/law'

export type VehicleType = 'CAR' | 'MOTORCYCLE' | 'MOPED'

export const VEHICLE_LABELS: Record<VehicleType, string> = {
  CAR: 'Voiture',
  MOTORCYCLE: 'Moto (plus de 50 cm³)',
  MOPED: 'Cyclomoteur (50 cm³ au plus)',
}

const LAW_VEHICLE: Record<VehicleType, MileageVehicle> = { CAR: 'car', MOTORCYCLE: 'motorcycle', MOPED: 'moped' }

// LAW-MISSING: names of the power columns of the scale (the law takes the fiscal power and returns no column), CGI annexe IV, art. 6 B, I
/** Label of the power column of the scale a vehicle falls in, shown on the line. */
export function powerClassLabel(vehicle: VehicleType, fiscalPower: number): string {
  if (vehicle === 'MOPED') return 'Toutes puissances'
  if (vehicle === 'MOTORCYCLE') return fiscalPower <= 2 ? '1 ou 2 CV' : fiscalPower <= 5 ? '3, 4 ou 5 CV' : 'Plus de 5 CV'
  return fiscalPower <= 3 ? '3 CV et moins' : fiscalPower >= 7 ? '7 CV et plus' : `${fiscalPower} CV`
}

export interface MileageScaleRef {
  year: number
  /** The article and version the law applied. */
  source: string
}

/** Amount of the scale for a year's distance with the vehicle, electric increase included, in cents; null when the law holds no scale for the year. */
export function annualAllowanceCents(input: { year: number; vehicle: VehicleType; fiscalPower: number; electric: boolean; distanceKm: number }): { cents: number; source: string } | null {
  const law = lawMileageAllowance({ year: input.year, vehicle: LAW_VEHICLE[input.vehicle], fiscalPower: input.fiscalPower, distanceKm: input.distanceKm, electric: input.electric })
  if (!law.applicable) return null
  return { cents: law.amountCents, source: law.sources.map((s) => s.label).join(', ') }
}

export interface MileageInput {
  year: number
  vehicle: VehicleType
  fiscalPower: number
  electric: boolean
  distanceKm: number
  /** Distance already counted in the year with this vehicle, before this trip. */
  priorDistanceKm: number
}

export type MileageResult =
  | { ok: true; amountCents: number; scale: MileageScaleRef; powerClass: string; annualAfterCents: number }
  | { ok: false; error: string }

/** The allowance of one trip: scale(prior + distance) minus scale(prior), in cents. */
export function mileageAllowance(input: MileageInput): MileageResult {
  if (!Number.isInteger(input.distanceKm) || input.distanceKm <= 0) return { ok: false, error: 'La distance est un nombre entier de kilomètres, supérieur à zéro.' }
  if (!Number.isInteger(input.priorDistanceKm) || input.priorDistanceKm < 0) return { ok: false, error: 'Kilométrage antérieur invalide.' }
  if (input.vehicle !== 'MOPED' && (!Number.isInteger(input.fiscalPower) || input.fiscalPower < 1 || input.fiscalPower > 99)) {
    return { ok: false, error: 'Indiquez la puissance fiscale du véhicule (en CV, sur la carte grise).' }
  }
  if (!Number.isSafeInteger(input.year) || input.year < 1 || input.year > 9998) return { ok: false, error: `Année invalide : ${input.year}.` }
  const common = { year: input.year, vehicle: input.vehicle, fiscalPower: input.vehicle === 'MOPED' ? 0 : input.fiscalPower, electric: input.electric }
  const before = annualAllowanceCents({ ...common, distanceKm: input.priorDistanceKm })
  const after = annualAllowanceCents({ ...common, distanceKm: input.priorDistanceKm + input.distanceKm })
  if (!before || !after) return { ok: false, error: `Kledg ne connaît pas le barème kilométrique ${input.year} (CGI, annexe IV, art. 6 B).` }
  return {
    ok: true,
    amountCents: after.cents - before.cents,
    scale: { year: input.year, source: after.source },
    powerClass: powerClassLabel(input.vehicle, input.fiscalPower),
    annualAfterCents: after.cents,
  }
}
