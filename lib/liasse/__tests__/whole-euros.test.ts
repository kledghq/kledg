/**
 * Whole euros on the liasse (GAPS 103): every box is rounded to the nearest
 * euro, 0,50 counting for 1, and a total adds the rounded lines.
 * Sources: notice n° 2032-NOT-SD 2026, "Les arrondis fiscaux"; CGI art.
 * 1649 undecies (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006306979).
 * The local arithmetic (cells.ts is read by the browser, so it cannot import
 * @kledg/law) is compared with the form rules of @kledg/law.
 */

import { describe, expect, it } from 'vitest'
import {
  form2033CGains,
  form2033DDeficits,
  form2033DProvisions,
  form2033EValueAdded,
  form2054FixedAssets,
  form2055DeferredCharges,
  form2055DerogatoryDepreciation,
  form2055Depreciation,
  form2056Provisions,
  form2057Debts,
  form2057Receivables,
  form2058BDeficits,
  form2058CAllocation,
  form2058CDetail,
  form2059AGains,
} from '@kledg/law'
import type { AccountYear } from '@/lib/annexe/build-annexe'
import { disposalEuros, disposalReport, type RegisterAsset } from '@/lib/annexe/fixed-asset-report'
import { FORM_2054, FORM_2055 } from '@/lib/annexe/fixed-asset-forms'
import { accountMovements, depreciationRows, form2054Rows, type LedgerLine } from '@/lib/annexe/movements'
import { amount, cell, cellByBox, eurosOf, manual, sumCells, wholeEuros, type LiasseForm } from '../cells'
import { DEFICIT_CODES_2033D, deficitsSection } from '../deficits'
import { buildForm2055 } from '../form-2055'
import { buildForm2056 } from '../form-2056'
import { buildForm2057 } from '../form-2057'
import { buildForm2058B } from '../form-2058b'
import { buildForm2058C } from '../form-2058c'
import { liasseCsv, liasseDocument, valueText } from '../liasse-document'
import { provisionMovements, provisions2033D } from '../provisions'
import { buildValueAddedForm, VALUE_ADDED_CODES_2033E } from '../value-added'
import { vatTotals } from '../vat'
import { assembleLiasse } from '../build-liasse'

const MILLESIME = 2026
const held = <T extends { available: boolean }>(r: T) => {
  if (!r.available) throw new Error('form not held')
  return r as Extract<T, { available: true }>
}
const box = (form: LiasseForm, code: string) => eurosOf(cellByBox(form, code))
const year = (code: string, openingCents: number, debitCents: number, creditCents: number): AccountYear => ({ code, label: code, openingCents, debitCents, creditCents })
const line = (entryId: string, code: string, debitCents: number, creditCents: number, opening = false): LedgerLine => ({ entryId, reversalOfId: null, opening, code, debitCents, creditCents })

describe('wholeEuros: the rounding of the notice', () => {
  it('rounds to the nearest euro, 0,50 counting for 1, a negative amount like its absolute value', () => {
    expect([wholeEuros(123_449), wholeEuros(123_450), wholeEuros(49), wholeEuros(50), wholeEuros(0)]).toEqual([1234, 1235, 0, 1, 0])
    expect([wholeEuros(-250), wholeEuros(-249), wholeEuros(-49), wholeEuros(-50)]).toEqual([-3, -2, 0, -1])
    expect(Object.is(wholeEuros(-49), -0)).toBe(false)
    // Above 2^31 cents
    expect(wholeEuros(300_000_000_050)).toBe(3_000_000_001)
    expect(wholeEuros(-300_000_000_050)).toBe(-3_000_000_001)
  })

  it('rounds like the forms of @kledg/law', () => {
    for (const cents of [0, 49, 50, 51, 149, 150, 123_449, 123_450, 300_000_000_050, 2 ** 31 + 50, 2 ** 31 + 49]) {
      const law = held(form2033DProvisions({ millesime: MILLESIME, openingCents: [cents], increasesCents: [], decreasesCents: [] })).lines['680']
      expect(wholeEuros(cents)).toBe(law)
    }
    // A deficit is entered positive; a negative box: the gain or loss of a disposal
    const loss = held(form2059AGains({ millesime: MILLESIME, disposals: [{ originalValueCents: 250, salePriceCents: 0, shortTermCents: -250 }] }))
    expect(wholeEuros(-250)).toBe(loss.netShortTerm)
  })

  it('an amount cell holds whole euros and a total adds the rounded lines, not the cents', () => {
    const a = cell('A', 'a', amount(1_050), 'books')
    const b = cell('B', 'b', amount(1_050), 'books')
    const c = manual('C', 'c', 'à la main')
    const total = sumCells('T', 'Total', [a, b, c])
    // 10,50 + 10,50 = 21,00 in the books; 11 + 11 = 22 on the form
    expect(total.value).toEqual({ kind: 'amount', euros: 22 })
    expect(total.pending).toEqual(['C'])
    expect(valueText(amount(123_450))).toBe('1 235 €')
    expect(valueText(amount(-250))).toBe('-3 €')
  })
})

