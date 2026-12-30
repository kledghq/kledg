/**
 * The OSS return of a quarter (lib/vat-returns/oss-return.ts, #190):
 * calendar quarters due by the last day of the following month (Directive
 * 2006/112/CE art. 369f and 369i), amounts per member state of consumption,
 * rate, goods or services (art. 369g); a credit note of an earlier quarter's
 * supply is a correction of that quarter, never negative supplies
 * (Commission Guide to the VAT One Stop Shop, July 2026, question 12 and 13).
 */

import { describe, expect, it } from 'vitest'
import { ossCorrectionWindow, ossQuarterDue, ossQuarterKeyOf, ossQuarterOf, ossRowsOf, type OssInvoice } from '../oss-return'

const invoice = (over: Partial<OssInvoice>): OssInvoice => ({
  id: 'i1',
  number: 'F1',
  issueDate: '2026-08-10',
  typeCode: '380',
  vatCountry: 'DE',
  lines: [],
  breakdown: [],
  ...over,
})

describe('quarters of the OSS return', () => {
  it('runs from the first to the last day of the quarter, due at the end of the month after', () => {
    expect(ossQuarterOf('2026-T1')).toMatchObject({ start: '2026-01-01', end: '2026-03-31', dueDate: '2026-04-30' })
    expect(ossQuarterOf('2026-T3')).toMatchObject({ start: '2026-07-01', end: '2026-09-30', dueDate: '2026-10-31' })
    expect(ossQuarterOf('2026-T4')).toMatchObject({ start: '2026-10-01', end: '2026-12-31', dueDate: '2027-01-31', paymentDueDate: '2027-01-31' })
    // Payment by the last day of the return's deadline (Ordonnance_2025_1247_49.paiementGuichetUnique; CIBS art. L217-3 from 2027)
    expect(ossQuarterOf('2027-T1')).toMatchObject({ dueDate: '2027-04-30', paymentDueDate: '2027-04-30' })
    expect(ossQuarterOf('2026-09')).toBeNull()
    // Before the first version of CGI art. 298 sexdecies G the law holds: no quarter
    expect(ossQuarterOf('2014-T4')).toBeNull()
  })

  it('takes the last quarter ended by default', () => {
    expect(ossQuarterDue('2026-10-05')).toBe('2026-T3')
    expect(ossQuarterDue('2027-01-15')).toBe('2026-T4')
    expect(ossQuarterDue('2026-12-31')).toBe('2026-T3')
  })
})

