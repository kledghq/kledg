/**
 * Foreign currencies at the closing (lib/year-end/foreign-currency.ts) and
 * the yearly impairment test of goodwill (lib/year-end/goodwill.ts), on
 * plain values.
 *
 * Sources: PCG (règlement ANC n° 2014-03, consolidation of 1 January 2026,
 * https://www.anc.gouv.fr/files/anc/files/1_Normes_fran%C3%A7aises/recueil/2026/PCG--1er-janvier-2026.pdf)
 * art. 420-5 (receivables and debts at the last rate, differences in 476
 * and 477, provision for the unrealised losses), art. 420-7 (cash at the
 * last spot rate, difference in the result), art. 1121-1 (accounts 1515,
 * 4761, 4762, 4771, 4772, 666, 766, 6865, 7865) and art. 214-15, al. 2
 * (goodwill with an unlimited useful life tested every fiscal year).
 */

import { describe, expect, it } from 'vitest'
import { foreignCashClosing, foreignCurrencyClosing, impairmentTest } from '@kledg/law'
import {
  accountNature,
  convertCurrency,
  currencyOfReference,
  conversionReference,
  decimalOfCents,
  foreignCurrencyOf,
  foreignPositions,
  isClosingRate,
  linesSignature,
  provisionLines,
  resultReference,
  signedForeignCents,
  type CurrencyLine,
  type ForeignPosition,
} from '../foreign-currency'
import { goodwillTests, type GoodwillAsset } from '../goodwill'

const line = (over: Partial<CurrencyLine>): CurrencyLine => ({
  accountCode: '411000',
  accountLabel: 'Clients',
  auxiliaryAccountNumber: 'C001',
  auxiliaryAccountLabel: 'Acme Inc.',
  debitCents: 0,
  creditCents: 0,
  currencyAmountCents: 0,
  currency: 'USD',
  lettered: false,
  inYear: true,
  ...over,
})

const position = (over: Partial<ForeignPosition>): ForeignPosition => ({
  currency: 'USD',
  kind: 'receivable',
  accountCode: '411000',
  accountLabel: 'Clients',
  auxiliaryAccountNumber: 'C001',
  auxiliaryAccountLabel: 'Acme Inc.',
  foreignCents: 1_000_00,
  bookedCents: 950_00,
  owed: false,
  ...over,
})

const flat = (lines: Array<{ code: string; debitCents: number; creditCents: number; auxiliaryAccountNumber?: string | null }>) =>
  lines.map((l) => [l.code, l.debitCents, l.creditCents, l.auxiliaryAccountNumber ?? null])

describe('reading the lines', () => {
  it('keeps foreign currencies only, upper case', () => {
    expect(['usd', ' GBP ', 'EUR', 'eur', '', null, 'US', 'DOLLAR'].map(foreignCurrencyOf)).toEqual(['USD', 'GBP', null, null, null, null, null, null])
  })

  it('gives the foreign amount the side of the line, whatever its stored sign', () => {
    // FEC unsigned, FEC signed, and a contre-passation (sides swapped, amount negated)
    expect(signedForeignCents({ debitCents: 950_00, creditCents: 0, currencyAmountCents: 1_000_00 })).toBe(1_000_00)
    expect(signedForeignCents({ debitCents: 0, creditCents: 950_00, currencyAmountCents: 1_000_00 })).toBe(-1_000_00)
    expect(signedForeignCents({ debitCents: 0, creditCents: 950_00, currencyAmountCents: -1_000_00 })).toBe(-1_000_00)
    expect(signedForeignCents({ debitCents: 5_00, creditCents: 0, currencyAmountCents: null })).toBe(0)
  })

  it('tells cash, receivables and debts from what is not converted', () => {
    expect(['512400', '530', '411000', '401000', '164', '2748', '4091', '4191', '607', '2183', '476'].map(accountNature)).toEqual([
      'cash', 'cash', 'monetary', 'monetary', 'monetary', 'monetary', null, null, null, null, null,
    ])
  })

  it('writes hundredths as an exact decimal, above 2^53 / 100 too', () => {
    expect([0, 5, 1_000_50, 3_000_000_000_000_00].map(decimalOfCents)).toEqual(['0.00', '0.05', '1000.50', '3000000000000.00'])
  })

  it('accepts a positive decimal rate written with a dot', () => {
    expect(['0.925', '1', '160.25', '0.0061'].every(isClosingRate)).toBe(true)
    expect(['0', '0.000', '', '-1', '0,925', '1e3', 'abc', '1.'].some(isClosingRate)).toBe(false)
  })

  it('names the two entries of a closing and reads the currency back', () => {
    expect(conversionReference(2026, 'USD')).toBe('ECART-2026-USD')
    expect(resultReference(2026, 'USD')).toBe('CHANGE-2026-USD')
    expect(['ECART-2026-USD', 'CHANGE-2025-GBP', 'PROV-2026-abcd', null].map(currencyOfReference)).toEqual(['USD', 'GBP', null, null])
  })
})

