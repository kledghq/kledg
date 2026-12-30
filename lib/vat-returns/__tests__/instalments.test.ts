import { describe, expect, it } from 'vitest'
import * as Avis3514_2015_avis from '@kledg/law/Avis3514_2015_avis'
import * as Cgi_287 from '@kledg/law/Cgi_287'
import { absent, cents, date, money } from '@kledg/law/valeurs'
import { vatInstalmentsOfYear, type VatInstalmentFacts } from '../instalments'

const facts = (previousVatCents: number | null, more: Partial<VatInstalmentFacts> = {}): VatInstalmentFacts => ({ previousVatCents, source: previousVatCents === null ? null : 'entered', creditCents: null, reducedCents: {}, ...more })

describe('VAT instalments of the réel simplifié of a year (CGI art. 287, 3; Cgi_287.acomptesRegimeSimplifie, Avis3514_2015_avis)', () => {
  it('computes the July and December instalments on line 57 of the previous CA12', () => {
    const year = vatInstalmentsOfYear(2026, facts(500_000))
    const law = Cgi_287.acomptesRegimeSimplifie({ dateAppreciationIn: date('2026-01-01'), finExerciceTransitoireIn: absent, taxeDueExercicePrecedentIn: money(500_000) })
    expect(year).toMatchObject({ provided: true, exempt: false, previousVatEuros: 5_000, source: 'entered', thresholdEuros: 1_000, warnings: [] })
    expect(year.notices.map((n) => [n.month, n.percent, n.dueEuros, n.line03])).toEqual(law.acomptes.map((a) => [Number(a.moisAcompte), Number((a.partTaxe.num * BigInt(100)) / a.partTaxe.den), cents(a.montantAcompte) / 100, cents(a.montantAcompte) / 100]))
    expect(year.notices.map((n) => n.line03)).toEqual([2_750, 2_000])
  })

  it('has no instalment under 1 000 € of line 57, and does not decide without it', () => {
    expect(vatInstalmentsOfYear(2026, facts(99_900))).toMatchObject({ exempt: true, notices: [] })
    expect(vatInstalmentsOfYear(2026, facts(100_000))).toMatchObject({ exempt: false })
    expect(vatInstalmentsOfYear(2026, facts(null))).toMatchObject({ exempt: false, previousVatEuros: null, notices: [], source: null })
    expect(vatInstalmentsOfYear(2026, undefined)).toMatchObject({ provided: true, notices: [] })
  })

  it('has none from 2027: the réel simplifié is abolished', () => {
    expect(vatInstalmentsOfYear(2027, facts(500_000))).toMatchObject({ provided: false, notices: [] })
  })

  it('sets the credit of line 52 against the instalments and warns about a reduction with its surcharge', () => {
    const year = vatInstalmentsOfYear(2026, facts(500_000, { creditCents: 300_000, reducedCents: { 7: null, 12: 150_000 } }))
    expect(year.creditEuros).toBe(3_000)
    expect(year.notices.map((n) => [n.line01, n.line02, n.line03, n.reducedEuros])).toEqual([
      [2_750, 3_000, 0, null],
      [1_500, 250, 1_250, 1_500],
    ])
    const notice = Avis3514_2015_avis.avisDAcompte({ tvaDeLExercicePrecedentIn: money(500_000), acompteAttenduOuModuleIn: money(50_000), creditADeduireIn: money(0), tvaCollecteeDuSemestreIn: money(0), tvaDeductibleDuSemestreIn: money(0), remboursementDemandeIn: money(0) })
    expect(year.notices[1].reductionSurchargeEuros).toBe(cents(Avis3514_2015_avis.majorationDeRetard({ acompteIn: notice.ligne03 }).majoration) / 100)
    expect(year.warnings).toHaveLength(1)
    expect(year.warnings[0]).toContain('Acompte de décembre réduit à 1 500 € au lieu de 2 000 €')
    expect(year.warnings[0]).toContain('au moins 10 %')
    expect(year.warnings[0]).toContain('majorée de 25 € (CGI, art. 1731)')
    expect(year.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CGI, art. 287, 3', 'CGI, art. 1731']))
  })
})
