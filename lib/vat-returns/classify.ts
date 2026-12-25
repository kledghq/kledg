/**
 * Reads the validated entries of a VAT period and sorts their VAT lines
 * into what a return declares. Pure (plain values, cents): the loader
 * (load-vat-return.service.ts) feeds it, the unit tests feed it worked
 * examples.
 *
 * Accounts (PCG art. 1214-44, list of accounts art. 1121-1; a subdivision
 * counts as its root, 445710 is 44571):
 * - 4457 "Taxes sur le chiffre d'affaires collectées" (44571, except 44574,
 *   44578 and 44579): VAT due on sales. 44574 "TVA collectée en attente
 *   d'encaissement" is not due yet (services, CGI art. 269, 2, c): it
 *   becomes due when the invoice payment moves it to 44571
 *   (lib/invoices/invoice-payments.service.ts), so only 44571 is declared;
 * - 44579 "TVA collectée due dans un autre État membre (guichet unique)"
 *   (lib/invoices/oss.ts, #190): the VAT of sales taxed in another member
 *   state, declared and paid on the OSS return, never on the CA3 or CA12.
 *   The sales of such an entry (class 70) go to the lines of the distance
 *   sales: goods on CA3 E3 and CA12 3A ("Ventes à distance taxables dans un
 *   autre État membre au profit des personnes non assujetties", code 0047),
 *   services on CA3 E2 and CA12 03 with the other non-taxable operations
 *   (notices 3310-CA3-SD and 3517-S-SD 2026). Goods or services by the
 *   invoice's lines, else by account (701 to 703 and 707 goods);
 * - self-assessed VAT (autoliquidation, PCG art. 1214-44,
 *   lib/invoices/self-assessed-accounts.ts): 4452 "TVA due
 *   intracommunautaire" for intra-Community operations (CGI art. 256 bis:
 *   acquisitions of goods, CA3 line B2 and line 17, CA12 rate lines; art.
 *   283, 2: services of a supplier of another member state, CA3 line A3,
 *   CA12 line AC; 4452 with a class 60 or 2 counterpart is read as goods,
 *   any other as services), and sub-accounts of 4457 for the others, never
 *   read as collected VAT: 44572 services of a supplier established outside
 *   the Union (always A3 or AC); 44576 purchases from a taxable person not
 *   established in France for which the company is liable under the second
 *   paragraph of CGI art. 283, 1 (CA3 line B4, CA12 line AB, notices 2026:
 *   neither an intra-Community acquisition nor a service of art. 283, 2,
 *   they never go to B2, A3 or line 17); 44575 imports the company
 *   self-assesses (CGI art. 1695, whose former II was repealed on
 *   2022-01-01; CA3 line A4 for the base, I1 to I6 for the tax by rate, and
 *   line 24 for the VAT deducted in the same entry, notice 3310-CA3-SD
 *   2026, #143; the CA12 has no import line, its imports go on its rate
 *   lines with the other taxable operations); an import entry without a
 *   base in classes 6 or 2 (the VAT of a customs declaration booked
 *   alone) is listed apart (importsWithoutBase), its base typed by the
 *   user; 44573 French operations whose buyer is liable (CA3
 *   line A2 and line 13). Entries booked before these sub-accounts kept the
 *   VAT on 4452 and its sub-accounts 44528, 44527 and 44526: read the same
 *   way, so the returns of earlier periods do not change. The deductible
 *   side is on 4456 (44566, 44562) in the same entry;
 * - 44562 "TVA sur immobilisations", 44566 "TVA sur autres biens et
 *   services": deductible VAT (CA3 lines 19 and 20, CA12 lines 23 and 20);
 * - 44563 "TVA transférée par d'autres entités": other VAT to deduct
 *   (CA3 line 21, CA12 line 25);
 * - 44567 "Crédit de TVA à reporter": the credit carried forward, read from
 *   its balance before the period by the loader, not from the period;
 * - 44581 "Acomptes, régime simplifié d'imposition": acomptes paid (CA12
 *   line 30);
 * - 4455 "Taxes sur le chiffre d'affaires à décaisser": the settlement of a
 *   return and its payment, never an operation of the period;
 * - 44586 and 44587 (VAT on invoices not received or to issue): accruals
 *   of a closing, not due yet, left out;
 * - 44588 "TVA déductible en attente de paiement": VAT of purchased
 *   services not paid yet (CGI art. 271, I-2), not deductible yet, left
 *   out; the payment moves it to 44566, deducted then (#120);
 * - 44583 "Remboursement de taxes sur le chiffre d'affaires demandé": the
 *   refund of a credit requested on form 3519, booked by the settlement
 *   (CA3 line 26, #173) and cleared by the refund received, never an
 *   operation of a return, left out;
 * - any other 445 account (44568 and 44578 taxes assimilées, 44584...) is
 *   reported as not handled.
 *
 * Signs, as the forms want them (notices 3310-CA3-SD and 3517-S-SD: never a
 * negative amount on a line):
 * - collected VAT of an entry below zero (a sales credit note) is a
 *   regularisation: its base on CA3 line B5, its VAT on CA3 line 21 or
 *   CA12 line 25 ("taxe acquittée sur des opérations pour lesquelles une
 *   réduction de prix a été consentie");
 * - deductible VAT below zero (a supplier credit note) is VAT previously
 *   deducted to pay back: CA3 line 15, CA12 line 18.
 * - the regularisation of the coefficient de déduction (reference
 *   "COEF-TVA-", lib/vat-deduction): a complement of deduction goes to CA3
 *   line 21 (CA12 line 25), a reversement to CA3 line 15 (CA12 line 18)
 *   (notices 2026: "complément de déduction résultant des variations du
 *   pourcentage de déduction").
 *
 * Rates: the ledger holds amounts, not rates. The rate of an entry's
 * collected VAT is, in order:
 * 1. a sales invoice posted by Kledg: its VAT breakdown per rate, and its
 *    lines (goods or services) for the part due now when services wait on
 *    44574, split exactly as the posting plan split it
 *    (lib/invoices/posting-plan.ts);
 * 2. the VAT moved from 44574 to 44571 by an invoice payment: the pending
 *    VAT of that invoice per rate, in proportion;
 * 3. otherwise the ratio of the VAT to the entry's revenue (class 7) or,
 *    for autoliquidation, expense and fixed asset (classes 6 and 2) lines:
 *    the one French rate (20, 10, 5,5 or 2,1 %, CGI art. 278 to 281
 *    nonies) whose VAT on that base matches within one cent per line.
 * When none fits (several rates in one entry without an invoice), the
 * amount stays in an "unidentified" bucket: counted in the total, listed
 * for the user to split by hand, and the checks say so.
 */

