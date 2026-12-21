/**
 * The état individuel IR-PME (lib/registers/sme-statement.ts). Sources:
 * CGI ann. III art. 46 AI bis, I, 1 (contents of the état, every condition
 * of the A and C said met or not; LEGIARTI000051762587) and CGI art. 199
 * terdecies-0 A, I, A, 1° (capital initial; increase of a company the
 * subscriber is not associé of; follow-on investment; LEGIARTI000053543691),
 * read in the LEGI extract of DILA on 2026-12-14. Fictitious figures.
 */

import { describe, expect, it } from 'vitest'
import { answeredConditions, prefilledConditions, smeStatementDocument, smeWarnings, subscriberPayments, type SmeStatementView } from '../sme-statement'

describe('payments of a subscriber', () => {
  it('splits a capital initial of 1 000 € paid half at the creation, then a call of 500 € paid', () => {
    const result = subscriberPayments({
      amountCents: 100_000,
      date: '2024-03-01',
      record: { startsOn: '2024-03-01', nominalCents: 100_000, paidAtSubscriptionCents: 50_000, calls: [{ amountCents: 50_000, paidOn: '2025-02-10' }] },
      share: { shares: 1_000, total: 1_000 },
    })
    expect(result).toEqual({ payments: [{ date: '2024-03-01', amountCents: 50_000 }, { date: '2025-02-10', amountCents: 50_000 }], unpaidCents: 0 })
  })

  it('shares the record by shares between two subscribers, the premium paid at once, a call not yet paid left to pay', () => {
    // Increase of 1 000 shares at 1 € plus 0,50 € of premium, a quarter of the nominal paid up; this subscriber takes 400
    const result = subscriberPayments({
      amountCents: 60_000,
      date: '2026-05-04',
      record: { startsOn: '2026-05-04', nominalCents: 100_000, paidAtSubscriptionCents: 25_000, calls: [{ amountCents: 25_000, paidOn: '2026-11-02' }, { amountCents: 50_000, paidOn: null }] },
      share: { shares: 400, total: 1_000 },
    })
    // 600 € less 40 % of the 750 € unpaid: 300 €; then 40 % of the call paid: 100 €; 200 € left
    expect(result).toEqual({ payments: [{ date: '2026-05-04', amountCents: 30_000 }, { date: '2026-11-02', amountCents: 10_000 }], unpaidCents: 20_000 })
  })

  it('pays the whole price on the day of the movement without a record of the cash capital', () => {
    expect(subscriberPayments({ amountCents: 150_000, date: '2026-06-15', record: null, share: { shares: 500, total: 500 } })).toEqual({ payments: [{ date: '2026-06-15', amountCents: 150_000 }], unpaidCents: 0 })
    expect(subscriberPayments({ amountCents: null, date: '2026-06-15', record: null, share: { shares: 500, total: 500 } })).toEqual({ payments: [], unpaidCents: 0 })
  })
})

