/**
 * Rules of the obligation of vigilance (lib/vigilance/rules.ts; C. trav.
 * R8222-1: at least 5 000 € HT; D8222-5: at the conclusion then every six
 * months): the state of each document and of each supplier, and the day the
 * next document is due.
 */

import { describe, expect, it } from 'vitest'
import { documentStatus, supplierVigilance, type SupplierFacts } from '../rules'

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
