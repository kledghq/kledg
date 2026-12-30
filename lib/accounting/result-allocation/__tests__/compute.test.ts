/**
 * Allocation of the result. Sources: Code de commerce art. L. 232-10 (legal
 * reserve: 5 % of the profit less prior losses, until it reaches 10 % of the
 * capital, for SARL and sociétés par actions) and art. L. 232-11
 * (distributable profit).
 */

import { describe, expect, it } from 'vitest'
import { legalReserveApplies, legalReserveFor, maxDistributionFor, planAllocation, type AllocationBalances } from '../compute'

/** Day of the allocation decision. */
const DAY = '2026-06-30'

const base: AllocationBalances = {
  resultCents: 2_000_000, // 20 000 €
  legalReserveCents: 0,
  capitalCents: 10_000_000, // 100 000 €
  retainedEarningsCents: 0,
  priorLossesCents: 0,
}
const balanced = (lines: Array<{ debitCents: number; creditCents: number }>) =>
  lines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)

describe('legal reserve (L. 232-10)', () => {
  it('applies to SARL, EURL, SA, SAS and SCA, not to an SCI or an SNC', () => {
    expect(['SARL', 'EURL', 'SELARL', 'SA', 'SAS', 'SASU', 'SELAS', 'SCA'].every((f) => legalReserveApplies(f, DAY))).toBe(true)
    expect(legalReserveApplies(null, DAY)).toBe(false)
    expect(['SNC', 'SCS', 'SCI', 'EI'].some((f) => legalReserveApplies(f, DAY))).toBe(false)
  })

  it('throws before the first version of L. 232-10 the law holds', () => {
    expect(() => legalReserveApplies('SAS', '2000-01-01')).toThrow(RangeError)
  })

  it('takes 5 % of the profit less prior losses', () => {
    expect(legalReserveFor(base, DAY)).toBe(100_000)
    expect(legalReserveFor({ ...base, priorLossesCents: 400_000 }, DAY)).toBe(80_000)
  })

  it('stops at 10 % of the capital', () => {
    expect(legalReserveFor({ ...base, legalReserveCents: 950_000 }, DAY)).toBe(50_000)
    expect(legalReserveFor({ ...base, legalReserveCents: 1_000_000 }, DAY)).toBe(0)
  })
})

