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
 *   2027-01-01 construction subcontracting is CIBS art. L231-38; the note
 *   cites the articles of @kledg/law in force on the day.
 * - NON_ESTABLISHED_SUPPLIER: goods located in France (or a service of CGI
 *   art. 259 A) bought from a taxable person not established in France: the
 *   buyer identified in France owes the VAT (CGI art. 283, 1, second
 *   paragraph; CIBS art. L215-5 from 2027-01-01), due on the delivery
 *   (CGI art. 269, 2, a). Booked due on 44576 and declared on CA3 line B4
 *   (ca3OperationLine 'purchaseFromNonEstablished283_1'), CA12 line AB.
 *
 * Kledg books the VAT when the invoice is posted (posting-plan.ts): due on
 * 4452 for an intra-Community operation, on a sub-account of 4457 otherwise
 * (self-assessed-accounts.ts), deducted on 44566 or 44562, in the invoice's entry or, when the
 * delivery date of the invoice shows it was due in an earlier month, in an
 * entry of its own dated on the day it was due (selfAssessedVatDueDay,
 * earlierVatDueDay). It calls the modules of @kledg/law for CGI art. 259,
 * 259-0, 269, 278 and 283 and CIBS art. L211-92, L213-151, L214-2, L214-3,
 * L214-7, L215-5 and L231-38 (the invoice form imports it).
 */

import * as Cgi259 from '@kledg/law/Cgi_259'
import * as Cgi2590 from '@kledg/law/Cgi_259_0'
import * as Cgi269 from '@kledg/law/Cgi_269'
import * as Cgi278 from '@kledg/law/Cgi_278'
import * as Cgi283 from '@kledg/law/Cgi_283'
import * as CibsL21131 from '@kledg/law/Cibs_l211_31'
import * as CibsL21192 from '@kledg/law/Cibs_l211_92'
import * as CibsL213151 from '@kledg/law/Cibs_l213_151'
import * as CibsL2142 from '@kledg/law/Cibs_l214_2'
import * as CibsL2143 from '@kledg/law/Cibs_l214_3'
import * as CibsL2147 from '@kledg/law/Cibs_l214_7'
import * as CibsL2155 from '@kledg/law/Cibs_l215_5'
import * as CibsL23138 from '@kledg/law/Cibs_l231_38'
import { UNIT, date, isoDate, textInForce, type Decimal } from '@kledg/law/valeurs'
import { formatIsoDateFr } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import { formatVatRate, vatOnBaseCents } from './amounts'
import { vatCitation } from './vat-citations'
import { SELF_ASSESSED_DUE_ACCOUNTS, supplierInOtherMemberState } from './self-assessed-accounts'

/**
 * Where the VAT due of a reverse charge goes, as the notes say it
 * (self-assessed-accounts.ts, PCG art. 1214-44): 4452 for an
 * intra-Community acquisition; 4452 or its sub-account of 4457 for a
 * service, by where the supplier is established; the sub-account of 4457 of
 * the French reverse charge, which the VAT return reads on CA3 line A2
 * "Autres opérations imposables".
 */
export function selfAssessedDueAccountText(kind: ReverseChargeKind): string {
  const accounts = SELF_ASSESSED_DUE_ACCOUNTS
  if (kind === 'INTRA_EU_ACQUISITION') return `au compte ${accounts.intraCommunity.code}`
  if (kind === 'DOMESTIC') return `au compte ${accounts.domestic.code}`
  if (kind === 'NON_ESTABLISHED_SUPPLIER') return `au compte ${accounts.art2831.code}`
  return `au compte ${accounts.intraCommunity.code} (fournisseur établi dans un autre État de l’Union) ou ${accounts.foreignServices.code} (hors de l’Union)`
}

export const REVERSE_CHARGE_KINDS = ['INTRA_EU_ACQUISITION', 'FOREIGN_SERVICES', 'DOMESTIC', 'NON_ESTABLISHED_SUPPLIER'] as const
export type ReverseChargeKind = (typeof REVERSE_CHARGE_KINDS)[number]

export const REVERSE_CHARGE_LABELS: Record<ReverseChargeKind, string> = {
  INTRA_EU_ACQUISITION: 'Acquisition intracommunautaire de biens',
  FOREIGN_SERVICES: 'Prestation d’un fournisseur non établi en France',
  DOMESTIC: 'Opération en France dont l’acheteur est redevable (sous-traitance du bâtiment, déchets, télécommunications, énergie)',
  NON_ESTABLISHED_SUPPLIER: 'Bien situé en France vendu par un assujetti non établi en France',
}

