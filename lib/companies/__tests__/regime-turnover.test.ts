/**
 * Turnover conditions of the régime simplifié and of the micro regime.
 * Sources: CGI art. 302 septies A bis, III, b and IV
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054374027,
 * version of 2027: LEGIARTI000051221167); CIBS art. L162-4
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051216656);
 * CGI art. 50-0, 1 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373853).
 */

import { describe, expect, it } from 'vitest'
import { microRegimeTurnoverCheck, simplifiedRegimeCeilingsOn, simplifiedRegimeCheck } from '../regime-turnover'

describe('ceilings of the régime simplifié', () => {
  it('from 2027 the article sets them: 840 000 € and 254 000 €', () => {
    expect(simplifiedRegimeCeilingsOn('2027-12-31')).toEqual({ salesCents: 84_000_000, otherCents: 25_400_000 })
  })

  it('in 2026 they are those of CIBS art. L162-4, the higher one for sales and lodging', () => {
    const ceilings = simplifiedRegimeCeilingsOn('2026-12-31')!
    expect(ceilings.salesCents).toBeGreaterThan(ceilings.otherCents)
    expect(ceilings.otherCents).toBe(28_600_000)
  })
})

describe('simplifiedRegimeCheck', () => {
  const asOf = '2027-12-31'

  it('open below the lower ceiling, without a warning', () => {
    expect(simplifiedRegimeCheck({ asOf, previousYearCents: 25_400_000, yearBeforeCents: 20_000_000 })).toMatchObject({ status: 'open', warning: null })
  })

  it('kept the first year after the ceiling was passed, and says so', () => {
    const check = simplifiedRegimeCheck({ asOf, previousYearCents: 90_000_000, yearBeforeCents: 20_000_000 })
    expect(check.status).toBe('open')
    expect(check.warning).toContain('le régime est conservé cette année')
  })

  it('closed when the two previous years exceed the ceiling of sales (values above 2^31 cents)', () => {
    const check = simplifiedRegimeCheck({ asOf, previousYearCents: 300_000_000_050, yearBeforeCents: 84_000_001 })
    expect(check.status).toBe('closed')
    expect(check.warning).toContain('régime réel normal')
  })

  it('between the two ceilings the answer depends on the main activity, which Kledg does not know', () => {
    const check = simplifiedRegimeCheck({ asOf, previousYearCents: 30_000_000, yearBeforeCents: 30_000_000 })
    expect(check.status).toBe('closed-unless-sales')
    expect(check.warning).toContain('Kledg ne connaît pas l\'activité principale')
  })

  it('exactly at the ceiling is within it; one cent above is not', () => {
    expect(simplifiedRegimeCheck({ asOf, previousYearCents: 84_000_000, yearBeforeCents: 84_000_000 }).status).toBe('closed-unless-sales')
    expect(simplifiedRegimeCheck({ asOf, previousYearCents: 84_000_001, yearBeforeCents: 84_000_001 }).status).toBe('closed')
  })

  it('never closes the regime on a year Kledg does not hold', () => {
    expect(simplifiedRegimeCheck({ asOf, previousYearCents: null, yearBeforeCents: null })).toMatchObject({ status: 'unknown', warning: null })
    // The year before is missing: the grace year cannot be ruled out
    expect(simplifiedRegimeCheck({ asOf, previousYearCents: 90_000_000, yearBeforeCents: null }).status).toBe('open')
  })
})

describe('microRegimeTurnoverCheck (CGI art. 50-0, 1)', () => {
  const none = { salesCents: 0, otherCents: 0 }

  it('applies when one of the two previous years is within the ceilings', () => {
    expect(microRegimeTurnoverCheck({ asOf: '2026-12-31', previousYear: { salesCents: 30_000_000, otherCents: 0 }, yearBefore: none })).toEqual({ applies: true, warning: null })
  })

  it('is refused when both exceed them', () => {
    const over = { salesCents: 0, otherCents: 8_360_001 }
    const check = microRegimeTurnoverCheck({ asOf: '2026-12-31', previousYear: over, yearBefore: over })
    expect(check.applies).toBe(false)
    expect(check.warning).toContain('art. 50-0')
    const at = { salesCents: 0, otherCents: 8_360_000 }
    expect(microRegimeTurnoverCheck({ asOf: '2026-12-31', previousYear: at, yearBefore: over }).applies).toBe(true)
  })
})
