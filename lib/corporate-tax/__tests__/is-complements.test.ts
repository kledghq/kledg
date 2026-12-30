/**
 * The complements of the impôt sur les sociétés that Kledg reads from
 * @kledg/law (is-complements): the contribution exceptionnelle of large
 * companies (loi n° 2025-127, art. 48), the balance of the contribution
 * sociale (CGI art. 1668 D), the research and innovation credit and its
 * claim (CGI art. 244 quater B, 199 ter B), the cessation after a
 * dissolution (art. 201 and 221), the change of real activity (art. 221, 5,
 * b) and the statement of the gains in deferral (art. 54 septies, 1763).
 * Fictitious figures; amounts above 2^31 cents where the rule takes amounts.
 */

import { describe, expect, it } from 'vitest'
import { exceptionalContributionSchedule, exceptionalReleveLines } from '../acomptes'
import { manualAdjustments, type ManualLine } from '../adjustments'
import { corporateTaxChecks, type CheckInput } from '../checks'
import { computeCorporateTax, exceptionalEarlierClosings, type ComputeInput } from '../compute'
import { balance2572 } from '../form-2572'
import { durationOf } from '../rules'
import { computeDeadlines, corporateTaxCessation, type DeadlineCompany } from '@/lib/deadlines/engine'
import { carryBackForm2039 } from '../forms'
import { DEFAULT_DEADLINE_SETTINGS } from '@/lib/deadlines/settings'

const k = (euros: number) => Math.round(euros * 100)
const YEAR_2026 = durationOf('2026-01-01', '2026-12-31')
const YEAR_2025 = durationOf('2025-01-01', '2025-12-31')

function input(over: Partial<ComputeInput> = {}): ComputeInput {
  return {
    regime: 'normal',
    closingDate: '2026-12-31',
    duration: YEAR_2026,
    accountingResultCents: k(60_000),
    adjustments: [],
    credits: [],
    deficitsOpeningCents: 0,
    turnoverCents: k(500_000),
    capitalPaidUp: true,
    naturalPersons75: true,
    ...over,
  }
}

const line = (kind: ManualLine['kind'], euros: number): ManualLine => ({ id: kind, kind, label: kind, amountCents: k(euros) })

