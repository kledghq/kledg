/**
 * Known cases of the simulator's figures, whose values come from @kledg/law
 * (rules.ts and income-tax.ts call it) or are computed by the simulator on
 * its own: each expected amount is worked out from the text, not read back
 * from the law library.
 *
 * Sources: CSS art. D242-17 and the yearly arrêtés (ceiling: 43 992 €,
 * 46 368 €, 47 100 €, 48 060 € and 48 900 € from 2023 to 2027), the SMIC
 * decrees (11,65 €, 11,88 €, 12,02 € and 12,51 € on 1 January 2024 to
 * 2027), D633-2 (minimum base of the basic pension), D632-1, L136-3, II, 2°
 * (dividends of a self-employed), L136-2, I (CSG base of a pay), L130-1, II
 * (five-year rule of the headcount thresholds); Code du travail art.
 * L6331-48, L6331-1 and L6331-3; CCH art. L813-5; CSS art. L137-15 and
 * L137-16; CGCT art. L2333-64; CGI art. 194, 197, 223 sexies, 224, 1657.
 * The AGIRC-ARRCO, APEC and prévoyance rates come from the agreements
 * (4,72 % and 12,95 % for the employer, APEC 0,036 % and 0,024 %, 1,50 %).
 */

import { deductibleCsg, highIncomeContribution as lawHighIncomeContribution, type Dated } from '@kledg/law'
import * as Cgi_197 from '@kledg/law/Cgi_197'
import * as Construction_et_de_l_habitation_l813_5 from '@kledg/law/Construction_et_de_l_habitation_l813_5'
import * as General_des_collectivites_territoriales_l2333_64 from '@kledg/law/General_des_collectivites_territoriales_l2333_64'
import * as Securite_sociale_d633_2 from '@kledg/law/Securite_sociale_d633_2'
import * as Securite_sociale_l137_15 from '@kledg/law/Securite_sociale_l137_15'
import * as Securite_sociale_r242_2 from '@kledg/law/Securite_sociale_r242_2'
import * as Travail_l6331_48 from '@kledg/law/Travail_l6331_48'
import { textInForce, type Versioned } from '@kledg/law/valeurs'
import { describe, expect, it } from 'vitest'
import { LawNotHeldError } from '@/lib/corporate-tax/rules'
import { differentialContribution, highIncomeContribution, householdOf, incomeTax, rate, taxDay } from '../income-tax'
import { contributionContext, fiscalYearMonths, PRODUCT_DEFAULTS, TNS_TRAINING_KINDS } from '../rules'
import type { RemunerationInputs } from '../schemas'
import { simulate, simulateScenario } from '../simulate'
import { employeePay, tnsContributions } from '../social-contributions'
import { REMUNERATION_SOURCES } from '../sources'

const k = (euros: number) => Math.round(euros * 100)
const AS_OF = '2026-12-01'
/** The tax on the incomes of 2026 (the scale of LFI 2026, the latest held). */
const TAX_DAY = taxDay(2026)
const SINGLE = householdOf({}, TAX_DAY)
const PASS_2026 = k(48_060)

function ok<T>(dated: Dated<T>) {
  if (!dated.applicable) throw new Error('No rule applies on this date')
  return dated
}

const line = (lines: ReadonlyArray<{ id: string; cents: number; baseCents: number }>, id: string) => {
  const found = lines.find((l) => l.id === id)
  if (!found) throw new Error(`No line ${id}`)
  return found
}

describe('social security ceiling by year (GAPS 20, GAPS 134)', () => {
  it.each([
    [2023, k(43_992)],
    [2024, k(46_368)],
    [2025, k(47_100)],
    [2026, k(48_060)],
    [2027, k(48_900)],
  ])('is the ceiling of the arrêté for %i', (year, cents) => {
    expect(contributionContext({ ceilingYear: year })).toMatchObject({ year, passCents: cents, ceilingProvisional: false })
  })

  it('uses the ceiling of the year asked: contributions capped at the PASS differ between 2025 and 2026', () => {
    const y2025 = contributionContext({ ceilingYear: 2025 })
    const gross = k(100_000)
    expect(line(employeePay(gross, y2025).employer, 'vieillesse-plafonnee').baseCents).toBe(k(47_100))
    expect(line(employeePay(gross).employer, 'vieillesse-plafonnee').baseCents).toBe(k(48_060))
    expect(tnsContributions(k(60_000), y2025).totalCents).not.toBe(tnsContributions(k(60_000)).totalCents)
  })

  it('refuses a year the law does not hold, instead of taking the nearest one', () => {
    expect(() => contributionContext({ ceilingYear: 2001 })).toThrow(LawNotHeldError)
    expect(() => contributionContext({ ceilingYear: 2001 })).toThrow(/Kledg ne connaît pas le plafond de la sécurité sociale en vigueur le 2001-01-01/)
  })
})

