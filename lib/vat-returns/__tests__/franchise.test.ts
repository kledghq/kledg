/**
 * Ceilings of the franchise en base and the check of a franchise company's
 * turnover (lib/vat-returns/franchise.ts). Texts read on 2026-12-10 in the
 * LEGI database:
 * - CGI art. 293 B, I, I bis and II (LEGIARTI000052488142, in force from
 *   2025-03-01 to 2026-12-31): 85 000 / 93 500 €, 37 500 / 41 250 € for
 *   services; avocats, auteurs, artistes-interprètes 50 000 / 55 000 € and
 *   35 000 / 38 500 €; the franchise ends on the day the current-year
 *   ceiling is exceeded;
 * - CGI art. 293 D, III (LEGIARTI000052488147): prorata of the first year;
 * - from 2027-01-01, CIBS art. L233-9 (LEGIARTI000054524566), L233-10
 *   (LEGIARTI000054524564), L233-13 (prorata, LEGIARTI000054524556) and
 *   L233-3, last alinéa (end on 1 January after a previous-year excess, on
 *   the day of the excess otherwise, LEGIARTI000054524584);
 * - before 2025, the versions of CGI art. 293 B from 2002-03-31: a lower and
 *   a higher ceiling (91 900 / 101 000 € and 36 800 / 39 100 € in 2024),
 *   the end on the first day of the month of the excess.
 */

import { describe, expect, it } from 'vitest'
import { checkFranchiseCeilings, franchiseCeilingsOn, franchiseLawOn, franchiseTurnover, proratedCeiling, withoutExcludedAccounts, type FranchiseCheckInput } from '../franchise'

const input = (over: Partial<FranchiseCheckInput> = {}): FranchiseCheckInput => ({
  asOf: '2026-12-10',
  activity: 'general',
  activityStart: '2020-01-01',
  previousYear: { totalCents: 0, servicesCents: 0 },
  currentYear: [],
  ...over,
})

describe('franchise ceilings (dated parameters)', () => {
  it('holds the CGI 293 B ceilings until 2026 and the CIBS L233-9 and L233-10 ones from 2027, same amounts', () => {
    expect(franchiseCeilingsOn('general', '2026-12-31')).toMatchObject({
      total: { previousCents: 8_500_000, currentCents: 9_350_000 },
      services: { previousCents: 3_750_000, currentCents: 4_125_000 },
      sources: [{ label: 'CGI, art. 293 B, I, I bis et II' }],
    })
    expect(franchiseCeilingsOn('general', '2027-01-01')?.sources.map((s) => s.label)).toContain('CIBS, art. L233-9')
    expect(franchiseCeilingsOn('lawyer_author_performer', '2027-06-01')).toMatchObject({
      total: { previousCents: 5_000_000, currentCents: 5_500_000 },
      services: { previousCents: 3_500_000, currentCents: 3_850_000 },
      sources: expect.arrayContaining([{ label: 'CIBS, art. L233-10', url: expect.any(String) }]),
    })
    // CGI 293 B, I in 2024: the higher 101 000 € and 39 100 € for the previous year when the year before last did not pass 91 900 € and 36 800 €
    expect(franchiseCeilingsOn('general', '2024-06-01')).toMatchObject({
      total: { previousCents: 10_100_000, currentCents: 10_100_000 },
      services: { previousCents: 3_910_000, currentCents: 3_910_000 },
      sources: [{ label: 'CGI, art. 293 B' }],
    })
    // CGI 293 B, I and III on 2002-03-31, the first version held: 76 300 € and 27 000 €
    expect(franchiseCeilingsOn('general', '2002-03-31')).toMatchObject({ total: { previousCents: 7_630_000 }, services: { previousCents: 2_700_000 }, sources: [{ label: 'CGI, art. 293 B' }] })
    expect(franchiseCeilingsOn('general', '2002-03-30')).toBeNull()
  })

  it('prorates the ceiling of the year the activity started (CGI art. 293 D, III; CIBS art. L233-13)', () => {
    // 1 July 2026: 184 days left out of 365, 47 134,246... € rounded to the nearest cent
    expect(proratedCeiling(9_350_000, 2026, '2026-07-01')).toBe(4_713_425)
    expect(proratedCeiling(9_350_000, 2026, '2025-07-01')).toBe(9_350_000)
    expect(proratedCeiling(9_350_000, 2026, null)).toBe(9_350_000)
  })
})