describe('2056-SD and 2033-D-SD: provisions in whole euros', () => {
  // Three lines ending in 0,50: the cents add to 1,50 more than the euros
  const lines = [
    line('an', '151100', 0, 100_050, true),
    line('e1', '151100', 0, 20_050),
    line('e2', '151100', 10_050, 0),
    line('e3', '151400', 0, 30_050),
    line('e4', '491000', 0, 40_050),
    line('e5', '296100', 0, 300_000_000_050),
  ]
  const input = { movements: provisionMovements(lines), register: [], balanceSheet: { regulated: null, riskCharges: null }, incomeStatement: null }

  it('2056: columns rounded, the end from the rounded columns, totals of rounded lines (form2056Provisions)', () => {
    const form = buildForm2056(input)
    const law = held(
      form2056Provisions({ millesime: MILLESIME, boxes: { '4A': 100_050, '4B': 20_050, '4C': 10_050, '4P': 30_050, '6U': 40_050, '9V': 300_000_000_050 } }),
    )
    // 1 000,50 + 200,50 - 100,50 = 1 100,50 in the books, 1 001 + 201 - 101 = 1 101 on the form
    expect([box(form, '4A'), box(form, '4B'), box(form, '4C'), box(form, '4D')]).toEqual([1001, 201, 101, 1101])
    for (const code of ['4D', '4S', '6W', '9X', '5Z', 'TV', 'TW', 'TX', '7B', 'TY', 'TZ', 'UA', '7C', 'UB', 'UC', 'UD'] as const) expect([code, box(form, code)]).toEqual([code, law.lines[code]])
    // Total of the dotations: 201 + 301 + 401 + 3 000 000 001, not the 3 000 000 902,00 of the cents
    expect(box(form, 'UB')).toBe(3_000_000_904)
  })

  it('2033-D: totals 680 to 686 add the rounded lines (form2033DProvisions)', () => {
    const { sections } = provisions2033D(input)
    const form = { sections } as LiasseForm
    const law = held(form2033DProvisions({ millesime: MILLESIME, openingCents: [100_050, 0, 0], increasesCents: [50_100, 300_000_000_050, 40_050], decreasesCents: [10_050, 0, 0] }))
    // Risques et charges: 151100 and 151400 on one line, 200,50 + 300,50 = 501,00
    expect(box(form, '622')).toBe(501)
    expect([box(form, '680'), box(form, '682'), box(form, '684'), box(form, '686')]).toEqual([law.lines['680'], law.lines['682'], law.lines['684'], law.lines['686']])
  })
})

describe('2057-SD: maturities in whole euros', () => {
  const accounts = [year('411000', 0, 100_050, 0), year('416000', 0, 20_050, 0), year('486000', 0, 30_050, 0), year('401000', 0, 0, 50_050), year('445710', 0, 0, 60_050), year('168100', 0, 0, 300_000_000_050)]

  it('VT and VY add the rounded lines; the columns follow from the rounded boxes (form2057Receivables, form2057Debts)', () => {
    const form = buildForm2057({ accounts, receivableMaturities: { overOneYearCents: 20_050 }, debtMaturities: { overOneYearCents: 300_000_000_050, overFiveYearsCents: 100_000_050 }, balanceSheetDebtsCents: 300_000_110_150 })
    const receivables = held(form2057Receivables({ millesime: MILLESIME, gross: { UX: 100_050, VA: 20_050, VS: 30_050 }, withinOneYear: { UX: 100_050, VS: 30_050 } }))
    expect([box(form, 'UX'), box(form, 'VA'), box(form, 'VS')]).toEqual([1001, 201, 301])
    expect([box(form, 'VT'), box(form, 'VU'), box(form, 'VV')]).toEqual([receivables.lines.VT, receivables.lines.VU, receivables.lines.VV])
    expect(box(form, 'VT')).toBe(1503)
    const debts = held(
      form2057Debts({ millesime: MILLESIME, gross: { '8A': 300_000_000_050, '8B': 50_050, VW: 60_050 }, withinOneYear: { '8B': 50_050, VW: 60_050 }, oneToFiveYears: { '8A': 299_900_000_000 } }),
    )
    expect([box(form, 'VY'), box(form, 'VZ')]).toEqual([debts.lines.VY, debts.lines.VZ])
    const totals = form.sections.find((s) => s.id === 'debts')!.rows.find((r) => r.id === 'debt-total')!.cells.map((c) => eurosOf(c))
    expect(totals).toEqual([debts.lines.VY, debts.lines.VZ, debts.oneToFiveYearsTotal, debts.overFiveYearsTotal])
    // The check against the balance sheet stays on the cents of the books
    expect(form.checks[0]).toMatchObject({ id: 'balance-sheet-debts', ok: true })
  })
})

