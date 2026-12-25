/**
 * "Rémunération et dividendes" on plain values (lib/remuneration): worked
 * examples per status, the TNS dividends above 10 % of the capital, PFU
 * against the scale, the IS thresholds, the legal reserve, the income tax
 * and the optimiser. Fictitious figures. Sources: CGI art. 83, 158, 197,
 * 200 A, 219, 223 sexies, 1657; CSS art. L131-6, L136-2, L136-3, L136-8
 * (LFSS 2026); C. com. L232-10;
 * décret n° 2024-688; PASS 2026 (48 060 €).
 */

import { describe, expect, it } from 'vitest'
import { householdOf, incomeTax, salaryAfterDeduction, taxDay } from '../income-tax'
import { employeePay, employeePayForCost, tnsContributions, tnsPayForCost } from '../social-contributions'
import { optimalCost, simulate, simulateScenario } from '../simulate'
import { breakdownRows, SCENARIO_ORDER, simulatedDividendsCents, taxationLabels } from '../breakdown'
import { RemunerationInputsSchema, type RemunerationInputs } from '../schemas'
import { selfEmployedFigures, sourcesFor } from '../sources'
import { simpleCardSentence, simpleSplitSentence, SIMPLE_CARD_HINT, SIMPLE_CARD_TITLE } from '../simple-wording'
import { jargonIn } from '@/lib/simple/vocabulary'

const k = (euros: number) => Math.round(euros * 100)

/** Plafond annuel de la sécurité sociale 2026 (arrêté du 22 décembre 2025). */
const PASS_CENTS = k(48_060)
/** The tax on the incomes of 2026, read from @kledg/law on 31 December 2027 (the scale of LFI 2026, the latest held). */
const TAX_DAY = taxDay(2026)
const SINGLE = householdOf({}, TAX_DAY)
const COUPLE = householdOf({ familySituation: 'married' }, TAX_DAY)
const COUPLE_ONE_CHILD = householdOf({ familySituation: 'married', children: 1 }, TAX_DAY)

/** A SASU whose président holds the whole capital, single, no other income. */
const SASU: RemunerationInputs = {
  resultBeforePayCents: k(100_000),
  status: 'assimile',
  reducedRate: true,
  reducedRateCeilingCents: k(42_500),
  legalReserveRequired: true,
  capitalCents: k(1_000),
  legalReserveCents: k(100),
  priorLossesCents: 0,
  shareBp: 10_000,
  premiumsCents: 0,
  currentAccountCents: 0,
  familySituation: 'single',
  otherIncomeCents: 0,
  dividendTaxation: 'best',
  distributionBp: 10_000,
  mixBp: 5_000,
}

/** An EURL whose gérant is the associé unique (TNS), capital 10 000 €, current account 5 000 €. */
const EURL: RemunerationInputs = { ...SASU, status: 'tns', resultBeforePayCents: k(50_000), capitalCents: k(10_000), legalReserveCents: 0, currentAccountCents: k(5_000) }

describe('income tax (CGI art. 197, scale of LFI 2026)', () => {
  it('applies the scale per part', () => {
    // (29 579 - 11 600) x 11 % + (30 000 - 29 579) x 30 % = 1 977,69 + 126,30
    expect(incomeTax(k(30_000), SINGLE, TAX_DAY).taxCents).toBe(k(2_103.99))
    expect(incomeTax(k(30_000), SINGLE, TAX_DAY).marginalRateBp).toBe(3_000)
    expect(incomeTax(k(11_600), SINGLE, TAX_DAY).taxCents).toBe(0)
  })

  it('grants the décote under 1 982 € of tax for a single person', () => {
    // 924 € by the scale; décote 897 - 45,25 % x 924 = 478,89
    const r = incomeTax(k(20_000), SINGLE, TAX_DAY)
    expect(r.grossTaxCents).toBe(k(924))
    expect(r.decoteCents).toBe(k(478.89))
    expect(r.taxCents).toBe(k(445.11))
  })

  it('caps the advantage of each half part above the couple at 1 807 €', () => {
    const couple = incomeTax(k(150_000), COUPLE, TAX_DAY)
    const withChild = incomeTax(k(150_000), COUPLE_ONE_CHILD, TAX_DAY)
    expect(withChild.capped).toBe(true)
    expect(withChild.taxCents).toBe(couple.taxCents - k(1_807))
  })

  it('deducts 10 % for professional expenses within 509 € and 14 555 € (CGI art. 83, 3°)', () => {
    expect(salaryAfterDeduction(k(40_000), TAX_DAY)).toBe(k(36_000))
    expect(salaryAfterDeduction(k(3_000), TAX_DAY)).toBe(k(2_491))
    expect(salaryAfterDeduction(k(200_000), TAX_DAY)).toBe(k(185_445))
    expect(salaryAfterDeduction(0, TAX_DAY)).toBe(0)
  })
})