/** Rate self-assessed when none is given: the normal rate of mainland France on `day` (CGI art. 278; CIBS art. L213-151); null on a day the law holds no rate for. */
export function reverseChargeDefaultRateBp(day: string): number | null {
  const d = date(day)
  const bp = (r: Decimal): number => Number((r.num * BigInt(10_000)) / r.den)
  // LAW-IN-KLEDG: the normal rate, CGI art. 278 until 2026, CIBS art. L213-151 from 2027.
  if (textInForce(CibsL213151, d)) return bp(CibsL213151.niveauxTaux({ dateAppreciationIn: d, territoireIn: CibsL213151.Territoire.Metropole(UNIT) }).normal)
  if (textInForce(Cgi278, d)) return bp(Cgi278.taux({ dateAppreciationIn: d }).taux)
  return null
}

/** An operation of CGI art. 283 and the paragraph that makes the customer liable for it. */
type Article283Case = { op: Cgi283.Operation; paragraph: string }

/** The operations of the French reverse charge Kledg books as DOMESTIC (CGI art. 283, 2 quinquies to 2 decies; CIBS art. L231-38). */
const DOMESTIC_OPERATIONS: readonly Article283Case[] = [
  { op: Cgi283.Operation.GazOuElectriciteArticle258IIIB(UNIT), paragraph: '2 quinquies' },
  { op: Cgi283.Operation.DechetsEtMatieresDeRecuperation(UNIT), paragraph: '2 sexies' },
  { op: Cgi283.Operation.QuotasDEmission(UNIT), paragraph: '2 septies' },
  { op: Cgi283.Operation.GarantiesDOrigine(UNIT), paragraph: '2 septies' },
  { op: Cgi283.Operation.GarantiesDeCapacite(UNIT), paragraph: '2 septies' },
  { op: Cgi283.Operation.CertificatsDeProduction(UNIT), paragraph: '2 septies' },
  { op: Cgi283.Operation.CommunicationsElectroniques(UNIT), paragraph: '2 octies' },
  { op: Cgi283.Operation.TravauxImmobiliersSousTraites(UNIT), paragraph: '2 nonies' },
  { op: Cgi283.Operation.OperationViseeParArreteAntifraude(UNIT), paragraph: '2 decies' },
]

/**
 * The article of CGI art. 283 that makes the customer liable on `day`
 * ("CGI, art. 283, 2 bis"); null when it does not, or when the paragraph is
 * no longer in force (from 2027 only 283, 2 septies is).
 */
function article283Customer(day: string, c: Article283Case, supplierEstablishedInFrance: boolean): string | null {
  const d = date(day)
  if (!textInForce(Cgi283, d)) return null
  const r = Cgi283.redevable({ dateAppreciationIn: d, operationIn: c.op, fournisseurEtabliEnFranceIn: supplierEstablishedInFrance, destinataireAssujettiIn: true, destinataireIdentifieEnFranceIn: true, destinataireEtabliEnFranceIn: true })
  return r.enVigueur && r.destinataireRedevable ? `CGI, art. 283, ${c.paragraph}` : null
}

/** From 2027, whether a taxable customer owes the VAT of an operation supplied from abroad (CIBS art. L215-5); null before. */
function cibsCustomerLiable(day: string, supplierEstablishedInFrance: boolean): { liable: boolean; fromAbroad: boolean } | null {
  const d = date(day)
  if (!textInForce(CibsL2155, d)) return null
  const r = CibsL2155.redevable({
    dateAppreciationIn: d,
    operationAssimileeIn: false,
    situeeSurUnTerritoireDeTaxationIn: true,
    siegeFournisseurSurUnTerritoireDeTaxationIn: supplierEstablishedInFrance,
    etablissementFournisseurSurUnTerritoireDeTaxationIn: false,
    destinataireIn: CibsL2155.Destinataire.Assujetti(UNIT),
    petitAcquereurNonIdentifieIn: false,
  })
  return { liable: r.destinataireRedevable, fromAbroad: r.fournieDepuisLEtranger }
}

/**
 * The articles that make a French customer liable on a day, grouped by
 * article: "CGI art. 283, 2 quinquies, 2 sexies...". Null when the law
 * holds none for that day.
 */
