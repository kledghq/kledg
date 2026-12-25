/**
 * Rules of provisions and impairments on plain values (pure module, usable
 * by the client; it calls @kledg/law by named imports): the allowance accounts of each category, the dotation and
 * reprise accounts a movement goes to, the movement that brings an
 * allowance to the balance required at a closing, the impairment of a fixed
 * asset from its current value and the base of a doubtful receivable.
 *
 * A provision for risks and charges and an impairment work the same way in
 * the books: an allowance account with a credit balance (15, 29, 39, 49,
 * 59) is adjusted at each closing, by a dotation (debit 68, credit the
 * allowance) when more is needed, by a reprise (debit the allowance, credit
 * 78) when less is.
 *
 * Sources:
 * - Code de commerce art. L123-20: the accounts are prudent; provisions and
 *   impairments are booked even when there is no profit.
 * - PCG art. 322-1 et seq. (ANC 2014-03): a provision is a liability whose
 *   timing or amount is not fixed precisely; it is booked when an obligation
 *   exists at the closing date and will probably or certainly cause an
 *   outflow without equivalent consideration, for the best estimate of that
 *   outflow, and its amount is reviewed at each closing.
 * - PCG art. 214-15 et seq.: at each closing, an asset whose current value
 *   (the higher of its market value and its value in use) falls below its
 *   net book value is written down to that value; the impairment is
 *   reversed when the reasons for it cease, except for goodwill (fonds
 *   commercial), whose impairments are never reversed (art. 214-19).
 * - Chart of accounts of the PCG as amended by ANC 2022-06 (fiscal years
 *   from 1 January 2025, lib/accounting/pcg-data.ts): 151 provisions pour
 *   risques, 152 provisions pour charges, 29, 39, 49, 59 dépréciations,
 *   681/686/687 dotations, 781/786/787 reprises. The codes of the former
 *   chart (153 to 158) no longer exist.
 * - CGI art. 39, 1-5° and 2: the tax deductibility of the dotations, by the
 *   nature of the provision, is in tax.ts (`provisionDeductibility` of
 *   @kledg/law). BOFiP BOI-BIC-PROV-20-10 (conditions de fond) and
 *   BOI-BIC-PROV-20-20 (conditions de forme).
 * - The VAT collected on a sale that is cancelled, or whose receivable
 *   becomes definitively irrecoverable, is taken back, so a doubtful
 *   receivable is written down on its amount excluding tax. Until
 *   2026-12-31: CGI art. 272, 1
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031817248).
 *   From 2027-01-01: CIBS art. L214-12 (cancelled sale,
 *   https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525629)
 *   and L214-14 (irrecoverable receivable,
 *   https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525625);
 *   the liquidation judiciaire stays under CGI art. 272, 1, second
 *   paragraph. The conditions are lostReceivableVat below.
 */

import { subdivision } from '@kledg/law/Pcg_1131_1'
import * as Cgi272 from '@kledg/law/Cgi_272'
import * as CibsL21412 from '@kledg/law/Cibs_l214_12'
import * as CibsL21414 from '@kledg/law/Cibs_l214_14'
import { cents, date, money, UNIT } from '@kledg/law/valeurs'
import { compteDuRole, Role } from '@kledg/law/Pcg_1121_1'
import * as Pcg_1211_15 from '@kledg/law/Pcg_1211_15'
import * as Pcg_1212_28 from '@kledg/law/Pcg_1212_28'
import * as Pcg_1212_29 from '@kledg/law/Pcg_1212_29'
import * as Pcg_1213_39 from '@kledg/law/Pcg_1213_39'
import * as Pcg_1214_49 from '@kledg/law/Pcg_1214_49'
import * as Pcg_1215_59 from '@kledg/law/Pcg_1215_59'
import { compteCredite, dotation, Element, ObjetDeLaDotation } from '@kledg/law/Pcg_1221_68'
import { reprise } from '@kledg/law/Pcg_1222_78'
import { depreciation } from '@kledg/law/Pcg_214_17'
import { mouvementDeDepreciation } from '@kledg/law/Pcg_214_19'
import { comptesDeCorrection } from '@kledg/law/Pcg_821_1'
import { currentChartDay, listed, listedAccount, listedSubdivision, subdivisionOfIn } from '@/lib/accounting/pcg-labels'

