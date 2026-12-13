/**
 * The decision on an early dissolution after a loss of half the capital
 * (issue #52; C. com. L223-42, L225-248): an extraordinary decision, at the
 * majority required to amend the statuts (L223-30 for a SARL, L225-96 for a
 * SA), added to the approval only when the equity is below half the share
 * capital, with its publication in the filing checklist.
 */

import { describe, expect, it } from 'vitest'
import { buildApprovalPack } from '../pack'
import { buildDocument } from '../documents/build'
import { renderMarkdown } from '../documents/markdown'
import { regimeOf } from '../legal-regime'
import { extraordinaryOutcome, extraordinaryQuorumPercent, type VoteContext } from '../votes'
import { complete, contextFor } from './fixtures'

const context = (over: Partial<VoteContext> = {}): VoteContext => ({ totalVotes: 1000, presentVotes: 1000, secondCall: false, statutoryRule: null, ...over })
const vote = (f: number, against = 0, abstain = 0) => ({ unanimous: false, for: f, against, abstain })

describe('extraordinaryOutcome', () => {
  it('SARL: a quarter of the parts present on first call, a fifth on second, two thirds of the present parts (L223-30)', () => {
    const sarl = regimeOf('SARL', '2026-06-30')
    expect(extraordinaryOutcome(sarl, context({ presentVotes: 249 }), vote(249))).toMatchObject({ adopted: false, quorumMet: false })
    expect(extraordinaryOutcome(sarl, context({ presentVotes: 200, secondCall: true }), vote(200))).toMatchObject({ adopted: true, quorumMet: true })
    // 600 present: 400 is two thirds, 399 is not; abstentions count against
    expect(extraordinaryOutcome(sarl, context({ presentVotes: 600 }), vote(400, 100, 100)).adopted).toBe(true)
    expect(extraordinaryOutcome(sarl, context({ presentVotes: 600 }), vote(399, 0, 201)).adopted).toBe(false)
  })

  it('SARL formed before 3 August 2005 without the unanimous option: three quarters of all the parts, no quorum (L223-30 al. 2 and 4)', () => {
    const sarl = regimeOf('SARL', '2026-06-30')
    // 200 present: no quorum needed, but 200 parts are not three quarters of 1000
    expect(extraordinaryOutcome(sarl, context({ presentVotes: 200, sarlBefore2005: true }), vote(200))).toMatchObject({ adopted: false, quorumMet: true })
    // Two thirds of the present parts are not enough: 600 present, 500 for
    expect(extraordinaryOutcome(sarl, context({ presentVotes: 600 }), vote(500, 100)).adopted).toBe(true)
    expect(extraordinaryOutcome(sarl, context({ presentVotes: 600, sarlBefore2005: true }), vote(500, 100)).adopted).toBe(false)
    expect(extraordinaryOutcome(sarl, context({ presentVotes: 800, sarlBefore2005: true }), vote(750, 50)).adopted).toBe(true)
    expect(extraordinaryOutcome(sarl, context({ presentVotes: 800, sarlBefore2005: true }), vote(749, 51)).adopted).toBe(false)
    // The pack passes the flag for a SARL only
    const pack = (form: string) =>
      buildApprovalPack(contextFor(form, { equityCents: 300_000 }), complete({ sarlBefore2005: true, votes: { continuation: { for: 700, against: 300 } } })).resolutions.find((r) => r.id === 'continuation')?.outcome.adopted
    expect(pack('SARL')).toBe(false)
  })

  it('SA: two thirds of the votes cast, abstentions left out (L225-96)', () => {
    const sa = regimeOf('SA', '2026-06-30')
    expect(extraordinaryOutcome(sa, context({ presentVotes: 300 }), vote(200, 100, 0)).adopted).toBe(true)
    expect(extraordinaryOutcome(sa, context({ presentVotes: 300 }), vote(199, 100, 1)).adopted).toBe(false)
    expect(extraordinaryOutcome(sa, context({ presentVotes: 300 }), vote(100, 0, 200)).adopted).toBe(true)
  })

  it('SA before 21 July 2019: two thirds of the votes of the shareholders present, an abstention counting against (GAPS 127)', () => {
    const sa = regimeOf('SA', '2026-06-30')
    // 300 present: 100 for and 200 abstentions is two thirds of the votes cast, not of the votes present
    expect(extraordinaryOutcome(sa, context({ presentVotes: 300, decisionDay: '2019-07-20' }), vote(100, 0, 200)).adopted).toBe(false)
    expect(extraordinaryOutcome(sa, context({ presentVotes: 300, decisionDay: '2019-07-21' }), vote(100, 0, 200)).adopted).toBe(true)
    expect(extraordinaryOutcome(sa, context({ presentVotes: 300, decisionDay: '2019-07-20' }), vote(200, 0, 100)).adopted).toBe(true)
    // Before the first version the law holds, Kledg does not decide
    expect(extraordinaryOutcome(sa, context({ presentVotes: 300, decisionDay: '2009-03-31' }), vote(300))).toMatchObject({ adopted: null, quorumMet: null })
  })

  it('SA and SARL: the higher quorums of the statuts replace the quarter and the fifth (GAPS 57; L225-96 al. 2, L223-30 al. 3)', () => {
    const sa = regimeOf('SA', '2026-06-30')
    const sarl = regimeOf('SARL', '2026-06-30')
    const statutes = { firstCallPercent: 50, secondCallPercent: 33.34 }
    for (const regime of [sa, sarl]) {
      // First call: 499 of 1 000 present is below the half the statuts ask, 500 reaches it
      expect(extraordinaryOutcome(regime, context({ presentVotes: 499, extraordinaryStatutoryQuorum: statutes }), vote(499))).toMatchObject({ adopted: false, quorumMet: false })
      expect(extraordinaryOutcome(regime, context({ presentVotes: 500, extraordinaryStatutoryQuorum: statutes }), vote(500))).toMatchObject({ adopted: true, quorumMet: true })
      // Second call: its own statutory quorum (33,34 %), not the one of the first call
      expect(extraordinaryOutcome(regime, context({ presentVotes: 333, secondCall: true, extraordinaryStatutoryQuorum: statutes }), vote(333)).quorumMet).toBe(false)
      expect(extraordinaryOutcome(regime, context({ presentVotes: 334, secondCall: true, extraordinaryStatutoryQuorum: statutes }), vote(334)).quorumMet).toBe(true)
      // Without a clause, or with one of the other call only: the legal quorum
      expect(extraordinaryOutcome(regime, context({ presentVotes: 250, extraordinaryStatutoryQuorum: { firstCallPercent: null, secondCallPercent: 40 } }), vote(250)).quorumMet).toBe(true)
      expect(extraordinaryOutcome(regime, context({ presentVotes: 249, extraordinaryStatutoryQuorum: null }), vote(249)).quorumMet).toBe(false)
    }
    expect(extraordinaryQuorumPercent({ secondCall: false })).toBe(25)
    expect(extraordinaryQuorumPercent({ secondCall: true })).toBe(20)
    expect(extraordinaryQuorumPercent({ secondCall: false, extraordinaryStatutoryQuorum: statutes })).toBe(50)
    // A listed SA could not raise its quorums until 31 December 2020 (L225-96 al. 2)
    expect(extraordinaryQuorumPercent({ secondCall: false, extraordinaryStatutoryQuorum: statutes, saListed: true, decisionDay: '2020-12-31' })).toBe(25)
    expect(extraordinaryQuorumPercent({ secondCall: false, extraordinaryStatutoryQuorum: statutes, saListed: true, decisionDay: '2021-01-01' })).toBe(50)
    expect(extraordinaryOutcome(sa, context({ presentVotes: 400, extraordinaryStatutoryQuorum: statutes, saListed: true, decisionDay: '2020-06-30' }), vote(400))).toMatchObject({ quorumMet: true, adopted: true })
    // The minutes name the quorum of the statuts when it is the one missed
    expect(extraordinaryOutcome(sa, context({ presentVotes: 400, extraordinaryStatutoryQuorum: statutes }), vote(400)).wording).toMatch(/quorum de 50\u00a0% fixé par les statuts/)
    expect(extraordinaryOutcome(sa, context({ presentVotes: 200 }), vote(200)).wording).toMatch(/^Le quorum requis pour une décision extraordinaire/)
    // Shares above 2^31: the quorum is still exact
    const big = { totalVotes: 10_000_000_000, extraordinaryStatutoryQuorum: { firstCallPercent: 30, secondCallPercent: null } }
    expect(extraordinaryOutcome(sa, context({ ...big, presentVotes: 2_999_999_999 }), vote(2_999_999_999)).quorumMet).toBe(false)
    expect(extraordinaryOutcome(sa, context({ ...big, presentVotes: 3_000_000_000 }), vote(3_000_000_000)).quorumMet).toBe(true)
    // The legal quorum of L223-30 al. 3: a quarter of the parts on first call, a fifth on second call
    for (const secondCall of [false, true]) {
      for (const presentParts of [199, 200, 249, 250]) {
        const quorum = presentParts * 100 >= (secondCall ? 20 : 25) * 1000
        expect(extraordinaryOutcome(sarl, context({ presentVotes: presentParts, secondCall }), vote(presentParts)).quorumMet, `${presentParts} ${secondCall}`).toBe(quorum)
      }
    }
  })

  it('the pack reads the quorum of the statuts for an SA and a SARL under the 2005 rule only', () => {
    const outcome = (form: string, patch: Parameters<typeof complete>[0] = {}) =>
      buildApprovalPack(
        contextFor(form, { equityCents: 300_000 }),
        complete({
          attendance: [
            { shareholderId: 'h1', status: 'absent' },
            { shareholderId: 'h2', status: 'present' },
          ],
          extraordinaryStatutoryQuorum: { firstCallPercent: 50 },
          votes: { continuation: { for: 400, against: 0 } },
          ...patch,
        }),
      ).resolutions.find((r) => r.id === 'continuation')?.outcome
    // 400 of 1 000 present: above the legal quarter, below the half of the statuts
    expect(outcome('SA')).toMatchObject({ quorumMet: false, adopted: false })
    expect(outcome('SARL')).toMatchObject({ quorumMet: false, adopted: false })
    expect(outcome('SARL', { extraordinaryStatutoryQuorum: {} })).toMatchObject({ quorumMet: true, adopted: true })
    // A SARL under the former rule has no quorum (L223-30 al. 2): the clause is not read
    expect(outcome('SARL', { sarlBefore2005: true })).toMatchObject({ quorumMet: true })
    // The schema refuses a quorum of the statuts below the legal one
    expect(() => complete({ extraordinaryStatutoryQuorum: { firstCallPercent: 24 } })).toThrow()
    expect(() => complete({ extraordinaryStatutoryQuorum: { secondCallPercent: 19 } })).toThrow()
    expect(() => complete({ saStatutoryQuorumPercent: 19 })).toThrow()
    // A day that is not a calendar day is refused before the law reads it
    expect(() => complete({ meeting: { ...complete().meeting, date: '2026-02-30' } })).toThrow(/Date invalide/)
  })

  it('SAS: decided only when unanimous, otherwise left to the statuts; sole partner decides alone', () => {
    const sas = regimeOf('SAS', '2026-06-30')
    expect(extraordinaryOutcome(sas, context(), vote(1000)).adopted).toBe(true)
    expect(extraordinaryOutcome(sas, context(), vote(900, 100)).adopted).toBeNull()
    expect(extraordinaryOutcome(regimeOf('SASU', '2026-06-30'), context(), undefined).adopted).toBe(true)
  })
})

