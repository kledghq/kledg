/**
 * The entry an invoice posts, on plain values (accounts already resolved in
 * the fiscal year of the invoice). Separate from the service so the
 * accounting rules are tested without a database.
 *
 * Purchase (journal AC), PCG art. 1121-1 list of accounts:
 * - 401 Fournisseurs, credit of the total including tax, with the tiers'
 *   auxiliary account (FEC CompAuxNum);
 * - expense accounts (class 6) or fixed asset accounts (class 2), debit of
 *   each line's total excluding tax;
 * - deductible VAT, debit per rate: 44566 "TVA sur autres biens et
 *   services", or 44562 "TVA sur immobilisations" for fixed asset lines.
 *   The VAT of services is deductible once paid (CGI art. 271, I, 2: the
 *   right to deduct arises when the tax is due at the supplier, on receipt
 *   of the price, art. 269, 2, c; BOI-TVA-DED-20-10-20): until the payment
 *   it waits in 44588 "TVA déductible en attente de paiement" (subdivision
 *   of 4458 "taxes à régulariser ou en attente"), moved to 44566 when the
 *   payment is recorded or the invoice lettered (vat-transfer.ts), unless
 *   the supplier opted for debits (Tiers.vatOnDebits, a mention of its
 *   invoices). The rule is the same for a fixed asset that is a service
 *   (software made to order, installation works): its VAT waits in 44588
 *   too and moves to 44562 with the payment; a fixed asset that is a good
 *   keeps 44562 on the invoice (CGI art. 269, 2, a: due on delivery).
 *   Until 2026-12-31: CGI art. 271, I, 2
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053545646)
 *   with art. 269, 2, c
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044983827).
 *   From 2027-01-01: CIBS art. L222-2
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525181)
 *   and L224-2 with L214-6; the first paragraph of CGI art. 269, 2, c stays
 *   in force (ordonnance 2025-1247, art. 15). The rule is
 *   Cgi_271.naissanceDroitDeduction of @kledg/law (vatWaitsForPayment).
 *   A company under the VAT franchise (CGI art. 293 B) deducts nothing: the
 *   VAT is part of the cost of each line. A partly exempt company deducts
 *   the share of its coefficient de déduction (CGI ann. II art. 205), the
 *   rest is part of the cost of each line, in proportion to the bases.
 *
 * - A purchase whose VAT the company itself owes (reverseCharge: an
 *   intra-Community acquisition of goods, a service of a supplier not
 *   established in France, or a domestic operation the law makes the
 *   customer liable for: construction subcontracting, waste, telecoms,
 *   gas and electricity, emission allowances, CGI art. 283, 2 quinquies
 *   to 2 decies): the invoice bears no VAT, every line is at
 *   0 %. The VAT at `rateBp` on the total excluding tax is due, credit of
 *   4452 "TVA due intracommunautaire" for an intra-Community operation, of
 *   a sub-account of 4457 otherwise (PCG art. 1214-44,
 *   self-assessed-accounts.ts), and deducted in
 *   the same entry, debit of 44566 (44562 for the fixed asset lines), for
 *   the share the company deducts; the rest is a cost of the lines. Never
 *   waiting for the payment: the right to deduct arises when the tax is
 *   due, and it is due on the operation, not on its payment. Until
 *   2026-12-31: CGI art. 283, 2 and 2 bis
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051214570),
 *   due under art. 269, 2, b bis and d
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044983827).
 *   From 2027-01-01: CIBS art. L215-5
 *   (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525595),
 *   due under art. L214-7 and L214-3. The VAT return reads 4452 with a
 *   class 60 or 2 counterpart as acquisitions (CA3 B2), any other as
 *   services (A3), 44572 as services (A3) and 44573 on line A2,
 *   lib/vat-returns/classify.ts.
 *
 * Sale (journal VE):
 * - 411 Clients, debit of the total including tax, with the auxiliary account;
 * - revenue accounts (class 7), credit of each line's total excluding tax;
 * - collected VAT, credit per rate: 44571 "TVA collectée". For services, VAT
 *   is due when the price is received (CGI art. 269, 2, c) unless the
 *   company opted to pay it on debits: until then it waits in 44574 "TVA
 *   collectée en attente d'encaissement" (subdivision of 4457), moved to
 *   44571 when the payment is recorded (invoice-payments.service.ts).
 * - A sale taxed in another EU member state through the one-stop shop
 *   (ossCountry, oss.ts, #190): its VAT goes to 44579 "TVA collectée due
 *   dans un autre État membre (guichet unique)" on the invoice, never to
 *   44574: the cash basis of CGI art. 269, 2, c is a French rule, and the
 *   OSS return declares the VAT of the quarter of the supply.
 *
 * A credit note (type 381) posts the same lines on the opposite sides.
 *
 * A deposit invoice (facture d'acompte, type 386) books no revenue and no
 * expense: its lines excluding tax go to 4191 "Clients - Avances et
 * acomptes reçus sur commandes" (sale) or 4091 "Fournisseurs - Avances et
 * acomptes versés sur commandes" (purchase; 238 for a fixed asset), PCG
 * art. 1121-1. Its VAT is due, and deductible for the buyer, when the
 * deposit is received: for services as before, for goods since 2023-01-01
 * (CGI art. 269, 2, a: "en cas de versement préalable d'un acompte, la taxe
 * devient exigible au moment de son encaissement, à concurrence du montant
 * encaissé", https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044983827;
 * CIBS art. L214-2 from 2027-01-01; Cgi_269.exigibilite and Cibs_l214_2.exigibiliteLivraison of
 * @kledg/law, read on the day of the invoice). So the VAT of the goods of a deposit invoice waits in 44574
 * or 44588 and moves with the payment, like the VAT of services; the
 * services of a deposit invoice keep their rule (on receipt, or on the
 * invoice with the option for debits, CGI art. 269, 2, c).
 *
 * The self-assessed VAT of a reverse charged purchase due in an earlier
 * month than the invoice (reverse-charge.ts, earlierVatDueDay) is planned
 * apart (`vatDueLines`): the service books it in an entry of its own on the
 * day it was due, and the invoice's entry holds the purchase alone.
 *
 * VAT of a rate split between two VAT accounts (a rate holding both fixed
 * asset and other lines, or goods and services on a sale) is allocated in
 * proportion to the bases, the remainder to the largest (allocateCents), so
 * the VAT lines always sum to the VAT of the document.
 */