describe('conditions pre-filled', () => {
  const met = (rows: ReturnType<typeof prefilledConditions>) => Object.fromEntries(rows.map((c) => [c.id, c.met]))

  it('capital initial of a SASU at the IS: A, 1°, a met, b not, C 7° and 8° met, the others to answer', () => {
    const rows = prefilledConditions({ origin: 'incorporation', sharesHeldBefore: 0, legalType: 'SASU', corporateTax: true, paidOn: '2024-03-01' })
    expect(rows).toHaveLength(13)
    expect(met(rows)).toMatchObject({ A1a: true, A1b: false, A1c: null, C1: null, C7: true, C8: true, C9: null })
  })

  it('an increase subscribed by the associé unique: A, 1°, b not met, with the follow-on warning', () => {
    const rows = prefilledConditions({ origin: 'increase', sharesHeldBefore: 1_000, legalType: 'SASU', corporateTax: true, paidOn: '2026-05-04' })
    expect(met(rows)).toMatchObject({ A1a: false, A1b: false, A1c: null })
    expect(rows.find((c) => c.id === 'A1b')?.reason).toBe('Le souscripteur détenait déjà 1000 actions avant la souscription.')
    const warnings = smeWarnings({ origin: 'increase', sharesHeldBefore: 1_000, subscriber: { shareholderId: 'h1', name: 'Claire Martin', address: '4 rue des Arts, 69002 Lyon', birthDate: null, birthPlace: null }, amountCents: 50_000, unpaidCents: 0 })
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/^Claire Martin était déjà associé avant cette augmentation de capital\s: la réduction IR-PME ne lui est ouverte que pour un investissement de suivi \(CGI, art\. 199 terdecies-0 A, I, A, 1°, c\)/)
  })

  it('an increase subscribed by a newcomer meets A, 1°, b; an SARL at the IR leaves C 7° and 8° to answer', () => {
    expect(met(prefilledConditions({ origin: 'increase', sharesHeldBefore: 0, legalType: 'SARL', corporateTax: false, paidOn: '2026-05-04' }))).toMatchObject({ A1b: true, C7: null, C8: null })
  })

  it('needs every condition answered once', () => {
    const rows = prefilledConditions({ origin: 'incorporation', sharesHeldBefore: 0, legalType: 'SASU', corporateTax: true, paidOn: '2024-03-01' })
    const all = rows.map((c) => c.id)
    expect(answeredConditions(rows, { yes: all.slice(0, 5), no: all.slice(5) }).missing).toEqual([])
    expect(answeredConditions(rows, { yes: ['A1a'], no: ['A1b'] }).missing).toHaveLength(11)
    expect(answeredConditions(rows, { yes: [...all, 'Z9'], no: ['A1a'] })).toMatchObject({ missing: ['A1a'], unknown: ['Z9'] })
  })
})

describe('the document', () => {
  it('holds the object, the company, the subscriber, the subscription, the payments, the conditions and the day proposed', () => {
    const rows = prefilledConditions({ origin: 'incorporation', sharesHeldBefore: 0, legalType: 'SASU', corporateTax: true, paidOn: '2024-03-01' })
    const view: SmeStatementView = {
      movementId: 'm1',
      number: 1,
      date: '2024-03-01',
      origin: 'incorporation',
      subscriber: { shareholderId: 'h1', name: 'Claire Martin', address: null, birthDate: '1980-04-02', birthPlace: 'Lyon' },
      shares: 1_000,
      amountCents: 100_000,
      payments: [{ date: '2024-03-01', amountCents: 50_000 }, { date: '2025-02-10', amountCents: 50_000 }],
      unpaidCents: 0,
      sharesHeldBefore: 0,
      conditions: rows,
      deliverBy: '2025-04-15',
      deliverByIsLegal: false,
      warnings: [],
    }
    const answered = rows.map((c) => ({ ...c, met: c.met ?? true }))
    const doc = smeStatementDocument({ name: 'Atelier Nova', legalType: 'SASU', siren: '980000301', address: '4 rue des Arts, 69002 Lyon', shareCapitalCents: 100_000, purpose: null, president: 'Claire Martin' }, view, answered, '2026-10-05')
    const text = JSON.stringify(doc.blocks)
    expect(doc.title).toMatch(/^État individuel\s: réduction d’impôt sur le revenu/)
    expect(text).toContain('application de l’article 199 terdecies-0 A')
    expect(text).toContain('980 000 301')
    expect(text).toContain('["Objet social","à compléter"]')
    expect(text).toContain('["Adresse","à compléter"]')
    expect(text).toContain('02/04/1980 à Lyon')
    expect(text).toContain(`["10/02/2025","500,00\u00a0€"]`)
    expect(text).toContain('Souscription en numéraire au capital initial')
    expect(text).toContain('Date proposée\u00a0: avant le 15/04/2025')
    expect(doc.fileName).toBe('Etat_IR-PME_Claire_Martin_2024-03-01')
  })
})
