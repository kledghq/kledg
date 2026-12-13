/**
 * Equity below half the share capital (lib/approval/equity.ts): C. com.
 * art. L223-42 (SARL, EURL) and L225-248 (SA, and SAS or SASU through
 * L227-1). Decision on an early dissolution within four months of the
 * approval; equity restored by the close of the second exercice after the
 * one in which the losses are noted. A société civile is not concerned.
 */

import { describe, expect, it } from 'vitest'
import { buildApprovalPack } from '../pack'
import { equityBelowHalfCapital, type EquityInput } from '../equity'
import { complete, contextFor } from './fixtures'

const input = (over: Partial<EquityInput> = {}): EquityInput => ({
  form: 'SAS',
  capitalCents: 1_000_000,
  equityCents: 400_000,
  fiscalYear: { startDate: '2025-01-01', endDate: '2025-12-31' },
  approvedOn: null,
  ...over,
})

describe('equityBelowHalfCapital', () => {
  it('alerts when the equity is below half the capital, not at half exactly', () => {
    const alert = equityBelowHalfCapital(input())
    expect(alert).toMatchObject({ equityCents: 400_000, halfCapitalCents: 500_000, decisionDeadline: null, restoreBy: '2028-12-31' })
    expect(alert?.message).toMatch(/dans les quatre mois qui suivent l'approbation/)
    expect(alert?.sources.map((s) => s.label)).toEqual(['C. com., art. L225-248', 'C. com., art. R225-166-1', 'C. com., art. L227-1'])
    expect(equityBelowHalfCapital(input({ equityCents: 500_000 }))).toBeNull()
    // Odd capital: half of 1 000,01 € is 500,005 €, 500,00 € is below it
    expect(equityBelowHalfCapital(input({ capitalCents: 100_001, equityCents: 50_000 }))).not.toBeNull()
    expect(equityBelowHalfCapital(input({ capitalCents: 100_001, equityCents: 50_001 }))).toBeNull()
  })

  it('alerts for negative equity too', () => {
    expect(equityBelowHalfCapital(input({ equityCents: -250_000 }))?.message).toMatch(/-2\s?500,00/)
  })

  it('gives the decision deadline four months after the approval, counted day to day', () => {
    expect(equityBelowHalfCapital(input({ approvedOn: '2026-06-30' }))?.decisionDeadline).toBe('2026-10-30')
    expect(equityBelowHalfCapital(input({ approvedOn: '2026-05-15' }))?.decisionDeadline).toBe('2026-09-15')
  })

  it('cites L223-42 for a SARL or an EURL, nothing for a SCI, an unknown form or capital', () => {
    expect(equityBelowHalfCapital(input({ form: 'SARL' }))?.sources.map((s) => s.label)).toEqual(['C. com., art. L223-42', 'C. com., art. R223-37'])
    expect(equityBelowHalfCapital(input({ form: 'EURL' }))).not.toBeNull()
    expect(equityBelowHalfCapital(input({ form: 'SCI' }))).toBeNull()
    expect(equityBelowHalfCapital(input({ form: null }))).toBeNull()
    expect(equityBelowHalfCapital(input({ capitalCents: null }))).toBeNull()
    expect(equityBelowHalfCapital(input({ capitalCents: 0 }))).toBeNull()
  })
})

describe('capital reduction duty since 11 March 2023 and closes of the real fiscal years (GAPS 59)', () => {
  // C. com. L223-42 al. 4 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000047292166) and R223-37
  // (LEGIARTI000047883222); L225-248 al. 4 (LEGIARTI000047292156) and R225-166-1 (LEGIARTI000047883225).
  it('gives the threshold (1 % of the balance sheet total) and the close of the second exercice after the restoration deadline', () => {
    const alert = equityBelowHalfCapital(input({ form: 'SARL', approvedOn: '2026-06-20', totalAssetsCents: 20_000_000 }))
    expect(alert).toMatchObject({ restoreBy: '2028-12-31', restoreByAssumed: true, capitalReduction: { thresholdCents: 200_000, capitalAboveThreshold: true, reduceBy: '2030-12-31' } })
    expect(alert?.message).toMatch(/ramené à ce seuil au plus tard à la clôture du deuxième exercice suivant \(le 31\/12\/2030 pour des exercices de douze mois\)/)
    expect(alert?.message).toMatch(/2\s000,00\s€, soit 1\s% du total du bilan/)
    expect(alert?.sources.map((s) => s.label)).toEqual(['C. com., art. L223-42', 'C. com., art. R223-37'])
    expect(alert?.sources.every((s) => s.url.includes('LEGIARTI'))).toBe(true)
  })

  it('says nothing of a reduction when the capital is within the threshold, and keeps the date when the total is not read', () => {
    // Capital of 10 000 € for a balance sheet of 1 000 000 €: equal to the threshold, not above
    const within = equityBelowHalfCapital(input({ form: 'SARL', approvedOn: '2026-06-20', totalAssetsCents: 100_000_000 }))
    expect(within?.capitalReduction).toEqual({ thresholdCents: 1_000_000, capitalAboveThreshold: false, reduceBy: '2030-12-31' })
    expect(within?.message).not.toMatch(/ramené à ce seuil/)
    const unread = equityBelowHalfCapital(input({ form: 'SARL', approvedOn: '2026-06-20' }))
    expect(unread?.capitalReduction).toEqual({ thresholdCents: null, capitalAboveThreshold: null, reduceBy: '2030-12-31' })
    expect(unread?.message).toMatch(/1\s% du total du bilan de la dernière clôture/)
  })

  it('takes the minimum capital of an SA when it is above 1 % of the balance sheet (R225-166-1, b), not for a SAS', () => {
    const sa = equityBelowHalfCapital(input({ form: 'SA', capitalCents: 10_000_000, equityCents: 1_000_000, approvedOn: '2026-06-20', totalAssetsCents: 100_000_000 }))
    expect(sa?.capitalReduction).toMatchObject({ thresholdCents: 3_700_000, capitalAboveThreshold: true })
    expect(sa?.message).toMatch(/capital minimal de 37\s000\s€/)
    const sas = equityBelowHalfCapital(input({ form: 'SAS', capitalCents: 10_000_000, equityCents: 1_000_000, approvedOn: '2026-06-20', totalAssetsCents: 100_000_000 }))
    expect(sas?.capitalReduction).toMatchObject({ thresholdCents: 1_000_000, capitalAboveThreshold: true })
    expect(sas?.sources.map((s) => s.label)).toEqual(['C. com., art. L225-248', 'C. com., art. R225-166-1', 'C. com., art. L227-1'])
    // Above 2^31 cents: capital of 50 000 000 €, balance sheet of 3 000 000 000 €
    const large = equityBelowHalfCapital(input({ form: 'SA', capitalCents: 5_000_000_000, equityCents: 2_499_999_999, approvedOn: '2026-06-20', totalAssetsCents: 300_000_000_000 }))
    expect(large).toMatchObject({ halfCapitalCents: 2_500_000_000, capitalReduction: { thresholdCents: 3_000_000_000, capitalAboveThreshold: true } })
  })

  it('reads the version in force on the approval day: no reduction duty before 11 March 2023', () => {
    const before = equityBelowHalfCapital(input({ form: 'SARL', fiscalYear: { startDate: '2022-01-01', endDate: '2022-12-31' }, approvedOn: '2023-03-10', totalAssetsCents: 20_000_000 }))
    expect(before?.capitalReduction).toBeNull()
    expect(before?.sources.map((s) => s.label)).toEqual(['C. com., art. L223-42 (version du 5 août 2003)'])
    const after = equityBelowHalfCapital(input({ form: 'SARL', fiscalYear: { startDate: '2022-01-01', endDate: '2022-12-31' }, approvedOn: '2023-03-11', totalAssetsCents: 20_000_000 }))
    expect(after?.capitalReduction?.reduceBy).toBe('2027-12-31')
    // Not approved yet: read on the expected day, else the day after the closing
    expect(equityBelowHalfCapital(input({ fiscalYear: { startDate: '2022-01-01', endDate: '2022-12-31' } }))?.capitalReduction).toBeNull()
    expect(equityBelowHalfCapital(input({ fiscalYear: { startDate: '2022-01-01', endDate: '2022-12-31' }, expectedApprovalOn: '2023-06-30' }))?.capitalReduction).not.toBeNull()
  })

  it('takes the closes of the fiscal years Kledg holds: the exercice of the approval, then the second one after it', () => {
    // 2025 approved in June 2026; the company then closes on 30 June: a six-month exercice in 2027
    const followingYears = [
      { startDate: '2026-01-01', endDate: '2026-12-31' },
      { startDate: '2027-01-01', endDate: '2027-06-30' },
      { startDate: '2027-07-01', endDate: '2028-06-30' },
    ]
    const alert = equityBelowHalfCapital(input({ approvedOn: '2026-06-20', followingYears }))
    expect(alert).toMatchObject({ restoreBy: '2028-06-30', restoreByAssumed: false })
    expect(alert?.message).toMatch(/\(le 30\/06\/2028\)/)
    // The two exercices after it are not held: twelve months each
    expect(alert?.capitalReduction?.reduceBy).toBe('2030-06-30')
    // Approved late, during the second exercice after the closing: the losses are noted in that one
    expect(equityBelowHalfCapital(input({ approvedOn: '2027-02-10', followingYears }))?.restoreBy).toBe('2029-06-30')
    // Years before the closing are ignored
    expect(equityBelowHalfCapital(input({ approvedOn: '2026-06-20', followingYears: [{ startDate: '2024-01-01', endDate: '2024-12-31' }] }))?.restoreBy).toBe('2028-12-31')
  })

  it('throws before the first version of the article the law holds', () => {
    expect(() => equityBelowHalfCapital(input({ form: 'SARL', fiscalYear: { startDate: '2001-01-01', endDate: '2001-12-31' }, approvedOn: '2002-06-30' }))).toThrow(RangeError)
  })

  it('does not apply to a company in sauvegarde or redressement judiciaire (last alinéa)', () => {
    expect(equityBelowHalfCapital(input({ inSafeguardOrReceivership: true }))).toBeNull()
    const pack = buildApprovalPack(contextFor('SAS', { equityCents: 300_000 }), { ...complete(), safeguardProceedings: true })
    expect(pack.equityAlert).toBeNull()
    expect(pack.resolutions.map((r) => r.id)).not.toContain('continuation')
  })

  it('gives the dates of an SA when no later fiscal year is held (four months, second close, al. 4)', () => {
    const cases = [
      ['2025-12-31', '2026-06-30', '2026-10-30', '2028-12-31', '2030-12-31'],
      ['2026-02-28', '2026-08-31', '2026-12-31', '2029-02-28', '2031-02-28'],
      ['2025-06-30', '2025-10-30', '2026-02-28', '2028-06-30', '2030-06-30'],
      ['2027-03-15', '2027-09-10', '2028-01-10', '2030-03-15', '2032-03-15'],
    ] as const
    for (const [endDate, approvedOn, decisionDeadline, restoreBy, reduceBy] of cases) {
      const start = `${Number(endDate.slice(0, 4)) - 1}${endDate.slice(4)}`
      const alert = equityBelowHalfCapital(input({ form: 'SA', fiscalYear: { startDate: start, endDate }, approvedOn, totalAssetsCents: 20_000_000 }))
      expect(alert, endDate).toMatchObject({ decisionDeadline, restoreBy })
      // 1 % of 200 000 € is below the minimum capital of an SA: the threshold is 37 000 €, the capital of 10 000 € is not above it
      expect(alert?.capitalReduction, endDate).toEqual({ thresholdCents: 3_700_000, capitalAboveThreshold: false, reduceBy })
    }
  })
})

describe('approval pack', () => {
  it('shows the alert and its warning when the books show equity below half the capital', () => {
    const pack = buildApprovalPack(contextFor('SAS', { equityCents: 300_000 }), complete())
    expect(pack.equityAlert).not.toBeNull()
    expect(pack.warnings.some((w) => w.includes('inférieurs à la moitié du capital social'))).toBe(true)
  })

  it('stays silent when the equity covers half the capital', () => {
    const pack = buildApprovalPack(contextFor('SAS'), complete())
    expect(pack.equityAlert).toBeNull()
  })
})