import type { ReverseChargeKind } from './reverse-charge'
import * as Cgi269 from '@kledg/law/Cgi_269'
import * as Cgi271 from '@kledg/law/Cgi_271'
import * as CibsL2142 from '@kledg/law/Cibs_l214_2'
import * as CibsL2146 from '@kledg/law/Cibs_l214_6'
import { date, UNIT } from '@kledg/law/valeurs'
import { NatureDeLAchat, sensDesLignes as purchaseLineSides } from '@kledg/law/Pcg_1214_40'
import { sensDesLignes as salesLineSides } from '@kledg/law/Pcg_1214_41'
import { compteDeTaxe, Taxe } from '@kledg/law/Pcg_1214_44'
import { optionalSideOf, sideOf } from '@/lib/accounting/pcg-labels'
import { ValidationError } from '@/lib/accounting/errors'
import { allocateCents, formatVatRate, vatOnBaseCents, type VatBreakdownRow } from './amounts'

/**
 * `deductibleFixedAssetsPending` is the VAT of a fixed asset that is a
 * service, waiting for its payment: it shares the account of
 * `deductiblePending` (44588) and moves to 44562, not 44566, when paid.
 */
export type VatAccountKey =
  | 'deductible'
  | 'deductibleFixedAssets'
  | 'deductiblePending'
  | 'deductibleFixedAssetsPending'
  | 'collected'
  | 'collectedPending'
  | 'collectedOss'
  | 'selfAssessedDomestic'
  | 'selfAssessedDue'
  | 'selfAssessedForeignServices'
  | 'selfAssessedArt2831'
  | 'foreignRefundable'

export type { ReverseChargeKind }

export interface PlanLine {
  label: string
  totalExclTaxCents: number
  vatRateBp: number
  /** Expense, fixed asset or revenue account (resolved). */
  accountId: string
  nature: 'GOODS' | 'SERVICES'
  fixedAsset: boolean
}

