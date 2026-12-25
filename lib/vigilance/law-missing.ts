/**
 * What the obligation of vigilance (C. trav. L8222-1, R8222-1, D8222-5;
 * CSS L243-15) needs beyond @kledg/law: the threshold, the documents and
 * their six months come from the law (Travail_l8222_1.verifications, Travail_r8222_1.seuilVerifications, Travail_d8222_5.documentsARemettre,
 * Travail_d8222_5.prochaineRemise, Travail_d8222_5.attestationAJour, called in rules.ts);
 * here only the kinds Kledg records and its reading of a contract from the
 * invoices, which no text sets. Pure and client-safe.
 */

import type { TextSource } from '@/lib/law/text-source'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const source = (label: string, id: string): TextSource => ({ label, url: `${LEGIFRANCE}${id}` })

export const TRAVAIL_L8222_2 = source('Code du travail, art. L8222-2 (solidarité financière)', 'LEGIARTI000054335516')
export const CSS_L243_15 = source('Code de la sécurité sociale, art. L243-15', 'LEGIARTI000044627403')

/** The documents a supplier hands over: the URSSAF attestation (1°), the proof of registration (2°). */
export const VIGILANCE_DOCUMENT_KINDS = ['urssaf', 'registration'] as const
export type VigilanceDocumentKind = (typeof VIGILANCE_DOCUMENT_KINDS)[number]

export const VIGILANCE_DOCUMENT_LABELS: Record<VigilanceDocumentKind, string> = {
  urssaf: 'Attestation de vigilance URSSAF',
  registration: 'Extrait Kbis ou preuve d’immatriculation',
}

/**
 * The law counts the amount of a contract. The books know invoices, not
 * contracts: Kledg adds what a supplier billed, excluding VAT (class 6 and
 * 2 accounts of the entries on its 401 account), over the last twelve
 * months, and flags the supplier at the threshold: a series of orders under
 * one agreement is one contract. A supplier with no invoice for six months
 * is held as finished, no renewal is asked.
 */
// LAW-MISSING: the contract of R8222-1 approximated by twelve months of invoices excluding VAT, and the end of a contract by six months without invoice (no text): provisional, Kledg's reading
export const VIGILANCE_WINDOW = { months: 12, endedAfterMonths: 6 } as const