describe('planAllocation', () => {
  it('allocates a profit to the legal reserve, dividends, other reserves and report à nouveau', () => {
    const plan = planAllocation(base, { dividendsCents: 1_000_000, otherReservesCents: 200_000 }, { legalReserveRequired: true, asOf: DAY })
    expect(plan.errors).toEqual([])
    expect(plan.lines).toEqual([
      { code: '120', debitCents: 2_000_000, creditCents: 0 },
      { code: '1061', debitCents: 0, creditCents: 100_000 },
      { code: '1068', debitCents: 0, creditCents: 200_000 },
      { code: '457', debitCents: 0, creditCents: 1_000_000 },
      { code: '110', debitCents: 0, creditCents: 700_000 },
    ])
    expect(balanced(plan.lines)).toBe(0)
  })

  it('settles the interim dividends already paid (1209) out of the dividend voted, the rest to 457', () => {
    const plan = planAllocation({ ...base, interimDividendsCents: 300_000 }, { dividendsCents: 1_000_000, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY })
    expect(plan.errors).toEqual([])
    expect(plan.lines).toEqual([
      { code: '120', debitCents: 2_000_000, creditCents: 0 },
      { code: '1061', debitCents: 0, creditCents: 100_000 },
      { code: '1209', debitCents: 0, creditCents: 300_000 },
      { code: '457', debitCents: 0, creditCents: 700_000 },
      { code: '110', debitCents: 0, creditCents: 900_000 },
    ])
    expect(balanced(plan.lines)).toBe(0)
    // The dividend voted must cover what was already paid
    expect(planAllocation({ ...base, interimDividendsCents: 300_000 }, { dividendsCents: 200_000, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY }).errors[0]).toMatch(/acomptes sur dividendes/)
  })

  it('warns when interim dividends were paid without a certified balance sheet (L. 232-12, al. 2), and books them', () => {
    const uncertified = planAllocation({ ...base, interimDividendsCents: 300_000 }, { dividendsCents: 1_000_000, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY })
    expect(uncertified.errors).toEqual([])
    expect(uncertified.warnings.join(' ')).toMatch(/commissaire aux comptes.*L\. 232-12, al\. 2/)
    expect(uncertified.lines).toContainEqual({ code: '1209', debitCents: 0, creditCents: 300_000 })
    const certified = planAllocation({ ...base, interimDividendsCents: 300_000, interimCertifiedBalanceSheet: true }, { dividendsCents: 1_000_000, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY })
    expect(certified.warnings).toEqual([])
    expect(planAllocation(base, { dividendsCents: 1_000_000, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY }).warnings).toEqual([])
    // A loss leaves no profit for an interim dividend, certified or not
    expect(planAllocation({ ...base, resultCents: -500_000, interimDividendsCents: 100_000, interimCertifiedBalanceSheet: true }, { dividendsCents: 0, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY }).warnings.join(' ')).toMatch(/dépassent le bénéfice distribuable/)
  })

  it('checks dividends above 2^31 cents against the distributable profit (L. 232-12, al. 1)', () => {
    const big: AllocationBalances = { ...base, resultCents: 5_000_000_000, capitalCents: 100_000_000 }
    // Legal reserve: 5 % of 50 M€ capped at the tenth of the capital, 100 000 €
    const within = planAllocation(big, { dividendsCents: 4_990_000_000, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY })
    expect(within.distributableCents).toBe(4_990_000_000)
    expect(within.errors).toEqual([])
    expect(planAllocation(big, { dividendsCents: 4_990_000_001, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY }).errors.join(' ')).toMatch(/L\. 232-11/)
  })

  it('clears prior losses before the report à nouveau créditeur', () => {
    const plan = planAllocation({ ...base, priorLossesCents: 300_000 }, { dividendsCents: 0, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY })
    expect(plan.legalReserveCents).toBe(85_000)
    expect(plan.priorLossesClearedCents).toBe(300_000)
    expect(plan.lines).toContainEqual({ code: '119', debitCents: 0, creditCents: 300_000 })
    expect(plan.lines).toContainEqual({ code: '110', debitCents: 0, creditCents: 1_615_000 })
    expect(balanced(plan.lines)).toBe(0)
  })

  it('refuses dividends above the distributable profit (L. 232-11)', () => {
    const plan = planAllocation(base, { dividendsCents: 1_950_000, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY })
    expect(plan.distributableCents).toBe(1_900_000)
    expect(plan.errors.join(' ')).toMatch(/L\. 232-11/)
  })

  it('may distribute the report à nouveau créditeur on top of the profit', () => {
    const plan = planAllocation(
      { ...base, retainedEarningsCents: 500_000 },
      { dividendsCents: 2_200_000, otherReservesCents: 0 },
      { legalReserveRequired: true, asOf: DAY }
    )
    expect(plan.errors).toEqual([])
    expect(plan.lines).toContainEqual({ code: '110', debitCents: 300_000, creditCents: 0 })
    expect(balanced(plan.lines)).toBe(0)
  })

  it('has no legal reserve for an SCI', () => {
    const plan = planAllocation(base, { dividendsCents: 0, otherReservesCents: 0 }, { legalReserveRequired: false, asOf: DAY })
    expect(plan.lines).toEqual([
      { code: '120', debitCents: 2_000_000, creditCents: 0 },
      { code: '110', debitCents: 0, creditCents: 2_000_000 },
    ])
  })

  it('reports a loss to 119 and refuses to distribute it', () => {
    const loss = { ...base, resultCents: -500_000 }
    expect(planAllocation(loss, { dividendsCents: 0, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY }).lines).toEqual([
      { code: '119', debitCents: 500_000, creditCents: 0 },
      { code: '129', debitCents: 0, creditCents: 500_000 },
    ])
    expect(planAllocation(loss, { dividendsCents: 1, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY }).errors).not.toEqual([])
  })

  it('has nothing to allocate once 120 and 129 are cleared', () => {
    const plan = planAllocation({ ...base, resultCents: 0 }, { dividendsCents: 0, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY })
    expect(plan.errors.join(' ')).toMatch(/déjà été affecté/)
  })
})

/**
 * GAPS 61. Code de commerce art. L. 232-10
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051322888) and
 * art. L. 232-11 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006229026).
 * compute.ts calls the Catala rules of @kledg/law (legalReserve,
 * Ccom_l232_11.beneficeDistribuable, Ccom_l232_11.limiteDeDistribution).
 */
