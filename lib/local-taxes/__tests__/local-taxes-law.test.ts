/**
 * Local taxes against the Catala rules of @kledg/law (GAPS 72 to 75):
 * - cotisation minimum of the CFE: bands, limits of the minimum base and
 *   exemption of CGI art. 1647 D, I, 1 on the turnover brought to twelve
 *   months (`Cgi_1647_d.baseMinimum`);
 * - CVAE laid out as the forms: the boxes of the 1329-DEF of 2024 and 2025
 *   and of the 1329-AC-SD of 2025 and 2026, read from @kledg/law, the
 *   articles the other years; whole euros, taxe additionnelle of CGI art.
 *   1600, III (13,84 % in 2025, 9,23 % in 2026 and 2027, 13,84 % in 2028,
 *   27,68 % in 2029: BOI-IF-AUT-10 §380), contribution complémentaire of
 *   2025, no payment of an instalment of 750 € at most;
 * - years 2014 to 2023, a negative value added, the turnover brought to a
 *   full year (art. 1586 quinquies, II), the plafonnement and its floor
 *   (art. 1647 B sexies, IV);
 * - the Legifrance versions cited, those in force on 13 December 2026.
 */

import { describe, expect, it } from 'vitest'
import * as Cgi_1586_quater from '@kledg/law/Cgi_1586_quater'
import * as Cgi_1586_quinquies from '@kledg/law/Cgi_1586_quinquies'
import * as Cgi_1586_sexies from '@kledg/law/Cgi_1586_sexies'
import * as Cgi_1647_b_sexies from '@kledg/law/Cgi_1647_b_sexies'
import * as Cgi_1647_d from '@kledg/law/Cgi_1647_d'
import * as Cgi_1679_quinquies from '@kledg/law/Cgi_1679_quinquies'
import * as Cgi_1679_septies from '@kledg/law/Cgi_1679_septies'
import { cents, date, integer, isoDate, money, textInForce } from '@kledg/law/valeurs'
import { RULES } from '@/lib/deadlines/rules'
import { cfeAcompteOf, cfeMinimum } from '../cfe'
import {
  computeCvae,
  cvaeAcomptes,
  cvaeAdditionalTaxRateLabel,
  cvaeMaxRateLabel,
  cvaeYearStatus,
  plafonnementEstimate,
  plafonnementRate,
  roundToEuro,
  splitCvaeInstalmentsPaid,
} from '../cvae'
import { annualize, annualizedByDays, cvaeTurnoverFullYear } from '../period'
import { LOCAL_TAX_SOURCES } from '../sources'
import { cite, type Citation } from '@/lib/law/text-source'

const e = (euros: number) => Math.round(euros * 100)
const cvae = (year: number, turnover: number, valueAdded: number) => computeCvae({ year, turnoverCents: e(turnover), turnoverAnnualCents: e(turnover), valueAddedCents: e(valueAdded) })

describe('CFE: cotisation minimum (CGI art. 1647 D, I, 1)', () => {
  it('tests the exemption of 5 000 € on the turnover brought to twelve months', () => {
    expect(cfeMinimum(2026, e(5_000))).toMatchObject({ exempt: true, band: 1, turnoverTwelveMonthsCents: e(5_000) })
    expect(cfeMinimum(2026, e(5_000.01))).toMatchObject({ exempt: false, band: 1 })
    // 3 000 € over six months is 6 000 € over twelve: not exempt, where the raw turnover would be
    expect(cfeMinimum(2026, e(3_000), 6)).toMatchObject({ exempt: false, turnoverTwelveMonthsCents: e(6_000) })
    // Over eighteen months: 9 000 € is 6 000 €, 7 500 € is 5 000 €
    expect(cfeMinimum(2026, e(9_000), 18)).toMatchObject({ exempt: false, turnoverTwelveMonthsCents: e(6_000) })
    expect(cfeMinimum(2026, e(7_500), 18)).toMatchObject({ exempt: true, turnoverTwelveMonthsCents: e(5_000) })
    expect(cfeMinimum(2026, e(-10))).toMatchObject({ exempt: true, band: 1 })
    const law = Cgi_1647_d.baseMinimum({ dateAppreciationIn: date('2026-12-31'), chiffreAffairesIn: money(e(3_000)), dureeMoisIn: integer(6) })
    expect([law.exonere, cents(law.chiffreAffairesSurDouzeMois)]).toEqual([false, e(6_000)])
  })

  it('puts the turnover in one of the six bands and gives the limits of its minimum base', () => {
    const limits = (turnover: number, year = 2026) => {
      const m = cfeMinimum(year, e(turnover))
      return m && [m.band, m.baseFloorCents / 100, m.baseCeilingCents / 100]
    }
    // Version of 1 July 2026 (LEGIARTI000054373077)
    expect(limits(10_000)).toEqual([1, 250, 597])
    expect(limits(10_000.01)).toEqual([2, 250, 1_194])
    expect(limits(32_600.01)).toEqual([3, 250, 2_509])
    expect(limits(100_000.01)).toEqual([4, 250, 4_183])
    expect(limits(250_000.01)).toEqual([5, 250, 5_974])
    expect(limits(500_000)).toEqual([5, 250, 5_974])
    expect(limits(500_000.01)).toEqual([6, 250, 7_769])
    expect(limits(90_000_000)).toEqual([6, 250, 7_769]) // above 2^31 cents
    // 2025: version of 19 June 2025; 2023: the table BOI-IF-CFE-20-20-40-10 §150 gives "au 1er janvier 2023"
    expect(limits(8_000, 2025)).toEqual([1, 247, 589])
    expect(limits(8_000, 2023)).toEqual([1, 237, 565])
    expect(limits(600_000, 2023)).toEqual([6, 237, 7_349])
    // A year whose table is not published yet takes the latest one
    expect(limits(8_000, 2028)).toEqual([1, 250, 597])
    expect(cfeMinimum(2026, e(8_000))?.source.url).toBe(cite(LOCAL_TAX_SOURCES.cgi1647D, '2026-12-31')?.url)
    expect(cfeMinimum(2013, e(8_000))).toBeNull()
  })

  it('computes the acompte of art. 1679 quinquies, above 2^31 cents too', () => {
    const cases: Array<[number, number]> = [
      [0, 0],
      [e(2_999.99), 0],
      [e(3_000), e(1_500)],
      [e(3_000.98), e(1_500)],
      [e(3_000.99), e(1_500)],
      [e(3_001), e(1_501)],
      [e(4_321.15), e(2_161)],
      [e(85_899_345.92), e(42_949_673)],
      [8_589_934_593, e(42_949_673)],
    ]
    for (const [previous, acompte] of cases) expect(cfeAcompteOf(2026, previous), String(previous)).toBe(acompte)
    // No version of the article before 2011
    expect(cfeAcompteOf(2010, e(5_000))).toBeNull()
    // Paid by 15 June; the balance is payable from 1 December
    const law = Cgi_1679_quinquies.acompteCfe({ dateAppreciationIn: date('2026-01-01'), cotisationAnneePrecedenteIn: money(e(3_000)) })
    expect([law.dateLimiteConnue && isoDate(law.dateLimiteAcompte), isoDate(law.dateExigibiliteSolde)]).toEqual(['2026-06-15', '2026-12-01'])
  })
})

