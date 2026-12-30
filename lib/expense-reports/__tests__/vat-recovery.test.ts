/**
 * Recoverable VAT of expense lines (lib/expense-reports/vat-recovery.ts).
 * Sources checked by each case:
 * - CGI art. 271, II, 1, a and CGI ann. II art. 242 nonies A: VAT is
 *   deducted on an invoice made out to the company;
 * - BOI-TVA-DECLA-30-20-20-20, § 130 to 150: a detailed receipt of 150 € HT
 *   at most is accepted;
 * - CGI ann. II art. 206, IV, 2 (version in force since 8 July 2024): 2°
 *   lodging of dirigeants and staff, 3° gifts (73 € TTC per beneficiary and
 *   per year, CGI ann. IV art. 28-00 A), 5° passenger transport;
 * - CGI art. 298, 4, 1°: 80 % of the VAT on petrol and diesel of passenger
 *   cars (a), 50 % on LPG and natural gas (c and d);
 * - CGI art. 293 B and 293 E: no deduction under the VAT franchise.
 */

import { describe, expect, it } from 'vitest'
import * as Cgi_298 from '@kledg/law/Cgi_298'
import * as Cgian4_28_00_a from '@kledg/law/Cgian4_28_00_a'
import * as Cibs_l221_38 from '@kledg/law/Cibs_l221_38'
import { UNIT, cents, date, money, textInForce } from '@kledg/law/valeurs'
import { recoverableVat, vatIncludedCents, giftMaxInclTaxCents, simplifiedReceiptMaxExclTaxCents } from '../vat-recovery'

/** The gift of very low value of CGI ann. IV art. 28-00 A on a day, as the module says it. */
function lowValueGift(asOf: string, valueInclVatCents: number): { ceilingCents: number; lowValue: boolean } {
  if (!textInForce(Cgian4_28_00_a, asOf)) throw new Error(`no gift rule on ${asOf}`)
  const r = Cgian4_28_00_a.cadeauTresFaibleValeur({ dateAppreciationIn: date(asOf), valeurToutesTaxesComprisesIn: money(valueInclVatCents) })
  return { ceilingCents: cents(r.plafond), lowValue: r.tresFaibleValeur }
}

type Fuel = 'petrol' | 'diesel' | 'lpg' | 'natural_gas'

/** The VAT on a fuel of an excluded car on a day: CIBS art. L221-38 from 2027, CGI art. 298, 4, 1° before. */
function fuelVatDeduction(asOf: string, fuel: Fuel, vatCents: number): { nonDeductiblePercent: number; deductibleCents: number } {
  const day = date(asOf)
  const pct = (d: { num: bigint; den: bigint }) => Number((d.num * BigInt(100)) / d.den)
  if (textInForce(Cibs_l221_38, day)) {
    const C = Cibs_l221_38.CategorieCarburant
    const category = { petrol: C.Essences, diesel: C.Gazoles, lpg: C.GazDePetrolesLiquefies, natural_gas: C.GazNaturels }[fuel]
    const r = Cibs_l221_38.deductionCarburant({ dateAppreciationIn: day, categorieIn: category(UNIT), vehiculeExcluIn: true, exceptionL221_39In: false, taxeIn: money(vatCents) })
    return { nonDeductiblePercent: pct(r.fractionNonDeductible), deductibleCents: cents(r.taxeDeductible) }
  }
  if (!textInForce(Cgi_298, day)) throw new Error(`no fuel rule on ${asOf}`)
  const K = Cgi_298.Carburant
  const carburant = { petrol: K.Essence, diesel: K.Gazole, lpg: K.GazDePetroleLiquefie, natural_gas: K.GazNaturel }[fuel]
  const r = Cgi_298.deductionCarburant({ dateAppreciationIn: day, carburantIn: carburant(UNIT), vehiculeExcluIn: true, horsLimitationIn: false, taxeIn: money(vatCents) })
  return { nonDeductiblePercent: pct(r.fractionNonDeductible), deductibleCents: cents(r.taxeDeductible) }
}
const FUEL_RECOVERY_PERCENT = 80
const GAS_FUEL_RECOVERY_PERCENT = 50

const base = { receiptKind: 'INVOICE' as const, vatExempt: false }

