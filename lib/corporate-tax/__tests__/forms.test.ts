/**
 * The worksheet against the forms it fills, as @kledg/law computes them from
 * the notices: tableau 2058-A-SD (régime normal), 2033-B-SD (régime
 * simplifié), 2058-B-SD and 2033-D-SD (deficits), relevé de solde 2572-SD;
 * and the annual taxes on vehicles of vehicle-taxes.ts.
 *
 * Sources: notice n° 2032-NOT-SD https://www.impots.gouv.fr/sites/default/files/formulaires/2032-not-sd/2026/2032-not-sd_5323.pdf,
 * notice n° 2033-NOT-SD https://www.impots.gouv.fr/sites/default/files/formulaires/2033-sd/2026/2033-sd_5395.pdf,
 * relevé 2572-SD https://www.impots.gouv.fr/sites/default/files/formulaires/2572-sd/2026/2572-sd_5285.pdf,
 * CGI art. 216, I https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048831340,
 * CIBS art. L. 421-107 https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044603019.
 */

import { describe, expect, it } from 'vitest'
import { vehiclePollutantTariff } from '@kledg/law'
import { manualAdjustments, parentSubsidiaryAdjustments, type ManualLine } from '../adjustments'
import { corporateTaxChecks, type CheckInput } from '../checks'
import { computeCorporateTax, type Adjustment, type ComputeInput, type CorporateTaxComputation } from '../compute'
import { balance2572 } from '../form-2572'
import { durationOf, liasseMillesimeOf } from '../rules'
import { vehicleTaxes } from '../vehicle-taxes'

const EUR = 100
const YEAR = durationOf('2026-01-01', '2026-12-31')

function input(over: Partial<ComputeInput> = {}): ComputeInput {
  return { regime: 'normal', closingDate: '2026-12-31', duration: YEAR, accountingResultCents: 0, adjustments: [], credits: [], deficitsOpeningCents: 0, turnoverCents: 500_000 * EUR, capitalPaidUp: true, naturalPersons75: true, ...over }
}
const reint = (id: string, normal: string, cents: number): Adjustment => ({ id, kind: 'reintegration', origin: 'books', label: id, hint: '', amountCents: cents, form: { simplified: '330', normal }, source: null })
const deduc = (id: string, normal: string, cents: number): Adjustment => ({ id, kind: 'deduction', origin: 'books', label: id, hint: '', amountCents: cents, form: { simplified: '350', normal }, source: null })
/** Whole euros typed on a line of the worksheet (all the lines sharing a box added). */
const box = (c: CorporateTaxComputation, formLine: string) => c.lines.filter((l) => l.formLine === formLine).reduce((s, l) => s + l.euros, 0)
const line = (c: CorporateTaxComputation, id: string) => c.lines.find((l) => l.id === id)