describe('rows of the OSS return', () => {
  it('lists each member state, rate and nature, splitting the VAT of a rate between goods and services lines', () => {
    const { rows, countries } = ossRowsOf([
      invoice({
        lines: [
          { vatRateBp: 1900, baseCents: 10_000, nature: 'SERVICES' },
          { vatRateBp: 1900, baseCents: 5_000, nature: 'GOODS' },
          { vatRateBp: 700, baseCents: 2_000, nature: 'GOODS' },
        ],
        breakdown: [
          { vatRateBp: 1900, baseCents: 15_000, vatCents: 2_850 },
          { vatRateBp: 700, baseCents: 2_000, vatCents: 140 },
        ],
      }),
      invoice({ id: 'i2', vatCountry: 'AT', lines: [{ vatRateBp: 2000, baseCents: 1_000, nature: 'SERVICES' }], breakdown: [{ vatRateBp: 2000, baseCents: 1_000, vatCents: 200 }] }),
    ])
    expect(rows).toEqual([
      { country: 'AT', rateBp: 2000, nature: 'SERVICES', baseCents: 1_000, vatCents: 200 },
      { country: 'DE', rateBp: 1900, nature: 'GOODS', baseCents: 5_000, vatCents: 950 },
      { country: 'DE', rateBp: 1900, nature: 'SERVICES', baseCents: 10_000, vatCents: 1_900 },
      { country: 'DE', rateBp: 700, nature: 'GOODS', baseCents: 2_000, vatCents: 140 },
    ])
    expect(countries).toEqual([
      { country: 'AT', baseCents: 1_000, vatCents: 200, correctionVatCents: 0, balanceVatCents: 200 },
      { country: 'DE', baseCents: 17_000, vatCents: 2_990, correctionVatCents: 0, balanceVatCents: 2_990 },
    ])
  })

  it('takes a credit note off the quarter', () => {
    const lines = [{ vatRateBp: 1900, baseCents: 10_000, nature: 'SERVICES' as const }]
    const breakdown = [{ vatRateBp: 1900, baseCents: 10_000, vatCents: 1_900 }]
    const { countries } = ossRowsOf([invoice({ lines, breakdown }), invoice({ id: 'i2', typeCode: '381', lines: [{ ...lines[0], baseCents: 4_000 }], breakdown: [{ vatRateBp: 1900, baseCents: 4_000, vatCents: 760 }] })])
    expect(countries).toEqual([{ country: 'DE', baseCents: 6_000, vatCents: 1_140, correctionVatCents: 0, balanceVatCents: 1_140 }])
  })

  const lines = [{ vatRateBp: 1900, baseCents: 10_000, nature: 'SERVICES' as const }]
  const breakdown = [{ vatRateBp: 1900, baseCents: 10_000, vatCents: 1_900 }]
  const note = (over: Partial<OssInvoice>) =>
    invoice({ id: 'n1', typeCode: '381', lines: [{ ...lines[0], baseCents: 4_000 }], breakdown: [{ vatRateBp: 1900, baseCents: 4_000, vatCents: 760 }], ...over })

  it('takes off the quarter a credit note of a supply of the same quarter', () => {
    const { rows, corrections } = ossRowsOf([invoice({ lines, breakdown }), note({ correctedIssueDate: '2026-07-15' })], '2026-07-01')
    expect(rows).toEqual([{ country: 'DE', rateBp: 1900, nature: 'SERVICES', baseCents: 6_000, vatCents: 1_140 }])
    expect(corrections).toEqual([])
  })

  it('makes a credit note of an earlier quarter a correction of that quarter, never negative supplies', () => {
    const { rows, corrections, countries } = ossRowsOf(
      [invoice({ lines, breakdown }), note({ correctedIssueDate: '2026-05-20' }), note({ id: 'n2', correctedIssueDate: '2026-04-02' }), note({ id: 'n3', vatCountry: 'AT', correctedIssueDate: null })],
      '2026-07-01',
    )
    expect(rows).toEqual([{ country: 'DE', rateBp: 1900, nature: 'SERVICES', baseCents: 10_000, vatCents: 1_900 }])
    expect(corrections).toEqual([
      // Its supply unknown: a correction of a quarter to name by hand
      { country: 'AT', period: null, baseCents: -4_000, vatCents: -760, lastDay: null, inTime: null, byAmendment: false },
      // Correctable until three years after the day the 2026-T2 return was due (CGI art. 298 sexdecies G, VI)
      { country: 'DE', period: '2026-T2', baseCents: -8_000, vatCents: -1_520, lastDay: '2029-07-31', inTime: true, byAmendment: false },
    ])
    expect(countries).toEqual([
      // A negative balance is refunded by that state, never set off against the others
      { country: 'AT', baseCents: 0, vatCents: 0, correctionVatCents: -760, balanceVatCents: -760 },
      { country: 'DE', baseCents: 10_000, vatCents: 1_900, correctionVatCents: -1_520, balanceVatCents: 380 },
    ])
  })

  it('says when a quarter can no longer be corrected in a later return (CGI art. 298 sexdecies G, VI)', () => {
    // 2023-T2 was due 2023-07-31: correctable until 2026-07-31
    expect(ossCorrectionWindow('2023-T2', '2026-07-31')).toEqual({ lastDay: '2026-07-31', inTime: true })
    expect(ossCorrectionWindow('2023-T2', '2026-10-31')).toEqual({ lastDay: '2026-07-31', inTime: false })
    const { corrections } = ossRowsOf([note({ correctedIssueDate: '2023-05-20' })], '2026-07-01')
    expect(corrections).toEqual([{ country: 'DE', period: '2023-T2', baseCents: -4_000, vatCents: -760, lastDay: '2026-07-31', inTime: false, byAmendment: false }])
  })

  it('corrects a quarter up to the second of 2021 by amending its own return, out of the totals (Reg. 282/2011 art. 61, 1)', () => {
    const { corrections, countries, elsewhereVatCents } = ossRowsOf([invoice({ lines, breakdown }), note({ correctedIssueDate: '2021-05-20' }), note({ id: 'n2', correctedIssueDate: '2021-08-20' })], '2026-07-01')
    expect(corrections.map((c) => [c.period, c.vatCents, c.byAmendment])).toEqual([
      ['2021-T2', -760, true],
      ['2021-T3', -760, false],
    ])
    expect(countries).toEqual([{ country: 'DE', baseCents: 10_000, vatCents: 1_900, correctionVatCents: -760, balanceVatCents: 1_140 }])
    // The amendment's credit note is on 44579 this quarter, declared in the 2021-T2 return
    expect(elsewhereVatCents).toBe(-760)
  })

  it('leaves to an earlier return a credit note issued before that return was filed (Reg. 282/2011 art. 61, 1)', () => {
    // 2026-T2 filed on 2026-07-20, the credit note of 2026-07-10: that return takes it in its figures
    const before = ossRowsOf([invoice({ lines, breakdown }), note({ issueDate: '2026-07-10', correctedIssueDate: '2026-05-20', correctedReturnFiledOn: '2026-07-20' })], '2026-07-01')
    expect(before.corrections).toEqual([])
    expect(before.elsewhereVatCents).toBe(-760)
    // Filed on or before the credit note, or not recorded (read as filed): a correction in this return
    for (const correctedReturnFiledOn of ['2026-07-10', null]) {
      const after = ossRowsOf([note({ issueDate: '2026-07-10', correctedIssueDate: '2026-05-20', correctedReturnFiledOn })], '2026-07-01')
      expect(after.corrections.map((c) => [c.period, c.vatCents])).toEqual([['2026-T2', -760]])
      expect(after.elsewhereVatCents).toBe(0)
    }
    // And the return of 2026-T2 takes it off its supplies
    const earlier = ossRowsOf([invoice({ issueDate: '2026-05-20', lines, breakdown }), note({ issueDate: '2026-07-10', correctedIssueDate: '2026-05-20' })], '2026-04-01')
    expect(earlier.rows).toEqual([{ country: 'DE', rateBp: 1900, nature: 'SERVICES', baseCents: 6_000, vatCents: 1_140 }])
    expect(earlier.elsewhereVatCents).toBe(760)
  })

  it('names the quarter of a day', () => {
    expect(ossQuarterKeyOf('2026-03-31')).toBe('2026-T1')
    expect(ossQuarterKeyOf('2026-04-01')).toBe('2026-T2')
    expect(ossQuarterKeyOf('2026-12-31')).toBe('2026-T4')
  })
})
