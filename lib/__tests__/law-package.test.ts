/**
 * @kledg/law (kledghq/law): rules written in Catala next to the articles
 * they apply, compiled to TypeScript. Its own tests run the Catala test
 * scopes and check the generated code is up to date. Here: the package runs
 * in Kledg's build, and gives what Kledg's hand-written code gives where
 * both exist, since Kledg calls it (issue #253).
 */
import { describe, expect, it } from 'vitest'

import { corporateTax, maxPaymentDueDate, type Applicable, type Dated } from '@kledg/law'
import * as CibsL2333 from '@kledg/law/Cibs_l233_3'
import * as Cgi287 from '@kledg/law/Cgi_287'
import { UNIT, absent, date, money, textInForce } from '@kledg/law/valeurs'
import { reducedRateCeiling, taxAtRates } from '@/lib/corporate-tax/rules'

function applied<T>(r: Dated<T>): Applicable & T {
  if (!r.applicable) throw new Error(`no rule on ${r.asOf}`)
  return r
}

describe('@kledg/law as Kledg calls it', () => {
  it('reads each rule on its date and answers "no rule" before the first version', () => {
    const turnover = (all: number) => ({ toutesOperations: money(all), prestationsDeServices: money(0), operationsMetiers: money(0), autresOperations: money(0) })
    expect(textInForce(CibsL2333, '2027-01-01')?.version).toBe('Cibs')
    expect(textInForce(CibsL2333, '2026-12-31')).toBeNull()
    expect(CibsL2333.entrepriseFranchisee({ dateAppreciationIn: date('2027-01-01'), activiteIn: CibsL2333.Activite.Generale(UNIT), territoireIn: true, renonciationIn: false, chiffreAffairesAnneePrecedenteIn: turnover(8_500_001), chiffreAffairesAnneeEnCoursIn: turnover(0), debutActiviteIn: absent }).franchisee).toBe(false)
    expect(textInForce(Cgi287, '2026-12-01')?.version).toBe('Cgi287_2026')
    expect(Cgi287.periodiciteCA3({ dateAppreciationIn: date('2026-12-01'), chiffreAffairesAnneePrecedenteIn: money(0), chiffreAffairesAnneeEnCoursIn: money(0), taxeExigibleAnnuelleIn: money(399_999), optionMensuelleIn: false }).periodicite.tag).toBe('Trimestrielle')
    expect(maxPaymentDueDate({ asOf: '2026-01-10' })).toMatchObject({ version: 'Ccom2019', maxDueDate: '2026-03-17' })
    expect(corporateTax({ asOf: '2022-12-31', taxableProfitCents: 1, turnoverCents: 0, length: { months: 12 }, capitalFullyPaidUp: true, heldByNaturalPersons75: true })).toEqual({ applicable: false, asOf: '2022-12-31' })
  })

  it('cites the articles it applies', () => {
    const r = applied(maxPaymentDueDate({ asOf: '2026-01-10' }))
    expect(r.sources.length).toBeGreaterThan(0)
    for (const s of r.sources) expect(s.url).toMatch(/^https:\/\/www\.legifrance\.gouv\.fr\//)
  })

  it('taxAtRates of lib/corporate-tax taxes at the rates of corporateTax, on both sides of 2027', () => {
    for (const asOf of ['2026-12-31', '2027-12-31']) {
      // 42 500 € at 15 % and 85 899 346,09 € at 25 %, rounded to the euro.
      expect(taxAtRates(asOf, 2 ** 33 + 17 + 4_250_000, true, reducedRateCeiling(asOf)).taxCents).toBe(2_148_121_200)
      expect(applied(corporateTax({ asOf, taxableProfitCents: 2 ** 33 + 17 + 4_250_000, turnoverCents: 0, length: { months: 12 }, capitalFullyPaidUp: true, heldByNaturalPersons75: true })).taxCents).toBe(2_148_121_200)
    }
  })
})