describe('assimilé salarié contributions (cadre, 2026)', () => {
  it('computes each contribution on its base for a gross pay of 40 000 €', () => {
    const pay = employeePay(k(40_000))
    // Employer: 13 + 8,55 + 2,11 + 5,25 + 0,30 + 0,10 + 0,75 + 4,72 + 1,29 + 0,036 + 1,50 + 0,55 + 0,68 = 38,836 %
    expect(pay.employerCents).toBe(k(15_534.4))
    // Employee: 6,90 + 0,40 + 3,15 + 0,86 + 0,024 % of the gross, CSG and CRDS 9,7 % of 39 900 €
    expect(pay.employeeCents).toBe(k(8_403.9))
    expect(pay.netCents).toBe(k(31_596.1))
    // The non deductible CSG and CRDS (2,9 % of 39 900 €) stay taxable
    expect(pay.taxableCents).toBe(k(32_753.2))
    // CSS art. L136-2, I: 98,25 % of 40 000 € plus the employer's prévoyance contribution (600 €) without reduction
    expect(pay.employee.find((l) => l.id === 'csg-crds')?.baseCents).toBe(k(39_900))
  })

  it('adds the T2 contributions above the PASS (48 060 €)', () => {
    const pay = employeePay(k(100_000))
    expect(pay.employer.find((l) => l.id === 'agirc-arrco-t2')).toMatchObject({ baseCents: k(100_000) - PASS_CENTS, cents: k(6_726.23) })
    expect(pay.employer.find((l) => l.id === 'cet')?.baseCents).toBe(k(100_000))
  })

  it('finds the largest gross pay within a budget', () => {
    const pay = employeePayForCost(k(100_000))
    expect(pay.costCents).toBeLessThanOrEqual(k(100_000))
    expect(employeePay(pay.grossCents + 1).costCents).toBeGreaterThan(k(100_000))
    expect(employeePayForCost(0).grossCents).toBe(0)
  })
})

describe('TNS contributions (assiette unique, décret n° 2024-688)', () => {
  it('computes the contributions of a 50 000 € budget on the base after the 26 % abatement', () => {
    const c = tnsContributions(k(50_000))
    expect(c.abatementCents).toBe(k(13_000))
    expect(c.baseCents).toBe(k(37_000))
    const line = (id: string) => c.lines.find((l) => l.id === id)?.cents
    expect(line('indemnites-journalieres')).toBe(k(185))
    // 17,15 % up to the PASS and 0,72 % on the whole base
    expect(line('retraite-base')).toBe(k(6_611.9))
    expect(line('retraite-complementaire')).toBe(k(2_997))
    expect(line('invalidite-deces')).toBe(k(481))
    expect(line('allocations-familiales')).toBe(0)
    expect(line('csg-crds')).toBe(k(3_589))
    expect(line('formation')).toBe(k(120.15))
    // Maladie: between 4 % at 60 % of the PASS and 6,5 % at 110 %
    expect(line('maladie')).toBeGreaterThan(k(37_000 * 0.04))
    expect(line('maladie')).toBeLessThan(k(37_000 * 0.065))
    const pay = tnsPayForCost(k(50_000))
    expect(pay.netCents).toBe(k(50_000) - c.totalCents)
    expect(pay.taxableCents).toBe(pay.netCents + k(1_073))
  })

  it('keeps the minimum contributions without any pay', () => {
    const c = tnsContributions(0)
    expect(c.baseCents).toBe(0)
    // Minimum bases: 11,5 % of the PASS (pension, disability), 40 % (daily allowances)
    expect(c.totalCents).toBeGreaterThan(k(1_000))
    expect(tnsPayForCost(0).netCents).toBe(-c.totalCents)
  })

  it('charges maladie at 8,5 % up to 3 PASS and 6,5 % above', () => {
    const base = 4 * PASS_CENTS
    const c = tnsContributions(Math.round(base / 0.74))
    const sick = c.lines.find((l) => l.id === 'maladie')?.cents ?? 0
    const expected = Math.round((3 * PASS_CENTS * 850) / 10_000) + Math.round(((c.baseCents - 3 * PASS_CENTS) * 650) / 10_000)
    expect(sick).toBe(expected)
  })
})