describe('minimum base of the basic pension of a self-employed (GAPS 46, GAPS 134, CSS art. D633-2)', () => {
  it.each([
    [2024, k(5_242.5)],
    [2025, k(5_346)],
    [2026, k(5_409)],
    [2027, k(5_629.5)],
  ])('is 450 hourly SMIC of 1 January %i', (year, cents) => {
    const context = contributionContext({ ceilingYear: year })
    expect(context.basicPensionMinBaseCents).toBe(cents)
    expect(line(tnsContributions(0, context).lines, 'retraite-base').baseCents).toBe(cents)
  })

  it('is 5 409 € in 2026, not 11,5 % of the ceiling (5 526,90 €)', () => {
    expect(line(tnsContributions(0).lines, 'retraite-base').baseCents).toBe(k(5_409))
  })

  it('was 11,5 % of the ceiling in 2023: 5 059,08 €', () => {
    expect(contributionContext({ ceilingYear: 2023 }).basicPensionMinBaseCents).toBe(k(5_059.08))
  })

  it('keeps 11,5 % of the ceiling for disability and death (CSS art. D632-1): 1,3 % of 5 526,90 €', () => {
    expect(line(tnsContributions(0).lines, 'invalidite-deces')).toMatchObject({ baseCents: k(5_526.9), cents: k(71.85) })
  })
})

describe('dividends of a self-employed above 10 % (GAPS 47, CSS art. L136-3, II, 2°)', () => {
  const TNS: RemunerationInputs = {
    status: 'tns',
    legalReserveRequired: true,
    resultBeforePayCents: k(100_000),
    capitalCents: k(10_000),
    legalReserveCents: k(1_000),
    priorLossesCents: 0,
    reducedRate: true,
    reducedRateCeilingCents: k(42_500),
    shareBp: 6_000,
    distributionBp: 10_000,
    otherIncomeCents: 0,
    dividendTaxation: 'best',
    premiumsCents: k(2_000),
    currentAccountCents: k(5_000),
    mixBp: 5_000,
  }

  it('cites L136-3 in its version in force', () => {
    expect(REMUNERATION_SOURCES.cssL136_3.label).toContain('L136-3, II, 2°')
  })

  it('takes 10 % of the capital, premiums and current accounts held: 1 300 € on 6 000 €, 2 000 € and 5 000 €', () => {
    const s = simulateScenario(TNS, 0)
    expect(s.dividends.receivedCents).toBe(k(47_550))
    expect(s.dividends.thresholdCents).toBe(k(1_300))
    expect(s.dividends.activityPartCents).toBe(k(47_550 - 1_300))
    expect(s.dividends.householdActivityPartCents).toBe(k(46_250))
  })

  it('counts the capital and the dividends of the spouse, PACS partner and minor children', () => {
    const s = simulateScenario({ ...TNS, familyShareBp: 4_000 }, 0)
    expect(s.company.dividendsCents).toBe(k(79_250))
    // 10 % of the whole capital (10 000 €), premiums and current accounts: 1 700 €.
    expect(s.dividends.thresholdCents).toBe(k(1_700))
    expect(s.dividends.householdActivityPartCents).toBe(k(79_250 - 1_700))
    // The director owes the contributions on the whole part above the threshold: more than on his own 60 %.
    const alone = simulateScenario(TNS, 0)
    expect(s.dividends.tnsContributionsCents).toBeGreaterThan(alone.dividends.tnsContributionsCents)
    expect(s.dividends.receivedCents).toBe(alone.dividends.receivedCents)
  })

  it('stays exact above 2^31 cents', () => {
    const s = simulateScenario({ ...TNS, resultBeforePayCents: k(90_000_000), capitalCents: k(30_000_000), premiumsCents: 0, currentAccountCents: 0, shareBp: 10_000 }, 0)
    expect(s.dividends.receivedCents).toBe(k(64_505_250))
    expect(s.dividends.thresholdCents).toBe(k(3_000_000))
    expect(s.dividends.activityPartCents).toBe(k(64_505_250 - 3_000_000))
  })
})

