/**
 * Purchases whose VAT the buyer owes (autoliquidation): the supplier's
 * invoice bears no VAT, the company declares it and deducts it on the same
 * return. Three cases (Invoice.reverseCharge):
 *
 * - INTRA_EU_ACQUISITION: an intra-Community acquisition of goods. The
 *   acquirer owes the VAT (CGI art. 283, 2 bis,
 *   https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051214570).
 *   It is due on the 15th of the month after the delivery, or on the day of
 *   the invoice when the invoice is issued before that day and is not a
 *   deposit invoice (CGI art. 269, 2, d,
 *   https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044983827;
 *   CIBS art. L214-3 from 2027-01-01): intraEuAcquisitionVatDueDay.
 * - FOREIGN_SERVICES: a service of a supplier not established in France,
 *   taxed in France (CGI art. 259, 1° and 283, 2; CIBS art. L211-92 and
 *   L215-5 from 2027-01-01,
 *   https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525595),
 *   due when the service is performed or on an advance payment (CGI art.
 *   269, 2, b bis; CIBS art. L214-7).
 * - DOMESTIC: an operation between two businesses established in France
 *   the law makes the customer liable for: gas and electricity bought to
 *   be resold (2 quinquies), waste and recovered materials (2 sexies),
 *   emission allowances and guarantees (2 septies), telecoms bought to be
 *   resold (2 octies), construction subcontracting (2 nonies), operations
 *   named by an order against fraud (2 decies), all of CGI art. 283. From
 *   2027-01-01 construction subcontracting is CIBS art. L231-38; @kledg/law
 *   0.5.0 does not hold the CIBS articles of the others, so the note cites
 *   none for them after 2026.
 *
 * Kledg books the VAT when the invoice is posted (posting-plan.ts): due on
 * 4452, deducted on 44566 or 44562. Pure module without @kledg/law (the
 * invoice form imports it); compared with vatLiablePerson and
 * intraEuVatDueDate of @kledg/law in the tests.
 */

import { formatCentsFr } from '@/lib/utils/money'
import { formatVatRate, vatOnBaseCents } from './amounts'
import { CIBS_VAT_FROM, vatCitation } from './vat-citations'

/**
 * Subaccount of 4452 where the VAT of a French operation whose buyer is
 * liable is due. The VAT return (lib/vat-returns/classify.ts) reads it on
 * CA3 line A2 "Autres opérations imposables".
 */
export const DOMESTIC_REVERSE_CHARGE_ACCOUNT = '44526'

export const REVERSE_CHARGE_KINDS = ['INTRA_EU_ACQUISITION', 'FOREIGN_SERVICES', 'DOMESTIC'] as const
export type ReverseChargeKind = (typeof REVERSE_CHARGE_KINDS)[number]

export const REVERSE_CHARGE_LABELS: Record<ReverseChargeKind, string> = {
  INTRA_EU_ACQUISITION: 'Acquisition intracommunautaire de biens',
  FOREIGN_SERVICES: 'Prestation d’un fournisseur non établi en France',
  DOMESTIC: 'Opération en France dont l’acheteur est redevable (sous-traitance du bâtiment, déchets, télécommunications, énergie)',
}

/** Rate self-assessed when none is given: the standard rate (CGI art. 278). */
export const REVERSE_CHARGE_DEFAULT_RATE_BP = 2000

/** The article that makes the buyer liable, in force on a day; null when Kledg holds none for that day. */
export function reverseChargeCitation(kind: ReverseChargeKind, day: string): string | null {
  const cibs = day >= CIBS_VAT_FROM
  if (kind === 'FOREIGN_SERVICES') return vatCitation('customerLiable', day)
  if (kind === 'INTRA_EU_ACQUISITION') return cibs ? null : 'CGI art. 283, 2 bis'
  return cibs ? 'CIBS art. L231-38 pour la sous-traitance de travaux immobiliers' : 'CGI art. 283, 2 quinquies à 2 decies'
}