describe('SASU président, 100 000 € before pay (worked example)', () => {
  const sim = simulate(SASU)

  it('all in dividends: IS 20 750 €, scale better than the PFU, net 58 757,21 €', () => {
    const s = sim.scenarios.allDividends
    // IS: 42 500 x 15 % + 57 500 x 25 %
    expect(s.company.corporateTaxCents).toBe(k(20_750))
    // Legal reserve already at a tenth of the capital: nothing more
    expect(s.company.legalReserveCents).toBe(0)
    expect(s.dividends.receivedCents).toBe(k(79_250))
    // Prélèvements sociaux of 18,6 % (LFSS 2026)
    expect(s.dividends.socialLeviesCents).toBe(k(14_740.5))
    // Scale: 79 250 x 60 % - 6,8 % x 79 250 = 42 161 €; tax 1 977,69 + 12 582 x 30 %
    expect(s.dividends.taxation).toBe('bareme')
    expect(s.incomeTax.directorCents).toBe(k(5_752.29))
    // PFU would have been 12,8 % x 79 250
    expect(s.incomeTax.other).toEqual({ taxation: 'pfu', directorCents: k(10_144) })
    expect(s.person.netIncomeCents).toBe(k(58_757.21))
  })

  it('all in pay: no IS, no dividends, the net after income tax', () => {
    const s = sim.scenarios.allPay
    expect(s.company.profitBeforeTaxCents).toBeGreaterThanOrEqual(0)
    expect(s.company.corporateTaxCents).toBe(0)
    expect(s.dividends.receivedCents).toBe(0)
    expect(s.person.netIncomeCents).toBe(s.pay.netCents - s.incomeTax.directorCents)
    expect(s.leviesCents).toBe(s.pay.employerContributionsCents + s.pay.employeeContributionsCents + s.incomeTax.directorCents)
  })

  it('the optimum gives at least what each scenario and each point of the curve gives', () => {
    const best = sim.scenarios.optimum.person.netIncomeCents
    for (const id of SCENARIO_ORDER) expect(best).toBeGreaterThanOrEqual(sim.scenarios[id].person.netIncomeCents)
    for (const point of sim.curve) expect(best).toBeGreaterThanOrEqual(point.netIncomeCents)
    expect(sim.curve).toHaveLength(21)
  })

  it('shows the same figures in the comparison rows', () => {
    const rows = breakdownRows(sim)
    expect(rows.find((r) => r.id === 'net')?.values.allDividends).toBe(k(58_757.21))
    expect(rows.find((r) => r.id === 'is')?.values.allDividends).toBe(k(20_750))
  })

  it('labels the levies and the two taxations with the rates of the year on the dividends simulated (GAPS 185)', () => {
    const rows = breakdownRows(sim)
    // CSG 10,6 % + CRDS 0,5 % + prélèvement de solidarité 7,5 % (CGI art. 235 ter)
    expect(rows.find((r) => r.id === 'levies')?.label).toBe('Prélèvements sociaux (18,6\u00a0%)')
    expect(rows.find((r) => r.id === 'tns-dividends')?.label).toBe('Cotisations sur la part des dividendes au-delà de 10\u00a0%')
    expect(taxationLabels(2026, simulatedDividendsCents(sim))).toEqual({ pfu: 'Prélèvement forfaitaire unique (31,4\u00a0%)', bareme: 'Barème progressif après abattement de 40\u00a0%' })
    // 2025: CSG of 9,2 % on investment income
    expect(taxationLabels(2025, simulatedDividendsCents(sim)).pfu).toBe('Prélèvement forfaitaire unique (30\u00a0%)')
  })
})