// LAW-MISSING: the mapping of operation kinds (accounts and counterparts) to the lines of the CA3 and CA12, notices 3310-NOT-CA3-SD and 3517-S-NOT-SD 2026; PCG art. 1214-44
import { allocateCents, vatOnBaseCents } from '@/lib/invoices/amounts'
import { REGULARISATION_REFERENCE_PREFIX } from '@/lib/vat-deduction/rules'
import { STOCK_REGULARISATION_REFERENCE_PREFIX } from './stock-regularisations'
import { isOssVatCode } from '@/lib/invoices/oss'
import { isSelfAssessedDueCode, isSelfAssessedDueOf } from '@/lib/invoices/self-assessed-accounts'
import { listedAccount, openedSubdivision, vatAccount } from '@/lib/invoices/law-accounts'
import { listedAccountBefore2025 } from '@/lib/accounting/pcg-labels'
import { cession, ActifCede } from '@kledg/law/Pcg_1214_46'
import { compteDeTaxe, Taxe } from '@kledg/law/Pcg_1214_44'
import * as Cgi278 from '@kledg/law/Cgi_278'
import * as Cgi2780Bis from '@kledg/law/Cgi_278_0_bis'
import * as Cgi279 from '@kledg/law/Cgi_279'
import * as Cgi281Quater from '@kledg/law/Cgi_281_quater'
import * as Cgi281Sexies from '@kledg/law/Cgi_281_sexies'
import * as Cgi296 from '@kledg/law/Cgi_296'
import * as Cgi296Bis from '@kledg/law/Cgi_296_bis'
import * as Cgi298Septies from '@kledg/law/Cgi_298_septies'
import * as CibsL213151 from '@kledg/law/Cibs_l213_151'
import * as CibsL213167 from '@kledg/law/Cibs_l213_167'
import * as CibsL213190 from '@kledg/law/Cibs_l213_190'
import * as CibsL213212 from '@kledg/law/Cibs_l213_212'
import * as CibsL213230 from '@kledg/law/Cibs_l213_230'
import { date, textInForce, UNIT, type Decimal } from '@kledg/law/valeurs'
import { ValidationError } from '@/lib/accounting/errors'

/**
 * The rates of the rate lines of the CA3 (08 normal, 9B intermediate, 09
 * reduced, T6 2,1 %) and the CA12 (5A, 6C, 06, 09) in force on a day, in
 * basis points, read from @kledg/law: the general rates of the mainland
 * (CGI art. 278, 279, 278-0 bis; CIBS art. L213-151 from
 * 2027), and 2,1 %, which until 2026 has no general article but one per
 * operation: it is read from CGI art. 281 quater or 281 sexies, else the
 * press (CGI art. 298
 * septies; from 2027 the taux très réduit of L213-151).
 *
 * `overseasPress`: the press in Guadeloupe, Martinique and La Réunion,
 * 1,05 % (CGI art. 298 septies, "au taux de 2,1 % dans les
 * départements de la France métropolitaine et de 1,05 % dans les
 * départements de la Guadeloupe, de la Martinique et de la Réunion"; CIBS
 * art. L213-212 from 2027). Declared on CA3 line T2 ("Opérations réalisées
 * dans les DOM et imposables au taux de 1,05 %") and CA12 line 09 (notice
 * 3517-S-NOT-SD: "Les entreprises établies dans les DOM utilisent aussi
 * cette ligne pour déclarer les opérations soumises au taux de 1,05 %").
 *
 * Throws on a day before the first version @kledg/law holds (2014 for the
 * general rates): Kledg declares no return of that time.
 */
export interface DeclaredRates {
  normal: number
  intermediate: number
  reduced: number
  superReduced: number
  overseasPress: number
}

/** The VAT rate of press publications registered with the CPPAP on `asOf`, basis points; null when no rule covers them that day. */
function pressRateBp(asOf: string, territory: 'mainland' | 'overseas'): number | null {
  const d = date(asOf)
  const mainland = territory === 'mainland'
  // LAW-IN-KLEDG: the rate of the press, CIBS art. L213-212 from 2027, CGI art. 298 septies until 2026.
  const r = textInForce(CibsL213212, d)
    ? CibsL213212.tauxPresse({ dateAppreciationIn: d, operationIn: CibsL213212.Operation.PublicationDePresse(UNIT), territoireIn: (mainland ? CibsL213212.Territoire.Metropole : CibsL213212.Territoire.GuadeloupeMartiniqueReunion)(UNIT), conditionsRempliesIn: true })
    : textInForce(Cgi298Septies, d)
      ? Cgi298Septies.tauxPresse({ dateAppreciationIn: d, supportIn: Cgi298Septies.Support.PublicationImprimee(UNIT), territoireIn: (mainland ? Cgi298Septies.Territoire.FranceMetropolitaine : Cgi298Septies.Territoire.GuadeloupeMartiniqueReunion)(UNIT), conditionsRempliesIn: true })
      : null
  return r?.eligible ? Number((r.taux.num * BigInt(10000)) / r.taux.den) : null
}

/** A Catala rate in basis points (0.2 is 2000). */
const bp = (r: Decimal): number => Number((r.num * BigInt(10000)) / r.den)

