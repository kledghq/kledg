/**
 * The rules of EN 16931-1 that can be checked on an OutboundInvoice without
 * the official Schematron, plus the checks of the French reform. Pure.
 *
 * EN 16931 rules (their identifiers are the norm's): the mandatory terms
 * (BR-01 to BR-11, BR-16, BR-21 to BR-27), the totals (BR-CO-10, BR-CO-13
 * to BR-CO-16), the VAT (BR-CO-04, BR-CO-17, BR-CO-18, BR-CO-25, BR-CO-26)
 * and the rules of each category used (BR-S-*, BR-E-*, BR-AE-*, BR-IC-*,
 * BR-G-*, BR-O-*). The checks of the reform carry an identifier of their
 * own (FR-*): the SIREN of the seller and of a French business customer
 * (CGI ann. II art. 242 nonies A, I, 1°), the cadre de facturation (8° bis),
 * the payment mentions to a professional (C. com. L441-9, I, which
 * Ccom_l441_9.mentionsDeReglement of @kledg/law gives), the reference of
 * the invoice a credit note corrects.
 *
 * What is not checked: the code lists in full (only the codes Kledg
 * writes), the XML schema itself (the writers follow it, and the documents
 * read back through lib/invoices/e-invoice, tested), the annuaire (whether
 * the customer's platform is known: the plateforme agréée checks it).
 */

import * as Ccom_l441_9 from '@kledg/law/Ccom_l441_9'
import { date } from '@kledg/law/valeurs'
import { heldScope } from '@/lib/law/held'
import type { OutboundInvoice, OutboundVat, VatCategory } from './document'

export interface ValidationIssue {
  rule: string
  severity: 'error' | 'warning'
  /** In French, what to fix. */
  message: string
}

const SIREN = /^\d{9}$/
const COUNTRY = /^[A-Z]{2}$/