describe('EURL gérant majoritaire (TNS), 50 000 € before pay (worked example)', () => {
  it('all in dividends: the part above 10 % of capital and current account bears the TNS contributions (CSS L136-3, II, 2°)', () => {
    const s = simulateScenario(EURL, 0, 'allDividends')
    // IS 42 500 x 15 % + 7 500 x 25 % = 8 250; legal reserve 1 000 (a tenth of the capital, below 5 %)
    expect(s.company.corporateTaxCents).toBe(k(8_250))
    expect(s.company.legalReserveCents).toBe(k(1_000))
    expect(s.dividends.receivedCents).toBe(k(40_750))
    // Threshold: 10 % x (10 000 + 5 000)
    expect(s.dividends.thresholdCents).toBe(k(1_500))
    expect(s.dividends.activityPartCents).toBe(k(39_250))
    // Prélèvements sociaux only on the 1 500 € under the threshold
    expect(s.dividends.socialLeviesCents).toBe(k(279))
    expect(s.dividends.tnsContributionsCents).toBe(tnsContributions(k(39_250)).totalCents - tnsContributions(0).totalCents)
    expect(s.dividends.tnsContributionsCents).toBeGreaterThan(k(10_000))
  })

  it('pays no social contributions on dividends under the threshold', () => {
    const s = simulateScenario({ ...EURL, capitalCents: k(500_000), legalReserveCents: k(50_000) }, 0, 'allDividends')
    expect(s.dividends.activityPartCents).toBe(0)
    expect(s.dividends.tnsContributionsCents).toBe(0)
    expect(s.dividends.socialLeviesCents).toBe(Math.round((s.dividends.receivedCents * 1_860) / 10_000))
  })

  it('all in pay: the whole budget goes to the gérant and his contributions', () => {
    const s = simulateScenario(EURL, k(50_000), 'allPay')
    expect(s.company.corporateTaxCents).toBe(0)
    expect(s.pay.employerContributionsCents).toBe(tnsContributions(k(50_000)).totalCents)
    expect(s.pay.netCents).toBe(k(50_000) - s.pay.employerContributionsCents)
    expect(s.pay.grossCents).toBeNull()
  })

  it('an assimilé salarié never pays social contributions on dividends', () => {
    const s = simulateScenario({ ...EURL, status: 'assimile' }, 0, 'allDividends')
    expect(s.dividends.thresholdCents).toBeNull()
    expect(s.dividends.socialLeviesCents).toBe(Math.round((k(40_750) * 1_860) / 10_000))
  })
})

