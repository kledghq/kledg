/**
 * The partial obligations of the CVAE, from the results of @kledg/law:
 * - the second relevé 1329-AC adjusting the first (boxes I, J, K, L; CGI
 *   art. 1679 septies; notice of the 1329-AC-SD 2026), from
 *   releveDAcompte of the Cvae1329ac modules;
 * - which declaration of results each relevé takes (the one required on the
 *   day of the payment), from Cgi_223.delaiDeclaration and Cgi_1679_septies.acomptesCvae;
 * - the liquidation through the instalments paid (1329-DEF, boxes I3, J3, M,
 *   N, O, lines 27 and 28);
 * - the line labels with their box letters;
 * - the CVAE facts of the deadline calendar (cvaeLiability, cvaeRate,
 *   cvaeInstalments).
 */

import { describe, expect, it } from 'vitest'
import * as Cgi_1679_septies from '@kledg/law/Cgi_1679_septies'
import * as Cgi_223 from '@kledg/law/Cgi_223'
import { date, isoDate, money } from '@kledg/law/valeurs'
import { computeCvae, cvaeAcomptes, cvaeInstalmentReferences, firstInstalmentAdjustment, splitCvaeInstalmentsPaid } from '../cvae'
import { cvaeBoxPlace, cvaeFormLine, cvaeFormLineLabel } from '../cvae-form-lines'
import { cvaeFactsOf } from '../cvae-deadline-facts.service'

const e = (euros: number) => Math.round(euros * 100)
const reference = (turnover: number, valueAdded: number) => ({ turnoverCents: e(turnover), turnoverAnnualCents: e(turnover), valueAddedCents: e(valueAdded) })
const period = (endDate: string, estimate = false) => ({ estimate, fiscalYears: [{ id: 'fy', year: Number(endDate.slice(0, 4)), startDate: '2025-02-01', endDate, isClosed: !estimate, inProgress: estimate }] })

describe('second relevé 1329-AC: adjustment of the first instalment (boxes I, J, K)', () => {
  it('adds the complement to the second instalment when the newer declaration raises the CVAE (box J)', () => {
    // June on 10 000 000 € of value added: 28 000 € of CVAE, 14 000 € (box L). September on 20 000 000 €: 56 000 € of CVAE,
    // box I 28 000 €, box J 28 000 - 14 000 = 14 000 €, box L 42 000 €; taxe additionnelle 9,23 %: 3 876,60 €, 3 877 €
    const acomptes = cvaeAcomptes(2026, e(20_000), reference(60_000_000, 10_000_000), { secondReference: reference(60_000_000, 20_000_000) })
    expect(acomptes).toMatchObject({ eachCents: e(14_000), totalCents: e(15_292) })
    expect(acomptes.second).toMatchObject({ adjusted: true, dueCents: e(28_000), increaseCents: e(14_000), decreaseCents: 0, eachCents: e(42_000), additionalTaxCents: e(3_877), totalCents: e(45_877), dispensed: false })
    // The relevé of September as @kledg/law fills it: lines 11 (I), 12 (J), 13 (K), 14 (L), 18 (P)
    expect(acomptes.second?.form1329Ac).toMatchObject({ millesime: 2026, lines: { '05': 20_000_000, '11': 28_000, '12': 14_000, '13': 0, '14': 42_000, '15': 3_877, '18': 45_877 } })
  })

  it('takes the overpayment off the second instalment when the newer declaration lowers it (box K), never below zero', () => {
    // September on 5 000 000 €: box I 7 000 €, box K 14 000 - 7 000 = 7 000 €, box L 0 €: nothing to pay
    const acomptes = cvaeAcomptes(2026, e(20_000), reference(60_000_000, 10_000_000), { secondReference: reference(60_000_000, 5_000_000) })
    expect(acomptes.second).toMatchObject({ adjusted: true, dueCents: e(7_000), increaseCents: 0, decreaseCents: e(7_000), eachCents: 0, totalCents: 0, dispensed: true })
    expect(acomptes.second?.form1329Ac?.lines).toMatchObject({ '11': 7_000, '12': 0, '13': 7_000, '14': 0 })
  })

  it('composes the adjustment from the articles for a year whose relevé @kledg/law does not hold', () => {
    const acomptes = cvaeAcomptes(2027, e(20_000), reference(60_000_000, 10_000_000), { secondReference: reference(60_000_000, 20_000_000) })
    expect(acomptes.second).toMatchObject({ adjusted: true, increaseCents: e(14_000), eachCents: e(42_000), form1329Ac: null })
    // Cgi_1679_septies.ajustementSecondAcompte of @kledg/law: box I on the newer value added against box L of June; box L of September I + J - K
    expect(firstInstalmentAdjustment(2027, e(20_000), e(14_000), e(28_000))).toEqual({ increaseCents: e(14_000), decreaseCents: 0, secondInstalmentCents: e(42_000) })
    expect(firstInstalmentAdjustment(2027, e(20_000), e(14_000), e(7_000))).toEqual({ increaseCents: 0, decreaseCents: e(7_000), secondInstalmentCents: 0 })
    // Amounts above 2^31 cents
    expect(firstInstalmentAdjustment(2027, e(90_000_000), e(30_000_000), e(45_000_000))).toEqual({ increaseCents: e(15_000_000), decreaseCents: 0, secondInstalmentCents: e(60_000_000) })
    expect(firstInstalmentAdjustment(2030, e(20_000), e(14_000), e(28_000))).toBeNull()
  })

  it('splits the instalments paid on the June and September relevés', () => {
    const acomptes = cvaeAcomptes(2026, e(20_000), reference(60_000_000, 10_000_000), { secondReference: reference(60_000_000, 20_000_000) })
    // 15 292 + 45 877 = 61 169 € paid: 14 000 + 42 000 € of CVAE, 1 292 + 3 877 € of taxe additionnelle
    expect(splitCvaeInstalmentsPaid(e(61_169), acomptes)).toEqual({ cvaeCents: e(56_000), additionalTaxCents: e(5_169), complementaryCents: 0 })
  })
})