/** The general rates of mainland France on a day, basis points; null on a day no rule is held for. */
function mainlandGeneralRates(asOf: string): { normal: number; intermediate: number; reduced: number; superReduced: number | null } | null {
  const d = date(asOf)
  const a = { dateAppreciationIn: d }
  // LAW-IN-KLEDG: the mainland rates, CIBS art. L213-151 from 2027, CGI art. 278, 279, 278-0 bis, 281 quater and 281 sexies until 2026.
  if (textInForce(CibsL213151, d)) {
    const r = CibsL213151.niveauxTaux({ ...a, territoireIn: CibsL213151.Territoire.Metropole(UNIT) })
    return { normal: bp(r.normal), intermediate: bp(r.intermediaire), reduced: bp(r.reduit), superReduced: bp(r.tresReduit) }
  }
  if (!textInForce(Cgi278, d)) return null
  const superReduced = textInForce(Cgi281Quater, d) ? Cgi281Quater.taux(a).taux : textInForce(Cgi281Sexies, d) ? Cgi281Sexies.taux(a).taux : null
  return { normal: bp(Cgi278.taux(a).taux), intermediate: bp(Cgi279.taux(a).taux), reduced: bp(Cgi2780Bis.taux(a).taux), superReduced: superReduced === null ? null : bp(superReduced) }
}

export function declaredRates(asOf: string): DeclaredRates {
  const general = mainlandGeneralRates(asOf)
  const press = pressRateBp(asOf, 'mainland')
  const overseas = pressRateBp(asOf, 'overseas')
  if (!general || press === null || overseas === null) {
    throw new ValidationError(`Kledg ne connaît pas les taux de TVA en vigueur le ${asOf}.`)
  }
  return {
    normal: general.normal,
    intermediate: general.intermediate,
    reduced: general.reduced,
    superReduced: general.superReduced ?? press,
    overseasPress: overseas,
  }
}

/** The rates of the mainland rate lines: normal, intermediate, reduced, 2,1 %. */
export const mainlandRates = (rates: DeclaredRates): number[] => [rates.normal, rates.intermediate, rates.reduced, rates.superReduced]

/**
 * The rates an entry without an invoice is read against (rule 3 below): the
 * four of the mainland lines, and the press rate of 1,05 % for a company
 * seated in Guadeloupe, Martinique or La Réunion (`overseas`,
 * vatTerritoryOf in lib/invoices/vat-rates.ts). The mainland never reads
 * 1,05 %: that rate does not exist there.
 */
export function inferableRates(territory: 'mainland' | 'corsica' | 'overseas' | null | undefined, rates: DeclaredRates): readonly number[] {
  return territory === 'overseas' ? [...mainlandRates(rates), rates.overseasPress] : mainlandRates(rates)
}

/**
 * The rates an import of a company seated overseas may bear on top of
 * those of mainland France: the rates of Guadeloupe, Martinique and La
 * Réunion (CGI art. 296 and 296 bis; CIBS art. L213-151 with the particular
 * rates of L213-167, L213-190, L213-212 and L213-230 from 2027), 8,5 % and 1,05 % among them, declared on CA3 lines I3 and I6
 * (forms.ts rateLineOf on Ca3_<millésime>_cadre_b, place import). Imports elsewhere bear the mainland rates.
 */
export function importInferableRates(territory: 'mainland' | 'corsica' | 'overseas' | null | undefined, rates: DeclaredRates, asOf: string): readonly number[] {
  const mainland = inferableRates(territory, rates)
  if (territory !== 'overseas') return mainland
  const d = date(asOf)
  const a = { dateAppreciationIn: d }
  let overseas: number[]
  // LAW-IN-KLEDG: the rates of Guadeloupe, Martinique and La Réunion, CIBS art. L213-151 with L213-167, L213-190, L213-212 and L213-230 from 2027, CGI art. 296 and 296 bis until 2026.
  if (textInForce(CibsL213151, d)) {
    const r = CibsL213151.niveauxTaux({ ...a, territoireIn: CibsL213151.Territoire.GuadeloupeMartiniqueReunion(UNIT) })
    const particular = [CibsL213167, CibsL213190, CibsL213212, CibsL213230].flatMap((m) => m.tauxParticuliers(a).outreMer)
    overseas = [r.normal, r.intermediaire, r.reduit, ...particular].map(bp)
  } else if (textInForce(Cgi278, d) && textInForce(Cgi296, d)) {
    const r = Cgi296.taux(a)
    overseas = [r.tauxNormal, r.tauxReduit, r.tauxReduit, ...Cgi296Bis.tauxParticuliers(a).outreMer].map(bp)
  } else return mainland
  return [...new Set([...mainland, ...overseas])]
}

interface VatEntryLine {
  code: string
  debitCents: number
  creditCents: number
}

/** An invoice line as the posting plan saw it. */
interface VatInvoiceLine {
  rateBp: number
  baseCents: number
  nature: 'GOODS' | 'SERVICES'
}

export interface VatInvoiceSource {
  lines: VatInvoiceLine[]
  breakdown: Array<{ rateBp: number; baseCents: number; vatCents: number }>
}

export interface VatEntry {
  id: string
  number: string
  date: string
  journalCode: string
  reference: string | null
  lines: VatEntryLine[]
  /** The sales invoice this entry posts. */
  invoice?: VatInvoiceSource | null
  /** The sales invoices whose pending VAT this entry moves from 44574 to 44571 (one per payment). */
  vatTransferOf?: VatInvoiceSource[]
}

export interface RateBucket {
  rateBp: number
  baseCents: number
  vatCents: number
}

export interface UnidentifiedEntry {
  id: string
  number: string
  date: string
  vatCents: number
  baseCents: number
  kind: 'collected' | 'autoliquidation'
}

export interface UnhandledAccount {
  code: string
  /** Debit minus credit over the period. */
  netCents: number
  entries: number
}