describe('deficits follow-up in whole euros', () => {
  it('984 and 870 come from the rounded lines (form2033DDeficits, form2058BDeficits)', () => {
    const input = { known: true, openingCents: 1_000_050, imputedCents: 400_050, createdCents: 300_000_000_050 }
    const section = deficitsSection('deficits', 'II', DEFICIT_CODES_2033D, input, '')
    const value = (code: string) => eurosOf(section.rows.flatMap((r) => r.cells).find((c) => c.box === code))
    const law = held(form2033DDeficits({ millesime: MILLESIME, boxes: { '982': 1_000_050, '983': 400_050, '860': 300_000_000_050 } }))
    // 10 000,50 - 4 000,50 = 6 000,00 in the books; 10 001 - 4 001 = 6 000 on the form
    expect([value('982'), value('983'), value('984'), value('860'), value('870')]).toEqual([10_001, 4_001, law.lines['984'], 3_000_000_001, law.lines['870']])
    const normal = buildForm2058B({ deficits: input, deficitsWhy: '', register: [] })
    const lawB = held(form2058BDeficits({ millesime: MILLESIME, boxes: { K4: 1_000_050, XL: 400_050, XO: 300_000_000_050 } }))
    expect([box(normal, 'K5'), box(normal, 'K6'), box(normal, 'YJ'), box(normal, 'YK')]).toEqual([lawB.lines.K5, lawB.lines.K6, lawB.lines.YJ, lawB.lines.YK])
  })

  it('takes the part carried back out of the deficit of the year (CGI art. 220 quinquies), and says so when there is none', () => {
    const cells = (carriedBackCents?: number) => deficitsSection('deficits', 'I', { ...DEFICIT_CODES_2033D, created: 'YJ', total: 'YK' }, { known: true, openingCents: 0, imputedCents: 0, createdCents: 5_000_000, carriedBackCents }, '').rows.flatMap((r) => r.cells)
    expect(eurosOf(cells(2_000_000).find((c) => c.box === 'YJ'))).toBe(30_000)
    expect(eurosOf(cells(2_000_000).find((c) => c.box === 'YK'))).toBe(30_000)
    expect(eurosOf(cells().find((c) => c.box === 'YJ'))).toBe(50_000)
    expect(cells().find((c) => c.box === 'YJ')?.note).toContain('case ZL du tableau n° 2058-A-SD')
    // Never more than the deficit of the year
    expect(eurosOf(cells(9_000_000).find((c) => c.box === 'YJ'))).toBe(0)
  })
})

