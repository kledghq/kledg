/**
 * Worked examples of the VAT return preparation (lib/vat-returns), on
 * plain values: entries -> classify -> compute -> settlement. Fictitious
 * figures, in cents. Sources: forms and notices 3310-CA3-SD (cerfa
 * 10963*31, notice 50449#29) and 3517-S-SD (cerfa 11417*27, notice
 * 51306#18), BOI-TVA-DECLA-20-20, PCG art. 1214-44.
 */

import { describe, expect, it } from 'vitest'
import { classifyEntries as classifyWith, declaredRates, importInferableRates, inferableRates, inferRate as inferRateIn, isSettlementEntry, splitInvoiceVat, type VatEntry, type VatInvoiceSource } from '../classify'
import * as Demande3519_2017_demande from '@kledg/law/Demande3519_2017_demande'
import * as Cgi_298_septies from '@kledg/law/Cgi_298_septies'
import * as Cgian2_242_0_c from '@kledg/law/Cgian2_242_0_c'
import * as Cibs_l213_212 from '@kledg/law/Cibs_l213_212'
import { UNIT, cents, date, money, percentOf } from '@kledg/law/valeurs'
import { EMPTY_VAT_ADJUSTMENTS, isEmptyAdjustments, parseBaseLines, toComputeAdjustments, typedBaseLineCodes } from '../adjustments'
import { computeVatReturn, refundMinimumEuros, roundEuros, type VatReturnAdjustments, type VatReturnComputation } from '../compute'
import { CA12_LINES, CA3_LINES, ca3OperationLines, TYPED_BASE_LINES } from '../forms'
import { planSettlement, resolveRootCode, sameLines, settlementReference } from '../settlement'

/** The rates of the lines in 2026, from @kledg/law. */
const RATES = declaredRates('2026-09-30')
const MAINLAND = inferableRates('mainland', RATES)
const classifyEntries = (entries: VatEntry[], options: { rates: readonly number[]; importRates?: readonly number[] } = { rates: MAINLAND }) => classifyWith(entries, options)
const inferRate = (vatCents: number, baseCents: number, tolerance = 1, rates: readonly number[] = MAINLAND) => inferRateIn(vatCents, baseCents, rates, tolerance)

let counter = 0
/** An entry from [code, debit, credit] lines, in cents. */
function entry(lines: Array<[string, number, number]>, extra: Partial<VatEntry> = {}): VatEntry {
  counter += 1
  return {
    id: `e${counter}`,
    number: `VE${String(counter).padStart(4, '0')}`,
    date: '2026-09-15',
    journalCode: 'VE',
    reference: null,
    lines: lines.map(([code, debitCents, creditCents]) => ({ code, debitCents, creditCents })),
    ...extra,
  }
}

const sale = (base: number, vat: number, revenue = '706000', collected = '445710') =>
  entry([
    ['411000', base + vat, 0],
    [revenue, 0, base],
    [collected, 0, vat],
  ])
const purchase = (base: number, vat: number, expense = '6064', deductible = '445660') =>
  entry(
    [
      [expense, base, 0],
      [deductible, vat, 0],
      ['401000', 0, base + vat],
    ],
    { journalCode: 'AC' },
  )

const line = (c: VatReturnComputation, code: string) => {
  const found = c.lines.find((l) => l.code === code)
  if (!found) throw new Error(`line ${code} missing`)
  return found
}

describe('rate of an entry (CGI art. 278 to 281 nonies: 20 %, 10 %, 5,5 %, 2,1 %)', () => {
  it('reads the one French rate whose VAT on the base matches within a cent per line', () => {
    expect(inferRate(2000, 10_000)).toBe(2000)
    expect(inferRate(100, 1_000)).toBe(1000)
    expect(inferRate(55, 1_000)).toBe(550)
    expect(inferRate(21, 1_000)).toBe(210)
    // 833,33 € TTC split at 20 %: base 694,44, VAT 138,89 (1 cent of rounding)
    expect(inferRate(13_889, 69_444)).toBe(2000)
    // Two rates mixed without an invoice: no single rate fits
    expect(inferRate(2_055, 11_000)).toBeNull()
    expect(inferRate(0, 1_000)).toBeNull()
  })

  it('splits an invoice between 44571 and 44574 as the posting plan did (goods due now, services on payment, CGI art. 269, 2, c)', () => {
    const invoice: VatInvoiceSource = {
      lines: [
        { rateBp: 2000, baseCents: 30_000, nature: 'GOODS' },
        { rateBp: 2000, baseCents: 70_000, nature: 'SERVICES' },
      ],
      breakdown: [{ rateBp: 2000, baseCents: 100_000, vatCents: 20_000 }],
    }
    expect(splitInvoiceVat(invoice, true)).toEqual([{ rateBp: 2000, dueBaseCents: 30_000, dueVatCents: 6_000, pendingBaseCents: 70_000, pendingVatCents: 14_000 }])
    expect(splitInvoiceVat(invoice, false)[0]).toMatchObject({ dueBaseCents: 100_000, dueVatCents: 20_000, pendingVatCents: 0 })
  })
})

describe('CA3 of a month with several rates (notice 3310-CA3-SD, lines A1, 08, 9B, 09, T6, 16, 19, 20, 23, TD, 28)', () => {
  const mixedInvoice: VatInvoiceSource = {
    lines: [
      { rateBp: 2000, baseCents: 50_000, nature: 'GOODS' },
      { rateBp: 550, baseCents: 20_000, nature: 'GOODS' },
    ],
    breakdown: [
      { rateBp: 2000, baseCents: 50_000, vatCents: 10_000 },
      { rateBp: 550, baseCents: 20_000, vatCents: 1_100 },
    ],
  }
  const entries = [
    sale(1_000_000, 200_000), // 10 000 € at 20 %
    sale(100_000, 10_000, '707000'), // 1 000 € at 10 %
    sale(10_000, 210), // 100 € at 2,1 %
    // One invoice at two rates: its VAT breakdown gives the bases
    entry(
      [
        ['411000', 81_100, 0],
        ['707000', 0, 70_000],
        ['445710', 0, 11_100],
      ],
      { invoice: mixedInvoice },
    ),
    purchase(500_000, 100_000), // 44566
    purchase(200_000, 40_000, '2183', '445620'), // 44562, a computer
  ]
  const movements = classifyEntries(entries)
  const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 0 })

  it('declares each rate on its line, base and tax rounded to the euro', () => {
    expect(line(ca3, 'A1')).toMatchObject({ baseCents: 1_180_000, base: 11_800, box: '0979' })
    expect(line(ca3, '08')).toMatchObject({ box: '0207', baseCents: 1_050_000, amountCents: 210_000, base: 10_500, amount: 2_100 })
    expect(line(ca3, '9B')).toMatchObject({ box: '0151', base: 1_000, amount: 100 })
    expect(line(ca3, '09')).toMatchObject({ box: '0105', base: 200, amount: 11 })
    expect(line(ca3, 'T6')).toMatchObject({ box: '1010', base: 100, amount: 2 })
    expect(line(ca3, '16')).toMatchObject({ amount: 2_213, status: 'total' })
  })

  it('deducts fixed assets on line 19 and other goods and services on line 20', () => {
    expect(line(ca3, '19')).toMatchObject({ box: '0703', amount: 400 })
    expect(line(ca3, '20')).toMatchObject({ box: '0702', amount: 1_000 })
    expect(line(ca3, '23').amount).toBe(1_400)
    expect(line(ca3, 'TD')).toMatchObject({ box: '8900', amount: 813 })
    expect(line(ca3, '28').amount).toBe(813)
    expect(line(ca3, '25').amount).toBe(0)
    expect(ca3.result).toMatchObject({ kind: 'due', dueEuros: 813, creditEuros: 0, refundEuros: 0, booksNetCents: 81_310 })
  })

  it('lists what Kledg cannot know as lines to fill by hand', () => {
    expect(['A2', 'E1', 'F2', '5B', '2C', '26', '29'].map((code) => line(ca3, code).status)).toEqual(Array(7).fill('manual'))
    // B4 is read from the subaccount 44528 (art. 283-1): computed, 0 here
    expect(line(ca3, 'B4')).toMatchObject({ status: 'computed', base: 0 })
  })

  it('books the settlement: VAT accounts cleared, 44551 by the declared amount, the rounding to 658 or 758', () => {
    const nets = new Map<string, number>([
      ['445710', -221_310],
      ['445660', 100_000],
      ['445620', 40_000],
    ])
    const lines = planSettlement({
      period: { id: '2026-09', form: 'CA3', label: 'septembre 2026' },
      periodNetByCode: nets,
      creditCarried: { cents: 0, code: '44567' },
      acomptes: null,
      dueEuros: 813,
      creditEuros: 0,
    })
    expect(lines).toEqual([
      { code: '445620', label: 'TVA sur immobilisations', debitCents: 0, creditCents: 40_000 },
      { code: '445660', label: 'TVA sur autres biens et services', debitCents: 0, creditCents: 100_000 },
      { code: '445710', label: 'TVA collectée', debitCents: 221_310, creditCents: 0 },
      { code: '44551', label: 'TVA à décaisser', debitCents: 0, creditCents: 81_300 },
      { code: '758', label: 'Indemnités et autres produits', debitCents: 0, creditCents: 10 },
    ])
    expect(lines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)).toBe(0)
    expect(settlementReference({ id: '2026-09', form: 'CA3' })).toBe('TVA-CA3-2026-09')
    expect(sameLines(lines, [...lines].reverse())).toBe(true)
  })

  it('leaves the VAT due in another member state (44579, one-stop shop) out of the settlement', () => {
    const lines = planSettlement({
      period: { id: '2026-09', form: 'CA3', label: 'septembre 2026' },
      periodNetByCode: new Map([
        ['445710', -20_000],
        ['445790', -5_000],
      ]),
      creditCarried: { cents: 0, code: '44567' },
      acomptes: null,
      dueEuros: 200,
      creditEuros: 0,
    })
    expect(lines).toEqual([
      { code: '445710', label: 'TVA collectée', debitCents: 20_000, creditCents: 0 },
      { code: '44551', label: 'TVA à décaisser', debitCents: 0, creditCents: 20_000 },
    ])
  })

  it('takes the chart’s own code for an account named by its root (445510 for 44551)', () => {
    expect(resolveRootCode('44551', ['445510', '44551000'])).toBe('445510')
    expect(resolveRootCode('44567', ['44567'])).toBe('44567')
    // The root padded with zeros is the general account of the root, before a detailed one (lib/accounting/root-account.ts)
    expect(resolveRootCode('658', ['6588', '65800'])).toBe('65800')
    expect(resolveRootCode('658', ['6588', '6581'])).toBe('6581')
    expect(resolveRootCode('758', [])).toBe('758')
  })
})