describe('CVAE: years held and thresholds', () => {
  it('covers 2014 to 2029, the years the Catala rules hold', () => {
    expect([2013, 2014, 2023, 2024, 2029, 2030].map(cvaeYearStatus)).toEqual(['not-covered', 'in-force', 'in-force', 'in-force', 'in-force', 'abolished'])
    expect([2013, 2020, 2022, 2023].map(cvaeMaxRateLabel)).toEqual([null, '1,50 %', '0,75 %', '0,375 %'])
    // 2023 at 0,375 %: no franchise then; taxe additionnelle of 6,92 % (37 500 x 6,92 % = 2 595 €)
    expect(cvae(2023, 60_000_000, 10_000_000)).toMatchObject({ status: 'in-force', rateLabel: '0,375 %', cvaeCents: e(37_500), minimumApplied: false, additionalTaxCents: e(2_595), additionalTaxRateLabel: '6,92 %', totalWithAdditionalTaxCents: e(40_095) })
    expect(cvae(2026, 60_000_000, 10_000_000).minimumApplied).toBe(false)
    // 2016: the rate of the taxe additionnelle was computed each year, Kledg does not hold it
    expect(cvae(2016, 60_000_000, 10_000_000)).toMatchObject({ cvaeCents: e(150_000), additionalTaxCents: null, additionalTaxRateLabel: null, totalWithAdditionalTaxCents: e(150_000) })
  })

  it('raises the CVAE to the cotisation minimum until 2023 (CGI art. 1586 septies: 250 €, 125 €, 63 €), the franchise from 2024', () => {
    // 1 300 000 € of turnover and 20 000 € of value added: a few euros of CVAE, nothing after the dégrèvement, so the minimum is due
    const small = (year: number) => cvae(year, 1_300_000, 20_000)
    expect([2014, 2020, 2021, 2022, 2023].map((y) => small(y).cvaeCents)).toEqual([e(250), e(250), e(125), e(125), e(63)])
    expect(small(2023)).toMatchObject({ taxable: true, minimumApplied: true, franchise: false })
    // The taxe additionnelle is a fraction of the CVAE due: 63 x 6,92 % = 4,36 €, 4 €
    expect(small(2023)).toMatchObject({ additionalTaxCents: e(4), totalWithAdditionalTaxCents: e(67) })
    // A negative value added owes the minimum too
    expect(cvae(2022, 2_700_000, -40_000)).toMatchObject({ grossCents: 0, cvaeCents: e(125), minimumApplied: true })
    // Not under 500 000 € of turnover: the article names the companies above it
    expect(cvae(2023, 400_000, 300_000)).toMatchObject({ taxable: false, cvaeCents: 0, minimumApplied: false })
    // A value added wholly exempt (box G covering box F) owes no minimum (notice of the 1329-DEF 2025, box I1)
    expect(computeCvae({ year: 2021, turnoverCents: e(60_000_000), turnoverAnnualCents: e(60_000_000), valueAddedCents: e(10_000_000), exemptionsCents: e(75_000) })).toMatchObject({ cvaeCents: 0, minimumApplied: false })
    // The settlement with wholeValueAddedExempt: the instalments paid come back as an excess (line 28), rounded to the euro as the form
    expect(computeCvae({ year: 2021, turnoverCents: e(60_000_000), turnoverAnnualCents: e(60_000_000), valueAddedCents: e(10_000_000), exemptionsCents: e(75_000), instalmentsPaid: { cvaeCents: e(100.5), additionalTaxCents: 0, complementaryCents: 0 } }).settlement).toMatchObject({
      cvae: { dueCents: 0, paidCents: e(101), balanceCents: 0, excessCents: e(101) },
      toPayCents: 0,
      refundCents: e(101),
      fromForm: false,
    })
    // 2018: the law gives no rate of the taxe additionnelle, the CVAE alone (I1 to I4), above 2^31 cents
    const y2018 = computeCvae({ year: 2018, turnoverCents: e(300_000_000), turnoverAnnualCents: e(300_000_000), valueAddedCents: e(100_000_000), instalmentsPaid: { cvaeCents: e(400_000), additionalTaxCents: 0, complementaryCents: 0 } })
    expect(y2018).toMatchObject({ cvaeCents: e(1_500_000), additionalTaxCents: null })
    expect(y2018.settlement).toMatchObject({ cvae: { dueCents: e(1_500_000), paidCents: e(400_000), balanceCents: e(1_100_000), excessCents: 0 }, additionalTax: null, toPayCents: e(1_100_000), refundCents: 0 })
    // A partial exemption leaving less than the minimum: raised to it
    expect(computeCvae({ year: 2021, turnoverCents: e(60_000_000), turnoverAnnualCents: e(60_000_000), valueAddedCents: e(10_000_000), exemptionsCents: e(74_950) })).toMatchObject({ cvaeCents: e(125), minimumApplied: true })
    // Above the minimum: untouched
    expect(cvae(2021, 60_000_000, 10_000_000)).toMatchObject({ cvaeCents: e(75_000), minimumApplied: false })
    // From 2024 the franchise: 63 € or less is not due, 64 € is
    expect(small(2024)).toMatchObject({ minimumApplied: false, cvaeCents: 0 })
  })

  it('declares above 152 500 € and pays with a rate above zero (CGI art. 1586 ter and quater)', () => {
    expect(cvae(2026, 152_500, 100_000)).toMatchObject({ declarationRequired: false, declarationThresholdCents: e(152_500), taxable: false })
    expect(cvae(2026, 152_500.01, 100_000)).toMatchObject({ declarationRequired: true, taxable: false })
    expect(cvae(2026, 500_000, 300_000)).toMatchObject({ declarationRequired: true, taxable: false })
    expect(cvae(2026, 800_000, 300_000)).toMatchObject({ declarationRequired: true, taxable: true })
    expect(cvae(2030, 800_000, 300_000)).toMatchObject({ status: 'abolished', declarationThresholdCents: null })
  })

  it('caps on the turnover of the period, rates on the turnover brought to twelve months (boxes A2 and A1)', () => {
    // Six months: 5 000 000 € of turnover, 10 000 000 € over twelve months; cap 80 % of 5 000 000 €
    const c = computeCvae({ year: 2026, turnoverCents: e(5_000_000), turnoverAnnualCents: e(10_000_000), valueAddedCents: e(4_500_000) })
    expect(c.valueAdded).toMatchObject({ capCents: e(4_000_000), capped: true, cents: e(4_000_000) })
    expect(c).toMatchObject({ ratePercent: 0.26, cvaeCents: e(10_400) })
  })

  it('keeps a negative value added as it is: no CVAE, and the value added is not shown as zero', () => {
    const c = cvae(2026, 2_700_000, -40_000.4)
    expect(c.valueAdded).toEqual({ beforeCapCents: e(-40_000), capCents: e(2_160_000), capped: false, cents: e(-40_000) })
    expect(c).toMatchObject({ taxable: true, grossCents: 0, cvaeCents: 0, additionalTaxCents: 0, totalWithAdditionalTaxCents: 0 })
    const law = Cgi_1586_sexies.plafondValeurAjoutee({ dateAppreciationIn: date('2026-01-01'), chiffreAffairesIn: money(e(2_700_000)), valeurAjouteeIn: money(e(-40_000)) })
    expect(cents(law.valeurAjouteeRetenue)).toBe(e(-40_000))
  })
})

