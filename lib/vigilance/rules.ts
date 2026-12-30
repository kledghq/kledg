/**
 * Rules of the obligation of vigilance (C. trav. L8222-1, R8222-1,
 * D8222-5; docs/vigilance.md) on plain values: whether a supplier reaches
 * the threshold (Travail_l8222_1.verifications and Travail_r8222_1 of
 * @kledg/law), which documents it hands over (Travail_d8222_5.documentsARemettre),
 * the state of each and the day the next one is due (attestationAJour,
 * prochaineRemise of Travail_d8222_5). Pure and
 * client-safe.
 *
 * Kledg records the day a document was issued, not the day it was handed
 * over: the handover is taken on the day of issue, never later than the
 * real one, so the next handover is never asked too late.
 */

import * as Travail_d8222_5 from '@kledg/law/Travail_d8222_5'
import * as Travail_l8222_1 from '@kledg/law/Travail_l8222_1'
import * as Travail_r8222_1 from '@kledg/law/Travail_r8222_1'
import { cents, date, isoDate, money, textInForce } from '@kledg/law/valeurs'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { addIsoDays, addIsoMonths } from '@/lib/utils/date'
import { VIGILANCE_WINDOW, type VigilanceDocumentKind } from './law-missing'

/** Days before the end of validity from which a document shows as expiring. */
export const EXPIRING_DAYS = 30

export type DocumentState = 'missing' | 'expired' | 'expiring' | 'valid'

export interface DocumentStatus {
  kind: VigilanceDocumentKind
  state: DocumentState
  /** Day the latest document was issued; null when none. */
  issuedOn: string | null
  /** Last day the latest document covers; null when none. */
  validUntil: string | null
}

/**
 * First day the document issued on `issuedOn` no longer covers: the next
 * handover (D8222-5, every six months) and, for the URSSAF attestation, the
 * first day it is no longer "de moins de six mois" (D8222-5, 1°),
 * whichever comes first. Null when the law holds no version on that day
 * (before 2012): the document is too old to count.
 */
export function documentEndOf(kind: VigilanceDocumentKind, issuedOn: string, today: string): string | null {
  if (!textInForce(Travail_d8222_5, issuedOn)) return null
  const next = isoDate(Travail_d8222_5.prochaineRemise({ dateDerniereRemiseIn: date(issuedOn) }).dateProchaineRemise)
  if (kind !== 'urssaf') return next
  if (!textInForce(Travail_d8222_5, today)) return null
  const expiresOn = isoDate(Travail_d8222_5.attestationAJour({ dateRemiseIn: date(today), dateAttestationIn: date(issuedOn) }).finDeValidite)
  return expiresOn < next ? expiresOn : next
}

/** The state of the latest document of a kind on `today` (D8222-5). */
export function documentStatus(kind: VigilanceDocumentKind, issuedDays: string[], today: string): DocumentStatus {
  const issuedOn = [...issuedDays].sort().at(-1) ?? null
  if (!issuedOn) return { kind, state: 'missing', issuedOn: null, validUntil: null }
  const end = documentEndOf(kind, issuedOn, today)
  if (end === null) return { kind, state: 'expired', issuedOn, validUntil: null }
  const validUntil = addIsoDays(end, -1)
  const state: DocumentState = validUntil < today ? 'expired' : addIsoDays(today, EXPIRING_DAYS) > validUntil ? 'expiring' : 'valid'
  return { kind, state, issuedOn, validUntil }
}

/**
 * The documents a supplier established in France hands over on `today`
 * (D8222-5): the URSSAF attestation, and a proof of registration when it
 * must be registered. Both when the law holds no version (a safe default).
 */
export function requiredKinds(today: string, registrationRequired: boolean): VigilanceDocumentKind[] {
  if (!textInForce(Travail_d8222_5, today)) return registrationRequired ? ['urssaf', 'registration'] : ['urssaf']
  const law = Travail_d8222_5.documentsARemettre({ dateAppreciationIn: date(today), particulierD8222_4In: false, immatriculationObligatoireOuProfessionReglementeeIn: registrationRequired })
  return [...(law.attestationSecuriteSociale ? (['urssaf'] as const) : []), ...(law.justificatifImmatriculation ? (['registration'] as const) : [])]
}

/**
 * The checks of L8222-1 are due for an amount billed of `billedCents`
 * excluding VAT (R8222-1: "au moins égal" to the threshold). The twelve
 * months of invoices stand for the contract (VIGILANCE_WINDOW, Kledg's
 * approximation).
 */
