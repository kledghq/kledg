/**
 * Dividend rules (lib/dividends/rules.ts, law-missing.ts) and their
 * deadlines in the calendar:
 * - withholding on a payment: prélèvement forfaitaire non libératoire of
 *   12,8 % (CGI art. 117 quater, I) unless dispensed, prélèvements sociaux
 *   withheld by the paying company (CSS L136-7, II; CGI art. 1600-0 S and
 *   235 ter), retenue à la source of a non-resident (CGI art. 119 bis, 2,
 *   and 187), nothing for a resident legal person;
 * - the 2777-SD of the month, due the 15th of the month after the payment
 *   (CGI art. 1671 C), its lines and total;
 * - the IFU of the year (CGI art. 242 ter; ann. III art. 49 D, before
 *   16 February), boxes 2DC, 2CK and 2BH of the 2042;
 * - the payment within nine months of the closing (C. com. L232-13).
 */

import { describe, expect, it } from 'vitest'
import { crdsContribution, csgRate, dividendFlatTax, solidarityLevy } from '@kledg/law'
import { computeDeadlines, type DeadlineInput } from '@/lib/deadlines/engine'
import { DEFAULT_DEADLINE_SETTINGS } from '@/lib/deadlines/settings'
import { form2777EntryLines, paymentEntryLines } from '../entry-lines'
import { form2777DueDate, ifuDueDate, nonResidentWithholdingRateBp, withholdingAccounts, withholdingDispenseConditions } from '../law-missing'
import { form2777Months, form2777Of, ifuOf, paymentDeadlineOf, remainingByBeneficiary, withholdingOn, type DividendBeneficiary, type RecordedPayment } from '../rules'
import { DistributionBodySchema, parseBeneficiaries } from '../schemas'

const alice: DividendBeneficiary = { id: 'a', shareholderId: 'sh-a', name: 'Alice Martin', kind: 'natural', resident: true, withholdingExempt: false, rateOverrideBp: null, grossCents: 1_000_000 }
const holding: DividendBeneficiary = { id: 'h', shareholderId: 'sh-h', name: 'Holding SAS', kind: 'legal', resident: true, withholdingExempt: false, rateOverrideBp: null, grossCents: 500_000 }

function recorded(id: string, beneficiary: DividendBeneficiary, paidOn: string, grossCents: number, distributionId = 'd1'): RecordedPayment {
  const w = withholdingOn({ paidOn, grossCents, beneficiary })
  return { id, distributionId, beneficiaryId: beneficiary.id, paidOn, regime: w.regime, incomeTaxRateBp: w.incomeTaxRateBp, grossCents, incomeTaxCents: w.incomeTaxCents, csgCents: w.csgCents, crdsCents: w.crdsCents, solidarityCents: w.solidarityCents, netCents: w.netCents }
}

