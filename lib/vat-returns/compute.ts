/**
 * The VAT return of a period from the movements of the books
 * (classify.ts): each figure on its line of the CA3 or the CA12, with the
 * box code of the form. Pure, in cents; the forms take whole euros.
 *
 * Rounding (notices 3310-NOT-CA3-SD, cadre B, and 3517-S-NOT-SD, "Les
 * arrondis fiscaux"): every base and every tax is rounded to the nearest
 * euro, 0,50 € and more counting for one; totals add the rounded lines, as
 * the form adds them. The books keep cents: the settlement entry
 * (settlement.ts) books the rounding difference. The totals of each form
 * (CA3 cadre B, CA12 cadres III to VII) and the bases of cadre A of the
 * CA3 come from the scopes of the forms in @kledg/law (`decompteTva` of
 * Ca3_2026_cadre_b, the cadres of Ca12_2026_*, `operationsRealisees` of
 * Ca3_2026_cadre_a, for the millésime of forms.ts); each line Kledg fills is rounded here the
 * same way (`roundEuros`) to print it next to its cents.
 *
 * CA3 (3310-CA3-SD):
 * - A1 taxed sales, A3 services bought from a supplier not established in
 *   France, in or outside the EU (art. 259, 1° and 283-2), B2 intra-Community
 *   acquisitions of goods, B4 purchases of art. 283-1 (subaccount 44528,
 *   classify.ts), B5 regularisations
 *   (sales credit notes), E2 sales without VAT (to split with E1 and F2)
 *   and services taxed in another member state (one-stop shop, 44579), E3
 *   distance sales of goods taxed there (#190);
 * - 08 (20 %), 9B (10 %), 09 (5,5 %), T6 (2,1 %): base and tax of every
 *   taxed operation, sales and self-assessed purchases alike;
 * - 15 VAT previously deducted to pay back (supplier credit notes), 16 total
 *   gross VAT (08 to 5B), 17 of which on intra-Community acquisitions;
 * - 19 fixed assets, 20 other goods and services, 21 other VAT to deduct
 *   (VAT of sales credit notes, self-assessed VAT cancelled, 44563),
 *   22 credit carried from line 27 of the previous return, 23 total;
 * - 25 credit (23 - 16) or TD VAT due (16 - 23), 27 credit to carry
 *   (25 - 26), X5 energy excise credit imputed, capped at line TD, 28 net
 *   VAT due (TD - X5), 32 total to pay (28 + 29 + Z5 - AB). A member of a
 *   group paying through its head (CGI art. 1693 ter) transfers the credit
 *   of line 25 to line AA, carries nothing on line 27 and has its total
 *   (28 + 29 + Z5) paid by the head on line AB. X4, Z4, line 29 and the
 *   group are not in the books: the user types them for the period
 *   (`adjustments` of the input, adjustments.service.ts), else the lines
 *   stay to fill by hand and the totals leave them out;
 * - A2 taxed disposals of fixed assets (757, 775) and self-supplies of
 *   fixed assets (72) booked alone in their entry, and French purchases
 *   whose buyer is liable (44526); F8 credit notes on sales without VAT;
 * - the other lines of cadre A (A5, B1, B3, E4 to E6, F1, F3 to F7, F9)
 *   are operations neither the books nor the invoices tell apart (customs
 *   regimes, petroleum products, energy bought or sold across the border,
 *   purchases without VAT under CGI art. 275, the assujetti unique): the
 *   user types their base (`adjustments.baseLines`), else they stay to fill
 *   by hand. The form adds nothing in cadre A (`operationsRealisees`):
 *   a typed base changes no other line;
 * - T2 the press at 1,05 % of Guadeloupe, Martinique and La Réunion
 *   (classify.ts, `overseasPress` of declaredRates), when the period has some;
 * - 26 refund of the credit requested on form 3519 (#173): what the user
 *   recorded with the filing, never more than line 25 ("Le crédit de TVA
 *   dont le remboursement n'est pas demandé (ligne 25 - ligne 26) est
 *   reporté ligne 22 de la prochaine déclaration", notice 3310-NOT-CA3-SD
 *   n° 50449#29; a credit whose refund is requested can no longer be
 *   imputed, CGI ann. II art. 242-0 E, BOI-TVA-DED-50-20-10 § 80). A
 *   request must reach a minimum (CGI ann. II art. 242-0 C,
 *   LEGIARTI000030066036: 760 € on a monthly or quarterly return, II; 150 €
 *   for the annual request, December or the fourth quarter, I, 1, and on
 *   the CA12, I, 2), read from @kledg/law (`Cgian2_242_0_c.montantMinimal`). Shown,
 *   not enforced: the result says when the request is under it.
 * CA12 (3517-S-SD):
 * - 03 sales without VAT (to split with 02 and 04), 5A (20 %), 6C (10 %),
 *   06 (5,5 %), 09 (other rate, 2,1 %), AB purchases of art. 283-1, AC
 *   services of art. 283-2 (intra-Community acquisitions of goods have no
 *   line of their own: on the rate lines);
 * - 16 total tax due, 18 VAT previously deducted to pay back, 19 total
 *   gross VAT (16 + 17 + 18 + AD);
 * - 20 deductions on invoices, 22 (20 + 21), 23 fixed assets, 24 credit
 *   not used nor refunded (line 51 of the previous CA12), 25 complements
 *   of deductions, 26 total (22 + 23 + 24 + 25 + AE);
 * - 11 taxed disposals of fixed assets (757, 775) and 12 self-supplies of
 *   fixed assets (72) booked alone in their entry, 13 French purchases
 *   whose buyer is liable (44526: "les opérations visées à l'article 283-2
 *   sexies du CGI [...] et les travaux de construction [...] visés à
 *   l'article 283-2 nonies", notice 3517-S-NOT-SD), all part of line 16;
 *   01, 3B, 4B and 4D typed like the lines of cadre A of the CA3;
 * - 28 VAT due (19 - 26) or 29 credit (26 - 19), 30 acomptes paid,
 *   33 balance due (28 - 30) or 34 overpayment (30 - 28), 35 surplus
 *   (29 + 34);
 * - cadre VI: 49 surplus (line 35), 50 refund requested in cadre VII, 51
 *   credit to carry (49 - 50 - 52), X5 energy excise credit imputed,
 *   capped at line 33, 54 net VAT due (33 - X5), 56 total to pay
 *   (54 + 55 + Z5), X4, Z4 and line 55 typed by the user as on the CA3; 52
 *   (credit set against the next acomptes, form 3516) typed with the
 *   instalments of the next year (instalments.service.ts), else to fill by
 *   hand; line 02 of the first 3514 takes it; 57 base of next year's acomptes (16 - (11 + 12 + 22)):
 *   55 % in July and 40 % in December, none when that VAT is under 1 000 €
 *   (CGI art. 287, 3; BOI-TVA-DECLA-20-20-30-10);
 * - cadre VII, the refund request: a the credit of line 29 when it reaches
 *   150 €, b the overpayment of line 34, c = a + b the most that can be
 *   refunded, d the refund recorded with the filing, capped at c,
 *   e = c - d.
 */

import type { VatMovements, RateBucket } from './classify'
import { mainlandRates, type DeclaredRates } from './classify'
import { CA12_LINES, CA3_LINES, ca12DisposalLineDef, ca12Line58, type Ca12Line58, ca3OperationLines, RATE_LINE_KINDS, rateLineOf, regularisationLines as formRegularisationLines, type FormLineDef } from './forms'
import type { VatForm } from './periods'
import { lastSimplifiedReturn } from './regime'
import { reconstitutedImportBaseCents } from './imports'
import * as Ca3A from '@kledg/law/Ca3_2026_cadre_a'
import * as Ca3B from '@kledg/law/Ca3_2026_cadre_b'
import * as Ca12Arrondis from '@kledg/law/Ca12_2026_arrondis'
import * as Ca12I from '@kledg/law/Ca12_2026_cadre_i'
import * as Ca12II from '@kledg/law/Ca12_2026_cadre_ii'
import * as Ca12III from '@kledg/law/Ca12_2026_cadre_iii'
import * as Ca12VI from '@kledg/law/Ca12_2026_cadre_vi'
import * as Ca12VII from '@kledg/law/Ca12_2026_cadre_vii'
import * as Cgi278 from '@kledg/law/Cgi_278'
import * as Cgi287 from '@kledg/law/Cgi_287'
import * as Cgi296 from '@kledg/law/Cgi_296'
import * as Cgian2207 from '@kledg/law/Cgian2_207'
import * as Cgian22420C from '@kledg/law/Cgian2_242_0_c'
import * as CibsL21145 from '@kledg/law/Cibs_l211_45'
import * as CibsL213151 from '@kledg/law/Cibs_l213_151'
import * as CibsL22117 from '@kledg/law/Cibs_l221_17'
import * as CibsL2248 from '@kledg/law/Cibs_l224_8'
import { Decimal, UNIT, absent, cents, date, isoDate, money, optional, textInForce, type Version } from '@kledg/law/valeurs'
import type { StockRegularisationEvent, StockRegularisationResult } from './stock-regularisations'
import { formatCentsFr } from '@/lib/utils/money'
import { addIsoDays, formatIsoDateFr } from '@/lib/utils/date'
import { roundEuros } from './round'
import { instalment3514Worksheets, refund3519Worksheet, vehicleTaxAnnex, type Instalment3514Worksheet, type PrintedAdvertisingOfYear, type Refund3519Worksheet, type TaxesAssimileesAnnex, type VehicleTaxesOfYear } from './annexes'

export { roundEuros }

type LineStatus = 'computed' | 'entered' | 'manual' | 'total'

export interface VatReturnLine {
  code: string
  /** Box code of the form, null for a total the form computes. */
  box: string | null
  label: string
  columns: FormLineDef['columns']
  /** From the books, in cents (null for a column the line does not have). */
  baseCents: number | null
  amountCents: number | null
  /** What to type on the form, in whole euros. */
  base: number | null
  amount: number | null
  /** computed: from the books; entered: typed by the user for the period (adjustments); manual: to fill by hand (Kledg cannot know it); total: computed from other lines. */
  status: LineStatus
  /** How the figure is computed, or what to fill. */
  hint: string
}

interface VatReturnResult {
  kind: 'due' | 'credit' | 'nil'
  /** On the form, whole euros: the VAT to pay, CA3 line 28 or CA12 line 54 (line 33 without an excise credit); the credit carried, CA3 line 27 or CA12 line 51 (line 35 without a refund). */
  dueEuros: number
  creditEuros: number
  /** CA3 line 26, CA12 line 50 (cadre VII, d), whole euros: the part of the credit whose refund is requested. */
  refundEuros: number
  /** The most a refund request can ask, whole euros: CA3 line 25, CA12 cadre VII, c. */
  refundableEuros: number
  /** Minimum of a refund request on this return, whole euros (CGI ann. II art. 242-0 C); null when no text applies. */
  refundMinimumEuros: number | null
  /**
   * What the minimum leaves to ask on a CA12 (cadre VII: the credit of line
   * 29 when it reaches the minimum, plus the overpayment of line 34), and
   * that overpayment, which has no minimum. On a CA3: line 25, and 0.
   */
  refundableOfRightEuros: number
  overpaymentEuros: number
  /** A refund is requested and it is under that minimum: the administration may reject it. */
  refundUnderMinimum: boolean
  /** From the books, in cents, before rounding: positive due, negative credit. */
  booksNetCents: number
  /**
   * The VAT due before the energy excise credit, whole euros: CA3 line TD,
   * CA12 line 33. What the settlement entry books on 44551: the excise
   * credit imputed (X5) is not VAT and is not in the VAT accounts.
   */
  vatDueEuros: number
  /** CA3 line 32, CA12 line 56, whole euros: the VAT net of the excise credit, plus the taxes assimilées and the excise due, less what the head of a group pays. */
  totalToPayEuros: number
  /** CA3 line AA, whole euros: the credit a group member transfers to the head of the group (CGI art. 1693 ter); 0 otherwise. */
  transferredEuros: number
}

