/**
 * The simulator keeps its figures in rules.ts, because the page (a client
 * component) imports it and must not load @kledg/law. These tests compare
 * each of them with the Catala rules of @kledg/law, so a change of the law
 * library that the simulator does not follow fails here.
 *
 * Sources, as the law library cites them: CSS art. D242-17 and the yearly
 * arrêtés (ceiling), D633-2 (minimum base of the basic pension), L136-3, II,
 * 2° (dividends of a self-employed), L136-2, I (CSG base of a pay); Code du
 * travail art. L6331-48, L6331-1 and L6331-3; CCH art. L813-5; CSS art.
 * L137-15 and L137-16; CGCT art. L2333-64; CGI art. 197, 223 sexies, 1657.
 * The AGIRC-ARRCO, APEC and prévoyance rates of the law library come from
 * OpenFisca, not from a text of LEGI.
 */

import {
  cappedBase,
  complementaryPension,
  deductibleCsg,
  employeeCsgBase,
  executiveDeathCover,
  fnalContribution,
  forfaitSocial,
  forfaitSocialLiability,
  highIncomeContribution as lawHighIncomeContribution,
  incomeTaxByScale,
  mobilityPaymentLiability,
  periodCeiling,
  selfEmployedBasicPension,
  selfEmployedDisabilityDeath,
  selfEmployedDividendShare,
  selfEmployedTrainingContribution,
  socialSecurityCeiling,
  trainingContribution,
  type Dated,
} from '@kledg/law'
import { describe, expect, it } from 'vitest'
import { dependentsFromParts, differentialContribution, highIncomeContribution, incomeTax, rate } from '../income-tax'
import { contributionContext, fiscalYearMonths, HOURLY_SMIC_ON_1_JANUARY, PASS_BY_YEAR, PASS_CENTS, RULES, RULES_YEAR, TNS_TRAINING_KINDS } from '../rules'
import type { RemunerationInputs } from '../schemas'
import { simulate, simulateScenario } from '../simulate'
import { employeePay, tnsContributions } from '../social-contributions'
import { REMUNERATION_SOURCES } from '../sources'

const k = (euros: number) => Math.round(euros * 100)
const AS_OF = `${RULES_YEAR}-12-01`

function ok<T>(dated: Dated<T>) {
  if (!dated.applicable) throw new Error('No rule applies on this date')
  return dated
}

const line = (lines: ReadonlyArray<{ id: string; cents: number; baseCents: number }>, id: string) => {
  const found = lines.find((l) => l.id === id)
  if (!found) throw new Error(`No line ${id}`)
  return found
}

describe('social security ceiling by year (GAPS 20)', () => {
  it.each(Object.keys(PASS_BY_YEAR).map(Number))('matches the law for %i', (year) => {
    expect(PASS_BY_YEAR[year]).toBe(ok(socialSecurityCeiling({ asOf: `${year}-06-30` })).yearlyCents)
  })

  it('keeps 2026 as the rules year', () => {
    expect(PASS_CENTS).toBe(k(48_060))
    expect(contributionContext().passCents).toBe(PASS_CENTS)
  })

  it('uses the ceiling of the year asked: contributions capped at the PASS differ between 2025 and 2026', () => {
    const y2025 = contributionContext({ ceilingYear: 2025 })
    expect(y2025).toMatchObject({ year: 2025, yearSubstituted: false, passCents: k(47_100) })
    const gross = k(100_000)
    expect(line(employeePay(gross, y2025).employer, 'vieillesse-plafonnee').baseCents).toBe(k(47_100))
    expect(line(employeePay(gross).employer, 'vieillesse-plafonnee').baseCents).toBe(k(48_060))
    expect(tnsContributions(k(60_000), y2025).totalCents).not.toBe(tnsContributions(k(60_000)).totalCents)
  })

  it('falls back to the nearest year Kledg knows and says so', () => {
    expect(contributionContext({ ceilingYear: 2027 })).toMatchObject({ year: 2026, yearSubstituted: true, passCents: PASS_CENTS })
    expect(contributionContext({ ceilingYear: 2019 })).toMatchObject({ year: 2023, yearSubstituted: true })
  })
})

