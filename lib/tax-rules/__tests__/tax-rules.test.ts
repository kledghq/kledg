import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { ca3Periodicity, corporateTax, franchiseEligibility } from '../index'
import * as Franchise from '../generated/Franchise_tva'
import * as Ca3 from '../generated/Periodicite_ca3'
import * as Is from '../generated/Taux_is'
import { taxAtRates, REDUCED_RATE_PROFIT_CEILING_CENTS } from '@/lib/corporate-tax/rules'

const TWO_POW_31 = 2 ** 31

describe('Catala test scopes (results of the Catala interpreter, embedded by --autotest)', () => {
  for (const [module, tests] of Object.entries({ Franchise_tva: Franchise.__tests, Periodicite_ca3: Ca3.__tests, Taux_is: Is.__tests })) {
    for (const [scope, run] of Object.entries(tests)) {
      it(`${module}.${scope}`, () => {
        expect(() => run()).not.toThrow()
      })
    }
  }
})

describe('franchiseEligibility (CIBS L233-3, L233-9, L233-10)', () => {
  const general = (allCents: number, servicesCents = 0) => ({ allCents, servicesCents })
  const lawyer = (professionalCents: number, otherCents = 0) => ({ professionalCents, otherCents })

  it('keeps the franchise under every ceiling, with the 2027 values', () => {
    const r = franchiseEligibility({ activity: 'general', previousYear: general(8_500_000, 3_750_000), currentYear: general(9_350_000, 4_125_000) })
    expect(r.eligible).toBe(true)
    expect(r.mainCeiling).toEqual({ previousYearCents: 8_500_000, currentYearCents: 9_350_000 })
    expect(r.secondaryCeiling).toEqual({ previousYearCents: 3_750_000, currentYearCents: 4_125_000 })
  })

  it('ends it one cent above a ceiling of the previous year', () => {
    const r = franchiseEligibility({ activity: 'general', previousYear: general(8_500_001), currentYear: general(0) })
    expect(r).toMatchObject({ eligible: false, exceededPreviousYear: true, exceededCurrentYear: false })
  })

  it('ends it on the services ceiling of the current year', () => {
    const r = franchiseEligibility({ activity: 'general', previousYear: general(0), currentYear: general(5_000_000, 4_125_001) })
    expect(r).toMatchObject({ eligible: false, exceededPreviousYear: false, exceededCurrentYear: true })
  })

  it('uses the L233-10 ceilings for avocats, auteurs and artistes-interprètes', () => {
    const ok = franchiseEligibility({ activity: 'lawyer_author_performer', previousYear: lawyer(5_000_000, 3_500_000), currentYear: lawyer(5_500_000, 3_850_000) })
    expect(ok.eligible).toBe(true)
    expect(ok.mainCeiling).toEqual({ previousYearCents: 5_000_000, currentYearCents: 5_500_000 })
    expect(ok.secondaryCeiling).toEqual({ previousYearCents: 3_500_000, currentYearCents: 3_850_000 })
    expect(franchiseEligibility({ activity: 'lawyer_author_performer', previousYear: lawyer(0, 3_500_001), currentYear: lawyer(0) }).eligible).toBe(false)
  })

  it('applies the other conditions of L233-3 (territory, renonciation)', () => {
    const base = { activity: 'general' as const, previousYear: general(0), currentYear: general(0) }
    expect(franchiseEligibility(base).eligible).toBe(true)
    expect(franchiseEligibility({ ...base, metropolitan: false }).eligible).toBe(false)
    expect(franchiseEligibility({ ...base, waived: true }).eligible).toBe(false)
  })

  it('handles turnovers above 2^31 cents exactly', () => {
    const r = franchiseEligibility({ activity: 'general', previousYear: general(TWO_POW_31 + 1), currentYear: general(3_000_000_000_000) })
    expect(r).toMatchObject({ eligible: false, exceededPreviousYear: true, exceededCurrentYear: true })
  })

  it('rejects a turnover split that does not match the activity, and fractional cents', () => {
    expect(() => franchiseEligibility({ activity: 'general', previousYear: lawyer(0), currentYear: general(0) })).toThrow(TypeError)
    expect(() => franchiseEligibility({ activity: 'general', previousYear: general(0.5), currentYear: general(0) })).toThrow(RangeError)
  })
})

describe('ca3Periodicity (CGI art. 287, 3 and 3 bis, from 2027)', () => {
  it('is quarterly up to the thresholds included', () => {
    const r = ca3Periodicity({ previousYearCents: 100_000_000, currentYearCents: 110_000_000 })
    expect(r).toMatchObject({ periodicity: 'quarterly', quarterlyConditionsMet: true, exceededCurrentYear: false })
    expect(r.thresholds).toEqual({ previousYearCents: 100_000_000, currentYearCents: 110_000_000 })
  })

  it('is monthly above the previous-year threshold', () => {
    expect(ca3Periodicity({ previousYearCents: 100_000_001, currentYearCents: 0 }).periodicity).toBe('monthly')
  })

  it('becomes monthly when the current-year threshold is crossed', () => {
    const r = ca3Periodicity({ previousYearCents: 0, currentYearCents: 110_000_001 })
    expect(r).toMatchObject({ periodicity: 'monthly', exceededCurrentYear: true, quarterlyConditionsMet: false })
  })

  it('is monthly on option', () => {
    expect(ca3Periodicity({ previousYearCents: 0, currentYearCents: 0, monthlyOption: true }).periodicity).toBe('monthly')
  })

  it('handles turnovers above 2^31 cents exactly', () => {
    expect(ca3Periodicity({ previousYearCents: 50_000_000_000, currentYearCents: TWO_POW_31 * 4 }).periodicity).toBe('monthly')
  })
})