interface CA12Acomptes {
  /** Acomptes paid during the year (44581): line 30. */
  paidCents: number
  /** Line 58: the July and December acomptes line 30 deducts, with their year (`ca12Line58`). */
  line58: Ca12Line58
  /** Line 57: VAT of the year the next acomptes are computed on, whole euros. */
  nextBaseEuros: number
  /** No acompte when that VAT is under 1 000 € (BOI-TVA-DECLA-20-20-30-10), nor after the last CA12. */
  nextDue: boolean
  /** The last CA12 (2026): the réel simplifié ends, the company files CA3 returns from January 2027 (regime.ts). */
  regimeEnds: boolean
  /** 55 % in July and 40 % in December of the next year, whole euros (25 % and 20 % before 2015). */
  nextJulyEuros: number
  nextDecemberEuros: number
  /** Every acompte of the next year with its share of line 57 (April and October too before 2015); empty when none is due. */
  nextInstalments: CA12Instalment[]
  /** @kledg/law holds no version of CGI art. 287 for the next year: the acomptes are to compute by hand. */
  ruleUnknown: boolean
  /** Line 57 under which no acompte is due (CGI art. 287, 3), whole euros; null when the law provides none. */
  exemptionThresholdEuros: number | null
  /** The avis d'acompte 3514-SD of each acompte of the next year (annexes.ts); empty when none is due. */
  notices3514: Instalment3514Worksheet[]
}

export interface CA12Instalment {
  /** 1 to 12. */
  month: number
  /** "juillet". */
  monthName: string
  percent: number
  euros: number
}

export interface VatReturnComputation {
  form: VatForm
  lines: VatReturnLine[]
  result: VatReturnResult
  acomptes: CA12Acomptes | null
  /** The taxes assimilées of the vehicle register: annex 3310-A of the CA3 (line 29), lines 70B and 70C of the CA12 (line 55); null when the return carries no vehicle tax (annexes.ts). */
  annex: TaxesAssimileesAnnex | null
  /** CA3 with a credit (line 25): the refund request 3519-SD (annexes.ts); null otherwise. */
  refund3519: Refund3519Worksheet | null
  /** The events on stock and services of the period the user recorded, with what @kledg/law says of each (stockRegularisationOf). */
  stockRegularisations: StockRegularisationResult[]
}

export interface ComputeInput {
  form: VatForm
  movements: VatMovements
  /** The rates of the rate lines in force for the period (classify.ts, declaredRates). */
  rates: DeclaredRates
  /** Debit balance of 44567 before the period: the credit carried forward (CA3 line 22, CA12 line 24). */
  creditCarriedCents: number
  /** Last day of the period (yyyy-mm-dd): a CA12 ending in 2026 or later announces no acompte. */
  periodEnd?: string
  /** Refund requested with the filing, in cents: CA3 line 26 (form 3519), capped at the credit of line 25; CA12 cadre VII, d, capped at c. */
  refundRequestedCents?: number
  /** What the forms ask and the books do not hold; without it the lines stay to fill by hand. */
  adjustments?: VatReturnAdjustments
  /** CA12 of a shifted exercice: whether it is the last one of the regime (no acompte follows); by default from the year of `periodEnd` (regime.ts). */
  lastReturn?: boolean
  /** The vehicle taxes this return carries (annexes.ts, vehicleTaxYearOf): CA3 of December or the fourth quarter, CA12 of a calendar exercice; the typed taxes assimilées are then the other taxes of the annex. */
  vehicleTaxes?: VehicleTaxesOfYear | null
  /** The tax on printed advertising this return carries (annexes.ts, printedAdvertisingYearOf): CA3 of March or the first quarter, CA12 of the exercice holding 31 December; line 47 of the annex. */
  printedAdvertising?: PrintedAdvertisingOfYear | null
  /**
   * The events on goods other than fixed assets and on services of the
   * period (stock-regularisations.ts), each with its draft entry: their
   * regularisation enters lines 15 and 21 (CA12 18 and 25) once the entry is
   * validated; the return says what is left to book.
   */
  stockRegularisations?: ReadonlyArray<{ event: StockRegularisationEvent; entry: StockRegularisationResult['entry'] }>
}

export interface VatReturnAdjustments {
  /** Energy excise credits found: CA3 line X4, CA12 line X4, in cents; null or absent: not answered. */
  exciseCreditCents?: number | null
  /** Energy excise due: line Z4, in cents. */
  exciseDueCents?: number | null
  /** Taxes assimilées: CA3 line 29 (annex 3310 A), CA12 line 55 (lines 36 to 94), in cents. */
  assimilatedTaxesCents?: number | null
  /** CA3: member of a group that opted for the consolidated payment (CGI art. 1693 ter). */
  groupMember?: boolean
  /** Bases typed for the lines the books cannot tell (forms.ts, TYPED_BASE_LINES), by line code, in cents. */
  baseLines?: Record<string, number>
  /**
   * CA12: what the company typed for the instalments of the next year
   * (instalments.service.ts): the credit of line 52 set against them (form
   * 3516), in cents, and a reduced instalment by month, in cents.
   */
  instalments?: { creditCents?: number | null; reducedCents?: Partial<Record<number, number | null>>; estimatedYearVatCents?: number | null } | null
}

/**
 * Whether a refund of `refundEuros` on this return ending on `periodEnd` is
 * under the minimum of a request (CGI ann. II art. 242-0 C,
 * `Cgian2_242_0_c.montantMinimal`, `recevable` for the amount requested). CA12,
 * cadre VII: what Ca12_2026_cadre_vii leaves refundable of right (box c) is
 * refundable; above it, the credit of line 29 under the minimum is not
 * (only the overpayment of line 34 is). Shown, not enforced.
 */
export function refundUnderMinimum(
  form: VatForm,
  periodEnd: string | undefined,
  result: Pick<VatReturnResult, 'refundableOfRightEuros' | 'overpaymentEuros'>,
  refundEuros: number,
): boolean {
  // LAW-MISSING: a CA12 request under the minimum combines cadre VII (box c, what Ca12_2026_cadre_vii.demandeDeRemboursement leaves refundable of right) and the minimum of the amount requested (CGI ann. II art. 242-0 C, I, 2, Cgian2_242_0_c.montantMinimal), the overpayment of line 34 being refundable without minimum (3517-S-NOT-SD cadre VII): no function returns whether a request of that amount is admissible
  if (!periodEnd || refundEuros <= 0) return false
  const request = refundRequestOf(form, periodEnd)
  if (request === null) return false
  const law = refundMinimum(periodEnd, request, refundEuros * 100)
  if (!law) return false
  if (form === 'CA3') return !law.admissible
  return refundEuros > result.refundableOfRightEuros || (!law.admissible && refundEuros > result.overpaymentEuros)
}

/**
 * The request of CGI ann. II art. 242-0 C a return ending on `periodEnd`
 * makes (`Cgian2_242_0_c.demandeDeLaDeclaration`, with art. 242-0 A): the
 * CA12, the request of I, 2 (simplified); a CA3 of December or of the
 * fourth quarter, the annual request of I, 1 (annual); any other CA3, II
 * (periodic). Null on a day the law holds no version of the article.
 */
export function refundRequestOf(form: VatForm, periodEnd: string): Exclude<VatRefundRequest, 'instalments_fixed_assets'> | null {
  if (!textInForce(Cgian22420C, periodEnd)) return null
  const D = Cgian22420C.Declaration
  const r = Cgian22420C.demandeDeLaDeclaration({ dateAppreciationIn: date(periodEnd), declarationDeposeeIn: form === 'CA12' ? D.DeclarationAnnuelleDuRegimeSimplifie(UNIT) : D.DeclarationDuRegimeNormal(UNIT), finDePeriodeIn: date(periodEnd) })
  const request = REFUND_REQUESTS[r.demande.tag]
  if (request === 'instalments_fixed_assets') throw new Error('a return never makes the request of III')
  return request
}

/** The minimum of a refund request on a return ending on `periodEnd` (`Cgian2_242_0_c.montantMinimal`, CGI ann. II art. 242-0 C), shown with the return. */
export function refundMinimumEuros(form: VatForm, periodEnd: string | undefined): number | null {
  if (!periodEnd) return null
  const request = refundRequestOf(form, periodEnd)
  if (request === null) return null
  const law = refundMinimum(periodEnd, request, 0)
  return law ? law.minimumCents / 100 : null
}

/** The line of a declared rate (forms.ts rateLineOf, on the Ca3_<millésime>_cadre_b and Ca12_<millésime>_cadre_ii modules of @kledg/law): a declared rate with no line is a bug. */
function declaredLine(form: VatForm, rateBp: number, place: 'mainland' | 'overseas' | 'import'): FormLineDef {
  const def = rateLineOf(form, rateBp, place)
  if (!def) throw new Error(`Aucune ligne du formulaire ${form} pour le taux de ${rateBp / 100} % (${place}).`)
  return def
}


/**
 * The acomptes the next exercice owes on line 57 (CGI art. 287, 3, from
 * @kledg/law `Cgi_287.acomptesRegimeSimplifie`): 55 % in July and 40 % in
 * December from 2015, a quarter in April, July and October and a fifth in
 * December before; none under 1 000 € of line 57, nor once the simplified
 * regime has ended. Each rounded to the euro, half up. `null` on a day the
 * law holds no version of art. 287 for.
 */
function nextInstalments(periodEnd: string | undefined, line57Euros: number): { due: boolean; instalments: CA12Instalment[]; thresholdEuros: number | null } | null {
  // The rule in force today when the period is not dated
  const asOf = periodEnd === undefined ? new Date().toISOString().slice(0, 10) : addIsoDays(periodEnd, 1)
  const on = date(asOf)
  if (Cgi287.texteApplicableRegimeSimplifie({ dateAppreciationIn: on, finExerciceTransitoireIn: absent }).texte.tag === 'AucunTexte') return null
  const law = Cgi287.acomptesRegimeSimplifie({ dateAppreciationIn: on, finExerciceTransitoireIn: absent, taxeDueExercicePrecedentIn: money(line57Euros * 100) })
  const due = law.acomptesPrevus && !law.dispense
  const threshold = optional(law.seuilDispense)
  return {
    due,
    instalments: law.acomptes.map((a) => {
      const month = Number(a.moisAcompte)
      return { month, monthName: MONTH_NAMES[month - 1], percent: Number((a.partTaxe.num * BigInt(100)) / a.partTaxe.den), euros: roundEuros(cents(a.montantAcompte)) }
    }),
    thresholdEuros: threshold === null ? null : roundEuros(cents(threshold)),
  }
}

/**
 * A refund request of CGI ann. II art. 242-0 C: annual (I, 1), with the
 * annual return of the régime simplifié (I, 2), on a monthly or quarterly
 * return (II), or of the régime d'acomptes for fixed assets (III).
 */
export type VatRefundRequest = 'annual' | 'simplified' | 'periodic' | 'instalments_fixed_assets'

const REFUND_REQUESTS = { Annuelle: 'annual', RegimeSimplifie: 'simplified', RegimeNormal: 'periodic', AcomptesImmobilisations: 'instalments_fixed_assets' } as const