describe('contribution exceptionnelle of large companies', () => {
  it('counts the exercices closed from 31 December 2025 before this one', () => {
    const closings = ['2024-12-31', '2025-12-31', '2026-12-31', '2027-12-31']
    expect(exceptionalEarlierClosings(closings, '2025-12-31')).toBe(0)
    expect(exceptionalEarlierClosings(closings, '2026-12-31')).toBe(1)
    expect(exceptionalEarlierClosings(closings, '2027-12-31')).toBe(2)
  })

  it('adds the contribution of a company above 3,1 Md€ to the tax, on the average IS of the two exercices', () => {
    // 400 M€ of profit: 100 M€ of IS at 25 %; 5 Md€ of turnover both years: 41,2 % of 100 M€
    const c = computeCorporateTax(input({
      closingDate: '2025-12-31',
      duration: YEAR_2025,
      accountingResultCents: k(400_000_000),
      turnoverCents: k(5_000_000_000),
      capitalPaidUp: false,
      exceptional: { earlierClosings: 0, previous: { turnoverCents: k(5_000_000_000), duration: durationOf('2024-01-01', '2024-12-31'), closingDate: '2024-12-31' }, previousTaxCents: k(100_000_000) },
    }))
    expect(c.corporateTaxCents).toBe(k(100_000_000))
    expect(c.exceptionalContribution).toMatchObject({ liable: true, secondExercice: false, ratePercent: 41.2, baseCents: k(100_000_000), contributionCents: k(41_200_000), previousKnown: true })
    expect(c.totalCents).toBe(c.corporateTaxCents + c.socialContribution.cents + k(41_200_000) - c.creditsCents)
  })

  it('shows nothing for a small company, and nothing outside the exercices the text concerns', () => {
    const small = computeCorporateTax(input({ exceptional: { earlierClosings: 1, previous: { turnoverCents: k(400_000), duration: YEAR_2025, closingDate: '2025-12-31' }, previousTaxCents: k(10_000) } }))
    expect(small.exceptionalContribution).toMatchObject({ liable: false, contributionCents: 0 })
    const third = computeCorporateTax(input({ closingDate: '2027-12-31', duration: durationOf('2027-01-01', '2027-12-31'), exceptional: { earlierClosings: 2, previous: null, previousTaxCents: null } }))
    expect(third.exceptionalContribution).toBeNull()
    expect(computeCorporateTax(input()).exceptionalContribution).toBeNull()
  })

  it('schedules the advance payment of 98 % with the last acompte and the balance with the IS balance', () => {
    expect(exceptionalContributionSchedule('2025-12-31', k(41_200_000))).toMatchObject({ estimatedCents: k(41_200_000), estimateFrom: 'worksheet', advancePaymentCents: k(40_376_000), balanceDue: '2026-05-15', paidFrom: 'due', balanceCents: k(824_000), refundCents: 0, shortfallCents: 0 })
    // Lines B07 and B08 of the relevé 2571-SD of the last acompte (releveDAcompte and ligneB09 of the 2571 modules): 98 % of the contribution estimated, box 35 of page 1
    // The figures of the text (Loi_2025_127_48.versementAnticipe) and the surcharge of CGI art. 1731 (Cgi_1731.majoration)
    expect(exceptionalContributionSchedule('2025-12-31', k(41_200_000))?.figures).toEqual({ advancePercent: 98, shortfallPercent: 20, shortfallThresholdCents: k(1_200_000), surchargePercent: 5 })
    expect(exceptionalContributionSchedule('2025-12-31', k(41_200_000))?.releve2571).toMatchObject({ b07Cents: k(41_200_000), b08Cents: k(40_376_000), box35Cents: k(40_376_000) })
    // Above 2^31 cents, rounded to the euro: 41 200 000,50 € gives B07 41 200 001 € and B08 40 376 001 €
    expect(exceptionalReleveLines('2026-12-31', 4_120_000_050)).toMatchObject({ millesime: 2026, requestedMillesime: 2026, b07Cents: 4_120_000_100, b08Cents: 4_037_600_100, b09Cents: null, shippingTurnoverConditionMet: null })
    // B09 of a shipping company under the tonnage tax (releveDAcompte and ligneB09 of the 2571 modules): above 1 milliard € the condition is met
    expect(exceptionalReleveLines('2026-12-31', 4_120_000_050, 150_000_000_049)).toMatchObject({ b09Cents: 150_000_000_000, shippingTurnoverConditionMet: true })
    expect(exceptionalReleveLines('2026-12-31', 4_120_000_050, 90_000_000_000)).toMatchObject({ b09Cents: 90_000_000_000, shippingTurnoverConditionMet: false })
  })

  it('rests the advance payment on the estimate typed, and gives the refund or the shortfall on the advance typed (exceptionalContributionPayment)', () => {
    // Estimate of 30 M€ for a contribution of 41,2 M€: 98 % of the estimate, 29,4 M€, paid
    const low = exceptionalContributionSchedule('2025-12-31', k(41_200_000), { estimate: { estimatedCents: k(30_000_000) }, paidCents: k(29_400_000) })
    expect(low).toMatchObject({ estimatedCents: k(30_000_000), estimateFrom: 'typed', advancePaymentCents: k(29_400_000), paidFrom: 'typed', balanceCents: k(11_800_000), refundCents: 0 })
    // 98 % of 41,2 M€ less 98 % of 30 M€: 10 976 000 €, above 20 % and 1,2 M€
    expect(low).toMatchObject({ shortfallCents: k(10_976_000), lateInterestAndSurcharge: true })
    // From the forecast accounts: no interest nor surcharge
    expect(exceptionalContributionSchedule('2025-12-31', k(41_200_000), { estimate: { estimatedCents: k(30_000_000), fromForecastAccounts: true }, paidCents: k(29_400_000) })?.lateInterestAndSurcharge).toBe(false)
    // An advance above the contribution: refunded within thirty days of the balance day
    expect(exceptionalContributionSchedule('2025-12-31', k(41_200_000), { paidCents: k(45_000_000) })).toMatchObject({ refundCents: k(3_800_000), balanceCents: 0 })
  })

  it('warns with the figures, and tells when the exercice before is not known', () => {
    const base = checkBase()
    const result = { turnoverCents: k(5_000_000_000), previousTurnoverCents: k(5_000_000_000), previousKnown: true, secondExercice: false, liable: true, ratePercent: 41.2, baseCents: k(100_000_000), contributionCents: k(41_200_000) }
    const liable = corporateTaxChecks({ ...base, exceptional: { result, schedule: exceptionalContributionSchedule('2025-12-31', result.contributionCents) } }).find((c) => c.id === 'exceptional-contribution')
    expect(liable?.severity).toBe('warning')
    expect(liable?.items?.join(' ')).toContain('41,2 %')
    expect(liable?.items?.join(' ')).toMatch(/Relevé d’acompte 2571-SD du dernier acompte de l’exercice.*ligne B07 .*ligne B08 .*\(case 35 de la page 1\), ligne B09 vide/)
    // The shortfall with the figures of the text: 98 %, 20 % and 1,2 M€, the surcharge of 5 % (Loi_2025_127_48, Cgi_1731)
    const short = corporateTaxChecks({ ...base, exceptional: { result, schedule: exceptionalContributionSchedule('2025-12-31', result.contributionCents, { estimate: { estimatedCents: k(30_000_000) }, paidCents: k(29_400_000) }) } }).find((c) => c.id === 'exceptional-contribution')
    expect(short?.items?.join(' ')).toMatch(/inférieur de .* à 98\u00a0% de la contribution due\u00a0: l’écart dépasse 20\u00a0% et 1\D200\D000.*la majoration de 5\u00a0% s’appliquent/)
    const unknown = corporateTaxChecks({ ...base, exceptional: { result: { ...result, liable: false, previousKnown: false, contributionCents: 0 }, schedule: null } }).find((c) => c.id === 'exceptional-contribution')
    expect(unknown?.severity).toBe('info')
    expect(corporateTaxChecks({ ...base, exceptional: { result: { ...result, liable: false, contributionCents: 0 }, schedule: null } }).some((c) => c.id === 'exceptional-contribution')).toBe(false)
  })
})