describe('CVAE: taxe additionnelle (CGI art. 1600, III) and whole euros', () => {
  it('takes the rate of the year: 13,84 % in 2025, 9,23 % in 2026 and 2027, 13,84 % in 2028, 27,68 % in 2029', () => {
    expect([2023, 2024, 2025, 2026, 2027, 2028, 2029, 2030].map(cvaeAdditionalTaxRateLabel)).toEqual(['6,92 %', '9,23 %', '13,84 %', '9,23 %', '9,23 %', '13,84 %', '27,68 %', null])
    // Versions of CGI art. 1600, III, 1: 1,73 % from 2020 (LEGIARTI000041468876), 3,46 % for 2021 and 2022 (LEGIARTI000042908122),
    // 6,92 % for 2023 (LEGIARTI000046898530), 9,23 % for 2024 (LEGIARTI000048846993); 5,59 % "pour 2014" (LEGIARTI000028419613);
    // computed each year from 2015 to 2019, not held
    expect([2014, 2015, 2019, 2020, 2021, 2022].map(cvaeAdditionalTaxRateLabel)).toEqual(['5,59 %', null, null, '1,73 %', '3,46 %', '3,46 %'])
    // 2024: 28 000 € x 9,23 % = 2 584,40 €
    expect(cvae(2024, 60_000_000, 10_000_000)).toMatchObject({ cvaeCents: e(28_000), additionalTaxCents: e(2_584), totalWithAdditionalTaxCents: e(30_584) })
    // 60 000 000 € of turnover, 10 000 000 € of value added
    expect(cvae(2026, 60_000_000, 10_000_000)).toMatchObject({ cvaeCents: e(28_000), additionalTaxCents: e(2_584), additionalTaxRateLabel: '9,23 %', totalWithAdditionalTaxCents: e(30_584) }) // 2 584,40 €
    expect(cvae(2028, 60_000_000, 10_000_000)).toMatchObject({ cvaeCents: e(19_000), additionalTaxCents: e(2_630), totalWithAdditionalTaxCents: e(21_630) }) // 2 629,60 €
    expect(cvae(2029, 60_000_000, 10_000_000)).toMatchObject({ cvaeCents: e(9_000), additionalTaxCents: e(2_491), totalWithAdditionalTaxCents: e(11_491) }) // 2 491,20 €
    // Nothing to add when no CVAE is due: under 500 000 €, or under the franchise
    expect(cvae(2026, 500_000, 300_000)).toMatchObject({ additionalTaxCents: 0, totalWithAdditionalTaxCents: 0 })
    expect(cvae(2028, 1_300_000, 940_000)).toMatchObject({ franchise: true, additionalTaxCents: 0 })
  })

  it('liquidates 2025 as the 1329-DEF: taxe additionnelle on the CVAE alone, plus the contribution complémentaire', () => {
    // I1 19 000 €; J1 19 000 x 13,84 % = 2 629,60 €; L1 19 000 x 47,4 % = 9 006 €; line 27: 30 636 €
    expect(cvae(2025, 60_000_000, 10_000_000)).toMatchObject({ cvaeCents: e(19_000), additionalTaxCents: e(2_630), complementaryCents: e(9_006), totalCents: e(28_006), totalWithAdditionalTaxCents: e(30_636) })
    // The test of the Catala module of the form: 20 000 000 000 € of turnover, 16 000 000 000 € of value added
    expect(cvae(2025, 20_000_000_000, 16_000_000_000)).toMatchObject({ cvaeCents: e(30_400_000), additionalTaxCents: e(4_207_360), complementaryCents: e(14_409_600) })
  })

  it('works in whole euros, 0,50 counting for 1, as the forms do', () => {
    expect(roundToEuro(149, 2025)).toBe(100)
    expect(roundToEuro(150, 2025)).toBe(200)
    expect(roundToEuro(-150, 2025)).toBe(-200)
    expect(roundToEuro(858_993_459_250, 2025)).toBe(858_993_459_300)
    // Value added 1 234 567,49 € is 1 234 567 €; at 0,08 %: 987,65 €, 988 €; 9,23 %: 91,19 €, 91 €
    const c = computeCvae({ year: 2026, turnoverCents: 270_000_049, turnoverAnnualCents: 270_000_049, valueAddedCents: 123_456_749 })
    expect(c.valueAdded.cents).toBe(e(1_234_567))
    expect(c).toMatchObject({ grossCents: e(988), cvaeCents: e(988), additionalTaxCents: e(91), totalWithAdditionalTaxCents: e(1_079) })
  })

  // The boxes of the 1329-DEF of 2024 and 2025 come from the Cvae1329def modules, those of the relevé 1329-AC of 2025
  // and 2026 from the Cvae1329ac modules; the other years from the rules of the articles. Amounts above 2^31 cents too.
  it('liquidates 2025 and 2024 as the 1329-DEF of the year (boxes C, D, B, E, I1, J1, L1, line 27)', () => {
    // 60 000 000 € of turnover caps 55 000 000 € of value added at 51 000 000 € (85 %); 0,19 %: 96 900 €;
    // taxe additionnelle 13,84 %: 13 411 €; contribution complémentaire 47,4 %: 45 931 €
    expect(cvae(2025, 60_000_000, 55_000_000)).toMatchObject({
      valueAdded: { beforeCapCents: e(55_000_000), capCents: e(51_000_000), capped: true, cents: e(51_000_000) },
      ratePercent: 0.19,
      grossCents: e(96_900),
      degrevementCents: 0,
      cvaeCents: e(96_900),
      additionalTaxCents: e(13_411),
      complementaryCents: e(45_931),
      totalWithAdditionalTaxCents: e(156_242),
    })
    // D0, G 63,49 € (63 €), H 0,50 € (1 €) and J0: I1 = 104 500 - 64 = 104 436 €, L1 = 49 503 €, no taxe additionnelle
    const boxes = { noValueAddedCap: true, exemptionsCents: e(63.49), reductionCents: e(0.5), additionalTaxExempt: true }
    expect(computeCvae({ year: 2025, turnoverCents: e(60_000_000), turnoverAnnualCents: e(60_000_000), valueAddedCents: e(55_000_000), ...boxes })).toMatchObject({
      valueAdded: { beforeCapCents: e(55_000_000), capCents: 0, capped: false, cents: e(55_000_000) },
      grossCents: e(104_500),
      cvaeCents: e(104_436),
      additionalTaxCents: 0,
      complementaryCents: e(49_503),
      totalWithAdditionalTaxCents: e(153_939),
    })
    // 858 993 459,20 € of turnover, 400 000 000 € of value added, H 1 250,50 € (1 251 €): 760 000 - 1 251 = 758 749 €
    expect(computeCvae({ year: 2025, turnoverCents: e(858_993_459.2), turnoverAnnualCents: e(858_993_459.2), valueAddedCents: e(400_000_000), reductionCents: e(1_250.5) })).toMatchObject({
      valueAdded: { capCents: e(730_144_440), cents: e(400_000_000) },
      grossCents: e(760_000),
      cvaeCents: e(758_749),
      additionalTaxCents: e(105_011),
      complementaryCents: e(359_647),
      totalWithAdditionalTaxCents: e(1_223_407),
    })
    // 1 300 000 €: 0,02 % of 520 000 € is 104 €, under the dégrèvement of 125 €
    expect(cvae(2025, 1_300_000, 520_000)).toMatchObject({ ratePercent: 0.02, grossCents: e(104), degrevementCents: e(104), cvaeCents: 0, additionalTaxCents: 0, complementaryCents: 0 })
    // Turnover of seven months brought to 1 200 000,84 €: the rate on A1, the cap on A2 (80 % of 700 000 €)
    expect(computeCvae({ year: 2025, turnoverCents: e(700_000.49), turnoverAnnualCents: e(1_200_000.84), valueAddedCents: e(292_000.37) })).toMatchObject({
      valueAdded: { beforeCapCents: e(292_000), capCents: e(560_000), capped: false },
      ratePercent: 0.02,
      grossCents: e(58),
      cvaeCents: 0,
    })
    // 2024: 0,28 % of 10 000 000 €, G 520 €: 27 480 €; taxe additionnelle 9,23 %: 2 536 €; no contribution complémentaire
    expect(computeCvae({ year: 2024, turnoverCents: e(60_000_000), turnoverAnnualCents: e(60_000_000), valueAddedCents: e(10_000_000), exemptionsCents: e(520) })).toMatchObject({
      ratePercent: 0.28,
      grossCents: e(28_000),
      cvaeCents: e(27_480),
      additionalTaxCents: e(2_536),
      complementaryCents: 0,
      totalWithAdditionalTaxCents: e(30_016),
    })
    // The numbered lines of the 1329-DEF 2024: 07 (E), 09 (G), 11 (I1), 15 (J1), 20 to 23 (L1 to L4) blank in 2024; box K0 never ticked
    expect(computeCvae({ year: 2024, turnoverCents: e(60_000_000), turnoverAnnualCents: e(60_000_000), valueAddedCents: e(10_000_000), exemptionsCents: e(520) }).form1329Def).toMatchObject({
      millesime: 2024,
      lines: { '04': 0.28, '07': 28_000, '09': 520, '11': 27_480, '15': 2_536, '20': 0 },
      boxK0: false,
    })
    // No 1329-DEF held for 2026: no lines
    expect(computeCvae({ year: 2026, turnoverCents: e(60_000_000), turnoverAnnualCents: e(60_000_000), valueAddedCents: e(10_000_000) }).form1329Def).toBeNull()
    // 2024: 0,03 % of 520 000 € is 156 €, under the dégrèvement of 188 €
    expect(cvae(2024, 1_300_000, 520_000)).toMatchObject({ ratePercent: 0.03, grossCents: e(156), degrevementCents: e(156), cvaeCents: 0 })
  })

  it('asks the instalments of the relevé 1329-AC-SD of 2025 and 2026 (boxes L, M, P, line 19), the articles the other years', () => {
    const reference = (turnover: number, valueAdded: number, annual = turnover) => ({ turnoverCents: e(turnover), turnoverAnnualCents: e(annual), valueAddedCents: e(valueAdded) })
    // 96 900 € / 2 = 48 450 € in 2025, 13,84 %: 6 705 €; box O of September: 48 450 x 2 x 47,4 % = 45 931 €
    const of2025 = cvaeAcomptes(2025, e(1_500.01), reference(60_000_000, 55_000_000))
    expect(of2025).toMatchObject({ due: true, eachCents: e(48_450), additionalTaxCents: e(6_705), totalCents: e(55_155), dispensed: false, dispenseNotChecked: false, complementaryCents: e(45_931), complementaryDueOn: '2025-09-15' })
    // The numbered lines of the relevé of June: 14 (L), 15 (M), 18 (P); 17 (O) is the September relevé's; box N0 never ticked
    expect(of2025.form1329Ac).toMatchObject({ millesime: 2025, lines: { '01': 60_000_000, '05': 55_000_000, '14': 48_450, '15': 6_705, '17': 0, '18': 55_155 }, boxN0: false })
    // 0,28 % of 51 000 000 € = 142 800 € / 2 = 71 400 € in 2026, 9,23 %: 6 590 €; the same in 2027 from the articles
    const each = { due: true, eachCents: e(71_400), additionalTaxCents: e(6_590), totalCents: e(77_990), dispensed: false, dispenseNotChecked: false, complementaryCents: null, complementaryDueOn: null }
    expect(cvaeAcomptes(2026, e(1_500.01), reference(60_000_000, 55_000_000))).toEqual({ ...each, form1329Ac: { millesime: 2026, lines: expect.objectContaining({ '14': 71_400, '15': 6_590, '18': 77_990 }), boxN0: false }, second: expect.objectContaining({ adjusted: false, eachCents: e(71_400), form1329Ac: expect.objectContaining({ millesime: 2026 }) }) })
    expect(cvaeAcomptes(2027, e(1_500.01), reference(60_000_000, 55_000_000))).toEqual({ ...each, form1329Ac: null, second: expect.objectContaining({ adjusted: false, eachCents: e(71_400), form1329Ac: null }) })
    // Box G 520 € on each relevé, above 2^31 cents: (760 000 / 2) - 520 = 379 480 € in 2025
    expect(cvaeAcomptes(2025, e(1_500.01), reference(858_993_459.2, 400_000_000), { exemptionsCents: e(520) })).toMatchObject({ eachCents: e(379_480), additionalTaxCents: e(52_520), totalCents: e(432_000), complementaryCents: e(359_747) })
    expect(cvaeAcomptes(2026, e(1_500.01), reference(858_993_459.2, 400_000_000), { exemptionsCents: e(520) })).toMatchObject({ eachCents: e(559_480), additionalTaxCents: e(51_640), totalCents: e(611_120) })
    // 650 € with box M0: dispensed by line 19 in 2026, not checked in 2027
    const small = reference(2_700_000, 1_000_000, 4_628_571.43)
    expect(cvaeAcomptes(2026, e(1_500.01), small, { additionalTaxExempt: true })).toMatchObject({ eachCents: e(650), additionalTaxCents: 0, totalCents: e(650), dispensed: true, dispenseNotChecked: false })
    expect(cvaeAcomptes(2027, e(1_500.01), small, { additionalTaxExempt: true })).toMatchObject({ eachCents: e(650), totalCents: e(650), dispensed: false, dispenseNotChecked: true })
  })

  it('reads the boxes: a company exempt from the taxe additionnelle, exemptions, no cap of the value added', () => {
    const input = { year: 2026, turnoverCents: e(60_000_000), turnoverAnnualCents: e(60_000_000), valueAddedCents: e(10_000_000) }
    // J0: no taxe additionnelle, the CVAE is unchanged
    expect(computeCvae({ ...input, additionalTaxExempt: true })).toMatchObject({ cvaeCents: e(28_000), additionalTaxCents: 0, additionalTaxExempt: true, totalWithAdditionalTaxCents: e(28_000) })
    // G 8 000 € and H 1 000,50 € (1 001 €): I1 = 28 000 - 8 000 - 1 001 = 18 999 €; 9,23 %: 1 753,61 €, 1 754 €
    expect(computeCvae({ ...input, exemptionsCents: e(8_000), reductionCents: e(1_000.5) })).toMatchObject({ exemptionsCents: e(8_000), reductionCents: e(1_001), cvaeCents: e(18_999), additionalTaxCents: e(1_754), totalWithAdditionalTaxCents: e(20_753) })
    // G above F: nothing due, never negative
    expect(computeCvae({ ...input, exemptionsCents: e(30_000) })).toMatchObject({ cvaeCents: 0, additionalTaxCents: 0, totalWithAdditionalTaxCents: 0 })
    // F - G - H of 63 € or less: franchise
    expect(computeCvae({ ...input, exemptionsCents: e(27_937) })).toMatchObject({ cvaeCents: 0, franchise: true })
    expect(computeCvae({ ...input, exemptionsCents: e(27_936) })).toMatchObject({ cvaeCents: e(64), franchise: false })
    // D0: 60 000 000 € of turnover caps 55 000 000 € of value added at 51 000 000 € (85 %); not with the box
    const large = { ...input, valueAddedCents: e(55_000_000) }
    expect(computeCvae(large)).toMatchObject({ valueAdded: { capped: true, cents: e(51_000_000) }, cvaeCents: e(142_800) })
    expect(computeCvae({ ...large, noValueAddedCap: true })).toMatchObject({ valueAdded: { capCents: 0, capped: false, cents: e(55_000_000) }, cvaeCents: e(154_000) })
  })
})

