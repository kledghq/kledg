/**
 * The rules of lib/corporate-tax keep their constants local where a client
 * component reaches them (rules.ts, through the group simulation): each one
 * is compared here with the Catala rule of @kledg/law, which quotes the
 * text. Also the rules the worksheet takes straight from the package.
 *
 * Sources: CGI art. 209, I https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048847486,
 * art. 219, I https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542939,
 * art. 220 quinquies https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053560738,
 * art. 235 ter ZC https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031011715,
 * art. 238 bis https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054402913,
 * art. 1668 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033836779,
 * art. 1668 D https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000022178453,
 * annexe III, art. 359 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006299811,
 * art. 39, 1, 2° https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542680.
 */

import { describe, expect, it } from 'vitest'
import {
  carryBack,
  corporateTax,
  corporateTaxInstalment,
  deficitCarryForward,
  instalmentExemption,
  isInstalment2571,
  lastInstalmentMinimum,
  longTermGainTax,
  patronageReduction,
  socialContribution,
  socialContributionInstalments,
} from '@kledg/law'
import { acompteFormLines, acomptesNotDue, bodyExemptFromAcomptes, mayStopAcomptes, quarterOf, referenceTax, rentalContributionAcompte, scheduleAcomptes, socialContributionAcompte } from '../acomptes'
import { goodwillAdjustments, isDeductibleGoodwill, manualAdjustments, type ManualLine } from '../adjustments'
import { computeCorporateTax, type ComputeInput } from '../compute'
import { deficitCap, durationOf, lastAcompteFloor, REDUCED_RATE_PROFIT_CEILING_CENTS, taxAtRates } from '../rules'

const EUR = 100
const YEAR = durationOf('2026-01-01', '2026-12-31')
const CLOSING = '2026-12-31'

function applicable<T extends { applicable: boolean }>(value: T): Extract<T, { applicable: true }> {
  if (!value.applicable) throw new Error('no rule held on that day')
  return value as Extract<T, { applicable: true }>
}

function input(over: Partial<ComputeInput> = {}): ComputeInput {
  return { regime: 'normal', duration: YEAR, accountingResultCents: 0, adjustments: [], credits: [], deficitsOpeningCents: 0, turnoverCents: 500_000 * EUR, capitalPaidUp: true, naturalPersons75: true, ...over }
}

describe('deficits carried forward (CGI art. 209, I)', () => {
  it.each([
    [800_000 * EUR, 0],
    [1_000_000 * EUR, 0],
    [3_000_000 * EUR, 0],
    [3_000_000 * EUR, 500_000 * EUR],
    [1_200_000 * EUR, 500_000 * EUR],
    // Above 2^31 cents.
    [31_000_000 * EUR, 0],
    [31_000_000 * EUR, 4_000_000 * EUR],
    [100_000_001 * EUR + 1, 123_456_78],
  ])('deficitCap(%i, waivers %i) is the cap of the law', (profit, waivers) => {
    const law = applicable(deficitCarryForward({ asOf: CLOSING, taxResultCents: profit, openingDeficitsCents: 900_000_000 * EUR, procedureWaiversCents: waivers }))
    expect(deficitCap(profit, waivers)).toBe(law.capCents)
  })

  it('raises the 1 000 000 € limit by the debt waivers of a conciliation or an insolvency procedure', () => {
    // Profit 3 000 000 €, waivers 500 000 €: 1 500 000 € + 50 % of 1 500 000 € = 2 250 000 € (2 000 000 € without them).
    expect(deficitCap(3_000_000 * EUR)).toBe(2_000_000 * EUR)
    expect(deficitCap(3_000_000 * EUR, 500_000 * EUR)).toBe(2_250_000 * EUR)
    const c = computeCorporateTax(input({ accountingResultCents: 3_000_000 * EUR, deficitsOpeningCents: 5_000_000 * EUR, debtWaiversCents: 500_000 * EUR }))
    expect(c.deficits).toMatchObject({ capCents: 2_250_000 * EUR, imputedCents: 2_250_000 * EUR, waiversCents: 500_000 * EUR, closingCents: 2_750_000 * EUR })
    expect(c.taxableProfitCents).toBe(750_000 * EUR)
    expect(c.lines.find((l) => l.id === 'deficits')?.hint).toContain('abandons de créances')
  })

  it('adds the deficits transferred to the company to those it may impute (2058-B K4 bis, 2033-D 982 bis)', () => {
    const c = computeCorporateTax(input({ accountingResultCents: 100_000 * EUR, deficitsOpeningCents: 30_000 * EUR, transferredDeficitsCents: 50_000 * EUR }))
    expect(c.deficits).toMatchObject({ openingCents: 30_000 * EUR, transferredCents: 50_000 * EUR, imputedCents: 80_000 * EUR, closingCents: 0 })
  })
})

