import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { ca3Periodicity, CatalaError, corporateTax, franchiseEligibility, maxPaymentDueDate, type Applicable, type Dated } from '../index'
import * as R from '../runtime'
import * as Franchise from '../generated/Franchise_tva'
import * as Ca3 from '../generated/Periodicite_ca3'
import * as Is from '../generated/Taux_is'
import * as Payment from '../generated/Delais_paiement'
import { taxAtRates, REDUCED_RATE_PROFIT_CEILING_CENTS } from '@/lib/corporate-tax/rules'

const TWO_POW_31 = 2 ** 31

/** The result, asserting a version of the law applied. */
function applied<T>(r: Dated<T>): Applicable & T {
  if (!r.applicable) throw new Error(`no rule on ${r.asOf}`)
  return r
}

describe('Catala test scopes (results of the Catala interpreter, embedded by --autotest)', () => {
  for (const [module, tests] of Object.entries({ Franchise_tva: Franchise.__tests, Periodicite_ca3: Ca3.__tests, Taux_is: Is.__tests, Delais_paiement: Payment.__tests })) {
    for (const [scope, run] of Object.entries(tests)) {
      it(`${module}.${scope}`, () => {
        expect(() => run()).not.toThrow()
      })
    }
  }
})

describe('franchiseEligibility', () => {
  const general = (allCents: number, servicesCents = 0) => ({ allCents, servicesCents })
  const lawyer = (professionalCents: number, otherCents = 0) => ({ professionalCents, otherCents })

  it('answers "no rule" before 2025-03-01, the first version Kledg holds', () => {
    expect(franchiseEligibility({ asOf: '2025-02-28', activity: 'general', previousYear: general(0), currentYear: general(0) })).toEqual({ applicable: false, asOf: '2025-02-28' })
    expect(applied(franchiseEligibility({ asOf: '2025-03-01', activity: 'general', previousYear: general(0), currentYear: general(0) })).version).toBe('Cgi293B')
  })

  it('applies CGI 293 B up to 2026-12-31 and the CIBS from 2027-01-01, with the same ceilings', () => {
    for (const [asOf, version, label] of [['2026-12-31', 'Cgi293B', 'CGI, art. 293 B'], ['2027-01-01', 'Cibs', 'CIBS, art. L233-9']] as const) {
      const r = applied(franchiseEligibility({ asOf, activity: 'general', previousYear: general(8_500_000, 3_750_000), currentYear: general(9_350_000, 4_125_000) }))
      expect(r.version).toBe(version)
      expect(r.sources.map((s) => s.label).join(' ')).toContain(label)
      expect(r.eligible).toBe(true)
      expect(r.mainCeiling).toEqual({ previousYearCents: 8_500_000, currentYearCents: 9_350_000 })
      expect(r.secondaryCeiling).toEqual({ previousYearCents: 3_750_000, currentYearCents: 4_125_000 })
      expect(franchiseEligibility({ asOf, activity: 'general', previousYear: general(8_500_001), currentYear: general(0) })).toMatchObject({ eligible: false, exceededPreviousYear: true })
      expect(franchiseEligibility({ asOf, activity: 'general', previousYear: general(0), currentYear: general(5_000_000, 4_125_001) })).toMatchObject({ eligible: false, exceededCurrentYear: true })
    }
  })

  it('uses the ceilings of 293 B, I bis, then of L233-10, for avocats, auteurs and artistes-interprètes', () => {
    for (const asOf of ['2026-06-30', '2027-06-30']) {
      const ok = applied(franchiseEligibility({ asOf, activity: 'lawyer_author_performer', previousYear: lawyer(5_000_000, 3_500_000), currentYear: lawyer(5_500_000, 3_850_000) }))
      expect(ok.eligible).toBe(true)
      expect(ok.mainCeiling).toEqual({ previousYearCents: 5_000_000, currentYearCents: 5_500_000 })
      expect(ok.secondaryCeiling).toEqual({ previousYearCents: 3_500_000, currentYearCents: 3_850_000 })
      expect(franchiseEligibility({ asOf, activity: 'lawyer_author_performer', previousYear: lawyer(0, 3_500_001), currentYear: lawyer(0) })).toMatchObject({ eligible: false })
    }
  })

  it('applies the territory and renonciation conditions', () => {
    const base = { asOf: '2027-01-01', activity: 'general' as const, previousYear: general(0), currentYear: general(0) }
    expect(franchiseEligibility(base)).toMatchObject({ eligible: true })
    expect(franchiseEligibility({ ...base, eligibleTerritory: false })).toMatchObject({ eligible: false })
    expect(franchiseEligibility({ ...base, waived: true })).toMatchObject({ eligible: false })
  })

  it('handles turnovers above 2^31 cents exactly', () => {
    expect(franchiseEligibility({ asOf: '2027-02-01', activity: 'general', previousYear: general(TWO_POW_31 + 1), currentYear: general(3_000_000_000_000) })).toMatchObject({ eligible: false, exceededPreviousYear: true, exceededCurrentYear: true })
  })

  it('rejects invalid input', () => {
    expect(() => franchiseEligibility({ asOf: '2027-01-01', activity: 'general', previousYear: lawyer(0), currentYear: general(0) })).toThrow(TypeError)
    expect(() => franchiseEligibility({ asOf: '2027-01-01', activity: 'general', previousYear: general(0.5), currentYear: general(0) })).toThrow(RangeError)
    expect(() => franchiseEligibility({ asOf: '2027-02-30', activity: 'general', previousYear: general(0), currentYear: general(0) })).toThrow(RangeError)
  })

  it('never guesses in the generated code either: the main scope fails without a version', () => {
    const zero = { toutesOperations: BigInt(0), prestationsDeServices: BigInt(0), operationsMetiers: BigInt(0), autresOperations: BigInt(0) }
    expect(() =>
      Franchise.entrepriseFranchisee({ dateAppreciationIn: R.date(2024, 6, 1), activiteIn: Franchise.Activite.Generale(null), territoireIn: true, renonciationIn: false, chiffreAffairesAnneePrecedenteIn: zero, chiffreAffairesAnneeEnCoursIn: zero }),
    ).toThrow(CatalaError)
  })
})

