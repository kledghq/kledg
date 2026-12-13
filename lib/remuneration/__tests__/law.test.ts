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
  selfEmployedBasicPension,
  selfEmployedDisabilityDeath,
  selfEmployedDividendShare,
  selfEmployedTrainingContribution,
  socialSecurityCeiling,
  trainingContribution,
  type Dated,
} from '@kledg/law'
import { describe, expect, it } from 'vitest'
import { highIncomeContribution, incomeTax } from '../income-tax'
import { contributionContext, HOURLY_SMIC_ON_1_JANUARY, PASS_BY_YEAR, PASS_CENTS, RULES, RULES_YEAR, TNS_TRAINING_KINDS } from '../rules'
import type { RemunerationInputs } from '../schemas'
import { simulateScenario } from '../simulate'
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