describe('2058-C-SD and 2033-E-SD: totals of rounded lines', () => {
  it('0F, ZH, ZJ and YX add their rounded lines (form2058CAllocation, form2058CDetail); the checks stay on the cents', () => {
    const accounts = [
      year('110000', -10_050, 0, 20_050),
      year('120000', -100_050, 100_050, 0),
      year('106100', 0, 0, 30_050),
      year('106800', 0, 0, 30_050),
      year('457000', 0, 0, 19_900),
      year('611000', 0, 10_050, 0),
      year('613000', 0, 20_050, 0),
      year('606000', 0, 30_050, 0),
      year('635110', 0, 40_050, 0),
      year('637000', 0, 50_050, 0),
    ]
    const form = buildForm2058C({ accounts, vat: vatTotals([]), approvedAllocation: null, leasingCommitmentsCents: null, subsidiaries: { listed: 0, unreachable: 0 } })
    const allocation = held(form2058CAllocation({ millesime: MILLESIME, boxes: { '0C': 10_050, '0D': 100_050, ZB: 30_050, ZD: 30_050, ZE: 19_900, ZG: 30_100 } }))
    expect([box(form, '0F'), box(form, 'ZH')]).toEqual([allocation.lines['0F'], allocation.lines.ZH])
    // 1 101,00 on each side in the books: the check holds though 0F (1 102) and ZH (1 102) are rounded
    expect(form.checks.find((c) => c.id === 'allocation-totals')).toMatchObject({ ok: true })
    const detail = held(form2058CDetail({ millesime: MILLESIME, boxes: { YT: 10_050, XQ: 20_050, ST: 30_050, YW: 40_050, '9Z': 50_050 } }))
    expect([box(form, 'ZJ'), box(form, 'YX')]).toEqual([detail.lines.ZJ, detail.lines.YX])
    expect([box(form, 'ZJ'), box(form, 'YX')]).toEqual([603, 902])
  })

  it('warns when the rounding alone separates total I from total II', () => {
    // Origins 100,50 (one line, 101); allocations 50,25 + 50,25 (50 + 50 = 100)
    const accounts = [year('120000', -10_050, 10_050, 0), year('106100', 0, 0, 5_025), year('457000', 0, 0, 5_025)]
    const form = buildForm2058C({ accounts, vat: vatTotals([]), approvedAllocation: null, leasingCommitmentsCents: null, subsidiaries: { listed: 0, unreachable: 0 } })
    expect([box(form, '0F'), box(form, 'ZH')]).toEqual([101, 100])
    expect(form.checks.find((c) => c.id === 'allocation-totals')).toMatchObject({ ok: true })
    expect(form.warnings.join(' ')).toContain('arrondis')
  })

  it('2033-E: totals 106, 144, 152 and the value added 137 (form2033EValueAdded)', () => {
    const form = buildValueAddedForm({
      form: { id: '2033-E', number: '2033-E-SD' },
      codes: VALUE_ADDED_CODES_2033E,
      notice: '2033-NOT-SD',
      accounts: [
        { code: '706000', debitCents: 0, creditCents: 300_000_000_050 },
        { code: '751000', debitCents: 0, creditCents: 10_050 },
        { code: '740000', debitCents: 0, creditCents: 20_050 },
        { code: '758000', debitCents: 0, creditCents: 30_050 },
        { code: '758300', debitCents: 0, creditCents: 99_900 },
        { code: '601000', debitCents: 40_050, creditCents: 0 },
        { code: '615000', debitCents: 50_050, creditCents: 0 },
      ],
      fiscalYear: { startDate: '2026-01-01', endDate: '2026-12-31' },
      duration: { months: 12, days: 365 },
      employees: null,
    })
    const law = held(form2033EValueAdded({ millesime: MILLESIME, boxes: { '108': 300_000_000_050, '118': 10_050, '113': 20_050, '115': 30_050, '121': 40_050, '125': 50_050 } }))
    expect([box(form, '106'), box(form, '144'), box(form, '152'), box(form, '137')]).toEqual([law.lines['106'], law.lines['144'], law.lines['152'], law.lines['137']])
    // Rentrées sur créances amorties (7583, formerly 7714) are not in the other income: they have their own line, by hand
    expect(box(form, '115')).toBe(301)
    expect(cellByBox(form, '153')).toMatchObject({ source: 'manual', hint: { kind: 'amount', euros: 999 } })
  })
})