export const PROVISION_CATEGORIES = ['RISK_CHARGE', 'FIXED_ASSET', 'INVENTORY', 'RECEIVABLE', 'SECURITY'] as const
export type ProvisionCategory = (typeof PROVISION_CATEGORIES)[number]

export const PROVISION_NATURES = ['OPERATING', 'FINANCIAL', 'EXCEPTIONAL'] as const
export type ProvisionNature = (typeof PROVISION_NATURES)[number]

export const CATEGORY_LABELS: Record<ProvisionCategory, string> = {
  RISK_CHARGE: 'Provision pour risques et charges',
  FIXED_ASSET: 'Dépréciation d\'une immobilisation',
  INVENTORY: 'Dépréciation des stocks',
  RECEIVABLE: 'Dépréciation d\'une créance',
  SECURITY: 'Dépréciation de valeurs mobilières',
}

export const NATURE_LABELS: Record<ProvisionNature, string> = {
  OPERATING: 'Exploitation',
  FINANCIAL: 'Financier',
  EXCEPTIONAL: 'Exceptionnel',
}

export interface AccountRef {
  code: string
  label: string
}

/**
 * Allowance accounts offered per category: which ones is Kledg's choice, the
 * accounts and their labels are those of the list of PCG art. 1121-1
 * (`listedAccount`, @kledg/law).
 */
export const ALLOWANCE_ACCOUNTS: Record<ProvisionCategory, AccountRef[]> = {
  RISK_CHARGE: ['1511', '1512', '1514', '1515', '1516', '1518', '1521', '1522', '1523', '1524', '1525', '1526', '1527'].map((code) => listedAccount(code)),
  FIXED_ASSET: ['2903', '2905', '2906', '2907', '2908', '2911', '2913', '2915', '2918', '2931', '2961', '2967', '2971', '2974', '2976'].map((code) => listedAccount(code)),
  INVENTORY: ['391', '392', '393', '394', '395', '397'].map((code) => listedAccount(code)),
  RECEIVABLE: ['491', '4951', '4955', '4967'].map((code) => listedAccount(code)),
  SECURITY: ['5903', '5906', '5908'].map((code) => listedAccount(code)),
}

/** What each category covers, as PCG art. 1211-15, 1212-29, 1213-39, 1214-49 and 1215-59 name it (@kledg/law `Pcg_1211_15.compteDeProvision` and the `compteDeDepreciation` of each class), read at the operating level. */
const CATEGORY_ACCOUNTS: Record<ProvisionCategory, () => string> = {
  RISK_CHARGE: () => String(Pcg_1211_15.compteDeProvision({ rubriqueIn: Pcg_1211_15.Rubrique.Exploitation(UNIT) }).compte),
  FIXED_ASSET: () => String(Pcg_1212_29.compteDeDepreciation({ rubriqueIn: Pcg_1212_29.Rubrique.Exploitation(UNIT) }).compte),
  INVENTORY: () => String(Pcg_1213_39.compteDeDepreciation({}).compte),
  RECEIVABLE: () => String(Pcg_1214_49.compteDeDepreciation({ exceptionnelleIn: false }).compte),
  SECURITY: () => String(Pcg_1215_59.compteDeDepreciation({}).compte),
}
/**
 * The accounts an allowance account of the category is a subdivision of:
 * 29, 39, 49 and 590; for the provisions of 15, its
 * subdivisions 151 and 152 the allowance is credited to (PCG art. 1221-68,
 * `Pcg_1221_68.compteCredite`), as the database checks.
 */
const CATEGORY_PREFIXES = Object.fromEntries(
  Object.entries(CATEGORY_ACCOUNTS).map(([category, accountOf]) => {
    const account = accountOf()
    if (category !== 'RISK_CHARGE') return [category, [account]]
    const subdivisions = [ObjetDeLaDotation.ProvisionPourRisques(UNIT), ObjetDeLaDotation.ProvisionPourCharges(UNIT)].map((objetIn) => String(compteCredite({ objetIn }).compte))
    return [category, subdivisions.filter((code) => subdivision(subdivisionOfIn(code, account)).subdivision)]
  }),
) as Record<ProvisionCategory, string[]>