export interface PlanInput {
  direction: 'SALE' | 'PURCHASE'
  typeCode: string
  /** Day of the invoice (yyyy-mm-dd): the rules of chargeability and deduction are read at it. */
  issueDate: string
  description: string
  lines: PlanLine[]
  breakdown: VatBreakdownRow[]
  totalInclTaxCents: number
  tiers: { accountId: string; auxiliaryAccountNumber: string; name: string }
  /** VAT accounts the plan needs (resolve them with vatAccountsNeeded first). */
  vatAccounts: Partial<Record<VatAccountKey, string>>
  /** The company opted to pay VAT on services on debits (CGI art. 269, 2, c). */
  servicesVatOnDebits: boolean
  /** Purchase: the supplier opted for debits, its services VAT is deducted on the invoice. Absent: no option. */
  supplierVatOnDebits?: boolean
  /** VAT franchise (CGI art. 293 B): no VAT deducted on purchases. */
  vatExempt: boolean
  /**
   * Sale taxed in this other EU member state through the one-stop shop
   * (oss.ts): its VAT to 44579. Purchase bearing the VAT of this other
   * member state (foreign-vat.ts): its VAT, to claim back from that state,
   * to 4671 instead of 44566.
   */
  ossCountry?: string | null
  /**
   * Purchases of a partly exempt company: the whole percent of the VAT it
   * deducts, its provisional coefficient de déduction (CGI ann. II art. 205
   * and 206, lib/vat-deduction/coefficient.ts); the rest is a cost of each
   * line. Absent or 100: all of it.
   */
  deductionPercent?: number
  /**
   * Purchase whose VAT the company owes (autoliquidation): the rate it
   * self-assesses on the total excluding tax, in basis points. Every line
   * of the invoice is at 0 %.
   */
  reverseCharge?: {
    kind: ReverseChargeKind
    rateBp: number
    /** Plan the VAT apart (vatDueLines): it goes to an entry of its own, on the day it was due. */
    separate?: boolean
    /** A service of a supplier established outside the Union (selfAssessedKindOf): its VAT is due on a sub-account of 4457, not 4452. */
    outsideEu?: boolean
  } | null
}

/** UNTDID 1001 code of a deposit invoice (facture d'acompte). */
export const DEPOSIT_INVOICE_TYPE = '386'

export interface PlannedLine {
  accountId: string
  debitCents: number
  creditCents: number
  description: string
  auxiliaryAccountNumber?: string
  auxiliaryAccountLabel?: string
  /** Which VAT account a VAT line goes to. */
  vat?: VatAccountKey
}

export interface PostingPlan {
  lines: PlannedLine[]
  /** VAT waiting for the payment: credited to 44574 (sale) or debited to 44588 (purchase). */
  pendingVatCents: number
  /** Part of pendingVatCents that is the VAT of fixed assets (purchase): it moves to 44562 when paid. */
  pendingFixedAssetsVatCents: number
  /** Self-assessed VAT planned apart (reverseCharge.separate): a balanced set of lines for an entry of its own. Empty otherwise. */
  vatDueLines: PlannedLine[]
}

/**
 * Weights of the VAT of a purchase waiting for its payment, from its lines:
 * the VAT of the services that are fixed assets and of the other services,
 * each base at its rate. The move of a payment splits its VAT between 44562
 * and 44566 in that proportion (vat-transfer.ts); the amounts posted may
 * differ by the rounding of a coefficient de déduction, the proportion does
 * not.
 */
export function pendingPurchaseVatWeights(
  lines: ReadonlyArray<Pick<PlanLine, 'totalExclTaxCents' | 'vatRateBp' | 'nature' | 'fixedAsset'>>,
  /** The purchase: its day, whether it is a deposit invoice, and the supplier's option for debits. */
  invoice: { issueDate: string; deposit: boolean; supplierVatOnDebits?: boolean },
): { fixedAssets: number; other: number } {
  let fixedAssets = 0
  let other = 0
  for (const line of lines) {
    if (line.vatRateBp <= 0 || !vatWaitsForPayment({ direction: 'PURCHASE', servicesVatOnDebits: false, ...invoice }, line.nature)) continue
    const vat = vatOnBaseCents(line.totalExclTaxCents, line.vatRateBp)
    if (line.fixedAsset) fixedAssets += vat
    else other += vat
  }
  return { fixedAssets, other }
}

/**
 * Part of `shareCents` (VAT of a purchase moved out of 44588 by a payment)
 * that goes to 44562: the share at the proportion of the fixed assets, or,
 * for the payment that completes the invoice (`last`), what is left of the
 * fixed assets' part of the whole pending VAT, so the parts sum to it.
 * Signed like the share (a credit note is negative).
 */
export function fixedAssetsPartOfTransfer(input: {
  weights: { fixedAssets: number; other: number }
  pendingCents: number
  shareCents: number
  /** Already moved to 44562 by earlier payments. */
  movedFixedAssetsCents: number
  last: boolean
}): number {
  const { weights, pendingCents, shareCents } = input
  if (weights.fixedAssets <= 0 || pendingCents === 0 || shareCents === 0) return 0
  const sign = shareCents < 0 ? -1 : 1
  const pair = [weights.fixedAssets, weights.other]
  if (input.last) {
    const whole = allocateCents(Math.abs(pendingCents), pair)[0] * (pendingCents < 0 ? -1 : 1)
    const rest = whole - input.movedFixedAssetsCents
    // Never more than the share, never on the other side
    return sign * Math.min(Math.max(sign * rest, 0), Math.abs(shareCents))
  }
  return sign * allocateCents(Math.abs(shareCents), pair)[0]
}