describe('tableau 2058-A-SD: subtotals, totals and deficits like the notice', () => {
  it('adds each line rounded to the euro, not the cents', () => {
    // Three amounts ending in ,50 €: each line rounds up, the result is the sum of the rounded lines.
    const adjustments = [reint('is', 'I7', 10_000_50), reint('fines', 'WJ', 500_50), reint('vehicles', 'WG', 1_200_50), deduc('other', 'XG', 300_50)]
    const c = computeCorporateTax(input({ accountingResultCents: 100_000_50, adjustments }))
    expect(box(c, 'WR')).toBe(111_704)
    expect(box(c, 'XH')).toBe(301)
    // 100 001 + 10 001 + 501 + 1 201 - 301: one euro more than the cents added first (111 402,00 €).
    expect(box(c, 'XI')).toBe(111_403)
    expect(c.resultBeforeDeficitsCents).toBe(111_403 * EUR)
    expect(box(c, 'XN')).toBe(111_403)
  })

  it('fills the subtotals XE, XW and K7 and the totals WR and XH', () => {
    const adjustments = [reint('vehicles', 'WG', 2_000 * EUR), reint('is', 'I7', 30_000 * EUR), reint('fines', 'WJ', 800 * EUR), reint('provision', 'WI', 5_000 * EUR), reint('manual', 'WQ', 1_500 * EUR), reint('long-term', 'WL', 900 * EUR), deduc('reversal', 'WU', 700 * EUR), deduc('other', 'XG', 400 * EUR)]
    const c = computeCorporateTax(input({ accountingResultCents: 200_000 * EUR, adjustments }))
    expect(line(c, 'subtotal-xe')).toMatchObject({ formLine: 'XE', euros: 2_000 })
    expect(line(c, 'subtotal-xw')).toMatchObject({ formLine: 'XW', euros: 5_800 })
    expect(line(c, 'subtotal-k7')).toMatchObject({ formLine: 'K7', euros: 900 })
    expect(line(c, 'total-1')).toMatchObject({ formLine: 'WR', euros: 240_200 })
    expect(line(c, 'total-2')).toMatchObject({ formLine: 'XH', euros: 1_100 })
    // The régime simplifié has no such boxes.
    const simplified = computeCorporateTax(input({ regime: 'simplified', accountingResultCents: 200_000 * EUR, adjustments }))
    expect(simplified.lines.some((l) => l.id.startsWith('subtotal-') || l.id.startsWith('total-'))).toBe(false)
    // 2033-B line 352: 200 000 + 30 000 + 10 200 - 1 100.
    expect(simplified.resultBeforeDeficitsCents).toBe(239_100 * EUR)
  })

  it('offsets the deficits within the ceiling and rounds the taxable profit to the euro (XN), the IS base', () => {
    // Profit 1 500 001 €: 1 000 000 + 50 % of 500 001 = 1 250 000,50 € (deficitCarryForward); the taxable profit 250 000,50 €
    // is rounded to 250 001 €, the base of the IS (CGI art. 219, I), so 1 250 000 € are imputed.
    const c = computeCorporateTax(input({ accountingResultCents: 1_500_001 * EUR, deficitsOpeningCents: 3_000_000 * EUR }))
    expect(box(c, 'XL')).toBe(1_250_000)
    expect(box(c, 'XN')).toBe(250_001)
    expect(c.taxableProfitCents).toBe(250_001 * EUR)
    // 2058-B: K6 = K4 + K4 bis - K5.
    expect(c.deficits.closingCents).toBe(1_750_000 * EUR)
  })

  it('carries the loss of the year with the deficits transferred (2058-B K4 bis, 2033-D 982 bis)', () => {
    const c = computeCorporateTax(input({ accountingResultCents: -40_000 * EUR, deficitsOpeningCents: 100_000 * EUR, transferredDeficitsCents: 25_000 * EUR }))
    // 2058-B YK and 2033-D 870: 100 000 + 25 000 + 40 000.
    expect(c.deficits.closingCents).toBe(165_000 * EUR)
  })
})

describe('parent-subsidiary regime on the form of each regime (CGI art. 216, I)', () => {
  const dividends = [{ subsidiaryId: 's1', name: 'Filiale Azur', stakeBp: 10_000, dividendsCents: 2_500_000_000 }]

  it('régime normal: one line XA net of the quote-part, the quote-part in box 2A', () => {
    const { adjustments } = parentSubsidiaryAdjustments('2026-12-31', dividends, 'normal')
    expect(adjustments).toHaveLength(1)
    // 25 000 000 € of dividends (above 2^31 cents): quote-part 5 % = 1 250 000 €, net 23 750 000 €.
    expect(adjustments[0]).toMatchObject({ kind: 'deduction', amountCents: 2_375_000_000, form: { normal: 'XA' } })
    const c = computeCorporateTax(input({ accountingResultCents: 2_500_000_000, adjustments }))
    expect(c.lines.find((l) => l.formLine === 'XA')).toMatchObject({ euros: 23_750_000, memo: { formLine: '2A', euros: 1_250_000 } })
    expect(c.resultBeforeDeficitsCents).toBe(125_000_000)
  })

  it('régime simplifié: the dividends on line 350, the quote-part on line 330, same result', () => {
    const { adjustments } = parentSubsidiaryAdjustments('2026-12-31', dividends, 'simplified')
    expect(adjustments.map((a) => [a.kind, a.amountCents, a.form.simplified])).toEqual([
      ['deduction', 2_500_000_000, '350'],
      ['reintegration', 125_000_000, '330'],
    ])
    expect(computeCorporateTax(input({ regime: 'simplified', accountingResultCents: 2_500_000_000, adjustments })).resultBeforeDeficitsCents).toBe(125_000_000)
    // The default stays the simplified layout.
    expect(parentSubsidiaryAdjustments('2026-12-31', dividends).adjustments).toHaveLength(2)
  })
})

