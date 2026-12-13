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
  changeOfUseVatRegularisation,
  disposalVatRegularisation,
  exitInsideVatPeriod,
  FIXED_ASSET_VAT_ACCOUNTS,
  fixedAssetVatChangeReference,
  fixedAssetVatExitReference,
  fixedAssetVatYearReference,
  residualTaxOnExit,
  vatRegularisationLines,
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

describe('changeOfUseVatRegularisation (CGI ann. II art. 207, III, 1, 3° and 4°)', () => {
  // https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000046086720
  it('4°: takes the new coefficient de taxation for each year left (III, 2, 4°)', () => {
    // 20 000 € deducted at 80 % in 2023; in 2025 the asset stops serving taxed sales: 20 000 x (0 - 0,80) x 2 / 5 = -6 400 €
    const stop = changeOfUseVatRegularisation(machine, '2025-09-30', 'taxation_change', 0)
    expect(stop).toMatchObject({ kind: 'taxation_change', previousPercent: 80, newPercent: 0, remainingYears: 2, regularisationCents: -640_000 })
    // It starts serving only taxed sales: 20 000 x (1 - 0,80) x 2 / 5 = +1 600 €
    expect(changeOfUseVatRegularisation(machine, '2025-09-30', 'taxation_change', 100)).toMatchObject({ regularisationCents: 160_000 })
    const law = globalVatRegularisation({
      asOf: '2025-09-30',
      asset: 'movable',
      initialVatCents: 2_000_000,
      firstYear: 2023,
      event: { kind: 'taxation_change', newPercent: 0 },
      reference: { liabilityPercent: 100, taxationPercent: 80, admissionPercent: 100 },
    })
    expect(law.applicable && law.regularisationCents).toBe(stop?.regularisationCents)
    expect(stop?.sources[0].url).toContain('LEGIARTI000046086720')
  })

  it('3°: takes the new coefficient d’admission (III, 2, 3°), by twentieths for a building', () => {
    // Admission falls from 100 % to 50 %: 20 000 x (0,80 x 0,50 - 0,80) x 2 / 5 = -3 200 €
    expect(changeOfUseVatRegularisation(machine, '2025-09-30', 'admission_change', 50)).toMatchObject({ previousPercent: 100, newPercent: 50, regularisationCents: -320_000 })
    // Building, 400 000 € deducted at 80 %, 17 years left in 2025: 400 000 x (0,40 - 0,80) x 17 / 20 = -136 000 €
    expect(changeOfUseVatRegularisation(building, '2025-09-30', 'admission_change', 50)).toMatchObject({ remainingYears: 17, regularisationCents: -13_600_000 })
  })

  it('is nil for an unchanged coefficient, null in the last year, without the VAT borne and from 2027 (CIBS art. L223-34)', () => {
    expect(changeOfUseVatRegularisation(machine, '2025-09-30', 'taxation_change', 80)).toMatchObject({ regularisationCents: 0 })
    expect(changeOfUseVatRegularisation({ ...machine, acquisitionDate: '2022-02-01' }, '2026-03-01', 'taxation_change', 0)).toBeNull()
    expect(changeOfUseVatRegularisation({ ...machine, initialVatCents: 0 }, '2025-09-30', 'taxation_change', 0)).toBeNull()
    expect(changeOfUseVatRegularisation({ ...machine, acquisitionDate: '2026-02-01' }, '2027-03-01', 'taxation_change', 0)).toBeNull()
  })

  it('stays exact above 2^31 cents', () => {
    expect(changeOfUseVatRegularisation({ ...machine, initialVatCents: 1_000_000_000_000 }, '2025-09-30', 'taxation_change', 0)?.regularisationCents).toBe(-320_000_000_000)
  })
})