describe('contribution sociale balance on the relevé 2572-SD', () => {
  const form = (instalments?: number) =>
    balance2572({
      filingYear: 2027,
      closingDate: '2026-12-31',
      normalRateBaseCents: k(40_000_000),
      reducedRateBaseCents: 0,
      carriedCreditsCents: [],
      refundableCreditsCents: [],
      acomptesPaidCents: k(10_200_000),
      socialContributionBaseCents: k(9_237_000),
      socialContributionCents: k(304_821),
      socialContributionInstalmentsPaidCents: instalments,
    })

  it('deducts the versements anticipés from box 03 and leaves the total to pay unchanged', () => {
    const without = form()
    const withPaid = form(k(200_000))
    const box = (f: ReturnType<typeof form>, code: string) => f?.lines.find((l) => l.code === code)?.euros
    expect(box(without, '03')).toBe(304_821)
    expect(box(withPaid, '03')).toBe(104_821)
    expect(box(withPaid, 'III-A04')).toBe(200_000)
    expect(withPaid?.toPayEuros).toBe(without?.toPayEuros)
    expect(withPaid?.socialContribution).toEqual({ dueDate: '2027-05-15', balanceCents: k(104_821), excessCents: 0, instalmentsPaidCents: k(200_000) })
  })
})

describe('research and innovation credit', () => {
  it('computes the credit from the expenses typed by category', () => {
    // 1 M€ of staff and 200 000 € of depreciation: 550 000 € of flat operating costs, 30 % of 1 750 000 €
    const manual = manualAdjustments([line('research-staff', 1_000_000), line('research-depreciation', 200_000)], { closing: '2026-12-31', turnoverCents: k(5_000_000) })
    expect(manual.research).toMatchObject({ sme: false, researchBaseCents: k(1_750_000), researchCreditCents: k(525_000), innovationCreditCents: 0, creditCents: k(525_000) })
    expect(manual.credits).toEqual([{ id: 'research-credit', label: 'Crédit d’impôt recherche et innovation (CGI, art. 244 quater B)', amountCents: k(525_000), research: { sme: false } }])
  })

  it('takes innovation expenses as the claim of a small or medium company', () => {
    const manual = manualAdjustments([line('research-staff', 1_000_000), line('innovation', 500_000)], { closing: '2026-12-31', turnoverCents: k(5_000_000) })
    expect(manual.research).toMatchObject({ sme: true, innovationBaseCents: k(400_000), innovationCreditCents: k(80_000), creditCents: k(500_000) })
  })

  it('sets the credit off against the IS and makes the excess a claim, refunded at once to a new company', () => {
    // 60 000 € of profit: 9 000 € of IS (15 % up to 42 500 €, then 25 %)
    const c = computeCorporateTax(input({ credits: [{ id: 'research-credit', label: 'CIR', amountCents: k(525_000), research: { sme: false } }], foundationDate: '2024-03-01' }))
    expect(c.research).toMatchObject({ creditCents: k(525_000), imputedCents: c.corporateTaxCents, claimCents: k(525_000) - c.corporateTaxCents, refundableNow: true, ground: 'new-company' })
    expect(c.research?.firstClosing).toBe('2027-01-01')
    expect(c.creditsCents).toBe(c.corporateTaxCents)
    const old = computeCorporateTax(input({ credits: [{ id: 'research-credit', label: 'CIR', amountCents: k(525_000), research: { sme: false } }], foundationDate: '2000-01-01' }))
    expect(old.research).toMatchObject({ refundableNow: false, ground: null, term: '2029-12-31' })
  })

  it('carries the large amounts: a credit above 2^31 cents', () => {
    const manual = manualAdjustments([line('research-staff', 200_000_000)], { closing: '2026-12-31', turnoverCents: k(5_000_000_000) })
    expect(manual.research?.creditCents).toBeGreaterThan(2 ** 31)
    expect(manual.research?.detailedStatement).toBe(true)
  })
})