describe('CSG base of an assimilé salarié (GAPS 48, CSS art. L136-2, I)', () => {
  it.each([
    // 98,25 % of the pay up to four ceilings (192 240 €), the whole pay above, plus 1,50 % of tranche 1 (720,90 €).
    [k(40_000), k(39_300 + 600)],
    [k(100_000), k(98_250 + 720.9)],
    [k(250_000), k(188_875.8 + 57_760 + 720.9)],
    [k(30_000_000), k(188_875.8 + 29_807_760 + 720.9)],
  ])('adds the employer prévoyance contribution without the 1,75 %% reduction (gross %i)', (gross, base) => {
    const pay = employeePay(gross)
    expect(line(pay.employee, 'csg-crds').baseCents).toBe(base)
    expect(line(pay.employee, 'csg-deductible').baseCents).toBe(base)
  })
})

describe('rates and rounding (GAPS 49, GAPS 137)', () => {
  it('rounds the taxable income to the nearest euro, the half up (CGI art. 1657, 1)', () => {
    expect(incomeTax(k(30_000.49), SINGLE, TAX_DAY).taxableIncomeCents).toBe(k(30_000))
    expect(incomeTax(k(30_000.5), SINGLE, TAX_DAY).taxableIncomeCents).toBe(k(30_001))
    expect(incomeTax(k(30_000.99), SINGLE, TAX_DAY).taxableIncomeCents).toBe(k(30_001))
  })

  it.each([
    // Per part 42 500 €: 17 979 € at 11 % and 12 921 € at 30 %, twice.
    [k(85_000), { familySituation: 'married' } as const, 2, k(11_707.98), false],
    [k(120_000), { familySituation: 'married', children: 2 } as const, 3, k(18_593.98), true],
    [k(400_000), { familySituation: 'married', children: 1 } as const, 2.5, k(131_240.68), true],
    // Above 2^31 cents: 45 % of the part above 181 917 €, plus the lower brackets.
    [k(30_000_000), {}, 1, k(13_476_523.84), false],
  ])('applies the scale of CGI art. 197 to %i cents (household %o, %f parts)', (income, family, parts, tax, capped) => {
    const household = householdOf(family, TAX_DAY)
    expect(household.parts).toBe(parts)
    expect(incomeTax(income, household, TAX_DAY)).toMatchObject({ taxCents: tax, capped })
  })

  it.each([
    ['trade', k(120.15)],
    ['trade_with_spouse', k(163.4)],
    ['craft', k(139.37)],
  ] as const)('takes the training contribution of a self-employed %s in 2026: %i cents (Code du travail art. L6331-48)', (tnsTraining, cents) => {
    expect(line(tnsContributions(0, contributionContext({ tnsTraining })).lines, 'formation').cents).toBe(cents)
    expect(TNS_TRAINING_KINDS).toContain(tnsTraining)
  })

  it.each([
    // APEC up to four ceilings; AGIRC-ARRCO 4,72 % of tranche 1 and 12,95 % of tranche 2 (complementaryPensionRates).
    [k(40_000), k(14.4), k(9.6), k(1_888), 0],
    [k(100_000), k(36), k(24), k(2_268.43), k(6_726.23)],
    [k(250_000), k(69.21), k(46.14), k(2_268.43), k(26_151.23)],
  ])('takes the APEC and AGIRC-ARRCO rates of the year (gross %i)', (gross, apecEmployer, apecEmployee, t1, t2) => {
    const pay = employeePay(gross)
    expect([line(pay.employer, 'apec').cents, line(pay.employee, 'apec').cents]).toEqual([apecEmployer, apecEmployee])
    expect(line(pay.employer, 'agirc-arrco-t1').cents).toBe(t1)
    expect(line(pay.employer, 'agirc-arrco-t2').cents).toBe(t2)
    expect(line(pay.employer, 'prevoyance').cents).toBe(k(gross >= PASS_2026 ? 720.9 : 600))
  })
})

describe('article links (GAPS 50)', () => {
  it('links each article to the version the law cites', () => {
    const urls = (dated: Dated<unknown>) => ok(dated).sources.map((s) => s.url)
    const url = (module: Versioned<string>) => [textInForce(module, AS_OF)?.text?.url]
    expect(url(Cgi_197)).toContain(REMUNERATION_SOURCES.cgi197.url)
    expect(urls(deductibleCsg({ asOf: AS_OF, income: 'capital_on_scale', baseCents: k(1_000) }))).toContain(REMUNERATION_SOURCES.cgi154quinquies.url)
    expect(urls(lawHighIncomeContribution({ asOf: AS_OF, referenceIncomeCents: k(300_000), jointTaxation: false }))).toContain(REMUNERATION_SOURCES.cgi223sexies.url)
    expect(url(Travail_l6331_48)).toContain(REMUNERATION_SOURCES.ctravL6331_48.url)
    expect(url(Securite_sociale_d633_2)).toContain(REMUNERATION_SOURCES.cssD633_2.url)
    expect(url(Construction_et_de_l_habitation_l813_5)).toContain(REMUNERATION_SOURCES.cchL813_5.url)
    expect(url(Securite_sociale_l137_15)).toContain(REMUNERATION_SOURCES.cssL137_15.url)
    expect(url(General_des_collectivites_territoriales_l2333_64)).toContain(REMUNERATION_SOURCES.cgctL2333_64.url)
    expect(url(Securite_sociale_r242_2)).toContain(REMUNERATION_SOURCES.cssR242_2.url)
  })

  it('links every article of a code to its own page, none to a whole code', () => {
    for (const source of Object.values(REMUNERATION_SOURCES)) {
      expect(source.url).not.toContain('/codes/texte_lc/')
      if (/^(CGI|CSS|CGCT|Code)/.test(source.label) && source.url.includes('legifrance')) expect(source.url).toMatch(/\/codes\/article_lc\/LEGIARTI\d{12}$/)
    }
  })
})

