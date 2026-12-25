/**
 * Categories of expense report lines: the label shown, the expense account
 * proposed (PCG art. 1121-1, liste des comptes) and the VAT rule that applies
 * (vat-recovery.ts), with what a receipt proves for it. Pure module (its
 * imports are pure, the amounts and accounts are those of @kledg/law): the
 * line editor and the server share it.
 *
 * Accounts (PCG, classe 6):
 * - 6251 Voyages et déplacements: train, plane, taxi, tolls and parking,
 *   and the mileage allowances (indemnités kilométriques);
 * - 6256 Missions: hotel and meals of a business trip;
 * - 6257 Réceptions: meals and receptions with customers or partners;
 * - 6061 Fournitures non stockables (eau, énergie): fuel;
 * - 6064 Fournitures administratives: small office supplies;
 * - 626 Frais postaux et de télécommunications;
 * - 6234 Cadeaux à la clientèle.
 */

import * as Cgi298 from '@kledg/law/Cgi_298'
import * as Cgian2242noniesA from '@kledg/law/Cgian2_242_nonies_a'
import * as Cgian42800A from '@kledg/law/Cgian4_28_00_a'
import * as CibsL22138 from '@kledg/law/Cibs_l221_38'
import { UNIT, cents, date, money, textInForce } from '@kledg/law/valeurs'
import { compteDuPlan } from '@kledg/law/Pcg_1121_1'
import { accountNumberIn } from '@/lib/accounting/pcg-labels'
import { isAccountCode } from '@/lib/accounting/account-code'

export type ExpenseCategory =
  | 'TRANSPORT'
  | 'TOLLS_PARKING'
  | 'LODGING'
  | 'MEALS'
  | 'RECEPTION'
  | 'FUEL'
  | 'FUEL_GAS'
  | 'SUPPLIES'
  | 'POSTAGE'
  | 'GIFTS'
  | 'MILEAGE'
  | 'OTHER'

/** How the VAT of a category is recovered (vat-recovery.ts gives the sources). */
export type VatRule = 'standard' | 'passenger-transport' | 'staff-lodging' | 'fuel' | 'fuel-gas' | 'gift' | 'none'

/**
 * What a receipt (ticket) proves for the VAT of a category (vat-recovery.ts):
 * - 'restaurant-bill': a restaurant bill of 150 € HT at most completed with
 *   the company's name (BOI-TVA-DECLA-30-20-20-20, § 130 to 150);
 * - 'completed-receipt': a toll or parking receipt completed with the
 *   user's identification (BOI-TVA-DED-40-40, § 30 and § 330);
 * - 'invoice': nothing, an invoice is needed (CGI art. 271, II).
 */
export type ReceiptRule = 'restaurant-bill' | 'completed-receipt' | 'invoice'

export interface CategoryDefinition {
  label: string
  /** PCG account proposed; null: the line must carry its own account. */
  account: string | null
  vatRule: VatRule
  receipt: ReceiptRule
  /** Short help shown under the category in the line editor. */
  hint: string
}

const today = () => new Date().toISOString().slice(0, 10)

/** First day of the list of accounts of PCG art. 1121-1 that Kledg reads. */
const PCG_LIST_DAY = '2025-01-01'

/** An account of the list of PCG art. 1121-1 (`Pcg_1121_1.compteDuPlan`); throws on a number the list does not hold. */
function listed(code: string): string {
  const account = compteDuPlan({ dateAppreciationIn: date(PCG_LIST_DAY), numeroIn: accountNumberIn(code) })
  if (!account.applicable || !account.dansLaListe) throw new Error(`${code} is not in the list of PCG art. 1121-1`)
  return code
}

/** Whole euros in French. */
const euros = (cents: number) => `${Math.round(cents / 100)}\u00a0€`

/** Today's ceiling of a restaurant bill, HT (BOI-TVA-DECLA-30-20-20-20, @kledg/law Cgian2_242_nonies_a.toleranceRestauration). */
function restaurantCeiling(): string {
  const law = Cgian2242noniesA.toleranceRestauration({ dateAppreciationIn: date(today()), montantHorsTaxeIn: money(0), identificationInscriteParLeClientIn: true })
  return law.applicable ? `${euros(cents(law.seuil))} HT` : 'au plafond'
}

/** Today's deductible share of the VAT on a fuel of a passenger car, in percent (CGI art. 298, 4, 1°; CIBS art. L221-38 from 2027). */
function fuelShare(fuel: 'petrol' | 'lpg'): string {
  const asOf = date(today())
  const share = (d: { num: bigint; den: bigint }) => `à ${100 - Number((d.num * BigInt(100)) / d.den)}\u00a0%`
  // LAW-IN-KLEDG: VAT on fuel, CIBS art. L221-38 from 2027, CGI art. 298, 4, 1° before (whose last wording LEGI gives no end)
  if (textInForce(CibsL22138, asOf)) {
    const C = CibsL22138.CategorieCarburant
    return share(CibsL22138.deductionCarburant({ dateAppreciationIn: asOf, categorieIn: (fuel === 'petrol' ? C.Essences : C.GazDePetrolesLiquefies)(UNIT), vehiculeExcluIn: true, exceptionL221_39In: false, taxeIn: money(10_000) }).fractionNonDeductible)
  }
  if (!textInForce(Cgi298, asOf)) return 'en partie'
  const K = Cgi298.Carburant
  return share(Cgi298.deductionCarburant({ dateAppreciationIn: asOf, carburantIn: (fuel === 'petrol' ? K.Essence : K.GazDePetroleLiquefie)(UNIT), vehiculeExcluIn: true, horsLimitationIn: false, taxeIn: money(10_000) }).fractionNonDeductible)
}