describe('CVAE instalments (CGI art. 1679 septies, form 1329-AC-SD)', () => {
  const reference = (turnover: number, valueAdded: number) => ({ turnoverCents: e(turnover), turnoverAnnualCents: e(turnover), valueAddedCents: e(valueAdded) })
  const NONE = { eachCents: null, additionalTaxCents: null, totalCents: null, dispensed: false, dispenseNotChecked: false, complementaryCents: null, complementaryDueOn: null, form1329Ac: null, second: null }
  // Without a newer declaration between the two instalments, September repeats June (no box J nor K)
  const same = (each: number) => expect.objectContaining({ adjusted: false, increaseCents: 0, decreaseCents: 0, dueCents: e(each), eachCents: e(each) })

  it('asks two acomptes when last year’s CVAE exceeded 1 500 €, each with its taxe additionnelle', () => {
    expect(cvaeAcomptes(2026, e(1_500), reference(60_000_000, 10_000_000))).toEqual({ due: false, ...NONE })
    // 28 000 € of CVAE: 14 000 € each, plus 9,23 % = 1 292,20 €, 1 292 €
    expect(cvaeAcomptes(2026, e(1_500.01), reference(60_000_000, 10_000_000))).toEqual({ due: true, ...NONE, form1329Ac: expect.objectContaining({ millesime: 2026, boxN0: false }), eachCents: e(14_000), additionalTaxCents: e(1_292), totalCents: e(15_292), second: same(14_000) })
    // 2028: 19 000 €, 9 500 € each, plus 13,84 % = 1 314,80 €, 1 315 €
    expect(cvaeAcomptes(2028, e(20_000), reference(60_000_000, 10_000_000))).toMatchObject({ eachCents: e(9_500), additionalTaxCents: e(1_315), totalCents: e(10_815) })
    expect(cvaeAcomptes(2026, null, null)).toEqual({ due: null, ...NONE })
    expect(cvaeAcomptes(2026, e(2_000), null)).toMatchObject({ due: true, eachCents: null, totalCents: null })
    expect(cvaeAcomptes(2030, e(9_000), reference(60_000_000, 10_000_000))).toMatchObject({ due: false, eachCents: null })
    const law = Cgi_1679_septies.acomptesCvae({ dateAppreciationIn: date('2026-01-01'), cotisationAnneePrecedenteIn: money(e(1_500.01)), cotisationDeReferenceIn: money(e(28_000)) })
    expect([law.acomptesDus, cents(law.montantAcompte), cents(law.seuil)]).toEqual([true, e(14_000), e(1_500)])
  })

  it('takes the dégrèvement before halving, and dispenses from paying 750 € or less', () => {
    // 1 800 000 € and 1 440 000 € kept at 0,05 %: 720 €, minus 188 € = 532 €, 266 € each; plus 24,55 €, 25 €: 291 €
    expect(cvaeAcomptes(2026, e(1_600), reference(1_800_000, 1_500_000))).toEqual({ due: true, ...NONE, form1329Ac: expect.objectContaining({ millesime: 2026, boxN0: false }), eachCents: e(266), additionalTaxCents: e(25), totalCents: e(291), dispensed: true, second: same(266) })
    // 2 700 000 € and 1 717 000 € at 0,08 %: 1 373,60 €, 1 374 €; 687 € each, plus 63,41 €, 63 €: exactly 750 €
    expect(cvaeAcomptes(2026, e(1_600), reference(2_700_000, 1_717_000))).toEqual({ due: true, ...NONE, form1329Ac: expect.objectContaining({ millesime: 2026, boxN0: false }), eachCents: e(687), additionalTaxCents: e(63), totalCents: e(750), dispensed: true, second: same(687) })
    // 1 720 000 €: 1 376 €, 688 € each, plus 63,50 €, 64 €: 752 €, to pay
    expect(cvaeAcomptes(2026, e(1_600), reference(2_700_000, 1_720_000))).toEqual({ due: true, ...NONE, form1329Ac: expect.objectContaining({ millesime: 2026, boxN0: false }), eachCents: e(688), additionalTaxCents: e(64), totalCents: e(752), dispensed: false, second: same(688) })
  })

  it('applies the dispense of 750 € to 2024 to 2026, the years whose relevé says it, and flags the other years', () => {
    // Neither CGI art. 1679 septies nor another article holds the dispense: it is written on the relevés 1329-AC-SD 2024 to 2026 (line 19)
    expect(cvaeAcomptes(2024, e(1_600), reference(1_800_000, 1_500_000))).toMatchObject({ dispensed: true, dispenseNotChecked: false })
    expect(cvaeAcomptes(2025, e(1_600), reference(1_800_000, 1_500_000))).toMatchObject({ dispensed: true, dispenseNotChecked: false })
    expect(cvaeAcomptes(2027, e(1_600), reference(1_800_000, 1_500_000))).toMatchObject({ totalCents: e(291), dispensed: false, dispenseNotChecked: true })
    expect(cvaeAcomptes(2023, e(1_600), reference(1_800_000, 1_500_000))).toMatchObject({ dispensed: false, dispenseNotChecked: true })
    expect(cvaeAcomptes(2027, e(1_600), reference(2_700_000, 1_720_000))).toMatchObject({ totalCents: e(752), dispensed: false, dispenseNotChecked: false })
  })

  it('takes boxes G, H and M0 of the relevé', () => {
    // 14 000 € each, less G 2 000 € and H 500 €: 11 500 €; 9,23 %: 1 061,45 €, 1 061 €
    expect(cvaeAcomptes(2026, e(20_000), reference(60_000_000, 10_000_000), { exemptionsCents: e(2_000), reductionCents: e(500) })).toMatchObject({ eachCents: e(11_500), additionalTaxCents: e(1_061), totalCents: e(12_561) })
    expect(cvaeAcomptes(2026, e(20_000), reference(60_000_000, 10_000_000), { additionalTaxExempt: true })).toMatchObject({ eachCents: e(14_000), additionalTaxCents: 0, totalCents: e(14_000) })
    expect(cvaeAcomptes(2026, e(20_000), reference(60_000_000, 10_000_000), { exemptionsCents: e(20_000) })).toMatchObject({ eachCents: 0, totalCents: 0, dispensed: true })
  })

  it('deducts the instalments paid on the 1329-DEF (boxes I2, J2 and L2), split as the relevés of the year ask', () => {
    const acomptes = cvaeAcomptes(2025, e(20_000), reference(60_000_000, 10_000_000))
    // 2 x 9 500 € of CVAE, 2 x 1 315 € of taxe additionnelle and 9 006 € of contribution complémentaire: 30 636 € in all
    expect(splitCvaeInstalmentsPaid(e(30_636), acomptes)).toEqual({ cvaeCents: e(19_000), additionalTaxCents: e(2_630), complementaryCents: e(9_006) })
    // Half paid: half of each part; nothing computed: all to the CVAE
    expect(splitCvaeInstalmentsPaid(e(15_318), acomptes)).toEqual({ cvaeCents: e(9_500), additionalTaxCents: e(1_315), complementaryCents: e(4_503) })
    expect(splitCvaeInstalmentsPaid(e(1_000), { eachCents: null, additionalTaxCents: null, complementaryCents: null })).toEqual({ cvaeCents: e(1_000), additionalTaxCents: 0, complementaryCents: 0 })
    // The 1329-DEF 2025: lines 12 (I2), 16 (J2) and 21 (L2) take them, lines 13 (I3), 17 (J3) and 22 (L3) leave nothing to pay
    const paid = computeCvae({ year: 2025, turnoverCents: e(60_000_000), turnoverAnnualCents: e(60_000_000), valueAddedCents: e(10_000_000), instalmentsPaid: splitCvaeInstalmentsPaid(e(30_636), acomptes) })
    expect(paid.form1329Def?.lines).toMatchObject({ '11': 19_000, '12': 19_000, '13': 0, '15': 2_630, '16': 2_630, '17': 0, '20': 9_006, '21': 9_006, '22': 0 })
    // Without them, the whole of the year is left to pay
    expect(cvae(2025, 60_000_000, 10_000_000).form1329Def?.lines).toMatchObject({ '12': 0, '13': 19_000 })
  })

  it('asks the single instalment of the contribution complémentaire in 2025 (loi n° 2025-127, art. 62, V, F)', () => {
    // 2025: 19 000 € of CVAE retained for the second instalment, 9 500 € each; 100 % of the contribution: 19 000 x 47,4 % = 9 006 €
    expect(cvaeAcomptes(2025, e(20_000), reference(60_000_000, 10_000_000))).toMatchObject({ eachCents: e(9_500), additionalTaxCents: e(1_315), complementaryCents: e(9_006) })
    // Equal to box L1 of the 1329-DEF when the value added did not change
    expect(cvae(2025, 60_000_000, 10_000_000).complementaryCents).toBe(e(9_006))
    // Above 2^31 cents
    expect(cvaeAcomptes(2025, e(20_000), reference(20_000_000_000, 16_000_000_000)).complementaryCents).toBe(e(14_409_600))
    // No other year, and none when no instalment is due
    expect(cvaeAcomptes(2026, e(20_000), reference(60_000_000, 10_000_000)).complementaryCents).toBeNull()
    expect(cvaeAcomptes(2025, e(1_500), reference(60_000_000, 10_000_000)).complementaryCents).toBeNull()
  })
})