describe('intra-Community acquisitions and autoliquidation (CGI art. 283, 2; notice: lines B2, A3, 17)', () => {
  const goods = entry(
    [
      ['607000', 300_000, 0],
      ['445660', 60_000, 0],
      ['445200', 0, 60_000],
      ['401000', 0, 300_000],
    ],
    { journalCode: 'AC' },
  )
  const services = entry(
    [
      ['622600', 50_000, 0],
      ['445660', 10_000, 0],
      ['445200', 0, 10_000],
      ['401000', 0, 50_000],
    ],
    { journalCode: 'AC' },
  )
  const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries([goods, services]), creditCarriedCents: 0 })

  it('declares goods on B2 and services of a supplier not established in France on A3, both taxed on line 08', () => {
    expect(line(ca3, 'B2')).toMatchObject({ box: '0031', base: 3_000 })
    expect(line(ca3, 'A3')).toMatchObject({ box: '0044', base: 500 })
    expect(line(ca3, '08')).toMatchObject({ base: 3_500, amount: 700 })
    expect(line(ca3, '17')).toMatchObject({ box: '0035', amount: 600 })
  })

  it('deducts the self-assessed VAT on line 20: nothing to pay', () => {
    expect(line(ca3, '20').amount).toBe(700)
    expect(ca3.result).toMatchObject({ kind: 'nil', dueEuros: 0, creditEuros: 0 })
  })

  it('puts the services on line AC of the CA12 and the goods on the rate lines', () => {
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries([goods, services]), creditCarriedCents: 0 })
    expect(line(ca12, 'AC')).toMatchObject({ box: '0044', base: 500, amount: 100 })
    expect(line(ca12, '5A')).toMatchObject({ base: 3_000, amount: 600 })
  })
})

// R3 QUAL-20, checked on the 2026 notices: CA3 line A3 holds the services of
// any supplier not established in France (CGI art. 259, 1° and 283-2), inside
// or outside the EU; B2 and line 17 the intra-Community acquisitions of
// goods; B4 the purchases of art. 283-1, second paragraph. The CA12 has no
// acquisition line (rate lines), AB for art. 283-1 and AC for art. 283-2.
describe('services from outside the EU and purchases of art. 283-1 (notices 3310-CA3-SD and 3517-S-SD 2026: A3, B2, B4, 17, AB, AC)', () => {
  // A US software (Notion) self-assessed by the rules library or simple mode: 6511 / 44566 / 4452
  const usSoftware = entry(
    [
      ['651100', 1_000, 0],
      ['445660', 200, 0],
      ['445200', 0, 200],
      ['512000', 0, 1_000],
    ],
    { journalCode: 'BQ' },
  )
  // Goods located in France bought from a supplier not established there (art. 283-1): subaccount 44528
  const art2831 = entry(
    [
      ['607000', 100_000, 0],
      ['445660', 20_000, 0],
      ['445280', 0, 20_000],
      ['401000', 0, 100_000],
    ],
    { journalCode: 'AC' },
  )
  const euGoods = entry(
    [
      ['607000', 50_000, 0],
      ['445660', 10_000, 0],
      ['445200', 0, 10_000],
      ['401000', 0, 50_000],
    ],
    { journalCode: 'AC' },
  )
  const movements = classifyEntries([usSoftware, art2831, euGoods])
  const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 0 })

  it('declares a US service on A3, art. 283-1 purchases on B4 and only intra-Community goods on B2 and line 17', () => {
    expect(line(ca3, 'A3')).toMatchObject({ box: '0044', base: 10 })
    expect(line(ca3, 'B4')).toMatchObject({ box: '0040', base: 1_000, status: 'computed' })
    expect(line(ca3, 'B2')).toMatchObject({ box: '0031', base: 500 })
    expect(line(ca3, '17')).toMatchObject({ box: '0035', amount: 100 })
    // All taxed on line 08 and deducted on line 20: nothing to pay
    expect(line(ca3, '08')).toMatchObject({ base: 1_510, amount: 302 })
    expect(line(ca3, '20').amount).toBe(302)
    expect(ca3.result.kind).toBe('nil')
  })

  it('puts art. 283-1 purchases on line AB of the CA12, services on AC, goods on the rate lines', () => {
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements, creditCarriedCents: 0 })
    expect(line(ca12, 'AB')).toMatchObject({ box: '0040', base: 1_000, amount: 200 })
    expect(line(ca12, 'AC')).toMatchObject({ box: '0044', base: 10, amount: 2 })
    expect(line(ca12, '5A')).toMatchObject({ base: 500, amount: 100 })
    expect(line(ca12, '16').amount).toBe(302)
  })
})

describe('French operation whose buyer is liable (CGI art. 283, 2 sexies and following; subaccount 44526; GAPS 45)', () => {
  // Subcontracted building work of 1 000,00: VAT of 200,00 due on 44526 and deducted in the same entry
  const subcontracting = entry(
    [
      ['604000', 100_000, 0],
      ['445660', 20_000, 0],
      ['445260', 0, 20_000],
      ['401000', 0, 100_000],
    ],
    { journalCode: 'AC' },
  )
  const movements = classifyEntries([subcontracting])

  it('declares its base on line A2 of the CA3, not with the purchases from abroad', () => {
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 0 })
    expect(line(ca3, 'A2')).toMatchObject({ base: 1_000, status: 'computed' })
    expect(line(ca3, 'A3').base).toBe(0)
    expect(line(ca3, 'B2').base).toBe(0)
    expect(line(ca3, 'B4').base).toBe(0)
    expect(movements.autoliquidationDomestic).toEqual([{ rateBp: 2000, baseCents: 100_000, vatCents: 20_000 }])
    expect(movements.unidentified).toEqual([])
  })
})

describe('self-assessed VAT on the sub-accounts of 4457 (PCG art. 1214-44; GAPS 121 of kledg-law)', () => {
  const purchaseOn = (account: string, base: [string, number]) =>
    entry(
      [
        [base[0], base[1], 0],
        ['445660', base[1] / 5, 0],
        [account, 0, base[1] / 5],
        ['401000', 0, base[1]],
      ],
      { journalCode: 'AC' },
    )
  // A US software bought on 6064 (a class 60 account): on 44572 a service, never an acquisition of goods
  const usSoftware = purchaseOn('445720', ['606400', 100_000])
  const subcontracting = purchaseOn('445730', ['604000', 50_000])
  const art2831 = purchaseOn('445760', ['607000', 20_000])
  const movements = classifyEntries([usSoftware, subcontracting, art2831])
  const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 0 })

  it('reads them as the former 4452 sub-accounts, never as collected VAT', () => {
    expect(line(ca3, 'A3')).toMatchObject({ base: 1_000 })
    expect(line(ca3, 'B2').base).toBe(0)
    expect(line(ca3, '17').amount).toBe(0)
    expect(line(ca3, 'A2')).toMatchObject({ base: 500, status: 'computed' })
    expect(line(ca3, 'B4')).toMatchObject({ base: 200, status: 'computed' })
    expect(line(ca3, 'A1').base).toBe(0)
    expect(movements.groups.collected).toBe(0)
    expect(movements.groups.autoliquidation).toBe(34_000)
    expect(movements.unhandled).toEqual([])
    expect(ca3.result.kind).toBe('nil')
  })

  it('reads an import on 44575 like one on 44527', () => {
    const imported = entry([['607000', 100_000, 0], ['445660', 20_000, 0], ['445750', 0, 20_000], ['401000', 0, 100_000]], { journalCode: 'AC' })
    expect(classifyEntries([imported]).autoliquidationImports).toEqual([{ rateBp: 2000, baseCents: 100_000, vatCents: 20_000 }])
  })
})

describe('credit carried forward (line 22 repeats line 27 of the previous return; 44567)', () => {
  const entries = [sale(100_000, 20_000), purchase(400_000, 80_000)]
  const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries(entries), creditCarriedCents: 150_000 })

  it('adds the credit to the deductible VAT and carries the new credit on lines 25 and 27', () => {
    expect(line(ca3, '22')).toMatchObject({ box: '8001', amount: 1_500 })
    expect(line(ca3, '23').amount).toBe(2_300)
    expect(line(ca3, '25')).toMatchObject({ box: '0705', amount: 2_100 })
    expect(line(ca3, '27')).toMatchObject({ box: '8003', amount: 2_100 })
    expect(line(ca3, 'TD').amount).toBe(0)
    expect(ca3.result).toMatchObject({ kind: 'credit', dueEuros: 0, creditEuros: 2_100, refundEuros: 0, booksNetCents: -210_000 })
  })

  it('settles into 44567: the old credit used, the new credit carried', () => {
    const lines = planSettlement({
      period: { id: '2026-09', form: 'CA3', label: 'septembre 2026' },
      periodNetByCode: new Map([
        ['445710', -20_000],
        ['445660', 80_000],
      ]),
      creditCarried: { cents: 150_000, code: '445670' },
      acomptes: null,
      dueEuros: 0,
      creditEuros: 2_100,
    })
    expect(lines).toEqual([
      { code: '445660', label: 'TVA sur autres biens et services', debitCents: 0, creditCents: 80_000 },
      { code: '445710', label: 'TVA collectée', debitCents: 20_000, creditCents: 0 },
      // The credit used (1 500 €) and the credit carried (2 100 €) net on 44567
      { code: '445670', label: 'Crédit de TVA à reporter', debitCents: 60_000, creditCents: 0 },
    ])
  })
})

