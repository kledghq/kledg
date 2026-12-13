/**
 * Regularisations of the VAT deducted on fixed assets
 * (lib/vat-deduction/fixed-asset-regularisation.ts).
 * - Until 2026: CGI ann. II art. 207, II (fifths, twentieths for a
 *   building, tolerance of a tenth) and III (global regularisation on an
 *   exit), https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000046086720
 * - From 2027-01-01: CIBS art. L223-24 to L223-26 and L231-31 (20 % a year
 *   over five calendar years, 5 % over twenty for a building, the first
 *   year's share kept within 10 %),
 *   https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525109
 */

import { describe, expect, it } from 'vitest'
import { annualVatRegularisation, globalVatRegularisation, investmentGoodYearlyDeduction } from '@kledg/law'
import {
  disposalVatRegularisation,
  exitInsideVatPeriod,
  isImmovableAccount,
  regularisationYears,
  yearlyVatRegularisation,
  type VatFollowedAsset,
} from '../fixed-asset-regularisation'

const machine: VatFollowedAsset = {
  assetAccountCode: '2154',
  acquisitionDate: '2023-06-10',
  inServiceDate: '2023-07-01',
  initialVatCents: 2_000_000,
  liabilityPercent: null,
  taxationPercent: 80,
  admissionPercent: null,
}
const building: VatFollowedAsset = { ...machine, assetAccountCode: '2131', initialVatCents: 40_000_000 }

describe('period', () => {
  it('is five years from the acquisition, twenty for land and buildings (art. 207, II, 1 and 3)', () => {
    expect(regularisationYears(machine, 2025)).toMatchObject({ regime: 'cgi-ann2-207', firstYear: 2023, lastYear: 2027, years: 5 })
    expect(regularisationYears(building, 2025)).toMatchObject({ firstYear: 2023, lastYear: 2042, years: 20 })
    expect(['211', '2121', '2131', '2135', '214'].every(isImmovableAccount)).toBe(true)
    expect(['2154', '2182', '2183', '205'].some(isImmovableAccount)).toBe(false)
  })

  it('from 2027 runs from the first use: five calendar years, twenty for a building (CIBS L223-24, L231-31)', () => {
    const late = { ...machine, acquisitionDate: '2026-12-20', inServiceDate: '2027-01-15' }
    expect(regularisationYears(late, 2028)).toMatchObject({ regime: 'cibs-l223-25', firstYear: 2027, lastYear: 2031 })
    expect(regularisationYears({ ...late, assetAccountCode: '2131' }, 2028)).toMatchObject({ lastYear: 2046 })
  })
})

describe('yearlyVatRegularisation until 2026 (CGI ann. II art. 207, II)', () => {
  it('pays back a fifth of the VAT times the drop of the coefficient', () => {
    // 20 000 € of VAT deducted at 80 %; 2026 at 60 %: 20 000 x (0,60 - 0,80) / 5 = -800 €
    const r = yearlyVatRegularisation(machine, 2026, { liabilityPercent: 100, taxationPercent: 60 })
    expect(r).toMatchObject({ regime: 'cgi-ann2-207', due: true, regularisationCents: -80_000, referenceDeductionPercent: 80, yearDeductionPercent: 60, deadline: '2027-04-24', deductibleCents: null })
    const law = annualVatRegularisation({
      asOf: '2026-12-31',
      asset: 'movable',
      initialVatCents: 2_000_000,
      year: { liabilityPercent: 100, taxationPercent: 60, admissionPercent: 100 },
      reference: { liabilityPercent: 100, taxationPercent: 80, admissionPercent: 100 },
    })
    expect(law.applicable && law.regularisationCents).toBe(r?.regularisationCents)
  })

  it('deducts more when the coefficient rises, by twentieths for a building', () => {
    // 400 000 € of VAT at 80 %; 2026 at 100 %: 400 000 x 0,20 / 20 = 4 000 €
    expect(yearlyVatRegularisation(building, 2026, { liabilityPercent: 100, taxationPercent: 100 })).toMatchObject({ due: true, regularisationCents: 400_000 })
  })

  it('makes none within a tenth (II, 4), in the first year, after the period, after the exit, without VAT', () => {
    expect(yearlyVatRegularisation(machine, 2026, { liabilityPercent: 100, taxationPercent: 70 })).toMatchObject({ due: false, regularisationCents: 0 })
    expect(yearlyVatRegularisation(machine, 2026, { liabilityPercent: 100, taxationPercent: 69 })).toMatchObject({ due: true })
    expect(yearlyVatRegularisation(machine, 2023, { liabilityPercent: 100, taxationPercent: 10 })).toBeNull()
    expect(yearlyVatRegularisation({ ...machine, acquisitionDate: '2020-01-01' }, 2025, { liabilityPercent: 100, taxationPercent: 10 })).toBeNull()
    expect(yearlyVatRegularisation({ ...machine, disposalDate: '2025-03-01' }, 2026, { liabilityPercent: 100, taxationPercent: 10 })).toBeNull()
    expect(yearlyVatRegularisation({ ...machine, disposalDate: '2026-03-01' }, 2026, { liabilityPercent: 100, taxationPercent: 10 })).not.toBeNull()
    expect(yearlyVatRegularisation({ ...machine, initialVatCents: 0 }, 2026, { liabilityPercent: 100, taxationPercent: 10 })).toBeNull()
  })

  it('stays exact above 2^31 cents', () => {
    // 100 000 000 € of VAT: 100 000 000 x -0,20 / 5 = -4 000 000 €
    const r = yearlyVatRegularisation({ ...machine, initialVatCents: 10_000_000_000 }, 2026, { liabilityPercent: 100, taxationPercent: 60 })
    expect(r?.regularisationCents).toBe(-400_000_000)
    expect(yearlyVatRegularisation({ ...machine, initialVatCents: 1_000_000_000_000 }, 2026, { liabilityPercent: 100, taxationPercent: 60 })?.regularisationCents).toBe(-40_000_000_000)
  })
})