describe('turnover brought to a full year (CGI art. 1586 quinquies, II)', () => {
  it('counts in months, as the BOFiP example', () => {
    // BOI-CVAE-LIQ-10: 36 000 000 € over 21 months, x 12 / 21 = 20 571 428,57 €
    expect(cvaeTurnoverFullYear(2026, e(36_000_000), { months: 21, days: 639 })).toBe(e(20_571_428.57))
    expect(cvaeTurnoverFullYear(2026, e(300_000), { months: 6, days: 181 })).toBe(e(600_000))
    expect(cvaeTurnoverFullYear(2026, e(1_000_000), { months: 12, days: 365 })).toBe(e(1_000_000))
    // Above 2^31 cents: 8 589 934 593 cents over 7 months, x 12 / 7
    expect(cvaeTurnoverFullYear(2026, 8_589_934_593, { months: 7, days: 212 })).toBe(14_725_602_159)
    // Not in whole months: in days over 365
    expect(cvaeTurnoverFullYear(2026, e(292_000), { months: null, days: 292 })).toBe(e(365_000))
  })

  it('flags a period that is not in whole months, counted in days', () => {
    expect(annualizedByDays({ months: 6, days: 181 })).toBe(false)
    expect(annualizedByDays({ months: null, days: 366 })).toBe(false)
    // 15 March to 31 December
    expect(annualizedByDays({ months: null, days: 292 })).toBe(true)
    expect(annualize(e(292_000), { months: null, days: 292 })).toBe(e(365_000))
  })
})