describe('refund of the credit requested on form 3519 (notice 3310-NOT-CA3-SD n° 50449#29: line 27 = line 25 - line 26; PCG 44583; BOI-TVA-DED-50-20-10 § 80)', () => {
  const entries = [sale(100_000, 20_000), purchase(400_000, 80_000)]
  const movements = classifyEntries(entries)

  it('moves the refund requested to line 26 and carries only the rest on line 27', () => {
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 150_000, refundRequestedCents: 80_000 })
    expect(line(ca3, '25').amount).toBe(2_100)
    expect(line(ca3, '26')).toMatchObject({ box: '8002', amount: 800, status: 'computed' })
    expect(line(ca3, '27')).toMatchObject({ box: '8003', amount: 1_300 })
    expect(ca3.result).toMatchObject({ kind: 'credit', dueEuros: 0, creditEuros: 1_300, refundEuros: 800, booksNetCents: -210_000 })
  })

  it('leaves line 26 to fill by hand without a refund, and never refunds more than line 25', () => {
    const none = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 0 })
    expect(line(none, '26')).toMatchObject({ status: 'manual', amount: 0 })
    expect(none.result).toMatchObject({ creditEuros: 600, refundEuros: 0 })
    const over = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 0, refundRequestedCents: 1_000_000 })
    expect(line(over, '26').amount).toBe(600)
    expect(line(over, '27').amount).toBe(0)
    expect(over.result).toMatchObject({ kind: 'credit', creditEuros: 0, refundEuros: 600 })
  })

  it('has no refund line on a return with VAT due', () => {
    const due = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries([sale(100_000, 20_000)]), creditCarriedCents: 0, refundRequestedCents: 10_000 })
    expect(due.result).toMatchObject({ kind: 'due', dueEuros: 200, refundEuros: 0 })
  })

  const settle = (refundEuros: number, creditEuros: number) =>
    planSettlement({
      period: { id: '2026-09', form: 'CA3', label: 'septembre 2026' },
      periodNetByCode: new Map([
        ['445710', -20_000],
        ['445660', 80_000],
      ]),
      creditCarried: { cents: 0, code: '445670' },
      acomptes: null,
      dueEuros: 0,
      creditEuros,
      refundEuros,
    })

  it('books a partial refund on 44583 and the rest of the credit on 44567', () => {
    expect(settle(400, 200)).toEqual([
      { code: '445660', label: 'TVA sur autres biens et services', debitCents: 0, creditCents: 80_000 },
      { code: '445710', label: 'TVA collectée', debitCents: 20_000, creditCents: 0 },
      { code: '445670', label: 'Crédit de TVA à reporter', debitCents: 20_000, creditCents: 0 },
      { code: '44583', label: "Remboursement de taxes sur le chiffre d'affaires demandé", debitCents: 40_000, creditCents: 0 },
    ])
  })

  it('books the whole credit on 44583 when all of it is refunded', () => {
    const lines = settle(600, 0)
    expect(lines.find((l) => l.code === '445670')).toBeUndefined()
    expect(lines.find((l) => l.code === '44583')).toMatchObject({ debitCents: 60_000, creditCents: 0 })
    expect(lines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)).toBe(0)
  })

  it('takes the chart’s own code for 44583', () => {
    expect(resolveRootCode('44583', ['445830', '4458'])).toBe('445830')
  })

  it('never reports 44583 as a VAT account the return does not read: the refund received clears it', () => {
    const received = entry([['512000', 60_000, 0], ['445830', 0, 60_000]], { journalCode: 'BQ' })
    expect(classifyEntries([received]).unhandled).toEqual([])
  })
})

describe('regularisations (notice: never a negative amount; B5 and 21 for sales credit notes, 15 for supplier credit notes)', () => {
  const creditNote = entry([
    ['706000', 50_000, 0],
    ['445710', 10_000, 0],
    ['411000', 0, 60_000],
  ])
  const supplierCreditNote = entry(
    [
      ['401000', 12_000, 0],
      ['6064', 0, 10_000],
      ['445660', 0, 2_000],
    ],
    { journalCode: 'AC' },
  )
  const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries([sale(200_000, 40_000), creditNote, supplierCreditNote]), creditCarriedCents: 0 })

  it('keeps the sales of the period on 08 and moves the credit note to B5 and 21', () => {
    expect(line(ca3, '08')).toMatchObject({ base: 2_000, amount: 400 })
    expect(line(ca3, 'B5')).toMatchObject({ box: '0036', base: 500 })
    expect(line(ca3, '21')).toMatchObject({ box: '0059', amount: 100 })
  })

  it('pays back the VAT of a supplier credit note on line 15', () => {
    expect(line(ca3, '15')).toMatchObject({ box: '0600', amount: 20 })
    expect(line(ca3, '16').amount).toBe(420)
    expect(ca3.result.dueEuros).toBe(320)
  })
})

describe('what Kledg leaves out or reports', () => {
  it('skips opening, closing and settlement entries, and reads sales without VAT as non-taxed (E2)', () => {
    const opening = entry([['445710', 0, 99_999], ['890000', 99_999, 0]], { journalCode: 'AN' })
    const settlement = entry([['445710', 50_000, 0], ['445510', 0, 50_000]], { journalCode: 'OD' })
    const export_ = entry([['411000', 300_000, 0], ['707000', 0, 300_000]])
    expect(isSettlementEntry(settlement)).toBe(true)
    const m = classifyEntries([opening, settlement, export_])
    expect(m.entries).toBe(1)
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: m, creditCarriedCents: 0 })
    expect(line(ca3, 'E2')).toMatchObject({ box: '0033', base: 3_000 })
    expect(line(ca3, '16').amount).toBe(0)
  })

  it('keeps VAT whose rate it cannot read in the total and asks to split it', () => {
    const mixed = entry([
      ['411000', 13_055, 0],
      ['706000', 0, 6_000],
      ['707000', 0, 5_000],
      ['445710', 0, 2_055],
    ])
    const m = classifyEntries([mixed])
    expect(m.unidentified).toEqual([{ id: mixed.id, number: mixed.number, date: '2026-09-15', vatCents: 2_055, baseCents: 11_000, kind: 'collected' }])
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: m, creditCarriedCents: 0 })
    expect(line(ca3, '?')).toMatchObject({ status: 'manual', base: 110, amount: 21 })
    expect(line(ca3, '16').amount).toBe(21)
  })

  it('reports VAT accounts the return does not read (taxes assimilées 44578)', () => {
    const m = classifyEntries([entry([['411000', 1_000, 0], ['445780', 0, 1_000]])])
    expect(m.unhandled).toEqual([{ code: '445780', netCents: -1_000, entries: 1 }])
  })

  it('declares VAT on receipts when the payment moves it from 44574 to 44571 (CGI art. 269, 2, c)', () => {
    const invoice: VatInvoiceSource = {
      lines: [
        { rateBp: 2000, baseCents: 100_000, nature: 'SERVICES' },
        { rateBp: 1000, baseCents: 50_000, nature: 'SERVICES' },
      ],
      breakdown: [
        { rateBp: 2000, baseCents: 100_000, vatCents: 20_000 },
        { rateBp: 1000, baseCents: 50_000, vatCents: 5_000 },
      ],
    }
    const posted = entry([['411000', 175_000, 0], ['706000', 0, 150_000], ['445740', 0, 25_000]], { invoice, date: '2026-08-20' })
    const transfer = entry([['445740', 12_500, 0], ['445710', 0, 12_500]], { journalCode: 'OD', vatTransferOf: [invoice] })
    const m = classifyEntries([posted, transfer])
    expect(m.pendingCollectedCents).toBe(12_500)
    expect(m.nonTaxedSalesCents).toBe(0)
    expect(m.collected).toEqual([
      { rateBp: 2000, baseCents: 50_000, vatCents: 10_000 },
      { rateBp: 1000, baseCents: 25_000, vatCents: 2_500 },
    ])
  })
})

describe('CA12 with acomptes and the annual regularisation (notice 3517-S-SD, lines 28 to 35 and 57; BOI-TVA-DECLA-20-20-30-10)', () => {
  const year = [
    sale(10_000_000, 2_000_000), // 100 000 € at 20 %
    purchase(4_000_000, 800_000),
    entry([['445810', 300_000, 0], ['512000', 0, 300_000]], { journalCode: 'BQ', date: '2026-07-21' }), // acompte de juillet
    entry([['445810', 200_000, 0], ['512000', 0, 200_000]], { journalCode: 'BQ', date: '2026-12-21' }), // acompte de décembre
  ]
  const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries(year), creditCarriedCents: 0, periodEnd: '2025-12-31' })

  it('deducts the acomptes paid from the VAT of the year: balance due on line 33', () => {
    expect(line(ca12, '5A')).toMatchObject({ box: '0207', base: 100_000, amount: 20_000 })
    expect(line(ca12, '16').amount).toBe(20_000)
    expect(line(ca12, '20')).toMatchObject({ box: '0702', amount: 8_000 })
    expect(line(ca12, '28')).toMatchObject({ box: '8900', amount: 12_000 })
    expect(line(ca12, '30')).toMatchObject({ box: '0018', amount: 5_000 })
    expect(line(ca12, '33').amount).toBe(7_000)
    expect(line(ca12, '34').amount).toBe(0)
    expect(ca12.result).toMatchObject({ kind: 'due', dueEuros: 7_000, creditEuros: 0, booksNetCents: 700_000 })
  })

  it('ticks line 58 for the July and December acomptes line 30 deducts, with their year (ca12InstalmentsDeducted)', () => {
    expect(ca12.acomptes?.line58).toEqual({ julyYear: 2026, decemberYear: 2026, consistent: true })
    expect(line(ca12, '30').hint).toMatch(/Ligne 58\u00a0: cochez juillet 2026 et décembre 2026/)
    // A December acompte paid in January is the one of the year before; no acompte paid, no box
    const late = classifyEntries([entry([['445810', 200_000, 0], ['512000', 0, 200_000]], { journalCode: 'BQ', date: '2026-01-10' })])
    expect(computeVatReturn({ form: 'CA12', rates: RATES, movements: late, creditCarriedCents: 0, periodEnd: '2026-12-31' }).acomptes?.line58).toEqual({ julyYear: null, decemberYear: 2025, consistent: true })
    const none = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries([sale(10_000_000, 2_000_000)]), creditCarriedCents: 0, periodEnd: '2026-12-31' })
    expect(none.acomptes?.line58).toEqual({ julyYear: null, decemberYear: null, consistent: true })
    expect(line(none, '30').hint).not.toMatch(/Ligne 58/)
  })

  it('gives next year acomptes from line 57: 55 % in July, 40 % in December', () => {
    expect(line(ca12, '57').amount).toBe(12_000)
    expect(ca12.acomptes).toMatchObject({
      paidCents: 500_000,
      nextBaseEuros: 12_000,
      nextDue: true,
      regimeEnds: false,
      nextJulyEuros: 6_600,
      nextDecemberEuros: 4_800,
      nextInstalments: [
        { month: 7, monthName: 'juillet', percent: 55, euros: 6_600 },
        { month: 12, monthName: 'décembre', percent: 40, euros: 4_800 },
      ],
      ruleUnknown: false,
      exemptionThresholdEuros: 1_000,
    })
  })

  it('gives the four acomptes of the text before 2015: a quarter in April, July and October, a fifth in December (CGI art. 287, 3, 2011 version)', () => {
    const before = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries(year), creditCarriedCents: 0, periodEnd: '2013-12-31' })
    expect(before.acomptes?.nextInstalments.map((i) => [i.month, i.percent, i.euros])).toEqual([
      [4, 25, 3_000],
      [7, 25, 3_000],
      [10, 25, 3_000],
      [12, 20, 2_400],
    ])
    expect(before.acomptes).toMatchObject({ nextJulyEuros: 3_000, nextDecemberEuros: 2_400 })
  })

  it('says when @kledg/law holds no version of art. 287 for the next year: no acompte computed, to compute by hand', () => {
    const old = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries(year), creditCarriedCents: 0, periodEnd: '2008-12-31' })
    expect(old.acomptes).toMatchObject({ nextDue: false, ruleUnknown: true, nextJulyEuros: 0, nextInstalments: [] })
    expect(line(old, '57').hint).toMatch(/Kledg ne connaît pas la règle des acomptes/)
  })

  it('announces no acompte after the last CA12, of 2026 (loi n° 2025-127, art. 38, #142)', () => {
    const movements = classifyEntries(year)
    const last = computeVatReturn({ form: 'CA12', rates: RATES, movements, creditCarriedCents: 0, periodEnd: '2026-12-31' })
    expect(line(last, '57').amount).toBe(12_000)
    expect(last.acomptes).toMatchObject({ nextBaseEuros: 12_000, nextDue: false, regimeEnds: true, nextJulyEuros: 0, nextDecemberEuros: 0 })
    expect(computeVatReturn({ form: 'CA12', rates: RATES, movements, creditCarriedCents: 0, periodEnd: '2025-12-31' }).acomptes).toMatchObject({ nextDue: true, regimeEnds: false, nextJulyEuros: 6_600 })
  })

  it('turns acomptes above the VAT of the year into an overpayment (34) and a surplus (35)', () => {
    const over = computeVatReturn({
      form: 'CA12',
      rates: RATES,
      movements: classifyEntries([sale(1_000_000, 200_000), entry([['445810', 500_000, 0], ['512000', 0, 500_000]], { journalCode: 'BQ' })]),
      creditCarriedCents: 0,
      periodEnd: '2025-12-31',
    })
    expect(line(over, '28').amount).toBe(2_000)
    expect(line(over, '33').amount).toBe(0)
    expect(line(over, '34').amount).toBe(3_000)
    expect(line(over, '35')).toMatchObject({ box: '0020', amount: 3_000 })
    expect(over.result).toMatchObject({ kind: 'credit', creditEuros: 3_000 })
    expect(over.acomptes).toMatchObject({ nextBaseEuros: 2_000, nextDue: true })
    // Line 57 under 1 000 €: no acompte the next year
    const small = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries([sale(400_000, 80_000)]), creditCarriedCents: 0, periodEnd: '2025-12-31' })
    expect(small.acomptes).toMatchObject({ nextBaseEuros: 800, nextDue: false, nextJulyEuros: 0, nextDecemberEuros: 0 })
  })

  it('carries the previous credit on line 24 and settles the acomptes from 44581', () => {
    const withCredit = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries(year), creditCarriedCents: 100_000 })
    expect(line(withCredit, '24')).toMatchObject({ box: '0058', amount: 1_000 })
    expect(withCredit.result.dueEuros).toBe(6_000)
    const lines = planSettlement({
      period: { id: '2026', form: 'CA12', label: 'année 2026' },
      periodNetByCode: new Map([
        ['445710', -2_000_000],
        ['445660', 800_000],
        ['445810', 500_000],
        ['512000', -500_000],
      ]),
      creditCarried: { cents: 100_000, code: '44567' },
      acomptes: { cents: 500_000, code: '445810' },
      dueEuros: 6_000,
      creditEuros: 0,
    })
    expect(lines).toEqual([
      { code: '445660', label: 'TVA sur autres biens et services', debitCents: 0, creditCents: 800_000 },
      { code: '445710', label: 'TVA collectée', debitCents: 2_000_000, creditCents: 0 },
      { code: '44567', label: 'Crédit de TVA à reporter', debitCents: 0, creditCents: 100_000 },
      { code: '445810', label: "Acomptes - Régime simplifié d'imposition", debitCents: 0, creditCents: 500_000 },
      { code: '44551', label: 'TVA à décaisser', debitCents: 0, creditCents: 600_000 },
    ])
  })
})