describe('withholding on a payment', () => {
  it('withholds 12,8 % and the prélèvements sociaux of the day for a natural person domiciled in France', () => {
    const w = withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: alice })
    // 10 000 € paid in June 2026: 12,8 % (CGI art. 117 quater), CSG 10,6 % on investment income in 2026, CRDS 0,5 %, solidarité 7,5 %
    expect(w).toMatchObject({ regime: 'pfnl', incomeTaxRateBp: 1_280, incomeTaxCents: 128_000, csgCents: 106_000, crdsCents: 5_000, solidarityCents: 75_000, socialCents: 186_000, netCents: 686_000 })
    // The same figures as @kledg/law, by named function
    const flat = dividendFlatTax({ asOf: '2026-06-15', grossCents: 1_000_000 })
    expect(flat.applicable && flat.taxCents).toBe(w.incomeTaxCents)
    const csg = csgRate({ asOf: '2026-06-15', kind: 'investment' })
    expect(csg.applicable && w.csgCents === Math.round(1_000_000 * csg.rate)).toBe(true)
    const crds = crdsContribution({ asOf: '2026-06-15', baseCents: 1_000_000 })
    expect(crds.applicable && crds.contributionCents).toBe(w.crdsCents)
    const solidarity = solidarityLevy({ asOf: '2026-06-15', income: 'investment', baseCents: 1_000_000 })
    expect(solidarity.applicable && solidarity.levyCents).toBe(w.solidarityCents)
  })

  it('keeps the prélèvements sociaux and drops the 12,8 % when the associé asked the dispense (CGI art. 117 quater, I, 1)', () => {
    const w = withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: { ...alice, withholdingExempt: true } })
    expect(w).toMatchObject({ regime: 'pfnl-dispensed', incomeTaxCents: 0, socialCents: 186_000, netCents: 814_000 })
  })

  it('withholds nothing for a legal person domiciled in France', () => {
    expect(withholdingOn({ paidOn: '2026-06-15', grossCents: 500_000, beneficiary: holding })).toMatchObject({ regime: 'none', incomeTaxCents: 0, socialCents: 0, netCents: 500_000 })
  })

  it('withholds the retenue à la source of a non-resident at the rate of CGI art. 187, or the treaty rate entered, without prélèvements sociaux', () => {
    const law = nonResidentWithholdingRateBp({ asOf: '2026-06-15', kind: 'natural' })
    expect(law?.rateBp).toBe(1_280)
    expect(nonResidentWithholdingRateBp({ asOf: '2026-06-15', kind: 'legal' })?.rateBp).toBe(2_500)
    const w = withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: { ...alice, resident: false } })
    expect(w).toMatchObject({ regime: 'non-resident', incomeTaxRateBp: 1_280, incomeTaxCents: 128_000, socialCents: 0, netCents: 872_000 })
    const treaty = withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: { ...alice, resident: false, rateOverrideBp: 1_500 } })
    expect(treaty).toMatchObject({ incomeTaxRateBp: 1_500, incomeTaxCents: 150_000, netCents: 850_000 })
    expect(withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: { ...alice, resident: false, withholdingExempt: true } })).toMatchObject({ regime: 'non-resident-exempt', netCents: 1_000_000 })
  })

  it('books gross to 457, the withholding to 4422 and 4423 and the net to 512', () => {
    const w = withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: alice })
    const lines = paymentEntryLines('2026-06-15', w, 1_000_000, w.netCents)
    expect(lines.map((l) => [l.code, l.debitCents, l.creditCents])).toEqual([
      ['457', 1_000_000, 0],
      ['4422', 0, 128_000],
      ['4423', 0, 186_000],
      ['512', 0, 686_000],
    ])
    expect(lines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)).toBe(0)
    expect(withholdingAccounts('2026-06-15').nonResident.number).toBe('4423')
  })
})

describe('2777-SD', () => {
  it('is due the 15th of the month after the payments (CGI art. 1671 C)', () => {
    expect(form2777DueDate('2026-06').dueDate).toBe('2026-07-15')
    expect(form2777DueDate('2026-12').dueDate).toBe('2027-01-15')
  })

  it('adds the payments of the month by line, and leaves out the months without withholding', () => {
    const payments = [recorded('p1', alice, '2026-06-15', 600_000), recorded('p2', alice, '2026-06-30', 400_000), recorded('p3', holding, '2026-07-01', 500_000)]
    const june = form2777Of('2026-06', payments)
    expect(june?.lines.map((l) => [l.kind, l.baseCents, l.rateBp, l.amountCents])).toEqual([
      ['pfnl', 1_000_000, 1_280, 128_000],
      ['csg', 1_000_000, 1_060, 106_000],
      ['crds', 1_000_000, 50, 5_000],
      ['solidarity', 1_000_000, 750, 75_000],
    ])
    expect(june).toMatchObject({ month: '2026-06', dueDate: '2026-07-15', totalCents: 314_000, paymentIds: ['p1', 'p2'] })
    expect(form2777Of('2026-07', payments)).toBeNull()
    expect(form2777Months(payments).map((f) => f.month)).toEqual(['2026-06'])
    // Its payment on the due day: 4422 and 4423 debited, the bank credited
    expect(form2777EntryLines(june!).map((l) => [l.code, l.debitCents, l.creditCents])).toEqual([
      ['4422', 128_000, 0],
      ['4423', 186_000, 0],
      ['512', 0, 314_000],
    ])
  })
})