export interface VatMovements {
  /** Sales taxed in France, by rate (CA3 A1 and lines 08 to T6; CA12 lines 5A to 09). */
  collected: RateBucket[]
  /**
   * Taxed disposals of fixed assets, by rate: entries whose collected VAT
   * has no other revenue than 757 or 775 (isAssetDisposalCode). Base on CA3
   * line A2, tax on the rate lines; base and tax on CA12 line 11, taken off
   * the base of the acomptes (line 57 = 16 - (11 + 12 + 22)).
   */
  assetDisposals: RateBucket[]
  /**
   * Self-supplies of fixed assets, by rate: entries whose collected VAT has
   * no other revenue than 72 "Production immobilisée" (isSelfSupplyCode).
   * Base on CA3 line A2, tax on the rate lines; base and tax on CA12 line
   * 12, taken off the base of the acomptes like line 11.
   */
  selfSupplies: RateBucket[]
  /** Self-assessed acquisitions of goods (intra-Community, CA3 B2 and line 17). */
  autoliquidationGoods: RateBucket[]
  /** Self-assessed services of a supplier not established in France (CA3 A3, CA12 AC). */
  autoliquidationServices: RateBucket[]
  /** Self-assessed purchases of CGI art. 283, 1, second paragraph, on 44528 (CA3 B4, CA12 AB). */
  autoliquidationArt2831: RateBucket[]
  /** French operations whose buyer is liable (CGI art. 283, 2 sexies and following), on 44526: CA3 line A2, rate lines of the CA12. */
  autoliquidationDomestic: RateBucket[]
  /** Self-assessed imports on 44575 (44527 before): CA3 A4 and I1 to I6, CA12 rate lines. */
  autoliquidationImports: RateBucket[]
  /** Import entries whose VAT (44575) has no base in classes 6 or 2 (the customs declaration booked apart): their base is the customs value, which the books do not hold. */
  importsWithoutBase: UnidentifiedEntry[]
  /** VAT deducted in the import entries (44562, 44566), at most their VAT: CA3 line 24, part of lines 19 and 20. */
  deductibleImportsCents: number
  /** Collected or self-assessed VAT whose rate could not be read. */
  unidentified: UnidentifiedEntry[]
  /** Sales credit notes: base (CA3 B5) and VAT (CA3 21, CA12 25), as positive amounts. */
  salesCreditNotes: { baseCents: number; vatCents: number }
  /** Self-assessed VAT cancelled (credit note of an acquisition): CA3 21, CA12 25. */
  autoliquidationReversalCents: number
  deductibleFixedAssetsCents: number
  deductibleOtherCents: number
  /** 44563 "TVA transférée par d'autres entités": CA3 21, CA12 25. */
  transferredDeductibleCents: number
  /** Supplier credit notes: VAT previously deducted to pay back (CA3 15, CA12 18). */
  deductibleReversalCents: number
  /** Complement of deduction of a coefficient regularisation (CA3 21, CA12 25). */
  coefficientComplementCents: number
  /** Sales (70) without any VAT: exports, intra-Community supplies, exempt sales, to split by hand (CA3 E1, E2, F2; CA12 02, 03, 04). */
  nonTaxedSalesCents: number
  /** Credit notes on sales (70) without any VAT, as a positive amount: CA3 line F8 ("correctifs qui ont affecté des opérations non imposables", notice 3310-NOT-CA3-SD). */
  nonTaxedCreditNotesCents: number
  /** Sales taxed in another member state through the one-stop shop (44579), goods: CA3 E3, CA12 3A (net of credit notes). */
  ossGoodsSalesCents: number
  /** The same, services: CA3 E2, CA12 03 (net of credit notes). */
  ossServicesSalesCents: number
  /** VAT credited to 44579 in the period, declared on the OSS return (informative). */
  ossVatCents: number
  /** VAT credited to 44574 in the period, due when the customers pay (informative). */
  pendingCollectedCents: number
  /** VAT debited to 44588 in the period, deductible when the suppliers are paid (informative). */
  pendingDeductibleCents: number
  /** Acomptes of the réel simplifié paid (44581 debits): CA12 line 30. */
  acomptesPaidCents: number
  /** The days of the acomptes paid (44581 net debits), each with its amount: which acomptes line 30 deducts (CA12 line 58). */
  acomptePayments: Array<{ date: string; cents: number }>
  /** Movements on VAT accounts the return does not read. */
  unhandled: UnhandledAccount[]
  /** Net movements per account group, for the balance checks: collected and 4452 credit minus debit, deductible debit minus credit. */
  groups: { collected: number; autoliquidation: number; deductibleFixedAssets: number; deductibleOther: number }
  /** Entries read (validated, not opening, closing or settlement). */
  entries: number
}

/** Settlement entries prepared by Kledg carry this reference prefix ("TVA-CA3-2026-09"). */
export const SETTLEMENT_REFERENCE_PREFIX = 'TVA-'

const starts = (code: string, ...roots: string[]) => roots.some((root) => code.startsWith(root))

/**
 * The VAT accounts the return reads, from @kledg/law (PCG art. 1214-44 and
 * the list of art. 1121-1): 4457 collected, 44578 taxes assimilées, 44562
 * and 44566 deductible, 4456 bare, 44563 transferred, 44567 credit carried,
 * 44581 acomptes, 4455 to pay, 44583 refund requested, 44586 and 44587
 * accruals; 44574 (pending collected VAT) and 44588 (pending deductible
 * VAT) are subdivisions of 4457 and 4458 Kledg opens (art. 1131-1).
 */
/** The account (not its subdivision) PCG art. 1214-44 names for a VAT movement (`Pcg_1214_44.compteDeTaxe`). */
const vatRoot = (taxe: Taxe['tag']) => String(compteDeTaxe({ taxeIn: Taxe[taxe](UNIT) }).compte)

export const VAT_RETURN_ACCOUNTS = {
  collected: vatRoot('Collectee'),
  collectedOtherTaxes: vatAccount('AssimileeCollectee').root,
  pendingCollected: openedSubdivision('44574', vatRoot('Collectee'), 'TVA collectée en attente').root,
  deductibleFixedAssets: vatAccount('DeductibleSurImmobilisations').root,
  deductibleOther: vatAccount('DeductibleSurAutresBiensEtServices').root,
  deductible: vatRoot('DeductibleSurAutresBiensEtServices'),
  transferred: vatAccount('TransfereeParDAutresEntites').root,
  creditCarried: vatAccount('CreditAReporter').root,
  acomptes: vatAccount('AcomptesRegimeSimplifie').root,
  toPay: vatRoot('ADecaisser'),
  accruals: [listedAccount('44586').root, listedAccount('44587').root],
  pendingDeductible: openedSubdivision('44588', vatRoot('ARegulariserOuEnAttente'), 'TVA déductible en attente').root,
  refundRequested: vatAccount('RemboursementDemande').root,
}

