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
 *    for the mentions). A receipt (ticket) is not an invoice, with two
 *    exceptions, by category (categories.ts `receipt`):
 *    - a restaurant bill (meals, receptions) of 150 € HT at most, on which
 *      the company writes its name and address (BOI-TVA-DECLA-30-20-20-20,
 *      § 130 to 150, `restaurantBillTolerance` of @kledg/law, from its
 *      publication of 19 January 2022). The ceiling is per bill: the lines
 *      of one receipt (same attachment or reference, one line per rate)
 *      are added up (receiptTotalExclTaxCents);
 *    - a toll or parking receipt completed with the user's identification
 *      (BOI-TVA-DED-40-40, § 30 and § 330), with no ceiling.
 *    Without a receipt, a ticket of another category, or a restaurant bill
 *    above the ceiling: no recovery.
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
 * Amounts are integer cents. The gift ceilings of rule 4 and the fuel
 * shares of rule 5 are the Catala rules of @kledg/law (lowValueGift,
 * fuelVatDeduction), read on the day of the line: the deductible share is
 * what is left once the non-deductible share is rounded to the cent. A day
 * the law holds no rule for recovers nothing, and says so ('unknown-rule').
 */

import { franchiseOperationExemption, fuelVatDeduction, lowValueGift, restaurantBillTolerance, vatDeductionExclusion } from '@kledg/law'
import { vatIncludedInCents } from '@/lib/invoices/amounts'
import { EXPENSE_CATEGORIES, type ExpenseCategory, type ReceiptRule, type VatRule } from './categories'

const today = () => new Date().toISOString().slice(0, 10)

/**
 * The tolerance of the restaurant bill (BOI-TVA-DECLA-30-20-20-20, § 130
 * to 150, @kledg/law `restaurantBillTolerance`): up to 150 € HT per bill,
 * the company writes its own name and address on it and deducts the VAT.
 * 'over' above the ceiling, 'unknown' on a day the law holds no version of
 * the doctrine (before 19 January 2022).
 */
function restaurantBill(billExclVatCents: number, date: string | undefined): 'accepted' | 'over' | 'unknown' {
  const law = restaurantBillTolerance({ asOf: date ?? today(), amountExclVatCents: Math.max(billExclVatCents, 0), customerIdentifiedThemselves: true })
  if (!law.applicable) return 'unknown'
  return law.toleranceApplies && law.identificationSufficientToDeduct ? 'accepted' : 'over'
}

/** The ceiling of the detailed receipt on a day, HT (BOI-TVA-DECLA-30-20-20-20, § 130); null before the doctrine Kledg holds (19 January 2022). */
export function simplifiedReceiptMaxExclTaxCents(date?: string): number | null {
  const law = restaurantBillTolerance({ asOf: date ?? today(), amountExclVatCents: 0, customerIdentifiedThemselves: true })
  return law.applicable ? law.ceilingCents : null
}

/**
 * The ceiling of gifts of very low value on a day (yyyy-mm-dd), TTC per
 * beneficiary and per year (CGI ann. IV art. 28-00 A, @kledg/law
 * `lowValueGift`); today's when no day is given; null on a day before the
 * first version Kledg holds (2011).
 */
export function giftMaxInclTaxCents(date?: string): number | null {
  const law = lowValueGift({ asOf: date ?? today(), valueInclVatCents: 0 })
  return law.applicable ? law.ceilingCents : null
}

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
  /** What a receipt (ticket) proves for this kind of expense (categories.ts); default 'invoice': a ticket proves nothing. */
  receiptRule?: ReceiptRule
  /**
   * A receipt line: the amount HT of the whole receipt it belongs to (its
   * lines at every rate, amounts.ts); absent or null, the line alone.
   */
  receiptTotalExclTaxCents?: number | null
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
  | 'receipt-not-invoice'
  | 'passenger-transport'
  | 'staff-lodging'
  | 'gift-over-73'
  | 'gift-year-over-ceiling'
  | 'gift-no-beneficiary'
  | 'coefficient'
  | 'unknown-rule'

