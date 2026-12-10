/**
 * lib/law is a copy of the law repository (kledghq/law), whose own tests
 * cover the rules. Here: the rules run in Kledg's build, give what Kledg's
 * hand-written code gives where both exist, and the copy is unedited.
 */
import { describe, expect, it } from 'vitest'

import { ca3Periodicity, corporateTax, franchiseEligibility, maxPaymentDueDate, type Applicable, type Dated } from '../index'
import * as Franchise from '../generated/Tva_franchise_en_base'
import * as Ca3 from '../generated/Tva_periodicite_ca3'
import * as Is from '../generated/Impot_societes_taux'
import * as Payment from '../generated/Commerce_delais_paiement'
import { taxAtRates, REDUCED_RATE_PROFIT_CEILING_CENTS } from '@/lib/corporate-tax/rules'
import { vendoredFiles } from '../../../scripts/law/vendor.mjs'
import vendor from '../vendor.json'

function applied<T>(r: Dated<T>): Applicable & T {
  if (!r.applicable) throw new Error(`no rule on ${r.asOf}`)
  return r
}

describe('Catala test scopes, run in Kledg (results of the Catala interpreter)', () => {
  for (const [module, tests] of Object.entries({ Tva_franchise_en_base: Franchise.__tests, Tva_periodicite_ca3: Ca3.__tests, Impot_societes_taux: Is.__tests, Commerce_delais_paiement: Payment.__tests })) {
    for (const [scope, run] of Object.entries(tests)) {
      it(`${module}.${scope}`, () => {
        expect(() => run()).not.toThrow()
      })
    }
  }
})

describe('the API as Kledg calls it', () => {
  it('reads each rule on its date and answers "no rule" before the first version', () => {
    expect(franchiseEligibility({ asOf: '2027-01-01', activity: 'general', previousYear: { allCents: 8_500_001, servicesCents: 0 }, currentYear: { allCents: 0, servicesCents: 0 } })).toMatchObject({ version: 'Cibs', eligible: false })
    expect(ca3Periodicity({ asOf: '2026-12-01', previousYearCents: 0, currentYearCents: 0, annualVatCents: 399_999 })).toMatchObject({ version: 'Cgi287_2026', periodicity: 'quarterly' })
    expect(maxPaymentDueDate({ asOf: '2026-01-10' })).toMatchObject({ version: 'Ccom2019', maxDueDate: '2026-03-17' })
    expect(corporateTax({ asOf: '2022-12-31', taxableProfitCents: 1, turnoverCents: 0, length: { months: 12 }, capitalFullyPaidUp: true, heldByNaturalPersons75: true })).toEqual({ applicable: false, asOf: '2022-12-31' })
  })

  it('corporateTax matches lib/corporate-tax on twelve-month exercices, on both sides of 2027', () => {
    for (const asOf of ['2026-12-31', '2027-12-31']) {
      for (const profit of [0, 99, 150, 4_249_950, 4_250_000, 4_250_049, 12_345_678, 987_654_321, 2 ** 33 + 17]) {
        for (const reduced of [true, false]) {
          const rounded = Math.round(profit / 100) * 100
          const r = applied(corporateTax({ asOf, taxableProfitCents: profit, turnoverCents: 0, length: { months: 12 }, capitalFullyPaidUp: reduced, heldByNaturalPersons75: true }))
          expect(r.taxCents, `${asOf}, profit ${profit}, reduced ${reduced}`).toBe(taxAtRates(rounded, reduced, REDUCED_RATE_PROFIT_CEILING_CENTS).taxCents)
        }
      }
    }
  })
})

describe('lib/law is the unedited copy of the law repository (scripts/law/sync.sh)', () => {
  it('records its source and compiler', () => {
    expect(vendor.source).toMatch(/^kledghq\/law@[0-9a-f]{7,}$/)
    expect(vendor.compiler).toMatch(/^kledghq\/catala@[0-9a-f]{7,}$/)
  })

  it('holds exactly the files copied, unchanged', () => {
    expect(vendoredFiles()).toEqual(vendor.files)
  })
})
