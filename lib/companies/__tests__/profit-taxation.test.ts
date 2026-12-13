import { describe, expect, it } from 'vitest'
import { corporateTaxRegimeOn, microRegimeRefusal, profitTaxationOf } from '../profit-taxation'

const physical = [{ type: 'PHYSICAL' as const }]
const legal = [{ type: 'LEGAL' as const }]

describe('profitTaxationOf (CGI art. 8 and 206)', () => {
  it('reads a recorded regime first', () => {
    expect(profitTaxationOf({ asOf: '2026-06-30', legalType: 'EURL', regime: 'simplified', shareholders: physical })).toMatchObject({ taxation: 'IS', basis: 'regime' })
    expect(profitTaxationOf({ asOf: '2026-06-30', legalType: 'SARL', regime: 'income_tax', shareholders: [] })).toMatchObject({ taxation: 'IR', micro: false, basis: 'regime' })
    expect(profitTaxationOf({ asOf: '2026-06-30', legalType: 'EI', regime: 'micro', shareholders: [] })).toMatchObject({ taxation: 'IR', micro: true })
  })

  it('defaults an EURL whose sole associé is a natural person to IR (CGI art. 8, 4°), a legal person to IS', () => {
    expect(profitTaxationOf({ asOf: '2026-06-30', legalType: 'EURL', regime: null, shareholders: physical })).toMatchObject({ taxation: 'IR', basis: 'legal-form' })
    expect(profitTaxationOf({ asOf: '2026-06-30', legalType: 'EURL', regime: null, shareholders: legal })).toMatchObject({ taxation: 'IS', basis: 'legal-form' })
  })

  it('does not guess an EURL without a recorded associé', () => {
    const t = profitTaxationOf({ asOf: '2026-06-30', legalType: 'EURL', regime: null, shareholders: [] })
    expect(t.taxation).toBe('unknown')
    expect(t.explanation).toContain('Régimes fiscaux')
  })

  it('defaults SAS, SASU, SA and SARL to IS, sociétés de personnes and EI to IR', () => {
    for (const form of ['SAS', 'SASU', 'SA', 'SARL']) expect(profitTaxationOf({ asOf: '2026-06-30', legalType: form, regime: null, shareholders: physical }).taxation).toBe('IS')
    for (const form of ['EI', 'SNC']) expect(profitTaxationOf({ asOf: '2026-06-30', legalType: form, regime: null, shareholders: physical }).taxation).toBe('IR')
  })

  it('is unknown without legal form nor regime', () => {
    expect(profitTaxationOf({ asOf: '2026-06-30', legalType: null, regime: null, shareholders: [] }).taxation).toBe('unknown')
  })
})

describe('corporateTaxRegimeOn', () => {
  const history = [
    { regime: 'income_tax', startDate: '2024-01-01', endDate: '2025-12-31' },
    { regime: 'simplified', startDate: '2026-01-01', endDate: null },
    { regime: 'normal', startDate: '2020-01-01', endDate: null, establishmentId: 'est' },
  ]
  it('takes the company-wide row covering the day, else the company field', () => {
    expect(corporateTaxRegimeOn('2025-06-30', history, null)).toBe('income_tax')
    expect(corporateTaxRegimeOn('2026-03-01', history, null)).toBe('simplified')
    expect(corporateTaxRegimeOn('2021-03-01', history, 'micro')).toBe('micro')
  })
})

describe('SCS and SCI (CGI art. 8, 206, 2 and 206, 4)', () => {
  it('does not default an SCS to IR: the commanditaires share is at IS by law (art. 206, 4)', () => {
    const t = profitTaxationOf({ asOf: '2026-06-30', legalType: 'SCS', regime: null, shareholders: physical })
    expect(t.taxation).toBe('unknown')
    expect(t.explanation).toMatch(/commanditaires/)
    expect(t.explanation).toMatch(/206, 4/)
  })

  it('mentions the IS of plein droit of a société civile with a commercial activity (art. 206, 2)', () => {
    const t = profitTaxationOf({ asOf: '2026-06-30', legalType: 'SCI', regime: null, shareholders: physical })
    expect(t.taxation).toBe('IR')
    expect(t.explanation).toMatch(/206, 2/)
  })
})

describe('micro regime (CGI art. 50-0, 2, c and d)', () => {
  it('is open to an EI, and to an EURL or SELARL whose sole associé is a natural person', () => {
    expect(microRegimeRefusal({ legalType: 'EI', shareholders: [] })).toBeNull()
    expect(microRegimeRefusal({ legalType: null, shareholders: [] })).toBeNull()
    expect(microRegimeRefusal({ legalType: 'EURL', shareholders: physical })).toBeNull()
    expect(microRegimeRefusal({ legalType: 'SELARL', shareholders: [] })).toBeNull()
  })

  it('is refused to an EURL held by a legal person, to the sociétés de personnes and to the companies at IS', () => {
    expect(microRegimeRefusal({ legalType: 'EURL', shareholders: legal })).toMatch(/50-0, 2, c/)
    expect(microRegimeRefusal({ legalType: 'EURL', shareholders: [...physical, ...physical] })).toMatch(/associé unique/)
    for (const form of ['SNC', 'SCS', 'SCI', 'SAS', 'SASU', 'SARL', 'SA']) expect(microRegimeRefusal({ legalType: form, shareholders: physical })).toMatch(/50-0, 2, c et d/)
  })
})