export interface Recovery {
  recoverableVatCents: number
  reason: RecoveryReason
}

/** Whole euros in French ("150 €", "1 000 €"). */
function euros(cents: number): string {
  return `${Math.round(cents / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}\u00a0€`
}

/** The VAT share of a fuel deductible today, in percent (@kledg/law fuelVatDeduction), for the copy; null when the law holds no rule today. */
function fuelPercent(fuel: 'petrol' | 'lpg'): number | null {
  const law = fuelVatDeduction({ asOf: today(), fuel, excludedVehicle: true, vatCents: 10_000 })
  return law.applicable ? 100 - law.nonDeductiblePercent : null
}

const percent = (value: number | null) => (value === null ? 'en partie' : `à ${value}\u00a0%`)
const restaurantCeiling = simplifiedReceiptMaxExclTaxCents()
const giftCeiling = giftMaxInclTaxCents()
const restaurantCeilingText = restaurantCeiling === null ? 'le plafond' : `${euros(restaurantCeiling)} HT`
const giftCeilingText = giftCeiling === null ? 'le plafond' : `${euros(giftCeiling)} TTC`

/** French explanation of each outcome, shown next to the line; the amounts and shares are those of @kledg/law today. */
export const RECOVERY_LABELS: Record<RecoveryReason, string> = {
  full: 'TVA récupérable',
  'fuel-80': `TVA récupérable ${percent(fuelPercent('petrol'))} (carburant d’un véhicule de tourisme, CGI art. 298)`,
  'fuel-gas-50': `TVA récupérable ${percent(fuelPercent('lpg'))} (GPL ou gaz naturel d’un véhicule de tourisme, CGI art. 298)`,
  'no-vat': 'Sans TVA',
  franchise: 'Société en franchise en base\u00a0: TVA non récupérable (CGI art. 293 E)',
  'no-receipt': 'Sans justificatif\u00a0: TVA non récupérable',
  'receipt-over-150': `Note de restaurant au-delà de ${restaurantCeilingText}\u00a0: une facture au nom de la société est nécessaire pour récupérer la TVA`,
  'receipt-not-invoice': 'Ticket de caisse\u00a0: une facture au nom de la société est nécessaire pour récupérer la TVA (CGI art. 271, II)',
  'passenger-transport': 'Transport de personnes\u00a0: TVA non récupérable (CGI ann. II art. 206, IV, 2, 5°)',
  'staff-lodging': 'Hébergement des dirigeants ou du personnel\u00a0: TVA non récupérable (CGI ann. II art. 206, IV, 2, 2°)',
  'gift-over-73': `Cadeau au-delà du plafond des biens de très faible valeur (${giftCeilingText} par bénéficiaire et par an)\u00a0: TVA non récupérable (CGI ann. II art. 206, IV, 2, 3°)`,
  'gift-year-over-ceiling': `Cadeaux de l’année à ce bénéficiaire au-delà du plafond des biens de très faible valeur (${giftCeilingText} par an pour un même bénéficiaire, notes validées comprises)\u00a0: TVA non récupérable (CGI ann. IV art. 28-00 A\u00a0; CGI ann. II art. 206, IV, 2, 3°)`,
  'gift-no-beneficiary': `TVA récupérable si les cadeaux de l’année à ce bénéficiaire ne dépassent pas ${giftCeilingText} (CGI ann. IV art. 28-00 A)\u00a0: indiquez le bénéficiaire pour que Kledg les additionne`,
  coefficient: 'TVA récupérable au coefficient de déduction de la société (CGI ann. II art. 205 et 206)',
  'unknown-rule': 'Kledg ne connaît pas la règle de récupération de cette TVA à la date de la dépense\u00a0: TVA non récupérée',
}

/** The deductible VAT on the fuel of a passenger car (CGI art. 298, 4, 1°; CIBS art. L221-38 from 2027), from @kledg/law; null when no rule is held for the day. */
function fuelDeductible(vatCents: number, fuel: 'petrol' | 'lpg', date: string | undefined): number | null {
  const law = fuelVatDeduction({ asOf: date ?? today(), fuel, excludedVehicle: true, vatCents })
  return law.applicable ? law.deductibleCents : null
}