describe('employer contributions by headcount (GAPS 66, GAPS 135, CSS art. L130-1, II)', () => {
  const gross = k(100_000)

  it('keeps the small company rates under eleven employees: no forfait social, no versement mobilité', () => {
    const pay = employeePay(gross, contributionContext({ headcount: 10, mobilityRateBp: 200 }))
    expect(pay.employerCents).toBe(employeePay(gross).employerCents)
    expect(pay.employer.some((l) => l.id === 'forfait-social' || l.id === 'versement-mobilite')).toBe(false)
  })

  it.each([
    // 0,10 % of tranche 1 (48 060 €) under 50 employees, 0,50 % of the whole pay from 50 (CCH art. L813-5).
    [0, k(48_060), k(48.06)],
    [49, k(48_060), k(48.06)],
    [50, k(100_000), k(500)],
    [300, k(100_000), k(500)],
  ])('takes the FNAL for %i employees', (headcount, base, cents) => {
    expect(line(employeePay(gross, contributionContext({ headcount })).employer, 'fnal')).toMatchObject({ baseCents: base, cents })
  })

  it.each([
    [10, k(550)],
    [11, k(1_000)],
  ])('takes 0,55 %% or 1 %% of the pay as training contribution for %i employees (Code du travail art. L6331-1, L6331-3)', (headcount, cents) => {
    expect(line(employeePay(gross, contributionContext({ headcount })).employer, 'formation').cents).toBe(cents)
  })

  it.each([
    [10, null],
    [11, k(57.67)],
    [60, k(57.67)],
  ])('owes the forfait social of 8 %% on the prévoyance (720,90 €) from eleven employees (%i)', (headcount, cents) => {
    expect(employeePay(gross, contributionContext({ headcount })).employer.find((l) => l.id === 'forfait-social')?.cents ?? null).toBe(cents)
  })

  it.each([
    [10, undefined],
    [11, k(2_950)],
  ])('applies the local versement mobilité rate from eleven employees (%i)', (headcount, cents) => {
    const context = contributionContext({ headcount, mobilityRateBp: 295 })
    expect(employeePay(gross, context).employer.find((l) => l.id === 'versement-mobilite')?.cents).toBe(cents)
  })

  it('applies a threshold once reached five consecutive years (CSS art. L130-1, II)', () => {
    // 60 employees this year, 30 for three of the five years before: the FNAL stays at 0,10 %; eleven was reached all five years.
    const context = contributionContext({ headcount: 60, previousHeadcounts: [60, 60, 30, 30, 30] })
    expect(context.previousHeadcountsAssumed).toBe(false)
    const pay = employeePay(gross, context)
    expect(line(pay.employer, 'fnal').cents).toBe(k(48.06))
    expect(line(pay.employer, 'formation').cents).toBe(k(1_000))
    // 15 employees after five years at 5: no threshold of eleven applies yet.
    const grown = employeePay(gross, contributionContext({ headcount: 15, previousHeadcounts: [5, 5, 5, 5, 5], mobilityRateBp: 295 }))
    expect(line(grown.employer, 'formation').cents).toBe(k(550))
    expect(grown.employer.some((l) => l.id === 'forfait-social' || l.id === 'versement-mobilite')).toBe(false)
  })

  it('assumes the same headcount the five years before when they are not entered, and says so', () => {
    expect(contributionContext({ headcount: 60 })).toMatchObject({ previousHeadcounts: [60, 60, 60, 60, 60], previousHeadcountsAssumed: true })
    expect(simulate({ ...HIGH, headcount: 60 }).notes.join(' ')).toContain('la simulation suppose le même effectif ces cinq années')
  })

  it('applies the notified AT/MP rate when entered, and says the default is a product choice otherwise (GAPS 136)', () => {
    expect(contributionContext()).toMatchObject({ accidentRateDefault: true, accidentRateBp: PRODUCT_DEFAULTS.accidentRateBp })
    expect(line(employeePay(gross).employer, 'at-mp')).toMatchObject({ cents: k(750), label: expect.stringContaining('taux par défaut de Kledg, pas le taux notifié') })
    const context = contributionContext({ accidentRateBp: 212 })
    expect(context.accidentRateDefault).toBe(false)
    expect(line(employeePay(gross, context).employer, 'at-mp').cents).toBe(k(2_120))
    expect(simulate(HIGH).notes.join(' ')).toContain('un choix de Kledg et non une valeur légale')
  })
})