/** The minimum of a request of CGI ann. II art. 242-0 C and whether `creditCents` reaches it; null on a day the law holds no version of the article. */
function refundMinimum(periodEnd: string, request: VatRefundRequest, creditCents: number): { minimumCents: number; admissible: boolean } | null {
  if (!textInForce(Cgian22420C, periodEnd)) return null
  const D = Cgian22420C.Demande
  const demande = { annual: D.Annuelle, simplified: D.RegimeSimplifie, periodic: D.RegimeNormal, instalments_fixed_assets: D.AcomptesImmobilisations }[request]
  const r = Cgian22420C.montantMinimal({ dateAppreciationIn: date(periodEnd), demandeIn: demande(UNIT), membreDeGroupeIn: false, creditIn: money(creditCents) })
  return { minimumCents: cents(r.montantMinimal), admissible: r.recevable }
}

const MONTH_NAMES = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

const sum = (values: number[]) => values.reduce((s, v) => s + v, 0)

/** A typed amount the form takes, never negative; undefined when not answered. */
const positive = (cents: number | null | undefined) => (cents === undefined || cents === null ? undefined : Math.max(cents, 0))

/** An amount of a form scope, already rounded to the euro by the scope, in whole euros. */
const formEuros = (m: Parameters<typeof cents>[0]) => cents(m) / 100
/** An amount the form takes, in cents (0 when not answered). */
const formMoney = (c: number | undefined, name: string) => money(c ?? 0, name)

function lineOf(def: FormLineDef, status: LineStatus, values: { baseCents?: number | null; amountCents?: number | null; base?: number | null; amount?: number | null }, hint: string): VatReturnLine {
  const baseCents = def.columns === 'amount' ? null : (values.baseCents ?? 0)
  const amountCents = def.columns === 'base' ? null : (values.amountCents ?? 0)
  return {
    code: def.code,
    box: def.box,
    label: def.label,
    columns: def.columns,
    baseCents,
    amountCents,
    base: baseCents === null ? null : (values.base ?? roundEuros(baseCents)),
    amount: amountCents === null ? null : (values.amount ?? roundEuros(amountCents)),
    status,
    hint,
  }
}

const manual = (def: FormLineDef, hint: string) => lineOf(def, 'manual', {}, hint)
/** A base-only line the user may type for the period: the typed base, else the line to fill by hand. */
const typedBase = (adjustments: VatReturnAdjustments, def: FormLineDef, toFill: string, entered = 'Montant saisi pour cette période, hors comptabilité.') => {
  const cents = adjustments.baseLines?.[def.code]
  return cents === undefined ? manual(def, toFill) : lineOf(def, 'entered', { baseCents: Math.max(cents, 0) }, entered)
}
/** An amount line the user may type: `euros` on the form when typed, else the line to fill by hand. */
const typedAmount = (def: FormLineDef, cents: number | null | undefined, euros: number, status: LineStatus, filled: string, toFill: string) =>
  cents === undefined || cents === null ? manual(def, toFill) : lineOf(def, status, { amountCents: Math.max(cents, 0), amount: euros }, filled)
const total = (def: FormLineDef, euros: number, cents: number, hint: string) => lineOf(def, 'total', { amountCents: cents, amount: euros }, hint)

function byRate(buckets: RateBucket[][]): Map<number, { baseCents: number; vatCents: number }> {
  const out = new Map<number, { baseCents: number; vatCents: number }>()
  for (const bucket of buckets.flat()) {
    const current = out.get(bucket.rateBp) ?? { baseCents: 0, vatCents: 0 }
    current.baseCents += bucket.baseCents
    current.vatCents += bucket.vatCents
    out.set(bucket.rateBp, current)
  }
  return out
}

/** Rates outside the declared lines (8,5 %, 13 %...): folded into the unidentified VAT, to declare by hand. */
function otherRates(rates: Map<number, { baseCents: number; vatCents: number }>, declaredRates: DeclaredRates) {
  const declared = new Set<number>([...mainlandRates(declaredRates), declaredRates.overseasPress])
  const others = [...rates.entries()].filter(([rate]) => !declared.has(rate))
  return { baseCents: sum(others.map(([, v]) => v.baseCents)), vatCents: sum(others.map(([, v]) => v.vatCents)) }
}

/**
 * The import entries without a base (classify.ts importsWithoutBase) as
 * buckets of the normal rate, the base reconstituted from the VAT
 * (imports.ts reconstitutedImportBaseCents): Kledg's reading, shown with
 * the check importsWithoutBaseCheck.
 */
export function importsWithoutBaseBuckets(m: Pick<VatMovements, 'importsWithoutBase'>, rates: DeclaredRates): RateBucket[] {
  return m.importsWithoutBase.map((e) => ({ rateBp: rates.normal, baseCents: reconstitutedImportBaseCents(e.vatCents, rates.normal), vatCents: e.vatCents }))
}

/**
 * What @kledg/law says of an event on goods other than fixed assets or on
 * services whose VAT was deducted (CGI ann. II art. 207, IV, 2 and VI until
 * 2026, `Cgian2_207.regularisationAutresBiens`; CIBS art. L221-17, L224-8
 * and L211-45 from 2027, `Cibs_l221_17.disparition`,
 * `Cibs_l224_8.complementOuMinoration`, `Cibs_l211_45.consommationFinale`):
 * the VAT to pay back or to deduct, the exemption of a
 * proven destruction or theft, the deadline or the day it becomes
 * chargeable, the lines of the CA3 and the CA12, and from 2027 goods held on
 * cessation as a deemed supply, whose tax the law does not compute here:
 * Kledg shows it as a supply to declare. `held` is false on a day the law
 * holds no rule for the event (goods left on cessation before 2027).
 */
type Source = { label: string; url: string }
const linked = (label: string, text: Version | null | undefined): Source => ({ label, url: text?.url ?? '' })

/** What the law says of a stock or services event, before its lines; null on a day it holds no rule for the event. */
interface NonFixedAssetLaw {
  regime: 'cgi' | 'cibs'
  due: boolean
  exempt: boolean
  repaymentCents: number
  additionalDeductionCents: number
  deemedSupply: boolean
  deadline: string | null
  chargeableOn: string | null
  regularisation: 'deductedVatToRepay' | 'additionalDeduction' | null
  sources: Source[]
}

/** A whole percent as a Catala rate. */
function wholePercent(p: number): Decimal {
  if (!Number.isInteger(p) || p < 0 || p > 100) throw new RangeError(`deductiblePercent must be a whole percent between 0 and 100, got ${p}`)
  return new Decimal(BigInt(p), BigInt(100))
}

function nonFixedAssetLaw(event: StockRegularisationEvent): NonFixedAssetLaw | null {
  const day = event.eventOn
  const on = date(day)
  const vat = money(Math.max(event.vatCents, 0))
  const cause = event.kind === 'disappearance' ? (event.cause ?? 'unknown') : 'unknown'
  // LAW-IN-KLEDG: regularisation of goods other than fixed assets and of services, CGI ann. II art. 207, IV, 2 and VI until 2026-12-31, CIBS art. L221-17, L224-8 and L211-45 from 2027-01-01
  if (day >= '2027-01-01') {
    const empty = { regime: 'cibs' as const, exempt: false, repaymentCents: 0, additionalDeductionCents: 0, deemedSupply: false, deadline: null }
    if (event.kind === 'cessation') {
      const r = CibsL21145.consommationFinale({ dateAppreciationIn: on, evenementIn: CibsL21145.Evenement.CessationDesActivites(UNIT), ouvertDroitADeductionIn: true })
      if (!r.applicable) return null
      return { ...empty, due: false, deemedSupply: r.consommationFinale, chargeableOn: null, regularisation: null, sources: [linked('CIBS, art. L211-45, 2°', textInForce(CibsL21145, day)?.text)] }
    }
    const sources = [linked('CIBS, art. L224-8', textInForce(CibsL2248, day)?.text)]
    let evenement: CibsL2248.Evenement
    let exempt = false
    if (event.kind === 'disappearance') {
      const C = CibsL22117.CauseDeLaDisparition
      const causes = { destruction: C.Destruction, breakage: C.Destruction, theft: C.Vol, loss: C.Perte, unknown: C.AutreCause }
      const v = CibsL22117.disparition({ dateAppreciationIn: on, causeIn: causes[cause](UNIT), causeEtablieIn: event.proven, lieeAuxActivitesEconomiquesIn: event.lossInTheBusiness })
      sources.unshift(linked('CIBS, art. L221-17', textInForce(CibsL22117, day)?.text))
      exempt = !v.lienRompu
      evenement = v.lienRompu ? CibsL2248.Evenement.RuptureDuLien(UNIT) : CibsL2248.Evenement.AutreEvenement(UNIT)
    } else {
      evenement = event.kind === 'untaxedUse' ? CibsL2248.Evenement.UtilisationNOuvrantPasDroit(UNIT) : CibsL2248.Evenement.UtilisationOuvrantDroit(UNIT)
    }
    const r = CibsL2248.complementOuMinoration({
      dateAppreciationIn: on,
      evenementIn: evenement,
      taxeIn: vat,
      taxeDeduiteIn: event.kind === 'taxableUse' ? money(0) : vat,
      partDeductibleIn: wholePercent(event.deductiblePercent ?? (event.kind === 'taxableUse' ? 100 : 0)),
    })
    if (!r.applicable) return null
    const amount = cents(r.montant)
    return {
      ...empty,
      exempt,
      due: amount !== 0,
      repaymentCents: amount < 0 ? -amount : 0,
      additionalDeductionCents: amount > 0 ? amount : 0,
      chargeableOn: r.exigible ? day : null,
      regularisation: amount < 0 ? 'deductedVatToRepay' : amount > 0 ? 'additionalDeduction' : null,
      sources,
    }
  }
  if (event.kind === 'cessation') return null
  const text = textInForce(Cgian2207, day)
  if (!text) return null
  const C = Cgian2207.CauseDeLaDisparition
  const causes = { destruction: C.Destruction, breakage: C.Destruction, theft: C.Vol, loss: C.AutreCause, unknown: C.AutreCause }
  const E = Cgian2207.EvenementAutresBiens
  const evenement = event.kind === 'disappearance' ? E.Disparition(UNIT) : event.kind === 'untaxedUse' ? E.OperationNonSoumise(UNIT) : E.UtilisationOuvrantDroit(wholePercent(event.deductiblePercent ?? 100))
  const r = Cgian2207.regularisationAutresBiens({
    dateAppreciationIn: on,
    evenementIn: evenement,
    taxeIn: vat,
    causeIn: causes[cause](UNIT),
    justifieeIn: event.proven,
    utiliseOuCedeAvantIn: event.usedOrSoldBefore,
  })
  const repaymentCents = cents(r.reversement)
  const additionalDeductionCents = cents(r.deduction)
  const regularisation = repaymentCents > 0 ? 'deductedVatToRepay' : additionalDeductionCents > 0 ? 'additionalDeduction' : null
  const deadline = optional(r.dateLimite)
  return {
    regime: 'cgi',
    due: regularisation !== null,
    exempt: r.dispense,
    repaymentCents,
    additionalDeductionCents,
    deemedSupply: false,
    deadline: deadline === null ? null : isoDate(deadline),
    chargeableOn: null,
    regularisation,
    sources: [linked(`CGI, ann. II, art. 207, ${event.kind === 'taxableUse' ? 'IV, 2' : 'VI'}`, text.text)],
  }
}