describe('plafonnement of the CET (CGI art. 1647 B sexies)', () => {
  it('holds the rates before 2024 too, and caps the CFE alone from 2030', () => {
    expect([2012, 2020, 2021, 2022, 2023].map(plafonnementRate)).toEqual([3000, 3000, 2000, 2000, 1625])
    expect(plafonnementRate(2011)).toBeNull()
    expect(plafonnementEstimate(2030, e(20_000), e(800), e(1_000_000))).toEqual({ rate: 1250, ceilingCents: e(12_500), excessCents: e(7_500) })
  })

  it('never brings the contribution under the cotisation minimum (IV), and caps at zero for a negative value added', () => {
    // Excess 5 490 €, but a cotisation minimum of 18 000 € leaves 20 800 - 18 000 = 2 800 € to give back
    expect(plafonnementEstimate(2026, e(20_000), e(800), e(1_000_000), e(18_000))?.excessCents).toBe(e(2_800))
    expect(plafonnementEstimate(2026, e(20_000), e(800), e(1_000_000), e(21_000))?.excessCents).toBe(0)
    expect(plafonnementEstimate(2026, e(20_000), e(800), e(-50_000))).toEqual({ rate: 1531, ceilingCents: 0, excessCents: e(20_000) })
    // Above 2^31 cents, and equal to the Catala rule
    const law = Cgi_1647_b_sexies.plafonnement({ dateAppreciationIn: date('2026-01-01'), valeurAjouteeIn: money(e(2_000_000_000)), cotisationFonciereIn: money(e(40_000_000)), cotisationValeurAjouteeIn: money(e(5_600_000)), cotisationMinimumIn: money(0) })
    expect(plafonnementEstimate(2026, e(40_000_000), e(5_600_000), e(2_000_000_000))).toEqual({ rate: 1531, ceilingCents: e(30_620_000), excessCents: e(14_980_000) })
    expect([cents(law.plafond), cents(law.degrevement)]).toEqual([e(30_620_000), e(14_980_000)])
  })
})