describe('relevé de solde 2572-SD', () => {
  it('sets the credits off in the order of the form, each within the tax due', () => {
    // 100 000 € at 25 % and 42 500 € at 15 %: 25 000 + 6 375 = 31 375 €.
    const form = balance2572({ filingYear: 2027, closingDate: '2026-12-31', normalRateBaseCents: 100_000 * EUR, reducedRateBaseCents: 42_500 * EUR, carriedCreditsCents: [12_000 * EUR], refundableCreditsCents: [5_000 * EUR], acomptesPaidCents: 10_000 * EUR, socialContributionBaseCents: 0 })
    if (!form) throw new Error('2572 not held')
    // The form of 2027 is not published on the day of the test: the one of 2026 serves.
    expect(form).toMatchObject({ millesime: 2026, published: false })
    const euros = Object.fromEntries(form.lines.map((l) => [l.code, l.euros]))
    expect(euros).toMatchObject({ 'I-A01': 25_000, 'I-A02': 6_375, 'I-A05': 31_375, 'II-B22': 12_000, 'II-B23': 19_375, 'II-C24': 5_000, 'II-C25': 14_375, 'II-D01': 10_000, '01': 4_375, '11': 4_375, '12': 0 })
    // II-D02: the balance of the IS after the acomptes, signed (II-C25 - II-D01)
    expect(euros['II-D02']).toBe(4_375)
    const excess = balance2572({ filingYear: 2026, closingDate: '2025-12-31', normalRateBaseCents: 0, reducedRateBaseCents: 20_000 * EUR, carriedCreditsCents: [], refundableCreditsCents: [], acomptesPaidCents: 4_000 * EUR, socialContributionBaseCents: 0 })
    expect(excess?.lines.find((l) => l.code === 'II-D02')?.euros).toBe(-1_000)
  })

  it('caps a carried reduction at the tax and refunds a refundable credit', () => {
    const form = balance2572({ filingYear: 2026, closingDate: '2025-12-31', normalRateBaseCents: 0, reducedRateBaseCents: 20_000 * EUR, carriedCreditsCents: [12_000 * EUR], refundableCreditsCents: [5_000 * EUR], acomptesPaidCents: 0, socialContributionBaseCents: 0 })
    if (!form) throw new Error('2572 not held')
    const euros = Object.fromEntries(form.lines.map((l) => [l.code, l.euros]))
    // IS 3 000 €: the mécénat reduction (12 000 € on II-B22) brings it to nothing; the relevé asks no payment and
    // shows no excess: a refundable credit above the tax is asked back on form 2573-SD.
    expect(euros).toMatchObject({ 'I-A05': 3_000, 'II-B22': 12_000, 'II-B23': 0, 'II-C24': 5_000, 'II-C25': 0, '01': 0, '11': 0 })
    expect(form.published).toBe(true)
  })

  it('fills the form of 2025, whose sub-totals of II-C are II-C25 and II-C26, and the nearest held for an older year', () => {
    const input = { normalRateBaseCents: 100_000 * EUR, reducedRateBaseCents: 42_500 * EUR, carriedCreditsCents: [12_000 * EUR], refundableCreditsCents: [5_000 * EUR], acomptesPaidCents: 10_000 * EUR, socialContributionBaseCents: 0 }
    const form = balance2572({ filingYear: 2025, closingDate: '2024-12-31', ...input })
    if (!form) throw new Error('2572 not held')
    expect(form).toMatchObject({ millesime: 2025, published: true })
    const euros = Object.fromEntries(form.lines.map((l) => [l.code, l.euros]))
    expect(euros).toMatchObject({ 'I-A05': 31_375, 'II-B23': 19_375, 'II-C25': 5_000, 'II-C26': 14_375, '01': 4_375, '11': 4_375 })
    expect(euros['II-C24']).toBeUndefined()
    expect(balance2572({ filingYear: 2024, closingDate: '2023-12-31', ...input })).toMatchObject({ millesime: 2025, published: false })
  })

  it('holds amounts above 2^31 cents and the contribution sociale', () => {
    const form = balance2572({ filingYear: 2026, closingDate: '2025-12-31', normalRateBaseCents: 40_000_000 * EUR, reducedRateBaseCents: 0, carriedCreditsCents: [], refundableCreditsCents: [], acomptesPaidCents: 9_000_000 * EUR, socialContributionBaseCents: 9_237_000 * EUR })
    if (!form) throw new Error('2572 not held')
    const euros = Object.fromEntries(form.lines.map((l) => [l.code, l.euros]))
    expect(euros).toMatchObject({ 'I-A05': 10_000_000, '01': 1_000_000, 'III-A01': 304_821, '03': 304_821, '11': 1_304_821 })
  })
})