describe('2054-SD, 2055-SD and the disposals in whole euros', () => {
  const lines = [
    line('an', '218200', 2_000_050, 0, true),
    line('an', '218300', 300_050, 0, true),
    line('e1', '218300', 100_050, 0),
    line('e2', '218300', 0, 50_050),
    line('e3', '205000', 300_000_000_050, 0),
    line('an', '281820', 0, 400_050, true),
    line('e4', '281820', 0, 400_050),
    line('e5', '281830', 0, 60_050),
  ]
  const { assets, depreciation } = accountMovements(lines)

  it('2054: lines rounded, the end from the rounded columns, totals of rounded lines (form2054FixedAssets)', () => {
    const rows = form2054Rows(FORM_2054, assets)
    const boxOf = (id: string, column: 'opening' | 'increase' | 'disposal' | 'closing') => rows.find((r) => r.id === id)!.boxes[column]
    const law = held(form2054FixedAssets({ millesime: MILLESIME, boxes: { KY: 2_000_050, LB: 300_050, LD: 100_050, MS: 50_050, KF: 300_000_000_050 } }))
    expect([boxOf('office', 'opening'), boxOf('office', 'increase'), boxOf('office', 'disposal'), boxOf('office', 'closing')]).toEqual([3001, 1001, 501, law.lines.MT])
    // 3 000,50 + 1 000,50 - 500,50 = 3 500,50 in the books; 3 001 + 1 001 - 501 = 3 501 on the form
    expect(law.lines.MT).toBe(3501)
    expect([boxOf('tangibleTotal', 'opening'), boxOf('tangibleTotal', 'closing'), boxOf('grandTotal', 'increase'), boxOf('grandTotal', 'closing')]).toEqual([law.lines.LN, law.lines.NH, law.lines['0J'], law.lines['0L']])
    // The cents of the books are kept for the checks
    expect(rows.find((r) => r.id === 'office')!.amounts.closing).toBe(350_050)
    expect(rows.find((r) => r.id === 'office')!.boxes.origin).toBeNull()
  })

  it('2055: the same for the depreciation (form2055Depreciation)', () => {
    const rows = depreciationRows(FORM_2055, depreciation)
    const law = held(form2055Depreciation({ millesime: MILLESIME, boxes: { QH: 400_050, QI: 400_050, QM: 60_050 } }))
    expect([rows.find((r) => r.id === 'transport')!.boxes.closing, rows.find((r) => r.id === 'grandTotal')!.boxes.allowance, rows.find((r) => r.id === 'grandTotal')!.boxes.closing]).toEqual([law.lines.QK, law.lines['0P'], law.lines['0R']])
    expect(rows.find((r) => r.id === 'transport')!.boxes.closing).toBe(8002)
  })

  it('a disposal: residual value and gain from the rounded columns (form2059AGains, form2033CGains)', () => {
    const e = disposalEuros({ grossCents: 120_050, depreciationCents: 80_050, priceCents: 50_050, shortTermCents: 10_050, longTermCents: 0 })
    const law = held(form2059AGains({ millesime: MILLESIME, disposals: [{ originalValueCents: 120_050, taxFreeDepreciationCents: 80_050, salePriceCents: 50_050, shortTermCents: 10_050 }] }))
    expect([e.residual, e.gain]).toEqual([law.disposals[0].residualValue, law.disposals[0].gainOrLoss])
    // 500,50 - (1 200,50 - 800,50) = 100,50 in the books; 501 - (1 201 - 801) = 101 on the form
    expect(e).toEqual({ gross: 1201, revaluedNet: null, depreciation: 801, otherDepreciation: 0, residual: 400, price: 501, gain: 101, shortTerm: 101, longTerm: 0 })
    // Under income tax the long term is rounded and the short term takes the rest, so the two add up to the gain
    const split = disposalEuros({ grossCents: 1_000_000, depreciationCents: 600_050, priceCents: 900_000, shortTermCents: 600_050, longTermCents: -100_050 })
    expect((split.shortTerm ?? 0) + (split.longTerm ?? 0)).toBe(split.gain)
    expect(disposalEuros({ grossCents: 100, depreciationCents: 0, priceCents: 0, shortTermCents: null, longTermCents: null })).toMatchObject({ shortTerm: null, longTerm: null })
  })

  it('the totals of 2033-C cadre III add the rounded lines', () => {
    const asset = (id: string, grossCents: number, depreciationCents: number, priceCents: number): RegisterAsset => ({
      id,
      label: id,
      assetAccountCode: '218300',
      depreciationAccountCode: '281830',
      grossCents,
      acquisitionDate: '2024-01-01',
      disposalDate: '2026-06-30',
      depreciationAtStartCents: depreciationCents,
      depreciationAtEndCents: depreciationCents,
      disposal: { kind: 'sale', priceCents, depreciable: true, taxation: 'IS' },
    })
    const report = disposalReport([asset('a', 120_050, 80_050, 50_050), asset('b', 300_000_000_050, 100_050, 300_000_000_050)], () => true)
    const law = held(
      form2033CGains({
        millesime: MILLESIME,
        disposals: report.rows.map((r) => ({ assetValueCents: r.grossCents, depreciationCents: r.depreciationCents, salePriceCents: r.priceCents, shortTermCents: r.shortTermCents ?? 0 })),
      }),
    )
    const total = (code: string) => report.form2033c.find((t) => t.box === code)?.euros
    expect([total('578'), total('580'), total('582'), total('584')]).toEqual([law.lines['578'], law.lines['580'], law.lines['582'], law.lines['584']])
    expect(total('578')).toBe(3_000_001_202)
    expect(total('586')).toBe(law.gainOrLoss)
  })
})