describe('recoverable VAT of an expense line', () => {
  it('recovers the whole VAT of a meal or supplies with an invoice in the company name (CGI art. 271, II, 1, a)', () => {
    expect(recoverableVat({ ...base, category: 'RECEPTION', amountInclTaxCents: 11_000, vatCents: 1_000 })).toEqual({ recoverableVatCents: 1_000, reason: 'full' })
    expect(recoverableVat({ ...base, category: 'SUPPLIES', amountInclTaxCents: 2_400, vatCents: 400 })).toEqual({ recoverableVatCents: 400, reason: 'full' })
  })

  it('accepts a detailed receipt up to 150 € HT, refuses it above (BOI-TVA-DECLA-30-20-20-20, § 130 to 150)', () => {
    expect(simplifiedReceiptMaxExclTaxCents('2026-06-01')).toBe(15_000)
    // 165 € TTC at 10 %: 150 € HT exactly, accepted
    expect(recoverableVat({ ...base, receiptKind: 'RECEIPT', category: 'MEALS', amountInclTaxCents: 16_500, vatCents: 1_500 }).recoverableVatCents).toBe(1_500)
    // 165,11 € TTC: 150,01 € HT, an invoice is needed
    expect(recoverableVat({ ...base, receiptKind: 'RECEIPT', category: 'MEALS', amountInclTaxCents: 16_511, vatCents: 1_510 })).toEqual({ recoverableVatCents: 0, reason: 'receipt-over-150' })
    expect(recoverableVat({ ...base, receiptKind: 'INVOICE', category: 'MEALS', amountInclTaxCents: 16_511, vatCents: 1_510 }).recoverableVatCents).toBe(1_510)
  })

  it('applies the 150 € HT tolerance to restaurant bills only, per bill (GAPS 149)', () => {
    // A supplies ticket is not an invoice, whatever its amount
    expect(recoverableVat({ ...base, receiptKind: 'RECEIPT', category: 'SUPPLIES', amountInclTaxCents: 2_400, vatCents: 400 })).toEqual({ recoverableVatCents: 0, reason: 'receipt-not-invoice' })
    // A completed toll or parking receipt is deductible with no ceiling (BOI-TVA-DED-40-40)
    expect(recoverableVat({ ...base, receiptKind: 'RECEIPT', category: 'TOLLS_PARKING', amountInclTaxCents: 24_000, vatCents: 4_000 }).recoverableVatCents).toBe(4_000)
    // One restaurant bill of 160 € HT typed on two lines (one per rate): 100 € HT and 60 € HT, both over
    expect(recoverableVat({ ...base, receiptKind: 'RECEIPT', category: 'MEALS', amountInclTaxCents: 11_000, vatCents: 1_000, receiptTotalExclTaxCents: 16_000 })).toEqual({ recoverableVatCents: 0, reason: 'receipt-over-150' })
  })

  it('says it does not know the receipt tolerance before the doctrine of 19 January 2022 (@kledg/law Cgian2_242_nonies_a.toleranceRestauration)', () => {
    expect(simplifiedReceiptMaxExclTaxCents('2021-06-01')).toBeNull()
    expect(recoverableVat({ ...base, receiptKind: 'RECEIPT', category: 'MEALS', amountInclTaxCents: 11_000, vatCents: 1_000, date: '2021-06-01' })).toEqual({ recoverableVatCents: 0, reason: 'unknown-rule' })
    expect(recoverableVat({ ...base, receiptKind: 'RECEIPT', category: 'MEALS', amountInclTaxCents: 11_000, vatCents: 1_000, date: '2022-01-19' }).recoverableVatCents).toBe(1_000)
    expect(recoverableVat({ ...base, receiptKind: 'INVOICE', category: 'MEALS', amountInclTaxCents: 11_000, vatCents: 1_000, date: '2021-06-01' }).recoverableVatCents).toBe(1_000)
  })

  it('recovers nothing without a receipt', () => {
    expect(recoverableVat({ ...base, receiptKind: 'NONE', category: 'SUPPLIES', amountInclTaxCents: 1_200, vatCents: 200 })).toEqual({ recoverableVatCents: 0, reason: 'no-receipt' })
  })

  it('never recovers the VAT of passenger transport (CGI ann. II art. 206, IV, 2, 5°), even with an invoice', () => {
    expect(recoverableVat({ ...base, category: 'TRANSPORT', amountInclTaxCents: 8_800, vatCents: 800 })).toEqual({ recoverableVatCents: 0, reason: 'passenger-transport' })
  })

  it('never recovers the VAT of lodging dirigeants or staff (CGI ann. II art. 206, IV, 2, 2°)', () => {
    expect(recoverableVat({ ...base, category: 'LODGING', amountInclTaxCents: 13_200, vatCents: 1_200 })).toEqual({ recoverableVatCents: 0, reason: 'staff-lodging' })
  })

  it('recovers the VAT of a gift up to 73 € TTC only (CGI ann. II art. 206, IV, 2, 3°; CGI ann. IV art. 28-00 A)', () => {
    expect(giftMaxInclTaxCents('2026-06-30')).toBe(7_300)
    expect(recoverableVat({ ...base, category: 'GIFTS', amountInclTaxCents: 7_300, vatCents: 1_217 }).recoverableVatCents).toBe(1_217)
    expect(recoverableVat({ ...base, category: 'GIFTS', amountInclTaxCents: 7_301, vatCents: 1_217 })).toEqual({ recoverableVatCents: 0, reason: 'gift-over-73' })
  })

  it('recovers 80 % of the VAT on the fuel of a passenger car, rounded to the cent (CGI art. 298, 4, 1°, a)', () => {
    expect(recoverableVat({ ...base, category: 'FUEL', amountInclTaxCents: 6_000, vatCents: 1_000 })).toEqual({ recoverableVatCents: 800, reason: 'fuel-80' })
    // 80 % of 12,33 € = 9,864 -> 9,86 €; of 0,13 € = 0,104 -> 0,10 €; of 0,07 € = 0,056 -> 0,06 €
    expect(recoverableVat({ ...base, category: 'FUEL', amountInclTaxCents: 7_398, vatCents: 1_233 }).recoverableVatCents).toBe(986)
    expect(recoverableVat({ ...base, category: 'FUEL', amountInclTaxCents: 78, vatCents: 13 }).recoverableVatCents).toBe(10)
    expect(recoverableVat({ ...base, category: 'FUEL', amountInclTaxCents: 42, vatCents: 7 }).recoverableVatCents).toBe(6)
  })

  it('recovers 50 % of the VAT on LPG and natural gas (CGI art. 298, 4, 1°, c and d)', () => {
    expect(recoverableVat({ ...base, category: 'FUEL_GAS', amountInclTaxCents: 6_000, vatCents: 1_000 })).toEqual({ recoverableVatCents: 500, reason: 'fuel-gas-50' })
    // 50 % of 0,13 € = 0,065: the non-deductible half is rounded up (0,07 €), 0,06 € is deducted
    expect(recoverableVat({ ...base, category: 'FUEL_GAS', amountInclTaxCents: 78, vatCents: 13 }).recoverableVatCents).toBe(6)
    expect(recoverableVat({ ...base, category: 'FUEL_GAS', amountInclTaxCents: 18_000_000_000, vatCents: 3_000_000_001 }).recoverableVatCents).toBe(1_500_000_000)
  })

  it('dates the gift ceiling: 65 € before 13 June 2016, 69 € until 11 June 2021, 73 € since', () => {
    expect(giftMaxInclTaxCents('2016-06-12')).toBe(6_500)
    expect(giftMaxInclTaxCents('2016-06-13')).toBe(6_900)
    expect(giftMaxInclTaxCents('2021-06-11')).toBe(6_900)
    expect(giftMaxInclTaxCents('2021-06-12')).toBe(7_300)
    expect(giftMaxInclTaxCents()).toBe(7_300)
    const gift = { ...base, category: 'GIFTS' as const, amountInclTaxCents: 7_000, vatCents: 1_167 }
    expect(recoverableVat({ ...gift, date: '2021-06-11' }).reason).toBe('gift-over-73')
    expect(recoverableVat({ ...gift, date: '2021-06-12' }).reason).toBe('gift-no-beneficiary')
    expect(recoverableVat({ ...gift, date: '2021-06-12', giftYearTotalInclTaxCents: 7_000 }).reason).toBe('full')
  })

  it('applies the ceiling to the gifts of the year to one beneficiary when it is named (CGI ann. IV art. 28-00 A)', () => {
    // https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000043644622: "par objet et par an pour un même bénéficiaire"
    const gift = { ...base, category: 'GIFTS' as const, amountInclTaxCents: 3_600, vatCents: 600, date: '2026-03-10' }
    // Without a beneficiary: the line alone, with a note
    expect(recoverableVat(gift)).toEqual({ recoverableVatCents: 600, reason: 'gift-no-beneficiary' })
    // 73 € in the year: allowed ("n'excède pas"); 73,01 €: nothing recovered
    expect(recoverableVat({ ...gift, giftYearTotalInclTaxCents: 7_300 })).toEqual({ recoverableVatCents: 600, reason: 'full' })
    expect(recoverableVat({ ...gift, giftYearTotalInclTaxCents: 7_301 })).toEqual({ recoverableVatCents: 0, reason: 'gift-year-over-ceiling' })
    // A line above the ceiling on its own stays refused for that reason
    expect(recoverableVat({ ...gift, amountInclTaxCents: 8_000, vatCents: 1_333, giftYearTotalInclTaxCents: 8_000 }).reason).toBe('gift-over-73')
    // Large totals stay exact
    expect(recoverableVat({ ...gift, giftYearTotalInclTaxCents: 3_000_000_000_000 }).reason).toBe('gift-year-over-ceiling')
    // The Catala rule reads the value of the year to the same beneficiary, at each version
    for (const [asOf, total] of [['2016-06-12', 6_500], ['2016-06-12', 6_501], ['2021-06-11', 6_900], ['2021-06-11', 6_901], ['2026-03-10', 7_300], ['2026-03-10', 7_301]] as const) {
      const law = lowValueGift(asOf, total)
      expect(recoverableVat({ ...gift, amountInclTaxCents: 1_200, vatCents: 200, date: asOf, giftYearTotalInclTaxCents: total }).recoverableVatCents > 0, `${asOf} ${total}`).toBe(law.lowValue)
    }
  })

  it('holds the figures of the Catala rules of @kledg/law (Cgi_298, Cibs_l221_38, Cgian4_28_00_a)', () => {
    for (const asOf of ['2026-06-01', '2027-06-01']) {
      for (const [fuel, percent] of [['petrol', FUEL_RECOVERY_PERCENT], ['diesel', FUEL_RECOVERY_PERCENT], ['lpg', GAS_FUEL_RECOVERY_PERCENT], ['natural_gas', GAS_FUEL_RECOVERY_PERCENT]] as const) {
        for (const vatCents of [7, 13, 1_000, 1_233, 3_000_000_001]) {
          const law = fuelVatDeduction(asOf, fuel, vatCents)
          expect(100 - law.nonDeductiblePercent, `${fuel} ${asOf}`).toBe(percent)
          const category = percent === FUEL_RECOVERY_PERCENT ? 'FUEL' : 'FUEL_GAS'
          const kledg = recoverableVat({ ...base, category, receiptKind: 'INVOICE', amountInclTaxCents: vatCents * 6, vatCents, date: asOf }).recoverableVatCents
          expect(kledg, `${fuel} ${vatCents}`).toBe(law.deductibleCents)
        }
      }
    }
    for (const asOf of ['2012-01-01', '2016-06-12', '2016-06-13', '2021-06-11', '2021-06-12', '2026-12-13', '2027-06-01']) {
      const law = lowValueGift(asOf, 7_000)
      expect(giftMaxInclTaxCents(asOf), asOf).toBe(law.ceilingCents)
    }
  })

  it('recovers nothing under the VAT franchise (CGI art. 293 B), nor on a mileage allowance or a line without VAT', () => {
    expect(recoverableVat({ ...base, vatExempt: true, category: 'SUPPLIES', amountInclTaxCents: 1_200, vatCents: 200 }).reason).toBe('franchise')
    expect(recoverableVat({ ...base, mileage: true, category: 'MILEAGE', amountInclTaxCents: 5_290, vatCents: 0 }).reason).toBe('no-vat')
    expect(recoverableVat({ ...base, category: 'POSTAGE', amountInclTaxCents: 1_000, vatCents: 0 }).reason).toBe('no-vat')
  })

  it('computes the VAT included in an amount at a rate, rounded half away from zero', () => {
    expect(vatIncludedCents(12_000, 2000)).toBe(2_000)
    expect(vatIncludedCents(11_000, 1000)).toBe(1_000)
    // 10,55 € at 5,5 %: 0,55 €
    expect(vatIncludedCents(1_055, 550)).toBe(55)
    // 1,00 € at 20 %: 0,1666 -> 0,17 €
    expect(vatIncludedCents(100, 2000)).toBe(17)
    expect(vatIncludedCents(1_000, 0)).toBe(0)
  })
})

