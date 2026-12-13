/**
 * Mileage allowances by the official scale (lib/expense-reports/mileage-scale.ts).
 * Source: CGI annexe IV, art. 6 B (LEGIARTI000047417683, as written by the
 * arrêté du 27 mars 2023, JORF du 7 avril 2023), BOI-BAREME-000001-20230720;
 * the same scale kept for 2024, 2025 and 2026 (URSSAF, Indemnités
 * kilométriques). Electric vehicles: +20 % (art. 6 B, II). The scale is
 * `mileageAllowance` of @kledg/law; figures below are computed by hand from
 * the published formulas.
 */

import { describe, expect, it } from 'vitest'
import { annualAllowanceCents, mileageAllowance, type VehicleType } from '../mileage-scale'

const powerClassLabel = (vehicle: VehicleType, fiscalPower: number) => annualAllowanceCents({ year: 2026, vehicle, fiscalPower, electric: false, distanceKm: 1 })?.powerClass

const annual = (vehicle: VehicleType, fiscalPower: number, distanceKm: number, electric = false, year = 2026) => annualAllowanceCents({ year, vehicle, fiscalPower, distanceKm, electric })?.cents

const trip = (over: Partial<Parameters<typeof mileageAllowance>[0]> = {}) =>
  mileageAllowance({ year: 2026, vehicle: 'CAR', fiscalPower: 5, electric: false, distanceKm: 100, priorDistanceKm: 0, ...over })

describe('mileage scale per year', () => {
  it('reads the scale of each year from the law, with its source, and refuses a year the law does not hold', () => {
    const r = trip({ year: 2026 })
    expect(r.ok && r.scale).toMatchObject({ year: 2026, source: expect.stringMatching(/^CGI, annexe IV, art\. 6 B/) })
    // Years before 2022 now come from the earlier versions of the article (2021: 5 CV, 100 km x 0,636 too)
    expect(trip({ year: 2021 }).ok).toBe(true)
    const unknown = trip({ year: 2011 })
    expect(unknown.ok).toBe(false)
    expect(unknown.ok ? '' : unknown.error).toMatch(/barème kilométrique 2011/)
  })

  it('applies the same car figures in 2024, 2025 and 2026 (scale kept unchanged)', () => {
    for (const year of [2024, 2025, 2026]) {
      // 5 CV, 100 km: 100 x 0,636 = 63,60 €
      expect(trip({ year })).toMatchObject({ ok: true, amountCents: 6_360, powerClass: '5 CV' })
    }
  })

  it('computes each car band: d x rate up to 5 000 km, d x rate + fixed up to 20 000 km, d x rate beyond', () => {
    expect(annual('CAR', 3, 5_000)).toBe(264_500) // 5000 x 0,529
    expect(annual('CAR', 3, 12_000)).toBe(485_700) // 12000 x 0,316 + 1065
    expect(annual('CAR', 3, 25_000)).toBe(925_000) // 25000 x 0,370
    expect(powerClassLabel('CAR', 11)).toBe('7 CV et plus')
    expect(annual('CAR', 11, 10_000)).toBe(545_500) // 10000 x 0,394 + 1515
    expect(powerClassLabel('CAR', 1)).toBe('3 CV et moins')
    // Above 2^31 cents: 100 000 000 km x 0,470
    expect(annual('CAR', 7, 100_000_000)).toBe(4_700_000_000)
  })

  it('pays motorcycles and mopeds by their own scale', () => {
    // Moto 3 to 5 CV, 4 000 km in the year: 4000 x 0,082 + 1158 = 1486 €
    expect(annual('MOTORCYCLE', 4, 4_000)).toBe(148_600)
    expect(powerClassLabel('MOTORCYCLE', 2)).toBe('1 ou 2 CV')
    // Cyclomoteur 50 km: 50 x 0,315 = 15,75 €, no fiscal power needed
    expect(mileageAllowance({ year: 2026, vehicle: 'MOPED', fiscalPower: 0, electric: false, distanceKm: 50, priorDistanceKm: 0 })).toMatchObject({ ok: true, amountCents: 1_575, powerClass: 'Toutes puissances' })
    expect(powerClassLabel('MOTORCYCLE', 9)).toBe('Plus de 5 CV')
    expect(powerClassLabel('CAR', 5)).toBe('5 CV')
  })

  it('increases the amount by 20 % for an electric vehicle, rounded to the cent', () => {
    // 4 CV, 137 km: 137 x 0,606 = 83,022 € -> 83,02 €, plus 20 % of it, 16,60 € -> 99,62 € (the law rounds the scale, then the increase)
    expect(trip({ fiscalPower: 4, distanceKm: 137, electric: true })).toMatchObject({ ok: true, amountCents: 9_962 })
    expect(trip({ fiscalPower: 4, distanceKm: 137 })).toMatchObject({ ok: true, amountCents: 8_302 })
  })

  it('pays a trip the difference of the annual scale before and after it, so the trips of a year sum to the scale of its distance', () => {
    // 5 CV: 4 900 km already driven, then 300 km: scale(5200) - scale(4900)
    // = (5200 x 0,357 + 1395) - 4900 x 0,636 = 3251,40 - 3116,40 = 135,00 €
    expect(trip({ distanceKm: 300, priorDistanceKm: 4_900 })).toMatchObject({ ok: true, amountCents: 13_500 })
    const trips = [1_200, 3_800, 300, 9_000, 6_000]
    let prior = 0
    let paid = 0
    for (const distanceKm of trips) {
      const result = trip({ distanceKm, priorDistanceKm: prior })
      if (!result.ok) throw new Error(result.error)
      paid += result.amountCents
      prior += distanceKm
    }
    expect(paid).toBe(annual('CAR', 5, 20_300))
  })

  it('refuses a distance that is not a whole positive number and a car without fiscal power', () => {
    expect(trip({ distanceKm: 0 }).ok).toBe(false)
    expect(trip({ distanceKm: 12.5 }).ok).toBe(false)
    expect(trip({ fiscalPower: 0 }).ok).toBe(false)
  })
})