describe('approval pack and documents', () => {
  it('adds the resolution, the mixed meeting and the publication only when the equity is below half the capital', () => {
    const below = buildApprovalPack(contextFor('SARL', { equityCents: 300_000 }), complete({ votes: { continuation: { unanimous: true } } }))
    expect(below.resolutions.map((r) => r.id)).toEqual(['approval', 'agreements', 'allocation', 'continuation', 'powers'])
    expect(below.resolutions.find((r) => r.id === 'continuation')?.outcome.adopted).toBe(true)
    expect(below.decisionTitle).toBe("Procès-verbal de l'assemblée générale mixte (ordinaire annuelle et extraordinaire)")
    expect(below.publication.items.some((i) => i.text.startsWith('Décision sur la dissolution anticipée'))).toBe(true)

    const above = buildApprovalPack(contextFor('SARL'), complete())
    expect(above.resolutions.map((r) => r.id)).not.toContain('continuation')
    expect(above.decisionTitle).toBe("Procès-verbal de l'assemblée générale ordinaire annuelle")
  })

  it('words the decision with the equity, the article and the restoration deadline', () => {
    const ctx = contextFor('SARL', { equityCents: 300_000 })
    const d = complete({ votes: { continuation: { unanimous: true } } })
    const md = renderMarkdown(buildDocument('decision', { context: ctx, details: d, pack: buildApprovalPack(ctx, d) }))
    expect(md).toMatch(/dissolution anticipée/)
    expect(md).toMatch(/L\. 223-42/)
    expect(md).toMatch(/31 décembre 2028/)
  })
})