describe('contribution exceptionnelle sur les hauts revenus (GAPS 82, CGI art. 223 sexies)', () => {
  it.each([
    [k(200_000), false, 0],
    [k(250_000), false, 0],
    [k(400_000), false, k(4_500)],
    [k(600_000), false, k(11_500)],
    [k(600_000), true, k(3_000)],
    [k(1_200_000), true, k(23_000)],
    [k(30_000_000), false, k(7_500 + 1_180_000)],
    [k(45_000_000), true, k(15_000 + 1_760_000)],
  ])('is %i cents of contribution on a reference income of %i cents (joint taxation: %s)', (income, joint, cents) => {
    expect(highIncomeContribution(income, joint, TAX_DAY).contributionCents).toBe(cents)
  })
})

describe('smoothing of an exceptional income (GAPS 82, CGI art. 223 sexies, II, 1)', () => {
  it('is 12 000 € instead of 15 500 € on 700 000 € after two years of 250 000 € and 150 000 €', () => {
    expect(highIncomeContribution(k(700_000), false, TAX_DAY, { previousYearCents: k(250_000), yearBeforeCents: k(150_000), liableBothYears: true })).toEqual({ contributionCents: k(12_000), withoutSmoothingCents: k(15_500), smoothed: true })
    expect(highIncomeContribution(k(700_000), false, TAX_DAY).contributionCents).toBe(k(15_500))
  })

  it('does not apply when the household was not liable both years', () => {
    expect(highIncomeContribution(k(700_000), false, TAX_DAY, { previousYearCents: k(250_000), yearBeforeCents: k(150_000), liableBothYears: false })).toMatchObject({ contributionCents: k(15_500), smoothed: false })
  })

  it('stays exact above 2^31 cents', () => {
    expect(highIncomeContribution(k(30_000_001.37), false, TAX_DAY, { previousYearCents: k(200_000), yearBeforeCents: k(100_000.01), liableBothYears: true })).toEqual({ contributionCents: 118_100_006, withoutSmoothingCents: 118_750_005, smoothed: true })
  })

  it('applies in the simulation when the previous years are entered, and lowers the tax', () => {
    const inputs: RemunerationInputs = { ...HIGH, highIncomeSmoothing: { previousYearCents: k(100_000), yearBeforeCents: k(100_000), liableBothYears: true } }
    const smoothed = simulateScenario(inputs, 0)
    const plain = simulateScenario(HIGH, 0)
    expect(smoothed.incomeTax.highIncomeSmoothed).toBe(true)
    expect(plain.incomeTax.highIncomeSmoothed).toBe(false)
    expect(smoothed.incomeTax.highIncomeContributionCents).toBeLessThan(plain.incomeTax.highIncomeContributionCents)
  })
})

const HIGH: RemunerationInputs = {
  status: 'assimile',
  legalReserveRequired: false,
  resultBeforePayCents: k(40_000_000),
  capitalCents: k(10_000),
  legalReserveCents: k(1_000),
  priorLossesCents: 0,
  reducedRate: false,
  reducedRateCeilingCents: k(42_500),
  shareBp: 10_000,
  distributionBp: 10_000,
  otherIncomeCents: 0,
  dividendTaxation: 'pfu',
  premiumsCents: 0,
  currentAccountCents: 0,
  mixBp: 5_000,
}

describe('revenu fiscal de référence (GAPS 82, CGI art. 1417, IV, 1°)', () => {
  it('is the net taxable income plus the dividends at the PFU, plus the other amounts entered', () => {
    const s = simulateScenario({ ...HIGH, otherIncomeCents: k(40_000), otherReferenceIncomeCents: k(12_345.67) }, 0)
    expect(s.incomeTax.referenceIncomeCents).toBe(k(40_000) + s.dividends.receivedCents + k(12_345.67))
  })

  it('adds back the 40 % abatement of the dividends at the scale (a bis), less the deductible CSG', () => {
    const s = simulateScenario({ ...HIGH, dividendTaxation: 'bareme' }, 0)
    const received = s.dividends.receivedCents
    const taxable = incomeTax(received - rate(received, 4_000) - rate(received, 680), SINGLE, TAX_DAY).taxableIncomeCents
    expect(s.incomeTax.referenceIncomeCents).toBe(taxable + rate(received, 4_000))
    expect(s.incomeTax.referenceIncomeCents).toBeGreaterThan(2 ** 31)
  })
})