describe('citations', () => {
  it('links the version of each article in force on 13 December 2026, the one @kledg/law reads', () => {
    const url = (module: Parameters<typeof textInForce>[0], day: string) => textInForce(module, day)?.text?.url ?? null
    const S = LOCAL_TAX_SOURCES
    const on = (source: Citation, day = '2026-12-13') => cite(source, day)?.url
    expect(on(S.cgi1647D, '2026-12-13')).toBe(url(Cgi_1647_d, '2026-12-13'))
    expect(on(S.cgi1647Bsexies, '2026-01-01')).toBe(url(Cgi_1647_b_sexies, '2026-01-01'))
    expect(on(S.cgi1647Bsexies, '2027-01-01')).toBe(url(Cgi_1647_b_sexies, '2027-01-01'))
    expect(on(S.cgi1586quater, '2026-01-01')).toBe(url(Cgi_1586_quater, '2026-01-01'))
    expect(on(S.cgi1586sexies, '2026-01-01')).toBe(url(Cgi_1586_sexies, '2026-01-01'))
    expect(on(S.cgi1586quinquies, '2026-01-01')).toBe(url(Cgi_1586_quinquies, '2026-01-01'))
    expect(on(S.cgi1679quinquies, '2026-01-01')).toBe(url(Cgi_1679_quinquies, '2026-01-01'))
    expect(on(S.cgi1679septies, '2026-01-01')).toBe(url(Cgi_1679_septies, '2026-01-01'))
    // Current versions read in the article files of kledg-law (codes/code_general_des_impots)
    expect(on(S.cgi1447)).toMatch(/LEGIARTI000053544997$/)
    expect(on(S.cgi1467)).toMatch(/LEGIARTI000048835773$/)
    expect(on(S.cgi1478)).toMatch(/LEGIARTI000053544711$/)
    expect(on(S.cgi1586septies)).toMatch(/LEGIARTI000048846991$/)
    expect(on(S.cgi1600)).toMatch(/LEGIARTI000053562172$/)
    // The last version that held a cotisation minimum (CVAE of 2023), read in LEGI: @kledg/law holds the version of 2024 only
    expect(on(S.cgi1586septies2023)).toMatch(/LEGIARTI000046875474$/)
    // The cap of the value added is the 7 of the I, not the VII (plus-values of the year of creation)
    expect(S.cgi1586sexies.label).toMatch(/1586 sexies, I, 7/)
  })

  it('cites the same versions in the calendar, and says when the balance of CFE is payable', () => {
    const S = LOCAL_TAX_SOURCES
    const on = (source: Citation) => cite(source, '2026-12-31')?.url
    const urls = (id: keyof typeof RULES) => RULES[id].sources.map((s) => s.url)
    expect(urls('cfe')).toEqual(expect.arrayContaining([on(S.cgi1679quinquies), on(S.cgi1478), S.bofipCfePayment.url]))
    expect(urls('cvae-solde')).toEqual(expect.arrayContaining([on(S.cgi1679septies), on(S.cgi1586septies), on(S.cgi1600)]))
    expect(urls('cvae-acompte')).toEqual(expect.arrayContaining([on(S.cgi1679septies), on(S.cgi1600), S.form1329AC.url]))
    expect(RULES.cfe.summary).toMatch(/exigible à partir du 1er décembre et payée au plus tard le 15 décembre/)
    expect(RULES['cvae-solde'].summary).toMatch(/taxe additionnelle/)
  })
})