export function reachesVigilanceThreshold(today: string, billedCents: number): boolean {
  if (!textInForce(Travail_l8222_1, today) || !textInForce(Travail_r8222_1, today)) return false
  return Travail_l8222_1.verifications({ dateAppreciationIn: date(today), montantContratIn: money(Math.max(billedCents, 0), 'billedCents'), particulierUsagePersonnelIn: false }).verificationsDues
}

export type SupplierState = 'not-concerned' | 'under-threshold' | 'ended' | 'missing' | 'expired' | 'expiring' | 'ok'

export interface SupplierFacts {
  /** Billed excluding VAT over the window (VIGILANCE_WINDOW). */
  billedCents: number
  firstBilledOn: string | null
  lastBilledOn: string | null
  notConcerned: boolean
  registrationNotRequired: boolean
  documents: Array<{ kind: VigilanceDocumentKind; issuedOn: string }>
}

export interface SupplierVigilanceResult {
  state: SupplierState
  reachesThreshold: boolean
  documents: DocumentStatus[]
  /** Day the next document is due: at once when one is missing (the first invoice of the window), else the end of the earliest validity. Null when nothing is asked. */
  dueOn: string | null
}

const RANK: Record<DocumentState, number> = { missing: 0, expired: 1, expiring: 2, valid: 3 }

export function supplierVigilance(facts: SupplierFacts, today: string): SupplierVigilanceResult {
  const reachesThreshold = reachesVigilanceThreshold(today, facts.billedCents)
  const kinds = requiredKinds(today, !facts.registrationNotRequired)
  const documents = kinds.map((kind) => documentStatus(kind, facts.documents.filter((d) => d.kind === kind).map((d) => d.issuedOn), today))
  if (facts.notConcerned) return { state: 'not-concerned', reachesThreshold, documents, dueOn: null }
  if (!reachesThreshold) return { state: 'under-threshold', reachesThreshold, documents, dueOn: null }
  const ended = facts.lastBilledOn !== null && addIsoMonths(facts.lastBilledOn, VIGILANCE_WINDOW.endedAfterMonths) < today
  if (ended) return { state: 'ended', reachesThreshold, documents, dueOn: null }
  const worst = documents.reduce((w, d) => (RANK[d.state] < RANK[w] ? d.state : w), 'valid' as DocumentState)
  const missing = documents.some((d) => d.state === 'missing' || d.validUntil === null)
  const earliest = documents.flatMap((d) => (d.validUntil ? [addIsoDays(d.validUntil, 1)] : [])).sort()[0] ?? null
  const dueOn = missing ? (facts.firstBilledOn ?? today) : earliest
  return { state: worst === 'valid' ? 'ok' : worst, reachesThreshold, documents, dueOn }
}

/**
 * The figures of the obligation on `today` for a summary: the threshold
 * (R8222-1), the months between two handovers and the age limit of the
 * URSSAF attestation (D8222-5), with the sources of the law. Throws when the
 * law holds no version on that day (it does from 2012).
 */
export function vigilanceSummaryFigures(today: string): { thresholdCents: number; renewalMonths: number; certificateMaxAgeMonths: number; sources: TextSource[] } {
  if (!textInForce(Travail_l8222_1, today) || !textInForce(Travail_r8222_1, today) || !textInForce(Travail_d8222_5, today)) throw new Error(`No version of C. trav. R8222-1 or D8222-5 held by @kledg/law on ${today}`)
  const threshold = Travail_r8222_1.seuilVerifications({ dateAppreciationIn: date(today), montantOperationIn: money(0) })
  const documents = Travail_d8222_5.documentsARemettre({ dateAppreciationIn: date(today), particulierD8222_4In: false, immatriculationObligatoireOuProfessionReglementeeIn: true })
  const months = (d: { years: number; months: number }) => d.years * 12 + d.months
  return {
    thresholdCents: cents(threshold.seuil),
    renewalMonths: months(documents.periodicite),
    certificateMaxAgeMonths: months(documents.ancienneteMaximaleAttestation),
    sources: textSources(today, [
      ['Code du travail, art. L8222-1', Travail_l8222_1],
      ['Code du travail, art. R8222-1', Travail_r8222_1],
      ['Code du travail, art. D8222-5', Travail_d8222_5],
    ]),
  }
}
