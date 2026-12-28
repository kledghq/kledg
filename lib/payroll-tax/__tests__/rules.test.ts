/**
 * Taxe sur les salaires (CGI art. 231, 1679, 1679 A; BOI-TPS-TS-20-30,
 * BOI-TPS-TS-30, BOI-TPS-TS-40; notices 2501-SD 2025 and 2026, 2502-SD).
 */

import { describe, expect, it } from 'vitest'
import {
  annualDeclarationDate,
  appliedRatio,
  computePayrollTax,
  frequencyOf,
  isLiable,
  lineTaxes,
  nothingToFile,
  receiptsOf,
  releveDates,
  sectorRatios,
  withinFranchiseCeilings,
  franchiseCeilingsForPay,
  payrollTaxRates,
  payrollTaxYearRules,
  vatGroupExemption,
  vatGroupMemberRatioPercent,
  type PayrollTaxYearRules,
} from '../rules'
import { payrollTaxSources, vatGroupExemptionStart } from '../sources'
import * as Cgi_231 from '@kledg/law/Cgi_231'
import * as Cgi_231_a from '@kledg/law/Cgi_231_a'
import { UNIT, cents as centsOf, date, integer, money } from '@kledg/law/valeurs'

/** One employee's tax of 2026 (CGI art. 231, `Cgi_231.taxeIndividuelle`), with its higher bases. */
const onEmployee = (pay: number, territory: 'mainland' | 'guadeloupe_martinique_reunion' | 'guyane_mayotte' = 'mainland') => {
  const r = Cgi_231.taxeIndividuelle({ millesimeIn: integer(2026), territoireIn: ({ mainland: Cgi_231.Territoire.Metropole(UNIT), guadeloupe_martinique_reunion: Cgi_231.Territoire.GuadeloupeMartiniqueReunion(UNIT), guyane_mayotte: Cgi_231.Territoire.GuyaneMayotte(UNIT) })[territory], remunerationAnnuelleIn: money(pay) })
  return { applicable: r.seuilsConnus, firstHigherBaseCents: centsOf(r.basePremierTauxMajore), secondHigherBaseCents: centsOf(r.baseSecondTauxMajore), taxCents: centsOf(r.taxe) }
}

const amounts = (year: number): PayrollTaxYearRules | null => {
  const rules = payrollTaxYearRules(year)
  return rules ? { year, lowerCents: rules.lowerCents, upperCents: rules.upperCents, associationAbatementCents: rules.associationAbatementCents } : null
}
const Y2026 = amounts(2026) as PayrollTaxYearRules
const euro = (n: number) => n * 100