describe('rounding to the euro (notices: 0,50 € and more count for one)', () => {
  it('rounds half up', () => {
    expect([roundEuros(0), roundEuros(49), roundEuros(50), roundEuros(149), roundEuros(150), roundEuros(-150)]).toEqual([0, 0, 1, 1, 2, -2])
  })

  it('adds the rounded lines for the totals, as the form does', () => {
    // 20 % on 100,40 € = 20,08 €, 10 % on 100,40 € = 10,04 €: 20 + 10 = 30, the books 30,12 €
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries([sale(10_040, 2_008), sale(10_040, 1_004)]), creditCarriedCents: 0 })
    expect(line(ca3, '16').amount).toBe(30)
    expect(ca3.result).toMatchObject({ dueEuros: 30, booksNetCents: 3_012 })
  })
})

// #143: imports self-assessed on 44527 (CGI art. 1695). Notice
// 3310-CA3-SD 2026: A4 (box 0056) the base, I1 to I6 (0210 to 0215) the tax
// by rate, 24 (0710) the VAT deducted on imports. The CA12 has none (a
// company that imports files under the réel normal).
describe('imports (CA3 A4, I1 to I6, 24)', () => {
  // Goods imported from outside the EU, 10 000 € at 20 %, VAT self-assessed and deducted
  const imported = entry([['607000', 1_000_000, 0], ['445660', 200_000, 0], ['445270', 0, 200_000], ['401000', 0, 1_000_000]])

  it('declares the base on A4, the tax on I1 and the deduction on line 24 and 20', () => {
    const m = classifyEntries([sale(2_000_000, 400_000), imported])
    expect(m.autoliquidationImports).toEqual([{ rateBp: 2000, baseCents: 1_000_000, vatCents: 200_000 }])
    expect(m.unidentified).toEqual([])
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: m, creditCarriedCents: 0 })
    expect(line(ca3, 'A4')).toMatchObject({ box: '0056', base: 10_000 })
    expect(line(ca3, 'I1')).toMatchObject({ box: '0210', base: 10_000, amount: 2_000 })
    expect(line(ca3, 'B2').base).toBe(0)
    expect(line(ca3, 'A3').base).toBe(0)
    expect(line(ca3, '08')).toMatchObject({ base: 20_000, amount: 4_000 })
    expect(line(ca3, '16').amount).toBe(6_000)
    expect(line(ca3, '17').amount).toBe(0)
    expect(line(ca3, '20').amount).toBe(2_000)
    expect(line(ca3, '24')).toMatchObject({ box: '0710', amount: 2_000 })
    expect(ca3.result).toMatchObject({ kind: 'due', dueEuros: 4_000 })
  })

  it('declares an import without a base in the entry at the normal rate, on a base reconstituted from its VAT', () => {
    // The VAT of a customs declaration booked alone: 600 000 000,00 € of VAT, more than 2^31 cents
    const alone = entry([['445660', 60_000_000_000, 0], ['445750', 0, 60_000_000_000]])
    const m = classifyEntries([alone])
    expect(m.autoliquidationImports).toEqual([])
    expect(m.unidentified).toEqual([])
    expect(m.importsWithoutBase).toMatchObject([{ vatCents: 60_000_000_000, kind: 'autoliquidation' }])
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: m, creditCarriedCents: 0 })
    expect(line(ca3, 'A4').base).toBe(3_000_000_000)
    expect(line(ca3, 'I1')).toMatchObject({ base: 3_000_000_000, amount: 600_000_000 })
    expect(line(ca3, '24').amount).toBe(600_000_000)
    expect(ca3.lines.some((l) => l.code === '?')).toBe(false)
  })

  it('puts the imports of a CA12 on its rate lines (notice 3517-S, lines 5A to 13)', () => {
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries([imported]), creditCarriedCents: 0 })
    expect(line(ca12, '5A')).toMatchObject({ base: 10_000, amount: 2_000 })
    expect(ca12.lines.some((l) => l.code === '?')).toBe(false)
    expect(line(ca12, '16').amount).toBe(2_000)
    expect(line(ca12, '20').amount).toBe(2_000)
  })

  it('reads the imports of a company seated overseas at 8,5 % and 1,05 % on lines I3 and I6 (ca3RateLine, place import)', () => {
    const importRates = importInferableRates('overseas', RATES, '2026-09-30')
    expect(importRates).toEqual(expect.arrayContaining([850, 210, 105]))
    const at850 = entry([['607000', 4_000_000_000, 0], ['445660', 340_000_000, 0], ['445750', 0, 340_000_000], ['401000', 0, 4_000_000_000]])
    const at105 = entry([['607000', 100_000, 0], ['445660', 1_050, 0], ['445750', 0, 1_050], ['401000', 0, 100_000]])
    const m = classifyEntries([at850, at105, imported], { rates: inferableRates('overseas', RATES), importRates })
    expect(m.unidentified).toEqual([])
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: m, creditCarriedCents: 0 })
    expect(line(ca3, 'I3')).toMatchObject({ base: 40_000_000, amount: 3_400_000 })
    expect(line(ca3, 'I6')).toMatchObject({ base: 1_000, amount: 11 })
    expect(line(ca3, 'I1')).toMatchObject({ base: 10_000, amount: 2_000 })
    expect(line(ca3, 'A4').base).toBe(40_011_000)
    // In the order of the form
    const codes = ca3.lines.map((l) => l.code).filter((c) => c.startsWith('I'))
    expect(codes).toEqual(['I1', 'I2', 'I3', 'I4', 'I5', 'I6'])
    // A mainland company: no 8,5 % line, an import at that rate stays to split by hand
    const mainland = classifyEntries([at850])
    expect(mainland.unidentified).toHaveLength(1)
    expect(computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries([imported]), creditCarriedCents: 0 }).lines.some((l) => l.code === 'I3')).toBe(false)
  })
})

// #190: sales taxed in another member state through the one-stop shop
// (CGI art. 258 A, 259 D and 298 sexdecies G). Their VAT, on 44579, is
// declared on the OSS return; the CA3 lists their base: distance sales of
// goods on E3 (box 0047), services with the other non-taxable operations on
// E2 (notice 3310-CA3-SD 2026); the CA12 on 3A (box 0047) and 03.
describe('sales taxed in another member state (one-stop shop): E3, E2, 3A and 03, VAT outside the return', () => {
  const invoiceOf = (lines: Array<[number, 'GOODS' | 'SERVICES']>): VatInvoiceSource => ({
    lines: lines.map(([baseCents, nature]) => ({ rateBp: nature === 'GOODS' ? 700 : 1900, baseCents, nature })),
    breakdown: [],
  })
  // A German customer: 1 000 € of software (706) and 200 € of books (707), German VAT 19 % and 7 %
  const ossSale = entry(
    [
      ['411000', 140_400, 0],
      ['706000', 0, 100_000],
      ['707000', 0, 20_000],
      ['445790', 0, 19_000 + 1_400],
    ],
    { invoice: invoiceOf([[100_000, 'SERVICES'], [20_000, 'GOODS']]) },
  )
  // A book sold by distance to Italy, 50 € refunded by a credit note (Italian VAT 4 %)
  const credit = entry([
    ['707000', 5_000, 0],
    ['445790', 200, 0],
    ['411000', 0, 5_200],
  ])
  const french = sale(10_000, 2_000)
  const movements = classifyEntries([ossSale, credit, french])

  it('keeps 44579 out of the VAT collected and lists it as declared on the OSS return', () => {
    expect(movements.groups.collected).toBe(2_000)
    expect(movements.ossVatCents).toBe(20_400 - 200)
    expect(movements.unhandled).toEqual([])
    expect(movements.unidentified).toEqual([])
  })

  it('splits the sales by the invoice lines, a credit note by account', () => {
    expect(movements.ossServicesSalesCents).toBe(100_000)
    expect(movements.ossGoodsSalesCents).toBe(20_000 - 5_000)
    expect(movements.nonTaxedSalesCents).toBe(0)
  })

  it('declares the goods on E3 (0047) and the services on E2 of the CA3, the French sale alone on line 08', () => {
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 0 })
    expect(line(ca3, 'E3')).toMatchObject({ box: '0047', base: 150 })
    expect(line(ca3, 'E2')).toMatchObject({ box: '0033', base: 1_000 })
    expect(line(ca3, '08')).toMatchObject({ base: 100, amount: 20 })
    expect(ca3.result).toMatchObject({ kind: 'due', dueEuros: 20 })
  })

  it('declares them on 3A (0047) and 03 of the CA12', () => {
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements, creditCarriedCents: 0 })
    expect(line(ca12, '3A')).toMatchObject({ box: '0047', base: 150 })
    expect(line(ca12, '03')).toMatchObject({ box: '0033', base: 1_000 })
  })
})

