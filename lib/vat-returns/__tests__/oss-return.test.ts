/**
 * The OSS return of a quarter (lib/vat-returns/oss-return.ts, #190):
 * calendar quarters due by the last day of the following month (Directive
 * 2006/112/CE art. 369f and 369i), amounts per member state of consumption,
 * rate, goods or services (art. 369g), credit notes negative.
 */

import { describe, expect, it } from 'vitest'
import { ossQuarterDue, ossQuarterOf, ossRowsOf, type OssInvoice } from '../oss-return'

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
    expect(ossQuarterOf('2026-T4')).toMatchObject({ start: '2026-10-01', end: '2026-12-31', dueDate: '2027-01-31' })
    expect(ossQuarterOf('2026-09')).toBeNull()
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
      { country: 'AT', baseCents: 1_000, vatCents: 200 },
      { country: 'DE', baseCents: 17_000, vatCents: 2_990 },
    ])
  })

  it('takes a credit note off the quarter', () => {
    const lines = [{ vatRateBp: 1900, baseCents: 10_000, nature: 'SERVICES' as const }]
    const breakdown = [{ vatRateBp: 1900, baseCents: 10_000, vatCents: 1_900 }]
    const { countries } = ossRowsOf([invoice({ lines, breakdown }), invoice({ id: 'i2', typeCode: '381', lines: [{ ...lines[0], baseCents: 4_000 }], breakdown: [{ vatRateBp: 1900, baseCents: 4_000, vatCents: 760 }] })])
    expect(countries).toEqual([{ country: 'DE', baseCents: 6_000, vatCents: 1_140 }])
  })
})