describe('franchise check', () => {
  it('is fine under every ceiling', () => {
    const check = checkFranchiseCeilings(input({ previousYear: { totalCents: 8_000_000, servicesCents: 0 }, currentYear: [{ day: '2026-03-01', totalCents: 5_000_000, servicesCents: 0 }] }))
    expect(check).toMatchObject({ status: 'ok', endsOn: null, message: null })
  })

  it('ends the franchise on 1 January after a previous-year excess (85 000 €)', () => {
    const check = checkFranchiseCeilings(input({ previousYear: { totalCents: 8_500_001, servicesCents: 0 } }))
    expect(check).toMatchObject({ status: 'previous', endsOn: '2026-01-01' })
    expect(check?.message).toMatch(/01\/01\/2026/)
    expect(check?.message).toMatch(/293 B/)
  })

  it('before 2025 takes the higher ceiling of the previous year only when the year before last stayed under the lower one (CGI 293 B, I)', () => {
    const in2024 = (yearBeforeLast: number) => checkFranchiseCeilings(input({ asOf: '2024-03-01', activityStart: '2015-01-01', previousYear: { totalCents: 9_500_000, servicesCents: 0 }, yearBeforeLast: { totalCents: yearBeforeLast, servicesCents: 0 } }))
    expect(in2024(5_000_000)).toMatchObject({ status: 'ok', previous: [{ kind: 'total', ceilingCents: 10_100_000 }, { kind: 'services' }] })
    expect(in2024(9_500_000)).toMatchObject({ status: 'previous', endsOn: '2024-01-01', previous: [{ kind: 'total', ceilingCents: 9_190_000, exceeded: true }, { kind: 'services' }] })
  })

  it('before 2025 ends the franchise on the first day of the month of the current-year excess (CGI 293 B, II)', () => {
    const check = checkFranchiseCeilings(input({ asOf: '2024-07-01', activityStart: '2015-01-01', currentYear: [{ day: '2024-06-15', totalCents: 10_100_001, servicesCents: 0 }] }))
    expect(check).toMatchObject({ status: 'current', endsOn: '2024-06-01' })
    expect(check?.message).toMatch(/15\/06\/2024/)
    expect(check?.message).toMatch(/premier jour du mois du dépassement, le 01\/06\/2024/)
  })

  it('takes the services ceiling of the previous year (37 500 €)', () => {
    expect(checkFranchiseCeilings(input({ previousYear: { totalCents: 4_000_000, servicesCents: 3_750_001 } }))?.status).toBe('previous')
    expect(checkFranchiseCeilings(input({ previousYear: { totalCents: 3_750_000, servicesCents: 3_750_000 } }))?.status).toBe('ok')
  })

  it('ends the franchise on the day the current-year ceiling is exceeded (93 500 €), even if a credit note brings it back under', () => {
    const check = checkFranchiseCeilings(
      input({
        currentYear: [
          { day: '2026-09-14', totalCents: 2_000_000, servicesCents: 0 },
          { day: '2026-02-01', totalCents: 7_350_000, servicesCents: 0 },
          { day: '2026-09-15', totalCents: 1, servicesCents: 0 },
          { day: '2026-10-01', totalCents: -500_000, servicesCents: 0 },
        ],
      }),
    )
    expect(check).toMatchObject({ status: 'current', endsOn: '2026-09-15' })
    expect(check?.message).toMatch(/15\/09\/2026/)
  })

  it('crosses the services ceiling (41 250 €) before the total one', () => {
    const check = checkFranchiseCeilings(input({ currentYear: [{ day: '2026-05-20', totalCents: 4_125_001, servicesCents: 4_125_001 }] }))
    expect(check).toMatchObject({ status: 'current', endsOn: '2026-05-20' })
    expect(check?.message).toMatch(/prestations de services/)
  })

  it('uses the ceilings of avocats, auteurs and artistes-interprètes (55 000 € in the year)', () => {
    const lawyer = input({ activity: 'lawyer_author_performer', currentYear: [{ day: '2026-06-01', totalCents: 5_000_000, servicesCents: 0 }] })
    expect(checkFranchiseCeilings(lawyer)?.status).toBe('ok')
    expect(checkFranchiseCeilings({ ...lawyer, currentYear: [{ day: '2026-06-01', totalCents: 5_500_001, servicesCents: 0 }] })?.status).toBe('current')
  })

  it('prorates the current-year ceiling for a company created in the year', () => {
    // Created 1 July 2026: 93 500 x 184 / 365 = 47 134,25 €
    const check = checkFranchiseCeilings(input({ activityStart: '2026-07-01', currentYear: [{ day: '2026-11-02', totalCents: 4_800_000, servicesCents: 0 }] }))
    expect(check).toMatchObject({ status: 'current', endsOn: '2026-11-02' })
    // Cgi_293_b.entrepriseFranchisee compares with the adjusted ceiling itself when given the start of the activity
    const law = (cents: number) => franchiseLawOn('2026-11-02', 'general', { totalCents: 0, servicesCents: 0 }, { totalCents: cents, servicesCents: 0 }, '2026-07-01')
    expect(law(4_713_425)).toMatchObject({ exceededCurrentYear: false })
    expect(law(4_713_426)).toMatchObject({ exceededCurrentYear: true })
    expect(checkFranchiseCeilings(input({ activityStart: '2026-07-01', currentYear: [{ day: '2026-11-02', totalCents: 4_713_425, servicesCents: 0 }] }))?.status).toBe('ok')
  })

  it('compares the previous year with its prorated ceiling the year after the start (CGI art. 293 D, III)', () => {
    // Created 1 July 2025: 85 000 x 184 / 365 = 42 849,32 €
    const over = checkFranchiseCeilings(input({ activityStart: '2025-07-01', previousYear: { totalCents: 4_300_000, servicesCents: 0 } }))
    expect(over).toMatchObject({ status: 'previous', endsOn: '2026-01-01' })
    expect(checkFranchiseCeilings(input({ activityStart: '2025-07-01', previousYear: { totalCents: 4_200_000, servicesCents: 0 } }))?.status).toBe('ok')
  })

  it('cites the CIBS from 2027 (L233-3)', () => {
    const check = checkFranchiseCeilings(input({ asOf: '2027-03-01', currentYear: [{ day: '2027-02-10', totalCents: 9_350_001, servicesCents: 0 }] }))
    expect(check?.message).toMatch(/L233-3/)
    expect(check?.sources.map((s) => s.label)).toEqual(['CIBS, art. L233-3', 'CIBS, art. L233-9', 'CIBS, art. L233-10', 'CIBS, art. L233-21'])
  })
})