describe('CA3, the whole of cadres A and B as the form adds them (3310-CA3-SD 2026, totals by Ca3_2026_cadre_b.decompteTva)', () => {
  const amount = (c: VatReturnComputation, code: string) => line(c, code).amount ?? 0
  const cases: Array<{ name: string; entries: VatEntry[]; creditCarriedCents?: number; refundRequestedCents?: number; periodEnd: string; adjustments?: VatReturnAdjustments; expected: number[] }> = [
    { name: 'VAT due with an excise credit, excise due and taxes assimilées', entries: [sale(500_000, 100_000), purchase(100_000, 20_000)], periodEnd: '2026-09-30', adjustments: { exciseCreditCents: 30_000, exciseDueCents: 5_049, assimilatedTaxesCents: 7_050 }, expected: [1000, 200, 0, 800, 0, 0, 0, 300, 500, 71, 50, 0, 621] },
    { name: 'an excise credit above the VAT due stops at line TD', entries: [sale(500_000, 100_000), purchase(100_000, 20_000)], periodEnd: '2026-09-30', adjustments: { exciseCreditCents: 9_930_000 }, expected: [1000, 200, 0, 800, 0, 0, 0, 800, 0, 0, 0, 0, 0] },
    { name: 'a credit with taxes assimilées still to pay', entries: [sale(50_000, 10_000), purchase(1_000_000, 200_000)], periodEnd: '2026-09-30', adjustments: { assimilatedTaxesCents: 7_000, exciseDueCents: 1_250 }, expected: [100, 2000, 1900, 0, 0, 0, 1900, 0, 0, 70, 13, 0, 83] },
    { name: 'a refund on a credit, interim period', entries: [sale(50_000, 10_000), purchase(1_000_000, 200_000)], periodEnd: '2026-09-30', refundRequestedCents: 100_000, expected: [100, 2000, 1900, 0, 1000, 0, 900, 0, 0, 0, 0, 0, 0] },
    { name: 'a refund on the December return', entries: [sale(50_000, 10_000), purchase(250_000, 50_000)], periodEnd: '2026-12-31', refundRequestedCents: 30_000, expected: [100, 500, 400, 0, 300, 0, 100, 0, 0, 0, 0, 0, 0] },
    { name: 'a group member with a credit', entries: [sale(50_000, 10_000), purchase(1_000_000, 200_000)], periodEnd: '2026-09-30', refundRequestedCents: 100_000, adjustments: { groupMember: true, assimilatedTaxesCents: 7_000 }, expected: [100, 2000, 1900, 0, 0, 1900, 0, 0, 0, 70, 0, 70, 0] },
    { name: 'a group member with VAT due', entries: [sale(500_000, 100_000), purchase(100_000, 20_000)], periodEnd: '2026-09-30', adjustments: { groupMember: true, exciseDueCents: 5_000, assimilatedTaxesCents: 7_000 }, expected: [1000, 200, 0, 800, 0, 0, 0, 0, 800, 70, 50, 920, 0] },
    { name: 'amounts above 2^31 cents', entries: [sale(15_000_000_000, 3_000_000_000), purchase(1_000_000_000, 200_000_000)], creditCarriedCents: 2 ** 31 + 149, periodEnd: '2026-09-30', adjustments: { exciseCreditCents: 2 ** 31 + 50, assimilatedTaxesCents: 2 ** 32 }, expected: [30_000_000, 23_474_838, 0, 6_525_162, 0, 0, 0, 6_525_162, 0, 42_949_673, 0, 0, 42_949_673] },
  ]

  it.each(cases)('prints the totals of the form: $name', ({ entries, creditCarriedCents = 0, refundRequestedCents, periodEnd, adjustments, expected }) => {
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries(entries), creditCarriedCents, refundRequestedCents, periodEnd, adjustments })
    // Lines 16, 23, 25, TD, 26, AA, 27, X5, 28, 29, Z5, AB, 32 in whole euros
    expect(['16', '23', '25', 'TD', '26', 'AA', '27', 'X5', '28', '29', 'Z5', 'AB', '32'].map((code) => amount(ca3, code))).toEqual(expected)
  })

  it('adds the lines as rounded on the form, not the cents of the books (line 16 = 08 + 9B rounded)', () => {
    // 0,50 € of VAT at 20 % and 0,50 € at 10 %: each line counts 1 €, line 16 is 2 € though the books hold 1,00 €
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries([sale(250, 50), sale(500, 50)]), creditCarriedCents: 0, periodEnd: '2026-09-30' })
    expect(line(ca3, '08').amount).toBe(1)
    expect(line(ca3, '9B').amount).toBe(1)
    expect(line(ca3, '16')).toMatchObject({ amount: 2, amountCents: 100 })
    expect(line(ca3, '32').amount).toBe(2)
    expect(ca3.result).toMatchObject({ kind: 'due', dueEuros: 2, vatDueEuros: 2, booksNetCents: 100 })
  })

  it('imputes the excise credit on line 28 and adds lines 29 and Z5 to line 32 (gap: line 28 was always TD)', () => {
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries(cases[0].entries), creditCarriedCents: 0, adjustments: cases[0].adjustments })
    expect(line(ca3, 'TD').amount).toBe(800)
    expect(line(ca3, 'X5')).toMatchObject({ box: '8103', amount: 300, status: 'computed' })
    expect(line(ca3, '28')).toMatchObject({ box: '8901', amount: 500 })
    expect(line(ca3, '29')).toMatchObject({ box: '9979', amount: 71 })
    expect(line(ca3, 'Z5')).toMatchObject({ box: '8123', amount: 50 })
    expect(line(ca3, '32')).toMatchObject({ box: '9992', amount: 621 })
    expect(ca3.result).toMatchObject({ kind: 'due', dueEuros: 500 })
  })

  it('leaves X5, 29, Z5, AA and AB to fill by hand when nothing is given, and the totals without them', () => {
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries(cases[0].entries), creditCarriedCents: 0 })
    for (const code of ['X5', '29', 'Z5', 'AA', 'AB']) expect(line(ca3, code)).toMatchObject({ status: 'manual', amount: 0 })
    expect(line(ca3, '28').amount).toBe(800)
    expect(line(ca3, '32').amount).toBe(800)
  })

  it('lists every line of cadre A with the code printed on the form, in its order', () => {
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries([sale(100_000, 20_000)]), creditCarriedCents: 0 })
    const taxed = ['A1', 'A2', 'A3', 'A4', 'A5', 'B1', 'B2', 'B3', 'B4', 'B5']
    const untaxed = ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9']
    expect(ca3.lines.slice(0, 25).map((l) => l.code)).toEqual([...taxed, ...untaxed])
    expect(Object.fromEntries(ca3.lines.slice(0, 25).map((l) => [l.code, l.box]))).toEqual({
      A1: '0979', A2: '0981', A3: '0044', A4: '0056', A5: '0051', B1: '0048', B2: '0031', B3: '0030', B4: '0040', B5: '0036',
      E1: '0032', E2: '0033', E3: '0047', E4: '0052', E5: '0053', E6: '0054', F1: '0055', F2: '0034', F3: '0029', F4: '0049', F5: '0050', F6: '0037', F7: '0043', F8: '0039', F9: '0061',
    })
    for (const code of ['A5', 'B1', 'B3', 'E4', 'E5', 'E6', 'F1', 'F3', 'F4', 'F5', 'F6', 'F7', 'F9']) expect(line(ca3, code).status).toBe('manual')
    // The form adds nothing in cadre A: every base rounded to the euro
    expect(taxed.map((c) => line(ca3, c).base)).toEqual([1_000, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(CA3_LINES.F8.box).toBe('0039')
  })

  it('puts a taxed disposal of fixed assets on line A2, its VAT on the rate line, and credit notes of untaxed sales on F8', () => {
    const disposal = entry([['462000', 600_000, 0], ['757000', 0, 500_000], ['445710', 0, 100_000]], { journalCode: 'OD' })
    const old = entry([['462000', 120_000, 0], ['775000', 0, 100_000], ['445710', 0, 20_000]], { journalCode: 'OD' })
    const exportSale = entry([['411000', 300_000, 0], ['707000', 0, 300_000]])
    const exportCredit = entry([['707000', 40_050, 0], ['411000', 0, 40_050]])
    const movements = classifyEntries([sale(1_000_000, 200_000), disposal, old, exportSale, exportCredit])
    expect(movements.assetDisposals).toEqual([{ rateBp: 2000, baseCents: 600_000, vatCents: 120_000 }])
    expect(movements.nonTaxedCreditNotesCents).toBe(40_050)
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 0 })
    expect(line(ca3, 'A1').base).toBe(10_000)
    expect(line(ca3, 'A2')).toMatchObject({ box: '0981', base: 6_000, status: 'computed' })
    expect(line(ca3, '08')).toMatchObject({ base: 16_000, amount: 3_200 })
    expect(line(ca3, 'E2').base).toBe(3_000)
    expect(line(ca3, 'F8')).toMatchObject({ box: '0039', base: 401, status: 'computed' })
    // A sale and a disposal in one entry stay on A1: the split is not known
    const mixed = entry([['411000', 240_000, 0], ['706000', 0, 100_000], ['757000', 0, 100_000], ['445710', 0, 40_000]])
    expect(classifyEntries([mixed]).assetDisposals).toEqual([])
  })
})

