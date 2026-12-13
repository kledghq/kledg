/**
 * Foreign currencies at the closing (lib/year-end/foreign-currency.ts) and
 * the yearly impairment test of goodwill (lib/year-end/goodwill.ts), on
 * plain values.
 *
 * Sources: PCG (règlement ANC n° 2014-03, consolidation of 1 January 2026,
 * https://www.anc.gouv.fr/files/anc/files/1_Normes_fran%C3%A7aises/recueil/2026/PCG--1er-janvier-2026.pdf)
 * art. 420-5 (receivables and debts at the last rate, differences in 476
 * and 477, provision for the unrealised losses), art. 420-6, 3° (overall
 * exchange position: the provision may be limited to the excess of the
 * losses over the gains), art. 420-7 (cash at the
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
  MAX_OPENING_ITEMS,
  normalizeClosingRate,
  openingCurrencyLines,
  provisionLines,
  resultReference,
  signedForeignCents,
  type CurrencyLine,
  type ForeignPosition,
  type OpenCurrencyItem,
  type OpeningCurrencyLine,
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

  it('does not set the gains of a currency against its losses by default: the provision is the full unrealised loss', () => {
    const c = convertCurrency('USD', [position({ bookedCents: 950_00 }), position({ auxiliaryAccountNumber: 'C002', bookedCents: 900_00 })], '0.925', 0)
    expect(c).toMatchObject({ unrealisedLossCents: 25_00, unrealisedGainCents: 25_00, requiredProvisionCents: 25_00, globalPosition: false })
  })

  // PCG art. 420-6, 3°: "le montant de la dotation peut être limité à l'excédent des pertes sur les gains",
  // the position being set currency by currency and used for the provision only
  describe('overall exchange position (PCG art. 420-6, 3°)', () => {
    const receivable = position({ bookedCents: 950_00 }) // 1 000 USD
    const debt = position({ kind: 'debt', accountCode: '401000', accountLabel: 'Fournisseurs', auxiliaryAccountNumber: 'F001', foreignCents: 2_000_00, bookedCents: 1_800_00 })

    it('limits the provision to the excess of the losses over the gains, and leaves the differences in full', () => {
      // 0,89: the receivable is worth 890 (loss 60), the debt 1 780 (gain 20)
      const full = convertCurrency('USD', [receivable, debt], '0.89', 0)
      const netted = convertCurrency('USD', [receivable, debt], '0.89', 0, { globalPosition: true })
      expect(full).toMatchObject({ unrealisedLossCents: 60_00, unrealisedGainCents: 20_00, requiredProvisionCents: 60_00, globalPosition: false })
      expect(netted).toMatchObject({ unrealisedLossCents: 60_00, unrealisedGainCents: 20_00, requiredProvisionCents: 40_00, provisionMovementCents: 40_00, globalPosition: true })
      expect(netted.conversionLines).toEqual(full.conversionLines)
      expect(flat(netted.resultLines)).toEqual([
        ['6865', 40_00, 0, null],
        ['1515', 0, 40_00, null],
      ])
    })

    it('provides nothing when the gains cover the losses, and takes an earlier provision back', () => {
      // 0,92: receivable 920 (loss 30), debt 1 840 (loss 40); with a second debt booked 2 000: 1 840 (gain 160)
      const cheaper = { ...debt, auxiliaryAccountNumber: 'F002', bookedCents: 2_000_00 }
      const netted = convertCurrency('USD', [receivable, debt, cheaper], '0.92', 55_00, { globalPosition: true })
      expect(netted).toMatchObject({ unrealisedLossCents: 70_00, unrealisedGainCents: 160_00, requiredProvisionCents: 0, provisionMovementCents: -55_00 })
      expect(flat(netted.resultLines)).toEqual([
        ['1515', 55_00, 0, null],
        ['7865', 0, 55_00, null],
      ])
    })

    it('holds receivables and debts only: the difference on cash goes to the result and offsets nothing', () => {
      const cash = position({ kind: 'cash', accountCode: '512400', accountLabel: 'Banque USD', auxiliaryAccountNumber: null, auxiliaryAccountLabel: null, foreignCents: 10_000_00, bookedCents: 8_000_00 })
      const netted = convertCurrency('USD', [receivable, cash], '0.89', 0, { globalPosition: true })
      expect(netted).toMatchObject({ unrealisedLossCents: 60_00, unrealisedGainCents: 0, requiredProvisionCents: 60_00, exchangeGainCents: 900_00 })
    })

    it('is set currency by currency: the gains of another currency are not in the position', () => {
      const pounds = position({ currency: 'GBP', auxiliaryAccountNumber: 'C009', foreignCents: 1_000_00, bookedCents: 100_00 })
      const netted = convertCurrency('USD', [receivable, pounds], '0.89', 0, { globalPosition: true })
      expect(netted).toMatchObject({ unrealisedLossCents: 60_00, unrealisedGainCents: 0, requiredProvisionCents: 60_00 })
    })

    it('stays exact above 2^31 cents', () => {
      const bigReceivable = position({ foreignCents: 5_000_000_000_00, bookedCents: 4_750_000_000_00 })
      const bigDebt = position({ kind: 'debt', accountCode: '401000', auxiliaryAccountNumber: 'F001', foreignCents: 3_000_000_000_00, bookedCents: 2_760_000_000_00 })
      // 0,9: receivable 4 500 000 000 (loss 250 000 000), debt 2 700 000 000 (gain 60 000 000)
      const netted = convertCurrency('USD', [bigReceivable, bigDebt], '0.9', 0, { globalPosition: true })
      expect(netted).toMatchObject({ unrealisedLossCents: 250_000_000_00, unrealisedGainCents: 60_000_000_00, requiredProvisionCents: 190_000_000_00 })
    })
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

describe('closing rate as typed', () => {
  it('reads a comma or a dot and refuses what is not a positive decimal', () => {
    expect(normalizeClosingRate(' 0,925 ')).toBe('0.925')
    expect(normalizeClosingRate('1.0834')).toBe('1.0834')
    expect(normalizeClosingRate('0')).toBeNull()
    expect(normalizeClosingRate('0,00')).toBeNull()
    expect(normalizeClosingRate('-1')).toBeNull()
    expect(normalizeClosingRate('1e3')).toBeNull()
    expect(normalizeClosingRate('abc')).toBeNull()
  })
})

// PCG art. 420-5: every receivable and debt in a foreign currency is converted at the closing, those of
// earlier years too; the à-nouveaux carry their foreign amount (FEC Montantdevise, Idevise) for that
describe('opening lines of the receivables and debts in a foreign currency', () => {
  const item = (over: Partial<OpenCurrencyItem>): OpenCurrencyItem => ({
    accountCode: '411000',
    auxiliaryAccountNumber: 'C001',
    auxiliaryAccountLabel: 'Acme Inc.',
    currency: 'USD',
    bookedCents: 950_00,
    foreignCents: 1_000_00,
    ...over,
  })
  const total = (lines: OpeningCurrencyLine[]) => lines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)

  it('brings each open item forward with its foreign amount and the euros it was booked for, the rest without currency', () => {
    // Balance of the tiers after the closing: 950 + 475 of two USD invoices, 300 in euros, less 37,50 of conversion differences
    const opening: OpeningCurrencyLine[] = [
      { code: '401000', debitCents: 0, creditCents: 500_00, auxiliaryAccountNumber: 'F001', auxiliaryAccountLabel: 'Durand' },
      { code: '411000', debitCents: 1_687_50, creditCents: 0, auxiliaryAccountNumber: 'C001', auxiliaryAccountLabel: 'Acme Inc.' },
      { code: '512000', debitCents: 10_000_00, creditCents: 0 },
    ]
    const lines = openingCurrencyLines(opening, [item({}), item({ bookedCents: 475_00, foreignCents: 500_00 })])
    expect(lines).toEqual([
      opening[0],
      { code: '411000', debitCents: 950_00, creditCents: 0, auxiliaryAccountNumber: 'C001', auxiliaryAccountLabel: 'Acme Inc.', currencyAmountCents: 1_000_00, currencyCode: 'USD' },
      { code: '411000', debitCents: 475_00, creditCents: 0, auxiliaryAccountNumber: 'C001', auxiliaryAccountLabel: 'Acme Inc.', currencyAmountCents: 500_00, currencyCode: 'USD' },
      { code: '411000', debitCents: 262_50, creditCents: 0, auxiliaryAccountNumber: 'C001', auxiliaryAccountLabel: 'Acme Inc.' },
      opening[2],
    ])
    expect(total(lines)).toBe(total(opening))
  })

  it('carries a debt on the credit side, a payment not lettered on the other side, and several currencies', () => {
    const opening: OpeningCurrencyLine[] = [{ code: '401000', debitCents: 0, creditCents: 2_340_00, auxiliaryAccountNumber: 'F001', auxiliaryAccountLabel: 'Durand' }]
    const lines = openingCurrencyLines(opening, [
      item({ accountCode: '401000', auxiliaryAccountNumber: 'F001', bookedCents: -1_800_00, foreignCents: -2_000_00 }),
      item({ accountCode: '401000', auxiliaryAccountNumber: 'F001', bookedCents: 460_00, foreignCents: 500_00 }),
      item({ accountCode: '401000', auxiliaryAccountNumber: 'F001', currency: 'GBP', bookedCents: -1_000_00, foreignCents: -850_00 }),
    ])
    expect(lines.map((l) => [l.debitCents, l.creditCents, l.currencyCode ?? null, l.currencyAmountCents ?? null])).toEqual([
      [0, 1_000_00, 'GBP', 850_00],
      [0, 1_800_00, 'USD', 2_000_00],
      [460_00, 0, 'USD', 500_00],
    ])
    expect(total(lines)).toBe(-2_340_00)
  })

  it('matches an item without tiers to the line of the account without tiers only', () => {
    const opening: OpeningCurrencyLine[] = [
      { code: '164000', debitCents: 0, creditCents: 9_000_000_000_00 },
      { code: '411000', debitCents: 100_00, creditCents: 0, auxiliaryAccountNumber: 'C002', auxiliaryAccountLabel: 'Autre' },
    ]
    // Above 2^31 cents
    const lines = openingCurrencyLines(opening, [item({ accountCode: '164000', auxiliaryAccountNumber: null, bookedCents: -9_000_000_000_00, foreignCents: -10_000_000_000_00 })])
    expect(lines).toEqual([{ code: '164000', debitCents: 0, creditCents: 9_000_000_000_00, currencyAmountCents: 10_000_000_000_00, currencyCode: 'USD' }, opening[1]])
  })

  it('leaves in the rest an item whose foreign amount cannot be carried', () => {
    const opening: OpeningCurrencyLine[] = [{ code: '411000', debitCents: 500_00, creditCents: 0, auxiliaryAccountNumber: 'C001', auxiliaryAccountLabel: 'Acme Inc.' }]
    const untouched = openingCurrencyLines(opening, [item({ bookedCents: 0 }), item({ foreignCents: 0 }), item({ bookedCents: -10_00, foreignCents: 10_00 })])
    expect(untouched).toEqual(opening)
  })

  it('brings forward one line per currency beyond the limit of open items', () => {
    const opening: OpeningCurrencyLine[] = [{ code: '411000', debitCents: (MAX_OPENING_ITEMS + 1) * 95_00 + 10_00, creditCents: 0, auxiliaryAccountNumber: 'C001', auxiliaryAccountLabel: 'Acme Inc.' }]
    const many = Array.from({ length: MAX_OPENING_ITEMS + 1 }, () => item({ bookedCents: 95_00, foreignCents: 100_00 }))
    expect(openingCurrencyLines(opening, many.slice(1))).toHaveLength(MAX_OPENING_ITEMS + 1)
    const lines = openingCurrencyLines(opening, many)
    expect(lines.map((l) => [l.debitCents, l.currencyCode ?? null, l.currencyAmountCents ?? null])).toEqual([
      [(MAX_OPENING_ITEMS + 1) * 95_00, 'USD', (MAX_OPENING_ITEMS + 1) * 100_00],
      [10_00, null, null],
    ])
  })

  it('is read again as the same position by the next closing', () => {
    const opening: OpeningCurrencyLine[] = [{ code: '411000', debitCents: 1_400_00, creditCents: 0, auxiliaryAccountNumber: 'C001', auxiliaryAccountLabel: 'Acme Inc.' }]
    const lines = openingCurrencyLines(opening, [item({}), item({ bookedCents: 475_00, foreignCents: 500_00 })])
    const next = foreignPositions(
      lines.flatMap((l) =>
        l.currencyCode
          ? [line({ debitCents: l.debitCents, creditCents: l.creditCents, currencyAmountCents: l.currencyAmountCents ?? null, currency: l.currencyCode })]
          : [],
      ),
    )
    expect(next.positions).toEqual([position({ foreignCents: 1_500_00, bookedCents: 1_425_00 })])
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