describe('ca3Periodicity', () => {
  it('answers "no rule" before 2025-01-01', () => {
    expect(ca3Periodicity({ asOf: '2024-12-01', previousYearCents: 0, currentYearCents: 0, annualVatCents: 0 })).toEqual({ applicable: false, asOf: '2024-12-01' })
  })

  it('in 2026, is quarterly under 4 000 € of annual VAT, whatever the turnover', () => {
    const r = applied(ca3Periodicity({ asOf: '2026-10-01', previousYearCents: 200_000_000, currentYearCents: 150_000_000, annualVatCents: 399_999 }))
    expect(r).toMatchObject({ version: 'Cgi287_2026', periodicity: 'quarterly', annualVatThresholdCents: 400_000, turnoverThresholds: null })
    expect(ca3Periodicity({ asOf: '2026-12-01', previousYearCents: 0, currentYearCents: 0, annualVatCents: 400_000 })).toMatchObject({ periodicity: 'monthly' })
    expect(ca3Periodicity({ asOf: '2026-12-01', previousYearCents: 0, currentYearCents: 0, annualVatCents: 0, monthlyOption: true })).toMatchObject({ periodicity: 'monthly' })
  })

  it('needs the annual VAT before 2027 only', () => {
    expect(() => ca3Periodicity({ asOf: '2026-12-01', previousYearCents: 0, currentYearCents: 0 })).toThrow(TypeError)
    expect(ca3Periodicity({ asOf: '2027-01-01', previousYearCents: 0, currentYearCents: 0 })).toMatchObject({ periodicity: 'quarterly' })
  })

  it('switches on 2027-01-01: the same company goes from monthly (VAT of 4 000 €) to quarterly (turnover under 1 000 000 €)', () => {
    const company = { previousYearCents: 5_000_000, currentYearCents: 0, annualVatCents: 400_000 }
    expect(ca3Periodicity({ asOf: '2026-12-01', ...company })).toMatchObject({ version: 'Cgi287_2026', periodicity: 'monthly' })
    expect(ca3Periodicity({ asOf: '2027-01-01', ...company })).toMatchObject({ version: 'Cgi287_2027', periodicity: 'quarterly', annualVatThresholdCents: null, turnoverThresholds: { previousYearCents: 100_000_000, currentYearCents: 110_000_000 } })
  })

  it('from 2027, applies the turnover thresholds and the option', () => {
    expect(ca3Periodicity({ asOf: '2027-01-01', previousYearCents: 100_000_000, currentYearCents: 110_000_000 })).toMatchObject({ periodicity: 'quarterly', quarterlyConditionsMet: true })
    expect(ca3Periodicity({ asOf: '2027-01-01', previousYearCents: 100_000_001, currentYearCents: 0 })).toMatchObject({ periodicity: 'monthly' })
    expect(ca3Periodicity({ asOf: '2027-09-01', previousYearCents: 0, currentYearCents: 110_000_001 })).toMatchObject({ periodicity: 'monthly', exceededCurrentYear: true })
    expect(ca3Periodicity({ asOf: '2027-04-01', previousYearCents: 0, currentYearCents: 0, monthlyOption: true })).toMatchObject({ periodicity: 'monthly' })
  })

  it('handles turnovers above 2^31 cents exactly', () => {
    expect(ca3Periodicity({ asOf: '2027-01-01', previousYearCents: 50_000_000_000, currentYearCents: TWO_POW_31 * 4 })).toMatchObject({ periodicity: 'monthly' })
    expect(ca3Periodicity({ asOf: '2026-01-01', previousYearCents: 50_000_000_000, currentYearCents: 0, annualVatCents: TWO_POW_31 })).toMatchObject({ periodicity: 'monthly' })
  })
})