describe('minimum base of the basic pension of a self-employed (GAPS 46, CSS art. D633-2)', () => {
  it.each([2024, 2025, 2026])('is 450 hourly SMIC of 1 January %i, as in the law', (year) => {
    const context = contributionContext({ ceilingYear: year })
    const law = ok(selfEmployedBasicPension({ asOf: `${year}-12-01`, baseCents: 0, ceilingCents: context.passCents, hourlyMinimumWageCents: HOURLY_SMIC_ON_1_JANUARY[year] }))
    expect(context.basicPensionMinBaseCents).toBe(law.minimumBaseCents)
    expect(line(tnsContributions(0, context).lines, 'retraite-base').baseCents).toBe(law.minimumBaseCents)
    // The rates are those of the rules year only (0,60 % on the whole base until 2024, 0,72 % since).
    if (year >= 2025) expect(line(tnsContributions(0, context).lines, 'retraite-base').cents).toBe(law.contributionCents)
  })

  it('is 5 409 € in 2026, not 11,5 % of the ceiling (5 526,90 €)', () => {
    expect(contributionContext().basicPensionMinBaseCents).toBe(k(5_409))
    expect(line(tnsContributions(0).lines, 'retraite-base').baseCents).toBe(k(5_409))
  })

  it('was 11,5 % of the ceiling in 2023', () => {
    const law = ok(selfEmployedBasicPension({ asOf: '2023-06-30', baseCents: 0, ceilingCents: PASS_BY_YEAR[2023], hourlyMinimumWageCents: 1_127 }))
    expect(contributionContext({ ceilingYear: 2023 }).basicPensionMinBaseCents).toBe(law.minimumBaseCents)
  })

  it('keeps 11,5 % of the ceiling for disability and death (CSS art. D632-1)', () => {
    const law = ok(selfEmployedDisabilityDeath({ asOf: AS_OF, baseCents: 0, ceilingCents: PASS_CENTS }))
    expect(line(tnsContributions(0).lines, 'invalidite-deces')).toMatchObject({ baseCents: law.minimumBaseCents, cents: law.contributionCents })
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
    householdParts: 1,
    otherIncomeCents: 0,
    dividendTaxation: 'best',
    premiumsCents: k(2_000),
    currentAccountCents: k(5_000),
    mixBp: 5_000,
  }

  it('cites L136-3 and its version in force, as the law does', () => {
    const law = ok(selfEmployedDividendShare({ asOf: AS_OF, dividendsCents: k(50_000), capitalAndPremiumsCents: k(8_000), currentAccountsCents: k(5_000) }))
    expect(law.sources.map((s) => s.url)).toContain(REMUNERATION_SOURCES.cssL136_3.url)
    expect(REMUNERATION_SOURCES.cssL136_3.label).toContain('L136-3, II, 2°')
  })

  it('computes the threshold and the part subject to contributions as the law does', () => {
    const s = simulateScenario(TNS, 0)
    const law = ok(selfEmployedDividendShare({ asOf: AS_OF, dividendsCents: s.dividends.receivedCents, capitalAndPremiumsCents: k(6_000 + 2_000), currentAccountsCents: k(5_000) }))
    expect(s.dividends.thresholdCents).toBe(law.thresholdCents)
    expect(s.dividends.activityPartCents).toBe(law.subjectCents)
    expect(s.dividends.householdActivityPartCents).toBe(law.subjectCents)
  })

  it('counts the capital and the dividends of the spouse, PACS partner and minor children', () => {
    const s = simulateScenario({ ...TNS, familyShareBp: 4_000 }, 0)
    const household = s.company.dividendsCents
    expect(household).toBeGreaterThan(s.dividends.receivedCents)
    const law = ok(selfEmployedDividendShare({ asOf: AS_OF, dividendsCents: household, capitalAndPremiumsCents: k(10_000 + 2_000), currentAccountsCents: k(5_000) }))
    expect(s.dividends.thresholdCents).toBe(law.thresholdCents)
    expect(s.dividends.householdActivityPartCents).toBe(law.subjectCents)
    // The director owes the contributions on the whole part above the threshold: more than on his own 60 %.
    const alone = simulateScenario(TNS, 0)
    expect(s.dividends.tnsContributionsCents).toBeGreaterThan(alone.dividends.tnsContributionsCents)
    // His own dividends are unchanged.
    expect(s.dividends.receivedCents).toBe(alone.dividends.receivedCents)
  })

  it('stays exact above 2^31 cents', () => {
    const s = simulateScenario({ ...TNS, resultBeforePayCents: k(90_000_000), capitalCents: k(30_000_000), premiumsCents: 0, currentAccountCents: 0, shareBp: 10_000 }, 0)
    const law = ok(selfEmployedDividendShare({ asOf: AS_OF, dividendsCents: s.dividends.receivedCents, capitalAndPremiumsCents: k(30_000_000), currentAccountsCents: 0 }))
    expect(s.dividends.receivedCents).toBeGreaterThan(2 ** 31)
    expect(s.dividends.activityPartCents).toBe(law.subjectCents)
  })
})

describe('CSG base of an assimilé salarié (GAPS 48, CSS art. L136-2, I)', () => {
  it.each([k(40_000), k(100_000), k(250_000), k(30_000_000)])('adds the employer prévoyance contribution without the 1,75 %% reduction (gross %i)', (gross) => {
    const pay = employeePay(gross)
    const prevoyance = line(pay.employer, 'prevoyance').cents
    const law = ok(employeeCsgBase({ asOf: AS_OF, grossCents: gross, withoutReductionCents: prevoyance, ceilingCents: PASS_CENTS }))
    expect(line(pay.employee, 'csg-crds').baseCents).toBe(law.baseCents)
    expect(line(pay.employee, 'csg-deductible').baseCents).toBe(law.baseCents)
    expect(law.sources.map((s) => s.url)).toContain(REMUNERATION_SOURCES.cssL136_2.url)
  })

  it('is 39 900 € for a gross pay of 40 000 €: 39 300 € plus 600 € of prévoyance', () => {
    expect(line(employeePay(k(40_000)).employee, 'csg-crds').baseCents).toBe(k(39_900))
  })
})

describe('rates and rounding (GAPS 49)', () => {
  it('rounds the taxable income to the nearest euro, the half up (CGI art. 1657, 1)', () => {
    expect(incomeTax(k(30_000.49), 1).taxableIncomeCents).toBe(k(30_000))
    expect(incomeTax(k(30_000.5), 1).taxableIncomeCents).toBe(k(30_001))
    expect(incomeTax(k(30_000.99), 1).taxableIncomeCents).toBe(k(30_001))
  })

  it.each([
    [k(30_000), 1],
    [k(85_000), 2],
    [k(120_000), 3],
    [k(400_000), 2.5],
    [k(30_000_000), 1],
  ])('applies the scale of the law to %i cents and %f parts', (income, parts) => {
    const law = ok(incomeTaxByScale({ asOf: AS_OF, taxableIncomeCents: income, parts, jointTaxation: parts >= 2 }))
    expect(Math.abs(incomeTax(income, parts).taxCents - law.taxCents)).toBeLessThanOrEqual(100)
  })

  it.each(TNS_TRAINING_KINDS)('takes the training contribution of the law for %s (Code du travail art. L6331-48)', (kind) => {
    const law = ok(selfEmployedTrainingContribution({ asOf: AS_OF, craft: kind === 'craft', collaboratingSpouse: kind === 'trade_with_spouse', ceilingCents: PASS_CENTS }))
    const context = contributionContext({ tnsTraining: kind })
    expect(context.tnsTrainingPassBp).toBe(Math.round(law.rate * 10_000))
    expect(line(tnsContributions(k(50_000), context).lines, 'formation').cents).toBe(law.contributionCents)
  })

  it('is 120,15 €, 163,40 € and 139,37 € in 2026', () => {
    const of = (tnsTraining: (typeof TNS_TRAINING_KINDS)[number]) => line(tnsContributions(0, contributionContext({ tnsTraining })).lines, 'formation').cents
    expect([of('trade'), of('trade_with_spouse'), of('craft')]).toEqual([k(120.15), k(163.4), k(139.37)])
  })

  it.each([k(40_000), k(100_000), k(250_000)])('takes the APEC up to four ceilings and the AGIRC-ARRCO lines of the law (gross %i)', (gross) => {
    const pay = employeePay(gross)
    const law = ok(complementaryPension({ asOf: AS_OF, grossCents: gross, executive: true, ceilingCents: PASS_CENTS }))
    // Within a cent: above four ceilings the law library gives 69,20 € and 46,13 € where 0,036 % and 0,024 % of
    // 192 240 € are 69,2064 € and 46,1376 €.
    expect(Math.abs(line(pay.employer, 'apec').cents - law.employer.apecCents)).toBeLessThanOrEqual(1)
    expect(Math.abs(line(pay.employee, 'apec').cents - law.employee.apecCents)).toBeLessThanOrEqual(1)
    expect(line(pay.employer, 'agirc-arrco-t1').cents).toBe(law.employer.tranche1Cents)
    expect(line(pay.employer, 'prevoyance').cents).toBe(ok(executiveDeathCover({ asOf: AS_OF, grossCents: gross, ceilingCents: PASS_CENTS })).employerCents)
  })

  it('is 14,40 € and 9,60 € for a gross pay of 40 000 €, not 16 € and 8 €', () => {
    const pay = employeePay(k(40_000))
    expect([line(pay.employer, 'apec').cents, line(pay.employee, 'apec').cents]).toEqual([k(14.4), k(9.6)])
  })
})

describe('article links (GAPS 50)', () => {
  it('links each article to the version the law cites', () => {
    const urls = (dated: Dated<unknown>) => ok(dated).sources.map((s) => s.url)
    expect(urls(incomeTaxByScale({ asOf: AS_OF, taxableIncomeCents: k(30_000), parts: 1, jointTaxation: false }))).toContain(REMUNERATION_SOURCES.cgi197.url)
    expect(urls(deductibleCsg({ asOf: AS_OF, income: 'capital_on_scale', baseCents: k(1_000) }))).toContain(REMUNERATION_SOURCES.cgi154quinquies.url)
    expect(urls(lawHighIncomeContribution({ asOf: AS_OF, referenceIncomeCents: k(300_000), jointTaxation: false }))).toContain(REMUNERATION_SOURCES.cgi223sexies.url)
    expect(urls(selfEmployedTrainingContribution({ asOf: AS_OF, craft: false, ceilingCents: PASS_CENTS }))).toContain(REMUNERATION_SOURCES.ctravL6331_48.url)
    expect(urls(selfEmployedBasicPension({ asOf: AS_OF, baseCents: 0, ceilingCents: PASS_CENTS, hourlyMinimumWageCents: 1_202 }))).toContain(REMUNERATION_SOURCES.cssD633_2.url)
    expect(urls(fnalContribution({ asOf: AS_OF, headcount: 10, cappedBaseCents: k(1_000), totalBaseCents: k(1_000) }))).toContain(REMUNERATION_SOURCES.cchL813_5.url)
    expect(urls(forfaitSocialLiability({ asOf: AS_OF, sum: 'supplementary_benefits', headcount: 11, participationRequired: false }))).toContain(REMUNERATION_SOURCES.cssL137_15.url)
    expect(urls(mobilityPaymentLiability({ asOf: AS_OF, headcount: 11 }))).toContain(REMUNERATION_SOURCES.cgctL2333_64.url)
    expect(urls(periodCeiling({ asOf: AS_OF, monthlyCeilingCents: 400_500, daysInPeriod: 30, daysEmployed: 30 }))).toContain(REMUNERATION_SOURCES.cssR242_2.url)
  })

  it('links every article of a code to its own page, none to a whole code', () => {
    for (const source of Object.values(REMUNERATION_SOURCES)) {
      expect(source.url).not.toContain('/codes/texte_lc/')
      if (/^(CGI|CSS|CGCT|Code)/.test(source.label) && source.url.includes('legifrance')) expect(source.url).toMatch(/\/codes\/article_lc\/LEGIARTI\d{12}$/)
    }
  })
})

describe('employer contributions by headcount (GAPS 66)', () => {
  const gross = k(100_000)

  it('keeps the small company defaults under eleven employees', () => {
    const pay = employeePay(gross, contributionContext({ headcount: 10, mobilityRateBp: 200 }))
    expect(pay.employerCents).toBe(employeePay(gross).employerCents)
    expect(pay.employer.some((l) => l.id === 'forfait-social' || l.id === 'versement-mobilite')).toBe(false)
  })

  it.each([0, 10, 11, 49, 50, 300])('takes the FNAL of the law for %i employees (CCH art. L813-5)', (headcount) => {
    const pay = employeePay(gross, contributionContext({ headcount }))
    const law = ok(fnalContribution({ asOf: AS_OF, headcount, cappedBaseCents: Math.min(gross, PASS_CENTS), totalBaseCents: gross }))
    expect(line(pay.employer, 'fnal')).toMatchObject({ baseCents: law.baseCents, cents: law.contributionCents })
  })

  it.each([10, 11])('takes the training contribution of the law for %i employees (Code du travail art. L6331-1, L6331-3)', (headcount) => {
    const pay = employeePay(gross, contributionContext({ headcount }))
    const law = ok(trainingContribution({ asOf: AS_OF, payCents: gross, elevenOrMore: headcount >= 11 }))
    expect(line(pay.employer, 'formation').cents).toBe(law.contributionCents)
  })

  it.each([10, 11, 60])('owes the forfait social of 8 %% on the prévoyance from eleven employees (%i)', (headcount) => {
    const pay = employeePay(gross, contributionContext({ headcount }))
    const liable = ok(forfaitSocialLiability({ asOf: AS_OF, sum: 'supplementary_benefits', headcount, participationRequired: false })).liable
    const found = pay.employer.find((l) => l.id === 'forfait-social')
    expect(found !== undefined).toBe(liable)
    if (found) expect(found.cents).toBe(ok(forfaitSocial({ asOf: AS_OF, category: 'supplementary_benefits', baseCents: line(pay.employer, 'prevoyance').cents })).contributionCents)
  })

  it.each([10, 11])('applies the local versement mobilité rate from eleven employees (%i)', (headcount) => {
    const context = contributionContext({ headcount, mobilityRateBp: 295 })
    const liable = ok(mobilityPaymentLiability({ asOf: AS_OF, headcount })).liable
    expect(context.mobilityRateBp > 0).toBe(liable)
    const found = employeePay(gross, context).employer.find((l) => l.id === 'versement-mobilite')
    expect(found?.cents).toBe(liable ? k(2_950) : undefined)
  })

  it('applies the notified AT/MP rate when entered, and flags the indicative one otherwise', () => {
    expect(contributionContext().accidentRateIndicative).toBe(true)
    expect(line(employeePay(gross).employer, 'at-mp').cents).toBe(k(750))
    const context = contributionContext({ accidentRateBp: 212 })
    expect(context.accidentRateIndicative).toBe(false)
    expect(line(employeePay(gross, context).employer, 'at-mp').cents).toBe(k(2_120))
  })
})

describe('contribution exceptionnelle sur les hauts revenus (GAPS 82, CGI art. 223 sexies)', () => {
  it.each([
    [k(200_000), false],
    [k(250_000), false],
    [k(400_000), false],
    [k(600_000), false],
    [k(600_000), true],
    [k(1_200_000), true],
    [k(30_000_000), false],
    [k(45_000_000), true],
  ])('matches the law for a reference income of %i cents (joint taxation: %s)', (income, joint) => {
    expect(highIncomeContribution(income, joint)).toBe(ok(lawHighIncomeContribution({ asOf: AS_OF, referenceIncomeCents: income, jointTaxation: joint })).contributionCents)
  })

  it('is 11 500 € on 600 000 € for a single person, and exact above 2^31 cents', () => {
    expect(highIncomeContribution(k(600_000), false)).toBe(k(11_500))
    expect(highIncomeContribution(k(30_000_000), false)).toBe(k(7_500 + 1_180_000))
    expect(RULES.incomeTax.highIncome.lowerCents).toBe(k(250_000))
  })
})

describe('smoothing of an exceptional income (GAPS 82, CGI art. 223 sexies, II, 1)', () => {
  it.each([
    [k(700_000), false, k(250_000), k(150_000), true],
    [k(299_999), false, k(250_000), k(150_000), true],
    [k(700_000), false, k(250_000.01), k(100_000), true],
    [k(700_000), false, k(250_000), k(150_000), false],
    [k(1_400_000), true, k(500_000), k(300_000), true],
    [k(1_500_000), true, k(10_000), k(10_000), true],
    [k(30_000_001.37), false, k(200_000), k(100_000.01), true],
    [k(45_000_000), true, k(499_999.99), k(1), true],
  ])('matches the law for %i cents (joint: %s, previous %i and %i, liable both years: %s)', (income, joint, previousYearCents, yearBeforeCents, liableBothYears) => {
    const law = ok(lawHighIncomeContribution({ asOf: AS_OF, referenceIncomeCents: income, jointTaxation: joint, previousYearIncomeCents: previousYearCents, yearBeforeIncomeCents: yearBeforeCents, liableBothPreviousYears: liableBothYears }))
    expect(highIncomeContribution(income, joint, { previousYearCents, yearBeforeCents, liableBothYears })).toBe(law.contributionCents)
  })

  it('is 12 000 € instead of 15 500 € on 700 000 € after two years of 250 000 € and 150 000 €', () => {
    expect(highIncomeContribution(k(700_000), false, { previousYearCents: k(250_000), yearBeforeCents: k(150_000), liableBothYears: true })).toBe(k(12_000))
    expect(highIncomeContribution(k(700_000), false)).toBe(k(15_500))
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
  householdParts: 1,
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
    const taxable = incomeTax(received - rate(received, 4_000) - rate(received, 680), 1).taxableIncomeCents
    expect(s.incomeTax.referenceIncomeCents).toBe(taxable + rate(received, 4_000))
    expect(s.incomeTax.referenceIncomeCents).toBeGreaterThan(2 ** 31)
  })
})

describe('contribution différentielle sur les hauts revenus (GAPS 82, CGI art. 224)', () => {
  it('gives the 31 074 € of the example of BOI-IR-CDHR-10 §380', () => {
    // Couple with one dependant: revenu de référence 740 000 €, income tax 94 601 €, contribution on high incomes 8 325 €.
    expect(differentialContribution({ referenceIncomeCents: k(740_000), joint: true, incomeTaxCents: k(94_601), highIncomeContributionCents: k(8_325), dependents: 1 })).toBe(k(31_074))
  })

  it('applies the décote of V up to 330 000 € (660 000 € for a couple)', () => {
    // 20 % of 300 000 € = 60 000 €, within 82,5 % of 50 000 € = 41 250 €.
    expect(differentialContribution({ referenceIncomeCents: k(300_000), joint: false, incomeTaxCents: k(30_000), highIncomeContributionCents: k(1_500), dependents: 0 })).toBe(k(9_750))
    expect(differentialContribution({ referenceIncomeCents: k(330_000.01), joint: false, incomeTaxCents: 0, highIncomeContributionCents: 0, dependents: 0 })).toBe(k(66_000))
    expect(differentialContribution({ referenceIncomeCents: k(600_000), joint: true, incomeTaxCents: 0, highIncomeContributionCents: 0, dependents: 0 })).toBe(k(82_500) - k(12_500))
    expect(differentialContribution({ referenceIncomeCents: k(250_000), joint: false, incomeTaxCents: 0, highIncomeContributionCents: 0, dependents: 0 })).toBe(0)
  })

  it('stays exact above 2^31 cents', () => {
    expect(differentialContribution({ referenceIncomeCents: k(30_000_000), joint: false, incomeTaxCents: k(3_840_000), highIncomeContributionCents: k(1_187_500), dependents: 2 })).toBe(k(6_000_000 - 3_840_000 - 1_187_500 - 3_000))
  })

  it('is due on large dividends at the PFU, whose 12,8 % and contribution stay under 20 %', () => {
    const s = simulateScenario(HIGH, 0)
    expect(s.dividends.receivedCents).toBeGreaterThan(2 ** 31)
    expect(s.incomeTax.differentialContributionCents).toBeGreaterThan(0)
    const reference = s.incomeTax.referenceIncomeCents
    const ir = rate(s.dividends.receivedCents, 1_280) + incomeTax(0, 1).taxCents
    const expected = rate(reference, 2_000) - ir - highIncomeContribution(reference, false)
    expect(s.incomeTax.differentialContributionCents).toBe(expected)
    expect(s.incomeTax.directorCents).toBe(ir + highIncomeContribution(reference, false) + expected)
  })

  it('takes the revenu de référence without the 40 % abatement and the contribution on high incomes for the rest (BOI-IR-CDHR-10 §330, §380)', () => {
    const s = simulateScenario({ ...HIGH, dividendTaxation: 'bareme' }, 0)
    const reference = s.incomeTax.referenceIncomeCents
    const abatement = rate(s.dividends.receivedCents, 4_000)
    const income = reference - abatement
    const scale = s.incomeTax.directorCents - highIncomeContribution(reference, false) - s.incomeTax.differentialContributionCents
    const highPart = Math.round((highIncomeContribution(reference, false) * income) / reference)
    expect(s.incomeTax.differentialContributionCents).toBe(Math.max(rate(income, 2_000) - scale - highPart, 0))
  })

  it('does not apply before the incomes of 2025', () => {
    expect(simulateScenario({ ...HIGH, ceilingYear: 2024 }, 0).incomeTax.differentialContributionCents).toBe(0)
  })

  it.each([
    [1, 0],
    [1.5, 1],
    [2, 0],
    [2.5, 1],
    [3, 2],
    [4, 3],
    [5, 4],
  ])('estimates the dependants from %s parts: %i', (parts, dependents) => {
    expect(dependentsFromParts(parts)).toBe(dependents)
  })
})

describe('dividends of the spouse and minor children in the household (GAPS 47, CSS art. L136-3, II, 2°)', () => {
  const TNS: RemunerationInputs = { ...HIGH, status: 'tns', resultBeforePayCents: k(200_000), capitalCents: k(20_000), shareBp: 6_000, familyShareBp: 3_000, householdParts: 2, dividendTaxation: 'pfu', reducedRate: true }

  it('adds their share of the distribution to the household income, their levies and their net', () => {
    const s = simulateScenario(TNS, 0)
    const alone = simulateScenario({ ...TNS, familyShareBp: 0 }, 0)
    const household = Math.floor((s.company.dividendsCents * 9_000) / 10_000)
    expect(s.dividends.familyReceivedCents).toBe(household - s.dividends.receivedCents)
    const law = ok(selfEmployedDividendShare({ asOf: AS_OF, dividendsCents: household, capitalAndPremiumsCents: rate(k(20_000), 9_000), currentAccountsCents: 0 }))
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
    const law = ok(selfEmployedDividendShare({ asOf: AS_OF, dividendsCents: household, capitalAndPremiumsCents: k(27_000_000), currentAccountsCents: 0 }))
    expect(s.dividends.householdActivityPartCents).toBe(law.subjectCents)
  })
})

describe('ceiling of the months paid (GAPS 66, CSS art. R242-2)', () => {
  const monthly = ok(socialSecurityCeiling({ asOf: AS_OF })).monthlyCents
  const lawPeriod = ok(periodCeiling({ asOf: AS_OF, monthlyCeilingCents: monthly, daysInPeriod: 30, daysEmployed: 30 })).ceilingCents

  it.each([1, 6, 9, 12, 18, 24])('caps the pay at %i monthly ceilings, as the regularisation of the law does over the months', (months) => {
    const context = contributionContext({ payMonths: months })
    expect(context.periodCeilingCents).toBe(months * lawPeriod)
    for (const gross of [k(10_000), k(60_000), k(30_000_000)]) {
      const pay = employeePay(gross, context)
      // Pay spread evenly over the months, regularised each month (R242-2, II): the capped base of the year.
      let previous = 0
      for (let m = 1; m <= months; m++) {
        const cumulative = Math.round((gross * m) / months)
        previous = ok(cappedBase({ asOf: AS_OF, cumulativePayCents: cumulative, cumulativeCeilingsCents: m * lawPeriod, previousCappedBaseCents: previous })).cumulativeCappedBaseCents
      }
      expect(line(pay.employer, 'vieillesse-plafonnee').baseCents).toBe(previous)
      expect(line(pay.employer, 'agirc-arrco-t2').baseCents).toBe(Math.max(Math.min(gross, 8 * months * lawPeriod) - months * lawPeriod, 0))
    }
  })

  it('keeps the annual ceiling for twelve months and for a TNS', () => {
    expect(contributionContext().periodCeilingCents).toBe(PASS_CENTS)
    const short = contributionContext({ payMonths: 6 })
    expect(short.passCents).toBe(PASS_CENTS)
    expect(tnsContributions(k(100_000), short).totalCents).toBe(tnsContributions(k(100_000)).totalCents)
  })

  it('raises the capped contributions of a short year less than the pay, and says so', () => {
    const inputs: RemunerationInputs = { ...HIGH, resultBeforePayCents: k(80_000), payMonths: 6 }
    const s = simulateScenario(inputs, k(80_000))
    expect(line(s.pay.lines, 'vieillesse-plafonnee').baseCents).toBe(6 * lawPeriod)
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
