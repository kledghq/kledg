/**
 * Quorum and majority wording of the approval decisions (lib/approval/votes.ts).
 * Sources: C. com. L223-29 (SARL), L225-98 (SA), L227-9 (SAS), C. civ. 1852
 * (unanimity by default in a société civile), L223-31 and L227-9 (sole).
 */

import { describe, expect, it } from 'vitest'
import { regimeOf } from '../legal-regime'
import { majorityRuleText, quorumMet, voteOutcome, type VoteContext } from '../votes'

const ctx = (patch: Partial<VoteContext> = {}): VoteContext => ({ totalVotes: 1000, presentVotes: 1000, secondCall: false, statutoryRule: null, ...patch })
const vote = (f: number, against = 0, abstain = 0) => ({ unanimous: false, for: f, against, abstain })

describe('SARL (L223-29)', () => {
  const sarl = regimeOf('SARL', '2026-06-30')
  it('needs more than half of all the parts on a first consultation, whoever attends', () => {
    expect(voteOutcome(sarl, ctx({ presentVotes: 700 }), vote(500, 200)).adopted).toBe(false)
    expect(voteOutcome(sarl, ctx({ presentVotes: 700 }), vote(501, 199)).adopted).toBe(true)
    expect(majorityRuleText(sarl, ctx())).toMatch(/plus de la moitié des parts sociales \(Code de commerce, art\. L223-29\)/)
  })
  it('takes the majority of the votes cast on a second consultation', () => {
    const outcome = voteOutcome(sarl, ctx({ presentVotes: 300, secondCall: true }), vote(200, 100))
    expect(outcome.adopted).toBe(true)
    expect(outcome.wording).toBe('Cette résolution, mise aux voix, est adoptée par 200 voix pour, 100 voix contre et 0 abstention.')
    expect(majorityRuleText(sarl, ctx({ secondCall: true }))).toMatch(/majorité des votes émis/)
  })
  it('says a rejected resolution is rejected', () => {
    expect(voteOutcome(sarl, ctx(), vote(400, 600, 2)).wording).toBe('Cette résolution, mise aux voix, est rejetée par 400 voix pour, 600 voix contre et 2 abstentions.')
  })
})

