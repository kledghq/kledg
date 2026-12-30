/**
 * Rules of the obligation of vigilance (lib/vigilance/rules.ts; C. trav.
 * R8222-1: at least 5 000 € HT; D8222-5: at the conclusion then every six
 * months): the state of each document and of each supplier, and the day the
 * next document is due.
 */

import { describe, expect, it } from 'vitest'
import { documentEndOf, documentStatus, reachesVigilanceThreshold, requiredKinds, supplierVigilance, vigilanceSummaryFigures, type SupplierFacts } from '../rules'

const facts = (over: Partial<SupplierFacts> = {}): SupplierFacts => ({ billedCents: 600_000, firstBilledOn: '2026-03-10', lastBilledOn: '2026-11-20', notConcerned: false, registrationNotRequired: false, documents: [], ...over })

describe('documentStatus', () => {
  it('holds a document six months from its day of issue', () => {
    expect(documentStatus('urssaf', ['2026-06-15'], '2026-12-14')).toEqual({ kind: 'urssaf', state: 'expiring', issuedOn: '2026-06-15', validUntil: '2026-12-14' })
    expect(documentStatus('urssaf', ['2026-11-01'], '2026-12-14').state).toBe('valid')
    expect(documentStatus('urssaf', ['2026-06-15'], '2026-12-15').state).toBe('expired')
  })

  it('reads the latest document, and warns thirty days before the end', () => {
    expect(documentStatus('registration', ['2026-01-10', '2026-07-01'], '2026-12-14')).toMatchObject({ state: 'expiring', issuedOn: '2026-07-01', validUntil: '2026-12-31' })
    expect(documentStatus('urssaf', [], '2026-12-14')).toEqual({ kind: 'urssaf', state: 'missing', issuedOn: null, validUntil: null })
  })
})

describe('the law of @kledg/law (Travail_l8222_1.verifications, Travail_r8222_1.seuilVerifications, Travail_d8222_5.documentsARemettre, Travail_d8222_5.prochaineRemise, Travail_d8222_5.attestationAJour)', () => {
  it('reads the threshold "au moins égal" of R8222-1 and the six months of D8222-5', () => {
    expect(reachesVigilanceThreshold('2026-12-14', 500_000)).toBe(true)
    expect(reachesVigilanceThreshold('2026-12-14', 499_999)).toBe(false)
    expect(vigilanceSummaryFigures('2026-12-14')).toMatchObject({ thresholdCents: 500_000, renewalMonths: 6, certificateMaxAgeMonths: 6 })
    expect(vigilanceSummaryFigures('2026-12-14').sources.map((s) => s.label).join(' ')).toMatch(/R8222-1.*D8222-5/)
  })

  it('asks the proof of registration only of a supplier that must be registered', () => {
    expect(requiredKinds('2026-12-14', true)).toEqual(['urssaf', 'registration'])
    expect(requiredKinds('2026-12-14', false)).toEqual(['urssaf'])
  })

  it('ends a document at the next handover, the last day of the month when the day is missing', () => {
    expect(documentEndOf('registration', '2026-08-31', '2026-12-14')).toBe('2027-02-28')
    expect(documentEndOf('urssaf', '2026-08-31', '2026-12-14')).toBe('2027-02-28')
    expect(documentStatus('registration', ['2026-08-31'], '2026-12-14')).toMatchObject({ state: 'valid', validUntil: '2027-02-27' })
  })

  it('holds a document from before the texts held (2012) as expired', () => {
    expect(documentStatus('urssaf', ['2010-03-01'], '2026-12-14')).toMatchObject({ state: 'expired', validUntil: null })
  })
})

describe('supplierVigilance', () => {
  const today = '2026-12-14'

  it('flags a supplier at 5 000 € HT with no document, due since its first invoice', () => {
    expect(supplierVigilance(facts({ billedCents: 500_000 }), today)).toMatchObject({ state: 'missing', reachesThreshold: true, dueOn: '2026-03-10' })
  })

  it('asks nothing under the threshold, of a supplier not concerned, or after six months without invoice', () => {
    expect(supplierVigilance(facts({ billedCents: 499_999 }), today).state).toBe('under-threshold')
    expect(supplierVigilance(facts({ notConcerned: true }), today)).toMatchObject({ state: 'not-concerned', dueOn: null })
    expect(supplierVigilance(facts({ lastBilledOn: '2026-06-01' }), today)).toMatchObject({ state: 'ended', dueOn: null })
  })

  it('is ok with both documents valid, the next due at the end of the earliest', () => {
    const result = supplierVigilance(facts({ documents: [{ kind: 'urssaf', issuedOn: '2026-10-01' }, { kind: 'registration', issuedOn: '2026-09-01' }] }), today)
    expect(result).toMatchObject({ state: 'ok', dueOn: '2027-03-01' })
  })

  it('needs only the URSSAF attestation when registration is not required', () => {
    const result = supplierVigilance(facts({ registrationNotRequired: true, documents: [{ kind: 'urssaf', issuedOn: '2026-05-01' }] }), today)
    expect(result.documents).toHaveLength(1)
    expect(result).toMatchObject({ state: 'expired', dueOn: '2026-11-01' })
  })
})
