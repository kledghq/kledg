/**
 * The rules of the obligation of vigilance (C. trav. L8222-1, R8222-1,
 * D8222-5; CSS L243-15) that @kledg/law does not give yet (0.15.0), each
 * behind a function shaped like the law function expected from
 * kledghq/law, with a LAW-MISSING note. Pure and client-safe.
 */

import type { LawSource } from '@kledg/law'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const source = (label: string, id: string): LawSource => ({ label, url: `${LEGIFRANCE}${id}` })

export const TRAVAIL_L8222_1 = source('Code du travail, art. L8222-1', 'LEGIARTI000024197683')
export const TRAVAIL_R8222_1 = source('Code du travail, art. R8222-1', 'LEGIARTI000030422273')
export const TRAVAIL_D8222_5 = source('Code du travail, art. D8222-5', 'LEGIARTI000046078939')
export const TRAVAIL_L8222_2 = source('Code du travail, art. L8222-2 (solidarité financière)', 'LEGIARTI000054335516')
export const CSS_L243_15 = source('Code de la sécurité sociale, art. L243-15', 'LEGIARTI000044627403')

/** The documents a supplier hands over: the URSSAF attestation (1°), the proof of registration (2°). */
export const VIGILANCE_DOCUMENT_KINDS = ['urssaf', 'registration'] as const
export type VigilanceDocumentKind = (typeof VIGILANCE_DOCUMENT_KINDS)[number]

export const VIGILANCE_DOCUMENT_LABELS: Record<VigilanceDocumentKind, string> = {
  urssaf: 'Attestation de vigilance URSSAF',
  registration: 'Extrait Kbis ou preuve d’immatriculation',
}

/** The checks are due for an operation of at least this amount, excluding taxes (C. trav. R8222-1). */
// LAW-MISSING: the amount of the obligation of vigilance (C. trav. R8222-1, 5 000 € HT; not in @kledg/law): provisional 500 000 cents, at least equal
export function vigilanceThreshold(input: { asOf: string }): { thresholdCents: number; sources: LawSource[] } {
  void input.asOf
  return { thresholdCents: 500_000, sources: [TRAVAIL_R8222_1, TRAVAIL_L8222_1] }
}

/**
 * At the conclusion and every six months until the end of the contract,
 * each document (D8222-5); the URSSAF attestation must also be less than
 * six months old when handed over. Kledg holds a document valid six months
 * from the day it was issued.
 */
// LAW-MISSING: the six months of the vigilance documents (C. trav. D8222-5; not in @kledg/law): provisional 6 months from the day of issue
export function vigilanceValidity(): { months: number; sources: LawSource[] } {
  return { months: 6, sources: [TRAVAIL_D8222_5, CSS_L243_15] }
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