/**
 * Whether the VAT of a line waits for the payment, on the day of the
 * invoice: due on receipt (sale, Cgi_269.exigibilite) or deductible on
 * payment (purchase, Cgi_271.naissanceDroitDeduction), and for a deposit
 * invoice the advance payments rule of CGI art. 269, 2, a and c (from 2027
 * CIBS art. L214-2 and L214-6, with L222-2 for the deduction:
 * Cibs_l214_2.exigibiliteLivraison, Cibs_l214_6.exigibilitePrestation).
 */
export function vatWaitsForPayment(input: { direction: 'SALE' | 'PURCHASE'; issueDate: string; deposit: boolean; servicesVatOnDebits: boolean; supplierVatOnDebits?: boolean }, nature: PlanLine['nature']): boolean {
  const dateAppreciationIn = date(input.issueDate)
  const services = nature === 'SERVICES'
  const purchase = input.direction === 'PURCHASE'
  const debits = purchase ? input.supplierVatOnDebits === true : input.servicesVatOnDebits
  // LAW-IN-KLEDG: when VAT is due (sale) or deductible (purchase, the same moment), CIBS art. L214-2, L214-6 and L222-2 from 2027, CGI art. 269, 2, a and c and 271, I, 2 until 2026
  if (services && CibsL2146.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte') {
    const r = CibsL2146.exigibilitePrestation({ dateAppreciationIn, optionDebitsIn: debits })
    return !r.exigibleALEmissionDeLaFacture || (input.deposit && r.exigibleALaPerception)
  }
  if (!services && CibsL2142.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte') {
    return input.deposit && CibsL2142.exigibiliteLivraison({ dateAppreciationIn }).exigibleALaPerceptionAnticipee
  }
  const operationIn = services ? Cgi269.Operation.PrestationDeServices(UNIT) : Cgi269.Operation.LivraisonDeBiens(UNIT)
  const cgi269 = Cgi269.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte'
  if (purchase) {
    if (!cgi269 || Cgi271.texteApplicable({ dateAppreciationIn }).texte.tag === 'AucunTexte') throw new ValidationError(`Kledg ne connaît pas la règle de déduction de la TVA en vigueur le ${input.issueDate}.`)
    const r = Cgi271.naissanceDroitDeduction({ dateAppreciationIn, operationIn, optionDebitsRedevableIn: debits })
    return r.moment.tag === 'Encaissement' || (input.deposit && r.acompteOuvreDroit)
  }
  if (!cgi269) throw new ValidationError(`Kledg ne connaît pas la règle d’exigibilité de la TVA en vigueur le ${input.issueDate}.`)
  const r = Cgi269.exigibilite({ dateAppreciationIn, operationIn, optionDebitsIn: debits })
  return r.moment.tag === 'Encaissement' || (input.deposit && r.acompteExigible)
}

function vatKeyOf(
  input: Pick<PlanInput, 'direction' | 'issueDate' | 'servicesVatOnDebits' | 'supplierVatOnDebits' | 'ossCountry'> & { typeCode?: string },
  line: Pick<PlanLine, 'nature' | 'fixedAsset'>,
): VatAccountKey {
  if (input.direction === 'SALE' && input.ossCountry) return 'collectedOss'
  if (input.direction === 'PURCHASE' && input.ossCountry) return 'foreignRefundable'
  const pending = vatWaitsForPayment({ ...input, deposit: input.typeCode === DEPOSIT_INVOICE_TYPE }, line.nature)
  if (input.direction === 'PURCHASE') {
    if (line.fixedAsset) return pending ? 'deductibleFixedAssetsPending' : 'deductibleFixedAssets'
    return pending ? 'deductiblePending' : 'deductible'
  }
  return pending ? 'collectedPending' : 'collected'
}

const PENDING_KEYS: ReadonlySet<VatAccountKey> = new Set(['collectedPending', 'deductiblePending', 'deductibleFixedAssetsPending'])

/** VAT accounts an invoice needs, to resolve before planning. */
export function vatAccountsNeeded(
  input: Pick<PlanInput, 'direction' | 'issueDate' | 'lines' | 'breakdown' | 'servicesVatOnDebits' | 'supplierVatOnDebits' | 'vatExempt' | 'deductionPercent' | 'ossCountry' | 'reverseCharge'> & { typeCode?: string },
): VatAccountKey[] {
  if (input.direction === 'PURCHASE' && input.reverseCharge) return selfAssessedAccountsNeeded(input)
  if (input.direction === 'PURCHASE' && (input.vatExempt || input.deductionPercent === 0)) return []
  const keys = new Set<VatAccountKey>()
  for (const row of input.breakdown) {
    if (row.vatCents === 0) continue
    for (const line of input.lines) {
      if (line.vatRateBp === row.vatRateBp) keys.add(vatKeyOf(input, line))
    }
  }
  return [...keys]
}