describe('contribution différentielle sur les hauts revenus (GAPS 82, CGI art. 224)', () => {
  it('gives the 31 074 € of the example of BOI-IR-CDHR-10 §380', () => {
    // Couple with one dependant, incomes of 2025: revenu fiscal de référence 777 500 € (contribution on high incomes 8 325 €), 37 500 € left out
    // of the revenu de référence (740 000 €), income tax 94 601 €.
    expect(differentialContribution({ incomeYear: 2025, referenceIncomeCents: k(777_500), excludedCents: k(37_500), joint: true, incomeTaxCents: k(94_601), dependents: 1 })).toBe(k(31_074))
  })

  it('applies the décote of V up to 330 000 € (660 000 € for a couple)', () => {
    // 20 % of 300 000 € = 60 000 €, within 82,5 % of 50 000 € = 41 250 €; less the income tax and 3 % of 50 000 € (CGI art. 223 sexies).
    expect(differentialContribution({ incomeYear: 2026, referenceIncomeCents: k(300_000), excludedCents: 0, joint: false, incomeTaxCents: k(30_000), dependents: 0 })).toBe(k(9_750))
    // 20 % of 330 000,01 €, less 3 % of 80 000,01 €.
    expect(differentialContribution({ incomeYear: 2026, referenceIncomeCents: k(330_000.01), excludedCents: 0, joint: false, incomeTaxCents: 0, dependents: 0 })).toBe(k(66_000 - 2_400))
    // 82,5 % of 100 000 €, less 3 % of 100 000 € and 12 500 € for a couple.
    expect(differentialContribution({ incomeYear: 2026, referenceIncomeCents: k(600_000), excludedCents: 0, joint: true, incomeTaxCents: 0, dependents: 0 })).toBe(k(82_500 - 3_000 - 12_500))
    expect(differentialContribution({ incomeYear: 2026, referenceIncomeCents: k(250_000), excludedCents: 0, joint: false, incomeTaxCents: 0, dependents: 0 })).toBe(0)
  })

  it('stays exact above 2^31 cents', () => {
    // Contribution on high incomes: 3 % of 250 000 € and 4 % of 29 500 000 € = 1 187 500 €.
    expect(differentialContribution({ incomeYear: 2026, referenceIncomeCents: k(30_000_000), excludedCents: 0, joint: false, incomeTaxCents: k(3_840_000), dependents: 2 })).toBe(k(6_000_000 - 3_840_000 - 1_187_500 - 3_000))
  })

  it('is due on large dividends at the PFU, whose 12,8 % and contribution stay under 20 %', () => {
    const s = simulateScenario(HIGH, 0)
    expect(s.dividends.receivedCents).toBeGreaterThan(2 ** 31)
    expect(s.incomeTax.differentialContributionCents).toBeGreaterThan(0)
    const reference = s.incomeTax.referenceIncomeCents
    const ir = rate(s.dividends.receivedCents, 1_280) + incomeTax(0, SINGLE, TAX_DAY).taxCents
    const expected = rate(reference, 2_000) - ir - highIncomeContribution(reference, false, TAX_DAY).contributionCents
    expect(s.incomeTax.differentialContributionCents).toBe(expected)
    expect(s.incomeTax.directorCents).toBe(ir + highIncomeContribution(reference, false, TAX_DAY).contributionCents + expected)
  })

  it('takes the revenu de référence without the 40 % abatement and the contribution on high incomes for the rest (BOI-IR-CDHR-10 §330, §380)', () => {
    const s = simulateScenario({ ...HIGH, dividendTaxation: 'bareme' }, 0)
    const reference = s.incomeTax.referenceIncomeCents
    const abatement = rate(s.dividends.receivedCents, 4_000)
    const income = reference - abatement
    const scale = s.incomeTax.directorCents - highIncomeContribution(reference, false, TAX_DAY).contributionCents - s.incomeTax.differentialContributionCents
    const highPart = Math.round((highIncomeContribution(reference, false, TAX_DAY).contributionCents * income) / reference)
    expect(s.incomeTax.differentialContributionCents).toBe(Math.max(rate(income, 2_000) - scale - highPart, 0))
  })

  it('does not apply before the incomes of 2025', () => {
    expect(simulateScenario({ ...HIGH, ceilingYear: 2024 }, 0).incomeTax.differentialContributionCents).toBe(0)
  })

  it('counts the children as dependants unless a number is entered (GAPS 137)', () => {
    expect(householdOf({ familySituation: 'married', children: 2, alternatingChildren: 1 }, TAX_DAY).dependents).toBe(3)
    expect(householdOf({ familySituation: 'married', children: 2, dependents: 4 }, TAX_DAY).dependents).toBe(4)
  })
})