function domesticReverseChargeCitation(day: string): string | null {
  // LAW-IN-KLEDG: the French reverse charge, CGI art. 283, 2 quinquies to 2 decies, and from 2027 CIBS art. L231-38 (construction subcontracting) with L215-5.
  const labels: string[] = []
  for (const c of DOMESTIC_OPERATIONS) {
    const cibs = c.paragraph === '2 nonies' ? cibsCustomerLiable(day, true) : null
    if (cibs) {
      const d = date(day)
      if (!cibs.fromAbroad && textInForce(CibsL23138, d) && CibsL23138.redevable({ dateAppreciationIn: d, travauxImmobiliersIn: true, fournisseurSousTraitantIn: true, destinataireAssujettiIn: true, fournieDepuisLEtrangerIn: false }).destinataireRedevable) labels.push('CIBS, art. L231-38')
      continue
    }
    const label = article283Customer(day, c, true)
    if (label) labels.push(label)
  }
  const byArticle = new Map<string, string[]>()
  for (const label of labels) {
    const [code, article, ...rest] = label.split(', ')
    const key = `${code} ${article}`
    const details = byArticle.get(key) ?? []
    const detail = rest.join(', ')
    if (detail && !details.includes(detail)) details.push(detail)
    byArticle.set(key, details)
  }
  if (byArticle.size === 0) return null
  return [...byArticle.entries()].map(([article, details]) => [article, ...details].join(', ')).join('\u00a0; ')
}

/**
 * Whether the buyer owes the VAT of goods located in France bought from a
 * taxable person not established in France (CGI art. 283, 1, second
 * paragraph; CIBS art. L215-5 with L215-4 from 2027), for a buyer taxable
 * and identified in France, and the article. Null on a day the law holds no
 * rule for.
 */
export function nonEstablishedSupplierRule(day: string): { buyerLiable: boolean; citation: string | null } | null {
  // LAW-IN-KLEDG: the person liable for goods sold by a supplier not established in France, CGI art. 283, 1 until 2026, CIBS art. L215-5 and L215-4 from 2027.
  const cibs = cibsCustomerLiable(day, false)
  if (cibs) return { buyerLiable: cibs.liable, citation: 'CIBS art. L215-5 et CIBS art. L215-4' }
  const d = date(day)
  if (!textInForce(Cgi283, d)) return null
  const r = Cgi283.redevable({ dateAppreciationIn: d, operationIn: Cgi283.Operation.LivraisonDeBiens(UNIT), fournisseurEtabliEnFranceIn: false, destinataireAssujettiIn: true, destinataireIdentifieEnFranceIn: true, destinataireEtabliEnFranceIn: true })
  if (!r.enVigueur) return null
  return { buyerLiable: r.destinataireRedevable, citation: 'CGI art. 283, 1' }
}

/** The article that makes the buyer liable, in force on a day; null when Kledg holds none for that day. */
export function reverseChargeCitation(kind: ReverseChargeKind, day: string): string | null {
  if (kind === 'FOREIGN_SERVICES') return vatCitation('customerLiable', day)
  if (kind === 'NON_ESTABLISHED_SUPPLIER') {
    const rule = nonEstablishedSupplierRule(day)
    return rule?.buyerLiable ? rule.citation : null
  }
  if (kind === 'INTRA_EU_ACQUISITION') {
    // CGI art. 283, 2 bis; none on a day the law holds no rule for (its CIBS article is not in @kledg/law)
    return article283Customer(day, { op: Cgi283.Operation.AcquisitionIntracommunautaire(UNIT), paragraph: '2 bis' }, false)?.replace(', art.', ' art.') ?? null
  }
  return domesticReverseChargeCitation(day)
}

/**
 * Day the VAT of an intra-Community acquisition is due, and the 15th of the
 * month after the supply (CGI art. 269, 2, d; CIBS art. L214-3 from 2027), by
 * the text in force on the day of the supply; null on a day the law holds
 * no rule for.
 */