describe('which declaration of results each relevé takes (CGI art. 1679 septies)', () => {
  it('takes the fiscal years closed in the year when their declaration is required before the payment', () => {
    const rules = Cgi_1679_septies.acomptesCvae({ dateAppreciationIn: date('2026-01-01'), cotisationAnneePrecedenteIn: money(0), cotisationDeReferenceIn: money(0) })
    expect([isoDate(rules.datePremierAcompte), isoDate(rules.dateSecondAcompte)]).toEqual(['2026-06-15', '2026-09-15'])
    // Closed on 31 January 2026: declared by 30 April (CGI art. 223, 1), before both relevés
    expect(isoDate(Cgi_223.delaiDeclaration({ dateAppreciationIn: date('2026-01-31') }).dateLimite)).toBe('2026-04-30')
    expect(cvaeInstalmentReferences(2026, period('2026-01-31'))).toEqual({ june: 'current', september: 'current', currentDeclarationDueOn: '2026-04-30' })
    // Closed on 31 March 2026: declared by 30 June, between the two: September adjusts June
    expect(cvaeInstalmentReferences(2026, period('2026-03-31'))).toEqual({ june: 'previous', september: 'current', currentDeclarationDueOn: '2026-06-30' })
    // Closed on 30 June or 31 December 2026: declared after both
    expect(cvaeInstalmentReferences(2026, period('2026-06-30'))).toEqual({ june: 'previous', september: 'previous', currentDeclarationDueOn: '2026-09-30' })
    // A fiscal year still running is never a reference
    expect(cvaeInstalmentReferences(2026, period('2026-01-31', true))).toEqual({ june: 'previous', september: 'previous', currentDeclarationDueOn: null })
    expect(cvaeInstalmentReferences(2026, null)).toEqual({ june: 'previous', september: 'previous', currentDeclarationDueOn: null })
  })
})

describe('liquidation 1329-DEF through the instalments paid', () => {
  it('leaves the balance to pay (line 27) or the excess to refund (line 28) from the settlement of the law', () => {
    // 2026, no 1329-DEF held: 28 000 € of CVAE and 2 584 € of taxe additionnelle due, 30 000 € and 3 000 € paid: 2 416 € refunded
    const year = { year: 2026, turnoverCents: e(60_000_000), turnoverAnnualCents: e(60_000_000), valueAddedCents: e(10_000_000) }
    expect(computeCvae({ ...year, instalmentsPaid: { cvaeCents: e(30_000), additionalTaxCents: e(3_000), complementaryCents: 0 } }).settlement).toEqual({
      cvae: { dueCents: e(28_000), paidCents: e(30_000), balanceCents: 0, excessCents: e(2_000) },
      additionalTax: { dueCents: e(2_584), paidCents: e(3_000), balanceCents: 0, excessCents: e(416) },
      complementary: { dueCents: 0, paidCents: 0, balanceCents: 0, excessCents: 0 },
      instalmentsPaidCents: e(33_000),
      totalBalanceCents: 0,
      totalExcessCents: e(2_416),
      toPayCents: 0,
      refundCents: e(2_416),
      fromForm: false,
    })
    // Nothing paid: all of it to pay
    expect(computeCvae(year).settlement).toMatchObject({ instalmentsPaidCents: 0, toPayCents: e(30_584), refundCents: 0 })
  })

  it('owes the cotisation minimum above 500 000 € of turnover when the rate rounds to nil (CGI art. 1586 septies, until 2023)', () => {
    const c = computeCvae({ year: 2021, turnoverCents: e(510_000), turnoverAnnualCents: e(510_000), valueAddedCents: e(200_000) })
    expect(c).toMatchObject({ taxable: true, ratePercent: 0, minimumApplied: true, cvaeCents: e(125), additionalTaxCents: e(4) })
    expect(c.settlement).toMatchObject({ toPayCents: e(129), fromForm: false })
  })

  it('reads lines 27 and 28 of the 1329-DEF of 2025 from liquidation of Cvae1329def_2025_declaration', () => {
    const acomptes = cvaeAcomptes(2025, e(20_000), reference(60_000_000, 10_000_000))
    // All the instalments paid, and 1 000 € more: the excess of line 28
    const paid = splitCvaeInstalmentsPaid(e(30_636), acomptes)
    const over = computeCvae({ year: 2025, turnoverCents: e(60_000_000), turnoverAnnualCents: e(60_000_000), valueAddedCents: e(10_000_000), instalmentsPaid: { ...paid, cvaeCents: paid.cvaeCents + e(1_000) } })
    expect(over.settlement).toMatchObject({ fromForm: true, instalmentsPaidCents: e(31_636), toPayCents: 0, refundCents: e(1_000) })
    const none = computeCvae({ year: 2025, turnoverCents: e(60_000_000), turnoverAnnualCents: e(60_000_000), valueAddedCents: e(10_000_000) })
    expect(none.settlement).toMatchObject({ fromForm: true, instalmentsPaidCents: 0, toPayCents: e(30_636), refundCents: 0 })
  })
})

