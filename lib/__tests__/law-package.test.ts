/**
 * @kledg/law (kledghq/law): rules written in Catala next to the articles
 * they apply, compiled to TypeScript. Its own tests run the Catala test
 * scopes and check the generated code is up to date. Here: the package runs
 * in Kledg's build, and gives what Kledg's hand-written code gives where
 * both exist, since Kledg calls it (issue #253).
 */
import { describe, expect, it } from 'vitest'

import * as Cgi_219 from '@kledg/law/Cgi_219'
import { cents, date, integer, money, textInForce, UNIT, absent, isoDate } from '@kledg/law/valeurs'
import * as Cibs_l233_3 from '@kledg/law/Cibs_l233_3'
import * as Cgi_287 from '@kledg/law/Cgi_287'
import * as Ccom_l441_10 from '@kledg/law/Ccom_l441_10'
import { reducedRateCeiling, taxAtRates } from '@/lib/corporate-tax/rules'

describe('@kledg/law as Kledg calls it', () => {
  it('reads each rule on its date and answers "no rule" before the first version', () => {
    const turnover = (all: number) => ({ toutesOperations: money(all), prestationsDeServices: money(0), operationsMetiers: money(0), autresOperations: money(0) })
    expect(textInForce(Cibs_l233_3, '2027-01-01')?.version).toBe('Cibs')
    expect(textInForce(Cibs_l233_3, '2026-12-31')).toBeNull()
    expect(Cibs_l233_3.entrepriseFranchisee({ dateAppreciationIn: date('2027-01-01'), activiteIn: Cibs_l233_3.Activite.Generale(UNIT), territoireIn: true, renonciationIn: false, chiffreAffairesAnneePrecedenteIn: turnover(8_500_001), chiffreAffairesAnneeEnCoursIn: turnover(0), debutActiviteIn: absent }).franchisee).toBe(false)
    expect(textInForce(Cgi_287, '2026-12-01')?.version).toBe('Cgi287_2026')
    expect(Cgi_287.periodiciteCA3({ dateAppreciationIn: date('2026-12-01'), chiffreAffairesAnneePrecedenteIn: money(0), chiffreAffairesAnneeEnCoursIn: money(0), taxeExigibleAnnuelleIn: money(399_999), optionMensuelleIn: false }).periodicite.tag).toBe('Trimestrielle')
    expect(textInForce(Ccom_l441_10, '2026-01-10')?.version).toBe('Ccom2019')
    expect(isoDate(Ccom_l441_10.delaiMaximalPaiement({ dateAppreciationIn: date('2026-01-10'), facturePeriodiqueIn: false }).echeanceMaximale)).toBe('2026-03-17')
    expect(textInForce(Cgi_219, '2022-12-31')).toBeNull()
    expect(textInForce(Cgi_219, '2026-12-31')).toMatchObject({ version: 'Cgi219_2026', text: { url: expect.stringMatching(/^https:\/\/www\.legifrance\.gouv\.fr\//) } })
  })

  it('cites the articles it applies', () => {
    expect(textInForce(Ccom_l441_10, '2026-01-10')?.text?.url).toMatch(/^https:\/\/www\.legifrance\.gouv\.fr\//)
  })

  it('taxAtRates of lib/corporate-tax taxes at the rates of Cgi_219.impotSurLesSocietes, on both sides of 2027', () => {
    for (const asOf of ['2026-12-31', '2027-12-31']) {
      // 42 500 € at 15 % and 85 899 346,09 € at 25 %, rounded to the euro.
      expect(taxAtRates(asOf, 2 ** 33 + 17 + 4_250_000, true, reducedRateCeiling(asOf)).taxCents).toBe(2_148_121_200)
      const r = Cgi_219.impotSurLesSocietes({ dateAppreciationIn: date(asOf), beneficeImposableIn: money(2 ** 33 + 17 + 4_250_000), chiffreAffairesIn: money(0), dureeExerciceIn: Cgi_219.DureeExercice.MoisEntiers(integer(12)), capitalEntierementLibereIn: true, detentionPersonnesPhysiquesIn: true })
      expect(cents(r.impot)).toBe(2_148_121_200)
    }
  })
})
