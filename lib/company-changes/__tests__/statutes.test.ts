/**
 * The updated statuts (statutes.ts; C. com. R123-105, A123-45): the
 * articles tagged with a clause rewritten after each change effective after
 * the version on file, the old mention replaced in place when the text
 * holds it, the capital followed change after change, the amendments Kledg
 * does not write and the clauses not tagged listed as gaps. Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import type { StoredChange } from '../rules'
import type { ChangeBody } from '../schemas'
import { StatutesBodySchema, updatedStatutes, type StatutesArticle } from '../statutes'

const change = (id: string, decidedOn: string, details: Record<string, unknown>, previous: StoredChange['previous'] = {}): StoredChange => ({
  id,
  kind: details.kind as StoredChange['kind'],
  decidedOn,
  effectiveOn: decidedOn,
  details: { decidedOn, effectiveOn: null, rcsCity: null, text: null, note: null, ...details } as unknown as ChangeBody,
  previous,
  decisionNumber: null,
  appliedOn: null,
  noticePublishedOn: null,
  noticeMedium: null,
  filedOn: null,
})

const article = (number: string, text: string, clause: StatutesArticle['clause'] = null): StatutesArticle => ({ number, title: '', text, clause })

describe('updatedStatutes', () => {
  it('replaces the former président where the statuts name him, else writes the appointment', () => {
    const statutes = { asOf: '2024-01-01', articles: [article('25', 'Le premier président de la société est Paul Durand, sans limitation de durée.', 'president')] }
    const appointed = change('c1', '2026-03-01', { kind: 'president', firstName: 'Claire', name: 'Martin', previousPresident: null, legalPerson: false, personId: null, term: null, remuneration: null }, { president: 'Paul Durand' })
    const out = updatedStatutes(statutes, [appointed], { soleAssociate: true })
    expect(out.articles[0].text).toBe('Le premier président de la société est Claire Martin, sans limitation de durée.')
    expect(out.after.president).toBe('Claire Martin')
  })

  it('follows two capital changes in a row and writes their history in the capital article when there is no article of contributions', () => {
    const statutes = { asOf: '2024-01-01', articles: [article('7', 'Le capital est de 10 000 €.', 'capital')] }
    const up = change('c1', '2026-02-01', { kind: 'capital-increase', newShares: 500, premiumCents: 0, paidPerShareCents: null, subscribers: [] }, { capitalCents: 1_000_000, shares: 1000, nominalCents: 1000 })
    const down = change('c2', '2026-06-01', { kind: 'capital-reduction', cancelledShares: 300, reason: 'losses', holders: [] }, { capitalCents: 1_500_000, shares: 1500, nominalCents: 1000 })
    const out = updatedStatutes(statutes, [down, up], { soleAssociate: true })
    const text = out.articles[0].text.replace(/\s/g, ' ')
    expect(text).toMatch(/^Le capital social est fixé à la somme de 12 000,00 €. Il est divisé en 1200 actions de 10,00 €/)
    expect(text).toMatch(/augmenté d’une somme de 5 000,00 €/)
    expect(text).toMatch(/réduit d’une somme de 3 000,00 €, pour être ramené de 15 000,00 € à 12 000,00 €, par l’annulation de 300 actions, pour cause de pertes/)
    expect(out.after.capitalCents).toBe(1_200_000)
    expect(out.asOf).toBe('2026-06-01')
  })

  it('leaves out the changes effective before the version on file', () => {
    const statutes = { asOf: '2026-06-30', articles: [article('3', 'La société a pour dénomination : Nova.', 'name')] }
    const out = updatedStatutes(statutes, [change('c1', '2026-03-01', { kind: 'name', newName: 'Nova Studio' }, { name: 'Atelier' })], { soleAssociate: true })
    expect(out).toMatchObject({ asOf: '2026-06-30', changes: [], gaps: [] })
    expect(out.articles[0].text).toBe('La société a pour dénomination : Nova.')
  })

  it('lists the amendments Kledg does not write and the clause not tagged', () => {
    const statutes = { asOf: '2024-01-01', articles: [article('12', 'Les cessions sont libres.'), article('3', 'Dénomination : Atelier.')] }
    const other = change('c1', '2026-03-01', { kind: 'statutes', articles: 'article 12', description: 'Clause d’agrément' })
    const renamed = change('c2', '2026-04-01', { kind: 'purpose', newPurpose: 'Conseil.', previousPurpose: null })
    const out = updatedStatutes(statutes, [other, renamed], { soleAssociate: true })
    expect(out.articles[0].changedBy).toHaveLength(1)
    expect(out.gaps[0]).toMatch(/reprenez le texte adopté dans l’article 12/)
    expect(out.gaps[1]).toMatch(/clause « Objet »/)
  })
})

describe('StatutesBodySchema', () => {
  it('refuses two articles with the same number or one clause on two articles', () => {
    expect(StatutesBodySchema.safeParse({ asOf: '2024-01-01', articles: [article('1', 'a'), article('1', 'b')] }).success).toBe(false)
    expect(StatutesBodySchema.safeParse({ asOf: '2024-01-01', articles: [article('1', 'a', 'name'), article('2', 'b', 'name')] }).success).toBe(false)
    expect(StatutesBodySchema.safeParse({ asOf: '2024-01-01', articles: [article('1', 'a', 'name'), article('2', 'b')] }).success).toBe(true)
  })
})
