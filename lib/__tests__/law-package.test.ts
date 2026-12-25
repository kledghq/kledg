/**
 * @kledg/law (kledghq/law): rules written in Catala next to the articles
 * they apply, compiled to TypeScript. Its own tests run the Catala test
 * scopes and check the generated code is up to date. Here: the package runs
 * in Kledg's build, and gives what Kledg's hand-written code gives where
 * both exist, since Kledg calls it (issue #253).
 */
import { describe, expect, it } from 'vitest'

import { ca3Periodicity, franchiseEligibility, maxPaymentDueDate, type Applicable, type Dated } from '@kledg/law'
import * as Cgi219 from '@kledg/law/Cgi_219'
import { cents, date, integer, money, textInForce } from '@kledg/law/valeurs'
import { reducedRateCeiling, taxAtRates } from '@/lib/corporate-tax/rules'

function applied<T>(r: Dated<T>): Applicable & T {
  if (!r.applicable) throw new Error(`no rule on ${r.asOf}`)
  return r
}

describe('@kledg/law as Kledg calls it', () => {
  it('reads each rule on its date and answers "no rule" before the first version', () => {
    expect(franchiseEligibility({ asOf: '2027-01-01', activity: 'general', previousYear: { allCents: 8_500_001, servicesCents: 0 }, currentYear: { allCents: 0, servicesCents: 0 } })).toMatchObject({ version: 'Cibs', eligible: false })
    expect(ca3Periodicity({ asOf: '2026-12-01', previousYearCents: 0, currentYearCents: 0, annualVatCents: 399_999 })).toMatchObject({ version: 'Cgi287_2026', periodicity: 'quarterly' })
    expect(maxPaymentDueDate({ asOf: '2026-01-10' })).toMatchObject({ version: 'Ccom2019', maxDueDate: '2026-03-17' })
    expect(textInForce(Cgi219, '2022-12-31')).toBeNull()
    expect(textInForce(Cgi219, '2026-12-31')).toMatchObject({ version: 'Cgi219_2026', text: { url: expect.stringMatching(/^https:\/\/www\.legifrance\.gouv\.fr\//) } })
  })

  it('cites the articles it applies', () => {
    const r = applied(maxPaymentDueDate({ asOf: '2026-01-10' }))
    expect(r.sources.length).toBeGreaterThan(0)
    for (const s of r.sources) expect(s.url).toMatch(/^https:\/\/www\.legifrance\.gouv\.fr\//)
  })

  it('taxAtRates of lib/corporate-tax taxes at the rates of Cgi_219.impotSurLesSocietes, on both sides of 2027', () => {
    for (const asOf of ['2026-12-31', '2027-12-31']) {
      // 42 500 € at 15 % and 85 899 346,09 € at 25 %, rounded to the euro.
      expect(taxAtRates(asOf, 2 ** 33 + 17 + 4_250_000, true, reducedRateCeiling(asOf)).taxCents).toBe(2_148_121_200)
      const r = Cgi219.impotSurLesSocietes({ dateAppreciationIn: date(asOf), beneficeImposableIn: money(2 ** 33 + 17 + 4_250_000), chiffreAffairesIn: money(0), dureeExerciceIn: Cgi219.DureeExercice.MoisEntiers(integer(12)), capitalEntierementLibereIn: true, detentionPersonnesPhysiquesIn: true })
      expect(cents(r.impot)).toBe(2_148_121_200)
    }
  })
})