/** Whole percent of its VAT a purchase deducts: 0 under the franchise, the coefficient de déduction, else 100. */
function deductionPercentOf(input: Pick<PlanInput, 'direction' | 'vatExempt' | 'deductionPercent'>): number {
  if (input.direction !== 'PURCHASE') return 100
  if (input.vatExempt) return 0
  return input.deductionPercent !== undefined ? Math.min(Math.max(input.deductionPercent, 0), 100) : 100
}

/** Deductible part of a VAT at a whole percent, rounded half up. */
function deductiblePart(vatCents: number, percent: number): number {
  return percent === 100 ? vatCents : Math.floor((vatCents * percent * 2 + 100) / 200)
}

/**
 * Self-assessed VAT of a reverse charged purchase: the VAT due, its
 * deductible part split between 44566 and 44562 by the bases of the lines,
 * and the part that stays a cost of each line.
 */
function selfAssessedVat(input: Pick<PlanInput, 'direction' | 'lines' | 'vatExempt' | 'deductionPercent' | 'reverseCharge'>) {
  const bases = input.lines.map((line) => line.totalExclTaxCents)
  const dueCents = vatOnBaseCents(bases.reduce((sum, base) => sum + base, 0), input.reverseCharge!.rateBp)
  const deductibleCents = deductiblePart(dueCents, deductionPercentOf(input))
  const fixedBase = input.lines.reduce((sum, line) => sum + (line.fixedAsset ? line.totalExclTaxCents : 0), 0)
  const otherBase = bases.reduce((sum, base) => sum + base, 0) - fixedBase
  const [fixedAssetsCents, otherCents] = allocateCents(deductibleCents, [fixedBase, otherBase])
  return { dueCents, fixedAssetsCents, otherCents, costCents: allocateCents(dueCents - deductibleCents, bases) }
}

/**
 * Account of the VAT due (lib/invoices/self-assessed-accounts.ts, PCG art.
 * 1214-44): 4452 for an intra-Community operation, a sub-account of 4457
 * otherwise: 44572 for a service of a supplier established outside the
 * Union, 44573 for a French operation whose buyer is liable (CGI art. 283,
 * 2 quinquies and following), which the VAT return reads on line A2
 * "Autres opérations imposables" and not with the purchases from abroad,
 * 44576 for goods located in France bought from a taxable person not
 * established in France (CGI art. 283, 1, second paragraph; CA3 line B4).
 */
const selfAssessedDueKey = (reverseCharge: PlanInput['reverseCharge']): VatAccountKey =>
  reverseCharge?.kind === 'DOMESTIC'
    ? 'selfAssessedDomestic'
    : reverseCharge?.kind === 'NON_ESTABLISHED_SUPPLIER'
      ? 'selfAssessedArt2831'
      : reverseCharge?.kind === 'FOREIGN_SERVICES' && reverseCharge.outsideEu
        ? 'selfAssessedForeignServices'
        : 'selfAssessedDue'

function selfAssessedAccountsNeeded(input: Pick<PlanInput, 'direction' | 'lines' | 'vatExempt' | 'deductionPercent' | 'reverseCharge'>): VatAccountKey[] {
  const vat = selfAssessedVat(input)
  if (vat.dueCents === 0) return []
  return [...(vat.otherCents > 0 ? (['deductible'] as const) : []), ...(vat.fixedAssetsCents > 0 ? (['deductibleFixedAssets'] as const) : []), selfAssessedDueKey(input.reverseCharge)]
}

const REVERSE_CHARGE_LABELS: Record<ReverseChargeKind, string> = {
  INTRA_EU_ACQUISITION: 'acquisition intracommunautaire',
  FOREIGN_SERVICES: 'prestation d’un fournisseur non établi en France',
  DOMESTIC: 'opération dont l’acheteur est redevable',
  NON_ESTABLISHED_SUPPLIER: 'achat auprès d’un assujetti non établi en France',
}

/**
 * The kind of VAT account each key posts to, for the side Pcg_1214_44.compteDeTaxe of
 * @kledg/law gives it (PCG art. 1214-44): deductible VAT debited (4456),
 * collected and self-assessed VAT due credited (4457, 4452). The pending
 * subdivisions of 4457 and 4458 Kledg opens follow the VAT they wait for.
 */