describe('2055-SD, cadres B and C', () => {
  it('NW, NY and NZ come from account 145, as TM and TN of the 2056 (form2055DerogatoryDepreciation)', () => {
    const lines = [line('an', '145000', 0, 500_050, true), line('e1', '145000', 0, 100_050), line('e2', '145100', 0, 300_000_000_050), line('e3', '145000', 40_050, 0)]
    const movements = provisionMovements(lines)
    const form = buildForm2055({ movements, accounts: [] })
    const form2056 = buildForm2056({ movements, register: [], balanceSheet: { regulated: null, riskCharges: null }, incomeStatement: null })
    // The split by asset is not in the books: the whole dotation on one line of column 1, the whole reprise on one line of column 4
    const law = held(form2055DerogatoryDepreciation({ millesime: MILLESIME, boxes: { Q2: 300_000_100_100, Q5: 40_050 }, provisions2056: { TM: 300_000_100_100, TN: 40_050 } }))
    expect([box(form, 'NW'), box(form, 'NY'), box(form, 'NZ')]).toEqual([law.lines.NW, law.lines.NY, law.lines.NZ])
    expect(law.matches2056).toBe(true)
    expect([box(form, 'NW'), box(form, 'NY')]).toEqual([box(form2056, 'TM'), box(form2056, 'TN')])
    expect(box(form, 'NZ')).toBe(3_000_001_001 - 401)
    // The lines of the cadre stay to fill by hand
    expect(form.sections[0].rows[0].cells.every((c) => c.source === 'manual')).toBe(true)
    expect(form.required).toEqual({ value: true, reason: null })
  })

  it('cadre C: net amount at the end from the rounded columns (form2055DeferredCharges)', () => {
    const accounts = [year('481600', 100_050, 20_050, 30_050), year('169000', 300_000_000_050, 0, 100_000_050)]
    const form = buildForm2055({ movements: [], accounts })
    const law = held(
      form2055DeferredCharges({ millesime: MILLESIME, issueCosts: { openingCents: 100_050, increasesCents: 20_050 }, redemptionPremiums: { openingCents: 300_000_000_050 }, boxes: { Z9: 30_050, SP: 100_000_050 } }),
    )
    expect([box(form, 'Z9'), box(form, 'Z8'), box(form, 'SP'), box(form, 'SR')]).toEqual([301, law.lines.Z8, 1_000_001, law.lines.SR])
    // 1 000,50 + 200,50 - 300,50 = 900,50 in the books; 1 001 + 201 - 301 = 901 on the form
    expect(box(form, 'Z8')).toBe(901)
  })

  it('nothing in the books: zeros, nothing to fill', () => {
    const form = buildForm2055({ movements: [], accounts: [year('411000', 0, 100, 0)] })
    expect([box(form, 'NW'), box(form, 'NY'), box(form, 'NZ'), box(form, 'Z8'), box(form, 'SR')]).toEqual([0, 0, 0, 0, 0])
    expect(form.sections.flatMap((s) => s.rows).flatMap((r) => r.cells).some((c) => c.source === 'manual')).toBe(false)
    expect(form.required.reason).toContain('cadres B et C à zéro')
  })
})

describe('the document and the CSV carry no cents', () => {
  it('prints whole euros and says how they are rounded', () => {
    const form = buildForm2057({ accounts: [year('411000', 0, 123_450, 0)], receivableMaturities: null, debtMaturities: null, balanceSheetDebtsCents: 0 })
    const view = assembleLiasse({ status: 'ready', regime: 'normal', company: { name: 'Atelier', siren: '111111111' }, fiscalYear: { id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: true }, forms: [form], warnings: [] })
    const csv = liasseCsv(view)
    expect(csv).toContain(';UX;1235;')
    expect(csv).not.toContain('1234,50')
    const text = JSON.stringify(liasseDocument(view).blocks)
    expect(text).toContain('1 235 €')
    expect(text).toContain('arrondi à l\'euro le plus proche')
  })
})