describe('minimum of a refund request (CGI ann. II art. 242-0 C, LEGIARTI000030066036; notice 3310-NOT-CA3-SD, line 26): shown, not enforced', () => {
  const movements = classifyEntries([sale(100_000, 20_000), purchase(400_000, 80_000)]) // credit of 600 €

  it('reads 760 € for a month or a quarter, 150 € for December, the fourth quarter and the CA12, from @kledg/law', () => {
    expect(refundMinimumEuros('CA3', '2026-09-30')).toBe(760)
    expect(refundMinimumEuros('CA3', '2026-12-31')).toBe(150)
    expect(refundMinimumEuros('CA12', '2026-12-31')).toBe(150)
    expect(refundMinimumEuros('CA12', '2026-06-30')).toBe(150)
    expect(refundMinimumEuros('CA3', undefined)).toBeNull()
    const minimum = (asOf: string, demande: Cgian2_242_0_c.Demande, creditCents: number) => {
      const r = Cgian2_242_0_c.montantMinimal({ dateAppreciationIn: date(asOf), demandeIn: demande, membreDeGroupeIn: false, creditIn: money(creditCents) })
      return { minimumCents: cents(r.montantMinimal), admissible: r.recevable }
    }
    expect(minimum('2026-09-30', Cgian2_242_0_c.Demande.RegimeNormal(UNIT), 75_999)).toEqual({ minimumCents: 76_000, admissible: false })
    expect(minimum('2026-12-31', Cgian2_242_0_c.Demande.Annuelle(UNIT), 15_000)).toEqual({ minimumCents: 15_000, admissible: true })
    // The form 3519 prints the same thresholds
    const request = (depotIn: Demande3519_2017_demande.Depot) => Demande3519_2017_demande.demandeDeRemboursement({ depotIn, remboursementDemandeIn: money(60_000), creditIn: money(60_000) })
    const interim = request(Demande3519_2017_demande.Depot.EnCoursDAnnee(UNIT))
    const yearEnd = request(Demande3519_2017_demande.Depot.FinDAnnee(UNIT))
    expect([cents(interim.seuil) / 100, interim.recevable]).toEqual([760, false])
    expect([cents(yearEnd.seuil) / 100, yearEnd.recevable]).toEqual([150, true])
  })

  it('keeps a refund under 760 € on line 26 of a September CA3 and says it is under the minimum', () => {
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 0, refundRequestedCents: 60_000, periodEnd: '2026-09-30' })
    expect(line(ca3, '26').amount).toBe(600)
    expect(ca3.result).toMatchObject({ refundEuros: 600, creditEuros: 0, refundableEuros: 600, refundMinimumEuros: 760, refundUnderMinimum: true })
  })

  it('accepts the same refund on the December CA3 (150 €), and 760 € exactly on another month', () => {
    const december = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 0, refundRequestedCents: 60_000, periodEnd: '2026-12-31' })
    expect(december.result).toMatchObject({ refundEuros: 600, refundMinimumEuros: 150, refundUnderMinimum: false })
    const exact = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 16_000, refundRequestedCents: 76_000, periodEnd: '2026-09-30' })
    expect(exact.result).toMatchObject({ refundEuros: 760, refundUnderMinimum: false })
    const below = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 16_000, refundRequestedCents: 75_900, periodEnd: '2026-09-30' })
    expect(below.result).toMatchObject({ refundEuros: 759, creditEuros: 1, refundUnderMinimum: true })
  })

  it('says nothing without a refund, and tells the minimum on line 26', () => {
    const none = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 0, periodEnd: '2026-09-30' })
    expect(none.result).toMatchObject({ refundEuros: 0, refundUnderMinimum: false, refundMinimumEuros: 760 })
    expect(line(none, '26').hint).toContain('au moins 760\u00a0€ (CGI, annexe II, art. 242-0 C)')
  })
})

describe('CA12, cadres VI and VII as the form adds them (3517-S-SD 2026, totals by the cadres of Ca12_2026_*)', () => {
  const amount = (c: VatReturnComputation, code: string) => line(c, code).amount ?? 0
  const acompte = (cents: number) => entry([['445810', cents, 0], ['512000', 0, cents]], { journalCode: 'BQ' })
  const disposal = entry([['462000', 120_000, 0], ['757000', 0, 100_000], ['445710', 0, 20_000]], { journalCode: 'OD' })
  // A building made by the company for itself, 3 000,50: the asset by 72, the VAT of the livraison à soi-même collected and deducted
  const selfSupply = entry([['213100', 300_050, 0], ['722000', 0, 300_050], ['445620', 60_010, 0], ['445710', 0, 60_010]], { journalCode: 'OD' })
  const subcontracting = entry([['604000', 100_000, 0], ['445660', 20_000, 0], ['445260', 0, 20_000], ['401000', 0, 100_000]], { journalCode: 'AC' })
  const cases: Array<{ name: string; entries: VatEntry[]; creditCarriedCents?: number; refundRequestedCents?: number; adjustments?: VatReturnAdjustments; expected: number[] }> = [
    { name: 'a balance due with taxes assimilées and excise', entries: [sale(2_500_000, 500_000), disposal, purchase(500_000, 100_000), acompte(200_000)], adjustments: { assimilatedTaxesCents: 3_000, exciseCreditCents: 1_000, exciseDueCents: 549 }, expected: [5200, 5200, 1000, 1000, 4200, 0, 2000, 2200, 0, 0, 0, 0, 0, 10, 2190, 30, 5, 2225, 4000, 0, 0, 0, 0, 0] },
    { name: 'an excise credit above line 33', entries: [sale(2_500_000, 500_000), purchase(500_000, 100_000)], adjustments: { exciseCreditCents: 9_900_000, exciseDueCents: 1_234, assimilatedTaxesCents: 5_678 }, expected: [5000, 5000, 1000, 1000, 4000, 0, 0, 4000, 0, 0, 0, 0, 0, 4000, 0, 57, 12, 69, 4000, 0, 0, 0, 0, 0] },
    { name: 'a credit partly refunded', entries: [sale(250_000, 50_000), purchase(500_000, 100_000), entry([['2183', 1_500_000, 0], ['445620', 300_000, 0], ['404000', 0, 1_800_000]], { journalCode: 'AC' }), acompte(20_000)], refundRequestedCents: 100_000, expected: [500, 500, 1000, 4000, 0, 3500, 200, 0, 200, 3700, 3700, 1000, 2700, 0, 0, 0, 0, 0, 0, 3500, 200, 3700, 1000, 2700] },
    { name: 'an overpayment of acomptes', entries: [sale(2_500_000, 500_000), purchase(500_000, 100_000), acompte(900_000)], expected: [5000, 5000, 1000, 1000, 4000, 0, 9000, 0, 5000, 5000, 5000, 0, 5000, 0, 0, 0, 0, 0, 4000, 0, 5000, 5000, 0, 5000] },
    { name: 'a self-supply of a fixed asset (line 12) and subcontracted building work (line 13)', entries: [sale(2_500_000, 500_000), disposal, selfSupply, subcontracting, purchase(500_000, 100_000), acompte(200_000)], adjustments: { assimilatedTaxesCents: 3_049 }, expected: [6000, 6000, 1200, 1800, 4200, 0, 2000, 2200, 0, 0, 0, 0, 0, 0, 2200, 30, 0, 2230, 4000, 0, 0, 0, 0, 0] },
    { name: 'a refund above the surplus is capped', entries: [sale(250_000, 50_000), purchase(500_000, 100_000)], refundRequestedCents: 9_900_000, expected: [500, 500, 1000, 1000, 0, 500, 0, 0, 0, 500, 500, 500, 0, 0, 0, 0, 0, 0, 0, 500, 0, 500, 500, 0] },
    { name: 'amounts above 2^31 cents', entries: [sale(15_000_000_000, 3_000_000_000), purchase(1_000_000_000, 200_000_000), acompte(2 ** 31 + 51)], creditCarriedCents: 2 ** 31 + 149, adjustments: { assimilatedTaxesCents: 2 ** 32 }, expected: [30_000_000, 30_000_000, 2_000_000, 23_474_838, 6_525_162, 0, 21_474_837, 0, 14_949_675, 14_949_675, 14_949_675, 0, 14_949_675, 0, 0, 42_949_673, 0, 42_949_673, 28_000_000, 0, 14_949_675, 14_949_675, 0, 14_949_675] },
  ]

  it.each(cases)('prints the totals of the form: $name', ({ entries, creditCarriedCents = 0, refundRequestedCents, adjustments, expected }) => {
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries(entries), creditCarriedCents, refundRequestedCents, periodEnd: '2025-12-31', adjustments })
    const codes = ['16', '19', '22', '26', '28', '29', '30', '33', '34', '35', '49', '50', '51', 'X5', '54', '55', 'Z5', '56', '57', 'VII a', 'VII b', 'VII c', 'VII d', 'VII e']
    expect(codes.map((code) => amount(ca12, code))).toEqual(expected)
    // The acomptes of the next year: 55 % and 40 % of line 57, none under 1 000 €
    const line57 = expected[18]
    expect(ca12.acomptes).toMatchObject({ nextBaseEuros: line57, nextJulyEuros: line57 >= 1_000 ? roundEuros(line57 * 55) : 0, nextDecemberEuros: line57 >= 1_000 ? roundEuros(line57 * 40) : 0 })
  })

  it('adds the taxes assimilées and the excise to line 56, after the excise credit of line 54 (gap: line 56 was line 33)', () => {
    const { entries, adjustments } = cases[0]
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries(entries), creditCarriedCents: 0, adjustments, periodEnd: '2025-12-31' })
    expect(line(ca12, '33').amount).toBe(2_200)
    expect(line(ca12, 'X5')).toMatchObject({ box: '8103', amount: 10 })
    expect(line(ca12, '54')).toMatchObject({ box: '8901', amount: 2_190 })
    expect(line(ca12, '55').amount).toBe(30)
    expect(line(ca12, 'Z5')).toMatchObject({ box: '8123', amount: 5 })
    expect(line(ca12, '56')).toMatchObject({ box: '9992', amount: 2_225 })
  })

  it('takes the disposals of fixed assets of line 11 off the base of the acomptes (line 57 = 16 - (11 + 12 + 22))', () => {
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries([sale(2_500_000, 500_000), disposal, purchase(500_000, 100_000)]), creditCarriedCents: 0, periodEnd: '2025-12-31' })
    expect(line(ca12, '5A')).toMatchObject({ base: 25_000, amount: 5_000 })
    expect(line(ca12, '11')).toMatchObject({ box: '0970', base: 1_000, amount: 200, status: 'computed' })
    expect(line(ca12, '16').amount).toBe(5_200)
    expect(line(ca12, '57').amount).toBe(4_000)
    expect(ca12.acomptes).toMatchObject({ nextBaseEuros: 4_000, nextJulyEuros: 2_200, nextDecemberEuros: 1_600 })
  })

  it('lists the lines of the form that were left out, with their codes', () => {
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries([sale(100_000, 20_000)]), creditCarriedCents: 0 })
    const boxes = Object.fromEntries(ca12.lines.map((l) => [l.code, l.box]))
    expect(boxes).toMatchObject({ '01': '0037', '3B': '0049', '4B': '0043', '4D': '0029', '5B': '0208', '07': '0201', '08': '0100', '9A': '0152', '10': '0900', AA: '0030', '13': '0981', '2E': '0711', '50': '8002', '51': '8003', '52': '8004', X5: '8103', Y5: '8113', '54': '8901', Z5: '8123', '56': '9992' })
    expect(ca12.lines.map((l) => l.code).slice(0, 24)).toEqual(['01', '02', '03', '3A', '3B', '04', '4B', '4D', '5A', '06', '6C', '09', '5B', '07', '08', '9A', '10', 'AA', 'AB', 'AC', '11', '12', '13', '16'])
    expect(new Set(ca12.lines.map((l) => `${l.code}-${l.box}`)).size).toBe(ca12.lines.length)
    expect(CA12_LINES.L54.box).toBe('8901')
  })

  it('records a refund requested in cadre VII: line 50, the rest carried on line 51 (gap: refundEuros was 0 on a CA12)', () => {
    const { entries } = cases[2]
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries(entries), creditCarriedCents: 0, refundRequestedCents: 100_000, periodEnd: '2026-12-31' })
    expect(line(ca12, '35').amount).toBe(3_700)
    expect(line(ca12, '50')).toMatchObject({ box: '8002', amount: 1_000, status: 'computed' })
    expect(line(ca12, '51')).toMatchObject({ box: '8003', amount: 2_700 })
    expect(ca12.result).toMatchObject({ kind: 'credit', refundEuros: 1_000, creditEuros: 2_700, refundableEuros: 3_700, refundMinimumEuros: 150, refundUnderMinimum: false })
  })

  it('keeps a refund resting on a credit under 150 € and says so; an overpayment of acomptes has no minimum', () => {
    // Credit of line 29: 100 €; overpayment of line 34: 200 €
    const movements = classifyEntries([sale(250_000, 50_000), purchase(300_000, 60_000), acompte(20_000)])
    const all = computeVatReturn({ form: 'CA12', rates: RATES, movements, creditCarriedCents: 0, refundRequestedCents: 30_000, periodEnd: '2026-12-31' })
    expect(line(all, 'VII a').amount).toBe(100)
    expect(all.result).toMatchObject({ refundEuros: 300, creditEuros: 0, refundUnderMinimum: true })
    const overpayment = computeVatReturn({ form: 'CA12', rates: RATES, movements, creditCarriedCents: 0, refundRequestedCents: 20_000, periodEnd: '2026-12-31' })
    expect(line(overpayment, 'VII a').amount).toBe(0)
    expect(line(overpayment, 'VII c').amount).toBe(200)
    expect(overpayment.result).toMatchObject({ refundEuros: 200, creditEuros: 100, refundUnderMinimum: false })
    const none = computeVatReturn({ form: 'CA12', rates: RATES, movements, creditCarriedCents: 0, periodEnd: '2026-12-31' })
    expect(line(none, 'VII a').hint).toContain('inférieur à 150')
    expect(none.result).toMatchObject({ refundEuros: 0, creditEuros: 300, refundUnderMinimum: false })
  })

  it('says a request that leaves 0 € on line 50 is not admissible (Ca12_cadre_vii.recevabiliteDeLaDemande)', () => {
    // VAT due, no credit: the request recorded leaves nothing to refund
    const due = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries([sale(100_000, 20_000)]), creditCarriedCents: 0, refundRequestedCents: 10_000, periodEnd: '2026-12-31' })
    expect(line(due, '50').amount ?? 0).toBe(0)
    expect(due.result).toMatchObject({ refundEuros: 0, refundUnderMinimum: true })
    // No request: nothing to say
    const none = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries([sale(100_000, 20_000)]), creditCarriedCents: 0, periodEnd: '2026-12-31' })
    expect(none.result.refundUnderMinimum).toBe(false)
  })
})