describe('box letters of the forms', () => {
  it('labels each line with its box, as on the 1329-AC and the 1329-DEF', () => {
    expect(cvaeFormLine('1329-AC', 2026, '12')).toMatchObject({ box: 'J' })
    expect(cvaeFormLine('1329-AC', 2026, '13')).toMatchObject({ box: 'K' })
    expect(cvaeFormLineLabel('1329-AC', 2026, '14')).toMatch(/^Ligne 14, case L\u00a0: /)
    expect(cvaeFormLineLabel('1329-DEF', 2025, '28')).toMatch(/^Ligne 28, case Z\u00a0: /)
    // The wording is the form's, from the boxes of cvae-form-lines.ts
    expect(cvaeFormLineLabel('1329-AC', 2026, '12')).toBe('Ligne 12, case J\u00a0: Augmentation')
    expect(cvaeFormLine('1329-AC', 2025, '17')).toEqual({ box: 'O', label: 'Acompte de contribution complémentaire (L x 2 x 47,4 %)' })
    expect(cvaeFormLine('1329-AC', 2026, '17')).toMatchObject({ box: 'O', label: 'CADRE RÉSERVÉ' })
    expect(cvaeFormLineLabel('1329-DEF', 2025, '99')).toBe('Ligne 99')
  })

  it('places the boxes the user fills on the form of the year, else the nearest one held', () => {
    expect(cvaeBoxPlace('1329-DEF', 2025, 'G')).toBe('ligne 09, case G')
    expect(cvaeBoxPlace('1329-DEF', 2025, 'J0')).toBe('case J0')
    expect(cvaeBoxPlace('1329-AC', 2026, 'M0')).toBe('case M0')
    // 2028: no 1329-DEF held, the letters of the nearest millésime
    expect(cvaeBoxPlace('1329-DEF', 2028, 'Y')).toBe('ligne 27, case Y')
    expect(cvaeBoxPlace('1329-DEF', 2025, 'M0')).toBeNull()
  })
})

describe('CVAE facts of the deadline calendar', () => {
  const figures = (turnover: number, estimate = false) => () => ({ period: { fiscalYears: [], months: 12, days: 365, estimate } as never, turnoverCents: e(turnover), turnoverAnnualCents: e(turnover) })
  const cvae = (byYear: Record<number, number>) => async (year: number) => (year in byYear ? { cvaeCents: e(byYear[year]), estimate: false } : null)

  it('makes the 1330, the 1329-DEF and the instalments appear from the books', async () => {
    // 60 000 000 € of turnover, 28 000 € of CVAE in 2025: 1330 and 1329-DEF due in 2026, instalments too
    expect(await cvaeFactsOf(2026, figures(60_000_000), cvae({ 2025: 28_000, 2026: 28_000 }))).toEqual({ declaration: true, liquidation: true, instalments: true })
    // 100 000 € of turnover: under the threshold of art. 1586 ter, nothing due; the CVAE of 2025 under 1 500 €
    expect(await cvaeFactsOf(2026, figures(100_000), cvae({ 2025: 0 }))).toEqual({ declaration: false, liquidation: false, instalments: false })
    // 400 000 €: the 1330 is due, the CVAE is nil (art. 1586 quater, nil rate up to 500 000 €)
    expect(await cvaeFactsOf(2026, figures(400_000), cvae({ 2025: 0 }))).toEqual({ declaration: true, liquidation: false, instalments: false })
  })

  it('leaves to the settings what a running year cannot settle yet', async () => {
    // A running year under the threshold: maybe later, so unknown; above it: already due
    expect(await cvaeFactsOf(2027, figures(100_000, true), cvae({}))).toEqual({ declaration: null, liquidation: null, instalments: null })
    expect(await cvaeFactsOf(2027, figures(60_000_000, true), cvae({ 2027: 28_000 }))).toMatchObject({ declaration: true, liquidation: true, instalments: null })
    // No figures at all
    expect(await cvaeFactsOf(2026, () => null, cvae({}))).toEqual({ declaration: null, liquidation: null, instalments: null })
    // Abolished from 2030 (loi n° 2025-127, art. 62): nothing
    expect(await cvaeFactsOf(2031, figures(60_000_000), cvae({}))).toEqual({ declaration: false, liquidation: false, instalments: false })
  })
})