/** The accounts of the category (151 and 152, 29, 39, 49, 59), of which an allowance account is a subdivision. */
export function allowanceAccountsOf(category: ProvisionCategory): readonly string[] {
  return CATEGORY_PREFIXES[category]
}

/** Whether an account code is an allowance account of the category (also checked by the database). */
export function isAllowanceAccountOf(category: ProvisionCategory, code: string): boolean {
  return /^\d{3,}[A-Z0-9]*$/.test(code) && CATEGORY_PREFIXES[category].some((prefix) => code.startsWith(prefix))
}

/** Default allowance account of a category. */
export function defaultAllowanceAccount(category: ProvisionCategory): string {
  return DEFAULT_ALLOWANCE_ACCOUNTS[category]
}

/** Kledg's default account of each category (a product choice), each checked to be one of the category's accounts of the PCG (provisionAccounts). */
const DEFAULT_ALLOWANCE_ACCOUNTS: Record<ProvisionCategory, string> = { RISK_CHARGE: '1511', FIXED_ASSET: '2918', INVENTORY: '397', RECEIVABLE: '491', SECURITY: '5908' }
for (const [category, code] of Object.entries(DEFAULT_ALLOWANCE_ACCOUNTS) as Array<[ProvisionCategory, string]>) {
  if (!isAllowanceAccountOf(category, code)) throw new Error(`Default allowance account ${code} is not an account of ${category} (PCG, art. 1211-15 to 1215-59)`)
}

/**
 * Impairment account of a fixed asset account: the 29X account the IR4 table
 * of PCG art. 821-1 puts in the "Amortissements et dépréciations" column of
 * the asset's poste (`Pcg_821_1.comptesDeCorrection`, @kledg/law: 2154 to
 * 2915, 207 to 2907, 2611 to 2961). Null for accounts without one (28, 25,
 * 22) and before the list of 2025. `asOf` is the first day of the fiscal
 * year (default `currentChartDay`).
 */
export function impairmentAccountOfAsset(assetCode: string, asOf: string = currentChartDay()): string | null {
  if (!/^[1-9]\d*$/.test(assetCode)) return null
  if (assetCode.length > 18) throw new RangeError(`account must be an account number (digits, not starting with 0), got ${assetCode}`)
  const accounts = comptesDeCorrection({ dateAppreciationIn: date(asOf), debutsDuNumeroIn: Array.from({ length: assetCode.length }, (_, k) => BigInt(assetCode.slice(0, k + 1))) })
  const first = accounts.depreciations[0]
  return accounts.applicable && first !== undefined ? String(first) : null
}

/** Financial fixed assets (296 participations, 297 other financial assets): their impairments are financial. */
const isFinancialAsset = (code: string) => code.startsWith('296') || code.startsWith('297')
/** Intangible assets (290): sub-account 68161 / 78161 instead of 68162 / 78162. */
const isIntangible = (code: string) => code.startsWith('290')

/** Natures a movement of this allowance may take: where it shows in the income statement. */
export function allowedNatures(category: ProvisionCategory, accountCode: string): ProvisionNature[] {
  switch (category) {
    case 'RISK_CHARGE':
      return ['OPERATING', 'FINANCIAL', 'EXCEPTIONAL']
    case 'FIXED_ASSET':
      return isFinancialAsset(accountCode) ? ['FINANCIAL', 'EXCEPTIONAL'] : ['OPERATING', 'EXCEPTIONAL']
    case 'INVENTORY':
      return ['OPERATING', 'EXCEPTIONAL']
    case 'RECEIVABLE':
      return ['OPERATING', 'FINANCIAL', 'EXCEPTIONAL']
    case 'SECURITY':
      return ['FINANCIAL', 'EXCEPTIONAL']
  }
}

/**
 * Default nature: a provision for exchange losses (1515) and the
 * impairments of financial assets, group and associates' current accounts
 * (495) and securities are financial; the others are operating.
 */
