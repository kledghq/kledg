/**
 * Accounts of the VAT a company self-assesses (autoliquidation), PCG art.
 * 1214-44 through `Pcg_1214_44.compteDeTaxe` of @kledg/law: "Un compte spécifique 4452
 * « TVA due intracommunautaire » enregistre la TVA intracommunautaire";
 * otherwise "Lorsqu'elle doit autoliquider la TVA, l'entité enregistre deux
 * TVA distinctes de même montant : une TVA à payer dans un sous-compte du
 * compte 4457 ; et une TVA à récupérer dans un sous-compte du compte 4456"
 * (GAPS 121 of kledg-law).
 *
 * - VAT due, intra-Community operations (an intra-Community acquisition of
 *   goods, a service of a supplier established in another member state):
 *   4452;
 * - VAT due, other self-assessments: sub-accounts of 4457 the article asks
 *   for without numbering them, which Kledg numbers (PCG art. 1131-1) apart
 *   from 44571 (collected), 44574 (pending), 44578 (taxes assimilées) and
 *   44579 (one-stop shop): 44572 services of a supplier established outside
 *   the Union, 44573 French operations whose buyer is liable (CGI art. 283,
 *   2 quinquies to 2 decies), 44575 imports (CGI art. 1695), 44576 purchases
 *   from a taxable person not established in France (CGI art. 283, 1,
 *   second paragraph). The VAT return reads each one on its own lines
 *   (lib/vat-returns/classify.ts), never as collected VAT;
 * - VAT recovered: 44566 or 44562, both sub-accounts of 4456, on lines 20
 *   and 19 of the CA3 like any deductible VAT.
 *
 * Until this change Kledg booked them all on 4452, with 44526 (French
 * reverse charge), 44527 (imports) and 44528 (art. 283, 1) as its
 * sub-accounts: validated entries are never rewritten, so the VAT return
 * keeps reading those accounts too (FORMER_SELF_ASSESSED_ACCOUNTS) and the
 * returns of the years already booked do not change.
 */

import * as Pcg_1131_1 from '@kledg/law/Pcg_1131_1'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import { UNIT } from '@kledg/law/valeurs'
import { chartAccount, currentChartDay, listed, subdivisionIn, type ChartAccountRef } from '@/lib/accounting/pcg-labels'
import { isVatMemberState, type OperationNature } from './oss'

export type SelfAssessedKind = 'intraCommunity' | 'foreignServices' | 'domestic' | 'imports' | 'art2831'

const intraCommunity = listed(Pcg_1214_44.compteDeTaxe({ taxeIn: Pcg_1214_44.Taxe.DueIntracommunautaire(UNIT) }).compte)
const payable = Pcg_1214_44.compteDeTaxe({ taxeIn: Pcg_1214_44.Taxe.AutoliquideeAPayer(UNIT) })

/** A sub-account of 4457 Kledg opens, checked against art. 1131-1 (`Pcg_1131_1.compteDivisionnaire`). */
function payableSubAccount(digit: string, label: string): ChartAccountRef {
  const code = `${payable.compte}${digit}`
  const account = Pcg_1131_1.compteDivisionnaire(subdivisionIn(code, currentChartDay()))
  if (!payable.sousCompteAOuvrir || !account.applicable || account.dansLaListe || !account.subdivisionAdmise) throw new Error(`${code} is not a sub-account of ${payable.compte} to open`)
  return { code, label }
}

/** Account of the VAT due on each kind of self-assessment (see the header). */
export const SELF_ASSESSED_DUE_ACCOUNTS: Record<SelfAssessedKind, ChartAccountRef> = {
  intraCommunity: chartAccount(intraCommunity),
  foreignServices: payableSubAccount('2', 'TVA autoliquidée, services de fournisseurs établis hors de l’Union européenne'),
  domestic: payableSubAccount('3', 'TVA autoliquidée, opérations en France dont l’acheteur est redevable'),
  imports: payableSubAccount('5', 'TVA autoliquidée, importations'),
  art2831: payableSubAccount('6', 'TVA autoliquidée, achats auprès d’un assujetti non établi en France'),
}

/** Sub-accounts of 4452 that held the self-assessed VAT before this change; still read by the VAT return. */
export const FORMER_SELF_ASSESSED_ACCOUNTS: Record<'domestic' | 'imports' | 'art2831', string> = { domestic: '44526', imports: '44527', art2831: '44528' }

const roots = (kind: SelfAssessedKind): string[] => {
  const current = SELF_ASSESSED_DUE_ACCOUNTS[kind].code
  return kind === 'intraCommunity' || kind === 'foreignServices' ? [current] : [current, FORMER_SELF_ASSESSED_ACCOUNTS[kind]]
}

/** Whether `code` holds VAT due of this kind of self-assessment (current or former account, or a subdivision). */
export function isSelfAssessedDueOf(kind: SelfAssessedKind, code: string): boolean {
  return roots(kind).some((root) => code.startsWith(root))
}

/** Whether `code` holds self-assessed VAT due: 4452 and its subdivisions, or a sub-account of 4457 above. */
export function isSelfAssessedDueCode(code: string): boolean {
  return code.startsWith(intraCommunity.number) || (['foreignServices', 'domestic', 'imports', 'art2831'] as const).some((kind) => isSelfAssessedDueOf(kind, code))
}

/**
 * Whether a supplier is established on `asOf` in another member state of
 * the law of VAT for an operation of `nature` (isVatMemberState: Northern
 * Ireland, VAT prefix XI, for goods only), from its intra-Community VAT
 * number (its two letters, EL for Greece) or, without one, the country of
 * its address. False when neither shows it.
 */
export function supplierInOtherMemberState(input: { vatNumber?: string | null; country?: string | null }, asOf: string, nature: OperationNature): boolean {
  const prefix = input.vatNumber?.replace(/\s/g, '').slice(0, 2).toUpperCase() ?? ''
  const fromVat = prefix === 'EL' ? 'GR' : prefix
  if (/^[A-Z]{2}$/.test(fromVat) && isVatMemberState(fromVat, asOf, nature)) return fromVat !== 'FR'
  const country = input.country?.toUpperCase() ?? null
  return country !== null && country !== 'FR' && isVatMemberState(country, asOf, nature)
}

/**
 * Kind of self-assessment of a reverse charged purchase (Invoice.reverseCharge):
 * an intra-Community acquisition of goods and a service of a supplier of
 * another member state go to 4452; a service of a supplier established
 * outside the Union (or whose member state is not known), a French
 * reverse charge and goods located in France bought from a taxable person
 * not established in France go to their sub-account of 4457. `asOf`: the
 * day of the invoice.
 */
export function selfAssessedKindOf(reverseCharge: 'INTRA_EU_ACQUISITION' | 'FOREIGN_SERVICES' | 'DOMESTIC' | 'NON_ESTABLISHED_SUPPLIER', supplier: { vatNumber?: string | null; country?: string | null }, asOf: string): SelfAssessedKind {
  if (reverseCharge === 'INTRA_EU_ACQUISITION') return 'intraCommunity'
  if (reverseCharge === 'DOMESTIC') return 'domestic'
  // Goods located in France bought from a taxable person not established in France (CGI art. 283, 1, second paragraph): 44576, CA3 line B4
  if (reverseCharge === 'NON_ESTABLISHED_SUPPLIER') return 'art2831'
  // A service: Northern Ireland (XI) is not a member state for it (supplierInOtherMemberState)
  return supplierInOtherMemberState(supplier, asOf, 'SERVICES') ? 'intraCommunity' : 'foreignServices'
}
