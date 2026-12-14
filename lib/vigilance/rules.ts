/**
 * Rules of the obligation of vigilance (C. trav. L8222-1, R8222-1,
 * D8222-5; docs/vigilance.md) on plain values: whether a supplier reaches
 * the threshold, the state of each document it handed over and the day the
 * next one is due. Pure and client-safe.
 */

import { addIsoDays, addIsoMonths } from '@/lib/utils/date'
import { VIGILANCE_WINDOW, vigilanceThreshold, vigilanceValidity, type VigilanceDocumentKind } from './law-missing'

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

/** The state of the latest document of a kind on `today` (D8222-5: six months). */
export function documentStatus(kind: VigilanceDocumentKind, issuedDays: string[], today: string): DocumentStatus {
  const issuedOn = [...issuedDays].sort().at(-1) ?? null
  if (!issuedOn) return { kind, state: 'missing', issuedOn: null, validUntil: null }
  const validUntil = addIsoDays(addIsoMonths(issuedOn, vigilanceValidity().months), -1)
  const state: DocumentState = validUntil < today ? 'expired' : addIsoDays(today, EXPIRING_DAYS) > validUntil ? 'expiring' : 'valid'
  return { kind, state, issuedOn, validUntil }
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
  const thresholdCents = vigilanceThreshold({ asOf: today }).thresholdCents
  const reachesThreshold = facts.billedCents >= thresholdCents
  const kinds: VigilanceDocumentKind[] = facts.registrationNotRequired ? ['urssaf'] : ['urssaf', 'registration']
  const documents = kinds.map((kind) => documentStatus(kind, facts.documents.filter((d) => d.kind === kind).map((d) => d.issuedOn), today))
  if (facts.notConcerned) return { state: 'not-concerned', reachesThreshold, documents, dueOn: null }
  if (!reachesThreshold) return { state: 'under-threshold', reachesThreshold, documents, dueOn: null }
  const ended = facts.lastBilledOn !== null && addIsoMonths(facts.lastBilledOn, VIGILANCE_WINDOW.endedAfterMonths) < today
  if (ended) return { state: 'ended', reachesThreshold, documents, dueOn: null }
  const worst = documents.reduce((w, d) => (RANK[d.state] < RANK[w] ? d.state : w), 'valid' as DocumentState)
  const missing = documents.some((d) => d.state === 'missing')
  const earliest = documents.flatMap((d) => (d.validUntil ? [addIsoDays(d.validUntil, 1)] : [])).sort()[0] ?? null
  const dueOn = missing ? (facts.firstBilledOn ?? today) : earliest
  return { state: worst === 'valid' ? 'ok' : worst, reachesThreshold, documents, dueOn }
}