describe('corporateTax (CGI art. 219, I)', () => {
  const sme = { capitalFullyPaidUp: true, heldByNaturalPersons75: true }

  it('taxes an SME at 15 % up to 42 500 € and 25 % above', () => {
    const r = corporateTax({ taxableProfitCents: 10_000_000, turnoverCents: 200_000_000, length: { months: 12 }, ...sme })
    expect(r).toMatchObject({ reducedRateApplies: true, reducedBaseCents: 4_250_000, normalBaseCents: 5_750_000, reducedTaxCents: 637_500, normalTaxCents: 1_437_500, taxCents: 2_075_000 })
  })

  it('prorates the ceiling and annualizes the turnover of a short exercice', () => {
    const r = corporateTax({ taxableProfitCents: 3_000_049, turnoverCents: 600_000_000, length: { months: 6 }, ...sme })
    expect(r).toMatchObject({ roundedProfitCents: 3_000_000, turnoverTwelveMonthsCents: 1_200_000_000, reducedRateApplies: false, reducedRateCeilingCents: 2_125_000, taxCents: 750_000 })
  })

  it('keeps 10 000 000 € of turnover inside the reduced rate (n’excédant pas)', () => {
    expect(corporateTax({ taxableProfitCents: 100_000, turnoverCents: 1_000_000_000, length: { months: 12 }, ...sme }).reducedRateApplies).toBe(true)
    expect(corporateTax({ taxableProfitCents: 100_000, turnoverCents: 1_000_000_001, length: { months: 12 }, ...sme }).reducedRateApplies).toBe(false)
  })

  it('rounds the profit to the euro, 0,50 € counting for one', () => {
    expect(corporateTax({ taxableProfitCents: 1_050, turnoverCents: 0, length: { days: 365 }, ...sme }).roundedProfitCents).toBe(1_100)
    expect(corporateTax({ taxableProfitCents: 1_049, turnoverCents: 0, length: { days: 365 }, ...sme }).roundedProfitCents).toBe(1_000)
  })

  it('taxes nothing on a loss', () => {
    expect(corporateTax({ taxableProfitCents: -500_000, turnoverCents: 0, length: { months: 12 }, ...sme }).taxCents).toBe(0)
  })

  it('handles profits above 2^31 cents exactly', () => {
    const r = corporateTax({ taxableProfitCents: 5_000_000_000, turnoverCents: 40_000_000_000, length: { days: 365 }, capitalFullyPaidUp: true, heldByNaturalPersons75: false })
    expect(r.taxCents).toBe(1_250_000_000)
    const big = corporateTax({ taxableProfitCents: 123_456_789_012, turnoverCents: 0, length: { months: 12 }, ...sme })
    expect(big.reducedTaxCents + big.normalTaxCents).toBe(big.taxCents)
    expect(big.taxCents).toBe(637_500 + Math.round(((123_456_789_000 - 4_250_000) * 0.25) / 100) * 100)
  })

  it('matches lib/corporate-tax on twelve-month exercices', () => {
    for (const profit of [0, 99, 150, 4_249_950, 4_250_000, 4_250_049, 12_345_678, 987_654_321, 2 ** 33 + 17]) {
      for (const reduced of [true, false]) {
        const rounded = Math.round(profit / 100) * 100
        const r = corporateTax({ taxableProfitCents: profit, turnoverCents: 0, length: { months: 12 }, capitalFullyPaidUp: reduced, heldByNaturalPersons75: true })
        expect(r.taxCents, `profit ${profit}, reduced ${reduced}`).toBe(taxAtRates(rounded, reduced, REDUCED_RATE_PROFIT_CEILING_CENTS).taxCents)
      }
    }
  })
})

describe('generated code is up to date (scripts/tax-rules/generate.sh)', () => {
  const root = join(__dirname, '..')
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8')) as { compiler: string; files: Record<string, string> }
  const sha = (f: string) => createHash('sha256').update(readFileSync(join(root, f))).digest('hex')
  const list = (dir: string, ext: string) => readdirSync(join(root, dir)).filter((f) => f.endsWith(ext)).sort().map((f) => `${dir}/${f}`)

  it('records the compiler commit', () => {
    expect(manifest.compiler).toMatch(/^kledghq\/catala@[0-9a-f]{7,}$/)
  })

  it('lists exactly the sources, generated files and runtime', () => {
    expect(Object.keys(manifest.files).sort()).toEqual([...list('catala', '.catala_fr'), ...list('generated', '.ts'), ...list('runtime', '.ts')].sort())
  })

  it('matches every file hash (rerun the generator after editing a Catala source)', () => {
    for (const [file, hash] of Object.entries(manifest.files)) expect(sha(file), file).toBe(hash)
  })
})