describe('residualTaxOnExit from 2027 (CIBS art. L223-27 to L223-30, L223-35 to L223-42)', () => {
  // In service in 2027: period 2027 to 2031. 20 000 € of VAT deducted at 80 %: 4 000 € allocated to each year.
  const good: VatFollowedAsset = { ...machine, acquisitionDate: '2027-02-01', inServiceDate: '2027-03-01' }

  it('is the amount allocated to the calendar years after the exit (L223-28, L223-29)', () => {
    // Exit in 2028: 2029, 2030 and 2031 are left, 3 x 4 000 € = 12 000 €
    const r = residualTaxOnExit(good, '2028-06-30', 'sale_with_vat')
    expect(r).toMatchObject({ remainingYears: 3, residualCents: 1_200_000, alreadyDeductedCents: 960_000 })
    const law = investmentGoodYearlyDeduction({ asOf: '2029-01-01', vatCents: 2_000_000, immovable: false, firstYear: 2027, deductiblePercent: 100 })
    expect(law.applicable && law.allocatedCents * 3).toBe(r?.residualCents)
    expect(r?.sources.map((s) => s.url).join(' ')).toContain('LEGIARTI000054525081')
  })

  it('is fully deductible on a sale that opens a right to deduct (L223-41): the part not yet deducted comes back', () => {
    // 12 000 € deductible, 9 600 € deducted at the acquisition: +2 400 €
    expect(residualTaxOnExit(good, '2028-06-30', 'sale_with_vat')).toMatchObject({ deductibleCents: 1_200_000, regularisationCents: 240_000, transferableCents: 0 })
    expect(residualTaxOnExit({ ...good, taxationPercent: null }, '2028-06-30', 'sale_with_vat')).toMatchObject({ regularisationCents: 0 })
  })

  it('is not deductible on a sale without VAT (L223-42, 1°), the right passing to a buyer who holds it as an investment good (L223-39, 2°; L223-40)', () => {
    expect(residualTaxOnExit(good, '2028-06-30', 'sale_without_vat')).toMatchObject({ deductibleCents: 0, regularisationCents: -960_000, transferableCents: 1_200_000 })
  })

  it('is not deductible when the asset leaves the activity without a sale (L223-35, 5°; L223-42, 2°)', () => {
    expect(residualTaxOnExit(good, '2028-06-30', 'no_longer_taxable')).toMatchObject({ deductibleCents: 0, regularisationCents: -960_000, transferableCents: 0 })
  })

  it('allocates 5 % a year for a building (L231-31)', () => {
    // 400 000 € of VAT, period 2027 to 2046, exit in 2030: 16 years x 20 000 € = 320 000 €, 80 % deducted
    expect(residualTaxOnExit({ ...good, assetAccountCode: '2131', initialVatCents: 40_000_000 }, '2030-01-15', 'sale_without_vat')).toMatchObject({
      remainingYears: 16,
      residualCents: 32_000_000,
      regularisationCents: -25_600_000,
    })
  })

  it('does not apply in the last calendar year of the period (L223-27), before 2027, nor without the VAT borne', () => {
    expect(residualTaxOnExit(good, '2031-03-01', 'sale_without_vat')).toBeNull()
    expect(residualTaxOnExit(good, '2032-03-01', 'sale_without_vat')).toBeNull()
    expect(residualTaxOnExit(machine, '2026-12-31', 'sale_without_vat')).toBeNull()
    expect(residualTaxOnExit({ ...good, initialVatCents: 0 }, '2028-06-30', 'sale_without_vat')).toBeNull()
    expect(residualTaxOnExit(good, '2030-12-31', 'sale_without_vat')).toMatchObject({ remainingYears: 1, residualCents: 400_000 })
  })

  it('stays exact above 2^31 cents', () => {
    expect(residualTaxOnExit({ ...good, initialVatCents: 1_000_000_000_000 }, '2028-06-30', 'sale_without_vat')).toMatchObject({ residualCents: 600_000_000_000, regularisationCents: -480_000_000_000 })
  })
})

describe('draft of a regularisation (PCG art. 1214-44, list of accounts art. 1121-1)', () => {
  it('debits 44562 and credits 758 for a complement, debits 6352 and credits 44562 for VAT paid back, nothing for zero', () => {
    expect(vatRegularisationLines(160_000)).toEqual([
      { code: '44562', label: 'TVA sur immobilisations', debitCents: 160_000, creditCents: 0 },
      { code: '758', label: 'Indemnités et autres produits', debitCents: 0, creditCents: 160_000 },
    ])
    expect(vatRegularisationLines(-400_000_000_000)).toEqual([
      { code: '6352', label: "Taxe sur le chiffre d'affaires non récupérables", debitCents: 400_000_000_000, creditCents: 0 },
      { code: '44562', label: 'TVA sur immobilisations', debitCents: 0, creditCents: 400_000_000_000 },
    ])
    expect(vatRegularisationLines(0)).toEqual([])
    expect(FIXED_ASSET_VAT_ACCOUNTS.vat.code).toBe('44562')
  })

  it('names its drafts under the prefix the VAT return reads as regularisations', () => {
    expect(fixedAssetVatYearReference(2026, 'complement')).toBe('COEF-TVA-IMMO-2026-COMP')
    expect(fixedAssetVatYearReference(2026, 'reversal')).toBe('COEF-TVA-IMMO-2026-REV')
    expect(fixedAssetVatExitReference('clxyz0123456789abcdef')).toBe('COEF-TVA-SORTIE-89abcdef')
    expect(fixedAssetVatChangeReference('clxyz0123456789abcdef', '2025-09-30')).toBe('COEF-TVA-USAGE-89abcdef-2025-09-30')
  })
})