describe('household and quotient familial (GAPS 137, CGI art. 194)', () => {
  it.each([
    [{}, 1, false],
    [{ familySituation: 'married' } as const, 2, true],
    [{ familySituation: 'married', children: 3 } as const, 4, true],
    [{ familySituation: 'single', children: 1 } as const, 1.5, false],
    [{ familySituation: 'single', children: 1, livesAlone: true } as const, 2, false],
    [{ familySituation: 'widowed', children: 1 } as const, 2.5, false],
    [{ familySituation: 'married', alternatingChildren: 1 } as const, 2.25, true],
  ])('gives %o %f parts (joint taxation: %s)', (family, parts, joint) => {
    expect(householdOf(family, TAX_DAY)).toMatchObject({ parts, joint, fromSavedParts: false })
  })

  it('taxes jointly a married couple only, not any household of two parts', () => {
    // A single parent living alone with one child has two parts, taxed alone: one part as base of the cap and the décote.
    const parent = householdOf({ familySituation: 'single', children: 1, livesAlone: true }, TAX_DAY)
    const couple = householdOf({ familySituation: 'married' }, TAX_DAY)
    expect(parent.parts).toBe(couple.parts)
    expect(incomeTax(k(60_000), parent, TAX_DAY).taxCents).toBeGreaterThan(incomeTax(k(60_000), couple, TAX_DAY).taxCents)
  })

  it('reads a scenario saved with parts only, and says so', () => {
    expect(householdOf({ householdParts: 3 }, TAX_DAY)).toMatchObject({ situation: 'married', mainChildren: 2, parts: 3, fromSavedParts: true })
    expect(householdOf({ householdParts: 1.5 }, TAX_DAY)).toMatchObject({ situation: 'single', mainChildren: 1, parts: 1.5, fromSavedParts: true })
    const { familySituation: _omit, ...saved } = { ...HIGH, householdParts: 2.5 }
    expect(simulate(saved as RemunerationInputs).notes.join(' ')).toMatch(/Scénario enregistré avec des parts seulement.*couple marié ou pacsé, 1\u00a0enfant à charge/)
  })
})

describe('dividends of the spouse and minor children in the household (GAPS 47, CSS art. L136-3, II, 2°)', () => {
  const TNS: RemunerationInputs = { ...HIGH, status: 'tns', resultBeforePayCents: k(200_000), capitalCents: k(20_000), shareBp: 6_000, familyShareBp: 3_000, familySituation: 'married', dividendTaxation: 'pfu', reducedRate: true }

  it('adds their share of the distribution to the household income, their levies and their net', () => {
    const s = simulateScenario(TNS, 0)
    const alone = simulateScenario({ ...TNS, familyShareBp: 0 }, 0)
    const household = Math.floor((s.company.dividendsCents * 9_000) / 10_000)
    expect(s.dividends.familyReceivedCents).toBe(household - s.dividends.receivedCents)
    // 10 % of the 18 000 € of capital the household holds.
    const law = { subjectCents: household - k(1_800) }
    expect(s.dividends.thresholdCents).toBe(k(1_800))
    expect(s.dividends.householdActivityPartCents).toBe(law.subjectCents)
    // Prélèvements sociaux on the family's part under the threshold, the director's on his.
    expect(s.dividends.socialLeviesCents + s.dividends.familySocialLeviesCents).toBe(rate(s.dividends.receivedCents - s.dividends.activityPartCents, 1_860) + rate(s.dividends.familyReceivedCents - (law.subjectCents - s.dividends.activityPartCents), 1_860))
    // The flat tax of the household is on all its dividends.
    expect(s.dividends.pfuCents).toBe(rate(household, 1_280))
    expect(s.incomeTax.directorCents).toBeGreaterThan(alone.incomeTax.directorCents)
    expect(s.person.netIncomeCents).toBe(s.pay.netCents + household - s.dividends.socialLeviesCents - s.dividends.familySocialLeviesCents - s.dividends.tnsContributionsCents - s.incomeTax.directorCents)
  })

  it('no longer asks to type them as other income', () => {
    const notes = simulate(TNS).notes.join(' ')
    expect(notes).not.toContain('ajoutez-les aux autres revenus')
    expect(notes).toContain('sont ajoutés aux revenus du foyer')
  })

  it('stays exact above 2^31 cents', () => {
    const s = simulateScenario({ ...TNS, resultBeforePayCents: k(200_000_000), capitalCents: k(30_000_000) }, 0)
    const household = s.dividends.receivedCents + s.dividends.familyReceivedCents
    expect(s.dividends.familyReceivedCents).toBeGreaterThan(2 ** 31)
    // 10 % of the 27 000 000 € of capital the household holds.
    expect(s.dividends.householdActivityPartCents).toBe(household - k(2_700_000))
  })
})