export function defaultNature(category: ProvisionCategory, accountCode: string): ProvisionNature {
  if (category === 'RISK_CHARGE') return accountCode.startsWith('1515') ? 'FINANCIAL' : 'OPERATING'
  if (category === 'RECEIVABLE') return accountCode.startsWith('495') ? 'FINANCIAL' : 'OPERATING'
  return allowedNatures(category, accountCode)[0]
}

/**
 * An impairment of goodwill (fonds commercial): the account of the list that
 * records it (`Pcg_1121_1.compteDuRole`, DepreciationDuFondsCommercial, 2907, PCG art. 214-19
 * and 1121-1) or a subdivision, on the chart of `asOf` (today by default, as
 * the allowance accounts above).
 */
export function isGoodwillImpairment(accountCode: string, asOf: string = currentChartDay()): boolean {
  const rule = compteDuRole({ dateAppreciationIn: date(asOf), roleIn: Role.DepreciationDuFondsCommercial(UNIT) })
  if (!rule.applicable) throw new Error(`@kledg/law holds no list of the PCG on ${asOf} (goodwill impairment account)`)
  return accountCode.startsWith(listed(rule.numero).number)
}

/**
 * Whether an allowance may be reversed: the law refuses the reversal of a
 * goodwill impairment (Pcg_214_19.mouvementDeDepreciation of @kledg/law, PCG art. 214-19).
 */
export function isReversibleAllowance(category: ProvisionCategory, accountCode: string): boolean {
  const goodwill = category === 'FIXED_ASSET' && isGoodwillImpairment(accountCode)
  return !mouvementDeDepreciation({ depreciationComptabiliseeIn: money(1), depreciationNecessaireIn: money(0), fondsCommercialIn: goodwill }).repriseRefusee
}

export interface MovementAccounts {
  dotation: AccountRef
  reprise: AccountRef
}

/** Dotation and reprise accounts of an element and a level (PCG art. 1221-68 and 1222-78, `Pcg_1221_68.dotation` and `Pcg_1222_78.reprise` of @kledg/law). */
const ELEMENTS = { provision: Element.Provision(UNIT), impairment: Element.Depreciation(UNIT) }
const LEVELS = { operating: Pcg_1212_28.Rubrique.Exploitation(UNIT), financial: Pcg_1212_28.Rubrique.Financiere(UNIT), exceptional: Pcg_1212_28.Rubrique.Exceptionnelle(UNIT) }
const allowance = (element: 'provision' | 'impairment', level: 'operating' | 'financial' | 'exceptional') => listed(dotation({ elementIn: ELEMENTS[element], rubriqueIn: LEVELS[level] }).compteDebite)
const reversal = (element: 'provision' | 'impairment', level: 'operating' | 'financial' | 'exceptional') => listed(reprise({ elementIn: ELEMENTS[element], rubriqueIn: LEVELS[level] }).compteCredite)

/** The subdivisions of the list (PCG art. 1121-1) Kledg books each movement to, under the account the law names. */
const ACC = {
  d6815: listedSubdivision('6815', allowance('provision', 'operating')),
  r7815: listedSubdivision('7815', reversal('provision', 'operating')),
  d6865: listedSubdivision('6865', allowance('provision', 'financial')),
  r7865: listedSubdivision('7865', reversal('provision', 'financial')),
  d6875: listedSubdivision('6875', allowance('provision', 'exceptional')),
  r7875: listedSubdivision('7875', reversal('provision', 'exceptional')),
  d68161: listedSubdivision('68161', allowance('impairment', 'operating')),
  r78161: listedSubdivision('78161', reversal('impairment', 'operating')),
  d68162: listedSubdivision('68162', allowance('impairment', 'operating')),
  r78162: listedSubdivision('78162', reversal('impairment', 'operating')),
  d68173: listedSubdivision('68173', allowance('impairment', 'operating')),
  r78173: listedSubdivision('78173', reversal('impairment', 'operating')),
  d68174: listedSubdivision('68174', allowance('impairment', 'operating')),
  r78174: listedSubdivision('78174', reversal('impairment', 'operating')),
  d6866: listedSubdivision('6866', allowance('impairment', 'financial')),
  r7866: listedSubdivision('7866', reversal('impairment', 'financial')),
  d68662: listedSubdivision('68662', allowance('impairment', 'financial')),
  r78662: listedSubdivision('78662', reversal('impairment', 'financial')),
  d68665: listedSubdivision('68665', allowance('impairment', 'financial')),
  r78665: listedSubdivision('78665', reversal('impairment', 'financial')),
  d6876: listedSubdivision('6876', allowance('impairment', 'exceptional')),
  r7876: listedSubdivision('7876', reversal('impairment', 'exceptional')),
} as const

