/**
 * Recoverable VAT of an expense report line. Pure module (it imports only
 * the category catalogue and the money rules of lib/invoices/amounts.ts, both pure): the line editor shows what the
 * server records.
 *
 * Rules, in order (the first that applies decides):
 *
 * 1. No VAT on the receipt, or a mileage allowance (a scale amount, not a
 *    purchase): nothing to recover.
 * 2. Company under the VAT franchise (CGI art. 293 B): it deducts no VAT
 *    (art. 293 E; CIBS art. L233-21 from 2027).
 * 3. Proof. VAT is deductible only when it appears on an invoice made out
 *    to the company (CGI art. 271, II, 1, a; CGI ann. II art. 242 nonies A
 *    for the mentions). Tolerance for small amounts: a detailed receipt
 *    (ticket) showing the rate and the VAT, of 150 € HT at most, on which
 *    the company adds its name and address, is accepted
 *    (BOI-TVA-DECLA-30-20-20-20, § 130 to 150). Without a receipt, or a
 *    ticket above 150 € HT: no recovery.
 * 4. Exclusions of CGI ann. II art. 206, IV, 2 (version in force since
 *    8 July 2024, Légifrance LEGIARTI000049904359), whose admission
 *    coefficient is nil:
 *    - 2°: goods and services "relatif à la fourniture à titre gratuit du
 *      logement des dirigeants ou du personnel": a hotel paid for an
 *      employee or a dirigeant on a trip (BOI-TVA-DED-30-30-10);
 *    - 5°: "transports de personnes et opérations accessoires" (train,
 *      plane, taxi, VTC), except transport companies and permanent
 *      contracts carrying staff to work (BOI-TVA-DED-30-30-30), which an
 *      expense report never is;
 *    - 3°: goods given away, except goods of very low value: 73 € TTC per
 *      beneficiary and per year since 12 June 2021, 69 € from 13 June 2016,
 *      65 € before (CGI ann. IV art. 28-00 A: "par objet et par an pour
 *      un même bénéficiaire"). A line is first checked alone, on its date.
 *      When it names its beneficiary (expense_lines.giftBeneficiary), the
 *      gifts of the calendar year to that beneficiary are added up
 *      (gift-ceiling.ts: this report and the validated ones) and the
 *      ceiling applies to that total; without one, the line alone is
 *      checked and the reason says so.
 *    In the current text 4° (alcohol advertising) is repealed; transport of
 *    persons is 5° and lodging 2°, as in BOI-TVA-DED-30-30-10 and -30.
 * 5. Fuel of a passenger car (CGI art. 298, 4, 1°; CIBS art. L221-38 from
 *    2027; BOI-TVA-DED-30-30-40): 80 % of the VAT on petrol and diesel is
 *    deductible (a), 50 % on LPG and natural gas (c and d). A company
 *    whose vehicle is a utility vehicle recovers 100 %: choose another
 *    category. Not handled: lubricants and aviation fuel (no deduction).
 * 6. Otherwise the whole VAT shown.
 *
 * Amounts are integer cents; the 80 % and 50 % shares are rounded half away
 * from zero.
 *
 * The figures of rules 4 (gift ceilings) and 5 (fuel shares) are checked
 * against the Catala rules of @kledg/law in the tests (lowValueGift,
 * fuelVatDeduction); this module stays free of that import because the
 * line editor, a client component, uses it.
 */

import { vatIncludedInCents } from '@/lib/invoices/amounts'
import { EXPENSE_CATEGORIES, type ExpenseCategory, type VatRule } from './categories'

/** Simplified receipts are accepted up to this amount excluding tax (BOI-TVA-DECLA-30-20-20-20, § 130). */
export const SIMPLIFIED_RECEIPT_MAX_EXCL_TAX_CENTS = 15_000

/** Gifts of very low value: 73 € TTC per beneficiary and per year (CGI ann. IV art. 28-00 A, in force since 12 June 2021). */
export const GIFT_MAX_INCL_TAX_CENTS = 7_300