describe('open positions', () => {
  it('nets the open lines of the year per account and auxiliary account; lettered lines and earlier years are out', () => {
    const { positions, warnings } = foreignPositions([
      line({ debitCents: 950_00, currencyAmountCents: 1_000_00 }),
      line({ creditCents: 190_00, currencyAmountCents: 200_00 }),
      line({ debitCents: 400_00, currencyAmountCents: 420_00, lettered: true }),
      line({ debitCents: 700_00, currencyAmountCents: 750_00, inYear: false }),
      line({ auxiliaryAccountNumber: 'C002', auxiliaryAccountLabel: 'Globex', debitCents: 90_00, currencyAmountCents: 100_00 }),
      line({ accountCode: '401000', accountLabel: 'Fournisseurs', auxiliaryAccountNumber: 'F001', creditCents: 1_840_00, currencyAmountCents: 2_000_00 }),
      line({ accountCode: '607000', debitCents: 1_840_00, currencyAmountCents: 2_000_00 }),
    ])
    expect(warnings).toEqual([])
    expect(positions.map((p) => [p.kind, p.accountCode, p.auxiliaryAccountNumber, p.foreignCents, p.bookedCents])).toEqual([
      ['debt', '401000', 'F001', 2_000_00, 1_840_00],
      ['receivable', '411000', 'C001', 800_00, 760_00],
      ['receivable', '411000', 'C002', 100_00, 90_00],
    ])
  })

  it('reads cash from every line of the account, with the differences of earlier closings', () => {
    const { positions } = foreignPositions([
      line({ accountCode: '512400', accountLabel: 'Banque USD', auxiliaryAccountNumber: null, debitCents: 9_000_00, currencyAmountCents: 10_000_00, inYear: false }),
      // Exchange gain Kledg booked at the earlier closing: euros only
      line({ accountCode: '512400', auxiliaryAccountNumber: null, debitCents: 200_00, currencyAmountCents: null, inYear: false }),
      line({ accountCode: '512400', auxiliaryAccountNumber: null, creditCents: 3_680_00, currencyAmountCents: 4_000_00 }),
    ])
    expect(positions).toEqual([
      expect.objectContaining({ kind: 'cash', accountCode: '512400', foreignCents: 6_000_00, bookedCents: 5_520_00, owed: false, auxiliaryAccountNumber: null }),
    ])
  })

  it('leaves out an account whose foreign and euro balances go opposite ways, and says so', () => {
    const { positions, warnings } = foreignPositions([
      line({ debitCents: 100_00, currencyAmountCents: 110_00 }),
      line({ creditCents: 150_00, currencyAmountCents: 50_00 }),
    ])
    expect(positions).toEqual([])
    expect(warnings).toHaveLength(1)
    expect(warnings[0].currency).toBe('USD')
    expect(warnings[0].message).toMatch(/^Compte 411000 C001 en USD/)
  })

  it('ignores a settled receivable: what is left in euros is a realised difference', () => {
    expect(
      foreignPositions([line({ debitCents: 950_00, currencyAmountCents: 1_000_00 }), line({ creditCents: 930_00, currencyAmountCents: 1_000_00 })]).positions,
    ).toEqual([])
  })
})