/**
 * Dotation and reprise accounts of a movement (chart of accounts, 681 to
 * 687 and 781 to 787): the sub-account of the allowance's category and
 * nature. A nature the category does not allow falls back on its default.
 */
export function movementAccounts(category: ProvisionCategory, accountCode: string, nature: ProvisionNature): MovementAccounts {
  const effective = allowedNatures(category, accountCode).includes(nature) ? nature : defaultNature(category, accountCode)
  if (category === 'RISK_CHARGE') {
    if (effective === 'FINANCIAL') return { dotation: ACC.d6865, reprise: ACC.r7865 }
    if (effective === 'EXCEPTIONAL') return { dotation: ACC.d6875, reprise: ACC.r7875 }
    return { dotation: ACC.d6815, reprise: ACC.r7815 }
  }
  if (effective === 'EXCEPTIONAL') return { dotation: ACC.d6876, reprise: ACC.r7876 }
  switch (category) {
    case 'FIXED_ASSET':
      if (isFinancialAsset(accountCode)) return { dotation: ACC.d68662, reprise: ACC.r78662 }
      return isIntangible(accountCode) ? { dotation: ACC.d68161, reprise: ACC.r78161 } : { dotation: ACC.d68162, reprise: ACC.r78162 }
    case 'INVENTORY':
      return { dotation: ACC.d68173, reprise: ACC.r78173 }
    case 'RECEIVABLE':
      return effective === 'FINANCIAL' ? { dotation: ACC.d6866, reprise: ACC.r7866 } : { dotation: ACC.d68174, reprise: ACC.r78174 }
    case 'SECURITY':
      return { dotation: ACC.d68665, reprise: ACC.r78665 }
  }
}

/** Label of an allowance account offered in the category, or the code. */
export function allowanceAccountLabel(category: ProvisionCategory, code: string): string {
  return ALLOWANCE_ACCOUNTS[category].find((a) => a.code === code)?.label ?? `Compte ${code}`
}

export interface Movement {
  /** Positive: dotation; negative: reprise; 0: nothing to book. */
  cents: number
  /** A reprise was due but the impairment is never reversed (goodwill): it stays. */
  reversalRefused: boolean
}

/**
 * Movement bringing an allowance from `balanceCents` to `requiredCents`
 * (PCG art. 322-1 et seq., 214-15 et seq.): the difference, a dotation when
 * more is required, a reprise when less is. An allowance that is never
 * reversed keeps its balance (PCG art. 214-19, `Pcg_214_19.mouvementDeDepreciation` of
 * @kledg/law).
 */
export function movementTo(requiredCents: number, balanceCents: number, reversible: boolean): Movement {
  const m = mouvementDeDepreciation({ depreciationComptabiliseeIn: money(balanceCents, 'balanceCents'), depreciationNecessaireIn: money(requiredCents, 'requiredCents'), fondsCommercialIn: !reversible })
  return { cents: cents(m.dotation) - cents(m.reprise), reversalRefused: m.repriseRefusee }
}

/**
 * Impairment a fixed asset needs at a closing (PCG art. 214-15 et seq.):
 * the excess of its net book value over its current value, never negative
 * (PCG art. 214-17, `Pcg_214_17.depreciation` of @kledg/law).
 */
export function fixedAssetImpairmentCents(netBookValueCents: number, currentValueCents: number): number {
  return cents(depreciation({ valeurNetteAvantDepreciationIn: money(netBookValueCents, 'netBookValueCents'), valeurActuelleIn: money(currentValueCents, 'currentValueCents'), amortissableIn: true }).depreciation)
}