describe('corporateTax', () => {
  const sme = { capitalFullyPaidUp: true, heldByNaturalPersons75: true }
  const year = { length: { months: 12 } }

  it('answers "no rule" for an exercice closed before 2023-01-01', () => {
    expect(corporateTax({ asOf: '2022-12-31', taxableProfitCents: 10_000_000, turnoverCents: 0, ...year, ...sme })).toEqual({ applicable: false, asOf: '2022-12-31' })
  })

  it('names the version of art. 219 in force at the closing date, with the same rates', () => {
    for (const [asOf, version] of [['2025-12-31', 'Cgi219_2023'], ['2026-02-20', 'Cgi219_2023'], ['2026-02-21', 'Cgi219_2026'], ['2027-12-31', 'Cgi219_2026']] as const) {
      const r = applied(corporateTax({ asOf, taxableProfitCents: 10_000_000, turnoverCents: 200_000_000, ...year, ...sme }))
      expect(r.version).toBe(version)
      expect(r).toMatchObject({ reducedBaseCents: 4_250_000, normalBaseCents: 5_750_000, reducedTaxCents: 637_500, normalTaxCents: 1_437_500, taxCents: 2_075_000 })
    }
  })

  it('prorates the ceiling and annualizes the turnover of a short exercice', () => {
    expect(corporateTax({ asOf: '2027-06-30', taxableProfitCents: 3_000_049, turnoverCents: 600_000_000, length: { months: 6 }, ...sme })).toMatchObject({ roundedProfitCents: 3_000_000, turnoverTwelveMonthsCents: 1_200_000_000, reducedRateApplies: false, reducedRateCeilingCents: 2_125_000, taxCents: 750_000 })
  })

  it('keeps 10 000 000 € of turnover inside the reduced rate (n’excédant pas)', () => {
    expect(corporateTax({ asOf: '2026-12-31', taxableProfitCents: 100_000, turnoverCents: 1_000_000_000, ...year, ...sme })).toMatchObject({ reducedRateApplies: true })
    expect(corporateTax({ asOf: '2026-12-31', taxableProfitCents: 100_000, turnoverCents: 1_000_000_001, ...year, ...sme })).toMatchObject({ reducedRateApplies: false })
  })

  it('rounds the profit to the euro, 0,50 € counting for one, and taxes nothing on a loss', () => {
    expect(corporateTax({ asOf: '2027-12-31', taxableProfitCents: 1_050, turnoverCents: 0, length: { days: 365 }, ...sme })).toMatchObject({ roundedProfitCents: 1_100 })
    expect(corporateTax({ asOf: '2027-12-31', taxableProfitCents: 1_049, turnoverCents: 0, length: { days: 365 }, ...sme })).toMatchObject({ roundedProfitCents: 1_000 })
    expect(corporateTax({ asOf: '2027-12-31', taxableProfitCents: -500_000, turnoverCents: 0, ...year, ...sme })).toMatchObject({ taxCents: 0 })
  })

  it('handles profits above 2^31 cents exactly', () => {
    expect(corporateTax({ asOf: '2027-12-31', taxableProfitCents: 5_000_000_000, turnoverCents: 40_000_000_000, length: { days: 365 }, capitalFullyPaidUp: true, heldByNaturalPersons75: false })).toMatchObject({ taxCents: 1_250_000_000 })
    const big = applied(corporateTax({ asOf: '2026-12-31', taxableProfitCents: 123_456_789_012, turnoverCents: 0, ...year, ...sme }))
    expect(big.taxCents).toBe(637_500 + Math.round(((123_456_789_000 - 4_250_000) * 0.25) / 100) * 100)
  })

  it('matches lib/corporate-tax on twelve-month exercices, on both sides of 2027', () => {
    for (const asOf of ['2026-12-31', '2027-12-31']) {
      for (const profit of [0, 99, 150, 4_249_950, 4_250_000, 4_250_049, 12_345_678, 987_654_321, 2 ** 33 + 17]) {
        for (const reduced of [true, false]) {
          const rounded = Math.round(profit / 100) * 100
          const r = applied(corporateTax({ asOf, taxableProfitCents: profit, turnoverCents: 0, ...year, capitalFullyPaidUp: reduced, heldByNaturalPersons75: true }))
          expect(r.taxCents, `${asOf}, profit ${profit}, reduced ${reduced}`).toBe(taxAtRates(rounded, reduced, REDUCED_RATE_PROFIT_CEILING_CENTS).taxCents)
        }
      }
    }
  })
})