describe('SA (L225-98)', () => {
  const sa = regimeOf('SA', '2026-06-30')
  it('needs one fifth of the voting shares on first call and nothing on second call', () => {
    expect(quorumMet(sa, ctx({ presentVotes: 199 }))).toBe(false)
    expect(quorumMet(sa, ctx({ presentVotes: 200 }))).toBe(true)
    expect(quorumMet(sa, ctx({ presentVotes: 10, secondCall: true }))).toBe(true)
    const noQuorum = voteOutcome(sa, ctx({ presentVotes: 100 }), vote(100))
    expect(noQuorum).toMatchObject({ adopted: false, quorumMet: false })
    expect(noQuorum.wording).toMatch(/quorum requis n'étant pas atteint/)
    expect(majorityRuleText(sa, ctx())).toMatch(/cinquième des actions ayant le droit de vote/)
  })
  it('counts the votes cast only: abstentions do not count against', () => {
    expect(voteOutcome(sa, ctx({ presentVotes: 400 }), vote(150, 100, 150)).adopted).toBe(true)
    expect(voteOutcome(sa, ctx({ presentVotes: 400 }), vote(100, 100, 200)).adopted).toBe(false)
  })
})

describe('SAS (statuts, L227-9) and SCI (C. civ. 1852)', () => {
  const sas = regimeOf('SAS', '2026-06-30')
  const sci = regimeOf('SCI', '2026-06-30')
  it('does not decide a SAS vote without the rule of the statuts', () => {
    expect(voteOutcome(sas, ctx(), vote(600, 400)).adopted).toBeNull()
    expect(majorityRuleText(sas, ctx())).toMatch(/conditions de quorum et de majorité prévues par les statuts \(C\. com\. art\. L\. 227-9\)/)
  })
  it('applies the majority, base and quorum of the statuts', () => {
    const rule = { kind: 'majority' as const, base: 'present' as const, percent: 66, quorumPercent: 50, article: '18' }
    expect(voteOutcome(sas, ctx({ statutoryRule: rule, presentVotes: 600 }), vote(400, 200)).adopted).toBe(true)
    expect(voteOutcome(sas, ctx({ statutoryRule: rule, presentVotes: 600 }), vote(390, 210)).adopted).toBe(false)
    expect(voteOutcome(sas, ctx({ statutoryRule: rule, presentVotes: 400 }), vote(400)).quorumMet).toBe(false)
    expect(majorityRuleText(sas, ctx({ statutoryRule: rule }))).toBe(
      "Les décisions sont prises à plus de 66 % des voix des associés présents ou représentés, avec un quorum de 50 % des voix, conformément à l'article 18 des statuts.",
    )
  })
  it('requires every associé of a société civile when the statuts are silent', () => {
    expect(voteOutcome(sci, ctx({ presentVotes: 1000 }), { unanimous: true, for: 0, against: 0, abstain: 0 }).adopted).toBe(true)
    expect(voteOutcome(sci, ctx({ presentVotes: 600 }), { unanimous: true, for: 0, against: 0, abstain: 0 }).adopted).toBe(false)
    expect(majorityRuleText(sci, ctx())).toMatch(/unanimité des associés à défaut \(C\. civ\. art\. 1852\)/)
  })
  it('reads the unanimity rule of the statuts as every associé of the company', () => {
    const rule = { kind: 'unanimity' as const, base: 'cast' as const, percent: 50, quorumPercent: null, article: null }
    expect(voteOutcome(sas, ctx({ statutoryRule: rule, presentVotes: 900 }), vote(900)).adopted).toBe(false)
    expect(voteOutcome(sas, ctx({ statutoryRule: rule }), vote(1000)).adopted).toBe(true)
  })
})

describe('associé unique (L223-31, L227-9)', () => {
  it('is always a decision of the associé unique, without vote or quorum', () => {
    for (const form of ['EURL', 'SASU'] as const) {
      const outcome = voteOutcome(regimeOf(form, '2026-06-30'), ctx(), undefined)
      expect(outcome).toEqual({ adopted: true, quorumMet: true, wording: "Cette décision est prise par l'associé unique." })
      expect(majorityRuleText(regimeOf(form, '2026-06-30'), ctx())).toMatch(/associé unique exerce/)
    }
  })
})

it('leaves the outcome open until votes are entered', () => {
  expect(voteOutcome(regimeOf('SARL', '2026-06-30'), ctx(), undefined).adopted).toBeNull()
  expect(voteOutcome(regimeOf('SARL', '2026-06-30'), ctx(), vote(0)).adopted).toBeNull()
  expect(voteOutcome(regimeOf('SARL', '2026-06-30'), ctx({ totalVotes: 0 }), vote(10)).adopted).toBeNull()
})

/**
 * GAPS 57. votes.ts calls the Catala rules of @kledg/law; the expectations
 * below are the rules of the texts.
 * C. com. L223-29 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000038799356),
 * L225-98 (LEGIARTI000042339455; wording of 2009: LEGIARTI000020148456),
 * C. civ. 1852 (LEGIARTI000006444292).
 */
describe('votes: dated SA majority, statutory clauses, unanimity by head (GAPS 57)', () => {
  const sarl = regimeOf('SARL', '2026-06-30')
  const sa = regimeOf('SA', '2026-06-30')
  const sci = regimeOf('SCI', '2026-06-30')

  it('SARL: a clause of the statuts sets the second consultation rule aside (L223-29 al. 2)', () => {
    const excluded = ctx({ presentVotes: 400, secondCall: true, statutesExcludeSecondConsultation: true })
    expect(voteOutcome(sarl, excluded, vote(300, 100)).adopted).toBe(false)
    expect(voteOutcome(sarl, excluded, vote(501, 0)).adopted).toBe(true)
    expect(majorityRuleText(sarl, excluded)).toMatch(/les statuts écartant la règle de la majorité des votes émis.*plus de la moitié des parts sociales \(Code de commerce, art\. L223-29\)/)
    for (const secondConsultation of [false, true]) {
      for (const statutesExcludeSecondConsultation of [false, true]) {
        for (const [f, a] of [[300, 100], [500, 500], [501, 499], [100, 300], [501, 0], [1, 0]] as const) {
          // More than half of the 1 000 parts; on a second consultation more for than against, unless the statuts set it aside
          const adopted = secondConsultation && !statutesExcludeSecondConsultation ? f > a : f * 2 > 1000
          const ours = voteOutcome(sarl, ctx({ presentVotes: f + a, secondCall: secondConsultation, statutesExcludeSecondConsultation, decisionDay: '2026-06-15' }), vote(f, a))
          expect(ours.adopted, `${secondConsultation} ${statutesExcludeSecondConsultation} ${f} ${a}`).toBe(adopted)
        }
      }
    }
  })

  it('SA: before 21 July 2019 an abstention counts against (majority of the votes present or represented)', () => {
    // 600 votes present: 290 for, 100 against, 210 abstentions
    expect(voteOutcome(sa, ctx({ presentVotes: 600, decisionDay: '2019-07-20' }), vote(290, 100, 210)).adopted).toBe(false)
    expect(voteOutcome(sa, ctx({ presentVotes: 600, decisionDay: '2019-07-21' }), vote(290, 100, 210)).adopted).toBe(true)
    expect(voteOutcome(sa, ctx({ presentVotes: 600, decisionDay: null }), vote(290, 100, 210)).adopted).toBe(true)
    expect(majorityRuleText(sa, ctx({ decisionDay: '2019-06-28' }))).toMatch(/majorité des voix dont disposent les actionnaires présents ou représentés/)
    expect(majorityRuleText(sa, ctx({ decisionDay: '2019-07-21' }))).toMatch(/majorité des voix exprimées/)
    for (const asOf of ['2018-06-30', '2019-07-20', '2019-07-21', '2020-12-31', '2021-01-01', '2026-06-15']) {
      for (const secondCall of [false, true]) {
        for (const [present, f, a] of [[600, 290, 100], [600, 300, 100], [600, 301, 299], [199, 199, 0], [200, 101, 99], [200, 100, 100], [1000, 500, 0], [1000, 501, 0]] as const) {
          // A fifth of the 1 000 voting shares on first call; votes cast from 21 July 2019, votes present before
          const quorum = secondCall || present * 5 >= 1000
          const adopted = asOf >= '2019-07-21' ? f > a : f * 2 > present
          const ours = voteOutcome(sa, ctx({ presentVotes: present, secondCall, decisionDay: asOf }), vote(f, a, present - f - a))
          expect(ours.quorumMet, `${asOf} ${secondCall} ${present}`).toBe(quorum)
          // Without quorum nothing is put to the vote
          expect(ours.adopted, `${asOf} ${secondCall} ${present} ${f} ${a}`).toBe(quorum && adopted)
        }
      }
    }
  })

  it('SA: a higher quorum of the statuts applies on first call only (L225-98 al. 2)', () => {
    const quarter = ctx({ presentVotes: 240, saStatutoryQuorumPercent: 25 })
    expect(quorumMet(sa, quarter)).toBe(false)
    expect(quorumMet(sa, { ...quarter, presentVotes: 250 })).toBe(true)
    expect(quorumMet(sa, { ...quarter, secondCall: true })).toBe(true)
    // A lower figure never goes under the legal fifth
    expect(quorumMet(sa, ctx({ presentVotes: 199, saStatutoryQuorumPercent: 10 }))).toBe(false)
    expect(majorityRuleText(sa, quarter)).toMatch(/au moins 25\u00a0%, quorum fixé par les statuts, des actions ayant le droit de vote/)
    expect(majorityRuleText(sa, ctx())).toMatch(/au moins le cinquième des actions/)
  })

  it('SA listed on a regulated market: the quorum of the statuts applies from 2021 only (GAPS 127)', () => {
    const listed = ctx({ presentVotes: 240, saStatutoryQuorumPercent: 25, saListed: true })
    expect(quorumMet(sa, { ...listed, decisionDay: '2020-12-31' })).toBe(true)
    expect(quorumMet(sa, { ...listed, decisionDay: '2021-01-01' })).toBe(false)
    expect(quorumMet(sa, { ...listed, saListed: false, decisionDay: '2020-12-31' })).toBe(false)
    expect(majorityRuleText(sa, { ...listed, decisionDay: '2020-12-31' })).toMatch(/au moins le cinquième des actions/)
    // Before the first version the law holds: no quorum decided
    expect(quorumMet(sa, { ...listed, decisionDay: '2009-03-31' })).toBeNull()
  })

  it('SCI, statuts silent: every associé takes part and votes for (C. civ. 1852)', () => {
    const heads = (presentHolders: number, presentVotes: number) => ctx({ totalHolders: 3, presentHolders, presentVotes })
    expect(voteOutcome(sci, heads(3, 1000), vote(1000)).adopted).toBe(true)
    expect(voteOutcome(sci, heads(3, 1000), { unanimous: true, for: 0, against: 0, abstain: 0 }).adopted).toBe(true)
    expect(voteOutcome(sci, heads(2, 900), { unanimous: true, for: 0, against: 0, abstain: 0 }).adopted).toBe(false)
    expect(voteOutcome(sci, heads(3, 1000), vote(900, 0, 100)).adopted).toBe(false)
    // An associé without a vote entered still counts by head: all the votes do not make the unanimity
    expect(voteOutcome(sci, ctx({ totalHolders: 3, presentHolders: 2, presentVotes: 1000 }), vote(1000)).adopted).toBe(false)
    for (const associatesFor of [2, 3]) {
      expect(voteOutcome(sci, heads(associatesFor, associatesFor * 300), { unanimous: true, for: 0, against: 0, abstain: 0 }).adopted).toBe(associatesFor === 3)
    }
  })
})

