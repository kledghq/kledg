/**
 * Tax deductibility of provisions (lib/provisions/tax.ts): CGI art. 39, 1,
 * 5° and 2, through Cgi_39.provisionDeductible and Cgi_39.repriseDeProvision of
 * @kledg/law. Amounts above 2^31 cents where they matter.
 */

import { describe, expect, it } from 'vitest'
import { deductibilityOf, defaultTaxNature, provisionTaxOfYear, type ProvisionTaxRecord } from '../tax'

const e = (euros: number) => euros * 100

const record = (over: Partial<ProvisionTaxRecord>): ProvisionTaxRecord => ({
  id: 'p1',
  label: 'Provision',
  nature: 'PROBABLE_LOSS_OR_CHARGE',
  conditionsMet: true,
  carriedCents: 0,
  assetCostCents: null,
  movements: [],
  ...over,
})

const move = (closing: string, dotationCents: number, repriseCents = 0, currentValueCents: number | null = null) => ({ closing, dotationCents, repriseCents, currentValueCents })

describe('defaultTaxNature', () => {
  it('suggests the nature of the usual content of the account, which the user can change', () => {
    expect(defaultTaxNature('RISK_CHARGE', '1514')).toBe('FINES_AND_PENALTIES')
    expect(defaultTaxNature('RISK_CHARGE', '1521')).toBe('RETIREMENT')
    expect(defaultTaxNature('RISK_CHARGE', '1516')).toBe('LOSS_ON_CONTRACT_IN_PROGRESS')
    expect(defaultTaxNature('RISK_CHARGE', '1511')).toBe('PROBABLE_LOSS_OR_CHARGE')
    expect(defaultTaxNature('FIXED_ASSET', '2913')).toBe('PROBABLE_LOSS_OR_CHARGE')
  })

  it('sorts the natures in full, none and partial', () => {
    expect(deductibilityOf('PROBABLE_LOSS_OR_CHARGE', true)).toBe('full')
    expect(deductibilityOf('PROBABLE_LOSS_OR_CHARGE', false)).toBe('none')
    expect(deductibilityOf('RETIREMENT', true)).toBe('none')
    expect(deductibilityOf('ARTWORK', true)).toBe('partial')
  })
})

describe('provisionTaxOfYear (CGI art. 39, 1, 5° and 2)', () => {
  it('adds back the dotations the text excludes, and deducts their reprises already taxed', () => {
    const year = provisionTaxOfYear(
      [
        record({ id: 'a', label: 'Indemnités de départ à la retraite', nature: 'RETIREMENT', movements: [move('2026-12-31', 2 ** 33)] }),
        record({ id: 'b', label: 'Amende contestée', nature: 'FINES_AND_PENALTIES', movements: [move('2025-12-31', e(2_000)), move('2026-12-31', 0, e(1_500))] }),
        record({ id: 'c', label: 'Litige client', movements: [move('2026-12-31', e(4_000))] }),
      ],
      '2026-12-31',
    )
    expect(year.lines).toEqual([
      { label: 'Indemnités de départ à la retraite', dotationCents: 2 ** 33, repriseCents: 0, nonDeductibleCents: 2 ** 33, nonTaxableCents: 0 },
      { label: 'Amende contestée', dotationCents: 0, repriseCents: e(1_500), nonDeductibleCents: 0, nonTaxableCents: e(1_500) },
      { label: 'Litige client', dotationCents: e(4_000), repriseCents: 0, nonDeductibleCents: 0, nonTaxableCents: 0 },
    ])
    expect(year.notices).toEqual([])
  })

  it('taxes the reprise of a provision that was deducted, even when it is now marked not deductible', () => {
    // Deducted in 2025, the conditions are found unmet in 2026: the 2026 reprise of what was deducted is taxed
    const year = provisionTaxOfYear([record({ conditionsMet: false, movements: [move('2026-12-31', 0, e(1_000))] })], '2026-12-31')
    expect(year.lines[0]).toMatchObject({ nonTaxableCents: 0 })
  })

  it('does not tax the reprise beyond the part not deducted, the carried balance included', () => {
    const year = provisionTaxOfYear(
      [record({ nature: 'RETIREMENT', carriedCents: e(3_000), movements: [move('2025-12-31', e(1_000)), move('2026-12-31', 0, e(5_000))] })],
      '2026-12-31',
    )
    // 3 000 carried + 1 000 of 2025 not deducted: 4 000 of the 5 000 reversed are not taxed
    expect(year.lines[0]).toMatchObject({ nonTaxableCents: e(4_000) })
  })

  it('adds back a loss on a contract in progress and says what Kledg does not know', () => {
    const year = provisionTaxOfYear([record({ label: 'Chantier Durand', nature: 'LOSS_ON_CONTRACT_IN_PROGRESS', movements: [move('2026-12-31', e(8_000))] })], '2026-12-31')
    expect(year.lines[0].nonDeductibleCents).toBe(e(8_000))
    expect(year.notices[0]).toMatch(/Chantier Durand.*coût de revient des travaux/)
  })

  it('admits the impairment of a work of art up to 7 600 € of cost, and above only on an expert finding', () => {
    const small = provisionTaxOfYear([record({ nature: 'ARTWORK', assetCostCents: e(7_600), movements: [move('2026-12-31', e(1_000))] })], '2026-12-31')
    expect(small.lines[0].nonDeductibleCents).toBe(0)
    expect(small.notices).toEqual([])
    const large = provisionTaxOfYear([record({ label: 'Tableau', nature: 'ARTWORK', assetCostCents: e(50_000), movements: [move('2026-12-31', e(1_000))] })], '2026-12-31')
    expect(large.lines[0].nonDeductibleCents).toBe(e(1_000))
    expect(large.notices[0]).toMatch(/Tableau.*expert agréé/)
    const unlinked = provisionTaxOfYear([record({ label: 'Sculpture', nature: 'ARTWORK', movements: [move('2026-12-31', e(1_000))] })], '2026-12-31')
    expect(unlinked.notices[0]).toMatch(/Sculpture.*rattachez/)
  })

  it('judges investment property on the set, and shares the non-admitted part in proportion of the dotations', () => {
    // Set: real value 900 000 + 500 000, cost 600 000 + 700 000: latent gains 100 000 net, dotations 30 000 and 90 000
    const year = provisionTaxOfYear(
      [
        record({ id: 'a', label: 'Immeuble A', nature: 'INVESTMENT_PROPERTY_IMPAIRMENT', assetCostCents: e(600_000), movements: [move('2026-12-31', e(30_000), 0, e(900_000))] }),
        record({ id: 'b', label: 'Immeuble B', nature: 'INVESTMENT_PROPERTY_IMPAIRMENT', assetCostCents: e(700_000), movements: [move('2026-12-31', e(90_000), 0, e(500_000))] }),
      ],
      '2026-12-31',
    )
    expect(year.lines.map((l) => l.nonDeductibleCents)).toEqual([e(25_000), e(75_000)])
    expect(year.notices[0]).toMatch(/Immeubles de placement/)
  })

  it('throws before the first version of the text the law holds', () => {
    expect(() => provisionTaxOfYear([record({ movements: [move('2013-12-31', e(1_000))] })], '2013-12-31')).toThrow(RangeError)
  })
})
