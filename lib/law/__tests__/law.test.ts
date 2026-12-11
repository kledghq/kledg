/**
 * lib/law is a copy of the law repository (kledghq/law), whose own tests
 * cover the rules. Here: the rules run in Kledg's build, give what Kledg's
 * hand-written code gives where both exist, and the copy is unedited.
 */
import { describe, expect, it } from 'vitest'

import { ca3Periodicity, corporateTax, franchiseEligibility, maxPaymentDueDate, type Applicable, type Dated } from '../index'
import * as Cgi293B from '../generated/Cgi_293_b'
import * as CibsL2333 from '../generated/Cibs_l233_3'
import * as CibsL2339 from '../generated/Cibs_l233_9'
import * as CibsL23310 from '../generated/Cibs_l233_10'
import * as Ca3 from '../generated/Cgi_287'
import * as Is from '../generated/Cgi_219'
import * as Cgi1657 from '../generated/Cgi_1657'
import * as Payment from '../generated/Ccom_l441_10'
import { taxAtRates, REDUCED_RATE_PROFIT_CEILING_CENTS } from '@/lib/corporate-tax/rules'
import { vendoredFiles } from '../../../scripts/law/vendor.mjs'
import vendor from '../vendor.json'

function applied<T>(r: Dated<T>): Applicable & T {
  if (!r.applicable) throw new Error(`no rule on ${r.asOf}`)
  return r
}

describe('Catala test scopes, run in Kledg (results of the Catala interpreter)', () => {
  for (const [module, tests] of Object.entries({ Cgi_293_b: Cgi293B.__tests, Cibs_l233_3: CibsL2333.__tests, Cibs_l233_9: CibsL2339.__tests, Cibs_l233_10: CibsL23310.__tests, Cgi_287: Ca3.__tests, Cgi_219: Is.__tests, Cgi_1657: Cgi1657.__tests, Ccom_l441_10: Payment.__tests })) {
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