/** The ceilings of CGI ann. IV art. 28-00 A by first day in force, latest first. */
const GIFT_CEILINGS: Array<{ from: string; cents: number }> = [
  { from: '2021-06-12', cents: GIFT_MAX_INCL_TAX_CENTS },
  { from: '2016-06-13', cents: 6_900 },
  { from: '0000-00-00', cents: 6_500 },
]

/** The gift ceiling on a day (yyyy-mm-dd); today's when no day is given. */
export function giftMaxInclTaxCents(date?: string): number {
  if (!date) return GIFT_MAX_INCL_TAX_CENTS
  return (GIFT_CEILINGS.find((c) => date >= c.from) ?? GIFT_CEILINGS[GIFT_CEILINGS.length - 1]).cents
}

/** Share of the VAT on fuel of passenger cars that is deductible, in percent (CGI art. 298, 4, 1°, a). */
export const FUEL_RECOVERY_PERCENT = 80

/** The same share for LPG and natural gas (CGI art. 298, 4, 1°, c and d). */
export const GAS_FUEL_RECOVERY_PERCENT = 50

export type ReceiptKind = 'NONE' | 'RECEIPT' | 'INVOICE'

export interface RecoveryInput {
  category: ExpenseCategory
  receiptKind: ReceiptKind
  amountInclTaxCents: number
  vatCents: number
  /** The company is under the VAT franchise (CGI art. 293 B); a partly exempt company applies its coefficient (amounts.ts). */
  vatExempt: boolean
  /** A mileage line: no VAT at all. */
  mileage?: boolean
  /** Day of the expense (yyyy-mm-dd): dates the gift ceiling; absent, today's ceiling. */
  date?: string
  /**
   * A gift with a named beneficiary: the gifts of the calendar year to that
   * beneficiary, this one included, TTC (gift-ceiling.ts). Absent or null:
   * the beneficiary is not given, the line is checked alone.
   */
  giftYearTotalInclTaxCents?: number | null
}

export type RecoveryReason =
  | 'full'
  | 'fuel-80'
  | 'fuel-gas-50'
  | 'no-vat'
  | 'franchise'
  | 'no-receipt'
  | 'receipt-over-150'
  | 'passenger-transport'
  | 'staff-lodging'
  | 'gift-over-73'
  | 'gift-year-over-ceiling'
  | 'gift-no-beneficiary'
  | 'coefficient'

export interface Recovery {
  recoverableVatCents: number
  reason: RecoveryReason
}

/** French explanation of each outcome, shown next to the line. */
export const RECOVERY_LABELS: Record<RecoveryReason, string> = {
  full: 'TVA récupérable',
  'fuel-80': 'TVA récupérable à 80 % (carburant d’un véhicule de tourisme, CGI art. 298)',
  'fuel-gas-50': 'TVA récupérable à 50 % (GPL ou gaz naturel d’un véhicule de tourisme, CGI art. 298)',
  'no-vat': 'Sans TVA',
  franchise: 'Société en franchise en base\u00a0: TVA non récupérable (CGI art. 293 E)',
  'no-receipt': 'Sans justificatif\u00a0: TVA non récupérable',
  'receipt-over-150': 'Ticket au-delà de 150 € HT\u00a0: une facture au nom de la société est nécessaire pour récupérer la TVA',
  'passenger-transport': 'Transport de personnes\u00a0: TVA non récupérable (CGI ann. II art. 206, IV, 2, 5°)',
  'staff-lodging': 'Hébergement des dirigeants ou du personnel\u00a0: TVA non récupérable (CGI ann. II art. 206, IV, 2, 2°)',
  'gift-over-73': 'Cadeau au-delà du plafond des biens de très faible valeur (73 € TTC par bénéficiaire et par an depuis le 12 juin 2021)\u00a0: TVA non récupérable (CGI ann. II art. 206, IV, 2, 3°)',
  'gift-year-over-ceiling':
    'Cadeaux de l’année à ce bénéficiaire au-delà du plafond des biens de très faible valeur (73 € TTC par an pour un même bénéficiaire, notes validées comprises)\u00a0: TVA non récupérable (CGI ann. IV art. 28-00 A\u00a0; CGI ann. II art. 206, IV, 2, 3°)',
  'gift-no-beneficiary':
    'TVA récupérable si les cadeaux de l’année à ce bénéficiaire ne dépassent pas 73 € TTC (CGI ann. IV art. 28-00 A)\u00a0: indiquez le bénéficiaire pour que Kledg les additionne',
  coefficient: 'TVA récupérable au coefficient de déduction de la société (CGI ann. II art. 205 et 206)',
}