describe('PFU against the scale (CGI art. 200 A, 158, 3, 2°)', () => {
  it('takes the flat 12,8 % when asked, the scale with the 40 % abatement when asked', () => {
    const pfu = simulateScenario({ ...SASU, dividendTaxation: 'pfu' }, 0)
    expect(pfu.dividends.taxation).toBe('pfu')
    expect(pfu.dividends.pfuCents).toBe(k(10_144))
    expect(pfu.incomeTax.directorCents).toBe(k(10_144))
    const scale = simulateScenario({ ...SASU, dividendTaxation: 'bareme' }, 0)
    expect(scale.dividends.pfuCents).toBe(0)
    expect(scale.incomeTax.directorCents).toBe(k(5_752.29))
  })

  it('prefers the PFU for a household already in the top brackets', () => {
    const s = simulateScenario({ ...SASU, otherIncomeCents: k(250_000) }, 0)
    expect(s.dividends.taxation).toBe('pfu')
    // PFU of 12,8 % on 79 250 € of dividends, plus the contribution on high incomes: 3 % of the 79 250 € above
    // 250 000 € of revenu fiscal de référence for a single person (CGI art. 223 sexies).
    expect(s.incomeTax.highIncomeContributionCents).toBe(k(2_377.5))
    expect(s.incomeTax.directorCents).toBe(k(10_144 + 2_377.5))
    expect(s.incomeTax.other?.directorCents).toBeGreaterThan(k(10_144 + 2_377.5))
  })

  it('owes no contribution on high incomes under the threshold, doubled for a couple', () => {
    expect(simulateScenario(SASU, 0).incomeTax.highIncomeContributionCents).toBe(0)
    const couple = simulateScenario({ ...SASU, otherIncomeCents: k(250_000), familySituation: 'married' }, 0)
    expect(couple.incomeTax.highIncomeContributionCents).toBe(0)
  })

  it('counts the whole dividends in the reference income at the scale too (the 40 % abatement is added back)', () => {
    const s = simulateScenario({ ...SASU, otherIncomeCents: k(250_000), dividendTaxation: 'bareme' }, 0)
    // 79 250 € of dividends less the deductible CSG (6,8 %): 3 % of 73 861 €
    expect(s.incomeTax.highIncomeContributionCents).toBe(k(2_215.83))
  })

  it('says the contribution on high incomes is in the tax, and names the year of the ceiling', () => {
    const high = simulate({ ...SASU, otherIncomeCents: k(250_000) }).notes.join(' ')
    expect(high).toContain('223 sexies')
    expect(high).toContain('Au-delà de 250\u202f000\u00a0€ de revenu fiscal de référence (500\u202f000\u00a0€ pour un couple), la contribution exceptionnelle sur les hauts revenus de 3\u202f% puis 4\u202f%')
    expect(simulate(SASU).notes.join(' ')).not.toContain('223 sexies')
    expect(simulate({ ...SASU, ceilingYear: 2025 }).notes.join(' ')).toMatch(/SMIC, .*impôt sur le revenu de 2025, l’année de l’exercice/)
    // 2027: the ceiling of 2027 (arrêté held by @kledg/law), the scale of the incomes of 2025, the latest published.
    expect(simulate({ ...SASU, ceilingYear: 2027 }).notes.join(' ')).toMatch(/Le barème de l’impôt sur les revenus de 2027 n’est pas encore publié\s: celui des revenus de 2025 est appliqué/)
    expect(simulate(SASU).notes.join(' ')).toContain('taux notifié')
    expect(simulate({ ...SASU, accidentRateBp: 120 }).notes.join(' ')).not.toContain('taux notifié')
  })
})

describe('optional inputs (RemunerationInputsSchema)', () => {
  it('accepts a simulation without them and with them, and refuses a versement mobilité rate above 5 %', () => {
    expect(RemunerationInputsSchema.safeParse(SASU).success).toBe(true)
    const full = { ...SASU, familyShareBp: 4_000, ceilingYear: 2025, tnsTraining: 'craft', headcount: 60, accidentRateBp: 120, mobilityRateBp: 295 }
    expect(RemunerationInputsSchema.parse(full)).toMatchObject({ headcount: 60, tnsTraining: 'craft', ceilingYear: 2025 })
    expect(RemunerationInputsSchema.safeParse({ ...SASU, mobilityRateBp: 600 }).success).toBe(false)
    expect(RemunerationInputsSchema.safeParse({ ...SASU, tnsTraining: 'farmer' }).success).toBe(false)
    expect(RemunerationInputsSchema.safeParse({ ...SASU, headcount: 1.5 }).success).toBe(false)
  })

  it('costs more for the company from eleven and from fifty employees', () => {
    const cost = (headcount: number) => simulateScenario({ ...SASU, headcount, mobilityRateBp: 200 }, k(60_000)).pay.grossCents ?? 0
    // Within the same budget, a higher employer rate leaves a lower gross pay
    expect(cost(11)).toBeLessThan(cost(10))
    expect(cost(50)).toBeLessThan(cost(11))
  })
})

describe('IS thresholds (CGI art. 219, I)', () => {
  const allDividends = (inputs: Partial<RemunerationInputs>) => simulateScenario({ ...SASU, ...inputs }, 0).company.corporateTaxCents

  it('taxes 15 % up to 42 500 € then 25 %', () => {
    expect(allDividends({ resultBeforePayCents: k(42_500) })).toBe(k(6_375))
    expect(allDividends({ resultBeforePayCents: k(42_504) })).toBe(k(6_376))
  })

  it('taxes everything at 25 % without the reduced rate, and follows a prorated ceiling', () => {
    expect(allDividends({ resultBeforePayCents: k(42_500), reducedRate: false })).toBe(k(10_625))
    // Six months: ceiling 21 250 €
    expect(allDividends({ resultBeforePayCents: k(42_500), reducedRateCeilingCents: k(21_250) })).toBe(k(3_188 + 5_313))
  })

  it('pays no IS and no dividends on a loss', () => {
    const s = simulateScenario({ ...SASU, resultBeforePayCents: k(-5_000) }, 0)
    expect(s.company.corporateTaxCents).toBe(0)
    expect(s.company.dividendsCents).toBe(0)
    expect(simulate({ ...SASU, resultBeforePayCents: k(-5_000) }).notes[0]).toContain('rien à verser')
  })
})