/** Today's ceiling of gifts of very low value, TTC (CGI ann. IV art. 28-00 A, @kledg/law Cgian4_28_00_a). */
function giftCeiling(): string {
  const asOf = date(today())
  if (!textInForce(Cgian42800A, asOf)) return 'le plafond'
  return `${euros(cents(Cgian42800A.cadeauTresFaibleValeur({ dateAppreciationIn: asOf, valeurToutesTaxesComprisesIn: money(0) }).plafond))} TTC`
}

export const EXPENSE_CATEGORIES: Record<ExpenseCategory, CategoryDefinition> = {
  TRANSPORT: {
    label: 'Transport (train, avion, taxi, VTC)',
    account: listed('6251'),
    vatRule: 'passenger-transport',
    receipt: 'invoice',
    hint: 'TVA non récupérable sur le transport de personnes.',
  },
  // Tolls and parking are not passenger transport: their VAT is deductible by the user under the usual
  // conditions (BOI-TVA-DED-40-40 § 30 for parking, § 330 for motorway tolls, the deduction being
  // "strictement subordonnée à la mention par l'usager de son identification complète" on the receipt),
  // as simple mode and the rules library book them
  TOLLS_PARKING: {
    label: 'Péages et parking',
    account: listed('6251'),
    vatRule: 'standard',
    receipt: 'completed-receipt',
    hint: 'TVA récupérable avec le reçu de péage ou de parking complété au nom de la société.',
  },
  LODGING: {
    label: 'Hébergement (hôtel)',
    account: listed('6256'),
    vatRule: 'staff-lodging',
    receipt: 'invoice',
    hint: 'TVA non récupérable sur l’hébergement des dirigeants et du personnel.',
  },
  MEALS: {
    label: 'Repas en déplacement',
    account: listed('6256'),
    vatRule: 'standard',
    receipt: 'restaurant-bill',
    hint: `TVA récupérable avec une facture, ou une note de restaurant de ${restaurantCeiling()} au plus complétée au nom de la société.`,
  },
  RECEPTION: {
    label: 'Repas d’affaires et réceptions',
    account: listed('6257'),
    vatRule: 'standard',
    receipt: 'restaurant-bill',
    hint: `TVA récupérable avec une facture, ou une note de restaurant de ${restaurantCeiling()} au plus complétée au nom de la société.`,
  },
  FUEL: {
    label: 'Carburant (véhicule de tourisme)',
    account: listed('6061'),
    vatRule: 'fuel',
    receipt: 'invoice',
    hint: `TVA récupérable ${fuelShare('petrol')} sur l’essence et le gazole d’un véhicule de tourisme, avec une facture.`,
  },
  FUEL_GAS: {
    label: 'Carburant GPL ou gaz naturel (véhicule de tourisme)',
    account: listed('6061'),
    vatRule: 'fuel-gas',
    receipt: 'invoice',
    hint: `TVA récupérable ${fuelShare('lpg')} sur le GPL et le gaz naturel d’un véhicule de tourisme, avec une facture.`,
  },
  SUPPLIES: {
    label: 'Petites fournitures',
    account: listed('6064'),
    vatRule: 'standard',
    receipt: 'invoice',
    hint: 'Fournitures de bureau et petit matériel.',
  },
  POSTAGE: {
    label: 'Frais postaux et télécommunications',
    account: listed('626'),
    vatRule: 'standard',
    receipt: 'invoice',
    hint: 'Affranchissement, téléphone, internet.',
  },
  GIFTS: {
    label: 'Cadeaux à la clientèle',
    account: listed('6234'),
    vatRule: 'gift',
    receipt: 'invoice',
    hint: `TVA récupérable jusqu’à ${giftCeiling()} par bénéficiaire et par an\u00a0: une ligne par bénéficiaire.`,
  },
  MILEAGE: {
    label: 'Indemnités kilométriques',
    account: listed('6251'),
    vatRule: 'none',
    receipt: 'invoice',
    hint: 'Barème kilométrique de l’année, sans TVA.',
  },
  OTHER: {
    label: 'Autre dépense',
    account: null,
    vatRule: 'standard',
    receipt: 'invoice',
    hint: 'Choisissez le compte de charge de la dépense.',
  },
}

export const EXPENSE_CATEGORY_KEYS = Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[]

/** Categories offered on an expense line (mileage has its own line type). */
export const EXPENSE_LINE_CATEGORIES = EXPENSE_CATEGORY_KEYS.filter((key) => key !== 'MILEAGE')

/**
 * Whether `code` can be the expense account of a line: a charge (class 6,
 * at least three characters) in the one account number format
 * (lib/accounting/account-code.ts). A fixed asset bought by an employee is
 * an invoice of its own (its VAT goes to 44562, not 44566).
 */
export function isExpenseAccountCode(code: string): boolean {
  return isAccountCode(code) && code.startsWith('6') && code.length >= 3
}