describe('IFU', () => {
  it('is due before 16 February of the year after the payments (CGI ann. III art. 49 D)', () => {
    expect(ifuDueDate(2026).dueDate).toBe('2027-02-15')
  })

  it('gives each beneficiary of the year its amounts, and the boxes of the 2042 for a natural person domiciled in France', () => {
    const payments = [recorded('p1', alice, '2026-06-15', 600_000), recorded('p2', { ...alice }, '2026-11-02', 400_000, 'd2'), recorded('p3', holding, '2026-07-01', 500_000), recorded('p4', alice, '2027-01-10', 1_000)]
    const map = new Map([
      ['d1:a', alice],
      ['d2:a', alice],
      ['d1:h', holding],
    ])
    const ifu = ifuOf(2026, payments, map, true)
    expect(ifu?.dueDate).toBe('2027-02-15')
    // The same associé in two distributions is one beneficiary (grouped by shareholder)
    expect(ifu?.beneficiaries.map((b) => [b.name, b.grossCents, b.incomeTaxCents, b.socialCents])).toEqual([
      ['Alice Martin', 1_000_000, 128_000, 186_000],
      ['Holding SAS', 500_000, 0, 0],
    ])
    expect(ifu?.beneficiaries[0].boxes.map((b) => [b.box, b.amountCents])).toEqual([
      ['2DC', 1_000_000],
      ['2CK', 128_000],
      ['2BH', 1_000_000],
    ])
    expect(ifu?.beneficiaries[1].boxes).toEqual([])
    // Not at the IS: no 40 % abatement, no box 2DC
    expect(ifuOf(2026, payments, map, false)?.beneficiaries[0].boxes.map((b) => b.box)).toEqual(['2CK', '2BH'])
    expect(ifuOf(2025, payments, map, true)).toBeNull()
  })
})

describe('payment and dispense', () => {
  it('gives nine months after the closing to pay (C. com. L232-13)', () => {
    expect(paymentDeadlineOf('2025-12-31')?.deadline).toBe('2026-09-30')
  })

  it('gives the dispense thresholds and the day of the request (CGI art. 117 quater, I, 1; art. 242 quater)', () => {
    expect(withholdingDispenseConditions({ paymentYear: 2027 })).toMatchObject({ singleCents: 5_000_000, jointCents: 7_500_000, referenceYear: 2025, requestBy: '2026-11-30' })
  })

  it('computes what is left to pay each beneficiary', () => {
    expect(remainingByBeneficiary([alice, holding], [{ beneficiaryId: 'a', grossCents: 300_000 }])).toEqual(
      new Map([
        ['a', 700_000],
        ['h', 500_000],
      ]),
    )
  })
})

describe('distribution body', () => {
  it('refuses two beneficiaries with the same id and reads back the stored JSON', () => {
    const body = { fiscalYearId: 'fy', decidedOn: '2026-05-01', beneficiaries: [alice, alice] }
    expect(DistributionBodySchema.safeParse(body).success).toBe(false)
    expect(parseBeneficiaries([alice, { id: 'bad id!' }])).toEqual([alice])
  })
})

describe('deadlines of the calendar', () => {
  const base: DeadlineInput = {
    company: { legalType: 'SASU', vatRegime: null, isVatExempt: true, corporateTaxRegime: 'simplified', foundationDate: null, regimeHistory: [] },
    fiscalYears: [{ id: 'fy25', startDate: '2025-01-01', endDate: '2025-12-31' }],
    settings: DEFAULT_DEADLINE_SETTINGS,
    from: '2026-01-01',
    to: '2027-03-31',
  }
  const dividends = (input: DeadlineInput) => computeDeadlines(input).filter((d) => d.category === 'dividendes')

  it('lists nothing without dividends', () => {
    expect(dividends(base)).toEqual([])
  })

  it('lists the payment within nine months, the 2777 of each month with a withholding and the IFU of the year', () => {
    const list = dividends({
      ...base,
      dividends: {
        distributions: [{ id: 'd1', closing: '2025-12-31', decidedOn: '2026-05-20', totalCents: 1_000_000, paidCents: 600_000, lastPaidOn: '2026-06-15' }],
        forms2777: [{ month: '2026-06', totalCents: 188_400 }],
        ifuYears: [2026],
      },
    })
    expect(list.map((d) => [d.id, d.date, d.form])).toEqual([
      ['dividendes-2777:2026-06', '2026-07-15', '2777-SD'],
      ['dividendes-paiement:d1', '2026-09-30', 'Mise en paiement des dividendes'],
      ['dividendes-ifu:2026', '2027-02-15', 'IFU (2561)'],
    ])
    expect(list[1].note).toContain('Reste à payer')
    expect(list[1].ruleId).toBe('dividendes-paiement')
  })
})