describe('what the user types for the period (vat_return_adjustments; notices 3310-NOT-CA3-SD and 3517-S-NOT-SD; GAPS 5, 87, 88)', () => {
  const entries = [sale(500_000, 100_000), purchase(100_000, 20_000)]

  it('carries a typed base to its line of cadre A, rounded as the form rounds it, and changes no other line (ca3CadreA: the form adds nothing there)', () => {
    const baseLines = { A5: 123_449, B1: 50, B3: 2 ** 31 + 50, E4: 99_950, E5: 1, E6: 0, F1: 250_000, F3: 10_000, F4: 20_000, F5: 30_000, F6: 2 ** 32, F7: 40_000, F9: 77_777 }
    const without = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries(entries), creditCarriedCents: 0, periodEnd: '2026-09-30' })
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries(entries), creditCarriedCents: 0, periodEnd: '2026-09-30', adjustments: { baseLines } })
    const taxed = ['A1', 'A2', 'A3', 'A4', 'A5', 'B1', 'B2', 'B3', 'B4']
    const untaxed = ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F9']
    expect(taxed.map((c) => line(ca3, c).base)).toEqual([5_000, 0, 0, 0, 1_234, 1, 0, 21_474_837, 0])
    expect(untaxed.map((c) => line(ca3, c).base)).toEqual([0, 0, 0, 1_000, 0, 0, 2_500, 0, 100, 200, 300, 42_949_673, 400, 778])
    expect(line(ca3, 'A5')).toMatchObject({ base: 1_234, baseCents: 123_449, status: 'entered', amount: null })
    expect(line(ca3, 'B1').base).toBe(1)
    expect(line(ca3, 'B3')).toMatchObject({ base: 21_474_837, status: 'entered' })
    expect(line(ca3, 'B3').hint).toContain('A3 ou B2')
    expect(line(ca3, 'F6').base).toBe(42_949_673)
    // A base typed as zero is an answer: the line is no longer to fill
    expect(line(ca3, 'E6')).toMatchObject({ base: 0, status: 'entered' })
    for (const def of TYPED_BASE_LINES.CA3) expect(line(without, def.code).status).toBe('manual')
    // Nothing else moves
    const others = (c: VatReturnComputation) => c.lines.filter((l) => !(l.code in baseLines)).map((l) => [l.code, l.base, l.amount, l.status])
    expect(others(ca3)).toEqual(others(without))
    expect(ca3.result).toEqual(without.result)
  })

  it('ignores a base typed for a line Kledg computes or does not know', () => {
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries(entries), creditCarriedCents: 0, adjustments: toComputeAdjustments('CA3', { ...EMPTY_VAT_ADJUSTMENTS, baseLines: { A1: 9_900, ZZ: 100, F9: 12_300 } }) })
    expect(line(ca3, 'A1')).toMatchObject({ base: 5_000, status: 'computed' })
    expect(line(ca3, 'F9')).toMatchObject({ base: 123, status: 'entered' })
    expect(parseBaseLines('CA3', { A5: 100, B1: -1, B3: 1.5, E4: '12', F1: null })).toEqual({ A5: 100 })
    expect(parseBaseLines('CA3', ['A5'])).toEqual({})
    expect(parseBaseLines('CA12', { '01': 100, A5: 100 })).toEqual({ '01': 100 })
    expect(typedBaseLineCodes('CA3')).toEqual(['A5', 'B1', 'B3', 'E4', 'E5', 'E6', 'F1', 'F3', 'F4', 'F5', 'F6', 'F7', 'F9'])
    expect(typedBaseLineCodes('CA12')).toEqual(['01', '3B', '4B', '4D'])
  })

  it('types the same operations on lines 01, 3B, 4B and 4D of the CA12', () => {
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries(entries), creditCarriedCents: 0, periodEnd: '2025-12-31', adjustments: { baseLines: { '01': 150_050, '4D': 2 ** 31 + 149 } } })
    expect(line(ca12, '01')).toMatchObject({ box: '0037', base: 1_501, status: 'entered' })
    expect(line(ca12, '4D')).toMatchObject({ box: '0029', base: 21_474_838, status: 'entered' })
    expect(line(ca12, '4D').hint).toContain('ligne 03')
    expect(line(ca12, '3B').status).toBe('manual')
    expect(line(ca12, '52').status).toBe('manual')
  })

  it('marks the typed amounts as entered, the imputed excise credit as computed, and an amount not answered as to fill', () => {
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries(entries), creditCarriedCents: 0, adjustments: { exciseCreditCents: 30_000, exciseDueCents: null, assimilatedTaxesCents: 7_050 } })
    expect(line(ca3, 'X5')).toMatchObject({ amount: 300, status: 'computed' })
    expect(line(ca3, '29')).toMatchObject({ amount: 71, status: 'entered' })
    expect(line(ca3, 'Z5')).toMatchObject({ amount: 0, status: 'manual' })
    expect(line(ca3, '32').amount).toBe(571)
    expect(ca3.result).toMatchObject({ dueEuros: 500, vatDueEuros: 800, totalToPayEuros: 571, transferredEuros: 0 })
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries(entries), creditCarriedCents: 0, periodEnd: '2025-12-31', adjustments: { exciseCreditCents: 30_000, assimilatedTaxesCents: 7_050, exciseDueCents: 0 } })
    expect(line(ca12, '55')).toMatchObject({ amount: 71, status: 'entered' })
    expect(line(ca12, 'Z5')).toMatchObject({ amount: 0, status: 'entered' })
    expect(ca12.result).toMatchObject({ dueEuros: 500, vatDueEuros: 800, totalToPayEuros: 571 })
  })

  it('keeps the payment group for the CA3: the CA12 has no line AA or AB', () => {
    const stored = { ...EMPTY_VAT_ADJUSTMENTS, groupMember: true }
    expect(toComputeAdjustments('CA3', stored)?.groupMember).toBe(true)
    expect(toComputeAdjustments('CA12', stored)?.groupMember).toBe(false)
    expect(toComputeAdjustments('CA3', null)).toBeUndefined()
    expect(isEmptyAdjustments(EMPTY_VAT_ADJUSTMENTS)).toBe(true)
    expect(isEmptyAdjustments({ ...EMPTY_VAT_ADJUSTMENTS, exciseDueCents: 0 })).toBe(false)
    expect(isEmptyAdjustments({ ...EMPTY_VAT_ADJUSTMENTS, baseLines: { A5: 0 } })).toBe(false)
    // A member with a credit: line 25 to AA, nothing on 27; the settlement keeps the credit on 44567
    const member = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries([sale(50_000, 10_000), purchase(1_000_000, 200_000)]), creditCarriedCents: 0, adjustments: toComputeAdjustments('CA3', stored) })
    expect(line(member, 'AA')).toMatchObject({ box: '8005', amount: 1_900, status: 'total' })
    expect(member.result).toMatchObject({ creditEuros: 0, transferredEuros: 1_900, refundableEuros: 0 })
  })

  it('settles the VAT itself: an excise credit imputed on line 28 leaves 44551 at line TD, without a rounding line', () => {
    const movements = classifyEntries(entries)
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 0, adjustments: { exciseCreditCents: 30_000 } })
    expect(ca3.result).toMatchObject({ dueEuros: 500, vatDueEuros: 800 })
    const lines = planSettlement({
      period: { id: '2026-09', form: 'CA3', label: 'septembre 2026' },
      periodNetByCode: new Map([['445710', -100_000], ['445660', 20_000]]),
      creditCarried: { cents: 0, code: '44567' },
      acomptes: null,
      dueEuros: ca3.result.vatDueEuros,
      creditEuros: ca3.result.creditEuros + ca3.result.transferredEuros,
    })
    expect(lines.map((l) => [l.code, l.debitCents, l.creditCents])).toEqual([['445660', 0, 20_000], ['445710', 100_000, 0], ['44551', 0, 80_000]])
  })
})