describe('carry-back of a deficit (CGI art. 220 quinquies)', () => {
  const previous = { profitCents: 200_000 * EUR, reducedRate: true, ceilingCents: REDUCED_RATE_PROFIT_CEILING_CENTS }

  it('carries back at most the deficit, the previous profit and 1 000 000 €, like the law', () => {
    for (const [deficit, requested, profit] of [
      [300_000, 300_000, 200_000],
      [150_000, 300_000, 200_000],
      [300_000, 50_000, 200_000],
      [30_000_000, 30_000_000, 25_000_000],
    ] as const) {
      const c = computeCorporateTax(input({ accountingResultCents: -deficit * EUR, carryBack: { requestedCents: requested * EUR, previous: { ...previous, profitCents: profit * EUR } } }))
      const law = applicable(carryBack({ asOf: CLOSING, deficitCents: deficit * EUR, optionCents: requested * EUR, previousProfitCents: profit * EUR }))
      expect(c.carryBack?.carriedBackCents).toBe(law.carriedBackCents)
      expect(c.deficits.createdCents).toBe(law.carriedForwardCents)
      expect(c.deficits.closingCents).toBe(law.carriedForwardCents)
    }
  })

  it('fills ZL (2058-A) or 356 (2033-B), leaves the rest to carry forward and estimates the créance', () => {
    const c = computeCorporateTax(input({ accountingResultCents: -300_000 * EUR, carryBack: { requestedCents: 300_000 * EUR, previous } }))
    expect(c.lines.find((l) => l.id === 'carry-back')).toMatchObject({ formLine: 'ZL', euros: 200_000 })
    expect(c.lines.find((l) => l.id === 'taxable')).toMatchObject({ formLine: 'XO', euros: -100_000 })
    // The previous exercice paid 6 375 € + 25 % of 157 500 € = 45 750 € on 200 000 €: all of it comes back.
    expect(c.carryBack).toMatchObject({ ceilingCents: 200_000 * EUR, carriedBackCents: 200_000 * EUR, receivableCents: 45_750 * EUR })
    const simplified = computeCorporateTax(input({ regime: 'simplified', accountingResultCents: -300_000 * EUR, carryBack: { requestedCents: 100_000 * EUR, previous } }))
    expect(simplified.lines.find((l) => l.id === 'carry-back')).toMatchObject({ formLine: '356', euros: 100_000 })
    // 100 000 € off the top of 200 000 €, all at 25 %.
    expect(simplified.carryBack?.receivableCents).toBe(25_000 * EUR)
  })

  it('carries nothing back without the previous return, nor from a profit', () => {
    expect(computeCorporateTax(input({ accountingResultCents: -300_000 * EUR, carryBack: { requestedCents: 300_000 * EUR, previous: null } })).carryBack).toMatchObject({ previousKnown: false, carriedBackCents: 0 })
    expect(computeCorporateTax(input({ accountingResultCents: 300_000 * EUR, carryBack: { requestedCents: 300_000 * EUR, previous } })).carryBack).toMatchObject({ carriedBackCents: 0 })
    expect(computeCorporateTax(input()).carryBack).toBeNull()
  })
})

