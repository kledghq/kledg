/**
 * Depreciation of passenger vehicles that is not deductible (CGI art. 39,
 * 4): "l'amortissement des véhicules de tourisme [...] pour la fraction de
 * leur prix d'acquisition qui dépasse 18 300 €", an amount carried to
 * 30 000 € or 20 300 € or brought down to 9 900 € by the CO2 emissions, the
 * method that measured them (WLTP or not) and the day the vehicle was
 * acquired (`Cgi_39.plafondAmortissementVehicule` of @kledg/law). Pure, server side.
 *
 * For each vehicle of the register (vehicle-register.service.ts) the
 * company owns and that is linked to an asset of the fixed asset register:
 * the depreciation of the exercice (recorded for the year, else the plan's)
 * times the fraction of the price above the cap. The price is the one typed
 * on the vehicle, taxes included (the VAT of a passenger car is not
 * recovered, so it is part of its cost), else the acquisition value of the
 * asset. One add-back for all vehicles: 2058-A-SD line WE, 2033-B-SD line
 * 318 ("Amortissements excédentaires (art. 39-4 du CGI) et autres
 * amortissements non déductibles").
 *
 * Not computed, listed apart for the user:
 * - a leased vehicle (crédit-bail or a rental of more than three months):
 *   the lessee adds back the part of the rent that matches the depreciation
 *   the lessor charges on the price above the cap (art. 39, 4, 2°), a figure
 *   only the lessor knows;
 * - an owned vehicle that is not linked to an asset, or whose emissions are
 *   not recorded (scale in fiscal horsepower without a CO2 figure).
 * The "sauf justifications" of the text (a vehicle the business cannot do
 * without: taxi, driving school, rental) is the user's to claim: the
 * exemptions of the register say nothing of it.
 *
 * Source: CGI art. 39, 4 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542680.
 */

import * as Cgi_39 from '@kledg/law/Cgi_39'
import { cents, date, integer, money, textInForce } from '@kledg/law/valeurs'
import type { Adjustment } from './compute'
import { liasseLinesOf } from './liasse-lines'
import type { Co2Scale } from './vehicle-taxes'

export interface DepreciatedVehicle {
  /** The vehicle of the register, when known (the statement of CGI art. 54 bis matches its rows by it). */
  vehicleId?: string
  registration: string
  label: string | null
  holding: 'owned' | 'leased'
  scale: Co2Scale
  co2GramsPerKm: number | null
  /** Price typed on the vehicle, taxes included; null: the asset's acquisition value. */
  purchasePriceCents: number | null
  /** Used for the business during the exercice. */
  usedInYear: boolean
  /** The linked asset of the register; null when the vehicle is not linked. */
  asset: { acquisitionDate: string; acquisitionValueCents: number; yearDepreciationCents: number } | null
}

export interface VehicleDepreciationRow {
  registration: string
  label: string | null
  priceCents: number
  capCents: number
  depreciationCents: number
  nonDeductibleCents: number
}

export interface VehicleDepreciationResult {
  rows: VehicleDepreciationRow[]
  nonDeductibleCents: number
  adjustments: Adjustment[]
  /** Leased vehicles used during the exercice: the add-back is the lessor's figure. */
  leased: string[]
  /** Owned vehicles used during the exercice that Kledg cannot compute, with the reason. */
  notComputed: Array<{ registration: string; reason: 'no-asset' | 'no-emissions' }>
}

const nameOf = (v: { registration: string; label: string | null }) => (v.label ? `${v.label} (${v.registration})` : v.registration)

export function vehicleDepreciationAdjustments(vehicles: readonly DepreciatedVehicle[], closing: string): VehicleDepreciationResult {
  const rows: VehicleDepreciationRow[] = []
  const leased: string[] = []
  const notComputed: VehicleDepreciationResult['notComputed'] = []
  for (const v of vehicles) {
    if (v.holding === 'leased') {
      if (v.usedInYear) leased.push(nameOf(v))
      continue
    }
    if (!v.asset) {
      if (v.usedInYear) notComputed.push({ registration: nameOf(v), reason: 'no-asset' })
      continue
    }
    if (v.asset.yearDepreciationCents <= 0) continue
    if (v.co2GramsPerKm === null) {
      notComputed.push({ registration: nameOf(v), reason: 'no-emissions' })
      continue
    }
    const priceCents = v.purchasePriceCents ?? v.asset.acquisitionValueCents
    if (textInForce(Cgi_39, closing) === null) continue
    if (v.co2GramsPerKm < 0 || priceCents < 0) throw new RangeError(`co2GramsPerKm and acquisitionPriceCents must not be negative, got ${v.co2GramsPerKm} and ${priceCents}`)
    const rule = Cgi_39.plafondAmortissementVehicule({
      dateAppreciationIn: date(closing),
      dateAcquisitionIn: date(v.asset.acquisitionDate),
      emissionsIn: integer(v.co2GramsPerKm, 'co2GramsPerKm'),
      methodeWltpIn: v.scale === 'wltp',
      prixAcquisitionIn: money(priceCents, 'acquisitionPriceCents'),
      amortissementExerciceIn: money(v.asset.yearDepreciationCents, 'depreciationCents'),
    })
    rows.push({ registration: v.registration, label: v.label, priceCents, capCents: cents(rule.plafond), depreciationCents: v.asset.yearDepreciationCents, nonDeductibleCents: cents(rule.amortissementNonDeductible) })
  }
  const nonDeductibleCents = rows.reduce((s, r) => s + r.nonDeductibleCents, 0)
  const over = rows.filter((r) => r.nonDeductibleCents > 0)
  const adjustments: Adjustment[] =
    nonDeductibleCents > 0
      ? [
          {
            id: 'vehicles-depreciation',
            kind: 'reintegration',
            origin: 'books',
            label: 'Amortissement des véhicules de tourisme au-delà du plafond (CGI, art. 39, 4)',
            amountCents: nonDeductibleCents,
            form: liasseLinesOf(closing, 'excessDepreciation').form,
            source: 'cgi39',
            sumptuary: true,
            hint: `Part de l’amortissement de l’exercice calculée sur le prix d’acquisition qui dépasse le plafond : ${over.map((r) => `${nameOf(r)}, plafond ${(r.capCents / 100).toLocaleString('fr-FR')} €`).join(' ; ')}. Le plafond dépend des émissions de CO2, de la méthode de mesure et de la date d’acquisition. La part réintégrée reste retenue pour calculer la plus-value de cession du véhicule.`,
          },
        ]
      : []
  return { rows, nonDeductibleCents, adjustments, leased, notComputed }
}