describe('legal reserve (C. com. L232-10)', () => {
  const base = { ...SASU, resultBeforePayCents: k(42_500), capitalCents: k(100_000), legalReserveCents: 0 }

  it('sets aside a twentieth of the profit after tax until a tenth of the capital', () => {
    // Profit after IS: 42 500 - 6 375 = 36 125; 5 % = 1 806,25
    const s = simulateScenario(base, 0)
    expect(s.company.legalReserveCents).toBe(k(1_806.25))
    expect(s.company.dividendsCents).toBe(k(36_125 - 1_806.25))
    // Only 500 € missing to reach 10 000 €
    expect(simulateScenario({ ...base, legalReserveCents: k(9_500) }, 0).company.legalReserveCents).toBe(k(500))
  })

  it('works on the profit less prior losses, and keeps the prior losses out of the dividends', () => {
    const s = simulateScenario({ ...base, priorLossesCents: k(6_125) }, 0)
    // (36 125 - 6 125) / 20 = 1 500
    expect(s.company.legalReserveCents).toBe(k(1_500))
    expect(s.company.distributableCents).toBe(k(36_125 - 6_125 - 1_500))
  })

  it('does not apply to a form without legal reserve', () => {
    expect(simulateScenario({ ...base, legalReserveRequired: false }, 0).company.legalReserveCents).toBe(0)
  })

  it('distributes only the share asked, the rest stays in the company', () => {
    const s = simulateScenario({ ...base, distributionBp: 5_000 }, 0)
    expect(s.company.dividendsCents).toBe(Math.floor((k(36_125 - 1_806.25) * 5_000) / 10_000))
    expect(s.company.retainedCents).toBe(k(36_125) - s.company.dividendsCents)
  })

  it('gives the director his share of the dividends only', () => {
    const s = simulateScenario({ ...base, shareBp: 6_000 }, 0)
    expect(s.dividends.receivedCents).toBe(Math.floor((s.company.dividendsCents * 6_000) / 10_000))
  })
})

describe('optimiser', () => {
  it('never does worse as the result before pay grows (monotonicity)', () => {
    for (const status of ['assimile', 'tns'] as const) {
      let previous = Number.NEGATIVE_INFINITY
      for (const result of [10_000, 30_000, 60_000, 100_000, 150_000, 250_000]) {
        const net = simulate({ ...SASU, status, resultBeforePayCents: k(result) }).scenarios.optimum.person.netIncomeCents
        expect(net).toBeGreaterThanOrEqual(previous)
        previous = net
      }
    }
  })

  it('stays within the budget, rounded to the euro', () => {
    const cost = optimalCost(EURL)
    expect(cost).toBeGreaterThanOrEqual(0)
    expect(cost).toBeLessThanOrEqual(EURL.resultBeforePayCents)
    expect(optimalCost({ ...SASU, resultBeforePayCents: 0 })).toBe(0)
  })

  it('beats every scenario of a TNS too', () => {
    const sim = simulate(EURL)
    for (const id of SCENARIO_ORDER) expect(sim.scenarios.optimum.person.netIncomeCents).toBeGreaterThanOrEqual(sim.scenarios[id].person.netIncomeCents)
  })
})