/** The lines of the CA3 and the CA12 of a regularisation, on the latest millésime held up to the year of the event (2025 or 2026). */
function regularisationLines(day: string, regularisation: NonFixedAssetLaw['regularisation']): { ca3Line: string | null; ca12Line: string | null } {
  if (!regularisation) return { ca3Line: null, ca12Line: null }
  const { ca3, ca12 } = formRegularisationLines(regularisation, Number(day.slice(0, 4)))
  return { ca3Line: ca3.line, ca12Line: ca12.line }
}

export function stockRegularisationOf(event: StockRegularisationEvent, entry: StockRegularisationResult['entry'] = null): StockRegularisationResult {
  const found = nonFixedAssetLaw(event)
  const none = { regime: null, due: false, exempt: false, repaymentCents: 0, additionalDeductionCents: 0, deemedSupply: false, deadline: null, chargeableOn: null, ca3Line: null, ca12Line: null, sources: [] }
  if (!found) {
    const explanation =
      event.kind === 'cessation'
        ? 'Avant 2027, le CGI n’écrit aucune règle pour les biens qui restent à la cessation de l’activité\u00a0: un prélèvement pour des besoins privés ou une affectation à une opération non taxée s’enregistre comme une utilisation pour une opération non taxée.'
        : `Kledg ne connaît pas la règle de cette régularisation au ${formatIsoDateFr(event.eventOn)}\u00a0: calculez-la à la main.`
    return { ...event, ...none, held: false, explanation, entry }
  }
  const law = { ...found, ...regularisationLines(event.eventOn, found.regularisation) }
  const cited = law.sources.map((s) => s.label).join(', ')
  const lines = (line: string | null, other: string | null) => (line === null ? '' : ` (ligne ${line} de la CA3, ligne ${other ?? '?'} de la CA12)`)
  const when = law.deadline ? `, au plus tard le ${formatIsoDateFr(law.deadline)}` : law.chargeableOn ? `, exigible le ${formatIsoDateFr(law.chargeableOn)}` : ''
  let explanation: string
  if (law.deemedSupply) {
    explanation = `Biens détenus à la cessation des activités économiques\u00a0: une consommation finale, taxée comme une livraison à soi-même. Kledg la présente comme une livraison à déclarer\u00a0: portez sa base et sa TVA sur la ligne du taux des biens de la déclaration de la période\u00a0; Kledg ne calcule pas cette taxe (${cited}).`
  } else if (law.exempt) {
    explanation = `${event.cause === 'theft' ? 'Vol' : 'Destruction'} justifié${event.proof ? ` (${event.proof})` : ''}\u00a0: la TVA déduite de ${formatCentsFr(event.vatCents)} n’est pas reversée (${cited}). Gardez la preuve avec les pièces de l’exercice.`
  } else if (law.repaymentCents > 0) {
    explanation = `TVA déduite à reverser\u00a0: ${formatCentsFr(law.repaymentCents)}${lines(law.ca3Line, law.ca12Line)}${when} (${cited}).`
  } else if (law.additionalDeductionCents > 0) {
    explanation = `TVA à déduire\u00a0: ${formatCentsFr(law.additionalDeductionCents)}${lines(law.ca3Line, law.ca12Line)}${when} (${cited}).`
  } else {
    explanation = `Rien à régulariser (${cited}).`
  }
  return {
    ...event,
    held: true,
    regime: law.regime,
    due: law.due,
    exempt: law.exempt,
    repaymentCents: law.repaymentCents,
    additionalDeductionCents: law.additionalDeductionCents,
    deemedSupply: law.deemedSupply,
    deadline: law.deadline,
    chargeableOn: law.chargeableOn,
    ca3Line: law.ca3Line,
    ca12Line: law.ca12Line,
    explanation,
    sources: law.sources,
    entry,
  }
}

/**
 * The explanation of the line of the VAT deducted to pay back (CA3 15, CA12
 * 18): what Kledg reads, the deadline of a repayment for an event on the
 * last day of the period (`Cgian2_207.dateLimiteReversement`, CGI ann. II
 * art. 207, VI), and the events of the period recorded by the user with the
 * VAT @kledg/law has them pay back (stockRegularisationOf).
 */
function reversalExplanation(periodEnd: string | undefined, events: readonly StockRegularisationResult[]): string {
  const read = 'TVA déduite reversée\u00a0: avoirs de fournisseurs et régularisations comptabilisées (crédit net des comptes 44562, 44566 et 44563 sur une écriture).'
  const repayments = events.filter((e) => e.repaymentCents > 0)
  if (repayments.length > 0) {
    const total = repayments.reduce((t, e) => t + e.repaymentCents, 0)
    const booked = repayments.filter((e) => e.entry?.status === 'validated').reduce((t, e) => t + e.repaymentCents, 0)
    return `${read} Régularisations sur stocks et services de la période\u00a0: ${formatCentsFr(total)} à reverser${booked < total ? `, dont ${formatCentsFr(total - booked)} pas encore comptabilisés\u00a0: validez leur écriture pour qu’ils entrent dans cette ligne` : ', comptabilisés'}.`
  }
  if (periodEnd === undefined || !textInForce(Cgian2207, periodEnd)) return read
  const deadline = isoDate(Cgian2207.dateLimiteReversement({ dateAppreciationIn: date(periodEnd) }).dateLimite)
  return `${read} La TVA déduite sur des biens autres que des immobilisations (stocks, services) qui ont disparu ou servent une opération non taxée se reverse\u00a0: au plus tard le ${formatIsoDateFr(deadline)} pour un événement du ${formatIsoDateFr(periodEnd)} (CGI, ann. II, art. 207, VI). Enregistrez ces événements dans les régularisations sur stocks et services\u00a0: Kledg calcule la TVA à reverser.`
}

/** The part of the hint of CA3 line 21 (CA12 line 25) for the deductions of the events of the period (stockRegularisationOf). */
function deductionNote(events: readonly StockRegularisationResult[]): string {
  const deductions = events.filter((e) => e.additionalDeductionCents > 0)
  if (deductions.length === 0) return ''
  const total = deductions.reduce((t, e) => t + e.additionalDeductionCents, 0)
  const booked = deductions.filter((e) => e.entry?.status === 'validated').reduce((t, e) => t + e.additionalDeductionCents, 0)
  return ` Régularisations sur stocks de la période\u00a0: ${formatCentsFr(total)} à déduire${booked < total ? `, dont ${formatCentsFr(total - booked)} pas encore comptabilisés` : ''}.`
}

const UNIDENTIFIED_DEF: FormLineDef = { code: '?', box: null, label: 'TVA dont le taux n’a pas pu être déterminé, à répartir sur les lignes de taux', columns: 'base-tax' }

/**
 * A rate of Guadeloupe, Martinique and La Réunion in force at the end of the
 * period (CGI art. 296, `Cgi_296.taux`; CIBS art. L213-151 from 2027,
 * `Cibs_l213_151.niveauxTaux`), "de 8,5 %"; "en vigueur" when the period is
 * not dated or the law holds no rate for it.
 */
function overseasRateLabel(periodEnd: string | undefined, kind: 'normalBp' | 'reducedBp'): string {
  const bp = (d: Decimal) => Number((d.num * BigInt(10000)) / d.den)
  let rate: number | null = null
  if (periodEnd !== undefined) {
    const on = date(periodEnd)
    // LAW-IN-KLEDG: the rates of Guadeloupe, Martinique and La Réunion, CGI art. 296 until 2026-12-31, CIBS art. L213-151 from 2027-01-01
    if (textInForce(CibsL213151, periodEnd)) {
      const r = CibsL213151.niveauxTaux({ dateAppreciationIn: on, territoireIn: CibsL213151.Territoire.GuadeloupeMartiniqueReunion(UNIT) })
      rate = bp(kind === 'normalBp' ? r.normal : r.reduit)
    } else if (textInForce(Cgi278, periodEnd) && textInForce(Cgi296, periodEnd)) {
      const r = Cgi296.taux({ dateAppreciationIn: on })
      rate = bp(kind === 'normalBp' ? r.tauxNormal : r.tauxReduit)
    }
  }
  return rate !== null ? `de ${rateLabel(rate)}` : kind === 'normalBp' ? 'normal en vigueur' : 'réduit en vigueur'
}

const rateLabel = (rate: number) => `${rate % 100 === 0 ? rate / 100 : String(rate / 100).replace('.', ',')} %`

function rateLines(form: VatForm, rates: Map<number, { baseCents: number; vatCents: number }>, declared: DeclaredRates, unidentified: { baseCents: number; vatCents: number }): VatReturnLine[] {
  // Press at 1,05 % in Guadeloupe, Martinique and La Réunion: its own line T2 on the CA3, line 09 with the 2,1 % on the CA12
  const press = rates.get(declared.overseasPress)
  const lines = RATE_LINE_KINDS.flatMap((kind) => {
    const rate = declared[kind]
    const def = declaredLine(form, rate, 'mainland')
    const values = rates.get(rate) ?? { baseCents: 0, vatCents: 0 }
    const row = lineOf(def, 'computed', { baseCents: values.baseCents, amountCents: values.vatCents }, `Base et TVA au taux de ${rateLabel(rate)} : ventes (44571) et TVA autoliquidée (4452 et sous-comptes de 4457).`)
    if (kind !== 'superReduced' || !press) return [row]
    if (form === 'CA3') {
      return [lineOf(declaredLine('CA3', declared.overseasPress, 'overseas'), 'computed', { baseCents: press.baseCents, amountCents: press.vatCents }, 'Base et TVA au taux de 1,05 % (presse en Guadeloupe, en Martinique et à La Réunion) : ventes (44571) et TVA autoliquidée (4452 et sous-comptes de 4457).'), row]
    }
    return [
      lineOf(
        def,
        'computed',
        { baseCents: values.baseCents + press.baseCents, amountCents: values.vatCents + press.vatCents },
        'Base et TVA aux taux de 2,1 % et de 1,05 % (presse en Guadeloupe, en Martinique et à La Réunion) : ventes (44571) et TVA autoliquidée (4452 et sous-comptes de 4457).',
      ),
    ]
  })
  if (unidentified.vatCents !== 0 || unidentified.baseCents !== 0) {
    lines.push(lineOf(UNIDENTIFIED_DEF, 'manual', { baseCents: unidentified.baseCents, amountCents: unidentified.vatCents }, 'Écritures dont la TVA ne correspond à aucun taux unique : répartissez ces montants sur les lignes de taux. Ils sont compris dans le total de la TVA brute.'))
  }
  return lines
}

const CADRE_A_TAXED = ['A1', 'A2', 'A3', 'A4', 'A5', 'B1', 'B2', 'B3', 'B4'] as const
const CADRE_A_UNTAXED = ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F9'] as const

/**
 * The bases of cadre A of the CA3 as the form takes them
 * (`operationsRealisees` of Ca3_2026_cadre_a): each rounded to the euro, the form adds nothing there, so a
 * base typed by the user moves no other line.
 */
function roundCadreA(lines: VatReturnLine[]): void {
  const byCode = new Map(lines.map((l) => [l.code, l]))
  const cents = (code: string) => byCode.get(code)?.baseCents ?? 0
  const law = Ca3A.operationsRealisees({
    operationsTaxeesIn: CADRE_A_TAXED.map((code) => money(cents(code), code)),
    ligneB5In: money(cents('B5'), 'B5'),
    operationsNonTaxeesIn: CADRE_A_UNTAXED.map((code) => money(cents(code), code)),
    ligneF8In: money(cents('F8'), 'F8'),
  })
  const set = (code: string, euros: number) => {
    const row = byCode.get(code)
    if (row && row.base !== null) row.base = euros
  }
  CADRE_A_TAXED.forEach((code, i) => set(code, formEuros(law.operationsTaxeesArrondies[i])))
  CADRE_A_UNTAXED.forEach((code, i) => set(code, formEuros(law.operationsNonTaxeesArrondies[i])))
  set('B5', formEuros(law.ligneB5Arrondie))
  set('F8', formEuros(law.ligneF8Arrondie))
}