function intraEuDue(input: { supplyDay: string; invoiceDay?: string | null; depositInvoice?: boolean }): { dueDate: string; fifteenthOfNextMonth: string } | null {
  // LAW-IN-KLEDG: the VAT of an intra-Community acquisition due, CGI art. 269, 2, d until 2026, CIBS art. L214-3 from 2027.
  const supply = date(input.supplyDay)
  const invoiced = input.invoiceDay != null
  const invoice = invoiced ? date(input.invoiceDay as string) : supply
  const deposit = input.depositInvoice ?? false
  if (textInForce(CibsL2143, supply)) {
    const r = CibsL2143.exigibiliteIntraEuropeenne({ dateAppreciationIn: supply, dateFaitGenerateurIn: supply, toutFactureIn: invoiced && !deposit, dateFactureIn: invoice, transfertIn: false })
    return { dueDate: isoDate(r.dateExigibilite), fifteenthOfNextMonth: isoDate(r.quinzeDuMoisSuivant) }
  }
  if (!textInForce(Cgi269, supply)) return null
  const r = Cgi269.exigibiliteIntracommunautaire({ dateAppreciationIn: supply, dateFaitGenerateurIn: supply, factureDelivreeIn: invoiced, dateFactureIn: invoice, factureAcompteIn: deposit })
  return { dueDate: isoDate(r.dateExigibilite), fifteenthOfNextMonth: isoDate(r.quinzeDuMoisSuivant) }
}

/**
 * Day the VAT of an intra-Community acquisition is due: the 15th of the month after the delivery, or the day of
 * the invoice when it is earlier and the invoice is not a deposit invoice
 * (CGI art. 269, 2, d; CIBS art. L214-3 from 2027-01-01). Null on a day the
 * law holds no rule for: the VAT then stays in the entry of the invoice.
 */
export function intraEuAcquisitionVatDueDay(input: { supplyDay: string; invoiceDay?: string | null; depositInvoice?: boolean }): string | null {
  return intraEuDue(input)?.dueDate ?? null
}

/**
 * The day of the month after the delivery on which the VAT of an
 * intra-Community acquisition is due when no earlier invoice comes
 * (the 15th, CGI art. 269, 2, d; CIBS art.
 * L214-3), read for a delivery on `day`; null when the law gives none.
 */
export function intraEuDueDayOfMonth(day: string): number | null {
  const rule = intraEuDue({ supplyDay: day })
  return rule ? Number(rule.fifteenthOfNextMonth.slice(8, 10)) : null
}

/** VAT the company self-assesses on a reverse charged purchase. */
export function reverseChargeVatCents(totalExclTaxCents: number, rateBp: number): number {
  return vatOnBaseCents(totalExclTaxCents, rateBp)
}

/**
 * Whether the VAT of an operation is due on its supply on `day`: CGI art.
 * 269, 2 until 2026; from 2027 the CIBS article given (L214-2 for goods,
 * L214-7 for services whose customer owes the VAT), which makes it due on
 * the supply. False on a day the law holds no rule for.
 */
function dueOnSupply(day: string, operation: Cgi269.Operation, cibs: typeof CibsL2142 | typeof CibsL2147): boolean {
  // LAW-IN-KLEDG: the moment the VAT is due, CGI art. 269, 2 until 2026, CIBS art. L214-2 and L214-7 from 2027.
  const d = date(day)
  if (textInForce(cibs, d)) return true
  if (!textInForce(Cgi269, d)) return false
  return Cgi269.exigibilite({ dateAppreciationIn: d, operationIn: operation, optionDebitsIn: false }).moment.tag === 'FaitGenerateur'
}

/**
 * Day the VAT of a reverse charged purchase is due, when the day of the
 * delivery or of the service is known (Invoice.deliveryDate): an
 * intra-Community acquisition on intraEuAcquisitionVatDueDay, goods bought
 * from a taxable person not established in France on their delivery, a
 * service of a supplier not established in France on the day it is performed (CGI
 * art. 269, 2, b bis: "lors du fait générateur, ou lors de l'encaissement
 * des acomptes"; CIBS art. L214-7 from 2027-01-01). Null: the day is not
 * known, or the purchase is a French reverse charge (its VAT follows the
 * rule of the operation, goods or services, which Kledg leaves on the
 * invoice).
 */