describe('relevé de solde 2572-SD: the lines Kledg feeds beside the summary (notice 2572-NOT-SD)', () => {
  const base = { filingYear: 2026, closingDate: '2025-12-31', normalRateBaseCents: 40_000_000 * EUR, reducedRateBaseCents: 0, carriedCreditsCents: [], refundableCreditsCents: [], acomptesPaidCents: 10_000_000 * EUR, socialContributionBaseCents: 9_237_000 * EUR }

  it('sets the foreign tax credits off against the contribution sociale (III-A02, code 19)', () => {
    const form = balance2572({ ...base, socialContributionForeignCreditsCents: 4_821 * EUR })
    if (!form) throw new Error('2572 not held')
    const euros = Object.fromEntries(form.lines.map((l) => [l.code, l.euros]))
    // 3,3 % of 9 237 000 € = 304 821 €, less 4 821 € of credits
    expect(euros).toMatchObject({ 'III-A01': 304_821, 'III-A02': 4_821, 'III-A03': 300_000, '03': 300_000 })
  })

  it('takes the contribution sur les revenus locatifs paid (IV-A03) off what is due: box 04, or box 09 for an excess', () => {
    // 2,5 % of 100 000 € of rents: 2 500 €
    const paidLess = balance2572({ ...base, rentalIncomeCents: 100_000 * EUR, rentalContributionPaidCents: 2_000 * EUR })
    const paidMore = balance2572({ ...base, rentalIncomeCents: 100_000 * EUR, rentalContributionPaidCents: 3_000 * EUR })
    if (!paidLess || !paidMore) throw new Error('2572 not held')
    const less = Object.fromEntries(paidLess.lines.map((l) => [l.code, l.euros]))
    const more = Object.fromEntries(paidMore.lines.map((l) => [l.code, l.euros]))
    expect(less).toMatchObject({ 'IV-A02': 2_500, 'IV-A03': 2_000, '04': 500, '09': 0 })
    expect(more).toMatchObject({ 'IV-A03': 3_000, '04': 0, '09': 500 })
  })

  it('prints the IS excluded from the next acomptes (II-E01, code 38)', () => {
    const form = balance2572({ ...base, excludedFromInstalmentsCents: 1_234_56 })
    expect(form?.lines.find((l) => l.code === 'II-E01')?.euros).toBe(1_235)
    expect(balance2572(base)?.lines.find((l) => l.code === 'II-E01')?.euros).toBe(0)
  })
})