describe('IS and contribution sociale against the law', () => {
  it.each([42_500, 42_501, 100_000.4, 100_000.5, 30_000_000])('taxAtRates on %d € is corporateTax', (profitEuros) => {
    const profit = Math.round(profitEuros * EUR)
    const law = applicable(corporateTax({ asOf: CLOSING, taxableProfitCents: profit, turnoverCents: 500_000 * EUR, length: { months: 12 }, capitalFullyPaidUp: true, heldByNaturalPersons75: true }))
    const c = computeCorporateTax(input({ accountingResultCents: profit }))
    expect(c.corporateTaxCents).toBe(law.taxCents)
    expect(c.reducedRate.taxCents).toBe(law.reducedTaxCents)
  })

  it('computes the contribution sociale of a large profit like the law', () => {
    const profit = 40_000_000 * EUR
    const turnover = 900_000_000 * EUR
    const c = computeCorporateTax(input({ accountingResultCents: profit, turnoverCents: turnover }))
    const law = applicable(socialContribution({ asOf: CLOSING, corporateTaxCents: c.corporateTaxCents, turnoverCents: turnover, length: { months: 12 }, capitalFullyPaidUp: true, heldByNaturalPersons75: true }))
    expect(c.socialContribution.cents).toBe(law.contributionCents)
    expect(c.socialContribution.cents).toBe(304_821 * EUR)
  })
})

