/**
 * Turnover conditions of the régime simplifié and of the micro regime.
 * Sources: CGI art. 302 septies A bis, III, b and IV
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054374027,
 * version of 2027: LEGIARTI000051221167); CIBS art. L162-4
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051216656);
 * CGI art. 50-0, 1 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373853).
 */

import { describe, expect, it } from 'vitest'
import * as Cgi_302_septies_a_bis from '@kledg/law/Cgi_302_septies_a_bis'
import { cents, date, integer, money } from '@kledg/law/valeurs'
import { MicroTurnoverSchema, microRegimeTurnoverCheck, microTurnoverRefusal, simplifiedRegimeCeilingsOn, simplifiedRegimeCheck } from '../regime-turnover'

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

  it('between the two ceilings the answer depends on the main activity: until it is typed both are read', () => {
    const check = simplifiedRegimeCheck({ asOf, previousYearCents: 30_000_000, yearBeforeCents: 30_000_000 })
    expect(check.status).toBe('closed-unless-sales')
    expect(check.warning).toContain('Indiquez l\'activité principale')
  })

  it('with the main activity typed, its ceiling alone is read (III, c: "en fonction de l\'activité principale")', () => {
    const between = { asOf, previousYearCents: 30_000_000, yearBeforeCents: 30_000_000 }
    expect(simplifiedRegimeCheck({ ...between, mainActivity: 'sales_lodging' })).toMatchObject({ status: 'open', warning: null })
    const other = simplifiedRegimeCheck({ ...between, mainActivity: 'other' })
    expect(other.status).toBe('closed')
    expect(other.warning).toContain('activité principale de la société (254')
    expect(other.warning).not.toContain('si telle est')
    // The grace year on the ceiling of the main activity only
    const grace = simplifiedRegimeCheck({ asOf, previousYearCents: 30_000_000, yearBeforeCents: 20_000_000, mainActivity: 'other' })
    expect(grace.status).toBe('open')
    expect(grace.warning).toContain('le régime est conservé cette année')
    expect(simplifiedRegimeCheck({ asOf, previousYearCents: 300_000_000_050, yearBeforeCents: 300_000_000_050, mainActivity: 'sales_lodging' }).status).toBe('closed')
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

  it('compares each year with its own ceiling, prorated in a year of creation (CGI art. 302 septies A bis, III, c)', () => {
    // Created on 1 July 2026: the 2026 ceilings over 184 days of 365 (Cgi_302_septies_a_bis.seuilAjuste, read in 2027)
    const prorate = (thresholdCents: number) => {
      const law = Cgi_302_septies_a_bis.seuilAjuste({ dateAppreciationIn: date(asOf), anneeIn: integer(2026), debutExploitationIn: date('2026-07-01'), finExploitationIn: date('2026-12-31'), seuilIn: money(thresholdCents) })
      if (!law.applicable) throw new Error('not applicable')
      return cents(law.seuilAjuste)
    }
    const yearBeforeCeilings = { salesCents: prorate(84_000_000), otherCents: prorate(25_400_000) }
    expect(yearBeforeCeilings.otherCents).toBe(12_804_384)
    // 2026: 150 000 € of services over six months exceeds the prorated ceiling; 2027 too: closed for the other activities
    const both = simplifiedRegimeCheck({ asOf, previousYearCents: 30_000_000, yearBeforeCents: 15_000_000, yearBeforeCeilings, mainActivity: 'other' })
    expect(both.status).toBe('closed')
    // Unprorated, 150 000 € would be within 254 000 €: the grace year
    expect(simplifiedRegimeCheck({ asOf, previousYearCents: 30_000_000, yearBeforeCents: 15_000_000, mainActivity: 'other' }).status).toBe('open')
    // The prorated ceiling of the previous year is the one shown
    const previous = simplifiedRegimeCheck({ asOf, previousYearCents: 15_000_000, yearBeforeCents: 0, previousYearCeilings: yearBeforeCeilings, mainActivity: 'other' })
    expect(previous.status).toBe('open')
    expect(previous.warning).toContain('128\u00a0043,84')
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

describe('microTurnoverRefusal (turnover typed when the micro regime is chosen)', () => {
  const over = { salesCents: 0, otherCents: 8_360_001 }

  it('reads the ceilings of the year the regime starts, refusing when the two years before exceed them', () => {
    expect(microTurnoverRefusal('2026-01-01', { previousYear: over, yearBefore: over })).toContain('art. 50-0')
    expect(microTurnoverRefusal('2026-01-01', { previousYear: { salesCents: 300_000_000_050, otherCents: 0 }, yearBefore: { salesCents: 0, otherCents: 0 } })).toBeNull()
  })

  it('takes amounts in whole cents, never negative', () => {
    expect(MicroTurnoverSchema.safeParse({ previousYear: { salesCents: 1, otherCents: 0 }, yearBefore: { salesCents: 0, otherCents: 0, touristLettingsCents: 5 } }).success).toBe(true)
    expect(MicroTurnoverSchema.safeParse({ previousYear: { salesCents: -1, otherCents: 0 }, yearBefore: { salesCents: 0, otherCents: 0 } }).success).toBe(false)
    expect(MicroTurnoverSchema.safeParse({ previousYear: { salesCents: 1.5, otherCents: 0 }, yearBefore: { salesCents: 0, otherCents: 0 } }).success).toBe(false)
  })
})