export const isCollectedCode = (code: string) => code.startsWith(VAT_RETURN_ACCOUNTS.collected) && !starts(code, VAT_RETURN_ACCOUNTS.pendingCollected, VAT_RETURN_ACCOUNTS.collectedOtherTaxes) && !isOssVatCode(code) && !isSelfAssessedDueCode(code)
const isPendingCode = (code: string) => code.startsWith(VAT_RETURN_ACCOUNTS.pendingCollected)
/**
 * Self-assessed VAT due (lib/invoices/self-assessed-accounts.ts, PCG art.
 * 1214-44): 4452 and its subdivisions, and the sub-accounts of 4457 Kledg
 * opens for the other self-assessments (44572, 44573, 44575, 44576).
 */
export const isAutoliquidationCode = isSelfAssessedDueCode
/** VAT due under CGI art. 283, 1, second paragraph (CA3 B4, CA12 AB): 44576, or 44528 before. */
const isArt2831Code = (code: string) => isSelfAssessedDueOf('art2831', code)
/** VAT of a French operation whose buyer is liable (lib/invoices/reverse-charge.ts): 44573, or 44526 before. */
const isDomesticReverseChargeCode = (code: string) => isSelfAssessedDueOf('domestic', code)
/** VAT of imports self-assessed under CGI art. 1695 (CA3 A4, I1 to I6, 24): 44575, or 44527 before. */
const isImportCode = (code: string) => isSelfAssessedDueOf('imports', code)
/** VAT of a service of a supplier established outside the Union (CA3 A3, CA12 AC): 44572, never an acquisition of goods. */
const isForeignServicesCode = (code: string) => isSelfAssessedDueOf('foreignServices', code)
export const isDeductibleFixedAssetsCode = (code: string) => code.startsWith(VAT_RETURN_ACCOUNTS.deductibleFixedAssets)
export const isDeductibleOtherCode = (code: string) => code.startsWith(VAT_RETURN_ACCOUNTS.deductibleOther) || code === VAT_RETURN_ACCOUNTS.deductible
const isTransferredCode = (code: string) => code.startsWith(VAT_RETURN_ACCOUNTS.transferred)
export const isCreditCarriedCode = (code: string) => code.startsWith(VAT_RETURN_ACCOUNTS.creditCarried)
export const isAcompteCode = (code: string) => code.startsWith(VAT_RETURN_ACCOUNTS.acomptes)
export const isToPayCode = (code: string) => code.startsWith(VAT_RETURN_ACCOUNTS.toPay)
const isAccrualCode = (code: string) => starts(code, ...VAT_RETURN_ACCOUNTS.accruals)
const isPendingDeductibleCode = (code: string) => code.startsWith(VAT_RETURN_ACCOUNTS.pendingDeductible)
export const isRefundRequestedCode = (code: string) => code.startsWith(VAT_RETURN_ACCOUNTS.refundRequested)
/**
 * Proceeds of the disposal of fixed assets: 757 "Produits des cessions
 * d'immobilisations" (PCG in force from 2025, ANC 2022-06) and 775
 * "Produits des cessions d'éléments d'actif", its account in the list before
 * (PCG art. 932-1, @kledg/law `pcgAccountBefore2025`). Their lines: CA3 A2
 * and CA12 11, from the Ca3_<millésime>_cadre_a and Ca12_<millésime>_cadre_vi modules of @kledg/law (forms.ts)
 * (forms.ts).
 */
const DISPOSAL_PROCEEDS_BEFORE_2025 = listedAccountBefore2025('775', '2024-12-31').code
export const isAssetDisposalCode = (code: string) => starts(code, String(cession({ actifIn: ActifCede.ImmobilisationIncorporelleOuCorporelle(UNIT), profitIn: false }).compteDuPrix), DISPOSAL_PROCEEDS_BEFORE_2025)
/**
 * Self-supply of a fixed asset: "Le compte 72 « Production immobilisée »
 * enregistre le coût des travaux faits par l'entité pour elle-même", by the
 * debit of 23 or of the fixed asset account (PCG art. 1222-72, version in
 * force on 2026-01-01, www.anc.gouv.fr); the VAT of the livraison à
 * soi-même (CGI art. 257, I, 3 and II, 1, 2°,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000046196126) is
 * collected in the same entry.
 * Notices 3310-NOT-CA3-SD (line A2: "livraisons à soi-même
 * d'immobilisations") and 3517-S-NOT-SD (line 12: "l'ensemble des
 * livraisons à soi-même, y compris immobilières").
 */
// LAW-MISSING: which operation kind goes on which line of the CA3 and CA12 (self-supplies on A2 and line 12), notices 3310-NOT-CA3-SD and 3517-S-NOT-SD 2026
export const isSelfSupplyCode = (code: string) => code.startsWith(listedAccount('72').root)

/** Opening (AN) and closing (CL) entries carry balances, not operations of the period. */
export function isBalanceEntry(entry: Pick<VatEntry, 'journalCode' | 'reference'>): boolean {
  return entry.journalCode === 'AN' || entry.journalCode === 'CL'
}

/**
 * A settlement of a return, or its payment: an entry prepared by Kledg, an
 * entry on 4455 (VAT to pay and its payment), or one moving 44567 together
 * with collected or deductible VAT (a settlement ending in a credit).
 */
export function isSettlementEntry(entry: Pick<VatEntry, 'reference' | 'lines'>): boolean {
  if (entry.reference?.startsWith(SETTLEMENT_REFERENCE_PREFIX)) return true
  const codes = entry.lines.map((l) => l.code)
  if (codes.some(isToPayCode)) return true
  return codes.some(isCreditCarriedCode) && codes.some((c) => isCollectedCode(c) || isDeductibleFixedAssetsCode(c) || isDeductibleOtherCode(c))
}

/** Round half up of a x b / c on non-negative integers (BigInt, exact). */
function mulDiv(a: number, b: number, c: number): number {
  if (c === 0) return 0
  const n = BigInt(a) * BigInt(b) * BigInt(2) + BigInt(c)
  return Number(n / (BigInt(c) * BigInt(2)))
}

/**
 * The one declared rate whose VAT on `baseCents` is `vatCents` within
 * `tolerance` cents; null when none or several fit.
 */
export function inferRate(vatCents: number, baseCents: number, rates: readonly number[], tolerance = 1): number | null {
  if (vatCents <= 0 || baseCents <= 0) return null
  const fits = rates.filter((rate) => Math.abs(vatOnBaseCents(baseCents, rate) - vatCents) <= tolerance)
  return fits.length === 1 ? fits[0] : null
}