describe('conversion at the closing rate (PCG art. 420-5 and 420-7)', () => {
  it('books an unrealised loss on a receivable in 4761 and provides for it', () => {
    // 1 000,50 USD booked 950 €, rate 0,925: 925,46 €, loss 24,54 €
    const c = convertCurrency('USD', [position({ foreignCents: 1_000_50 })], '0.925', 0)
    expect(c.positions[0]).toMatchObject({ convertedCents: 925_46, lossCents: 24_54, gainCents: 0 })
    expect(flat(c.conversionLines)).toEqual([
      ['4761', 24_54, 0, null],
      ['411000', 0, 24_54, 'C001'],
    ])
    expect(flat(c.resultLines)).toEqual([
      ['6865', 24_54, 0, null],
      ['1515', 0, 24_54, null],
    ])
    expect(c).toMatchObject({ unrealisedLossCents: 24_54, unrealisedGainCents: 0, requiredProvisionCents: 24_54, provisionMovementCents: 24_54 })
    // Same figures as @kledg/law
    expect(foreignCurrencyClosing({ kind: 'receivable', foreignAmount: '1000.50', closingRate: '0.925', bookedCents: 950_00 })).toMatchObject({
      convertedCents: 925_46,
      assetDifferenceCents: 24_54,
      provisionCents: 24_54,
    })
  })

  it('books an unrealised gain on a receivable in 4771, without provision', () => {
    const c = convertCurrency('USD', [position({ bookedCents: 900_00 })], '0.925', 0)
    expect(flat(c.conversionLines)).toEqual([
      ['411000', 25_00, 0, 'C001'],
      ['4771', 0, 25_00, null],
    ])
    expect(c.resultLines).toEqual([])
    expect(c.unrealisedGainCents).toBe(25_00)
  })

  it('books a debt worth more in 4762 (loss) and a debt worth less in 4772 (gain)', () => {
    const debt = position({ kind: 'debt', accountCode: '401000', accountLabel: 'Fournisseurs', auxiliaryAccountNumber: 'F001', foreignCents: 2_000_00, bookedCents: 1_800_00 })
    const loss = convertCurrency('USD', [debt], '0.925', 0)
    expect(flat(loss.conversionLines)).toEqual([
      ['4762', 50_00, 0, null],
      ['401000', 0, 50_00, 'F001'],
    ])
    expect(loss.requiredProvisionCents).toBe(50_00)
    const gain = convertCurrency('USD', [{ ...debt, bookedCents: 1_900_00 }], '0.925', 0)
    expect(flat(gain.conversionLines)).toEqual([
      ['401000', 50_00, 0, 'F001'],
      ['4772', 0, 50_00, null],
    ])
    expect(gain.requiredProvisionCents).toBe(0)
  })

  it('does not set the gains of a currency against its losses: the provision is the full unrealised loss (art. 420-6 left to the user)', () => {
    const c = convertCurrency('USD', [position({ bookedCents: 950_00 }), position({ auxiliaryAccountNumber: 'C002', bookedCents: 900_00 })], '0.925', 0)
    expect(c).toMatchObject({ unrealisedLossCents: 25_00, unrealisedGainCents: 25_00, requiredProvisionCents: 25_00 })
  })

  it('brings the provision of earlier closings to the amount required: dotation, reprise, nothing', () => {
    const p = [position({})] // loss of 25,00 at 0,925
    expect(convertCurrency('USD', p, '0.925', 10_00).provisionMovementCents).toBe(15_00)
    expect(flat(convertCurrency('USD', p, '0.925', 40_00).resultLines)).toEqual([
      ['1515', 15_00, 0, null],
      ['7865', 0, 15_00, null],
    ])
    expect(convertCurrency('USD', p, '0.925', 25_00).resultLines).toEqual([])
    // Nothing left in the currency: the whole provision is reversed
    expect(flat(convertCurrency('USD', [], '1', 25_00).resultLines)).toEqual([
      ['1515', 25_00, 0, null],
      ['7865', 0, 25_00, null],
    ])
    expect(provisionLines(0)).toEqual([])
  })

  it('takes the difference on cash to the result: 766 for a gain, 666 for a loss', () => {
    const cash = position({ kind: 'cash', accountCode: '512400', accountLabel: 'Banque USD', auxiliaryAccountNumber: null, auxiliaryAccountLabel: null, foreignCents: 1_000_55, bookedCents: 900_00 })
    const gain = convertCurrency('USD', [cash], '0.925', 0)
    expect(gain.positions[0]).toMatchObject({ convertedCents: 925_51, gainCents: 25_51, lossCents: 0 })
    expect(flat(gain.resultLines)).toEqual([
      ['512400', 25_51, 0, null],
      ['766', 0, 25_51, null],
    ])
    expect(gain.conversionLines).toEqual([])
    expect(gain.requiredProvisionCents).toBe(0)
    expect(foreignCashClosing({ foreignAmount: '1000.55', spotRate: '0.925', bookedCents: 900_00 })).toMatchObject({ convertedCents: 925_51, exchangeGainCents: 25_51, inResult: true })
    const loss = convertCurrency('USD', [{ ...cash, bookedCents: 950_00 }], '0.925', 0)
    expect(flat(loss.resultLines)).toEqual([
      ['666', 24_49, 0, null],
      ['512400', 0, 24_49, null],
    ])
  })

  it('reads an overdraft in a foreign currency the other way round: owing more is a loss', () => {
    const overdraft = position({ kind: 'cash', accountCode: '512400', accountLabel: 'Banque USD', auxiliaryAccountNumber: null, foreignCents: 1_000_00, bookedCents: 900_00, owed: true })
    const c = convertCurrency('USD', [overdraft], '0.925', 0)
    expect(c).toMatchObject({ exchangeLossCents: 25_00, exchangeGainCents: 0 })
    expect(flat(c.resultLines)).toEqual([
      ['666', 25_00, 0, null],
      ['512400', 0, 25_00, null],
    ])
  })

  it('stays exact above 2^31 cents, and every entry balances', () => {
    // 30 000 000 000,00 USD owed, booked 27 000 000 000 €, rate 0,91234567
    const debt = position({ kind: 'debt', accountCode: '164000', accountLabel: 'Emprunts', auxiliaryAccountNumber: null, foreignCents: 3_000_000_000_000, bookedCents: 2_700_000_000_000 })
    const cash = position({ kind: 'cash', accountCode: '512400', accountLabel: 'Banque USD', auxiliaryAccountNumber: null, foreignCents: 5_000_000_000_000, bookedCents: 4_500_000_000_000 })
    const c = convertCurrency('USD', [debt, cash], '0.91234567', 0)
    expect(c.positions.map((p) => p.convertedCents)).toEqual([2_737_037_010_000, 4_561_728_350_000])
    expect(c).toMatchObject({ unrealisedLossCents: 37_037_010_000, requiredProvisionCents: 37_037_010_000, exchangeGainCents: 61_728_350_000 })
    for (const lines of [c.conversionLines, c.resultLines]) {
      expect(lines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)).toBe(0)
    }
  })

  it('ignores the positions of another currency', () => {
    expect(convertCurrency('GBP', [position({})], '1.15', 0).positions).toEqual([])
  })
})