describe('annual taxes on vehicles (CIBS art. L. 421-107, L. 421-108)', () => {
  it('prorates the yearly tariff by the days of use', () => {
    const full = vehicleTaxes({ usedFrom: '2025-01-01', usedTo: '2025-12-31', scale: 'wltp', co2GramsPerKm: 120, pollutantCategory: '1' })
    const half = vehicleTaxes({ usedFrom: '2025-07-01', usedTo: '2025-12-31', scale: 'wltp', co2GramsPerKm: 120, pollutantCategory: '1' })
    if (!full || !half) throw new Error('no vehicle tariff held for 2025')
    expect(full).toMatchObject({ daysUsed: 365, daysInYear: 365 })
    expect(full.co2.periods).toHaveLength(1)
    expect(full.co2.amountCents).toBe(full.co2.periods[0].yearlyTariffCents)
    expect(full.pollutants.amountCents).toBe(full.pollutants.periods[0].yearlyTariffCents)
    expect(half.daysUsed).toBe(184)
    expect(half.co2.amountCents).toBe(Math.round((full.co2.amountCents * 184) / 365))
    expect(half.totalCents).toBe(half.co2.amountCents + half.pollutants.amountCents)
  })

  it('weights the tariffs that follow each other in the year by their days (pollutants, 1 March 2026)', () => {
    const before = vehiclePollutantTariff({ asOf: '2026-02-28', category: '1' })
    const after = vehiclePollutantTariff({ asOf: '2026-03-01', category: '1' })
    if (!before.applicable || !after.applicable) throw new Error('no pollutant tariff held for 2026')
    expect([before.tariffCents, after.tariffCents]).toEqual([10_000, 13_000])
    const year = vehicleTaxes({ usedFrom: '2026-01-01', usedTo: '2026-12-31', scale: 'wltp', co2GramsPerKm: 120, pollutantCategory: '1' })
    if (!year) throw new Error('no vehicle tariff held for 2026')
    expect(year.pollutants.periods.map((p) => [p.from, p.to, p.days, p.yearlyTariffCents])).toEqual([
      ['2026-01-01', '2026-02-28', 59, 10_000],
      ['2026-03-01', '2026-12-31', 306, 13_000],
    ])
    // (59 x 100 € + 306 x 130 €) / 365 = 125,15 €.
    expect(year.pollutants.amountCents).toBe(12_515)
    // Used in January and February only: the tariff of 100 € for 59 days.
    expect(vehicleTaxes({ usedFrom: '2026-01-01', usedTo: '2026-02-28', scale: 'wltp', co2GramsPerKm: 120, pollutantCategory: '1' })?.pollutants.amountCents).toBe(Math.round((10_000 * 59) / 365))
  })

  it('answers nothing for a period over two years or upside down', () => {
    expect(vehicleTaxes({ usedFrom: '2025-12-01', usedTo: '2026-01-31', scale: 'wltp', co2GramsPerKm: 120, pollutantCategory: '1' })).toBeNull()
    expect(vehicleTaxes({ usedFrom: '2026-03-01', usedTo: '2026-02-01', scale: 'wltp', co2GramsPerKm: 120, pollutantCategory: '1' })).toBeNull()
  })
})