describe('self-supply of a fixed asset (PCG art. 1222-72, account 72; CGI art. 257; CA3 line A2, CA12 line 12)', () => {
  const selfSupply = entry([['213100', 300_050, 0], ['722000', 0, 300_050], ['445620', 60_010, 0], ['445710', 0, 60_010]], { journalCode: 'OD' })
  const subcontracting = entry([['604000', 100_000, 0], ['445660', 20_000, 0], ['445260', 0, 20_000], ['401000', 0, 100_000]], { journalCode: 'AC' })

  it('reads it from the entries whose collected VAT has no other revenue than 72', () => {
    const movements = classifyEntries([sale(1_000_000, 200_000), selfSupply])
    expect(movements.selfSupplies).toEqual([{ rateBp: 2000, baseCents: 300_050, vatCents: 60_010 }])
    expect(movements.collected).toEqual([{ rateBp: 2000, baseCents: 1_000_000, vatCents: 200_000 }])
    // With a sale in the same entry the split is not known: it stays with the sales
    const mixed = entry([['411000', 120_000, 0], ['213100', 100_000, 0], ['706000', 0, 100_000], ['722000', 0, 100_000], ['445710', 0, 20_000]])
    expect(classifyEntries([mixed]).selfSupplies).toEqual([])
  })

  it('declares its base on line A2 of the CA3 and its VAT on the rate line', () => {
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries([sale(1_000_000, 200_000), selfSupply]), creditCarriedCents: 0 })
    expect(line(ca3, 'A1').base).toBe(10_000)
    expect(line(ca3, 'A2')).toMatchObject({ base: 3_001, status: 'computed' })
    expect(line(ca3, '08')).toMatchObject({ base: 13_001, amount: 2_600 })
    expect(line(ca3, '19').amount).toBe(600)
  })

  it('declares it on line 12 of the CA12 and the subcontracted work on line 13, both in line 16, line 12 off the base of the acomptes', () => {
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries([sale(1_000_000, 200_000), selfSupply, subcontracting]), creditCarriedCents: 0, periodEnd: '2025-12-31' })
    expect(line(ca12, '5A')).toMatchObject({ base: 10_000, amount: 2_000 })
    expect(line(ca12, '12')).toMatchObject({ box: '0980', base: 3_001, amount: 600, status: 'computed' })
    expect(line(ca12, '13')).toMatchObject({ box: '0981', base: 1_000, amount: 200, status: 'computed' })
    expect(line(ca12, '16').amount).toBe(2_800)
    // 57 = 16 - (11 + 12 + 22) = 2 800 - 600 - 200
    expect(line(ca12, '57').amount).toBe(2_000)
    const without = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries([sale(1_000_000, 200_000)]), creditCarriedCents: 0 })
    expect(line(without, '12').status).toBe('manual')
    expect(line(without, '13').status).toBe('manual')
  })
})

describe('press at 1,05 % in Guadeloupe, Martinique and La Réunion (CGI art. 298 septies; CIBS art. L213-212 from 2027; GAPS 54)', () => {
  // 10 000,00 of press sold at 1,05 %: 105,00 of VAT
  const press = sale(1_000_000, 10_500, '701000')

  it('holds the rate of the law', () => {
    const cgi = (overseas: boolean) => Cgi_298_septies.tauxPresse({ dateAppreciationIn: date('2026-12-31'), supportIn: Cgi_298_septies.Support.PublicationImprimee(UNIT), territoireIn: overseas ? Cgi_298_septies.Territoire.GuadeloupeMartiniqueReunion(UNIT) : Cgi_298_septies.Territoire.FranceMetropolitaine(UNIT), conditionsRempliesIn: true })
    const cibs = (overseas: boolean) => Cibs_l213_212.tauxPresse({ dateAppreciationIn: date('2027-01-01'), operationIn: Cibs_l213_212.Operation.PublicationDePresse(UNIT), territoireIn: overseas ? Cibs_l213_212.Territoire.GuadeloupeMartiniqueReunion(UNIT) : Cibs_l213_212.Territoire.Metropole(UNIT), conditionsRempliesIn: true })
    for (const rate of [cgi, cibs]) {
      expect(rate(true).eligible).toBe(true)
      expect(percentOf(rate(true).taux)).toBe(1.05)
      expect(percentOf(rate(false).taux)).toBe(2.1)
    }
    expect(inferableRates('overseas', RATES)).toEqual([2000, 1000, 550, 210, 105])
    for (const territory of ['mainland', 'corsica', null, undefined] as const) expect(inferableRates(territory, RATES)).toEqual([2000, 1000, 550, 210])
  })

  it('reads the rate for a company seated there only: on the mainland the VAT stays to identify', () => {
    expect(inferRate(10_500, 1_000_000, 1, inferableRates('overseas', RATES))).toBe(105)
    expect(inferRate(21_000, 1_000_000, 1, inferableRates('overseas', RATES))).toBe(210)
    expect(inferRate(10_500, 1_000_000)).toBeNull()
    expect(classifyEntries([press]).unidentified).toHaveLength(1)
    const movements = classifyEntries([press], { rates: inferableRates('overseas', RATES) })
    expect(movements.unidentified).toEqual([])
    expect(movements.collected).toEqual([{ rateBp: 105, baseCents: 1_000_000, vatCents: 10_500 }])
  })

  it('declares it on line T2 of the CA3, in the total of line 16 as decompteTva adds it, and on line 09 of the CA12', () => {
    const movements = classifyEntries([press, sale(100_000, 2_100)], { rates: inferableRates('overseas', RATES) })
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements, creditCarriedCents: 0 })
    expect(line(ca3, 'T2')).toMatchObject({ box: '1110', base: 10_000, amount: 105, status: 'computed' })
    expect(line(ca3, 'T6')).toMatchObject({ base: 1_000, amount: 21 })
    expect(ca3.lines.map((l) => l.code).indexOf('T2')).toBe(ca3.lines.map((l) => l.code).indexOf('T6') - 1)
    expect(line(ca3, '16').amount).toBe(126)
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements, creditCarriedCents: 0 })
    expect(line(ca12, '09')).toMatchObject({ box: '0950', base: 11_000, amount: 126 })
    expect(line(ca12, '16').amount).toBe(126)
    // No line T2 without such an operation
    expect(computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries([sale(100_000, 20_000)]), creditCarriedCents: 0 }).lines.some((l) => l.code === 'T2')).toBe(false)
  })
})

describe('CA12 of a shifted exercice: the last return of the regime is told by the calendar (CGI art. 287, NOTA; GAPS 41)', () => {
  const movements = classifyEntries([sale(2_500_000, 500_000), purchase(500_000, 100_000)])

  it('announces the acomptes after an exercice closed in June 2026, none after the one closed in June 2027', () => {
    const first = computeVatReturn({ form: 'CA12', rates: RATES, movements, creditCarriedCents: 0, periodEnd: '2026-06-30', lastReturn: false })
    expect(first.acomptes).toMatchObject({ regimeEnds: false, nextDue: true, nextBaseEuros: 4_000, nextJulyEuros: 2_200, nextDecemberEuros: 1_600 })
    const last = computeVatReturn({ form: 'CA12', rates: RATES, movements, creditCarriedCents: 0, periodEnd: '2027-06-30', lastReturn: true })
    expect(last.acomptes).toMatchObject({ regimeEnds: true, nextDue: false, nextJulyEuros: 0 })
    // A calendar year keeps the rule of regime.ts
    expect(computeVatReturn({ form: 'CA12', rates: RATES, movements, creditCarriedCents: 0, periodEnd: '2026-12-31' }).acomptes?.regimeEnds).toBe(true)
  })
})

describe('ca3OperationLines (Ca3_<millésime>_cadre_a of @kledg/law, notice 3310-NOT-CA3-SD)', () => {
  it('places each operation with other member states and abroad on the line the notice names', () => {
    const line = (operation: Parameters<typeof ca3OperationLines>[0]) => {
      const r = ca3OperationLines(operation)
      return [r.base.code, r.deductibleVat?.code ?? null, r.dueVat?.code ?? null]
    }
    expect(line('fixedAssetDisposal')).toEqual(['A2', null, null])
    expect(line('serviceFromNonEstablished')).toEqual(['A3', null, null])
    expect(line('import')).toEqual(['A4', '24', null])
    expect(line('intraEuAcquisition')).toEqual(['B2', null, '17'])
    expect(line('purchaseFromNonEstablished283_1')).toEqual(['B4', null, null])
    expect(line('serviceToForeignCustomer')).toEqual(['E2', null, null])
    expect(line('distanceSaleTaxedElsewhere')).toEqual(['E3', null, null])
    expect(line('intraEuSupply')).toEqual(['F2', null, null])
  })
})

// Goods other than fixed assets that disappeared or serve an operation not taxed: the VAT deducted is paid back
// on line 15 (CA3) or 18 (CA12) by the day of vatRepaymentDeadline (CGI ann. II art. 207, VI)
describe('VAT deducted to pay back on goods other than fixed assets', () => {
  it('gives the last day of the repayment for an event at the end of the period', () => {
    const ca3 = computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries([]), creditCarriedCents: 0, periodEnd: '2026-09-30' })
    expect(line(ca3, '15').hint).toContain('au plus tard le 24/10/2026 pour un événement du 30/09/2026')
    expect(line(ca3, '15').hint).toContain('CGI, ann. II, art. 207, VI')
    const ca12 = computeVatReturn({ form: 'CA12', rates: RATES, movements: classifyEntries([]), creditCarriedCents: 0, periodEnd: '2026-12-31' })
    expect(line(ca12, '18').hint).toContain('24/01/2027')
    expect(line(computeVatReturn({ form: 'CA3', rates: RATES, movements: classifyEntries([]), creditCarriedCents: 0 }), '15').hint).not.toContain('au plus tard')
  })
})