function computeCA3(input: ComputeInput): VatReturnComputation {
  const m = input.movements
  const stock = stockOfPeriod(input)
  const L = CA3_LINES
  // The lines the notice names for a disposal of a fixed asset (A2) and an import (A4, deducted VAT on 24)
  const disposal = ca3OperationLines('fixedAssetDisposal')
  const imported = ca3OperationLines('import')
  if (!imported.deductibleVat) throw new Error('Kledg ne connaît pas la ligne de la TVA déductible sur importations du formulaire 3310-CA3-SD.')
  // The lines of the operations with other member states and abroad (A3, B2 and its VAT on 17, B4, E2, E3, F2)
  const foreignServices = ca3OperationLines('serviceFromNonEstablished')
  const acquisitions = ca3OperationLines('intraEuAcquisition')
  if (!acquisitions.dueVat) throw new Error('Kledg ne connaît pas la ligne de la TVA sur acquisitions intracommunautaires du formulaire 3310-CA3-SD.')
  const art2831 = ca3OperationLines('purchaseFromNonEstablished283_1')
  const servicesAbroad = ca3OperationLines('serviceToForeignCustomer')
  const distanceSales = ca3OperationLines('distanceSaleTaxedElsewhere')
  const intraEuSupplies = ca3OperationLines('intraEuSupply')
  // Disposals and self-supplies of fixed assets: base on line A2, tax on the rate lines with the sales
  const rates = byRate([m.collected, m.assetDisposals, m.selfSupplies, m.autoliquidationGoods, m.autoliquidationServices, m.autoliquidationArt2831, m.autoliquidationDomestic])
  // Imports (44575, 44527 before, #143): their own rate lines I1 to I6 (forms.ts rateLineOf on Ca3_<millésime>_cadre_b, place import), 8,5 % and 1,05 % (I3, I6)
  // of a company seated overseas included; an import entry without a base at the normal rate on a base reconstituted
  const importBuckets = [...m.autoliquidationImports, ...importsWithoutBaseBuckets(m, input.rates)]
  const imports = byRate([importBuckets])
  const importRates = [...new Set([input.rates.normal, input.rates.intermediate, input.rates.reduced, input.rates.superReduced, ...imports.keys()])]
  const importLines = importRates.map((rate) => ({ rate, def: rateLineOf('CA3', rate, 'import') }))
  // A rate no import line names: to split by hand with the unidentified VAT
  const unplacedImports = importLines.filter((l) => l.def === null).map((l) => imports.get(l.rate) ?? { baseCents: 0, vatCents: 0 })
  const other = otherRates(rates, input.rates)
  const unidentified = {
    baseCents: sum(m.unidentified.map((u) => u.baseCents)) + other.baseCents + sum(unplacedImports.map((v) => v.baseCents)),
    vatCents: sum(m.unidentified.map((u) => u.vatCents)) + other.vatCents + sum(unplacedImports.map((v) => v.vatCents)),
  }
  const rateRows = rateLines('CA3', rates, input.rates, unidentified)
  // In the order of the form: I1 to I6; a rate other than the four of mainland France (I3, I6) only when the books hold it
  const formOrder = Object.values(L).map((l) => l.code)
  const mainlandImportRates = new Set([input.rates.normal, input.rates.intermediate, input.rates.reduced, input.rates.superReduced])
  const importRows = importLines
    .filter((l): l is { rate: number; def: FormLineDef } => l.def !== null && (mainlandImportRates.has(l.rate) || (imports.get(l.rate)?.vatCents ?? 0) !== 0))
    .sort((a, b) => formOrder.indexOf(a.def.code) - formOrder.indexOf(b.def.code))
    .map(({ rate, def }) => {
      const values = imports.get(rate) ?? { baseCents: 0, vatCents: 0 }
      return lineOf(def, 'computed', { baseCents: values.baseCents, amountCents: values.vatCents }, `Importations au taux de ${rateLabel(rate)} : TVA autoliquidée au sous-compte 44575 (44527 avant).`)
    })

  const l15 = lineOf(L.L15, 'computed', { amountCents: m.deductibleReversalCents }, reversalExplanation(input.periodEnd, stock))
  const l5B = manual(L.L5B, 'Insuffisances de déclarations antérieures, acompte congés : à remplir à la main.')
  const grossCents = sum([...rateRows, ...importRows].map((r) => r.amountCents ?? 0)) + m.deductibleReversalCents
  const l17Cents = sum(m.autoliquidationGoods.map((b) => b.vatCents))

  const l19 = lineOf(L.L19, 'computed', { amountCents: m.deductibleFixedAssetsCents }, 'TVA déductible sur immobilisations : débit net du compte 44562.')
  const l20 = lineOf(L.L20, 'computed', { amountCents: m.deductibleOtherCents }, 'TVA déductible sur autres biens et services : débit net du compte 44566, TVA autoliquidée comprise.')
  const l21Cents = m.salesCreditNotes.vatCents + m.autoliquidationReversalCents + m.transferredDeductibleCents + m.coefficientComplementCents
  const l21 = lineOf(L.L21, 'computed', { amountCents: l21Cents }, `TVA des avoirs clients (débit net de 44571), TVA autoliquidée annulée (débit net de 4452 et des sous-comptes de TVA autoliquidée de 4457), TVA transférée (44563) et complément de déduction de la régularisation du coefficient de déduction.${deductionNote(stock)}`)
  const l22 = lineOf(L.L22, 'computed', { amountCents: input.creditCarriedCents }, 'Crédit de TVA reporté : solde débiteur du compte 44567 au début de la période, à comparer avec la ligne 27 de la déclaration précédente.')
  const l2C = manual(L.L2C, 'Excédents de déclarations antérieures, acompte congés : à remplir à la main.')
  const deductibleCents = m.deductibleFixedAssetsCents + m.deductibleOtherCents + l21Cents + input.creditCarriedCents

  const creditCents = Math.max(deductibleCents - grossCents, 0)
  const adjustments = input.adjustments ?? {}
  const group = adjustments.groupMember === true
  const annex = input.vehicleTaxes || input.printedAdvertising ? vehicleTaxAnnex('CA3', input.vehicleTaxes ?? null, positive(adjustments.assimilatedTaxesCents), input.printedAdvertising) : null
  // Cadre B as the form adds it (`decompteTva` of Ca3_2026_cadre_b): every line rounded to the euro, then 16, 23, 25 or TD, 26
  // (never above 25), AA and 27 (a group member transfers its credit to the head of the group, CGI art. 1693 ter),
  // X5 (excise credit within line TD), 28, 29, Z5, AB and 32
  const law = Ca3B.decompteTva({
    tvaBruteIn: [...rateRows, ...importRows, l15].map((r, i) => money(r.amountCents ?? 0, `tvaBrute[${i}]`)),
    tvaDeductibleIn: [l19, l20, l21, l22].map((l) => money(l.amountCents ?? 0, l.code)),
    remboursementDemandeIn: money(Math.max(input.refundRequestedCents ?? 0, 0), 'refundRequestedCents'),
    finDAnneeIn: input.periodEnd?.slice(5, 7) === '12',
    membreDUnGroupeIn: group,
    creditAcciseConstateIn: formMoney(positive(adjustments.exciseCreditCents), 'exciseCreditCents'),
    acciseDueIn: formMoney(positive(adjustments.exciseDueCents), 'exciseDueCents'),
    taxesAssimileesIn: formMoney(annex ? annex.totalCents : positive(adjustments.assimilatedTaxesCents), 'assimilatedTaxesCents'),
  })
  const grossEuros = formEuros(law.ligne16)
  const deductibleEuros = formEuros(law.ligne23)
  const credit = formEuros(law.ligne25)
  const due = formEuros(law.ligneTd)
  const refund = formEuros(law.ligne26)
  const transferred = formEuros(law.ligneAa)
  const carried = formEuros(law.ligne27)
  const x5 = formEuros(law.ligneX5)
  const netDue = formEuros(law.ligne28)
  const l29Euros = formEuros(law.ligne29)
  const z5 = formEuros(law.ligneZ5)
  const paidByHead = formEuros(law.ligneAb)
  const toPay = formEuros(law.ligne32)
  const dueCents = Math.max(grossCents - deductibleCents, 0)
  const minimum = refundMinimumEuros('CA3', input.periodEnd)
  const base = (def: FormLineDef, toFill: string, entered?: string) => typedBase(adjustments, def, toFill, entered)
  const lines: VatReturnLine[] = [
    lineOf(L.A1, 'computed', { baseCents: sum(m.collected.map((b) => b.baseCents)) }, 'Ventes et prestations taxées : base des ventes dont la TVA est au compte 44571 (exigible sur la période).'),
    m.assetDisposals.length > 0 || m.selfSupplies.length > 0 || m.autoliquidationDomestic.length > 0
      ? lineOf(disposal.base, 'computed', { baseCents: sum([...m.assetDisposals, ...m.selfSupplies, ...m.autoliquidationDomestic].map((b) => b.baseCents)) }, 'Cessions d’immobilisations taxées (comptes 757 ou 775 seuls dans leur écriture), livraisons à soi-même d’immobilisations (compte 72 seul dans son écriture) et achats en France dont la société est redevable (TVA autoliquidée au sous-compte 44573 (44526 avant)) ; leur TVA est sur les lignes de taux. Ajoutez les autres livraisons à soi-même, que Kledg compte en A1.')
      : manual(disposal.base, 'Cessions d’immobilisations, livraisons à soi-même : Kledg les compte en A1, déplacez-les ici, sauf celles comptabilisées seules dans leur écriture (comptes 757, 775 ou 72). Les achats en France dont la société est redevable (sous-traitance du bâtiment, déchets) y viennent seuls quand leur TVA est au sous-compte 44573 (44526 avant).'),
    lineOf(foreignServices.base, 'computed', { baseCents: sum(m.autoliquidationServices.map((b) => b.baseCents)) }, 'Services achetés à un prestataire non établi en France (TVA autoliquidée au compte 4452, contrepartie hors comptes 60 et 2, ou au sous-compte 44572, prestataire établi hors de l’Union).'),
    lineOf(imported.base, 'computed', { baseCents: sum(importBuckets.map((b) => b.baseCents)) }, 'Importations : TVA autoliquidée au sous-compte 44575 (44527 avant) (CGI, art. 1695), base en charges ou immobilisations de la même écriture.'),
    base(L.A5, 'Sorties de régime fiscal suspensif taxées (CGI, art. 277 A) : à remplir à la main.'),
    base(L.B1, 'Redevables de l’accise sur les produits pétroliers seulement : à remplir à la main.'),
    lineOf(acquisitions.base, 'computed', { baseCents: sum(m.autoliquidationGoods.map((b) => b.baseCents)) }, 'Acquisitions intracommunautaires de biens (TVA autoliquidée au compte 4452, contrepartie en achats 60 ou immobilisations 2).'),
    base(L.B3, 'Achats d’électricité, de gaz naturel, de chaleur ou de froid auprès d’un fournisseur établi hors de France : à déplacer depuis A3 ou B2.', 'Montant saisi pour cette période, hors comptabilité. Retirez-le de la ligne A3 ou B2, où Kledg compte ces achats.'),
    lineOf(art2831.base, 'computed', { baseCents: sum(m.autoliquidationArt2831.map((b) => b.baseCents)) }, 'Achats auprès d’un assujetti non établi en France dont la société est redevable (article 283-1, second alinéa) : TVA autoliquidée au sous-compte 44576 (44528 avant), taxée sur les lignes de taux, jamais ligne 17.'),
    lineOf(L.B5, 'computed', { baseCents: m.salesCreditNotes.baseCents }, 'Avoirs et rabais accordés aux clients : base des écritures qui diminuent le compte 44571.'),
    manual(L.E1, 'Exportations hors UE : à déplacer depuis E2.'),
    lineOf(
      servicesAbroad.base,
      'computed',
      { baseCents: m.nonTaxedSalesCents + Math.max(m.ossServicesSalesCents, 0) },
      m.ossServicesSalesCents > 0
        ? 'Ventes (comptes 70) sans TVA, à répartir entre E1, E2 et F2 selon leur nature, et prestations de services taxées dans un autre État membre déclarées au guichet unique (TVA au compte 44579).'
        : 'Ventes (comptes 70) sans TVA : à répartir entre E1, E2 et F2 selon leur nature.',
    ),
    lineOf(distanceSales.base, 'computed', { baseCents: Math.max(m.ossGoodsSalesCents, 0) }, 'Ventes à distance de biens taxées dans un autre État membre et déclarées au guichet unique : base des ventes dont la TVA est au compte 44579 (sa TVA ne figure pas sur la CA3).'),
    base(L.E4, 'Importations dont la TVA due est nulle (exonération, suspension), hors achats en franchise : à remplir à la main.'),
    base(L.E5, 'Sorties de régime fiscal suspensif dont la TVA due est nulle : à remplir à la main.'),
    base(L.E6, 'Importations placées sous un régime fiscal suspensif (CGI, art. 277 A, I, 3°) : à remplir à la main.'),
    base(L.F1, 'Acquisitions intracommunautaires non taxées : à remplir à la main.'),
    manual(intraEuSupplies.base, `Livraisons intracommunautaires : à déplacer depuis ${servicesAbroad.base.code}. L’état récapitulatif des livraisons intracommunautaires du mois en donne le montant par client.`),
    base(L.F3, 'Livraisons d’électricité, de gaz naturel, de chaleur ou de froid à un acquéreur non établi en France : à déplacer depuis E2.', 'Montant saisi pour cette période, hors comptabilité. Retirez-le de la ligne E2, où Kledg compte ces ventes.'),
    base(L.F4, 'Redevables de l’accise sur les produits pétroliers seulement : à remplir à la main.'),
    base(L.F5, 'Redevables de l’accise sur les produits pétroliers seulement : à remplir à la main.'),
    base(L.F6, 'Achats, acquisitions intracommunautaires et importations en franchise de taxe (CGI, art. 275) : à remplir à la main.'),
    base(L.F7, 'Assujettis non établis en France seulement : ventes dont le client acquitte la TVA (CGI, art. 283-1, second alinéa).'),
    lineOf(L.F8, 'computed', { baseCents: m.nonTaxedCreditNotesCents }, 'Avoirs et rabais sur des ventes sans TVA : écritures sans TVA qui diminuent les comptes 70. Jamais de montant négatif sur cette ligne.'),
    base(L.F9, 'Représentant d’un assujetti unique seulement (CGI, art. 256 C) : opérations internes entre ses membres.'),
    ...rateRows,
    ...importRows,
    l15,
    l5B,
    total(L.L16, grossEuros, grossCents, 'Somme des lignes 08 à 5B arrondies.'),
    lineOf(acquisitions.dueVat, 'computed', { amountCents: l17Cents }, `TVA des acquisitions intracommunautaires déclarées ligne ${acquisitions.base.code}.`),
    l19,
    l20,
    l21,
    l22,
    l2C,
    total(L.L23, deductibleEuros, deductibleCents, 'Somme des lignes 19 à 2C arrondies.'),
    lineOf(imported.deductibleVat, 'computed', { amountCents: m.deductibleImportsCents }, 'TVA déduite (44562, 44566) dans les écritures d’importation : comprise dans les lignes 19 et 20.'),
    total(L.L25, credit, creditCents, 'Ligne 23 moins ligne 16, quand elle est positive.'),
    total(L.TD, due, dueCents, 'Ligne 16 moins ligne 23, quand elle est positive.'),
    refund > 0
      ? lineOf(L.L26, 'computed', { amountCents: refund * 100, amount: refund }, 'Remboursement demandé sur le formulaire 3519, enregistré avec le dépôt : l’écriture de liquidation le porte au compte 44583.')
      : manual(L.L26, `Remboursement demandé sur le formulaire 3519 : indiquez-le avec le dépôt, il diminue la ligne 27 et va au compte 44583.${minimum === null ? '' : ` La demande doit porter sur au moins ${minimum}\u00a0€ (CGI, annexe II, art. 242-0 C).`}`),
    group
      ? total(L.AA, transferred, creditCents, 'Membre d’un groupe (CGI, art. 1693 ter) : report de la ligne 25, transmis à la société tête de groupe ; rien ne se reporte ligne 27.')
      : manual(L.AA, 'Membres d’un groupe ayant opté pour la consolidation du paiement (CGI, art. 1693 ter) seulement : report de la ligne 25.'),
    total(L.L27, carried, group ? 0 : Math.max(creditCents - refund * 100, 0), 'Ligne 25 moins ligne 26 : à reporter ligne 22 de la prochaine déclaration.'),
    typedAmount(L.X4, adjustments.exciseCreditCents, formEuros(law.ligneX4), 'entered', 'Total des crédits d’accise sur les énergies constatés, saisi pour la période : reporté ligne X5 dans la limite de la TVA due.', 'Consommateurs d’énergie : total des crédits d’accise constatés. À remplir à la main.'),
    typedAmount(L.X5, adjustments.exciseCreditCents, x5, 'computed', 'Crédit d’accise sur les énergies imputé sur la TVA, dans la limite de la ligne TD ; le reliquat se demande en remboursement ligne Y5.', 'Consommateurs d’énergie : crédit d’accise de la ligne X4, dans la limite de la ligne TD. À remplir à la main ; il diminue les lignes 28 et 32.'),
    total(L.L28, netDue, Math.max(dueCents - x5 * 100, 0), 'Ligne TD moins le crédit d’accise imputé (X5).'),
    annex
      ? lineOf(L.L29, 'computed', { amountCents: annex.totalCents, amount: l29Euros }, `Total de l’annexe 3310-A : ${annex.subject}${adjustments.assimilatedTaxesCents == null ? '' : ' et autres taxes saisies'}. Elles s’ajoutent à la ligne 32, même avec un crédit de TVA.`)
      : typedAmount(L.L29, adjustments.assimilatedTaxesCents, l29Euros, 'entered', 'Total des lignes 47 à 133 de l’annexe 3310 A.', 'Taxes assimilées de l’annexe 3310 A : à remplir à la main. Les taxes sur les véhicules de tourisme se déclarent avec la déclaration de décembre ou du 4e trimestre, déposée en janvier : Kledg les calcule alors depuis le registre des véhicules. Elles s’ajoutent à la ligne 32, même avec un crédit de TVA.'),
    typedAmount(L.Z4, adjustments.exciseDueCents, formEuros(law.ligneZ4), 'entered', 'Total de l’accise sur les énergies due, saisi pour la période : reporté ligne Z5.', 'Consommateurs d’énergie : total de l’accise due. À remplir à la main.'),
    typedAmount(L.Z5, adjustments.exciseDueCents, z5, 'entered', 'Accise sur les énergies due, report de la ligne Z4.', 'Consommateurs d’énergie : accise due de la ligne Z4. À remplir à la main ; elle s’ajoute à la ligne 32, même avec un crédit de TVA.'),
    group
      ? total(L.AB, paidByHead, paidByHead * 100, 'Membre d’un groupe (CGI, art. 1693 ter) : lignes 28 + 29 + Z5, acquittées par la société tête de groupe.')
      : manual(L.AB, 'Membres d’un groupe ayant opté pour la consolidation du paiement (CGI, art. 1693 ter) seulement : lignes 28 + 29 + Z5.'),
    total(L.L32, toPay, toPay * 100, 'Lignes 28 + 29 + Z5 - AB.'),
  ]
  roundCadreA(lines)
  return {
    form: 'CA3',
    lines,
    result: {
      kind: due > 0 ? 'due' : credit > 0 ? 'credit' : 'nil',
      dueEuros: netDue,
      creditEuros: carried,
      refundEuros: refund,
      refundableEuros: group ? 0 : credit,
      refundMinimumEuros: minimum,
      refundableOfRightEuros: group ? 0 : credit,
      overpaymentEuros: 0,
      refundUnderMinimum: refundUnderMinimum('CA3', input.periodEnd, { refundableOfRightEuros: credit, overpaymentEuros: 0 }, refund),
      booksNetCents: grossCents - deductibleCents,
      vatDueEuros: due,
      totalToPayEuros: toPay,
      transferredEuros: transferred,
    },
    acomptes: null,
    annex,
    stockRegularisations: stock,
    refund3519: group || !input.periodEnd ? null : refund3519Worksheet({ periodEnd: input.periodEnd, creditEuros: credit, refundRequestedEuros: refund }),
  }
}