function checkBase(): CheckInput {
  return {
    closingDate: '2026-12-31',
    drafts: { count: 0, numbers: [] },
    unreconciled: { count: 0, totalCents: 0 },
    yearInProgress: false,
    unanswered: [],
    deficitsKnown: true,
    otherDividendsCents: 0,
    unreachableSubsidiaries: 0,
    receptionsCents: 0,
    foreignTaxCents: 0,
    taxGroupCents: 0,
    acomptes: { recordedCents: 0, bookedCents: 0 },
  }
}

describe('cessation, change of activity, deferred gains', () => {
  const company: DeadlineCompany = { legalType: 'SAS', vatRegime: 'normal', isVatExempt: false, corporateTaxRegime: 'simplified', foundationDate: '2020-01-06', regimeHistory: [] }
  const year = [{ id: 'fy', startDate: '2026-01-01', endDate: '2026-12-31' }]
  const short = [{ id: 'fy', startDate: '2026-01-01', endDate: '2026-06-30' }]
  const calendar = (over: Partial<DeadlineCompany>, fiscalYears = year) => computeDeadlines({ company: { ...company, ...over }, fiscalYears, settings: DEFAULT_DEADLINE_SETTINGS, from: '2026-01-01', to: '2027-06-30' })

  it('a dissolution in the exercice: the return within sixty days, the notice within forty-five', () => {
    const cessation = corporateTaxCessation({ ...company, liquidationStartedOn: '2026-06-30' })
    expect(cessation).toMatchObject({ kind: 'dissolution', returnBy: '2026-08-29', noticeBy: null, returnDays: 60 })
    const check = corporateTaxChecks({ ...checkBase(), cessation: { ...cessation!, closesExercice: true } }).find((c) => c.id === 'cessation')
    expect(check?.severity).toBe('warning')
    expect(check?.items?.[0]).toContain('29 août 2026')
    expect(check?.items?.[1]).toContain('14 août 2026')
  })

  it('a cessation of the activity: sixty days from the closure, the publication of a sale of the fonds or the taking over (CGI art. 201, 1 and 3)', () => {
    expect(corporateTaxCessation({ ...company, vatActivityEndedOn: '2026-06-30' })).toMatchObject({ kind: 'closure', startsOn: '2026-06-30', returnBy: '2026-08-29', noticeBy: '2026-08-14', estimated: false })
    // A sale of the fonds: from its publication; not published yet, from the sale, flagged
    expect(corporateTaxCessation({ ...company, vatActivityEndedOn: '2026-06-30', cessationKind: 'business-sale', cessationPublishedOn: '2026-07-10' })).toMatchObject({ kind: 'business-sale', startsOn: '2026-07-10', returnBy: '2026-09-08', estimated: false })
    expect(corporateTaxCessation({ ...company, vatActivityEndedOn: '2026-06-30', cessationKind: 'business-sale' })).toMatchObject({ startsOn: '2026-06-30', estimated: true })
    expect(corporateTaxCessation({ ...company, vatActivityEndedOn: '2026-06-30', cessationKind: 'other-sale' })).toMatchObject({ kind: 'other-sale', returnBy: '2026-08-29' })
    // A company at the impôt sur le revenu: none
    expect(corporateTaxCessation({ ...company, corporateTaxRegime: null, vatActivityEndedOn: '2026-06-30' })).toBeNull()
  })

  it('puts the return in the calendar, on the liasse of the short last exercice once it closes that day', () => {
    // The exercice still runs to 31 December: an is-cessation deadline reminds the last exercice closes on 30 June
    const open = calendar({ vatActivityEndedOn: '2026-06-30' })
    const reminder = open.find((d) => d.ruleId === 'is-cessation')
    expect(reminder).toMatchObject({ legalDate: '2026-08-29' })
    expect(reminder?.note).toContain('Le dernier exercice se clôt le 30/06/2026')
    expect(open.find((d) => d.ruleId === 'liasse' && d.id.endsWith('2026-12-31'))?.legalDate).toBe('2027-05-04')
    // The short exercice closed on 30 June: its own liasse carries the sixty days, no second deadline
    const closed = calendar({ vatActivityEndedOn: '2026-06-30' }, short)
    expect(closed.some((d) => d.ruleId === 'is-cessation')).toBe(false)
    const liasse = closed.find((d) => d.ruleId === 'liasse' && d.id.endsWith('2026-06-30'))
    expect(liasse?.legalDate).toBe('2026-08-29')
    expect(liasse?.note).toContain('Dernier exercice, arrêté à la cessation du 30/06/2026')
  })

  it('asks to close the exercice on the day of the cessation and excludes the carry-back (CGI art. 220 quinquies, II)', () => {
    const cessation = corporateTaxCessation({ ...company, vatActivityEndedOn: '2026-06-30' })!
    const open = corporateTaxChecks({ ...checkBase(), cessation: { ...cessation, closesExercice: false } }).find((c) => c.id === 'cessation')
    expect(open).toMatchObject({ severity: 'blocking', title: 'Cessation de l’activité le 30 juin 2026\u00a0: imposition immédiate', link: { page: 'fiscal-years' } })
    expect(open?.items?.at(-1)).toContain('L’exercice doit être arrêté au 30 juin 2026')
    const previous = { profitCents: k(200_000), reducedRate: true, duration: durationOf('2025-01-01', '2025-12-31'), closingDate: '2025-12-31' }
    const at = (optionExcluded: boolean) => computeCorporateTax({ ...input({ accountingResultCents: k(-50_000) }), carryBack: { requestedCents: k(50_000), previous, optionExcluded } })
    expect(at(false).carryBack?.carriedBackCents).toBe(k(50_000))
    const excluded = at(true)
    expect(excluded.carryBack).toMatchObject({ carriedBackCents: 0, receivableCents: 0, optionExcluded: true })
    expect(carryBackForm2039(excluded.carryBack, '2026-12-31')?.boxes.find((b) => b.line === '17')?.euros).toBe(0)
  })

  it('a dissolution recorded on the company puts the return in the calendar', () => {
    const company: DeadlineCompany = { legalType: 'SAS', vatRegime: 'normal', isVatExempt: false, corporateTaxRegime: 'simplified', foundationDate: '2020-01-06', regimeHistory: [], liquidationStartedOn: '2026-06-30' }
    const deadlines = computeDeadlines({ company, fiscalYears: [{ id: 'fy', startDate: '2026-01-01', endDate: '2026-12-31' }], settings: DEFAULT_DEADLINE_SETTINGS, from: '2026-01-01', to: '2026-12-31' })
    expect(deadlines.filter((d) => d.ruleId === 'is-cessation').map((d) => d.legalDate)).toEqual(['2026-08-29'])
    const none = computeDeadlines({ company: { ...company, liquidationStartedOn: null }, fiscalYears: [{ id: 'fy', startDate: '2026-01-01', endDate: '2026-12-31' }], settings: DEFAULT_DEADLINE_SETTINGS, from: '2026-01-01', to: '2026-12-31' })
    expect(none.some((d) => d.ruleId === 'is-cessation')).toBe(false)
  })

  it('flags a turnover that more than doubles, not a steady one', () => {
    const activity = (afterEuros: number) => ({ before: { turnoverCents: k(30_000_000), headcount: 0, grossFixedAssetsCents: k(1_000_000) }, after: { turnoverCents: k(afterEuros), headcount: 0, grossFixedAssetsCents: k(1_000_000) }, headcountKnown: false })
    const flagged = corporateTaxChecks({ ...checkBase(), activity: activity(70_000_000) }).find((c) => c.id === 'activity-change')
    expect(flagged?.severity).toBe('warning')
    expect(flagged?.detail).toContain('augmente')
    expect(corporateTaxChecks({ ...checkBase(), activity: activity(32_000_000) }).some((c) => c.id === 'activity-change')).toBe(false)
  })

  it('reminds the statement of art. 54 septies after a merger, with the fine of art. 1763', () => {
    const check = corporateTaxChecks({ ...checkBase(), deferredGains: { contributionGainsCents: k(50_000_000), transferredDeficits: false, returnDueOn: '2027-05-19' } }).find((c) => c.id === 'deferred-gains')
    expect(check?.severity).toBe('warning')
    expect(check?.items?.join(' ')).toMatch(/5 % des sommes omises, soit 2\s500\s000,00\s€/)
    expect(corporateTaxChecks(checkBase()).some((c) => c.id === 'deferred-gains')).toBe(false)
  })
})