/** VAT of a base at a rate, rounded half away from zero to the cent (BR-CO-17, the rule of lib/invoices/amounts.ts). */
function vatOf(baseCents: number, rateBp: number): number {
  const exact = baseCents * rateBp
  const sign = exact < 0 ? -1 : 1
  return sign * Math.round(Math.abs(exact) / 10_000)
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** The payment mentions an invoice to a professional bears on its issue day (C. com. L441-9, I, Ccom_l441_9.mentionsDeReglement of @kledg/law). */
function paymentMentions(issueDate: string) {
  return heldScope(Ccom_l441_9, 'l’article L. 441-9 du Code de commerce', issueDate, () => Ccom_l441_9.mentionsDeReglement({ dateAppreciationIn: date(issueDate), activiteProfessionnelleIn: true, bonDeCommandeEtabliIn: false, personneMoraleIn: true, reiterationIn: false }))
}

export function validateOutbound(doc: OutboundInvoice): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const error = (rule: string, message: string) => issues.push({ rule, severity: 'error', message })
  const warning = (rule: string, message: string) => issues.push({ rule, severity: 'warning', message })

  if (!doc.specificationId) error('BR-01', 'Identifiant de spécification (BT-24) absent.')
  if (!doc.number.trim()) error('BR-02', 'La facture n’a pas de numéro : comptabilisez-la pour lui donner son numéro.')
  if (!ISO_DATE.test(doc.issueDate)) error('BR-03', 'Date de facture absente.')
  if (!['380', '381', '386'].includes(doc.typeCode)) error('BR-04', 'Type de facture inconnu.')
  if (doc.currency !== 'EUR') error('BR-05', 'Kledg émet les factures en euros.')
  if (!doc.seller.name.trim()) error('BR-06', 'Nom de la société absent.')
  if (!doc.buyer.name.trim()) error('BR-07', 'Nom du client absent.')
  if (!doc.seller.address) error('BR-08', 'Adresse de la société absente : renseignez-la dans les paramètres de la société.')
  else if (!COUNTRY.test(doc.seller.address.country)) error('BR-09', 'Pays de la société absent ou invalide.')
  if (!doc.buyer.address) error('BR-10', 'Adresse du client absente : renseignez-la sur sa fiche.')
  else if (!COUNTRY.test(doc.buyer.address.country)) error('BR-11', 'Pays du client absent ou invalide.')
  if (doc.lines.length === 0) error('BR-16', 'La facture n’a aucune ligne.')

  for (const line of doc.lines) {
    const at = `Ligne ${line.id}`
    if (!line.name.trim()) error('BR-25', `${at} : désignation absente.`)
    if (line.quantityThousandths <= 0) error('BR-22', `${at} : quantité absente.`)
    if (line.unitPriceCents < 0) error('BR-27', `${at} : prix unitaire négatif.`)
    if (line.category === 'S' && line.rateBp <= 0) error('BR-S-05', `${at} : une ligne taxée porte un taux supérieur à zéro.`)
    if (line.category !== 'S' && line.rateBp !== 0) error('BR-E-05', `${at} : une ligne exonérée ou hors champ porte un taux de 0 %.`)
  }

  const t = doc.totals
  if (t.lineTotalCents !== sum(doc.lines.map((l) => l.netCents))) error('BR-CO-10', 'Le total des lignes ne correspond pas à la somme des montants des lignes.')
  if (doc.vat.length === 0) error('BR-CO-18', 'La facture n’a pas de détail de TVA par taux.')
  if (t.taxBasisCents !== sum(doc.vat.map((v) => v.baseCents))) error('BR-CO-13', 'Le total hors taxe ne correspond pas à la somme des bases par taux.')
  if (t.taxCents !== sum(doc.vat.map((v) => v.vatCents))) error('BR-CO-14', 'Le total de TVA ne correspond pas au détail par taux.')
  if (t.grandTotalCents !== t.taxBasisCents + t.taxCents) error('BR-CO-15', 'Le total TTC ne correspond pas au total hors taxe plus la TVA.')
  if (t.dueCents !== t.grandTotalCents - t.prepaidCents) error('BR-CO-16', 'Le montant à payer ne correspond pas au total TTC moins les acomptes.')
  if (t.dueCents > 0 && !doc.dueDate && !doc.paymentTerms) error('BR-CO-25', 'Une facture à payer porte une date d’échéance ou des conditions de paiement.')
  if (!doc.seller.vatNumber && !doc.seller.siren && !doc.seller.siret) error('BR-CO-26', 'La société n’a ni SIREN ni numéro de TVA.')

  const categories = new Set<VatCategory>(doc.lines.map((l) => l.category))
  for (const category of categories) {
    if (!doc.vat.some((v) => v.category === category)) error('BR-CO-04', `Aucun détail de TVA pour la catégorie ${category} des lignes.`)
  }
  for (const v of doc.vat) checkBreakdown(doc, v, error)

  // The reform (CGI ann. II art. 242 nonies A, I)
  if (!doc.seller.siren || !SIREN.test(doc.seller.siren)) error('FR-SIREN-VENDEUR', 'Le SIREN de la société (1°) est requis sur une facture électronique.')
  const frenchBusiness = doc.buyer.address?.country === 'FR' && (doc.buyer.siren !== null || doc.buyer.vatNumber?.startsWith('FR'))
  if (frenchBusiness && !doc.buyer.siren) error('FR-SIREN-CLIENT', 'Le SIREN du client (1°) est requis : renseignez-le sur sa fiche.')
  if (!/^[BSM][1-9]$/.test(doc.billingFramework)) error('FR-CADRE', 'La nature des opérations (8° bis, cadre de facturation BT-23) est absente.')
  const professional = doc.buyer.siren !== null || doc.buyer.vatNumber !== null
  if (professional && t.dueCents > 0 && ISO_DATE.test(doc.issueDate)) {
    const mentions = paymentMentions(doc.issueDate)
    for (const [subject, what, due] of [
      ['PMT', 'l’indemnité forfaitaire pour frais de recouvrement', mentions.indemniteForfaitaire],
      ['PMD', 'les pénalités de retard', mentions.tauxDesPenalites],
      ['AAB', 'les conditions d’escompte', mentions.conditionsDEscompte],
    ] as const) {
      if (due && !doc.notes.some((n) => n.subject === subject)) error(`FR-MENTION-${subject}`, `La facture à un professionnel mentionne ${what} (C. com. art. L441-9).`)
    }
  }
  if (doc.typeCode === '381' && !doc.precedingInvoice) warning('FR-AVOIR', 'Un avoir mentionne la facture qu’il rectifie (BT-25) : rattachez-le à sa facture.')
  if (doc.debitsOption && doc.lines.some((l) => l.nature === 'SERVICES') && !doc.notes.some((n) => n.subject === 'TXD')) {
    error('FR-DEBITS', 'La mention de l’option pour le paiement de la taxe d’après les débits (11° bis) est absente.')
  }
  return issues
}