function computeCA12(input: ComputeInput): VatReturnComputation {
  const m = input.movements
  const stock = stockOfPeriod(input)
  const L = CA12_LINES
  const overseasRate = (kind: 'normalBp' | 'reducedBp') => overseasRateLabel(input.periodEnd, kind)
  // No line of intra-Community acquisitions on the CA12: they are taxed on the rate lines (notice 3517-S-SD 2026, lines 5A to 13)
  // No line of the CA12 holds the VAT of an import (`declarationDesImportations` of Ca12_2026_importations, notice 3517-S-NOT-SD): an importer files CA3 returns
  // (CGI art. 287, 3 ter). Kledg keeps the self-assessed imports on the rate lines so the return matches the books, and the check
  // ca12ImportsCheck (imports.ts) says they belong on a CA3
  const rates = byRate([m.collected, m.autoliquidationGoods, m.autoliquidationImports, importsWithoutBaseBuckets(m, input.rates)])
  const other = otherRates(rates, input.rates)
  const unidentified = {
    baseCents: sum(m.unidentified.map((u) => u.baseCents)) + other.baseCents,
    vatCents: sum(m.unidentified.map((u) => u.vatCents)) + other.vatCents,
  }
  const rateRows = rateLines('CA12', rates, input.rates, unidentified)
  const ac = lineOf(
    L.AC,
    'computed',
    { baseCents: sum(m.autoliquidationServices.map((b) => b.baseCents)), amountCents: sum(m.autoliquidationServices.map((b) => b.vatCents)) },
    'Services achetés à un prestataire non établi en France (TVA autoliquidée au compte 4452, contrepartie hors comptes 60 et 2, ou au sous-compte 44572, prestataire établi hors de l’Union).',
  )
  const ab = lineOf(
    L.AB,
    'computed',
    { baseCents: sum(m.autoliquidationArt2831.map((b) => b.baseCents)), amountCents: sum(m.autoliquidationArt2831.map((b) => b.vatCents)) },
    'Achats auprès d’un assujetti non établi en France dont la société est redevable (article 283-1, second alinéa)\u00a0: TVA autoliquidée au sous-compte 44576 (44528 avant).',
  )
  // Disposals of fixed assets (757, 775) alone in their entry: line 11, in line 16 and off the base of the acomptes
  const l11 =
    m.assetDisposals.length > 0
      ? lineOf(ca12DisposalLineDef(), 'computed', { baseCents: sum(m.assetDisposals.map((b) => b.baseCents)), amountCents: sum(m.assetDisposals.map((b) => b.vatCents)) }, 'Cessions d’immobilisations taxées : écritures dont la TVA collectée n’a pour produit que les comptes 757 ou 775. Déduites de la base des acomptes (ligne 57).')
      : null
  // Self-supplies of fixed assets (72) alone in their entry: line 12, in line 16 and off the base of the acomptes
  const l12 =
    m.selfSupplies.length > 0
      ? lineOf(L.L12, 'computed', { baseCents: sum(m.selfSupplies.map((b) => b.baseCents)), amountCents: sum(m.selfSupplies.map((b) => b.vatCents)) }, 'Livraisons à soi-même d’immobilisations : écritures dont la TVA collectée n’a pour produit que le compte 72 (production immobilisée). Déduites de la base des acomptes (ligne 57).')
      : null
  // French purchases whose buyer is liable (44526): line 13 (notice: art. 283-2 sexies, octies and nonies)
  const l13 =
    m.autoliquidationDomestic.length > 0
      ? lineOf(L.L13, 'computed', { baseCents: sum(m.autoliquidationDomestic.map((b) => b.baseCents)), amountCents: sum(m.autoliquidationDomestic.map((b) => b.vatCents)) }, 'Achats en France dont la société est redevable (sous-traitance du bâtiment, déchets, communications électroniques) : TVA autoliquidée au sous-compte 44573 (44526 avant). Ajoutez les droits d’auteur soumis à la retenue de TVA.')
      : null
  const special = [ab, ac, l11, l12, l13]
  const taxCents = sum(rateRows.map((r) => r.amountCents ?? 0)) + sum(special.map((l) => l?.amountCents ?? 0))
  const l18 = lineOf(L.L18, 'computed', { amountCents: m.deductibleReversalCents }, reversalExplanation(input.periodEnd, stock))
  const grossCents = taxCents + m.deductibleReversalCents

  const l20 = lineOf(L.L20, 'computed', { amountCents: m.deductibleOtherCents }, 'TVA déductible sur autres biens et services : débit net du compte 44566, TVA autoliquidée comprise.')
  const l23 = lineOf(L.L23, 'computed', { amountCents: m.deductibleFixedAssetsCents }, 'TVA déductible sur immobilisations : débit net du compte 44562.')
  const l24 = lineOf(L.L24, 'computed', { amountCents: input.creditCarriedCents }, 'Crédit antérieur : solde débiteur du compte 44567 au début de l’année, à comparer avec la ligne 51 de la CA12 précédente.')
  const l25Cents = m.salesCreditNotes.vatCents + m.autoliquidationReversalCents + m.transferredDeductibleCents + m.coefficientComplementCents
  const l25 = lineOf(L.L25, 'computed', { amountCents: l25Cents }, `TVA des avoirs clients (débit net de 44571), TVA autoliquidée annulée (débit net de 4452 et des sous-comptes de TVA autoliquidée de 4457), TVA transférée (44563) et complément de déduction de la régularisation du coefficient de déduction.${deductionNote(stock)}`)
  const deductibleCents = m.deductibleOtherCents + m.deductibleFixedAssetsCents + input.creditCarriedCents + l25Cents
  const line58 = ca12Line58(m.acomptePayments, m.acomptesPaidCents)
  const line58Boxes = [line58.julyYear === null ? null : `juillet ${line58.julyYear}`, line58.decemberYear === null ? null : `décembre ${line58.decemberYear}`].filter((b) => b !== null)
  const l30Line = lineOf(
    L.L30,
    'computed',
    { amountCents: Math.max(m.acomptesPaidCents, 0) },
    `Acomptes de juillet et de décembre payés : débit net du compte 44581 sur l’année. Ajoutez les acomptes restant dus (colonne 2).${line58Boxes.length > 0 ? ` Ligne 58 : cochez ${line58Boxes.join(' et ')} (acomptes déduits, lus à la date de leur paiement).` : ''}`,
  )
  const adjustments = input.adjustments ?? {}
  // Line 52: the credit the company sets against the next instalments (form 3516), typed with the instalments of the
  // next year; cadre VI takes it out of line 51 and caps it at the credit left
  const l52Cents = positive(adjustments.instalments?.creditCents)
  const annex = input.vehicleTaxes || input.printedAdvertising ? vehicleTaxAnnex('CA12', input.vehicleTaxes ?? null, positive(adjustments.assimilatedTaxesCents), input.printedAdvertising) : null

  // The totals as the form adds them: 16, 19, 22, 26, 28 or 29, 33 or 34, 35, cadre VI (49 to 56, X5 within line
  // 33), line 57 = 16 - (11 + 12 + 22) and cadre VII. Lines 17, AD, 21 and AE are not in the books; line 52 is typed
  // with the instalments.
  // LAW-IN-KLEDG: the cadres of the 3517-S-SD chained as the form carries them (I and II into III, III into VII,
  // VII box d into VI as line 50), form 3517-S-SD and its notice 3517-S-NOT-SD
  const totalsOf = (refundRequestedCents: number, transferDeathOrGroupEntry: boolean) => {
    const i = Ca12I.tvaBrute({
      taxesLignes5aA13In: [...rateRows, ...special].map((l, n) => money(l?.amountCents ?? 0, `taxesLignes5aA13[${n}]`)),
      remboursementsProvisionnelsIn: money(0),
      tvaAReverserIn: money(l18.amountCents ?? 0, '18'),
      sommesAAjouterIn: money(0),
    })
    const ii = Ca12II.tvaDeductible({
      deductionsSurFacturesIn: money(l20.amountCents ?? 0, '20'),
      deductionsForfaitairesIn: money(0),
      tvaSurImmobilisationsIn: money(l23.amountCents ?? 0, '23'),
      creditAnterieurIn: money(l24.amountCents ?? 0, '24'),
      complementsDeDeductionsIn: money(l25.amountCents ?? 0, '25'),
      sommesAImputerIn: money(0),
    })
    const iii = Ca12III.tvaNette({ ligne19In: i.ligne19, ligne26In: ii.ligne26, acomptesPayesIn: money(l30Line.amountCents ?? 0, '30'), acomptesRestantAPayerIn: money(0) })
    const vii = Ca12VII.demandeDeRemboursement({
      ligne29In: iii.ligne29,
      ligne34In: iii.ligne34,
      remboursementDemandeIn: money(refundRequestedCents, 'refundRequestedCents'),
      cessionDecesOuEntreeDansUnGroupeIn: transferDeathOrGroupEntry,
    })
    const rounded = (c: number | null | undefined, name: string) => Ca12Arrondis.arrondiFiscal({ montantIn: formMoney(c ?? undefined, name) }).montantArrondi
    const vi = Ca12VI.recapitulation({
      ligne11In: rounded(l11?.amountCents, '11'),
      ligne12In: rounded(l12?.amountCents, '12'),
      ligne16In: i.ligne16,
      ligne22In: ii.ligne22,
      ligne33In: iii.ligne33,
      ligne35In: iii.ligne35,
      remboursementDemandeIn: vii.caseD,
      creditAImputerSurAcomptesIn: formMoney(l52Cents, 'creditOnNextInstalmentsCents'),
      creditAcciseConstateIn: formMoney(positive(adjustments.exciseCreditCents), 'exciseCreditCents'),
      acciseDueIn: formMoney(positive(adjustments.exciseDueCents), 'exciseDueCents'),
      taxesAssimileesIn: formMoney(annex ? annex.totalCents : positive(adjustments.assimilatedTaxesCents), 'assimilatedTaxesCents'),
    })
    return { i, ii, iii, vi, vii }
  }
  // Cadre VII: a credit of line 29 under 150 € is not refundable, "uniquement en cas de cession, décès, entrée dans
  // un groupe TVA" (it is carried); the overpayment of line 34 is. Kledg does not know whether one of these cases
  // applies: a request above what the minimum leaves is kept as recorded, read as such a case (the credit of line
  // 29 in box a), and the result says it is under the minimum. Shown, not enforced.
  const requestedCents = Math.max(input.refundRequestedCents ?? 0, 0)
  const ofRight = totalsOf(requestedCents, false)
  const law = roundEuros(requestedCents) > formEuros(ofRight.vii.caseC) ? totalsOf(requestedCents, true) : ofRight
  const minimum = refundMinimumEuros('CA12', input.periodEnd)
  const taxEuros = formEuros(law.i.ligne16)
  const grossEuros = formEuros(law.i.ligne19)
  const deductibleEuros = formEuros(law.ii.ligne26)
  const l28 = formEuros(law.iii.ligne28)
  const l29 = formEuros(law.iii.ligne29)
  const l33 = formEuros(law.iii.ligne33)
  const l34 = formEuros(law.iii.ligne34)
  const l35 = formEuros(law.iii.ligne35)
  const refund = formEuros(law.vi.ligne50)
  const refundableOfRight = formEuros(ofRight.vii.caseC)
  const underMinimum = refundUnderMinimum('CA12', input.periodEnd, { refundableOfRightEuros: refundableOfRight, overpaymentEuros: l34 }, refund)
  const boxA = formEuros(law.vii.caseA)
  const boxC = formEuros(law.vii.caseC)
  const l51 = formEuros(law.vi.ligne51)
  const x5 = formEuros(law.vi.ligneX5)
  const l54 = formEuros(law.vi.ligne54)
  const l55 = formEuros(law.vi.ligne55)
  const z5 = formEuros(law.vi.ligneZ5)
  const l56 = formEuros(law.vi.ligne56)
  const base = (def: FormLineDef, toFill: string, entered?: string) => typedBase(adjustments, def, toFill, entered)
  const l57 = formEuros(law.vi.ligne57)
  const regimeEnds = input.lastReturn ?? (input.periodEnd !== undefined && lastSimplifiedReturn(input.periodEnd))
  const next = regimeEnds ? null : nextInstalments(input.periodEnd, l57)
  const nextDue = next?.due ?? false
  const ruleUnknown = !regimeEnds && next === null
  const instalments = nextDue ? (next?.instalments ?? []) : []
  const euroOf = (month: number) => instalments.find((i) => i.month === month)?.euros ?? 0
  const sharesText = instalments.map((i) => `${i.percent}\u00a0% en ${i.monthName}`).join(', ').replace(/, ([^,]*)$/, ' et $1')
  const booksNetCents = grossCents - deductibleCents - Math.max(m.acomptesPaidCents, 0)

  const lines: VatReturnLine[] = [
    base(L.L01, 'Achats, acquisitions intracommunautaires et importations en franchise de taxe (CGI, art. 275) : à remplir à la main.'),
    manual(L.L02, 'Exportations hors UE : à déplacer depuis la ligne 03.'),
    lineOf(
      L.L03,
      'computed',
      { baseCents: m.nonTaxedSalesCents + Math.max(m.ossServicesSalesCents, 0) },
      m.ossServicesSalesCents > 0
        ? 'Ventes (comptes 70) sans TVA, à répartir entre les lignes 02, 03 et 04 selon leur nature, et prestations de services taxées dans un autre État membre déclarées au guichet unique (TVA au compte 44579).'
        : 'Ventes (comptes 70) sans TVA : à répartir entre les lignes 02, 03 et 04 selon leur nature.',
    ),
    lineOf(L.L3A, 'computed', { baseCents: Math.max(m.ossGoodsSalesCents, 0) }, 'Ventes à distance de biens taxées dans un autre État membre et déclarées au guichet unique : base des ventes dont la TVA est au compte 44579 (sa TVA ne figure pas sur la CA12).'),
    base(L.L3B, 'Redevables de l’accise sur les produits pétroliers seulement : à remplir à la main.'),
    manual(L.L04, 'Livraisons intracommunautaires : à déplacer depuis la ligne 03.'),
    base(L.L4B, 'Assujettis non établis en France seulement : ventes dont le client acquitte la TVA (CGI, art. 283-1, second alinéa).'),
    base(L.L4D, 'Livraisons d’électricité, de gaz naturel, de chaleur ou de froid à un acquéreur non établi en France : à déplacer depuis la ligne 03.', 'Montant saisi pour cette période, hors comptabilité. Retirez-le de la ligne 03, où Kledg compte ces ventes.'),
    ...rateRows,
    manual(L.L5B, 'Produits pétroliers au taux normal : à remplir à la main.'),
    manual(L.L07, 'Opérations réalisées dans les DOM au taux de 8,5 % : à remplir à la main.'),
    manual(L.L08, 'Opérations réalisées dans les DOM au taux de 2,1 % : à remplir à la main.'),
    manual(L.L9A, 'Produits pétroliers au taux de 13 % : à remplir à la main.'),
    manual(L.L10, 'Opérations taxées à un ancien taux : à remplir à la main.'),
    manual(L.AA, 'Achats d’électricité, de gaz naturel, de chaleur ou de froid auprès d’un fournisseur établi hors de France : à déplacer depuis la ligne AC ou les lignes de taux.'),
    ab,
    ac,
    l11 ?? manual(ca12DisposalLineDef(), 'Cessions d’immobilisations : Kledg les compte avec les ventes, déplacez-les ici.'),
    l12 ?? manual(L.L12, 'Livraisons à soi-même : Kledg lit celles d’immobilisations au compte 72, seul dans son écriture ; les autres sont comptées avec les ventes, déplacez-les ici.'),
    l13 ?? manual(L.L13, 'Autres opérations imposables : droits d’auteur soumis à la retenue de TVA, à remplir à la main. Les achats en France dont la société est redevable (sous-traitance du bâtiment, déchets) y viennent seuls quand leur TVA est au sous-compte 44573 (44526 avant).'),
    total(L.L16, taxEuros, taxCents, 'Somme des lignes 5A à 13 arrondies.'),
    manual(L.L17, 'Remboursements provisionnels obtenus dans l’année : à remplir à la main.'),
    l18,
    manual(L.AD, 'Insuffisances de déclaration constatées : à remplir à la main.'),
    total(L.L19, grossEuros, grossCents, 'Lignes 16 + 17 + 18 + AD.'),
    l20,
    manual(L.L21, 'Déduction forfaitaire des frais généraux, sur option : à remplir à la main.'),
    total(L.L22, formEuros(law.ii.ligne22), m.deductibleOtherCents, 'Lignes 20 + 21.'),
    l23,
    l24,
    l25,
    manual(L.AE, 'Crédit imputé sur les acomptes, excédents constatés : à remplir à la main.'),
    total(L.L26, deductibleEuros, deductibleCents, 'Lignes 22 + 23 + 24 + 25 + AE.'),
    manual(L.L2E, 'Dont TVA déductible sur les produits pétroliers : à remplir à la main.'),
    total(L.L28, l28, Math.max(grossCents - deductibleCents, 0), 'Ligne 19 moins ligne 26, quand elle est positive.'),
    total(L.L29, l29, Math.max(deductibleCents - grossCents, 0), 'Ligne 26 moins ligne 19, quand elle est positive.'),
    l30Line,
    total(L.L33, l33, Math.max(booksNetCents, 0), 'Ligne 28 moins les acomptes de la ligne 30, quand elle est positive.'),
    total(L.L34, l34, Math.max(m.acomptesPaidCents - Math.max(grossCents - deductibleCents, 0), 0), 'Acomptes de la ligne 30 moins la ligne 28, quand elle est positive.'),
    total(L.L35, l35, Math.max(-booksNetCents, 0), 'Lignes 29 + 34 : crédit à reporter ligne 24 de la prochaine CA12 ou à imputer sur le prochain acompte.'),
    total(L.L49, l35, Math.max(-booksNetCents, 0), 'Report de la ligne 35.'),
    refund > 0
      ? lineOf(L.L50, 'computed', { amountCents: refund * 100, amount: refund }, 'Remboursement demandé au cadre VII, enregistré avec le dépôt : l’écriture de liquidation le porte au compte 44583.')
      : manual(L.L50, `Remboursement demandé au cadre VII : indiquez-le avec le dépôt, il diminue la ligne 51 et va au compte 44583.${minimum === null ? '' : ` Le crédit de la ligne 29 se rembourse à partir de ${minimum}\u00a0€ (CGI, annexe II, art. 242-0 C).`}`),
    total(L.L51, l51, l51 * 100, 'Ligne 49 moins les lignes 50 et 52 : à reporter ligne 24 de la prochaine CA12.'),
    l52Cents === undefined
      ? manual(L.L52, 'Crédit imputé sur les prochains acomptes (imprimé n° 3516) : à remplir à la main, ou à saisir avec les acomptes de l’année suivante ; il diminue la ligne 51 et la ligne 02 de l’avis d’acompte 3514 le reprend.')
      : lineOf(L.L52, 'entered', { amountCents: formEuros(law.vi.ligne52) * 100, amount: formEuros(law.vi.ligne52) }, 'Crédit imputé sur les prochains acomptes (imprimé n° 3516), saisi avec les acomptes : il diminue la ligne 51 et la ligne 02 du premier avis d’acompte 3514 le reprend.'),
    typedAmount(L.X4, adjustments.exciseCreditCents, formEuros(law.vi.ligneX4), 'entered', 'Total des crédits d’accise sur les énergies constatés, saisi pour la période : reporté ligne X5 dans la limite de la TVA due.', 'Consommateurs d’énergie : total des crédits d’accise constatés. À remplir à la main.'),
    typedAmount(L.X5, adjustments.exciseCreditCents, x5, 'computed', 'Crédit d’accise sur les énergies imputé sur la TVA, dans la limite de la ligne 33 ; le reliquat se demande en remboursement ligne Y5.', 'Consommateurs d’énergie : crédit d’accise de la ligne X4, dans la limite de la ligne 33. À remplir à la main ; il diminue les lignes 54 et 56.'),
    manual(L.Y5, 'Consommateurs d’énergie : reliquat du crédit d’accise à rembourser (report de la ligne Y4).'),
    total(L.L54, l54, Math.max(Math.max(booksNetCents, 0) - x5 * 100, 0), 'Ligne 33 moins le crédit d’accise imputé (X5).'),
    annex
      ? lineOf(L.L55, 'computed', { amountCents: annex.totalCents, amount: l55 }, `Total des lignes 36 à 94 : ${annex.subject}${adjustments.assimilatedTaxesCents == null ? '' : ' et autres taxes saisies'}. Elles s’ajoutent à la ligne 56, même avec un crédit de TVA.`)
      : typedAmount(L.L55, adjustments.assimilatedTaxesCents, l55, 'entered', 'Total des lignes 36 à 94.', 'Taxes assimilées (lignes 36 à 94) : à remplir à la main. Elles s’ajoutent à la ligne 56, même avec un crédit de TVA.'),
    typedAmount(L.Z4, adjustments.exciseDueCents, formEuros(law.vi.ligneZ4), 'entered', 'Total de l’accise sur les énergies due, saisi pour la période : reporté ligne Z5.', 'Consommateurs d’énergie : total de l’accise due. À remplir à la main.'),
    typedAmount(L.Z5, adjustments.exciseDueCents, z5, 'entered', 'Accise sur les énergies due, report de la ligne Z4.', 'Consommateurs d’énergie : accise due de la ligne Z4. À remplir à la main ; elle s’ajoute à la ligne 56, même avec un crédit de TVA.'),
    total(L.L56, l56, l56 * 100, 'Lignes 54 + 55 + Z5 : la TVA nette due, plus les taxes assimilées et l’accise sur les énergies.'),
    total(L.L57, l57, Math.max(taxCents - (l11?.amountCents ?? 0) - (l12?.amountCents ?? 0) - m.deductibleOtherCents, 0), regimeEnds ? 'Ligne 16 moins les lignes 11, 12 et 22. Dernière CA12 : le régime simplifié est supprimé au 1er janvier 2027, aucun acompte n’est dû ensuite.' : ruleUnknown ? 'Ligne 16 moins les lignes 11, 12 et 22\u00a0: Kledg ne connaît pas la règle des acomptes de l’année suivante (CGI, art. 287, 3), calculez-les à la main.' : sharesText ? `Ligne 16 moins les lignes 11, 12 et 22\u00a0: ${sharesText} de l’année suivante.` : 'Ligne 16 moins les lignes 11, 12 et 22\u00a0: pas d’acompte l’année suivante.'),
    total(L.VIIa, boxA, boxA * 100, minimum !== null && l29 > 0 && boxA === 0 ? `Le crédit de la ligne 29 est inférieur à ${minimum}\u00a0€ : il n’est pas remboursable (sauf cession, décès ou entrée dans un groupe TVA) et se reporte.` : 'Crédit de la ligne 29.'),
    total(L.VIIb, l34, l34 * 100, 'Excédent de versement de la ligne 34.'),
    total(L.VIIc, boxC, boxC * 100, 'Lignes a + b : le plus que la demande peut porter.'),
    total(L.VIId, refund, refund * 100, 'Le remboursement de la ligne 50.'),
    total(L.VIIe, boxC - refund, (boxC - refund) * 100, 'Lignes c - d.'),
  ]
  return {
    form: 'CA12',
    lines,
    result: {
      kind: l33 > 0 ? 'due' : l35 > 0 ? 'credit' : 'nil',
      dueEuros: l54,
      creditEuros: l51,
      refundEuros: refund,
      refundableEuros: l35,
      refundMinimumEuros: minimum,
      refundableOfRightEuros: refundableOfRight,
      overpaymentEuros: l34,
      // The request, or the credit of line 29 it rests on, is under the minimum
      refundUnderMinimum: underMinimum,
      booksNetCents,
      vatDueEuros: l33,
      totalToPayEuros: l56,
      transferredEuros: 0,
    },
    acomptes: {
      paidCents: Math.max(m.acomptesPaidCents, 0),
      line58,
      nextBaseEuros: l57,
      nextDue,
      regimeEnds,
      nextJulyEuros: euroOf(7),
      nextDecemberEuros: euroOf(12),
      nextInstalments: instalments,
      ruleUnknown,
      exemptionThresholdEuros: next?.thresholdEuros ?? null,
      notices3514: instalment3514Worksheets(l57, instalments, {
        creditEuros: formEuros(law.vi.ligne52),
        reducedEuros: Object.fromEntries(
          Object.entries(adjustments.instalments?.reducedCents ?? {}).flatMap(([month, cents]) => (cents === undefined || cents === null ? [] : [[month, roundEuros(cents)]])),
        ),
        // Line 04: the estimate of the next year, set against the instalments declared before each notice (none paid yet)
        estimatedYearVatEuros: adjustments.instalments?.estimatedYearVatCents == null ? null : roundEuros(Math.max(adjustments.instalments.estimatedYearVatCents, 0)),
      }),
    },
    annex,
    stockRegularisations: stock,
    refund3519: null,
  }
}

/** The events of the period with what @kledg/law says of each. */
const stockOfPeriod = (input: ComputeInput): StockRegularisationResult[] => (input.stockRegularisations ?? []).map(({ event, entry }) => stockRegularisationOf(event, entry))

export function computeVatReturn(input: ComputeInput): VatReturnComputation {
  return input.form === 'CA3' ? computeCA3(input) : computeCA12(input)
}