export function selfAssessedVatDueDay(input: { kind: ReverseChargeKind; invoiceDay: string; supplyDay: string | null | undefined }): string | null {
  if (!input.supplyDay) return null
  if (input.kind === 'INTRA_EU_ACQUISITION') return intraEuAcquisitionVatDueDay({ supplyDay: input.supplyDay, invoiceDay: input.invoiceDay })
  if (input.kind === 'FOREIGN_SERVICES') {
    // Due when the service is performed (CGI art. 269, 2, b bis; CIBS art. L214-7)
    return dueOnSupply(input.supplyDay, Cgi269.Operation.PrestationDueParLePreneur(UNIT), CibsL2147) ? input.supplyDay : null
  }
  if (input.kind === 'NON_ESTABLISHED_SUPPLIER') {
    // Goods: due on the delivery (CGI art. 269, 2, a; CIBS art. L214-2)
    return dueOnSupply(input.supplyDay, Cgi269.Operation.LivraisonDeBiens(UNIT), CibsL2142) ? input.supplyDay : null
  }
  return null
}

/**
 * The due day when it falls in an earlier month than the day the purchase
 * is booked: its VAT then goes to an entry of its own dated on that day,
 * so the VAT return of that period reads it. Null: the booking day is in
 * the month the VAT is due (or before it: an invoice or a payment that
 * comes first), and the VAT stays in the entry of the purchase.
 */
export function earlierVatDueDay(dueDay: string | null, bookingDay: string): string | null {
  return dueDay !== null && dueDay.slice(0, 7) < bookingDay.slice(0, 7) ? dueDay : null
}

/**
 * What the invoice page says of a reverse charged purchase: the VAT booked,
 * when it is due, and where it goes on the return. With `supplyDay` (the
 * delivery or the service) the note gives the day the VAT is due instead of
 * the rule; `separateEntry` tells whether Kledg booked it on that day (a
 * posted invoice), null before the invoice is posted.
 */