describe('inputs, sources and plain words', () => {
  it('validates the inputs with French messages', () => {
    expect(RemunerationInputsSchema.safeParse(SASU).success).toBe(true)
    const wrong = RemunerationInputsSchema.safeParse({ ...SASU, shareBp: 12_000, householdParts: 1.3 })
    expect(wrong.success).toBe(false)
    expect(wrong.error?.issues.map((i) => i.message)).toEqual(['Part du capital invalide\u00a0: entre 0 et 100 %', 'Les parts vont par quarts (1 ; 1,25 ; 1,5...)'])
  })

  it('cites the TNS texts for a gérant, the URSSAF rates for a président', () => {
    const year = { year: 2026, dividendsCents: k(79_250) }
    expect(sourcesFor('tns', year).map((s) => s.label).join(' ')).toContain('L131-6')
    expect(sourcesFor('tns', year).map((s) => s.label).join(' ')).toContain('L136-3, II, 2°')
    expect(sourcesFor('assimile', year).map((s) => s.label).join(' ')).toContain('L136-2')
    expect(sourcesFor('assimile', year).map((s) => s.label).join(' ')).toContain('URSSAF')
    expect(sourcesFor('assimile', year).every((s) => s.url.startsWith('https://'))).toBe(true)
  })

  it('cites the texts of the year simulated with their figures, the prélèvement de solidarité under CGI art. 235 ter (GAPS 185)', () => {
    const labels = (year: number) => sourcesFor('assimile', { year, dividendsCents: k(79_250) }).map((s) => s.label)
    expect(labels(2026)).toContain('CGI, art. 235 ter (prélèvement de solidarité sur les revenus du capital en 2026\u00a0: 7,5\u00a0%)')
    expect(labels(2026)).toContain('CSS, art. L136-8 (taux de la CSG sur les revenus du capital en 2026\u00a0: 10,6\u00a0%)')
    expect(labels(2026).join(' ')).toContain('plafond 2026\u00a0: 48\u00a0060\u00a0€')
    expect(labels(2025)).toContain('CSS, art. L136-8 (taux de la CSG sur les revenus du capital en 2025\u00a0: 9,2\u00a0%)')
    expect(labels(2025).join(' ')).toContain('plafond 2025\u00a0: 47\u00a0100\u00a0€')
    expect(labels(2026).join(' ')).not.toContain('L235-1')
  })

  it('quotes the figures of décret n° 2024-688 and of the LFSS 2026 from @kledg/law, by year', () => {
    // CSS D621-1: 8,5 % up to 3 ceilings (Securite_sociale_d621_1.cotisationMaladie, Securite_sociale_d621_2.tauxReduitMaladie); L136-3 and D136-5: abatement of 26 % (Securite_sociale_d136_5.bornesAbattement, Securite_sociale_l136_3.assietteContribution)
    expect(selfEmployedFigures(2026)).toEqual({ healthRateBp: 850, thresholdCeilings: 3, abatementBp: 2_600 })
    // The single base starts with the periods of 2025: no abatement before
    expect(selfEmployedFigures(2024)).toBeNull()
    const tns = (year: number) => sourcesFor('tns', { year, dividendsCents: 0 }).map((s) => s.label)
    expect(tns(2026).find((l) => l.startsWith('Décret n° 2024-688'))).toContain('en 2026, maladie de 8,5\u00a0% jusqu’à 3\u00a0plafonds, abattement d’assiette de 26\u00a0%)')
    expect(tns(2024).find((l) => l.startsWith('Décret n° 2024-688'))).not.toContain('maladie de')
    // LFSS 2026, art. 12: the CSG on investment income from 1 January 2026 (csgRate)
    expect(tns(2026).find((l) => l.startsWith('Loi n° 2025-1403'))).toContain('taux de la CSG sur les revenus de capitaux, portée à 10,6\u00a0%)')
  })

  it('words the simple home card without jargon', () => {
    const texts = [SIMPLE_CARD_TITLE, SIMPLE_CARD_HINT, simpleCardSentence(k(80_000), k(55_000)), simpleSplitSentence(k(10_000), k(40_000)), simpleSplitSentence(0, k(40_000)), simpleSplitSentence(k(10_000), 0), simpleSplitSentence(0, 0)]
    for (const text of texts) expect(jargonIn(text)).toEqual([])
    expect(simpleCardSentence(k(80_000), k(55_000))).toBe('Avec 80 000 € de bénéfice prévu avant votre rémunération, vous pourriez garder environ 55 000 € après impôts et cotisations.')
  })
})