describe('acomptes (CGI art. 1668; annexe III, art. 359; relevé 2571-SD)', () => {
  it('rounds the profit brought to twelve months to the euro before the rates, like the law', () => {
    // Nine months, 100 000,37 €: 133 333,826... € a year, taxed on 133 334 €.
    for (const [profit, duration, length] of [
      [10_000_037, durationOf('2026-01-01', '2026-09-30'), { months: 9 }],
      [9_999_950, durationOf('2026-01-01', '2026-07-31'), { months: 7 }],
      [3_300_000_049, durationOf('2026-01-15', '2026-12-31'), { days: 351 }],
      [4_250_050, YEAR, { months: 12 }],
    ] as const) {
      for (const reducedRate of [true, false]) {
        const law = applicable(corporateTaxInstalment({ asOf: '2027-03-15', referenceProfitCents: profit, length, reducedRate }))
        expect(referenceTax({ profitCents: profit, duration, reducedRate })).toBe(law.referenceTaxCents)
        expect(quarterOf(law.referenceTaxCents)).toBe(law.instalmentCents)
      }
    }
  })

  it('fills lines A01, A02 and A04 like the aide au calcul of the 2571-SD, each line rounded to the euro', () => {
    for (const profit of [14_250_000, 10_000_100, 4_250_300, 2_147_483_648 + 4_250_000, 99_999_900]) {
      const lines = acompteFormLines({ profitCents: profit, duration: YEAR, reducedRate: true })
      const form = isInstalment2571({ millesime: 2026, normalRateProfitCents: lines.normalBaseCents, reducedRateProfitCents: lines.reducedBaseCents })
      if (!form.available) throw new Error('form 2571 of 2026 not held')
      expect(lines.a01Cents).toBe(form.lineA01 * EUR)
      expect(lines.a02Cents).toBe(form.lineA02 * EUR)
      expect(lines.a04Cents).toBe(form.lineA04 * EUR)
    }
    // 42 500 € at 3,75 % = 1 593,75 €, typed 1 594 €; 57 501 € at 6,25 % = 3 593,81 €, typed 3 594 €.
    expect(acompteFormLines({ profitCents: 100_001 * EUR, duration: YEAR, reducedRate: true })).toMatchObject({ a01Cents: 3_594 * EUR, a02Cents: 1_594 * EUR, a04Cents: 5_188 * EUR })
  })

  it('schedules the amount of the form and the versements of the contribution sociale', () => {
    const dues = [1, 2, 3, 4].map((number) => ({ number, date: `2027-0${number * 3}-15`, legalDate: `2027-0${number * 3}-15`, deadlineId: `is-acompte:2027-12-31:${number}` }))
    const current = { label: 'exercice 2026', profitCents: 40_000_000 * EUR, duration: YEAR, reducedRate: false, filed: true }
    const schedule = scheduleAcomptes({ dues, current, previous: null, firstOnPrevious: false, socialContributionExempt: false, turnoverTwelveMonthsCents: 300_000_000 * EUR })
    expect(schedule.items.map((i) => i.amountCents)).toEqual([2_500_000 * EUR, 2_500_000 * EUR, 2_500_000 * EUR, 2_500_000 * EUR])
    // IS 10 000 000 €, less 763 000 €: 9 237 000 € x 3,3 % = 304 821 €; 0,825 % a quarter = 76 205,25 €, typed 76 205 €.
    const law = applicable(socialContributionInstalments({ asOf: '2027-03-15', previousCorporateTaxCents: 10_000_000 * EUR, allowanceCents: 763_000 * EUR }))
    expect(schedule.socialContribution).toMatchObject({ baseCents: law.baseCents, annualCents: law.totalCents, instalmentCents: 76_205 * EUR, exempt: false })
    expect(schedule.lastAcompteFloorPercent).toBe(95)
    expect(schedule.items[3].note).toContain('95 %')
    expect(schedule.items[0].note).not.toContain('95 %')
  })

  it('pays no versement of contribution sociale when exempt or at 3 000 € or less', () => {
    expect(socialContributionAcompte(10_000_000 * EUR, true)).toMatchObject({ exempt: true, instalmentCents: 0 })
    // 763 000 € + 90 909 € of IS: 3,3 % = 2 999,997 €.
    expect(socialContributionAcompte(853_909 * EUR, false)).toMatchObject({ exempt: true, instalmentCents: 0 })
    expect(socialContributionAcompte(900_000 * EUR, false)).toMatchObject({ exempt: false, instalmentCents: 1_130 * EUR })
  })

  it('computes the acompte of the contribution sur les revenus locatifs like line B01', () => {
    for (const rents of [399_900, 400_100, 12_345_678, 5_000_000_000]) {
      const form = isInstalment2571({ millesime: 2026, rentalIncomeCents: rents })
      if (!form.available) throw new Error('form 2571 of 2026 not held')
      expect(rentalContributionAcompte(rents)).toEqual({ grossCents: form.lineB01 * EUR, payableCents: form.rentalContributionPayable * EUR })
    }
    expect(rentalContributionAcompte(4_000 * EUR).payableCents).toBe(0)
  })

  it('sets the floor of the last acompte of a large company like the law', () => {
    for (const [turnover, estimated, paid] of [
      [249_999_999 * EUR, 1_000_000 * EUR, 0],
      [250_000_000 * EUR, 1_000_000 * EUR, 600_000 * EUR],
      [1_000_000_000 * EUR, 1_000_000.37 * EUR, 600_000 * EUR],
      [1_000_000_001 * EUR, 30_000_000 * EUR, 22_500_000 * EUR],
      [300_000_000 * EUR, 1_000_000 * EUR, 990_000 * EUR],
    ] as const) {
      const law = applicable(lastInstalmentMinimum({ asOf: '2026-12-15', turnoverTwelveMonthsCents: turnover, estimatedTaxCents: Math.round(estimated), paidCents: paid }))
      expect(lastAcompteFloor(turnover, Math.round(estimated), paid)).toEqual({ percent: law.percent, minimumCents: law.minimumCents })
    }
  })

  it('exempts the bodies of art. 1668, 1 and lets a company stop once the acomptes reach the IS (4 bis)', () => {
    const dues = [1, 2, 3, 4].map((number) => ({ number, legalDate: `2026-0${number * 3}-15` }))
    const base = { dues, previous: { profitCents: 500_000 * EUR, duration: YEAR, reducedRate: false }, beforePrevious: null, previousReturnDue: '2026-05-05' }
    expect(acomptesNotDue(base)).toEqual([])
    for (const body of [{ nonProfit: true, lastTurnoverCents: 83_999 * EUR }, { nonProfit: true, lastTurnoverCents: 84_000 * EUR }, { article219bis: true }, { nonProfit: true }]) {
      const law = applicable(instalmentExemption({ asOf: '2026-03-15', ...body }))
      expect(bodyExemptFromAcomptes(body)).toBe(body.lastTurnoverCents === undefined && body.nonProfit ? false : law.exempt)
      expect(acomptesNotDue({ ...base, body })).toEqual(bodyExemptFromAcomptes(body) ? [1, 2, 3, 4] : [])
    }
    expect(mayStopAcomptes(100_000 * EUR, 100_000 * EUR)).toBe(applicable(instalmentExemption({ asOf: '2026-09-15', paidCoverTax: true })).exempt)
    expect(mayStopAcomptes(99_999 * EUR, 100_000 * EUR)).toBe(false)
    expect(mayStopAcomptes(0, 0)).toBe(false)
  })
})