export function reverseChargeNote(input: { kind: ReverseChargeKind; rateBp: number; totalExclTaxCents: number; day: string; supplyDay?: string | null; separateEntry?: boolean | null }): string {
  const { kind, day } = input
  const citation = reverseChargeCitation(kind, day)
  const vat = formatCentsFr(reverseChargeVatCents(input.totalExclTaxCents, input.rateBp))
  const dueDay = selfAssessedVatDueDay({ kind, invoiceDay: day, supplyDay: input.supplyDay })
  const earlier = earlierVatDueDay(dueDay, day)
  const dueCitation = vatCitation(kind === 'INTRA_EU_ACQUISITION' ? 'intraEuAcquisitionDue' : 'reverseChargedServiceDue', dueDay ?? day)
  if (dueDay !== null && earlier !== null) {
    const what = kind === 'INTRA_EU_ACQUISITION' ? `livraison du ${formatIsoDateFr(input.supplyDay as string)}` : `prestation réalisée le ${formatIsoDateFr(input.supplyDay as string)}`
    const head = `TVA autoliquidée${citation ? ` (${citation})` : ''} : ${vat} à ${formatVatRate(input.rateBp)}, exigible le ${formatIsoDateFr(earlier)} (${what}, ${dueCitation}).`
    if (input.separateEntry === false) {
      return `${head} Kledg n’a pas pu la comptabiliser à cette date (exercice clôturé ou absent, ou période clôturée) : elle est dans l’écriture de la facture, due ${selfAssessedDueAccountText(kind)} et déduite. Déclarez-la sur la période du ${formatIsoDateFr(earlier)} par une déclaration rectificative.`
    }
    return `${head} Kledg la comptabilise à cette date, dans une écriture distincte de celle de la facture (due ${selfAssessedDueAccountText(kind)} et déduite), pour qu’elle figure sur la déclaration de TVA de cette période. Si cette déclaration est déjà déposée, corrigez-la.`
  }
  const head = `TVA autoliquidée${citation ? ` (${citation})` : ''} : ${vat} à ${formatVatRate(input.rateBp)}, due ${selfAssessedDueAccountText(kind)} et déduite dans la même écriture, à la date de la facture.`
  if (dueDay !== null) {
    return `${head} Cette TVA est exigible le ${formatIsoDateFr(dueDay)} (${dueCitation}) : la date de la facture tombe dans la bonne période.`
  }
  if (kind === 'INTRA_EU_ACQUISITION') {
    const dayOfMonth = intraEuDueDayOfMonth(day)
    if (dayOfMonth === null) return `${head} Kledg ne connaît pas la règle d’exigibilité de cette TVA à cette date\u00a0: vérifiez sa période de déclaration.`
    return `${head} Cette TVA est exigible le ${dayOfMonth} du mois qui suit la livraison, ou à la date de la facture si elle est antérieure (${vatCitation('intraEuAcquisitionDue', day)}) : la date de la facture tombe dans le bon mois pour une livraison faite depuis le début du mois précédent. Pour une livraison plus ancienne, indiquez la date de livraison sur la facture : Kledg comptabilise alors la TVA à la date où elle était exigible.`
  }
  if (kind === 'NON_ESTABLISHED_SUPPLIER') {
    const rule = nonEstablishedSupplierRule(day)
    const liable = rule === null ? ' Kledg ne connaît pas la règle du redevable à cette date\u00a0: vérifiez-la.' : rule.buyerLiable ? '' : ' Selon la règle en vigueur à cette date, l’acheteur n’est pas redevable de cette TVA\u00a0: vérifiez l’autoliquidation.'
    return `${head} Cette TVA est exigible à la livraison du bien\u00a0: si elle a eu lieu sur une période antérieure, indiquez sa date sur la facture, Kledg comptabilise alors la TVA à cette date. Sur la déclaration de TVA, la base de cet achat est en ligne B4 de la CA3 (ligne AB de la CA12).${liable}`
  }
  if (kind === 'FOREIGN_SERVICES') {
    return `${head} Cette TVA est exigible à la réalisation de la prestation, ou au versement d’un acompte (${vatCitation('reverseChargedServiceDue', day)}) : si la prestation a été réalisée sur une période antérieure, indiquez sa date de réalisation sur la facture, Kledg comptabilise alors la TVA à cette date.`
  }
  return `${head} Sur la déclaration de TVA, la base de cet achat est en ligne A2 « Autres opérations imposables » de la CA3 (TVA due ${selfAssessedDueAccountText(kind)}).`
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

/**
 * Whether a customer established in another member state owes the VAT of a
 * service billed to it under the general rule (the invoice then bears
 * "Autoliquidation", and the service goes on the déclaration européenne de
 * services): the customer counts as a taxable person for the place of the
 * service when it holds a VAT number, as a taxable person or a non-taxable
 * legal person identified for VAT (CGI art. 259-0, `preneurAssujetti` of
 * @kledg/law; Kledg holds the VAT
 * number, not whether the customer acts as a taxable person, so it asks the
 * law with the narrower fact), and the service is then located at its seat,
 * outside France (CGI art. 259, 1°; CIBS art. L211-92 from 2027). Kledg does not hold the
 * exceptions of 259 A to 259 D. False for a customer without a VAT number of
 * another member state; null when the law holds no place rule for `day`.
 */
export function euCustomerOwesServiceVat(customer: { vatNumber?: string | null; country?: string | null }, day: string): boolean | null {
  if (!customer.vatNumber?.trim() || !supplierInOtherMemberState({ vatNumber: customer.vatNumber })) return false
  const d = date(day)
  // LAW-MISSING: the customer treated as taxable from 2027-01-01, CIBS art. L211-72 to L211-74 (@kledg/law holds CGI art. 259-0 until 2026): Kledg keeps reading a VAT number of another member state as a taxable customer
  const customerTaxable = textInForce(Cgi2590, d) ? Cgi2590.preneurAssujetti({ dateAppreciationIn: d, preneurIn: Cgi2590.Preneur.PersonneMoraleNonAssujettie(UNIT), identifieIn: true }).considereCommeAssujetti : true
  // LAW-IN-KLEDG: the place of a service to a taxable customer, CGI art. 259, 1° until 2026, CIBS art. L211-92 with L211-31 from 2027.
  if (customerTaxable && textInForce(CibsL21192, d)) {
    const I = CibsL21131.Implantation
    return !CibsL21192.lieuPrestation({ dateAppreciationIn: d, siegeIn: I.HorsDuTerritoireDeTaxation(UNIT), etablissementStableIn: I.Aucune(UNIT), residenceSurLeTerritoireIn: false }).situeSurLeTerritoireDeTaxation
  }
  if (!textInForce(Cgi259, d)) return null
  const I = Cgi259.Implantation
  return !Cgi259.lieuPrestation({ dateAppreciationIn: d, preneurAssujettiIn: customerTaxable, siegeIn: I.HorsDeFrance(UNIT), etablissementStableIn: I.Aucune(UNIT), domicileEnFranceIn: false }).situeEnFrance
}