describe('linesSignature', () => {
  it('is the same whatever the order and the split of the lines, and differs with the amounts', () => {
    const a = [
      { code: '4761', debitCents: 25_00, creditCents: 0 },
      { code: '411000', debitCents: 0, creditCents: 25_00, auxiliaryAccountNumber: 'C001' },
    ]
    const b = [
      { code: '411000', debitCents: 0, creditCents: 20_00, auxiliaryAccountNumber: 'C001' },
      { code: '411000', debitCents: 0, creditCents: 5_00, auxiliaryAccountNumber: 'C001' },
      { code: '4761', debitCents: 25_00, creditCents: 0, auxiliaryAccountNumber: null },
    ]
    expect(linesSignature(a)).toBe(linesSignature(b))
    expect(linesSignature(a)).not.toBe(linesSignature([{ ...a[0], debitCents: 26_00 }, { ...a[1], creditCents: 26_00 }]))
    expect(linesSignature([])).toBe('')
  })
})

describe('yearly impairment test of goodwill (PCG art. 214-15, al. 2)', () => {
  const YEAR = { id: 'fy26', endDate: '2026-12-31' }
  const asset = (over: Partial<GoodwillAsset>): GoodwillAsset => ({
    id: 'a1',
    label: 'Fonds de commerce',
    accountCode: '207000',
    acquiredOn: '2024-06-01',
    disposedOn: null,
    depreciated: false,
    netBookValueCents: 80_000_00,
    assessedFiscalYearIds: [],
    ...over,
  })

  it('is due every year for goodwill that is not depreciated, with or without an indication of loss', () => {
    expect(impairmentTest({ indicationOfLoss: false, goodwillWithUnlimitedLife: true }).required).toBe(true)
    expect(impairmentTest({ indicationOfLoss: false, goodwillWithUnlimitedLife: false }).required).toBe(false)
    expect(goodwillTests([asset({})], YEAR)).toEqual([{ assetId: 'a1', label: 'Fonds de commerce', accountCode: '207000', netBookValueCents: 80_000_00, tested: false }])
  })

  it('reads the test as done once an impairment of the asset is assessed for the year', () => {
    expect(goodwillTests([asset({ assessedFiscalYearIds: ['fy25'] })], YEAR)[0].tested).toBe(false)
    expect(goodwillTests([asset({ assessedFiscalYearIds: ['fy25', 'fy26'] })], YEAR)[0].tested).toBe(true)
  })

  it('asks nothing for depreciated goodwill, another asset, or goodwill not held at the closing', () => {
    expect(
      goodwillTests(
        [
          asset({ depreciated: true }),
          asset({ id: 'a2', accountCode: '205000' }),
          asset({ id: 'a3', acquiredOn: '2027-01-15' }),
          asset({ id: 'a4', disposedOn: '2026-12-31' }),
        ],
        YEAR,
      ),
    ).toEqual([])
    // Sold after the closing: still held at the closing date
    expect(goodwillTests([asset({ disposedOn: '2027-01-01' })], YEAR)).toHaveLength(1)
  })
})