describe('titres de participation and mécénat (manual lines)', () => {
  const line = (kind: ManualLine['kind'], euros: number, id = kind): ManualLine => ({ id, kind, label: kind, amountCents: Math.round(euros * EUR) })
  const context = { closing: CLOSING, turnoverCents: 1_000_000 * EUR }

  it('deducts the net gain at 0 % and adds back 12 % of the gross gains (CGI art. 219, I, a quinquies)', () => {
    const r = manualAdjustments([line('participation-gain', 30_000_000), line('participation-loss', 5_000_000)], context)
    const law = applicable(longTermGainTax({ asOf: CLOSING, kind: 'participation_shares', netGainCents: 25_000_000 * EUR, grossGainsCents: 30_000_000 * EUR }))
    expect(law).toMatchObject({ rateBp: 0, costShareBp: 1200 })
    expect(r.participation).toEqual({ grossGainsCents: 30_000_000 * EUR, lossesCents: 5_000_000 * EUR, netCents: 25_000_000 * EUR, costShareCents: law.costShareCents })
    expect(r.adjustments.map((a) => [a.id, a.kind, a.amountCents, a.form.normal])).toEqual([
      ['participation-net-gain', 'deduction', 25_000_000 * EUR, 'WH'],
      ['participation-cost-share', 'reintegration', 3_600_000 * EUR, 'WQ'],
    ])
    expect(r.adjustments[1].memo).toMatchObject({ normal: 'M8', amountCents: 3_600_000 * EUR })
    // Book result 25 000 000 € of net gain: only the 12 % stay taxed.
    const c = computeCorporateTax(input({ accountingResultCents: 25_000_000 * EUR, adjustments: r.adjustments }))
    expect(c.resultBeforeDeficitsCents).toBe(3_600_000 * EUR)
    expect(c.lines.find((l) => l.id === 'participation-cost-share')?.memo).toEqual({ formLine: 'M8', euros: 3_600_000, label: 'Quote-part de 12 % des plus-values à taux zéro' })
  })

  it('adds back a net loss (ZN) and still the 12 % of the gross gains', () => {
    const r = manualAdjustments([line('participation-gain', 100_000), line('participation-loss', 250_000)], context)
    expect(r.adjustments.map((a) => [a.id, a.kind, a.amountCents, a.form.normal, a.form.simplified])).toEqual([
      ['participation-net-loss', 'reintegration', 150_000 * EUR, 'ZN', '330'],
      ['participation-cost-share', 'reintegration', 12_000 * EUR, 'WQ', '330'],
    ])
  })

  it('adds the gifts back and sets the mécénat reduction off within the IS (CGI art. 238 bis)', () => {
    const r = manualAdjustments([line('patronage', 30_000)], context)
    const law = applicable(patronageReduction({ asOf: CLOSING, giftsCents: 30_000 * EUR, turnoverCents: 1_000_000 * EUR }))
    // Ceiling 20 000 € (5 per mille of 1 000 000 € is 5 000 €): 60 % of 20 000 €.
    expect(law.reductionCents).toBe(12_000 * EUR)
    expect(r.patronage).toMatchObject({ giftsCents: 30_000 * EUR, ceilingCents: 20_000 * EUR, reductionCents: 12_000 * EUR, carriedForwardGiftsCents: 10_000 * EUR, declarationRequired: true })
    expect(r.adjustments).toMatchObject([{ id: 'patronage-gifts', kind: 'reintegration', amountCents: 30_000 * EUR }])
    expect(r.credits).toEqual([{ id: 'patronage-reduction', label: 'Réduction d’impôt mécénat (CGI, art. 238 bis)', amountCents: 12_000 * EUR, nonRefundable: true }])
    // IS of 3 000 € (20 000 € at 15 %): 9 000 € of the reduction are not paid back.
    const c = computeCorporateTax(input({ accountingResultCents: -10_000 * EUR, adjustments: r.adjustments, credits: r.credits }))
    expect(c).toMatchObject({ corporateTaxCents: 3_000 * EUR, creditsCents: 3_000 * EUR, creditsLostCents: 9_000 * EUR, totalCents: 0 })
  })

  it('reads the amounts the deficit rules take, and leaves the dated lines out without a closing day', () => {
    const lines = [line('debt-waiver', 500_000), line('transferred-deficits', 40_000), line('carry-back', 10_000), line('participation-gain', 1_000)]
    expect(manualAdjustments(lines, context)).toMatchObject({ debtWaiversCents: 500_000 * EUR, transferredDeficitsCents: 40_000 * EUR, carryBackRequestedCents: 10_000 * EUR })
    expect(manualAdjustments(lines)).toMatchObject({ adjustments: [], participation: null, patronage: null })
    expect(manualAdjustments([]).carryBackRequestedCents).toBeNull()
  })
})

