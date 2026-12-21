/**
 * The rules of @kledg/law the registers read (the fallback beneficial
 * owner, the conditions of the état IR-PME), the text
 * Kledg writes for a decision of the associé unique (decision-text.ts,
 * C. com. L227-9, L227-10) and the zod bodies of the registers.
 * Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { prefilledConditions, smeConditionsRule, smeStatementDeliverBy, smeStatementProposedDay } from '../sme-statement'
import { fallbackTitle } from '../register-data'
import { writtenDecision } from '../decision-text'
import { DecisionBodySchema, MovementBodySchema, RegistersExportQuerySchema, type WrittenDecision } from '../schemas'

describe('rules the registers read', () => {
  it('declares the président of an SAS, the gérant of a SARL, when no one passes the threshold (beneficialOwnerFallback, CMF R561-1, al. 2)', () => {
    expect(fallbackTitle('SASU', '2026-12-14')).toBe('président')
    expect(fallbackTitle('SAS', '2026-12-14')).toBe('président')
    expect(fallbackTitle('SARL', '2026-12-14')).toBe('gérant')
    expect(fallbackTitle('EI', '2026-12-14')).toBe('représentant légal')
    expect(fallbackTitle(null, '2026-12-14')).toBe('représentant légal')
  })

  it('lists the conditions of the état IR-PME and proposes 15 April of the next year, no text setting a day (smeSubscriptionConditions, CGI art. 199 terdecies-0 A)', () => {
    expect(prefilledConditions({ origin: 'incorporation', sharesHeldBefore: 0, legalType: 'SASU', corporateTax: true, paidOn: '2026-06-30' }).map((c) => c.id)).toEqual(['A1a', 'A1b', 'A1c', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10'])
    expect(smeStatementProposedDay('2026-06-30')).toBe('2027-04-15')
    expect(smeStatementDeliverBy('2026-06-30')).toEqual({ deliverBy: '2027-04-15', deliverByIsLegal: false })
    for (const s of smeConditionsRule('2026-06-30')?.sources ?? []) expect(s.url).toMatch(/^https:\/\/www\.legifrance\.gouv\.fr\/codes\/article_lc\/LEGIARTI\d{12}$/)
  })

  it('shows the ceiling of C, 10° in force on the day of the payment: 15 M€, 16.5 M€ from 2026-02-21', () => {
    const c10 = (paidOn: string) => prefilledConditions({ origin: 'incorporation', sharesHeldBefore: 0, legalType: 'SASU', corporateTax: true, paidOn }).find((c) => c.id === 'C10')?.label
    expect(c10('2025-06-30')).toMatch(/15\s000\s000,00\s€$/)
    expect(c10('2026-06-30')).toMatch(/16\s500\s000,00\s€$/)
  })

  it('has no conditions before the first version @kledg/law holds (2024-01-01): the état cannot be prepared', () => {
    expect(prefilledConditions({ origin: 'incorporation', sharesHeldBefore: 0, legalType: 'SASU', corporateTax: true, paidOn: '2023-06-30' })).toEqual([])
    expect(smeConditionsRule('2023-06-30')).toBeNull()
  })
})

describe('writtenDecision', () => {
  const ctx = { soleAssociate: true, associates: ['Claire Martin'], capitalCents: 100_000, shares: 1000 }

  it('writes a capital increase of the associé unique with the new capital', () => {
    const body = DecisionBodySchema.parse({ kind: 'capital-increase', decidedOn: '2026-06-01', newShares: 500, nominalCents: 100, premiumCents: 0 }) as WrittenDecision
    const { title, blocks } = writtenDecision(body, ctx)
    expect(title).toBe('Augmentation du capital')
    const text = blocks.map((b) => ('text' in b ? b.text : '')).join(' ')
    expect(text).toMatch(/l’associé unique, Claire Martin, décide/)
    expect(text).toMatch(/augmenté de 500,00\s€/)
    expect(text).toMatch(/porté de 1\s000,00\s€ à 1\s500,00\s€, divisé en 1500 actions/)
    expect(blocks[blocks.length - 1]).toMatchObject({ kind: 'signatures', signers: [{ name: 'Claire Martin', role: 'Associé unique' }] })
  })

  it('mentions an agreement with the président in the register', () => {
    const body = DecisionBodySchema.parse({ kind: 'regulated-agreement', decidedOn: '2026-06-01', counterparty: 'Dan Petit', description: 'bail du local du siège', amountCents: 120_000 }) as WrittenDecision
    const text = writtenDecision(body, ctx).blocks.map((b) => ('text' in b ? b.text : '')).join(' ')
    expect(text).toMatch(/Mention est faite au registre de la convention intervenue, directement ou par personne interposée, entre la société et son président, Dan Petit/)
  })

  it('writes the collective decision of several associés', () => {
    const body = DecisionBodySchema.parse({ kind: 'seat-transfer', decidedOn: '2026-06-01', newAddress: '2 rue de la Paix, 75002 Paris', effectiveOn: '2026-07-01' }) as WrittenDecision
    const { blocks } = writtenDecision(body, { ...ctx, soleAssociate: false, associates: ['Claire Martin', 'Bob Smith'] })
    expect(blocks[0]).toMatchObject({ kind: 'paragraph', text: expect.stringMatching(/les associés décident collectivement/) })
    expect(blocks[blocks.length - 1]).toMatchObject({ signers: [{ name: 'Claire Martin', role: 'Associé' }, { name: 'Bob Smith', role: 'Associé' }] })
  })
})

describe('schemas', () => {
  it('checks the share numbers and the pledgee of a movement', () => {
    expect(MovementBodySchema.safeParse({ kind: 'transfer', date: '2026-01-02', fromShareholderId: 'a', toShareholderId: 'b', shares: 10, firstShareNumber: 1, lastShareNumber: 10 }).success).toBe(true)
    expect(MovementBodySchema.safeParse({ kind: 'transfer', date: '2026-01-02', fromShareholderId: 'a', toShareholderId: 'b', shares: 10, firstShareNumber: 1, lastShareNumber: 9 }).success).toBe(false)
    expect(MovementBodySchema.safeParse({ kind: 'pledge', date: '2026-01-02', fromShareholderId: 'a', shares: 10 }).success).toBe(false)
    expect(MovementBodySchema.safeParse({ kind: 'transfer', date: '2026-01-02', orderDate: '2026-01-03', fromShareholderId: 'a', toShareholderId: 'b', shares: 10 }).success).toBe(false)
  })

  it('asks for the movement of an ordre de mouvement', () => {
    expect(RegistersExportQuerySchema.safeParse({ document: 'transfer-order' }).success).toBe(false)
    expect(RegistersExportQuerySchema.safeParse({ document: 'decisions' }).success).toBe(true)
  })
})