interface InvoiceRateSplit {
  rateBp: number
  /** Due now (44571): base and VAT. */
  dueBaseCents: number
  dueVatCents: number
  /** Waiting on 44574 (services without the option for debits): base and VAT. */
  pendingBaseCents: number
  pendingVatCents: number
}

/**
 * Per rate, the VAT of an invoice split between 44571 and 44574 exactly as
 * planInvoiceEntry split it: the VAT of the rate allocated in proportion to
 * the bases of goods (due now) and services (pending), remainder to the
 * largest (allocateCents). `servicesPending` false: everything due now.
 */
export function splitInvoiceVat(invoice: VatInvoiceSource, servicesPending: boolean): InvoiceRateSplit[] {
  return invoice.breakdown
    .filter((row) => row.vatCents !== 0)
    .map((row) => {
      if (!servicesPending) return { rateBp: row.rateBp, dueBaseCents: row.baseCents, dueVatCents: row.vatCents, pendingBaseCents: 0, pendingVatCents: 0 }
      const at = invoice.lines.filter((l) => l.rateBp === row.rateBp)
      const goods = at.filter((l) => l.nature === 'GOODS').reduce((s, l) => s + l.baseCents, 0)
      const services = at.filter((l) => l.nature === 'SERVICES').reduce((s, l) => s + l.baseCents, 0)
      const [dueVat, pendingVat] = allocateCents(row.vatCents, [goods, services])
      // Lines that do not add up to the breakdown (an imported document): bases in the same proportion.
      const dueBase = goods + services === 0 ? row.baseCents : goods + services === row.baseCents ? goods : mulDiv(row.baseCents, goods, goods + services)
      return { rateBp: row.rateBp, dueBaseCents: dueBase, dueVatCents: dueVat, pendingBaseCents: row.baseCents - dueBase, pendingVatCents: pendingVat }
    })
}

/** Base and VAT per rate of `vatCents` moved from 44574 to 44571 for these invoices, in proportion to their pending VAT. */
function splitTransferredVat(invoices: VatInvoiceSource[], vatCents: number): RateBucket[] | null {
  const pending = invoices.flatMap((inv) => splitInvoiceVat(inv, true)).filter((r) => r.pendingVatCents > 0)
  const total = pending.reduce((s, r) => s + r.pendingVatCents, 0)
  if (total === 0 || vatCents <= 0 || vatCents > total) return null
  const shares = allocateCents(vatCents, pending.map((r) => r.pendingVatCents))
  return mergeBuckets(
    pending.map((r, i) => ({ rateBp: r.rateBp, vatCents: shares[i], baseCents: mulDiv(r.pendingBaseCents, shares[i], r.pendingVatCents) })),
  )
}

function mergeBuckets(buckets: RateBucket[]): RateBucket[] {
  const byRate = new Map<number, RateBucket>()
  for (const b of buckets) {
    if (b.vatCents === 0 && b.baseCents === 0) continue
    const current = byRate.get(b.rateBp) ?? { rateBp: b.rateBp, baseCents: 0, vatCents: 0 }
    current.baseCents += b.baseCents
    current.vatCents += b.vatCents
    byRate.set(b.rateBp, current)
  }
  return [...byRate.values()].sort((a, b) => b.rateBp - a.rateBp)
}

function addTo(target: RateBucket[], buckets: RateBucket[]) {
  for (const b of buckets) {
    const current = target.find((t) => t.rateBp === b.rateBp)
    if (current) {
      current.baseCents += b.baseCents
      current.vatCents += b.vatCents
    } else {
      target.push({ ...b })
    }
  }
  target.sort((a, b) => b.rateBp - a.rateBp)
}

const net = (lines: VatEntryLine[], test: (code: string) => boolean) =>
  lines.filter((l) => test(l.code)).reduce((s, l) => s + l.debitCents - l.creditCents, 0)

/** Goods for the intra-Community acquisition lines: purchases (60, except 604 "achats d'études et prestations de services") and fixed assets (2). */
const isGoodsPurchase = (code: string) => (code.startsWith('60') && !starts(code, '604')) || code.startsWith('2')

/** The rate split of collected VAT `vatCents` (> 0) due in this entry, or null. */
function collectedSplit(entry: VatEntry, vatCents: number, revenueCents: number, rates: readonly number[]): RateBucket[] | null {
  const hasPending = entry.lines.some((l) => isPendingCode(l.code))
  if (entry.invoice) {
    const split = splitInvoiceVat(entry.invoice, hasPending)
      .filter((r) => r.dueVatCents !== 0)
      .map((r) => ({ rateBp: r.rateBp, baseCents: r.dueBaseCents, vatCents: r.dueVatCents }))
    // The entry still says what the invoice planned (a draft corrected by hand would not)
    if (split.reduce((s, r) => s + r.vatCents, 0) === vatCents) return mergeBuckets(split)
  }
  if (entry.vatTransferOf && entry.vatTransferOf.length > 0) {
    const split = splitTransferredVat(entry.vatTransferOf, vatCents)
    if (split) return split
  }
  const lineCount = entry.lines.filter((l) => l.code.startsWith('7') || isCollectedCode(l.code)).length
  const rate = inferRate(vatCents, revenueCents, rates, Math.max(1, lineCount - 1))
  return rate ? [{ rateBp: rate, baseCents: revenueCents, vatCents }] : null
}

/** An empty set of movements. */
function emptyMovements(): VatMovements {
  return {
    collected: [],
    assetDisposals: [],
    selfSupplies: [],
    autoliquidationGoods: [],
    autoliquidationServices: [],
    autoliquidationArt2831: [],
    autoliquidationDomestic: [],
    autoliquidationImports: [],
    importsWithoutBase: [],
    deductibleImportsCents: 0,
    unidentified: [],
    salesCreditNotes: { baseCents: 0, vatCents: 0 },
    autoliquidationReversalCents: 0,
    deductibleFixedAssetsCents: 0,
    deductibleOtherCents: 0,
    transferredDeductibleCents: 0,
    deductibleReversalCents: 0,
    coefficientComplementCents: 0,
    nonTaxedSalesCents: 0,
    nonTaxedCreditNotesCents: 0,
    ossGoodsSalesCents: 0,
    ossServicesSalesCents: 0,
    ossVatCents: 0,
    pendingCollectedCents: 0,
    pendingDeductibleCents: 0,
    acomptesPaidCents: 0,
    acomptePayments: [],
    unhandled: [],
    groups: { collected: 0, autoliquidation: 0, deductibleFixedAssets: 0, deductibleOther: 0 },
    entries: 0,
  }
}