/**
 * Amount excluding tax of a receivable including tax, in cents: the base of
 * its impairment, since the VAT is recovered if it is lost (CGI art. 272,
 * 1 until 2026-12-31; CIBS art. L214-14 from 2027-01-01). `vatRateBp` in
 * basis points (2000 = 20 %).
 */
// LAW-MISSING: a doubtful receivable is impaired on its amount excluding VAT, PCG art. 214-25 with CGI art. 272, 1 (CIBS art. L214-14 from 2027-01-01)
export function receivableBaseExclTaxCents(inclTaxCents: number, vatRateBp: number): number {
  if (vatRateBp < 0) throw new RangeError('VAT rate must not be negative')
  return Math.round((inclTaxCents * 10_000) / (10_000 + vatRateBp))
}

/**
 * What happened to an unpaid sale:
 * - unpaid: the customer is late, nothing else;
 * - cancelled: the sale is cancelled or terminated;
 * - irrecoverable: the receivable is definitively irrecoverable (a
 *   certificate of irrecoverability, the closing of the insolvency
 *   proceedings without payment, fruitless pursuits);
 * - court_ordered_liquidation: a court ordered the customer's liquidation
 *   judiciaire: the VAT can be taken back from the day of the judgment.
 */
export type LostReceivableEvent = 'unpaid' | 'cancelled' | 'irrecoverable' | 'court_ordered_liquidation'

export interface LostReceivableVat {
  recoverable: boolean
  /** VAT the seller takes back (debit 44571), cents; 0 when not recoverable. */
  recoverableCents: number
  /** Why, or what is missing (French). */
  reason: string
  /** Text in force on the day of the event (French citation). */
  source: string
}

// LAW-MISSING: the mention of the duplicate of an unpaid invoice, BOI-TVA-DED-40-10-20 § 110 (CGI art. 272, 1 gives no wording; Cgi_272.recuperationTaxe gives the answer, not the text)
/**
 * The mention of the duplicate of an unpaid invoice sent to the customer,
 * in the BOFiP wording (BOI-TVA-DED-40-10-20, § 110), with the amounts
 * already formatted. The one wording of Kledg (GAPS 172).
 */
export function unpaidInvoiceMention(netAmount: string, vatAmount: string): string {
  return `Facture demeurée impayée pour la somme de ${netAmount} (prix net) et pour la somme de ${vatAmount} (TVA correspondante) qui ne peut faire l’objet d’une déduction (CGI, art. 272)`
}

/**
 * Whether the VAT collected on a sale can be taken back, and how much:
 * the sale is cancelled, its receivable is definitively irrecoverable, or
 * a court ordered the customer's liquidation judiciaire. A late payment
 * alone gives nothing back. Until 2026-12-31 the seller must first correct
 * the invoice (a credit note, or a duplicate of the invoice marked as
 * unpaid for its amount excluding tax and its VAT that cannot be deducted,
 * CGI art. 272, 1, third paragraph); from 2027-01-01 CIBS art. L214-12 and
 * L214-14 do not name that correction, which the liquidation judiciaire,
 * still under CGI art. 272, 1, keeps. The answer is @kledg/law's
 * (Cgi_272.recuperationTaxe, Cibs_l214_12.minorationAbsenceRealisation,
 * Cibs_l214_14.minorationIrrecouvrabilite); a day before the first version
 * it holds throws.
 *
 * Booking, once recoverable: debit 654 "Pertes sur créances irrécouvrables"
 * for the amount excluding tax and 44571 for this VAT, credit 411 or 416
 * for the receivable including tax; the impairment (491) is then reversed.
 */
