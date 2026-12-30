/**
 * The 0 % sales that are neither an exemption recorded on the line nor the
 * franchise en base, and the reference the invoice carries for them (CGI
 * ann. II art. 242 nonies A, I, 12°; @kledg/law `Cgian2_242_nonies_a.referenceDeLExoneration`): an
 * exempt intra-Community supply of goods to a customer identified in another
 * member state (CGI art. 262 ter, I until 2026, CIBS art. L213-12, 1° from
 * 2027), an export of goods outside the EU (CGI art. 262, I, then CIBS art.
 * L213-12, 2°), a service located outside France, which needs no reference
 * (outside French VAT; "Autoliquidation" when the customer owes it,
 * reverseChargeMention). The provision is the law's, the wording around it
 * Kledg's. Shared by the e-invoice (lib/e-invoicing/build-document.ts) and
 * the invoice sent to Qonto. Pure, client-safe.
 */

import * as Cgian2_242_nonies_a from '@kledg/law/Cgian2_242_nonies_a'
import { date, UNIT } from '@kledg/law/valeurs'
import { ValidationError } from '@/lib/accounting/errors'
import { isVatMemberState } from './oss'

export type ZeroRatedOperation = 'intra-eu-supply' | 'export' | 'service-outside-france'

/** The zero-rated operation of a 0 % line without a recorded exemption, sold on `issueDate` to a customer outside France; 'other' for goods to a customer of another member state (isVatMemberState for goods, Northern Ireland included from its VAT prefix XI) without a VAT number; null otherwise. */
export function zeroRatedOperationOf(line: { vatRateBp: number; vatExemption: string | null; nature: string }, buyer: { country: string | null; vatNumber: string | null }, issueDate: string): ZeroRatedOperation | 'other' | null {
  if (line.vatRateBp > 0 || line.vatExemption) return null
  // A customer of Northern Ireland has an address in GB: its VAT prefix XI says it (Protocol on Ireland and Northern Ireland art. 8 and 13)
  const prefix = buyer.vatNumber?.replace(/\s/g, '').slice(0, 2).toUpperCase()
  const country = prefix === 'XI' ? 'XI' : (buyer.country ?? buyer.vatNumber?.slice(0, 2) ?? 'FR')
  if (country === 'FR') return null
  if (line.nature !== 'GOODS') return 'service-outside-france'
  if (!isVatMemberState(country, issueDate, 'GOODS')) return 'export'
  // Goods to a customer of another member state without a VAT number: not an exempt intra-Community supply
  return buyer.vatNumber ? 'intra-eu-supply' : 'other'
}

/** The zero-rated operations the 0 % lines of an invoice issued on `issueDate` are, once each (lines that are none left out). */
export function zeroRatedOperationsOf(invoice: { lines: ReadonlyArray<{ vatRateBp: number; vatExemption: string | null; nature: string }>; tiers: { vatNumber: string | null; address?: { country: string } | null } | null }, issueDate: string): ZeroRatedOperation[] {
  const buyer = { country: invoice.tiers?.address?.country ?? null, vatNumber: invoice.tiers?.vatNumber ?? null }
  const operations = invoice.lines.map((line) => zeroRatedOperationOf(line, buyer, issueDate)).filter((op): op is ZeroRatedOperation => op !== null && op !== 'other')
  return [...new Set(operations)]
}

const OPERATION_LABELS: Record<Exclude<ZeroRatedOperation, 'service-outside-france'>, string> = {
  'intra-eu-supply': 'livraison intracommunautaire',
  export: 'exportation',
}

/**
 * The exemption mention of a zero-rated operation on an invoice issued on
 * `issueDate` ("Exonération de TVA, CGI, art. 262 ter, I (livraison
 * intracommunautaire)"); null when the text asks none (a service located
 * outside France). Throws when @kledg/law holds no version of the 12° for
 * the day.
 */
/** The provision of the 12° as the invoice names it. */
const PROVISIONS: Record<Exclude<Cgian2_242_nonies_a.Disposition['tag'], 'AucuneDisposition'>, string> = {
  Cgi262TerI: 'CGI, art. 262 ter, I',
  Cgi262I: 'CGI, art. 262, I',
  CibsL213_12_1: 'CIBS, art. L. 213-12, 1°',
  CibsL213_12_2: 'CIBS, art. L. 213-12, 2°',
}

const OPERATIONS = { 'intra-eu-supply': Cgian2_242_nonies_a.OperationAZero.LivraisonIntracommunautaireExoneree, export: Cgian2_242_nonies_a.OperationAZero.ExportationExoneree, 'service-outside-france': Cgian2_242_nonies_a.OperationAZero.PrestationSitueeHorsDeFrance } as const

export function zeroRatedMention(operation: ZeroRatedOperation, issueDate: string): string | null {
  const dateAppreciationIn = date(issueDate)
  if (Cgian2_242_nonies_a.texteApplicable({ dateAppreciationIn }).texte.tag === 'AucunTexte') throw new ValidationError(`Kledg ne connaît pas la mention d’exonération des factures émises le ${issueDate} (CGI, annexe II, art. 242 nonies A, I, 12°).`)
  const law = Cgian2_242_nonies_a.referenceDeLExoneration({ dateAppreciationIn, operationIn: OPERATIONS[operation](UNIT) })
  if (!law.referenceDue || law.disposition.tag === 'AucuneDisposition' || operation === 'service-outside-france') return null
  return `Exonération de TVA, ${PROVISIONS[law.disposition.tag]} (${OPERATION_LABELS[operation]})`
}
