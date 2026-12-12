/**
 * @kledg/law (kledghq/law): rules written in Catala next to the articles
 * they apply, compiled to TypeScript. Its own tests run the Catala test
 * scopes and check the generated code is up to date. Here: the package runs
 * in Kledg's build, and gives what Kledg's hand-written code gives where
 * both exist, until each Kledg function is switched to it (issue #253).
 */
import { describe, expect, it } from 'vitest'

import { ca3Periodicity, corporateTax, franchiseEligibility, maxPaymentDueDate, type Applicable, type Dated } from '@kledg/law'
import { taxAtRates, REDUCED_RATE_PROFIT_CEILING_CENTS } from '@/lib/corporate-tax/rules'

function applied<T>(r: Dated<T>): Applicable & T {
  if (!r.applicable) throw new Error(`no rule on ${r.asOf}`)
  return r
}

describe('@kledg/law as Kledg calls it', () => {
  it('reads each rule on its date and answers "no rule" before the first version', () => {
    expect(franchiseEligibility({ asOf: '2027-01-01', activity: 'general', previousYear: { allCents: 8_500_001, servicesCents: 0 }, currentYear: { allCents: 0, servicesCents: 0 } })).toMatchObject({ version: 'Cibs', eligible: false })
    expect(ca3Periodicity({ asOf: '2026-12-01', previousYearCents: 0, currentYearCents: 0, annualVatCents: 399_999 })).toMatchObject({ version: 'Cgi287_2026', periodicity: 'quarterly' })
    expect(maxPaymentDueDate({ asOf: '2026-01-10' })).toMatchObject({ version: 'Ccom2019', maxDueDate: '2026-03-17' })
    expect(corporateTax({ asOf: '2022-12-31', taxableProfitCents: 1, turnoverCents: 0, length: { months: 12 }, capitalFullyPaidUp: true, heldByNaturalPersons75: true })).toEqual({ applicable: false, asOf: '2022-12-31' })
  })

  it('cites the articles it applies', () => {
    const r = applied(maxPaymentDueDate({ asOf: '2026-01-10' }))
    expect(r.sources.length).toBeGreaterThan(0)
    for (const s of r.sources) expect(s.url).toMatch(/^https:\/\/www\.legifrance\.gouv\.fr\//)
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
