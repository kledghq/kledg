/**
 * Mileage allowances (indemnités kilométriques) by the official scale.
 * The line editor and the server share this module; the scale is
 * `Cgian4_6_b.fraisKilometriques` of @kledg/law.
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

import * as Cgian4_6_b from '@kledg/law/Cgian4_6_b'
import { UNIT, cents, date, decimal, integer, textInForce } from '@kledg/law/valeurs'
import { textSource } from '@/lib/law/text-source'

export type VehicleType = 'CAR' | 'MOTORCYCLE' | 'MOPED'

export const VEHICLE_LABELS: Record<VehicleType, string> = {
  CAR: 'Voiture',
  MOTORCYCLE: 'Moto (plus de 50 cm³)',
  MOPED: 'Cyclomoteur (50 cm³ au plus)',
}

const LAW_VEHICLE: Record<VehicleType, keyof typeof Cgian4_6_b.Categorie> = { CAR: 'Automobile', MOTORCYCLE: 'Motocyclette', MOPED: 'Cyclomoteur' }

/** The headings of the power columns of the scale (CGI ann. IV art. 6 B), null for the one row of a moped. */
const POWER_LABELS: Record<Cgian4_6_b.Puissance['tag'], string | null> = {
  TroisCVEtMoins: '3 CV et moins',
  QuatreCV: '4 CV',
  CinqCV: '5 CV',
  SixCV: '6 CV',
  SeptCVEtPlus: '7 CV et plus',
  UnOuDeuxCV: '1 ou 2 CV',
  TroisQuatreOuCinqCV: '3, 4 ou 5 CV',
  PlusDeCinqCV: 'plus de 5 CV',
  ToutesPuissances: null,
}

/** Label of the power column of the scale, shown on the line: the heading of the row of @kledg/law (`puissanceDeLaLigne`), "Toutes puissances" for the one row of a moped. */
function powerClassOf(powerLabel: string | null): string {
  return powerLabel === null ? 'Toutes puissances' : powerLabel.charAt(0).toUpperCase() + powerLabel.slice(1)
}

export interface MileageScaleRef {
  year: number
  /** The article and version the law applied. */
  source: string
}

/** Amount of the scale for a year's distance with the vehicle, electric increase included, in cents; null when the law holds no scale for the year. */
export function annualAllowanceCents(input: { year: number; vehicle: VehicleType; fiscalPower: number; electric: boolean; distanceKm: number }): { cents: number; source: string; powerClass: string } | null {
  // The scale applied to the income of a year is the one in force on 31 December of the next year
  const asOf = `${String(input.year + 1).padStart(4, '0')}-12-31`
  const source = textSource('CGI, annexe IV, art. 6 B', Cgian4_6_b, asOf)
  if (!source || !textInForce(Cgian4_6_b, asOf)) return null
  if (!Number.isFinite(input.distanceKm) || input.distanceKm < 0) throw new RangeError(`distanceKm must be a distance at least 0, got ${input.distanceKm}`)
  const law = Cgian4_6_b.fraisKilometriques({ dateAppreciationIn: date(asOf), categorieIn: Cgian4_6_b.Categorie[LAW_VEHICLE[input.vehicle]](UNIT), puissanceIn: integer(input.vehicle === 'MOPED' ? 0 : input.fiscalPower, 'fiscalPower'), distanceIn: decimal(String(input.distanceKm)), electriqueIn: input.electric })
  return { cents: cents(law.montant), source: source.label, powerClass: powerClassOf(POWER_LABELS[law.puissanceDeLaLigne.tag]) }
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
    powerClass: after.powerClass,
    annualAfterCents: after.cents,
  }
}