/**
 * A company under the franchise deducts no VAT: from 2027 its operations
 * fall under the exonération dérogatoire of CIBS art. L233-21 (@kledg/law
 * franchiseOperationExemption), which opens no right to deduct.
 */
function franchiseBarsDeduction(date: string | undefined): boolean {
  const law = franchiseOperationExemption({ asOf: date ?? today(), underFrenchFranchise: true })
  if (law.applicable) return law.derogatoryExemption
  // LAW-MISSING: no deduction for a company under the franchise before 2027, CGI art. 293 E ("ne peuvent pas opérer la déduction")
  return true
}

export function recoverableVat(input: RecoveryInput): Recovery {
  const category = EXPENSE_CATEGORIES[input.category]
  return recoverableVatByRule(category.vatRule, { receiptRule: category.receipt, ...input })
}

/**
 * The same rules for a VAT rule rather than an expense category: the simple
 * mode categories (lib/simple/categories.ts) carry their own rule.
 */
export function recoverableVatByRule(vatRule: VatRule, input: Omit<RecoveryInput, 'category'>): Recovery {
  if (input.mileage || input.vatCents <= 0) return { recoverableVatCents: 0, reason: 'no-vat' }
  if (input.vatExempt && franchiseBarsDeduction(input.date)) return { recoverableVatCents: 0, reason: 'franchise' }
  if (input.receiptKind === 'NONE') return { recoverableVatCents: 0, reason: 'no-receipt' }
  if (input.receiptKind === 'RECEIPT') {
    const rule = input.receiptRule ?? 'invoice'
    if (rule === 'invoice') return { recoverableVatCents: 0, reason: 'receipt-not-invoice' }
    if (rule === 'restaurant-bill') {
      const tolerance = restaurantBill(input.receiptTotalExclTaxCents ?? input.amountInclTaxCents - input.vatCents, input.date)
      if (tolerance === 'unknown') return { recoverableVatCents: 0, reason: 'unknown-rule' }
      if (tolerance === 'over') return { recoverableVatCents: 0, reason: 'receipt-over-150' }
    }
  }
  switch (vatRule) {
    // Excluded from the right of deduction (CGI ann. II art. 206, IV, 2, 5° and 2°, @kledg/law vatDeductionExclusion)
    case 'passenger-transport':
    case 'staff-lodging': {
      const law = vatDeductionExclusion({ asOf: input.date ?? today(), expense: { kind: vatRule === 'passenger-transport' ? 'passenger_transport' : 'free_lodging' } })
      if (!law.applicable) return { recoverableVatCents: 0, reason: 'unknown-rule' }
      if (law.excluded) return { recoverableVatCents: 0, reason: vatRule }
      return { recoverableVatCents: input.vatCents, reason: 'full' }
    }
    case 'gift': {
      const ceiling = giftMaxInclTaxCents(input.date)
      if (ceiling === null) return { recoverableVatCents: 0, reason: 'unknown-rule' }
      if (input.amountInclTaxCents > ceiling) return { recoverableVatCents: 0, reason: 'gift-over-73' }
      const yearTotal = input.giftYearTotalInclTaxCents
      if (yearTotal === undefined || yearTotal === null) return { recoverableVatCents: input.vatCents, reason: 'gift-no-beneficiary' }
      if (yearTotal > ceiling) return { recoverableVatCents: 0, reason: 'gift-year-over-ceiling' }
      return { recoverableVatCents: input.vatCents, reason: 'full' }
    }
    case 'fuel': {
      const deductible = fuelDeductible(input.vatCents, 'petrol', input.date)
      return deductible === null ? { recoverableVatCents: 0, reason: 'unknown-rule' } : { recoverableVatCents: deductible, reason: 'fuel-80' }
    }
    case 'fuel-gas': {
      const deductible = fuelDeductible(input.vatCents, 'lpg', input.date)
      return deductible === null ? { recoverableVatCents: 0, reason: 'unknown-rule' } : { recoverableVatCents: deductible, reason: 'fuel-gas-50' }
    }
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