describe('checks on what the worksheet now computes', () => {
  const base: CheckInput = { closingDate: '2026-12-31', drafts: { count: 0, numbers: [] }, unreconciled: { count: 0, totalCents: 0 }, yearInProgress: false, unanswered: [], deficitsKnown: true, otherDividendsCents: 0, unreachableSubsidiaries: 0, receptionsCents: 0, foreignTaxCents: 0, taxGroupCents: 0, acomptes: { recordedCents: 0, bookedCents: 0 } }
  const ids = (over: Partial<CheckInput>) => corporateTaxChecks({ ...base, ...over }).map((c) => c.id)

  it('tells when the acomptes paid already cover the IS of the exercice (CGI art. 1668, 4 bis)', () => {
    expect(ids({ acomptesCoverTax: true })).toContain('acomptes-cover')
    expect(ids({})).not.toContain('acomptes-cover')
  })

  it('warns about a carry-back the texts cap, and about the créance not booked', () => {
    const check = (carryBack: CheckInput['carryBack']) => corporateTaxChecks({ ...base, carryBack }).find((c) => c.id === 'carry-back')
    expect(check(null)).toBeUndefined()
    expect(check({ requestedCents: 300_000 * EUR, previousKnown: true, ceilingCents: 200_000 * EUR, carriedBackCents: 200_000 * EUR, receivableCents: 45_750 * EUR, bookedCents: 45_750 * EUR, deficitCents: 300_000 * EUR })).toMatchObject({ severity: 'warning', items: [expect.stringContaining('ramené')] })
    expect(check({ requestedCents: 200_000 * EUR, previousKnown: true, ceilingCents: 200_000 * EUR, carriedBackCents: 200_000 * EUR, receivableCents: 45_750 * EUR, bookedCents: 45_750 * EUR, deficitCents: 300_000 * EUR })).toMatchObject({ severity: 'info', items: [] })
    expect(check({ requestedCents: 200_000 * EUR, previousKnown: true, ceilingCents: 200_000 * EUR, carriedBackCents: 200_000 * EUR, receivableCents: 45_750 * EUR, bookedCents: 0, deficitCents: 300_000 * EUR })?.items?.[0]).toContain('compte 699')
    expect(check({ requestedCents: 200_000 * EUR, previousKnown: false, ceilingCents: 0, carriedBackCents: 0, receivableCents: 0, bookedCents: 0, deficitCents: 300_000 * EUR })?.severity).toBe('warning')
  })

  it('lists the forms filled on another millésime than their year’s in one warning', () => {
    const warning = 'Formulaire 2572-SD du millésime 2026, celui de 2027 n’est pas encore publié\u00a0: vérifiez les cases sur le formulaire de l’année.'
    const check = corporateTaxChecks({ ...base, otherMillesimes: [warning] }).find((c) => c.id === 'form-millesimes')
    expect(check).toMatchObject({ severity: 'warning', title: 'Formulaires d’un autre millésime', items: [warning] })
    expect(corporateTaxChecks(base).some((c) => c.id === 'form-millesimes')).toBe(false)
  })

  it('explains the mécénat reduction, the vehicle taxes, the partners’ interest and the last acompte of a large company', () => {
    const line: ManualLine = { id: 'm', kind: 'patronage', label: 'Dons', amountCents: 30_000 * EUR }
    const { patronage } = manualAdjustments([line], { closing: '2026-12-31', turnoverCents: 1_000_000 * EUR })
    const checks = corporateTaxChecks({ ...base, patronage, creditsLostCents: 9_000 * EUR, vehicles: { assetsCents: 30_000 * EUR, taxBookedCents: 0 }, partnerInterestCents: 1_200 * EUR, largeCompanyFloorPercent: 98 })
    const byId = Object.fromEntries(checks.map((c) => [c.id, c]))
    expect(byId.patronage.items).toHaveLength(5)
    // The return of a closing on 31 December 2026 is filed in 2027: the 2069-RCI-SD of 2026, said in its line
    expect(byId.patronage.items?.join(' ')).toContain('formulaire 2069-RCI-SD (millésime 2026, celui de 2027 n’est pas encore publié)\u00a0: ligne mécénat')
    expect(byId['vehicle-taxes'].detail).toContain('2182')
    expect(byId['partner-interest'].detail).toContain('6615')
    expect(byId['last-acompte']).toMatchObject({ severity: 'warning' })
    expect(byId['last-acompte'].detail).toContain('98 %')
    expect(byId['vehicle-taxes'].link).toEqual({ label: 'Registre des véhicules', page: 'impot-societes/vehicules' })
    // Once a vehicle is in the register the taxes and the cap are computed there: nothing to say
    expect(ids({ vehicles: { assetsCents: 30_000 * EUR, taxBookedCents: 0, registered: 1 } })).not.toContain('vehicle-taxes')
    // The limit of the partners' interest is computed once its inputs are typed
    expect(ids({ partnerInterestCents: 1_200 * EUR, partnerInterestComputed: true })).not.toContain('partner-interest')
    // Art. 212 bis: said only when the law disallows part of the net charges; art. 212, I when an associé is a legal person
    const limits = { nothingDisallowed: true, netChargesCents: 2_000 * EUR, capCents: 3_000_000 * EUR, taxEbitdaCents: null, addBackCents: 0, conditional: { chargesCents: 0, incomeCents: 0, accounts: [] }, legalPersonAssociate: false, relatedLoans: [], relatedNonDeductibleCents: 0, thinlyCapitalised: false, unansweredLenders: [], sources: [] }
    expect(ids({ interestLimits: limits })).not.toContain('interest-limits')
    expect(corporateTaxChecks({ ...base, interestLimits: { ...limits, nothingDisallowed: false, netChargesCents: 4_000_000 * EUR } }).find((c) => c.id === 'interest-limits')).toMatchObject({ severity: 'warning' })
    expect(ids({ interestLimits: { ...limits, legalPersonAssociate: true }, partnerInterestCents: 1_200 * EUR })).toContain('related-interest')
  })

  it('reads the legal figures of its messages from @kledg/law on the closing day (GAPS 140)', () => {
    const plain = (text: string | undefined) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ')
    const line: ManualLine = { id: 'm', kind: 'patronage', label: 'Dons', amountCents: 30_000 * EUR }
    const { patronage } = manualAdjustments([line], { closing: '2026-12-31', turnoverCents: 1_000_000 * EUR })
    const checks = corporateTaxChecks({
      ...base,
      unanswered: ['Le capital est-il entièrement libéré ?'],
      carryBack: { requestedCents: 5_000_000 * EUR, previousKnown: true, ceilingCents: 0, carriedBackCents: 1_000_000 * EUR, receivableCents: 0, bookedCents: 0, deficitCents: 2_000_000 * EUR },
      patronage,
      vehicles: { assetsCents: 1, taxBookedCents: 0, registered: 1, leased: ['AB-123-CD'] },
    })
    const byId = Object.fromEntries(checks.map((c) => [c.id, c]))
    // CGI art. 219, I: 25 % and 15 %
    expect(plain(byId['reduced-rate'].detail)).toContain('taux normal de 25 % et indique ce que donnerait le taux réduit de 15 %')
    // CGI art. 220 quinquies, I: 1 000 000 €
    expect(plain(byId['carry-back'].items?.[0])).toContain('le bénéfice de l’exercice précédent et 1 000 000 €.')
    // CGI art. 238 bis: 60 %, 40 % above 2 000 000 €, 20 000 € or 5 ‰, declaration above 10 000 €
    expect(plain(byId.patronage.detail)).toContain('60 % des dons, 40 % au-delà de 2 000 000 €, retenus dans la limite de 20 000 € ou de 5 ‰ du chiffre d’affaires')
    expect(plain(byId.patronage.items?.at(-1))).toMatch(/^Dons de plus de 10 000 € :/)
    // CGI art. 39, 4: 9 900 € to 30 000 €
    expect(plain(byId['vehicle-depreciation'].detail)).toContain('sous un plafond de 9 900 € à 30 000 €')
  })
})

describe('millésime of the liasse', () => {
  it('is N for the exercices closed from 31 December N-1 to 30 December N', () => {
    expect(liasseMillesimeOf('2025-06-30')).toBe(2025)
    expect(liasseMillesimeOf('2025-12-30')).toBe(2025)
    expect(liasseMillesimeOf('2025-12-31')).toBe(2026)
    expect(liasseMillesimeOf('2026-12-31')).toBe(2027)
  })
})