/** Sorts the VAT of validated entries dated in the period (balance and settlement entries are skipped). */
/** Sales of goods by account when no invoice says: 701 to 703 (products) and 707 (merchandise), PCG art. 1222-70. */
const isGoodsSaleCode = (code: string) => starts(code, '701', '702', '703', '707')

/**
 * The sales (class 70, credit minus debit) of an entry taxed in another
 * member state, goods and services: by the lines of its invoice, else by
 * account.
 */
function ossSalesSplit(entry: VatEntry): { goods: number; services: number } {
  const sales = -net(entry.lines, (c) => c.startsWith('70'))
  const lines = entry.invoice?.lines
  if (lines && lines.length > 0) {
    const goodsBase = lines.filter((l) => l.nature === 'GOODS').reduce((t, l) => t + l.baseCents, 0)
    const total = lines.reduce((t, l) => t + l.baseCents, 0)
    if (total === 0) return { goods: 0, services: sales }
    const [goods, services] = allocateCents(Math.abs(sales), [goodsBase, total - goodsBase])
    return sales < 0 ? { goods: -goods, services: -services } : { goods, services }
  }
  const goods = -net(entry.lines, (c) => c.startsWith('70') && isGoodsSaleCode(c))
  return { goods, services: sales - goods }
}

export function classifyEntries(entries: VatEntry[], options: { rates: readonly number[]; importRates?: readonly number[] }): VatMovements {
  const rates = options.rates
  const importRates = options.importRates ?? rates
  const m = emptyMovements()
  const unhandled = new Map<string, UnhandledAccount>()
  for (const entry of entries) {
    if (isBalanceEntry(entry) || isSettlementEntry(entry)) continue
    m.entries += 1
    const lines = entry.lines

    const collected = -net(lines, isCollectedCode)
    const oss = -net(lines, isOssVatCode)
    const pending = -net(lines, isPendingCode)
    const autoliquidated = -net(lines, isAutoliquidationCode)
    const revenue = -net(lines, (c) => c.startsWith('7'))
    m.groups.collected += collected
    m.groups.autoliquidation += autoliquidated
    m.pendingCollectedCents += pending
    m.pendingDeductibleCents += net(lines, isPendingDeductibleCode)

    if (collected > 0) {
      const split = collectedSplit(entry, collected, revenue, rates)
      // A disposal of fixed assets alone in its entry: every revenue line is 757 or 775
      const revenueLines = lines.filter((l) => l.code.startsWith('7') && l.creditCents !== l.debitCents)
      const disposal = revenueLines.length > 0 && revenueLines.every((l) => isAssetDisposalCode(l.code))
      // A self-supply of a fixed asset alone in its entry: every revenue line is 72 "Production immobilisée"
      const selfSupply = revenueLines.length > 0 && revenueLines.every((l) => isSelfSupplyCode(l.code))
      if (split) addTo(disposal ? m.assetDisposals : selfSupply ? m.selfSupplies : m.collected, split)
      else m.unidentified.push({ id: entry.id, number: entry.number, date: entry.date, vatCents: collected, baseCents: Math.max(revenue, 0), kind: 'collected' })
    } else if (collected < 0) {
      m.salesCreditNotes.baseCents += Math.max(-revenue, 0)
      m.salesCreditNotes.vatCents += -collected
    } else if (oss !== 0 && pending === 0 && autoliquidated === 0) {
      // Taxed in another member state (one-stop shop): a credit note (oss < 0) takes its sales back
      m.ossVatCents += oss
      const { goods, services } = ossSalesSplit(entry)
      m.ossGoodsSalesCents += goods
      m.ossServicesSalesCents += services
    } else if (pending === 0 && autoliquidated === 0) {
      const sales = -net(lines, (c) => c.startsWith('70'))
      if (sales > 0) m.nonTaxedSalesCents += sales
      else if (sales < 0) m.nonTaxedCreditNotesCents += -sales
    }

    const art2831 = -net(lines, isArt2831Code)
    const imported = -net(lines, isImportCode)
    const domestic = -net(lines, isDomesticReverseChargeCode)
    const foreignServices = -net(lines, isForeignServicesCode)
    if (autoliquidated > 0 && imported === autoliquidated) {
      // An import (44527): base on A4, tax on the import rate lines, deducted VAT of the entry on line 24
      const baseLines = lines.filter((l) => l.code.startsWith('6') || l.code.startsWith('2'))
      const base = baseLines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)
      const rate = inferRate(autoliquidated, base, importRates, Math.max(1, baseLines.length))
      if (rate && base > 0) addTo(m.autoliquidationImports, [{ rateBp: rate, baseCents: base, vatCents: autoliquidated }])
      // No base in the entry: the VAT of the customs declaration booked on its own (its base, the customs value, is not in the books)
      else if (baseLines.length === 0) m.importsWithoutBase.push({ id: entry.id, number: entry.number, date: entry.date, vatCents: autoliquidated, baseCents: 0, kind: 'autoliquidation' })
      else m.unidentified.push({ id: entry.id, number: entry.number, date: entry.date, vatCents: autoliquidated, baseCents: Math.max(base, 0), kind: 'autoliquidation' })
      const deducted = net(lines, isDeductibleFixedAssetsCode) + net(lines, isDeductibleOtherCode)
      m.deductibleImportsCents += Math.min(Math.max(deducted, 0), autoliquidated)
    } else if (autoliquidated > 0 && imported !== 0) {
      // An import and other self-assessed VAT in one entry: the split by line is not known
      m.unidentified.push({ id: entry.id, number: entry.number, date: entry.date, vatCents: autoliquidated, baseCents: 0, kind: 'autoliquidation' })
    } else if (autoliquidated > 0 && domestic === autoliquidated) {
      // A French operation whose buyer is liable (44526): base on A2, tax on the rate lines
      const baseLines = lines.filter((l) => l.code.startsWith('6') || l.code.startsWith('2'))
      const base = baseLines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)
      const rate = inferRate(autoliquidated, base, rates, Math.max(1, baseLines.length))
      if (rate && base > 0) addTo(m.autoliquidationDomestic, [{ rateBp: rate, baseCents: base, vatCents: autoliquidated }])
      else m.unidentified.push({ id: entry.id, number: entry.number, date: entry.date, vatCents: autoliquidated, baseCents: Math.max(base, 0), kind: 'autoliquidation' })
    } else if (autoliquidated > 0 && domestic !== 0) {
      // A French reverse charge and other self-assessed VAT in one entry: the split by line is not known
      m.unidentified.push({ id: entry.id, number: entry.number, date: entry.date, vatCents: autoliquidated, baseCents: 0, kind: 'autoliquidation' })
    } else if (autoliquidated > 0 && art2831 === autoliquidated) {
      // A purchase of art. 283, 1 (44528): goods and services alike on B4 (CA3) or AB (CA12)
      const baseLines = lines.filter((l) => l.code.startsWith('6') || l.code.startsWith('2'))
      const base = baseLines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)
      const rate = inferRate(autoliquidated, base, rates, Math.max(1, baseLines.length))
      if (rate && base > 0) addTo(m.autoliquidationArt2831, [{ rateBp: rate, baseCents: base, vatCents: autoliquidated }])
      else m.unidentified.push({ id: entry.id, number: entry.number, date: entry.date, vatCents: autoliquidated, baseCents: Math.max(base, 0), kind: 'autoliquidation' })
    } else if (autoliquidated > 0 && art2831 !== 0) {
      // Art. 283, 1 and other self-assessed VAT in one entry: the split by line is not known
      m.unidentified.push({ id: entry.id, number: entry.number, date: entry.date, vatCents: autoliquidated, baseCents: 0, kind: 'autoliquidation' })
    } else if (autoliquidated > 0 && foreignServices === autoliquidated) {
      // A service of a supplier established outside the Union (44572): services (A3, CA12 AC), whatever the counterpart
      const baseLines = lines.filter((l) => l.code.startsWith('6') || l.code.startsWith('2'))
      const base = baseLines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)
      const rate = inferRate(autoliquidated, base, rates, Math.max(1, baseLines.length))
      if (rate && base > 0) addTo(m.autoliquidationServices, [{ rateBp: rate, baseCents: base, vatCents: autoliquidated }])
      else m.unidentified.push({ id: entry.id, number: entry.number, date: entry.date, vatCents: autoliquidated, baseCents: Math.max(base, 0), kind: 'autoliquidation' })
    } else if (autoliquidated > 0) {
      const baseLines = lines.filter((l) => l.code.startsWith('6') || l.code.startsWith('2'))
      const goods = baseLines.filter((l) => isGoodsPurchase(l.code)).reduce((s, l) => s + l.debitCents - l.creditCents, 0)
      const services = baseLines.filter((l) => !isGoodsPurchase(l.code)).reduce((s, l) => s + l.debitCents - l.creditCents, 0)
      const rate = inferRate(autoliquidated, goods + services, rates, Math.max(1, baseLines.length))
      if (rate && goods >= 0 && services >= 0) {
        const [goodsVat, servicesVat] = allocateCents(autoliquidated, [goods, services])
        if (goods > 0) addTo(m.autoliquidationGoods, [{ rateBp: rate, baseCents: goods, vatCents: goodsVat }])
        if (services > 0) addTo(m.autoliquidationServices, [{ rateBp: rate, baseCents: services, vatCents: servicesVat }])
      } else {
        m.unidentified.push({ id: entry.id, number: entry.number, date: entry.date, vatCents: autoliquidated, baseCents: Math.max(goods + services, 0), kind: 'autoliquidation' })
      }
    } else if (autoliquidated < 0) {
      m.autoliquidationReversalCents += -autoliquidated
    }

    // A regularisation of the coefficient (COEF-TVA-) or of stock (REGUL-STOCK-, stock-regularisations.ts): its deduction goes on CA3 line 21 (CA12 25)
    const coefficientRegularisation = (entry.reference?.startsWith(REGULARISATION_REFERENCE_PREFIX) || entry.reference?.startsWith(STOCK_REGULARISATION_REFERENCE_PREFIX)) ?? false
    for (const [test, key] of [
      [isDeductibleFixedAssetsCode, 'deductibleFixedAssetsCents'],
      [isDeductibleOtherCode, 'deductibleOtherCents'],
      [isTransferredCode, 'transferredDeductibleCents'],
    ] as const) {
      const deductible = net(lines, test)
      if (deductible > 0) m[coefficientRegularisation ? 'coefficientComplementCents' : key] += deductible
      else m.deductibleReversalCents += -deductible
    }
    m.groups.deductibleFixedAssets += net(lines, isDeductibleFixedAssetsCode)
    m.groups.deductibleOther += net(lines, isDeductibleOtherCode)
    const acompte = net(lines, isAcompteCode)
    m.acomptesPaidCents += acompte
    if (acompte > 0) m.acomptePayments.push({ date: entry.date, cents: acompte })

    for (const line of lines) {
      const code = line.code
      if (!code.startsWith('445')) continue
      if (
        isCollectedCode(code) ||
        isOssVatCode(code) ||
        isPendingCode(code) ||
        isAutoliquidationCode(code) ||
        isDeductibleFixedAssetsCode(code) ||
        isDeductibleOtherCode(code) ||
        isTransferredCode(code) ||
        isAcompteCode(code) ||
        isAccrualCode(code) ||
        isPendingDeductibleCode(code) ||
        isRefundRequestedCode(code)
      ) {
        continue
      }
      const current = unhandled.get(code) ?? { code, netCents: 0, entries: 0 }
      current.netCents += line.debitCents - line.creditCents
      current.entries += 1
      unhandled.set(code, current)
    }
  }
  m.unhandled = [...unhandled.values()].filter((u) => u.netCents !== 0).sort((a, b) => a.code.localeCompare(b.code))
  return m
}