const VAT_KIND: Record<VatAccountKey, Taxe['tag']> = {
  deductible: 'DeductibleSurAutresBiensEtServices',
  deductibleFixedAssets: 'DeductibleSurImmobilisations',
  deductiblePending: 'DeductibleSurAutresBiensEtServices',
  deductibleFixedAssetsPending: 'DeductibleSurImmobilisations',
  collected: 'Collectee',
  collectedPending: 'Collectee',
  collectedOss: 'Collectee',
  selfAssessedDue: 'DueIntracommunautaire',
  selfAssessedForeignServices: 'AutoliquideeAPayer',
  selfAssessedDomestic: 'AutoliquideeAPayer',
  selfAssessedArt2831: 'AutoliquideeAPayer',
  // Not a VAT account (4671, foreign-vat.ts): it takes the side of the recoverable taxes of a purchase
  foreignRefundable: 'DeductibleSurAutresBiensEtServices',
}

type Side = 'debit' | 'credit'

/** Side of a VAT line of an invoice (Pcg_1214_44.compteDeTaxe), the other one on a credit note (type 381). */
function vatSideOf(key: VatAccountKey, creditNote: boolean): Side {
  const side = sideOf(compteDeTaxe({ taxeIn: Taxe[VAT_KIND[key]](UNIT) }).sens)
  if (!side) throw new Error(`PCG art. 1214-44 gives no side for ${VAT_KIND[key]}`)
  return (side === 'debit') !== creditNote ? 'debit' : 'credit'
}

/**
 * Sides of the lines of an invoice or a credit note (type 381): the tiers
 * (401/404 or 411), the counterpart (class 6/2 or 70) and the recoverable or
 * collected taxes, from @kledg/law Pcg_1214_40.sensDesLignes and Pcg_1214_41.sensDesLignes
 * (PCG art. 1214-40, 1214-41). Tangible and intangible assets take the same
 * sides. Where the article gives none (null), Kledg reverses the sides of
 * the invoice.
 */
export function invoiceSides(direction: 'SALE' | 'PURCHASE', creditNote: boolean, fixedAsset: boolean): { tiers: Side; counterpart: Side; taxes: Side } {
  // Kledg's reading: the sides of a purchase invoice, swapped on a sale and on a credit note
  const swap = (direction === 'SALE') !== creditNote
  const reversed = (purchaseSide: Side): Side => ((purchaseSide === 'debit') !== swap ? 'debit' : 'credit')
  if (direction === 'PURCHASE') {
    const law = purchaseLineSides({ natureIn: fixedAsset ? NatureDeLAchat.ImmobilisationCorporelle(UNIT) : NatureDeLAchat.BiensOuServices(UNIT), avoirIn: creditNote })
    // LAW-MISSING: the sides of a credit note received on a fixed asset (401/404 and class 2), and of the recoverable taxes of any credit note received: PCG art. 1214-40 gives none (sensDesLignes answers Absent); Kledg reverses those of the invoice
    return { tiers: optionalSideOf(law.sensDuCompteFournisseur) ?? reversed('credit'), counterpart: optionalSideOf(law.sensDeLaContrepartie) ?? reversed('debit'), taxes: optionalSideOf(law.sensDesTaxesRecuperables) ?? reversed('debit') }
  }
  const law = salesLineSides({ avoirIn: creditNote })
  // LAW-MISSING: the side of the collected taxes of a credit note issued: PCG art. 1214-41 gives none (sensDesLignes answers Absent); Kledg debits them, reversing the invoice
  return { tiers: law.sensDuCompteClient.tag === 'Debit' ? 'debit' : 'credit', counterpart: law.sensDesVentes.tag === 'Debit' ? 'debit' : 'credit', taxes: optionalSideOf(law.sensDesTaxesCollectees) ?? reversed('debit') }
}

const DEDUCTIBLE_KEYS: ReadonlySet<VatAccountKey> = new Set(['deductible', 'deductibleFixedAssets', 'deductiblePending', 'deductibleFixedAssetsPending', 'foreignRefundable'])
const COLLECTED_KEYS: ReadonlySet<VatAccountKey> = new Set(['collected', 'collectedPending', 'collectedOss'])

const KEY_ORDER: VatAccountKey[] = ['deductible', 'deductibleFixedAssets', 'deductiblePending', 'deductibleFixedAssetsPending', 'collected', 'collectedPending', 'collectedOss', 'selfAssessedDue', 'selfAssessedForeignServices', 'selfAssessedDomestic', 'selfAssessedArt2831', 'foreignRefundable']