/** n x percent / 100 rounded half away from zero, n >= 0. */
function percentOf(n: number, percent: number): number {
  return Math.floor((n * percent * 2 + 100) / 200)
}

export function recoverableVat(input: RecoveryInput): Recovery {
  return recoverableVatByRule(EXPENSE_CATEGORIES[input.category].vatRule, input)
}

/**
 * The same rules for a VAT rule rather than an expense category: the simple
 * mode categories (lib/simple/categories.ts) carry their own rule.
 */
export function recoverableVatByRule(vatRule: VatRule, input: Omit<RecoveryInput, 'category'>): Recovery {
  if (input.mileage || input.vatCents <= 0) return { recoverableVatCents: 0, reason: 'no-vat' }
  if (input.vatExempt) return { recoverableVatCents: 0, reason: 'franchise' }
  if (input.receiptKind === 'NONE') return { recoverableVatCents: 0, reason: 'no-receipt' }
  if (input.receiptKind === 'RECEIPT' && input.amountInclTaxCents - input.vatCents > SIMPLIFIED_RECEIPT_MAX_EXCL_TAX_CENTS) {
    return { recoverableVatCents: 0, reason: 'receipt-over-150' }
  }
  switch (vatRule) {
    case 'passenger-transport':
      return { recoverableVatCents: 0, reason: 'passenger-transport' }
    case 'staff-lodging':
      return { recoverableVatCents: 0, reason: 'staff-lodging' }
    case 'gift': {
      const ceiling = giftMaxInclTaxCents(input.date)
      if (input.amountInclTaxCents > ceiling) return { recoverableVatCents: 0, reason: 'gift-over-73' }
      const yearTotal = input.giftYearTotalInclTaxCents
      if (yearTotal === undefined || yearTotal === null) return { recoverableVatCents: input.vatCents, reason: 'gift-no-beneficiary' }
      if (yearTotal > ceiling) return { recoverableVatCents: 0, reason: 'gift-year-over-ceiling' }
      return { recoverableVatCents: input.vatCents, reason: 'full' }
    }
    case 'fuel':
      return { recoverableVatCents: percentOf(input.vatCents, FUEL_RECOVERY_PERCENT), reason: 'fuel-80' }
    case 'fuel-gas':
      return { recoverableVatCents: percentOf(input.vatCents, GAS_FUEL_RECOVERY_PERCENT), reason: 'fuel-gas-50' }
    case 'none':
      return { recoverableVatCents: 0, reason: 'no-vat' }
    default:
      return { recoverableVatCents: input.vatCents, reason: 'full' }
  }
}

/**
 * VAT included in an amount at a rate (basis points): TTC x rate / (1 + rate),
 * rounded half away from zero, signed (lib/invoices/amounts.ts
 * vatIncludedInCents, the one rule). What the editor proposes from the TTC.
 */
export function vatIncludedCents(amountInclTaxCents: number, rateBp: number): number {
  return vatIncludedInCents(amountInclTaxCents, rateBp)
}

/** A VAT typed from a receipt may differ from the computed one by rounding per item: 2 cents at most. */
export const VAT_TOLERANCE_CENTS = 2