describe('statutory reserves, distribution from reserves and the equity floor (L. 232-10, L. 232-11)', () => {

  it('rounds the tenth of the capital up to the cent: a reserve one cent short has not reached it', () => {
    // Capital of 1 000,05 €: the tenth is 100,005 €, reached at 100,01 €
    const odd = { ...base, capitalCents: 100_005, legalReserveCents: 10_000 }
    expect(legalReserveFor(odd, DAY)).toBe(1)
    expect(legalReserveFor({ ...odd, legalReserveCents: 10_001 }, DAY)).toBe(0)
    // Capital of 1 000,04 € was rounded to 100,00 € and is 100,01 € too
    expect(legalReserveFor({ ...base, capitalCents: 100_004, legalReserveCents: 10_000 }, DAY)).toBe(1)
  })

  it('gives the legal reserve of known cases, amounts above 2^31 cents included', () => {
    const cases = [
      // [capital, legal reserve, result, prior losses, allocation]
      [100_005, 10_000, 21, 0, 1],
      [100_009, 0, 19, 1, 1],
      [3_700_000, 369_999, 2_000_001, 0, 1],
      [10_000_000, 999_999, 2_000_000, 400_000, 1],
      [5_000_000_011, 0, 3_000_000_019, 0, 150_000_001],
      [5_000_000_011, 0, 30_000_000_019, 0, 500_000_002],
      [5_000_000_011, 500_000_001, 30_000_000_019, 400_000, 1],
      [5_000_000_011, 0, 1, 1, 0],
    ] as const
    for (const [capitalCents, legalReserveCents, resultCents, priorLossesCents, expected] of cases) {
      expect(legalReserveFor({ ...base, capitalCents, legalReserveCents, resultCents, priorLossesCents }, DAY), `${capitalCents} ${legalReserveCents} ${resultCents} ${priorLossesCents}`).toBe(expected)
    }
  })

  it('takes the statutory reserves out of the distributable profit and books them on 1063 (L. 232-11 al. 1)', () => {
    const plan = planAllocation({ ...base, retainedEarningsCents: 300_000 }, { dividendsCents: 1_900_000, otherReservesCents: 0, statutoryReservesCents: 300_000 }, { legalReserveRequired: true, asOf: DAY })
    // 20 000 - 1 000 (legal) - 3 000 (statutory) + 3 000 (report à nouveau) = 19 000 €
    expect(plan.distributableCents).toBe(1_900_000)
    expect(plan.errors).toEqual([])
    expect(plan.lines).toContainEqual({ code: '1063', debitCents: 0, creditCents: 300_000 })
    expect(balanced(plan.lines)).toBe(0)
    // One cent more than the distributable profit is refused
    const over = planAllocation({ ...base, retainedEarningsCents: 300_000 }, { dividendsCents: 1_900_001, otherReservesCents: 0, statutoryReservesCents: 300_000 }, { legalReserveRequired: true, asOf: DAY })
    expect(over.errors.join(' ')).toMatch(/dépassent le bénéfice distribuable/)
  })

  it('distributes sums drawn on the other reserves once the distributable profit is distributed (L. 232-11 al. 2)', () => {
    const balances = { ...base, freeReservesCents: 5_000_000 }
    const plan = planAllocation(balances, { dividendsCents: 1_900_000, otherReservesCents: 0, fromReservesCents: 600_000 }, { legalReserveRequired: true, asOf: DAY })
    expect(plan.errors).toEqual([])
    expect(plan.fromReservesCents).toBe(600_000)
    expect(plan.lines).toEqual([
      { code: '120', debitCents: 2_000_000, creditCents: 0 },
      { code: '1068', debitCents: 600_000, creditCents: 0 },
      { code: '1061', debitCents: 0, creditCents: 100_000 },
      { code: '457', debitCents: 0, creditCents: 2_500_000 },
    ])
    expect(balanced(plan.lines)).toBe(0)
    // Dividends come first out of the distributable profit of the year
    const early = planAllocation(balances, { dividendsCents: 1_000_000, otherReservesCents: 0, fromReservesCents: 600_000 }, { legalReserveRequired: true, asOf: DAY })
    expect(early.errors.join(' ')).toMatch(/par priorité sur le bénéfice distribuable/)
    // No more than the balance of 1068
    const tooMuch = planAllocation(balances, { dividendsCents: 1_900_000, otherReservesCents: 0, fromReservesCents: 5_000_001 }, { legalReserveRequired: true, asOf: DAY })
    expect(tooMuch.errors.join(' ')).toMatch(/dépasse leur solde/)
  })

  it('distributes reserves in a loss year when no distributable profit is left', () => {
    const balances = { ...base, resultCents: -500_000, freeReservesCents: 5_000_000, equityCents: 14_500_000 }
    const plan = planAllocation(balances, { dividendsCents: 0, otherReservesCents: 0, fromReservesCents: 400_000 }, { legalReserveRequired: true, asOf: DAY })
    expect(plan.errors).toEqual([])
    expect(plan.lines).toEqual([
      { code: '119', debitCents: 500_000, creditCents: 0 },
      { code: '129', debitCents: 0, creditCents: 500_000 },
      { code: '1068', debitCents: 400_000, creditCents: 0 },
      { code: '457', debitCents: 0, creditCents: 400_000 },
    ])
    // A report à nouveau above the loss is distributable profit, to distribute first: left to a manual entry
    const withRetained = planAllocation({ ...balances, retainedEarningsCents: 800_000 }, { dividendsCents: 0, otherReservesCents: 0, fromReservesCents: 400_000 }, { legalReserveRequired: true, asOf: DAY })
    expect(withRetained.errors.join(' ')).toMatch(/par priorité sur ce bénéfice distribuable/)
  })

  it('refuses a distribution that brings the equity below the capital plus the non-distributable reserves (L. 232-11 al. 3)', () => {
    // Capital 100 000 €, legal reserve 2 000 €, statutory reserve 5 000 €, prior losses 12 000 €, profit 20 000 €: equity 115 000 €
    const balances: AllocationBalances = {
      ...base,
      legalReserveCents: 200_000,
      priorLossesCents: 1_200_000,
      equityCents: 11_500_000,
      nonDistributableReservesCents: 700_000,
    }
    // Legal reserve: 5 % of 8 000 € = 400 €; distributable 7 600 €; floor 100 000 + 7 000 + 400 = 107 400 €; 7 600 € at most
    expect(planAllocation(balances, { dividendsCents: 760_000, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY })).toMatchObject({ errors: [], maxDistributionCents: 760_000 })
    // Equity lower by 1 000 € (a capital not fully paid, 109): the floor now binds before the distributable profit
    const tight = { ...balances, equityCents: 11_400_000 }
    const refused = planAllocation(tight, { dividendsCents: 760_000, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY })
    expect(refused.maxDistributionCents).toBe(660_000)
    expect(refused.errors.join(' ')).toMatch(/capital augmenté des réserves non distribuables.*6\s600,00\s€ au plus.*L\. 232-11, al\. 3/)
    expect(planAllocation(tight, { dividendsCents: 660_000, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY }).errors).toEqual([])
    // Not checked when the equity is not given
    expect(planAllocation({ ...tight, equityCents: undefined }, { dividendsCents: 760_000, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY })).toMatchObject({ errors: [], maxDistributionCents: null })
    // Interim dividends already paid have left the equity: only the rest is tested
    const interim = planAllocation({ ...tight, interimDividendsCents: 100_000, equityCents: 11_300_000 }, { dividendsCents: 660_000, otherReservesCents: 0 }, { legalReserveRequired: true, asOf: DAY })
    expect(interim).toMatchObject({ errors: [], maxDistributionCents: 560_000 })
  })

  it('gives the limit of known cases, amounts above 2^31 cents included', () => {
    const cases = [
      { equityCents: 11_400_000, capitalCents: 10_000_000, nonDistributableReservesCents: 700_000, added: 40_000, max: 660_000 },
      { equityCents: 9_000_000, capitalCents: 10_000_000, nonDistributableReservesCents: 0, added: 0, max: 0 },
      { equityCents: 10_000_000, capitalCents: 10_000_000, nonDistributableReservesCents: 0, added: 0, max: 0 },
      { equityCents: 900_000_000_000, capitalCents: 500_000_000_000, nonDistributableReservesCents: 50_000_000_000, added: 1_000_000_007, max: 348_999_999_993 },
    ]
    for (const c of cases) {
      expect(maxDistributionFor({ ...base, equityCents: c.equityCents, capitalCents: c.capitalCents, nonDistributableReservesCents: c.nonDistributableReservesCents }, DAY, c.added), JSON.stringify(c)).toBe(c.max)
    }
    expect(maxDistributionFor(base, DAY)).toBeNull()
  })

  it('throws on a day before the first version held', () => {
    expect(() => legalReserveFor(base, '1990-01-01')).toThrow(RangeError)
  })
})