describe('turnover compared with the French ceilings (CGI art. 293 D, I, LEGIARTI000052488147; CIBS art. L233-14 LEGIARTI000054524552 and L233-15, 1° LEGIARTI000054524550)', () => {
  it('takes the exempt sales and the sales located in another member state off the class 70 turnover, day by day', () => {
    const days = [
      { day: '2027-02-01', totalCents: 5_000_000, servicesCents: 3_000_000 },
      { day: '2027-03-01', totalCents: 2 ** 31 + 500, servicesCents: 0 },
    ]
    const leftOut = [
      { day: '2027-02-01', totalCents: 600_000, servicesCents: 600_000 },
      { day: '2027-02-01', totalCents: 400_000, servicesCents: 0 },
      { day: '2027-03-01', totalCents: 500, servicesCents: 0 },
      { day: '2027-04-01', totalCents: 900_000, servicesCents: 0 },
    ]
    expect(franchiseTurnover(days, leftOut)).toEqual([
      { day: '2027-02-01', totalCents: 4_000_000, servicesCents: 2_400_000 },
      { day: '2027-03-01', totalCents: 2 ** 31, servicesCents: 0 },
    ])
    expect(franchiseTurnover(days, [])).toEqual(days)
  })

  it('never takes more than a day of sales holds, and gives back the credit note of a sale left out', () => {
    expect(franchiseTurnover([{ day: '2027-02-01', totalCents: 100_000, servicesCents: 0 }], [{ day: '2027-02-01', totalCents: 250_000, servicesCents: 250_000 }])).toEqual([{ day: '2027-02-01', totalCents: 0, servicesCents: 0 }])
    // The credit note of an exempt sale lowered class 70 by 1 000 €: it comes back in, the sale itself being left out
    expect(franchiseTurnover([{ day: '2027-02-03', totalCents: -100_000, servicesCents: 0 }], [{ day: '2027-02-03', totalCents: -100_000, servicesCents: 0 }])).toEqual([{ day: '2027-02-03', totalCents: 0, servicesCents: 0 }])
    expect(franchiseTurnover([{ day: '2027-02-03', totalCents: 400_000, servicesCents: 0 }], [{ day: '2027-02-03', totalCents: -100_000, servicesCents: 0 }])).toEqual([{ day: '2027-02-03', totalCents: 500_000, servicesCents: 0 }])
  })

  it('leaves out the class 70 accounts marked "excluded", invoiced or not, and keeps the ones marked "exempt" (293 D, I, B, 5°; L233-16; GAPS 32)', () => {
    const rows = [
      { day: '2026-02-01', accountCode: '706000', totalCents: 500_000 },
      { day: '2026-02-01', accountCode: '707000', totalCents: 2 ** 31 + 1 },
      // Débours re-invoiced on 7088, marked excluded on its root 708
      { day: '2026-02-01', accountCode: '708800', totalCents: 300_000 },
      // A taxable sub-account under the excluded root: the longest root wins
      { day: '2026-02-02', accountCode: '708500', totalCents: 100_000 },
      // Real estate let without VAT, marked exempt: counted when it is the usual activity
      { day: '2026-02-02', accountCode: '706300', totalCents: 200_000 },
    ]
    const settings = [
      { accountCode: '708', vatTreatment: 'excluded' },
      { accountCode: '7085', vatTreatment: 'taxable' },
      { accountCode: '7063', vatTreatment: 'exempt' },
    ]
    expect(withoutExcludedAccounts(rows, settings)).toEqual([
      { day: '2026-02-01', totalCents: 2 ** 31 + 500_001, servicesCents: 500_000 },
      { day: '2026-02-02', totalCents: 300_000, servicesCents: 200_000 },
    ])
    // Without settings: every account counts, services on 704, 705 and 706
    expect(withoutExcludedAccounts(rows, [])).toEqual([
      { day: '2026-02-01', totalCents: 2 ** 31 + 800_001, servicesCents: 500_000 },
      { day: '2026-02-02', totalCents: 300_000, servicesCents: 200_000 },
    ])
  })

  it('from 2027 compares the amount of CIBS art. L233-14 with the French ceiling: the national operations, not those of the other member states', () => {
    const national = 2 ** 31 + 5_000_000
    const elsewhere = 1_000_000
    const exempt = 300_000
    const sales = [{ day: '2027-06-30', totalCents: national + elsewhere + exempt, servicesCents: 0 }]
    const leftOut = [
      { day: '2027-06-30', totalCents: elsewhere, servicesCents: 0 },
      { day: '2027-06-30', totalCents: exempt, servicesCents: 0 },
    ]
    expect(franchiseTurnover(sales, leftOut, [{ day: '2027-06-30', totalCents: elsewhere, servicesCents: 0 }])).toEqual([{ day: '2027-06-30', totalCents: national, servicesCents: 0 }])
    // Before 2027 (CGI art. 293 D, I), the same amount
    expect(franchiseTurnover([{ ...sales[0], day: '2026-06-30' }], leftOut.map((d) => ({ ...d, day: '2026-06-30' })))).toEqual([{ day: '2026-06-30', totalCents: national, servicesCents: 0 }])
  })

  it('in 2025 and 2026 compares the turnover realised in France of CGI art. 293 D, I (franchiseTurnover293D): the sales of the other member states stay out of it', () => {
    const elsewhere = 1_000_000
    const sales = [{ day: '2026-06-30', totalCents: 4_000_000 + elsewhere, servicesCents: 0 }]
    const leftOut = [{ day: '2026-06-30', totalCents: elsewhere, servicesCents: 0 }]
    expect(franchiseTurnover(sales, leftOut, [{ day: '2026-06-30', totalCents: elsewhere, servicesCents: 0 }])).toEqual([{ day: '2026-06-30', totalCents: 4_000_000, servicesCents: 0 }])
    // A day of credit notes stays negative
    expect(franchiseTurnover([{ day: '2025-04-02', totalCents: -50_000, servicesCents: 0 }], [{ day: '2025-04-02', totalCents: 10_000, servicesCents: 0 }])).toEqual([{ day: '2025-04-02', totalCents: -60_000, servicesCents: 0 }])
  })
})