describe('barème', () => {
  it('has the thresholds and abattement of 2025 and 2026 (notices 2501-SD, art. 231, 2 bis, art. 1679 A)', () => {
    expect(amounts(2025)).toEqual({ year: 2025, lowerCents: euro(9_147), upperCents: euro(18_259), associationAbatementCents: euro(24_041) })
    expect(Y2026).toEqual({ year: 2026, lowerCents: euro(9_229), upperCents: euro(18_423), associationAbatementCents: euro(24_256) })
  })

  // GAPS 65: only 2025 and 2026 existed. Each year is read in the version of art. 231 and 1679 A that holds its amounts.
  it('knows the scale of each year from 2019, in the version of the articles of that year, and none before or after', () => {
    expect(amounts(2019)).toEqual({ year: 2019, lowerCents: euro(7_924), upperCents: euro(15_822), associationAbatementCents: euro(20_835) })
    expect(amounts(2023)).toEqual({ year: 2023, lowerCents: euro(8_573), upperCents: euro(17_114), associationAbatementCents: euro(22_535) })
    expect(amounts(2024)).toEqual({ year: 2024, lowerCents: euro(8_985), upperCents: euro(17_936), associationAbatementCents: euro(23_616) })
    expect(amounts(2018)).toBeNull()
    expect(amounts(2027)).toBeNull()
  })

  // GAPS 65: the sources cited art. 1679 A of 2024 under "24 256 € en 2026" and a version of art. 231 that ended on 1 July 2026.
  it('cites art. 231 and 1679 A in the version that holds the amounts of the year', () => {
    const of = (year: number) => Object.fromEntries(payrollTaxSources(year).map((s) => [s.url.slice(-20), s.label]))
    expect(of(2026).LEGIARTI000054370158).toMatch(/CGI, art\. 231 .*seuils de 2026\s: 9 229 € et 18 423 €/)
    expect(of(2026).LEGIARTI000054373070).toBe('CGI, art. 1679 A (abattement des associations, 24 256 € en 2026)')
    expect(of(2025).LEGIARTI000051764961).toMatch(/seuils de 2025\s: 9 147 € et 18 259 €/)
    expect(of(2025).LEGIARTI000053278878).toBe('CGI, art. 1679 A (abattement des associations, 24 041 € en 2025)')
    // A year without a scale falls back to the articles in force, without amounts.
    expect(of(2027).LEGIARTI000054373070).toBe('CGI, art. 1679 A (abattement des associations)')
    // Rates, franchise and décote read from @kledg/law, not written in the labels.
    expect(of(2024).LEGIARTI000049641628).toMatch(/taux de 4,25\s%, 8,50\s% et 13,60\s%\s; 2,95\s% et 2,55\s% outre-mer/)
    expect(of(2026).LEGIARTI000026950015).toMatch(/franchise de 1\s200\s€, décote jusqu’à 2\s040\s€/)
    expect(of(2027).LEGIARTI000054567345).toMatch(/^CGI, art\. 231 A/)
    // The start of art. 231 A (loi n° 2025-127, from 16 February 2025): the first day Cgi_231_a holds a version
    expect(vatGroupExemptionStart('2026-12-31')).toBe('2025-02-16')
    expect(vatGroupExemptionStart('2024-12-31')).toBeNull()
    expect(of(2026).LEGIARTI000051203013).toMatch(/depuis le 16 février 2025\)$/)
    expect(payrollTaxSources(2026).map((s) => s.url)).toEqual(expect.arrayContaining(['https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051203013', 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000026848794']))
  })

  it('reproduces example 5 of the 2502 notice: 15 300 + 1 549 + 26 831 = 43 680 €', () => {
    expect(lineTaxes(euro(360_000), euro(36_448), euro(286_964), payrollTaxRates(2026, 'mainland')!)).toEqual({ d0: euro(15_300), d1: euro(1_549), d2: euro(26_831), gross: euro(43_680) })
  })
})

describe('rates (art. 231, 1, 2 bis and 5)', () => {
  it('reads 4,25 %, 4,25 % more and 9,35 % more on the mainland, one rate without the higher ones overseas', () => {
    expect(payrollTaxRates(2026, 'mainland')).toEqual({ base: 425, first: 425, second: 935 })
    expect(payrollTaxRates(2019, 'mainland')).toEqual({ base: 425, first: 425, second: 935 })
    expect(payrollTaxRates(2026, 'guadeloupe_martinique_reunion')).toEqual({ base: 295, first: 0, second: 0 })
    expect(payrollTaxRates(2026, 'guyane_mayotte')).toEqual({ base: 255, first: 0, second: 0 })
    expect(payrollTaxRates(2018, 'mainland')).toBeNull()
  })
})

describe('liability and rapport (art. 231, 1; BOI-TPS-TS-20-30)', () => {
  it('is liable when less than 90 % of the turnover of the year before was subject to VAT', () => {
    expect(isLiable(2026, euro(10_001), euro(100_000))).toBe(true)
    expect(isLiable(2026, euro(10_000), euro(100_000))).toBe(false)
    expect(isLiable(2026, 0, 0)).toBe(false)
    expect(isLiable(2026, euro(250_000_000), euro(1_000_000_000))).toBe(true)
  })

  it('truncates the rapport to the whole percent (§80) and smooths it between 10 and 20 % (§220)', () => {
    expect(appliedRatio(827, 1_000, '2026-12-31')).toEqual({ exactBasisPoints: 8_270, truncatedPercent: 82, appliedPercent: 82 })
    expect(appliedRatio(137, 1_000, '2026-12-31')?.appliedPercent).toBe(6)
    expect(appliedRatio(110, 1_000, '2026-12-31')?.appliedPercent).toBe(2)
    expect(appliedRatio(200, 1_000, '2026-12-31')?.appliedPercent).toBe(20)
    expect(appliedRatio(105, 1_000, '2026-12-31')?.appliedPercent).toBe(0)
    expect(appliedRatio(50, 1_000, '2026-12-31')?.appliedPercent).toBe(0)
    expect(appliedRatio(1_000, 1_000, '2026-12-31')?.appliedPercent).toBe(100)
    expect(appliedRatio(1, 0, '2026-12-31')).toBeNull()
  })
})

describe('computation of the 2502', () => {
  it('splits each employee between the brackets of 2026 and applies the rapport to the total', () => {
    // 30 000 €: 20 771 € from 9 229 € to 18 423 € gives 9 194 €, above it 11 577 €; 8 000 €: below the threshold
    const c = computePayrollTax({ rules: Y2026, employeeBasesCents: [euro(30_000), euro(8_000)], ratioPercent: 100, association: false })
    expect(c).toMatchObject({ baseCents: euro(38_000), firstBracketCents: euro(9_194), secondBracketCents: euro(11_577) })
    // 1 615 + 390,745 (391) + 1 082,4495 (1 082) = 3 088 €
    expect(c).toMatchObject({ taxBaseCents: euro(1_615), taxFirstCents: euro(391), taxSecondCents: euro(1_082), grossCents: euro(3_088), afterRatioCents: euro(3_088), decoteCents: 0, dueCents: euro(3_088) })
    const partial = computePayrollTax({ rules: Y2026, employeeBasesCents: [euro(30_000), euro(8_000)], ratioPercent: 60, association: false })
    expect(partial.afterRatioCents).toBe(euro(1_853))
  })

  it('takes the instalments paid on line 18 and lays out the balance, lines 20 to 23 (payrollTax2502)', () => {
    const bases = [euro(30_000), euro(8_000)]
    // 3 088 € due, 2 000 € of relevés paid: 1 088 € left to pay (line 20)
    expect(computePayrollTax({ rules: Y2026, employeeBasesCents: bases, ratioPercent: 100, association: false, instalmentsPaidCents: euro(2_000) }).balance).toEqual({
      instalmentsPaidCents: euro(2_000),
      toPayCents: euro(1_088),
      surplusCents: 0,
      surplusUse: null,
    })
    // 3 500 € paid: a surplus of 412 € (line 21), 400 € carried to January and 12 € refunded
    const surplus = computePayrollTax({ rules: Y2026, employeeBasesCents: bases, ratioPercent: 100, association: false, instalmentsPaidCents: euro(3_500), surplus: { refundCents: euro(12), carryForwardCents: euro(400) } })
    expect(surplus.balance).toEqual({ instalmentsPaidCents: euro(3_500), toPayCents: 0, surplusCents: euro(412), surplusUse: { refundCents: euro(12), imputationCents: 0, carryForwardCents: euro(400), fullyAllocated: true } })
    // A use that does not make line 21 is said so
    expect(computePayrollTax({ rules: Y2026, employeeBasesCents: bases, ratioPercent: 100, association: false, instalmentsPaidCents: euro(3_500), surplus: { refundCents: euro(100) } }).balance?.surplusUse?.fullyAllocated).toBe(false)
    // Nothing paid: line 20 is the tax
    expect(computePayrollTax({ rules: Y2026, employeeBasesCents: bases, ratioPercent: 100, association: false }).balance).toMatchObject({ instalmentsPaidCents: 0, toPayCents: euro(3_088) })
  })

  it('applies the franchise of 1 200 € and the décote up to 2 040 € (art. 1679, notice example: 1 320 € gives 780 €)', () => {
    const small = computePayrollTax({ rules: Y2026, employeeBasesCents: [euro(9_000)], ratioPercent: 100, association: false })
    expect(small).toMatchObject({ afterRatioCents: euro(383), franchise: true, dueCents: 0 })
    const middle = computePayrollTax({ rules: Y2026, employeeBasesCents: [euro(9_000), euro(9_000), euro(9_000), euro(4_059)], ratioPercent: 100, association: false })
    // 31 059 x 4,25 % = 1 320 € (all below the threshold): décote 3/4 x (2 040 - 1 320) = 540, due 780
    expect(middle).toMatchObject({ afterRatioCents: euro(1_320), franchise: false, decoteCents: euro(540), dueCents: euro(780) })
  })

  it('applies the association abattement after franchise and décote, never refunded (art. 1679 A, notice 2502 C.4)', () => {
    const c = computePayrollTax({ rules: Y2026, employeeBasesCents: Array(20).fill(euro(40_000)), ratioPercent: 100, association: true })
    expect(c.abatementCents).toBe(euro(24_256))
    expect(c.dueCents).toBe(c.afterDecoteCents - euro(24_256))
    const below = computePayrollTax({ rules: Y2026, employeeBasesCents: [euro(40_000)], ratioPercent: 100, association: true })
    expect(below.dueCents).toBe(0)
  })
})

describe('annual regularisation of the higher rates (PAY-120; CGI ann. II art. 143)', () => {
  it('gives the increase of the year of each employee over twelve months, which lines D1 and D2 give at the euro', () => {
    // 30 000 €: 4,25 % of 9 194 € (390,75 €) and 9,35 % of 11 577 € (1 082,45 €) = 1 473,20 €; 8 000 €: none
    const c = computePayrollTax({ rules: Y2026, employeeBasesCents: [euro(30_000), euro(8_000)], ratioPercent: 100, association: false })
    expect(c.regularisation).toEqual({ months: 12, increaseCents: 147_320 })
    expect(c.taxFirstCents + c.taxSecondCents).toBe(euro(1_473))
    // Amounts above 2^31 cents
    const big = computePayrollTax({ rules: Y2026, employeeBasesCents: [3_000_000_000], ratioPercent: 100, association: false })
    // 4,25 % of 9 194 € (390,745 €, 390,75 €) and 9,35 % of 29 981 577 € (2 803 277,4495 €, 2 803 277,45 €), each to the cent
    expect(big.regularisation!.increaseCents).toBe(39_075 + 280_327_745)
  })

  it('has no regularisation overseas (no higher rates) nor for a year the article does not hold', () => {
    expect(computePayrollTax({ rules: Y2026, employeeBasesCents: [euro(30_000)], ratioPercent: 100, association: false, territory: 'guyane_mayotte' }).regularisation).toBeNull()
    const y2027 = payrollTaxYearRules(2027)
    if (y2027) expect(computePayrollTax({ rules: y2027, employeeBasesCents: [euro(30_000)], ratioPercent: 100, association: false }).regularisation).toBeNull()
  })

  it('regularises the millésimes 2018 to 2022 the article now holds', () => {
    // 2022: 4,25 % of 8 104 € (8 133 € to 16 237 €) and 9,35 % of 13 763 € = 344,42 € + 1 286,84 €
    const old = computePayrollTax({ rules: payrollTaxYearRules(2022)!, employeeBasesCents: [euro(30_000)], ratioPercent: 100, association: false })
    expect(old.regularisation).toEqual({ months: 12, increaseCents: 163_126 })
    expect(old.taxFirstCents).toBeGreaterThan(0)
  })
})

describe('distinct sectors (PAY-119; BOI-TPS-TS-20-30 § 190, notice 2502 line H)', () => {
  it('gives each sector its own rapport from its receipts, truncated to the whole percent', () => {
    const r = sectorRatios({
      year: 2026,
      sectors: [
        { payCents: euro(30_000), totalReceiptsCents: 2_000_000_000, nonDeductibleReceiptsCents: 2_000_000_000 },
        { payCents: euro(40_000), totalReceiptsCents: 3_000_000_000, nonDeductibleReceiptsCents: 457_000_000 },
      ],
      commonPayCents: euro(50_000),
      totalReceiptsCents: 5_000_000_000,
      nonDeductibleReceiptsCents: 2_457_000_000,
    })!
    // 100 %; 15,2333 % truncated to 15 % (§ 80), without the table of § 220
    expect(r.sectors.map((s) => s.ratioPercent)).toEqual([100, 15])
    expect(r.sectors[0].baseCents).toBe(euro(30_000))
    // Common staff: 50 000 € x 49,14 %
    expect(r.commonBaseCents).toBe(euro(24_570))
    expect(sectorRatios({ year: 2024, sectors: [], commonPayCents: 0, totalReceiptsCents: 1, nonDeductibleReceiptsCents: 0 })).toBeNull()
  })

  it('computes one column a sector and one for the common staff, then franchise and décote on the total', () => {
    const c = computePayrollTax({
      rules: Y2026,
      employeeBasesCents: [],
      ratioPercent: 0,
      association: false,
      instalmentsPaidCents: euro(1_000),
      sectors: [
        { sectorId: 'fin', label: 'Secteur financier', ratioPercent: 100, employeeBasesCents: [euro(30_000)] },
        { sectorId: 'tva', label: 'Prestations', ratioPercent: 0, employeeBasesCents: [euro(40_000)] },
        { sectorId: null, label: 'Personnel commun', ratioPercent: 49, employeeBasesCents: [euro(30_000), euro(8_000)] },
      ],
    })
    // Financial sector: 30 000 € gives 2 748 € at 100 %; common staff: 3 088 € x 49 % = 1 513 €
    expect(c.columns!.map((col) => [col.sectorId, col.grossCents, col.ratioPercent, col.afterRatioCents])).toEqual([
      ['fin', euro(2_748), 100, euro(2_748)],
      ['tva', expect.any(Number), 0, 0],
      [null, euro(3_088), 49, euro(1_513)],
    ])
    expect(c).toMatchObject({ afterRatioCents: euro(4_261), franchise: false, decoteCents: 0, dueCents: euro(4_261), ratioPercent: 49 })
    expect(c.baseCents).toBe(euro(108_000))
    expect(c.balance).toEqual({ instalmentsPaidCents: euro(1_000), toPayCents: euro(3_261), surplusCents: 0, surplusUse: null })
    // The regularisation of the higher rates adds the employees of every column
    expect(c.regularisation?.months).toBe(12)
  })

  it('gives lines 18 to 23 of the columns from the form (Ts2502_declaration.liquidationParSecteurs, excedentDeVersement)', () => {
    const c = computePayrollTax({
      rules: Y2026,
      employeeBasesCents: [],
      ratioPercent: 0,
      association: false,
      instalmentsPaidCents: euro(5_000),
      surplus: { refundCents: euro(739), imputationCents: 0, carryForwardCents: 0 },
      sectors: [
        { sectorId: 'fin', label: 'Secteur financier', ratioPercent: 100, employeeBasesCents: [euro(30_000)] },
        { sectorId: null, label: 'Personnel commun', ratioPercent: 49, employeeBasesCents: [euro(30_000), euro(8_000)] },
      ],
    })
    expect(c.dueCents).toBe(euro(4_261))
    expect(c.balance).toEqual({ instalmentsPaidCents: euro(5_000), toPayCents: 0, surplusCents: euro(739), surplusUse: { refundCents: euro(739), imputationCents: 0, carryForwardCents: 0, fullyAllocated: true } })
  })
})

// CGI art. 231, 2 bis, second paragraph and 5 (LEGIARTI000054370158): "Les taux majorés ne sont pas applicables aux
// rémunérations versées par les personnes [...] établi[e]s dans les départements d'outre-mer"; "Le taux de 4,25 % prévu
// au 1 est réduit à 2,95 %, dans les départements de la Guadeloupe, de la Martinique et de la Réunion, et à 2,55 % dans
// les départements de la Guyane et de Mayotte."
describe('overseas rates (GAPS 65; CGI art. 231, 2 bis and 5)', () => {
  it('applies one rate of 2,95 % or 2,55 % to the whole base, without the higher rates', () => {
    const bases = [euro(30_000), euro(8_000)]
    const antilles = computePayrollTax({ rules: Y2026, employeeBasesCents: bases, ratioPercent: 100, association: false, territory: 'guadeloupe_martinique_reunion' })
    // 38 000 x 2,95 % = 1 121 €: under the franchise of 1 200 €
    expect(antilles).toMatchObject({ baseCents: euro(38_000), firstBracketCents: 0, secondBracketCents: 0, baseRateHundredths: 295, taxBaseCents: euro(1_121), taxFirstCents: 0, taxSecondCents: 0, grossCents: euro(1_121), franchise: true, dueCents: 0 })
    const guyane = computePayrollTax({ rules: Y2026, employeeBasesCents: [euro(100_000)], ratioPercent: 100, association: false, territory: 'guyane_mayotte' })
    expect(guyane).toMatchObject({ baseRateHundredths: 255, grossCents: euro(2_550), decoteCents: 0, dueCents: euro(2_550) })
    expect(computePayrollTax({ rules: Y2026, employeeBasesCents: bases, ratioPercent: 100, association: false, territory: 'mainland' }).grossCents).toBe(euro(3_088))
  })

  it('gives the tax of the Catala rule for one employee, in each territory', () => {
    for (const territory of ['mainland', 'guadeloupe_martinique_reunion', 'guyane_mayotte'] as const) {
      for (const pay of [euro(5_000), euro(15_000), euro(50_000), euro(40_000_000)]) {
        const law = onEmployee(pay, territory)
        if (!law.applicable) throw new Error('art. 231 applies to 2026')
        const kledg = computePayrollTax({ rules: Y2026, employeeBasesCents: [pay], ratioPercent: 100, association: false, territory })
        expect(kledg.firstBracketCents).toBe(law.firstHigherBaseCents)
        expect(kledg.secondBracketCents).toBe(law.secondHigherBaseCents)
        // The 2502 rounds each line to the euro; the rule rounds to the cent: within 1,50 € over three lines.
        expect(Math.abs(kledg.grossCents - law.taxCents)).toBeLessThanOrEqual(150)
      }
    }
  })

  it('computes amounts above 2^31 cents exactly', () => {
    // 60 000 000 € in Guyane: 2,55 % = 1 530 000 €; rapport of 37 % = 566 100 €
    const c = computePayrollTax({ rules: Y2026, employeeBasesCents: [euro(60_000_000)], ratioPercent: 37, association: false, territory: 'guyane_mayotte' })
    expect(c.baseCents).toBeGreaterThan(2 ** 31)
    expect(c).toMatchObject({ grossCents: euro(1_530_000), afterRatioCents: euro(566_100), dueCents: euro(566_100) })
  })
})

// CGI art. 231 A (LEGIARTI000051203013, in force from 16 February 2025): the pay of a member of an assujetti unique is
// exempt when "cet employeur ne serait pas assujetti à la taxe sur les salaires s'il n'était pas membre de cet assujetti
// unique" and the group's turnover that opens a right to deduct "est au moins égal à 90 % du montant total de son
// chiffre d'affaires imposable à la taxe sur la valeur ajoutée".
describe('member of a VAT group (GAPS 65; CGI art. 231 A)', () => {
  it('is exempt at 90 % or more of deductible turnover when not liable on its own', () => {
    expect(vatGroupExemption({ year: 2026, liableOnItsOwn: false, deductibleTurnoverCents: euro(900_000), taxableTurnoverCents: euro(1_000_000) })).toMatchObject({ exempt: true, deductibleSharePercent: 90 })
    expect(vatGroupExemption({ year: 2026, liableOnItsOwn: false, deductibleTurnoverCents: euro(899_999), taxableTurnoverCents: euro(1_000_000) })?.exempt).toBe(false)
    expect(vatGroupExemption({ year: 2026, liableOnItsOwn: true, deductibleTurnoverCents: euro(1_000_000), taxableTurnoverCents: euro(1_000_000) })?.exempt).toBe(false)
    expect(vatGroupExemption({ year: 2026, liableOnItsOwn: false, deductibleTurnoverCents: euro(27_000_000), taxableTurnoverCents: euro(30_000_000) })?.exempt).toBe(true)
  })

  it('does not exist before 16 February 2025', () => {
    expect(vatGroupExemption({ year: 2024, liableOnItsOwn: false, deductibleTurnoverCents: euro(100), taxableTurnoverCents: euro(100) })).toBeNull()
    expect(vatGroupExemption({ year: 2025, liableOnItsOwn: false, deductibleTurnoverCents: euro(100), taxableTurnoverCents: euro(100) })?.exempt).toBe(true)
  })
})

// A member that is liable only because it is a member (not liable on its own, group under 90 %): the group is without
// effect on the other taxes of its members (CGI art. 256 C, III, 7), so its own rapport applies (art. 231, 1), its
// receipts from the other members counted without a right to deduct (BOI-TVA-AU-30 §80).
describe('member of a VAT group liable on its own rapport (GAPS 65; CGI art. 231, 256 C, III, 7)', () => {
  it('applies its own rapport below 10 %, without the table of 10 % to 20 %', () => {
    // 6,4 % of receipts without a right to deduct: not liable alone, so 0 by the table, but 6 % for a member.
    const own = appliedRatio(euro(64_000), euro(1_000_000), '2026-12-31')!
    expect(own.appliedPercent).toBe(0)
    expect(vatGroupMemberRatioPercent(own)).toBe(6)
    expect(vatGroupMemberRatioPercent(appliedRatio(euro(150_000), euro(1_000_000), '2026-12-31')!)).toBe(15)
    expect(vatGroupMemberRatioPercent({ truncatedPercent: null })).toBe(0)
  })

  it('is liable as the law reads it: not liable alone, not exempt, so the pay is taxed', () => {
    const alone = Cgi_231.assujettissement({ dateAppreciationIn: date('2026-06-30'), recettesTotalesIn: money(euro(1_000_000)), recettesSansDroitADeductionIn: money(euro(64_000)), dansLimitesFranchiseIn: false })
    expect(alone.redevable).toBe(false)
    expect(isLiable(2026, euro(64_000), euro(1_000_000))).toBe(false)
    const group = Cgi_231_a.exonerationMembre({ dateAppreciationIn: date('2026-06-30'), redevableHorsAssujettiUniqueIn: false, chiffreAffairesOuvrantDroitADeductionIn: money(euro(850_000)), chiffreAffairesImposableIn: money(euro(1_000_000)) })
    expect(group.exoneration).toBe(false)
  })

  it('computes the tax on the pay times its rapport, with the bases of the law, above 2^31 cents', () => {
    const pays = [euro(30_000), euro(250_000_000)]
    const c = computePayrollTax({ rules: Y2026, employeeBasesCents: pays, ratioPercent: 6, association: false })
    const law = pays.map((pay) => onEmployee(pay))
    const roundEuro = (cents: number) => Math.floor((cents + 50) / 100) * 100
    expect(c.baseCents).toBe(roundEuro(pays[0] + pays[1]))
    expect(c.firstBracketCents).toBe(roundEuro(law.reduce((t, l) => t + (l.applicable ? l.firstHigherBaseCents : 0), 0)))
    expect(c.secondBracketCents).toBe(roundEuro(law.reduce((t, l) => t + (l.applicable ? l.secondHigherBaseCents : 0), 0)))
    expect(c.grossCents).toBeGreaterThan(2 ** 31)
    expect(Math.abs(c.grossCents - law.reduce((t, l) => t + (l.applicable ? l.taxCents : 0), 0))).toBeLessThanOrEqual(150)
    expect(c.afterRatioCents).toBe(roundEuro(Math.round((c.grossCents * 6) / 100)))
    expect(c.dueCents).toBe(c.afterRatioCents)
  })
})

describe('payment (ann. III art. 369, notice 2501, BOI-TPS-TS-40)', () => {
  it('pays monthly above 10 000 €, quarterly from 4 000 €, annually below', () => {
    expect(frequencyOf(2026, euro(10_001))).toBe('monthly')
    expect(frequencyOf(2026, euro(10_000))).toBe('quarterly')
    expect(frequencyOf(2026, euro(4_000))).toBe('quarterly')
    expect(frequencyOf(2026, euro(3_999))).toBe('annual')
  })

  it('has no relevé for December or the fourth quarter, and the 2502 by 15 January (31 January admitted)', () => {
    const monthly = releveDates(2026, 'monthly')
    expect(monthly).toHaveLength(11)
    expect(monthly[0]).toEqual({ key: '2026-01', period: '2026-01', date: '2026-02-15' })
    expect(monthly[10].date).toBe('2026-12-15')
    expect(releveDates(2026, 'quarterly').map((r) => r.date)).toEqual(['2026-04-15', '2026-07-15', '2026-10-15'])
    expect(releveDates(2026, 'annual')).toEqual([])
    expect(annualDeclarationDate(2026)).toEqual({ date: '2027-01-15', extendedDate: '2027-01-31', early: false })
  })

  // GAPS 102. CGI ann. III art. 369, 4 (LEGIARTI000026848794): "b) Cession ou de cessation d'activité, l'employeur est
  // tenu de souscrire dans les soixante jours, et au plus tard le 15 janvier de l'année suivante, la déclaration prévue
  // au 3 [...] ; c) Décès de l'employeur, la déclaration visée au 3 s'effectue dans les six mois du décès et au plus
  // tard le 15 janvier de l'année suivante".
  it('files the 2502 within sixty days of a transfer or an end of business, six months of a death, 15 January at the latest', () => {
    // 10 March 2026 + 60 days = 9 May 2026
    expect(annualDeclarationDate(2026, { kind: 'transfer_or_end', date: '2026-03-10' })).toEqual({ date: '2026-05-09', extendedDate: null, early: true })
    // 10 December 2026 + 60 days = 8 February 2027, capped at 15 January 2027; 31 January admitted (BOI-TPS-TS-40, § 50)
    expect(annualDeclarationDate(2026, { kind: 'transfer_or_end', date: '2026-12-10' })).toEqual({ date: '2027-01-15', extendedDate: '2027-01-31', early: true })
    // 1 December 2026 + 60 days = 30 January 2027: admitted until then, before 31 January
    expect(annualDeclarationDate(2026, { kind: 'transfer_or_end', date: '2026-12-01' })).toEqual({ date: '2027-01-15', extendedDate: '2027-01-30', early: true })
    // 10 February 2026 + 6 months = 10 August 2026
    expect(annualDeclarationDate(2026, { kind: 'death', date: '2026-02-10' })).toEqual({ date: '2026-08-10', extendedDate: null, early: true })
    // 10 September 2026 + 6 months = 10 March 2027, capped at 15 January 2027; 31 January admitted (BOI-TPS-TS-40, § 50)
    expect(annualDeclarationDate(2026, { kind: 'death', date: '2026-09-10' })).toEqual({ date: '2027-01-15', extendedDate: '2027-01-31', early: true })
    // An event of another year does not move the return of this one
    expect(annualDeclarationDate(2026, { kind: 'transfer_or_end', date: '2025-11-03' })).toEqual({ date: '2027-01-15', extendedDate: '2027-01-31', early: false })
    expect(annualDeclarationDate(2026, null)).toEqual({ date: '2027-01-15', extendedDate: '2027-01-31', early: false })
    // No tolerance before its publication of 24 June 2020 (payrollTaxAnnualReturnDueDate, admittedDueDate)
    expect(annualDeclarationDate(2019)).toEqual({ date: '2020-01-15', extendedDate: null, early: false })
    expect(annualDeclarationDate(2020)).toEqual({ date: '2021-01-15', extendedDate: '2021-01-31', early: false })
  })

  // payrollTaxStatementRequired (ann. III art. 369, 2 and 4): a period ending on or after the event is settled with the 2502
  it('has no relevé for the periods that end on or after the event', () => {
    expect(releveDates(2026, 'monthly', { kind: 'transfer_or_end', date: '2026-03-10' }).map((r) => r.period)).toEqual(['2026-01', '2026-02'])
    expect(releveDates(2026, 'quarterly', { kind: 'death', date: '2026-04-01' }).map((r) => r.period)).toEqual(['2026-T1'])
    expect(releveDates(2026, 'quarterly', { kind: 'death', date: '2026-03-31' }).map((r) => r.period)).toEqual([])
    expect(releveDates(2026, 'quarterly', { kind: 'death', date: '2025-04-01' })).toHaveLength(3)
  })
})

describe('exemption under the VAT franchise ceilings (CGI art. 231, 1, second paragraph)', () => {
  // Art. 231, 1 (LEGIARTI000054370158): "dont le chiffre d'affaires réalisé au cours de l'année civile précédant le
  // versement de ces rémunérations n'excède pas les limites définies aux I et I bis de l'article 293 B"; 293 B, I
  // (LEGIARTI000052488142): 85 000 € and 37 500 €; CIBS L233-9 from 2027. Receipts outside VAT included (BOI-TPS-TS-10-10-20 §180).
  it('reads the receipts of the year, reversals and transfers left out, services apart from sales of goods', () => {
    const receipts = receiptsOf([
      { code: '706000', totalCents: euro(30_000) },
      { code: '707000', totalCents: euro(40_000) },
      { code: '740000', totalCents: euro(5_000) },
      { code: '761000', totalCents: euro(1_000) },
      { code: '781000', totalCents: euro(9_000) },
      { code: '791000', totalCents: euro(9_000) },
    ], '2025-12-31')
    expect(receipts).toEqual({ totalCents: euro(76_000), servicesCents: euro(36_000) })
    expect(withinFranchiseCeilings(2026, receipts)).toBe(true)
  })

  it('takes as goods the accounts of 70 whose label in the list says they sell goods (701 to 703, 707 and their rebates)', () => {
    // pcgAccount salesNature: 707, 7097 and 701 goods; 708 and 7098 by operation, so services; 704 services
    const receipts = receiptsOf([
      { code: '707100', totalCents: euro(10_000) },
      { code: '709700', totalCents: euro(-1_000) },
      { code: '701000', totalCents: euro(4_000) },
      { code: '708000', totalCents: euro(2_000) },
      { code: '704000', totalCents: euro(3_000) },
    ], '2025-12-31')
    expect(receipts).toEqual({ totalCents: euro(18_000), servicesCents: euro(5_000) })
    // Before 2025: the list of the 2019 consolidation (pcgAccountBefore2025) says the same
    expect(receiptsOf([{ code: '707000', totalCents: euro(10_000) }], '2024-12-31')).toEqual({ totalCents: euro(10_000), servicesCents: 0 })
    // 7093, not in the list: Kledg reads it as the rebates of 703
    expect(receiptsOf([{ code: '703000', totalCents: euro(1_000) }, { code: '709300', totalCents: euro(-100) }], '2025-12-31')).toEqual({ totalCents: euro(900), servicesCents: 0 })
    // A year no list is held for (before 2019): every receipt counts as services (cautious side)
    expect(receiptsOf([{ code: '707000', totalCents: euro(10_000) }], '2018-12-31')).toEqual({ totalCents: euro(10_000), servicesCents: euro(10_000) })
  })

  it('reads the ceilings of the pay of each year from the law, the lower ones before 2025, none before the version of 2002-03-31', () => {
    expect(franchiseCeilingsForPay(2026)).toEqual({ totalCents: euro(85_000), servicesCents: euro(37_500) })
    expect(franchiseCeilingsForPay(2027)).toEqual({ totalCents: euro(85_000), servicesCents: euro(37_500) })
    // CGI 293 B, I in 2024: 91 900 € and 36 800 €, the higher 101 000 € and 39 100 € needing the receipts of the year before last
    expect(franchiseCeilingsForPay(2024)).toEqual({ totalCents: euro(91_900), servicesCents: euro(36_800) })
    expect(withinFranchiseCeilings(2024, { totalCents: euro(10_000), servicesCents: 0 })).toBe(true)
    // CGI 293 B, I in 2016: 82 200 € and 32 900 € (the lower ceilings)
    expect(franchiseCeilingsForPay(2016)).toEqual({ totalCents: euro(82_200), servicesCents: euro(32_900) })
    expect(franchiseCeilingsForPay(2001)).toBeNull()
    expect(withinFranchiseCeilings(2001, { totalCents: euro(10_000), servicesCents: 0 })).toBe(false)
  })

  it('is liable above either ceiling', () => {
    expect(withinFranchiseCeilings(2026, { totalCents: euro(85_000), servicesCents: euro(37_500) })).toBe(true)
    expect(withinFranchiseCeilings(2026, { totalCents: euro(85_001), servicesCents: 0 })).toBe(false)
    expect(withinFranchiseCeilings(2026, { totalCents: euro(50_000), servicesCents: euro(37_501) })).toBe(false)
  })
})

describe('nothing to file under the franchise or the abattement (CGI ann. III art. 369, 5)', () => {
  const tax = (annualTaxCents: number | null, more: Partial<Parameters<typeof nothingToFile>[0]> = {}) => ({ year: 2026, liable: true, known: true, annualTaxCents, association: false, ...more })
  it('skips the returns of a tax within the franchise of art. 1679, not of a tax above it or not computed', () => {
    expect(nothingToFile(tax(euro(1_200)))).toBe(true)
    expect(nothingToFile(tax(euro(1_201)))).toBe(false)
    expect(nothingToFile(tax(0, { known: false }))).toBe(false)
    expect(nothingToFile(tax(null))).toBe(false)
    expect(nothingToFile(tax(euro(5_000), { liable: false }))).toBe(true)
  })
  it('skips those of an association whose tax does not exceed the abattement of art. 1679 A', () => {
    const abatement = payrollTaxYearRules(2026)!.associationAbatementCents
    expect(nothingToFile(tax(abatement, { association: true }))).toBe(true)
    expect(nothingToFile(tax(abatement + 100, { association: true }))).toBe(false)
    expect(nothingToFile(tax(abatement))).toBe(false)
  })
  it('reads amounts above 2^31 cents', () => {
    expect(nothingToFile(tax(3_000_000_000))).toBe(false)
  })
})