describe('yearlyVatRegularisation from 2027 (CIBS art. L223-25, L223-26)', () => {
  it('allocates 20 % of the VAT to the year, deductible at the proportion of the year', () => {
    // 20 000 € of VAT, first year at 80 %; 2027 at 60 %: 4 000 x 0,60 = 2 400 € against 3 200 €
    const r = yearlyVatRegularisation(machine, 2027, { liabilityPercent: 100, taxationPercent: 60 })
    expect(r).toMatchObject({ regime: 'cibs-l223-25', firstYear: 2023, lastYear: 2027, due: true, deductibleCents: 240_000, regularisationCents: -80_000, deadline: null })
    const law = investmentGoodYearlyDeduction({ asOf: '2027-12-31', vatCents: 2_000_000, immovable: false, firstYear: 2023, deductiblePercent: 60, firstYearDeductiblePercent: 80 })
    expect(law.applicable && law.deductibleCents).toBe(240_000)
  })

  it('keeps the share of the first year when the gap is 10 points or less (L223-26)', () => {
    expect(yearlyVatRegularisation(machine, 2027, { liabilityPercent: 100, taxationPercent: 70 })).toMatchObject({ due: false, regularisationCents: 0, deductibleCents: 320_000 })
    expect(yearlyVatRegularisation(machine, 2027, { liabilityPercent: 100, taxationPercent: 91 })).toMatchObject({ due: true, regularisationCents: 44_000 })
  })

  it('allocates 5 % a year over twenty years for a building (L231-31), and nothing outside the period', () => {
    // 400 000 € of VAT: 20 000 € a year; 100 % against 80 %: 4 000 € more
    expect(yearlyVatRegularisation(building, 2030, { liabilityPercent: 100, taxationPercent: 100 })).toMatchObject({ lastYear: 2042, deductibleCents: 2_000_000, regularisationCents: 400_000 })
    expect(yearlyVatRegularisation(machine, 2028, { liabilityPercent: 100, taxationPercent: 10 })).toBeNull()
  })
})

describe('disposalVatRegularisation (CGI ann. II art. 207, III)', () => {
  const full = { ...machine, taxationPercent: null }

  it('pays back the fifths of the years left on a sale without VAT (1°), with the VAT of the attestation (3)', () => {
    // 20 000 € deducted in full in 2023; sold in 2025: 2026 and 2027 left, 20 000 x 2 / 5 = 8 000 €
    const r = disposalVatRegularisation(full, '2025-09-30', 'sale_without_vat')
    expect(r).toMatchObject({ remainingYears: 2, regularisationCents: -800_000, certificateVatCents: 800_000 })
    const law = globalVatRegularisation({
      asOf: '2025-09-30',
      asset: 'movable',
      initialVatCents: 2_000_000,
      firstYear: 2023,
      event: { kind: 'sale_without_vat' },
      reference: { liabilityPercent: 100, taxationPercent: 100, admissionPercent: 100 },
    })
    expect(law.applicable && law.regularisationCents).toBe(-800_000)
  })

  it('deducts more on a sale with VAT when the first deduction was partial (2°), nothing when it was full', () => {
    // Deducted at 80 %: 20 000 x (1 - 0,80) x 2 / 5 = 1 600 €
    expect(disposalVatRegularisation(machine, '2025-09-30', 'sale_with_vat')).toMatchObject({ regularisationCents: 160_000, certificateVatCents: 0 })
    expect(disposalVatRegularisation(full, '2025-09-30', 'sale_with_vat')).toMatchObject({ regularisationCents: 0 })
  })

  it('pays back when the asset leaves taxable operations (5°)', () => {
    expect(disposalVatRegularisation(machine, '2025-09-30', 'no_longer_taxable')).toMatchObject({ regularisationCents: -640_000 })
  })

  it('is nil in the last year of the period and after it, unknown without the VAT borne, and not computed from 2027', () => {
    expect(disposalVatRegularisation({ ...full, acquisitionDate: '2022-01-10' }, '2026-06-30', 'sale_without_vat')).toBeNull()
    expect(disposalVatRegularisation({ ...full, initialVatCents: 0 }, '2025-09-30', 'sale_without_vat')).toBeNull()
    expect(disposalVatRegularisation(full, '2027-01-01', 'sale_without_vat')).toBeNull()
    expect(disposalVatRegularisation({ ...full, acquisitionDate: '2026-01-10' }, '2026-12-31', 'sale_without_vat')).toMatchObject({ remainingYears: 4 })
  })

  it('tells whether an exit falls inside the period', () => {
    expect(exitInsideVatPeriod(machine, '2026-12-31')).toBe(true)
    expect(exitInsideVatPeriod(machine, '2027-01-01')).toBe(false)
    expect(exitInsideVatPeriod(building, '2041-12-31')).toBe(true)
    expect(exitInsideVatPeriod(building, '2042-06-30')).toBe(false)
  })

  it('stays exact above 2^31 cents', () => {
    expect(disposalVatRegularisation({ ...full, initialVatCents: 1_000_000_000_000 }, '2025-09-30', 'sale_without_vat')?.regularisationCents).toBe(-400_000_000_000)
  })
})