const pad = (n: number) => String(n).padStart(2, '0')

/** The 15th of the month after a day (yyyy-mm-dd). */
export function fifteenthOfNextMonth(day: string): string {
  const year = Number(day.slice(0, 4))
  const month = Number(day.slice(5, 7))
  return month === 12 ? `${year + 1}-01-15` : `${year}-${pad(month + 1)}-15`
}

/**
 * Day the VAT of an intra-Community acquisition is due: the 15th of the
 * month after the delivery, or the day of the invoice when it is earlier
 * and the invoice is not a deposit invoice (CGI art. 269, 2, d; CIBS art.
 * L214-3 from 2027-01-01).
 */
export function intraEuAcquisitionVatDueDay(input: { supplyDay: string; invoiceDay?: string | null; depositInvoice?: boolean }): string {
  const fifteenth = fifteenthOfNextMonth(input.supplyDay)
  return input.invoiceDay && !input.depositInvoice && input.invoiceDay < fifteenth ? input.invoiceDay : fifteenth
}

/** VAT the company self-assesses on a reverse charged purchase. */
export function reverseChargeVatCents(totalExclTaxCents: number, rateBp: number): number {
  return vatOnBaseCents(totalExclTaxCents, rateBp)
}

/** What the invoice page says of a reverse charged purchase: the VAT booked, when it is due, and where it goes on the return. */
export function reverseChargeNote(input: { kind: ReverseChargeKind; rateBp: number; totalExclTaxCents: number; day: string }): string {
  const { kind, day } = input
  const citation = reverseChargeCitation(kind, day)
  const vat = formatCentsFr(reverseChargeVatCents(input.totalExclTaxCents, input.rateBp))
  const head = `TVA autoliquidée${citation ? ` (${citation})` : ''} : ${vat} à ${formatVatRate(input.rateBp)}, due au compte 4452 et déduite dans la même écriture, à la date de la facture.`
  if (kind === 'INTRA_EU_ACQUISITION') {
    return `${head} Cette TVA est exigible le 15 du mois qui suit la livraison, ou à la date de la facture si elle est antérieure (${vatCitation('intraEuAcquisitionDue', day)}) : la date de la facture tombe dans le bon mois pour une livraison faite depuis le début du mois précédent. Pour une livraison plus ancienne, déclarez la TVA sur la période du 15 du mois qui la suit.`
  }
  if (kind === 'FOREIGN_SERVICES') {
    return `${head} Cette TVA est exigible à la réalisation de la prestation, ou au versement d’un acompte (${vatCitation('reverseChargedServiceDue', day)}) : si la prestation a été réalisée sur une période antérieure, déclarez-la sur cette période.`
  }
  return `${head} Sur la déclaration de TVA, la base de cet achat est en ligne A2 « Autres opérations imposables » de la CA3 (TVA due au sous-compte ${DOMESTIC_REVERSE_CHARGE_ACCOUNT}).`
}

/**
 * Reverse charge an e-invoice asks for, from its VAT categories (EN 16931,
 * UNCL 5305): K is an intra-Community supply of goods; AE ("VAT reverse
 * charge") is a service of a supplier established elsewhere, or a domestic
 * reverse charge when the seller is French. Null: none, or both at once
 * (left to the user).
 */
export function reverseChargeOfCategories(categories: ReadonlySet<string>, sellerCountry: string | null): ReverseChargeKind | null {
  const k = categories.has('K')
  const ae = categories.has('AE')
  if (k === ae) return null
  // Any taxed or exempt category next to it: several operations in one invoice, not booked as one
  if ([...categories].some((category) => category !== 'K' && category !== 'AE')) return null
  if (k) return 'INTRA_EU_ACQUISITION'
  if (!sellerCountry) return null
  return sellerCountry.toUpperCase() === 'FR' ? 'DOMESTIC' : 'FOREIGN_SERVICES'
}
