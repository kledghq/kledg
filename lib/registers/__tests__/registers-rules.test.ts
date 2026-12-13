/**
 * The provisional rules of law-missing.ts (each with its source), the text
 * Kledg writes for a decision of the associé unique (decision-text.ts,
 * C. com. L227-9, L227-10) and the zod bodies of the registers.
 * Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import {
  REGISTER_SOURCES,
  beneficialOwnerDeclarationContents,
  beneficialOwnerFallback,
  beneficialOwnerThreshold,
  beneficialOwnerUpdateDeadline,
  sasDecisionRegisterForm,
  shareRegisterRules,
  soleAssociateAgreements,
} from '../law-missing'
import { writtenDecision } from '../decision-text'
import { DecisionBodySchema, MovementBodySchema, RegistersExportQuerySchema, type WrittenDecision } from '../schemas'

describe('law-missing', () => {
  it('cites a Légifrance article for every provisional rule', () => {
    for (const s of Object.values(REGISTER_SOURCES)) expect(s.url).toMatch(/^https:\/\/www\.legifrance\.gouv\.fr\/codes\/article_lc\/LEGIARTI\d{12}$/)
    const rules = [shareRegisterRules({ legalType: 'SASU' }), beneficialOwnerThreshold({ asOf: '2026-01-01' }), beneficialOwnerUpdateDeadline({ changedOn: '2026-01-01' }), beneficialOwnerFallback({ legalType: 'SAS' }), beneficialOwnerDeclarationContents(), soleAssociateAgreements({ soleAssociate: true }), sasDecisionRegisterForm()]
    for (const r of rules) expect(r.sources.length).toBeGreaterThan(0)
  })

  it('keeps a share register for the sociétés par actions only (C. com. L228-1)', () => {
    expect(shareRegisterRules({ legalType: 'SASU' }).required).toBe(true)
    expect(shareRegisterRules({ legalType: 'SAS' }).required).toBe(true)
    expect(shareRegisterRules({ legalType: 'SARL' }).required).toBe(false)
  })

  it('counts 30 days from the change of the beneficial owners (CMF R561-55)', () => {
    expect(beneficialOwnerUpdateDeadline({ changedOn: '2026-04-10' })).toMatchObject({ dueDate: '2026-05-10', days: 30 })
    expect(beneficialOwnerUpdateDeadline({ changedOn: '2026-12-15' }).dueDate).toBe('2027-01-14')
  })

  it('falls back on the président and the directeur général of an SAS (CMF R561-1)', () => {
    expect(beneficialOwnerFallback({ legalType: 'SASU' }).titles).toEqual(['président', 'directeur général'])
    expect(beneficialOwnerFallback({ legalType: 'SARL' }).titles).toEqual(['gérant'])
  })

  it('mentions the agreements of an associé unique in the register (L227-10, al. 4) and does not require a numbered and initialled register', () => {
    expect(soleAssociateAgreements({ soleAssociate: true })).toMatchObject({ mentionInRegister: true, reportToAssociates: false })
    expect(sasDecisionRegisterForm()).toMatchObject({ numberedAndInitialledRequired: false, electronicRequiresAdvancedSignature: true })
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