export function lostReceivableVat(input: { asOf: string; event: LostReceivableEvent; invoiceCorrected: boolean; vatCents: number }): LostReceivableVat {
  const dateAppreciationIn = date(input.asOf)
  const taxeIn = money(Math.max(input.vatCents, 0), 'vatCents')
  // LAW-IN-KLEDG: VAT taken back on an unpaid sale, CIBS art. L214-12 (cancelled) and L214-14 (irrecoverable) from 2027, CGI art. 272, 1 until 2026 and for the liquidation judiciaire
  const law = ((): { recoverable: boolean; recoverableCents: number; source: string } => {
    if (input.event === 'cancelled' && CibsL21412.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte') {
      const r = CibsL21412.minorationAbsenceRealisation({ dateAppreciationIn, accordDesPartiesIn: true, constatDuJugeIn: false, taxeIn })
      return { recoverable: r.exigible, recoverableCents: cents(r.minoration), source: 'CIBS art. L214-12' }
    }
    if ((input.event === 'unpaid' || input.event === 'irrecoverable') && CibsL21414.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte') {
      const r = CibsL21414.minorationIrrecouvrabilite({ dateAppreciationIn, irrecouvrabiliteConstateeIn: input.event === 'irrecoverable', taxeIn })
      return { recoverable: r.exigible, recoverableCents: cents(r.minoration), source: 'CIBS art. L214-14' }
    }
    if (Cgi272.texteApplicable({ dateAppreciationIn }).texte.tag === 'AucunTexte') throw new RangeError(`No rule on the VAT of a lost receivable on ${input.asOf}`)
    const E = Cgi272.Evenement
    const evenementIn = { unpaid: E.SimpleImpaye, cancelled: E.VenteResilieeOuAnnulee, irrecoverable: E.CreanceDefinitivementIrrecouvrable, court_ordered_liquidation: E.LiquidationJudiciairePrononcee }[input.event](UNIT)
    const r = Cgi272.recuperationTaxe({ dateAppreciationIn, evenementIn, factureRectifieeIn: input.invoiceCorrected, taxeIn })
    return { recoverable: r.recuperable, recoverableCents: cents(r.taxeRecuperable), source: 'CGI art. 272, 1' }
  })()
  const source = law.source
  const no = (reason: string): LostReceivableVat => ({ recoverable: false, recoverableCents: 0, reason, source })
  if (input.event === 'unpaid') {
    return no('Un simple retard de paiement ne permet pas de récupérer la TVA : il faut que la vente soit annulée, que la créance soit définitivement irrécouvrable ou que la liquidation judiciaire du client soit prononcée.')
  }
  // Not recoverable otherwise: only the correction of the invoice (CGI art. 272, 1) is missing
  if (!law.recoverable) {
    return no(`Rectifiez d’abord la facture initiale : un avoir, ou un duplicata de la facture portant la mention « ${unpaidInvoiceMention('... €', '... €')} ».`)
  }
  const reason =
    input.event === 'cancelled'
      ? 'Vente annulée ou résiliée : la TVA collectée est récupérée.'
      : input.event === 'irrecoverable'
        ? 'Créance définitivement irrécouvrable : la TVA collectée est récupérée.'
        : 'Liquidation judiciaire du client prononcée : la TVA collectée peut être récupérée dès la date du jugement.'
  return { recoverable: true, recoverableCents: law.recoverableCents, reason, source }
}

/** Share `rateBp` (basis points, 5000 = 50 %) of an amount, in cents, rounded half up. */
export function shareCents(amountCents: number, rateBp: number): number {
  return Math.round((amountCents * rateBp) / 10_000)
}

/** Lines of the entry booking a movement: dotation (debit 68, credit the allowance) or reprise (debit the allowance, credit 78). */
export function movementLines(
  movementCents: number,
  allowance: AccountRef,
  accounts: MovementAccounts,
): Array<{ code: string; label: string; debitCents: number; creditCents: number }> {
  if (movementCents === 0) return []
  const amount = Math.abs(movementCents)
  return movementCents > 0
    ? [
        { code: accounts.dotation.code, label: accounts.dotation.label, debitCents: amount, creditCents: 0 },
        { code: allowance.code, label: allowance.label, debitCents: 0, creditCents: amount },
      ]
    : [
        { code: allowance.code, label: allowance.label, debitCents: amount, creditCents: 0 },
        { code: accounts.reprise.code, label: accounts.reprise.label, debitCents: 0, creditCents: amount },
      ]
}