export function planInvoiceEntry(input: PlanInput): PostingPlan {
  if (input.lines.length === 0) throw new ValidationError('La facture n’a aucune ligne : ajoutez au moins une ligne avant de la comptabiliser.')
  const linesBase = input.lines.reduce((sum, line) => sum + line.totalExclTaxCents, 0)
  const breakdownBase = input.breakdown.reduce((sum, row) => sum + row.baseCents, 0)
  const breakdownVat = input.breakdown.reduce((sum, row) => sum + row.vatCents, 0)
  if (linesBase !== breakdownBase) {
    throw new ValidationError('Le total hors taxe des lignes ne correspond pas au détail de la TVA par taux : corrigez les lignes de la facture.')
  }
  if (breakdownBase + breakdownVat !== input.totalInclTaxCents) {
    throw new ValidationError('Le total TTC ne correspond pas à la somme des bases et de la TVA : corrigez la facture.')
  }
  if (input.totalInclTaxCents <= 0) throw new ValidationError('Le total de la facture doit être positif pour la comptabiliser.')

  const purchase = input.direction === 'PURCHASE'
  const exempt = purchase && input.vatExempt
  if (input.reverseCharge) {
    if (!purchase) throw new ValidationError('Seule une facture d’achat porte une TVA autoliquidée.')
    if (breakdownVat !== 0 || input.lines.some((line) => line.vatRateBp !== 0)) {
      throw new ValidationError('Une facture en autoliquidation ne porte pas de TVA\u00a0: toutes ses lignes sont à 0 %. Retirez l’autoliquidation, ou corrigez les lignes.')
    }
    if (!Number.isInteger(input.reverseCharge.rateBp) || input.reverseCharge.rateBp <= 0) throw new ValidationError('Le taux de la TVA à autoliquider est invalide\u00a0: corrigez la facture.')
  }
  if (input.typeCode === DEPOSIT_INVOICE_TYPE && input.ossCountry) throw new ValidationError(purchase ? 'Kledg ne comptabilise pas une facture d’acompte portant la TVA d’un autre État membre.' : 'Kledg ne comptabilise pas une facture d’acompte taxée dans un autre État membre (guichet unique).')
  if (purchase && input.ossCountry && input.reverseCharge) throw new ValidationError('Une facture portant la TVA d’un autre État membre n’est pas en autoliquidation : retirez l’une des deux.')
  // Sides of the tiers, the counterparts and the taxes (PCG art. 1214-40, 1214-41: invoiceSides)
  const creditNote = input.typeCode === '381'
  const amountOn = (cents: number, s: Side): Pick<PlannedLine, 'debitCents' | 'creditCents'> => (s === 'debit' ? { debitCents: cents, creditCents: 0 } : { debitCents: 0, creditCents: cents })
  const sidesOf = (fixedAsset: boolean) => invoiceSides(input.direction, creditNote, fixedAsset)
  // The supplier of a purchase all of whose lines are fixed assets takes the sides of a fixed asset
  const tiersSide = sidesOf(purchase && input.lines.every((line) => line.fixedAsset)).tiers
  // The deductible and collected VAT take the side of the taxes of the invoice; the self-assessed VAT due its side in
  // @kledg/law Pcg_1214_44.compteDeTaxe (PCG art. 1214-44), reversed on a credit note
  const vatSide = (cents: number, key: VatAccountKey): Pick<PlannedLine, 'debitCents' | 'creditCents'> => {
    if (DEDUCTIBLE_KEYS.has(key)) return amountOn(cents, invoiceSides('PURCHASE', creditNote, key === 'deductibleFixedAssets' || key === 'deductibleFixedAssetsPending').taxes)
    if (COLLECTED_KEYS.has(key)) return amountOn(cents, invoiceSides('SALE', creditNote, false).taxes)
    return amountOn(cents, vatSideOf(key, creditNote))
  }

  // Lines excluding tax; each line also carries its share of the VAT the buyer cannot deduct.
  const extraVat = new Array<number>(input.lines.length).fill(0)
  const vatLines: PlannedLine[] = []
  let pendingVatCents = 0
  let pendingFixedAssetsVatCents = 0
  for (const row of input.breakdown) {
    if (row.vatCents === 0) continue
    const indexes = input.lines.map((line, i) => (line.vatRateBp === row.vatRateBp ? i : -1)).filter((i) => i >= 0)
    if (indexes.length === 0) {
      throw new ValidationError(`Aucune ligne au taux de ${formatVatRate(row.vatRateBp)} ne porte la TVA de ce taux : corrigez les lignes.`)
    }
    // Deductible part of the VAT of this rate, rounded half up; the rest stays a cost of the lines.
    const percent = purchase && input.deductionPercent !== undefined ? Math.min(Math.max(input.deductionPercent, 0), 100) : 100
    const deductible = exempt ? 0 : percent === 100 ? row.vatCents : Math.floor((row.vatCents * percent * 2 + 100) / 200)
    if (deductible !== row.vatCents) {
      const shares = allocateCents(row.vatCents - deductible, indexes.map((i) => input.lines[i].totalExclTaxCents))
      indexes.forEach((lineIndex, k) => (extraVat[lineIndex] += shares[k]))
    }
    if (deductible === 0) continue
    const groups = new Map<VatAccountKey, number>()
    for (const i of indexes) {
      const key = vatKeyOf(input, input.lines[i])
      groups.set(key, (groups.get(key) ?? 0) + input.lines[i].totalExclTaxCents)
    }
    const keys = KEY_ORDER.filter((key) => groups.has(key))
    const amounts = allocateCents(deductible, keys.map((key) => groups.get(key) as number))
    keys.forEach((key, k) => {
      if (amounts[k] === 0) return
      const accountId = input.vatAccounts[key]
      if (!accountId) throw new ValidationError('Compte de TVA introuvable pour cette facture.')
      if (PENDING_KEYS.has(key)) pendingVatCents += amounts[k]
      if (key === 'deductibleFixedAssetsPending') pendingFixedAssetsVatCents += amounts[k]
      vatLines.push({
        accountId,
        ...vatSide(amounts[k], key),
        description: `${input.description}, TVA ${key === 'collectedOss' || key === 'foreignRefundable' ? `${input.ossCountry} ` : ''}${formatVatRate(row.vatRateBp)}${key === 'collectedPending' ? ' en attente d’encaissement' : key === 'deductiblePending' ? ' en attente de paiement' : key === 'deductibleFixedAssetsPending' ? ' sur immobilisations en attente de paiement' : key === 'collectedOss' ? ' (guichet unique)' : key === 'foreignRefundable' ? ' à rembourser par cet État' : ''}`,
        vat: key,
      })
    })
  }

  // Reverse charge: the VAT the company owes, due on 4452 or a sub-account of 4457 and deducted in the same entry,
  // or planned apart when it was due in an earlier month (vatDueLines)
  const vatDueLines: PlannedLine[] = []
  if (input.reverseCharge) {
    const vat = selfAssessedVat(input)
    const separate = input.reverseCharge.separate === true
    const target = separate ? vatDueLines : vatLines
    const label = `${input.description}, TVA autoliquidée ${formatVatRate(input.reverseCharge.rateBp)}, ${REVERSE_CHARGE_LABELS[input.reverseCharge.kind]}`
    const push = (key: VatAccountKey, cents: number, suffix: string) => {
      if (cents === 0) return
      const accountId = input.vatAccounts[key]
      if (!accountId) throw new ValidationError('Compte de TVA introuvable pour cette facture.')
      target.push({ accountId, ...vatSide(cents, key), description: `${label}${suffix}`, vat: key })
    }
    push('deductible', vat.otherCents, ', déductible')
    push('deductibleFixedAssets', vat.fixedAssetsCents, ', déductible sur immobilisations')
    if (separate) {
      // The part the company cannot deduct is a cost of each line, booked with the VAT
      vat.costCents.forEach((cents, i) => {
        if (cents > 0) vatDueLines.push({ accountId: input.lines[i].accountId, ...amountOn(cents, sidesOf(input.lines[i].fixedAsset).counterpart), description: `${label}, non déductible` })
      })
    } else {
      vat.costCents.forEach((cents, i) => (extraVat[i] += cents))
    }
    push(selfAssessedDueKey(input.reverseCharge), vat.dueCents, ', due')
  }

  const lines: PlannedLine[] = [
    {
      accountId: input.tiers.accountId,
      ...amountOn(input.totalInclTaxCents, tiersSide),
      description: input.description,
      auxiliaryAccountNumber: input.tiers.auxiliaryAccountNumber,
      auxiliaryAccountLabel: input.tiers.name,
    },
    ...input.lines
      .map((line, i) => ({ line, amount: line.totalExclTaxCents + extraVat[i] }))
      .filter(({ amount }) => amount > 0)
      .map(({ line, amount }) => ({ accountId: line.accountId, ...amountOn(amount, sidesOf(line.fixedAsset).counterpart), description: line.label })),
    ...vatLines,
  ]

  const debit = lines.reduce((sum, l) => sum + l.debitCents, 0)
  const credit = lines.reduce((sum, l) => sum + l.creditCents, 0)
  const dueDebit = vatDueLines.reduce((sum, l) => sum + l.debitCents, 0)
  const dueCredit = vatDueLines.reduce((sum, l) => sum + l.creditCents, 0)
  if (debit !== credit || dueDebit !== dueCredit) throw new ValidationError('L’écriture de la facture ne serait pas équilibrée : corrigez ses montants.')
  return { lines, pendingVatCents, pendingFixedAssetsVatCents, vatDueLines }
}