describe('ceiling of the months paid (GAPS 66, CSS art. R242-2)', () => {
  // The monthly ceiling of 2026: 4 005 €.
  const monthly = k(4_005)

  it.each([1, 6, 9, 12, 18, 24])('caps the pay at %i monthly ceilings', (months) => {
    const context = contributionContext({ payMonths: months })
    expect(context.periodCeilingCents).toBe(months * monthly)
    for (const gross of [k(10_000), k(60_000), k(30_000_000)]) {
      const pay = employeePay(gross, context)
      // Pay spread evenly over the months, regularised each month (R242-2, II): capped at the sum of their ceilings.
      expect(line(pay.employer, 'vieillesse-plafonnee').baseCents).toBe(Math.min(gross, months * monthly))
      expect(line(pay.employer, 'agirc-arrco-t2').baseCents).toBe(Math.max(Math.min(gross, 8 * months * monthly) - months * monthly, 0))
    }
  })

  it('keeps the annual ceiling for twelve months and for a TNS', () => {
    expect(contributionContext().periodCeilingCents).toBe(PASS_2026)
    const short = contributionContext({ payMonths: 6 })
    expect(short.passCents).toBe(PASS_2026)
    expect(tnsContributions(k(100_000), short).totalCents).toBe(tnsContributions(k(100_000)).totalCents)
  })

  it('raises the capped contributions of a short year less than the pay, and says so', () => {
    const inputs: RemunerationInputs = { ...HIGH, resultBeforePayCents: k(80_000), payMonths: 6 }
    const s = simulateScenario(inputs, k(80_000))
    expect(line(s.pay.lines, 'vieillesse-plafonnee').baseCents).toBe(6 * k(4_005))
    expect(simulate(inputs).notes.join(' ')).toContain('Rémunération sur 6\u00a0mois')
  })
})

describe('months of a fiscal year (GAPS 66)', () => {
  it.each([
    ['2026-01-01', '2026-12-31', 12],
    ['2024-01-01', '2024-12-31', 12],
    ['2025-07-01', '2026-12-31', 18],
    ['2026-04-01', '2026-12-31', 9],
    ['2026-03-15', '2026-12-31', 10],
    ['2026-12-01', '2026-12-31', 1],
    ['2025-01-01', '2026-12-31', 24],
  ])('%s to %s: %i months', (start, end, months) => {
    expect(fiscalYearMonths(start, end)).toBe(months)
  })
})

describe('contributions of a travailleur non salarié (CSS art. L131-6, L136-3, D613-1, D621-1, D621-3, D632-1, D633-2, D635-7)', () => {
  it('computes 50 000 € of income in 2026 on the assiette unique', () => {
    const t = tnsContributions(k(50_000), contributionContext({ ceilingYear: 2026 }))
    expect(Object.fromEntries(t.lines.map((l) => [l.id, l.cents]))).toEqual({
      maladie: 179_426,
      'indemnites-journalieres': 18_500,
      'retraite-base': 661_190,
      'retraite-complementaire': 299_700,
      'invalidite-deces': 48_100,
      'allocations-familiales': 0,
      'csg-crds': 358_900,
      formation: 12_015,
    })
    expect(t.totalCents).toBe(1_577_831)
    expect(t.nonDeductibleCents).toBe(107_300)
  })

  it('reads the rules of 2025 for an earlier year, on the ceiling of that year, and says so', () => {
    const context = contributionContext({ ceilingYear: 2024 })
    expect(context).toMatchObject({ tnsAsOf: '2025-01-01', tnsRulesSubstituted: true, passCents: k(46_368) })
    expect(contributionContext({ ceilingYear: 2026 }).tnsRulesSubstituted).toBe(false)
    expect(tnsContributions(k(50_000), context).totalCents).toBe(1_582_605)
    expect(simulate({ ...HIGH, status: 'tns', ceilingYear: 2024 }).notes.join(' ')).toContain('les règles de 2025 sont appliquées à 2024')
  })
})
