/**
 * The rules of @kledg/law the registers read (the fallback beneficial
 * owner, the loan to the président of law-missing.ts), the text
 * Kledg writes for a decision of the associé unique (decision-text.ts,
 * C. com. L227-9, L227-10) and the zod bodies of the registers.
 * Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { presidentLoanProhibited } from '../law-missing'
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

  it('forbids a loan to a président natural person (law-missing.ts, C. com. L227-12, L225-43)', () => {
    expect(presidentLoanProhibited({ naturalPerson: true })).toMatchObject({ prohibited: true, sanction: 'nullity' })
    expect(presidentLoanProhibited({ naturalPerson: false }).prohibited).toBe(false)
    for (const s of presidentLoanProhibited({ naturalPerson: true }).sources) expect(s.url).toMatch(/^https:\/\/www\.legifrance\.gouv\.fr\/codes\/article_lc\/LEGIARTI\d{12}$/)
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