describe('maxPaymentDueDate (Code de commerce art. L441-10, I)', () => {
  it('answers "no rule" before 2019-04-26', () => {
    expect(maxPaymentDueDate({ asOf: '2019-04-25' })).toEqual({ applicable: false, asOf: '2019-04-25' })
  })

  it('takes the latest of 60 days and the two readings of 45 days end of month', () => {
    expect(maxPaymentDueDate({ asOf: '2026-01-10' })).toMatchObject({ version: 'Ccom2019', sixtyDays: '2026-03-11', fortyFiveDaysThenEndOfMonth: '2026-02-28', endOfMonthThenFortyFiveDays: '2026-03-17', maxDueDate: '2026-03-17' })
    expect(maxPaymentDueDate({ asOf: '2028-02-29' })).toMatchObject({ sixtyDays: '2028-04-29', fortyFiveDaysThenEndOfMonth: '2028-04-30', endOfMonthThenFortyFiveDays: '2028-04-14', maxDueDate: '2028-04-30' })
  })

  it('reads the 2019 version up to 2026-12-31 and the 2027 version after, 45 days for a periodic invoice', () => {
    expect(maxPaymentDueDate({ asOf: '2026-12-31' })).toMatchObject({ version: 'Ccom2019', maxDueDate: '2027-03-01' })
    expect(maxPaymentDueDate({ asOf: '2026-12-31', periodic: true })).toMatchObject({ version: 'Ccom2019', maxDueDate: '2027-02-14' })
    const r = applied(maxPaymentDueDate({ asOf: '2027-01-01', periodic: true }))
    expect(r).toMatchObject({ version: 'Ccom2027', maxDueDate: '2027-02-15' })
    expect(r.sources[0].url).toContain('LEGIARTI000054567689')
  })
})

describe('generated code is up to date (scripts/law/generate.sh)', () => {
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
