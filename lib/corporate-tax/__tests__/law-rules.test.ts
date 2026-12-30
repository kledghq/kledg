/**
 * The corporate-tax rules as Kledg runs them through @kledg/law: plain
 * expectations, amounts above 2^31 cents included.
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
import * as Cgi_219 from '@kledg/law/Cgi_219'
import * as Cgi_220_e from '@kledg/law/Cgi_220_e'
import { cents, date, int, money } from '@kledg/law/valeurs'
import { acompteFormLines, acomptesNotDue, bodyExemptFromAcomptes, mayStopAcomptes, referenceTax, rentalContributionAcompte, scheduleAcomptes, socialContributionAcompte } from '../acomptes'
import { goodwillAdjustments, isDeductibleGoodwill, manualAdjustments, type ManualLine } from '../adjustments'
import { computeCorporateTax, type ComputeInput } from '../compute'
import { deficitCap, durationOf, lastAcompteFloor, reducedRateCeiling, reducedRateNaturalPersonsShare, taxAtRates } from '../rules'
import { LawNotHeldError } from '@/lib/law/held'

const EUR = 100
const YEAR = durationOf('2026-01-01', '2026-12-31')
const CLOSING = '2026-12-31'

function input(over: Partial<ComputeInput> = {}): ComputeInput {
  return { regime: 'normal', closingDate: CLOSING, duration: YEAR, accountingResultCents: 0, adjustments: [], credits: [], deficitsOpeningCents: 0, turnoverCents: 500_000 * EUR, capitalPaidUp: true, naturalPersons75: true, ...over }
}

describe('deficits carried forward (CGI art. 209, I)', () => {
  it.each([
    [800_000 * EUR, 0, 800_000 * EUR],
    [1_000_000 * EUR, 0, 1_000_000 * EUR],
    [3_000_000 * EUR, 0, 2_000_000 * EUR],
    [3_000_000 * EUR, 500_000 * EUR, 2_250_000 * EUR],
    [1_200_000 * EUR, 500_000 * EUR, 1_200_000 * EUR],
    // Above 2^31 cents.
    [31_000_000 * EUR, 0, 16_000_000 * EUR],
    [31_000_000 * EUR, 4_000_000 * EUR, 18_000_000 * EUR],
    [100_000_001 * EUR + 1, 123_456_78, 5_056_172_890],
  ])('deficitCap(%i, waivers %i) is %i', (profit, waivers, cap) => {
    expect(deficitCap(CLOSING, profit, waivers)).toBe(cap)
  })

  it('says when @kledg/law holds no rule for the day, never computing with another year', () => {
    expect(() => deficitCap('2012-12-30', 1)).toThrow(LawNotHeldError)
    expect(() => computeCorporateTax(input({ closingDate: '2022-12-31', accountingResultCents: 100_000 * EUR }))).toThrow(/2022-12-31/)
  })

  it('raises the 1 000 000 € limit by the debt waivers of a conciliation or an insolvency procedure', () => {
    // Profit 3 000 000 €, waivers 500 000 €: 1 500 000 € + 50 % of 1 500 000 € = 2 250 000 € (2 000 000 € without them).
    expect(deficitCap(CLOSING, 3_000_000 * EUR)).toBe(2_000_000 * EUR)
    expect(deficitCap(CLOSING, 3_000_000 * EUR, 500_000 * EUR)).toBe(2_250_000 * EUR)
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
  const previous = { profitCents: 200_000 * EUR, reducedRate: true, duration: { months: 12, days: 365 }, closingDate: '2025-12-31' }

  it('carries back at most the deficit, the previous profit and 1 000 000 €', () => {
    for (const [deficit, requested, profit, back, forward] of [
      [300_000, 300_000, 200_000, 200_000, 100_000],
      [150_000, 300_000, 200_000, 150_000, 0],
      [300_000, 50_000, 200_000, 50_000, 250_000],
      // Above 2^31 cents: the 1 000 000 € limit.
      [30_000_000, 30_000_000, 25_000_000, 1_000_000, 29_000_000],
    ] as const) {
      const c = computeCorporateTax(input({ accountingResultCents: -deficit * EUR, carryBack: { requestedCents: requested * EUR, previous: { ...previous, profitCents: profit * EUR } } }))
      expect(c.carryBack?.carriedBackCents).toBe(back * EUR)
      expect(c.deficits.createdCents).toBe(forward * EUR)
      expect(c.deficits.closingCents).toBe(forward * EUR)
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

describe('IS and contribution sociale', () => {
  it.each([
    [42_500, 6_375, 6_375],
    [42_501, 6_375, 6_375],
    [100_000.4, 20_750, 6_375],
    [100_000.5, 20_750, 6_375],
    [30_000_000, 7_495_750, 6_375],
  ])('taxes %d € at %d € (%d € at the reduced rate)', (profitEuros, taxEuros, reducedEuros) => {
    const c = computeCorporateTax(input({ accountingResultCents: Math.round(profitEuros * EUR) }))
    expect(c.corporateTaxCents).toBe(taxEuros * EUR)
    expect(c.reducedRate.taxCents).toBe(reducedEuros * EUR)
  })

  it('computes the contribution sociale of a large profit', () => {
    const c = computeCorporateTax(input({ accountingResultCents: 40_000_000 * EUR, turnoverCents: 900_000_000 * EUR }))
    expect(c.socialContribution.cents).toBe(304_821 * EUR)
  })
})

describe('acomptes (CGI art. 1668; annexe III, art. 359; relevé 2571-SD)', () => {
  it('rounds the profit brought to twelve months to the euro before the rates', () => {
    // Nine months, 100 000,37 €: 133 333,826... € a year, taxed on 133 334 €.
    for (const [profit, duration, reduced, normal] of [
      [10_000_037, durationOf('2026-01-01', '2026-09-30'), 2_908_400, 3_333_400],
      [9_999_950, durationOf('2026-01-01', '2026-07-31'), 3_860_700, 4_285_700],
      [3_300_000_049, durationOf('2026-01-15', '2026-12-31'), 857_481_000, 857_906_000],
      [4_250_050, YEAR, 637_500, 1_062_500],
    ] as const) {
      expect(referenceTax({ profitCents: profit, duration, reducedRate: true }, '2027-03-15')).toBe(reduced)
      expect(referenceTax({ profitCents: profit, duration, reducedRate: false }, '2027-03-15')).toBe(normal)
    }
  })

  it('fills lines A01, A02 and A04 like the aide au calcul of the 2571-SD, each line rounded to the euro', () => {
    // 42 500 € at 3,75 % = 1 593,75 €, typed 1 594 €; 57 501 € at 6,25 % = 3 593,81 €, typed 3 594 €.
    expect(acompteFormLines({ profitCents: 100_001 * EUR, duration: YEAR, reducedRate: true }, '2027-03-15')).toMatchObject({ a01Cents: 3_594 * EUR, a02Cents: 1_594 * EUR, a04Cents: 5_188 * EUR })
    // 21 517 336 €: 21 474 836 € at 6,25 % = 1 342 177,25 €.
    expect(acompteFormLines({ profitCents: 2_151_733_648, duration: YEAR, reducedRate: true }, '2027-03-15')).toMatchObject({ a01Cents: 1_342_177 * EUR, a02Cents: 1_594 * EUR, a04Cents: 1_343_771 * EUR })
    // A later year reads the latest relevé held.
    expect(acompteFormLines({ profitCents: 100_001 * EUR, duration: YEAR, reducedRate: true }, '2029-03-15').a04Cents).toBe(5_188 * EUR)
  })

  it('schedules the amount of the form and the versements of the contribution sociale', () => {
    const dues = [1, 2, 3, 4].map((number) => ({ number, date: `2027-0${number * 3}-15`, legalDate: `2027-0${number * 3}-15`, deadlineId: `is-acompte:2027-12-31:${number}` }))
    const current = { label: 'exercice 2026', profitCents: 40_000_000 * EUR, duration: YEAR, reducedRate: false, filed: true }
    const schedule = scheduleAcomptes({ dues, asOf: CLOSING, current, previous: null, firstOnPrevious: false, socialContributionExempt: false, turnoverTwelveMonthsCents: 300_000_000 * EUR })
    expect(schedule.items.map((i) => i.amountCents)).toEqual([2_500_000 * EUR, 2_500_000 * EUR, 2_500_000 * EUR, 2_500_000 * EUR])
    // IS 10 000 000 €, less 763 000 €: 9 237 000 € x 3,3 % = 304 821 €; 0,825 % a quarter = 76 205,25 €, typed 76 205 €.
    expect(schedule.socialContribution).toMatchObject({ baseCents: 9_237_000 * EUR, annualCents: 304_821 * EUR, instalmentCents: 76_205 * EUR, exempt: false })
    expect(schedule.lastAcompteFloorPercent).toBe(95)
    expect(schedule.items[3].note).toContain('95 %')
    expect(schedule.items[0].note).not.toContain('95 %')
  })

  it('pays no versement of contribution sociale when exempt or at 3 000 € or less', () => {
    expect(socialContributionAcompte('2027-03-15', 10_000_000 * EUR, true)).toMatchObject({ exempt: true, instalmentCents: 0 })
    // 763 000 € + 90 909 € of IS: 3,3 % = 2 999,997 €.
    expect(socialContributionAcompte('2027-03-15', 853_909 * EUR, false)).toMatchObject({ exempt: true, instalmentCents: 0 })
    expect(socialContributionAcompte('2027-03-15', 900_000 * EUR, false)).toMatchObject({ exempt: false, instalmentCents: 1_130 * EUR })
    // The dispense of CGI ann. III art. 366 L (socialContributionAdvancePayment): 90 910 € x 3,3 % = 3 000,03 € is above 3 000 €
    expect(socialContributionAcompte('2027-03-15', 853_910 * EUR, false)).toMatchObject({ exempt: false })
    // Above 2^31 cents
    expect(socialContributionAcompte('2027-03-15', 50_763_000 * EUR, false)).toMatchObject({ exempt: false, baseCents: 50_000_000 * EUR, instalmentCents: 412_500 * EUR })
  })

  it('computes the acompte of the contribution sur les revenus locatifs like line B01', () => {
    for (const [rents, gross, payable] of [
      [399_900, 100, 0],
      [400_100, 100, 0],
      [12_345_678, 3_086, 3_086],
      [5_000_000_000, 1_250_000, 1_250_000],
    ] as const) {
      expect(rentalContributionAcompte('2027-12-15', rents)).toEqual({ grossCents: gross * EUR, payableCents: payable * EUR })
    }
    expect(rentalContributionAcompte('2027-12-15', 4_000 * EUR).payableCents).toBe(0)
  })

  it('sets the floor of the last acompte of a large company', () => {
    for (const [turnover, estimated, paid, percent, minimum] of [
      [249_999_999 * EUR, 1_000_000 * EUR, 0, 0, 0],
      [250_000_000 * EUR, 1_000_000 * EUR, 600_000 * EUR, 95, 350_000 * EUR],
      [1_000_000_000 * EUR, 100_000_037, 600_000 * EUR, 95, 350_000 * EUR],
      [1_000_000_001 * EUR, 30_000_000 * EUR, 22_500_000 * EUR, 98, 6_900_000 * EUR],
      [300_000_000 * EUR, 1_000_000 * EUR, 990_000 * EUR, 95, 0],
    ] as const) {
      expect(lastAcompteFloor('2026-12-15', turnover, estimated, paid)).toEqual({ percent, minimumCents: minimum })
    }
  })

  it('exempts the bodies of art. 1668, 1 and lets a company stop once the acomptes reach the IS (4 bis)', () => {
    const dues = [1, 2, 3, 4].map((number) => ({ number, legalDate: `2026-${String(number * 3).padStart(2, '0')}-15` }))
    const base = { dues, previous: { profitCents: 500_000 * EUR, duration: YEAR, reducedRate: false }, beforePrevious: null, previousReturnDue: '2026-05-05' }
    expect(acomptesNotDue(base)).toEqual([])
    for (const [body, exempt] of [
      [{ nonProfit: true, lastTurnoverCents: 83_999 * EUR }, true],
      [{ nonProfit: true, lastTurnoverCents: 84_000 * EUR }, false],
      [{ article219bis: true }, true],
      // Chiffre d'affaires not known: not exempt.
      [{ nonProfit: true }, false],
    ] as const) {
      expect(bodyExemptFromAcomptes('2026-03-15', body)).toBe(exempt)
      expect(acomptesNotDue({ ...base, body })).toEqual(exempt ? [1, 2, 3, 4] : [])
    }
    expect(mayStopAcomptes(100_000 * EUR, 100_000 * EUR, '2026-09-01')).toBe(true)
    expect(mayStopAcomptes(99_999 * EUR, 100_000 * EUR, '2026-09-01')).toBe(false)
    expect(mayStopAcomptes(0, 0, '2026-09-01')).toBe(false)
    // Above 2^31 cents
    expect(mayStopAcomptes(30_000_000 * EUR, 30_000_000 * EUR, '2026-09-01')).toBe(true)
  })
})

describe('titres de participation and mécénat (manual lines)', () => {
  const line = (kind: ManualLine['kind'], euros: number, id = kind): ManualLine => ({ id, kind, label: kind, amountCents: Math.round(euros * EUR) })
  const context = { closing: CLOSING, turnoverCents: 1_000_000 * EUR }

  it('deducts the net gain at 0 % and adds back 12 % of the gross gains (CGI art. 219, I, a quinquies)', () => {
    const r = manualAdjustments([line('participation-gain', 30_000_000), line('participation-loss', 5_000_000)], context)
    expect(r.participation).toEqual({ grossGainsCents: 30_000_000 * EUR, lossesCents: 5_000_000 * EUR, netCents: 25_000_000 * EUR, costShareCents: 3_600_000 * EUR })
    expect(r.adjustments.map((a) => [a.id, a.kind, a.amountCents, a.form.normal])).toEqual([
      ['participation-net-gain', 'deduction', 25_000_000 * EUR, 'WH'],
      ['participation-cost-share', 'reintegration', 3_600_000 * EUR, 'WQ'],
    ])
    expect(r.adjustments[1].memo).toMatchObject({ normal: 'M8', amountCents: 3_600_000 * EUR })
    // Book result 25 000 000 € of net gain: only the 12 % stay taxed.
    const c = computeCorporateTax(input({ accountingResultCents: 25_000_000 * EUR, adjustments: r.adjustments }))
    expect(c.resultBeforeDeficitsCents).toBe(3_600_000 * EUR)
    expect(c.lines.find((l) => l.id === 'participation-cost-share')?.memo).toEqual({ formLine: 'M8', euros: 3_600_000, label: 'Quote-part de 12\u202f% des plus-values à taux zéro' })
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
    // Ceiling 20 000 € (5 per mille of 1 000 000 € is 5 000 €): 60 % of 20 000 €.
    expect(r.patronage).toMatchObject({ giftsCents: 30_000 * EUR, ceilingCents: 20_000 * EUR, reductionCents: 12_000 * EUR, carriedForwardGiftsCents: 10_000 * EUR, declarationRequired: true })
    expect(r.adjustments).toMatchObject([{ id: 'patronage-gifts', kind: 'reintegration', amountCents: 30_000 * EUR }])
    expect(r.credits).toEqual([{ id: 'patronage-reduction', label: 'Réduction d’impôt mécénat (CGI, art. 238 bis)', amountCents: 12_000 * EUR, nonRefundable: true }])
    // IS of 3 000 € (20 000 € at 15 %): 9 000 € of the reduction are not paid back.
    const c = computeCorporateTax(input({ accountingResultCents: -10_000 * EUR, adjustments: r.adjustments, credits: r.credits }))
    expect(c).toMatchObject({ corporateTaxCents: 3_000 * EUR, creditsCents: 3_000 * EUR, creditsLostCents: 9_000 * EUR, totalCents: 0 })
    // The imputation is Cgi_220_e.imputation (CGI art. 220 E): the excess is carried for five exercices
    const patronage = Cgi_220_e.imputation({ dateAppreciationIn: date('2026-12-31'), impotIn: money(3_000 * EUR), reductionDeLExerciceIn: money(12_000 * EUR), excedentsAnterieursIn: [] })
    expect({ imputed: cents(patronage.reductionImputee), carried: cents(patronage.reporte), lost: cents(patronage.perdu), exercices: int(patronage.exercicesDUtilisation) }).toEqual({ imputed: 3_000 * EUR, carried: 9_000 * EUR, lost: 0, exercices: 5 })
    // A refundable credit is set off in full beside it
    const both = computeCorporateTax(input({ accountingResultCents: -10_000 * EUR, adjustments: r.adjustments, credits: [...r.credits, { id: 'cir', label: 'Crédit d’impôt recherche', amountCents: 1_000 * EUR }] }))
    expect(both).toMatchObject({ creditsCents: 4_000 * EUR, creditsLostCents: 9_000 * EUR })
  })

  it('reads the lines of the relevé de solde typed on the worksheet, and the separate tax of the net long-term gain (0 %) for II-E01', () => {
    const r = manualAdjustments([line('rental-contribution-paid', 2_500), { ...line('social-contribution-foreign-credit', 300), id: 'a' }, { ...line('social-contribution-foreign-credit', 200), id: 'b' }, line('participation-gain', 1_000_000)], context)
    expect(r).toMatchObject({ rentalContributionPaidCents: 2_500 * EUR, socialContributionForeignCreditsCents: 500 * EUR, longTermGainTaxCents: 0 })
    // Neither is a line of the tax result
    expect(r.adjustments.map((a) => a.id)).toEqual(['participation-net-gain', 'participation-cost-share'])
    expect(manualAdjustments([], context)).toMatchObject({ rentalContributionPaidCents: null, socialContributionForeignCreditsCents: 0, longTermGainTaxCents: 0 })
  })

  it('places the mécénat reduction on the 2069-RCI-SD of the millésime of the return (@kledg/law Rci2069_2026_credits.recapitulatif, Rci2069_2026_mecenat.listeDesBeneficiaires, Rci2069_2026_credits.classeDeLaLigne)', () => {
    // Closing 2025-12-31, return of 2026; gifts of 30 000 000 € and turnover of 9 000 000 000 € (above 2^31 cents)
    const r = manualAdjustments([line('patronage', 30_000_000)], { ...context, closing: '2025-12-31', turnoverCents: 9_000_000_000 * EUR })
    // 60 % up to 2 000 000 €, 40 % above: 1 200 000 € + 11 200 000 €
    expect(r.patronage?.form).toMatchObject({ millesime: 2026, line: { line: 'Mecenat', amount: 12_400_000, frame: 1, category: 'reportable' }, total: 12_400_000, annexRequired: true })
    // A return whose form is not published yet (closing on 31 December 2026, return of 2027): the nearest form held, 2026, says so
    expect(manualAdjustments([line('patronage', 30_000)], { ...context, closing: '2026-12-31' }).patronage?.form).toMatchObject({ millesime: 2026, requestedMillesime: 2027, line: { line: 'Mecenat', frame: 1 } })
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
  })

  it('adds back the amortisation of a fonds acquired in January 2026 for an exercice closed before 21 February 2026', () => {
    const assets = [{ label: 'Fonds Lumen', acquisitionDate: '2026-01-10', yearCents: 1_000 * EUR }]
    expect(goodwillAdjustments(assets, 1_000 * EUR, '2026-01-31').adjustments).toMatchObject([{ id: 'register-goodwill', amountCents: 1_000 * EUR }])
    expect(goodwillAdjustments(assets, 1_000 * EUR, '2026-12-31').adjustments).toEqual([])
  })
})

describe('taxAtRates for the remuneration simulator', () => {
  it('taxes a profit above 2^31 cents at the rates of the day', () => {
    // 21 474 837 €: 42 500 € at 15 % and 21 432 337 € at 25 %.
    expect(taxAtRates(CLOSING, 2_147_483_700, true, reducedRateCeiling(CLOSING)).taxCents).toBe(536_445_900)
  })

  it('rounds the profit to the euro before taxing it (CGI art. 219, I)', () => {
    // 50 001,49 € rounded to 50 001 €: 42 500 € at 15 % (6 375 €) and 7 501 € at 25 % (1 875,25 €, rounded to 1 875 €).
    const tax = taxAtRates(CLOSING, 5_000_149, true, reducedRateCeiling(CLOSING))
    expect(tax.normalBaseCents).toBe(750_100)
    expect(tax.taxCents).toBe(825_000)
  })

  it('splits at the ceiling of the scenario, from Cgi_219.impotAuPlafond', () => {
    // 30 000 € ceiling: 4 500 € at 15 %, 20 000,49 € → 20 000 € at 25 % (5 000 €)
    expect(taxAtRates(CLOSING, 5_000_049, true, 3_000_000)).toEqual({ reducedBaseCents: 3_000_000, normalBaseCents: 2_000_000, reducedTaxCents: 450_000, normalTaxCents: 500_000, taxCents: 950_000 })
    expect(taxAtRates(CLOSING, 5_000_049, false, 3_000_000)).toMatchObject({ reducedBaseCents: 0, taxCents: 1_250_000 })
    expect(cents(Cgi_219.impotAuPlafond({ dateAppreciationIn: date(CLOSING), beneficeImposableIn: money(5_000_049), tauxReduitApplicableIn: true, plafondTauxReduitIn: money(3_000_000) }).impot)).toBe(950_000)
  })
})

describe('reducedRateNaturalPersonsShare', () => {
  it('gives the share natural persons must hold for the reduced rate (CGI art. 219, I, b), and throws on a day @kledg/law holds no rule for', () => {
    expect(reducedRateNaturalPersonsShare('2025-12-31')).toBe(75)
    expect(() => reducedRateNaturalPersonsShare('1990-12-31')).toThrow(LawNotHeldError)
  })
})