// R3 QUAL-14: a toll or a parking ticket is not passenger transport; its VAT
// is deductible by the user (BOI-TVA-DED-40-40, § 30 and § 330), in an
// expense report as in simple mode (category peages-parking).
describe('tolls and parking', () => {
  it('a 12 € toll at 20 % recovers its 2 € of VAT, as simple mode does', async () => {
    const { findCategory } = await import('@/lib/simple/categories')
    const { buildPostingLines } = await import('@/lib/simple/posting')
    const expense = recoverableVat({ category: 'TOLLS_PARKING', receiptKind: 'RECEIPT', amountInclTaxCents: 1_200, vatCents: 200, vatExempt: false })
    expect(expense).toEqual({ recoverableVatCents: 200, reason: 'full' })
    const category = findCategory('peages-parking')!
    expect(buildPostingLines({ category, posting: category.posting, side: 'debit', amountCents: 1_200, recoveryRatio: null }).vatBookedCents).toBe(200)
    // Train, plane and taxi stay excluded (CGI ann. II art. 206, IV, 2, 5°)
    expect(recoverableVat({ category: 'TRANSPORT', receiptKind: 'RECEIPT', amountInclTaxCents: 1_100, vatCents: 100, vatExempt: false }).recoverableVatCents).toBe(0)
  })
})