describe('fonds commercial (CGI art. 39, 1, 2°): the window of the text in force at the closing', () => {
  it('follows the versions of the article', () => {
    // Closed 2026-12-31: window to 2029-12-31.
    expect(isDeductibleGoodwill('2026-01-10', '2026-12-31')).toBe(true)
    expect(isDeductibleGoodwill('2021-12-31', '2026-12-31')).toBe(false)
    expect(isDeductibleGoodwill('2030-01-01', '2030-12-31')).toBe(false)
    // Closed from 2026-01-01 to 2026-02-20: the text still stopped at 2025-12-31.
    expect(isDeductibleGoodwill('2026-01-10', '2026-01-31')).toBe(false)
    expect(isDeductibleGoodwill('2025-06-30', '2026-01-31')).toBe(true)
    // Before 2022 the article did not hold the rule.
    expect(isDeductibleGoodwill('2021-06-30', '2021-12-31')).toBe(false)
    // Without a closing day: the window in force.
    expect(isDeductibleGoodwill('2026-01-10')).toBe(true)
  })

  it('adds back the amortisation of a fonds acquired in January 2026 for an exercice closed before 21 February 2026', () => {
    const assets = [{ label: 'Fonds Lumen', acquisitionDate: '2026-01-10', yearCents: 1_000 * EUR }]
    expect(goodwillAdjustments(assets, 1_000 * EUR, '2026-01-31').adjustments).toMatchObject([{ id: 'register-goodwill', amountCents: 1_000 * EUR }])
    expect(goodwillAdjustments(assets, 1_000 * EUR, '2026-12-31').adjustments).toEqual([])
  })
})

describe('taxAtRates stays what the law package says for the remuneration simulator', () => {
  it('matches on a profit above 2^31 cents', () => {
    const law = applicable(corporateTax({ asOf: CLOSING, taxableProfitCents: 2_147_483_648 + 99, turnoverCents: 0, length: { months: 12 }, capitalFullyPaidUp: true, heldByNaturalPersons75: true }))
    expect(taxAtRates(law.roundedProfitCents, true, REDUCED_RATE_PROFIT_CEILING_CENTS).taxCents).toBe(law.taxCents)
  })
})