function checkBreakdown(doc: OutboundInvoice, v: OutboundVat, error: (rule: string, message: string) => void) {
  const lines = doc.lines.filter((l) => l.category === v.category && l.rateBp === v.rateBp)
  const base = sum(lines.map((l) => l.netCents))
  const rate = `${v.category} ${v.rateBp / 100} %`
  if (v.vatCents !== vatOf(v.baseCents, v.rateBp)) error('BR-CO-17', `TVA du taux ${rate} : elle ne vaut pas la base multipliée par le taux, arrondie au centime.`)
  if (v.baseCents !== base) error(`BR-${v.category}-08`, `Base du taux ${rate} : elle ne correspond pas à la somme des lignes de ce taux.`)
  const sellerVat = !!doc.seller.vatNumber
  const buyerVat = !!doc.buyer.vatNumber
  switch (v.category) {
    case 'S':
      if (!sellerVat) error('BR-S-02', 'Une facture taxée porte le numéro de TVA de la société.')
      break
    case 'E':
      if (!v.exemptionReason) error('BR-E-10', 'Une ligne exonérée cite le texte de l’exonération (12°) : renseignez la mention d’exonération.')
      if (v.vatCents !== 0) error('BR-E-09', 'Une opération exonérée ne porte pas de TVA.')
      break
    case 'AE':
      if (!sellerVat || !buyerVat) error('BR-AE-02', 'Une facture en autoliquidation porte les numéros de TVA de la société et du client (4°).')
      if (!v.exemptionReason) error('BR-AE-10', 'La mention « Autoliquidation » (13°) est absente.')
      break
    case 'K':
      if (!sellerVat || !buyerVat) error('BR-IC-02', 'Une livraison intracommunautaire porte les numéros de TVA du vendeur et de l’acquéreur (3°).')
      if (!doc.deliveryDate) error('BR-IC-11', 'Une livraison intracommunautaire porte sa date de livraison.')
      if (!v.exemptionReason) error('BR-IC-10', 'La mention de l’exonération de la livraison intracommunautaire est absente.')
      break
    case 'G':
      if (!sellerVat) error('BR-G-02', 'Une exportation porte le numéro de TVA de la société.')
      if (!v.exemptionReason) error('BR-G-10', 'La mention de l’exonération à l’exportation est absente.')
      break
    case 'O':
      if (doc.seller.vatNumber && v.vatCents !== 0) error('BR-O-09', 'Une opération hors champ ne porte pas de TVA.')
      if (!v.exemptionReason) error('BR-O-10', 'La mention de l’opération hors du champ de la TVA française est absente.')
      break
  }
}

/** The errors only (a document with one is not issued). */
export const blockingIssues = (issues: ValidationIssue[]) => issues.filter((i) => i.severity === 'error')
