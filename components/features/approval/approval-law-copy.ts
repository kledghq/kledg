/**
 * Hints of the approval form read from @kledg/law on the day of the
 * decision: written consultation of a SARL (C. com. L223-27), second
 * consultation (L223-29), quorums of the SA meetings (L225-96, L225-98),
 * recall of prior dividends (CGI art. 243 bis). No quorum, date or rate is
 * restated here: each one is the answer of the rule for that day.
 */

import { priorDividendsRecall, saExtraordinaryMeetingVote, saOrdinaryMeetingVote, sarlOrdinaryVote, sarlStatutesAmendment, sarlWrittenConsultationAllowed } from '@kledg/law'
import { sarlFormerRuleLastFormationDay } from '@/lib/approval/votes'
import { formatBp, formatPercent, lawToday } from '@/lib/utils/law-format'

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/** The day the rules are read on: the day of the decision when typed, else today. */
export function decisionDay(date: string | null | undefined): string {
  return date && ISO_DAY.test(date) ? date : lawToday()
}

const NO_RULE = "Kledg ne connaît pas la règle à cette date."

/** Whether a SARL may approve its accounts by written consultation on `asOf` (L223-27). */
export function sarlWrittenConsultationHint(asOf: string): string {
  const rule = sarlWrittenConsultationAllowed({ asOf, statutesAllowIt: true, accountsApproval: true })
  if (!rule.applicable) return NO_RULE
  return rule.allowed
    ? `Sans cette clause, la décision se prend en assemblée. À cette date, elle peut porter sur l'approbation des comptes (${rule.sources[0].label}).`
    : `Sans cette clause, la décision se prend en assemblée. À cette date, l'approbation des comptes ne peut pas se faire par consultation écrite (${rule.sources[0].label}).`
}

/** The majority of a second consultation of a SARL (L223-29), probed on a vote of 2 parts for, 1 against, out of 100. */
export function sarlSecondConsultationHint(asOf: string): string {
  const probe = { asOf, totalParts: 100, votesFor: 2, votesAgainst: 1, secondConsultation: true }
  const byDefault = sarlOrdinaryVote(probe)
  const excluded = sarlOrdinaryVote({ ...probe, statutesExcludeSecondConsultation: true })
  if (!byDefault.applicable || !excluded.applicable) return NO_RULE
  const source = byDefault.sources[0].label
  if (byDefault.adopted && !excluded.adopted) {
    return `Sauf stipulation contraire des statuts, la deuxième consultation se décide à la majorité des votes émis. Si les statuts l'écartent, il faut encore plus de la moitié des parts sociales (${source}).`
  }
  return `La deuxième consultation demande plus de la moitié des parts sociales (${source}).`
}

export interface SaQuorums {
  /** Ordinary meeting, first call, "20 %". */
  ordinary: string
  ordinaryPercent: number
  /** Extraordinary meeting, first and second call. */
  extraordinaryFirst: string
  extraordinarySecond: string
  extraordinaryFirstPercent: number
  extraordinarySecondPercent: number
  /** The statuts of a listed company may raise the quorum on `asOf`. */
  listedMayRaise: boolean
  ordinarySource: string
  extraordinarySource: string
}

/** Legal quorums of the SA meetings on `asOf` (L225-96, L225-98), null when @kledg/law holds no version. */
export function saQuorums(asOf: string): SaQuorums | null {
  const probe = { asOf, votingShares: 100, presentShares: 100, votesFor: 100, votesAgainst: 0 }
  const ordinary = saOrdinaryMeetingVote(probe)
  const listed = saOrdinaryMeetingVote({ ...probe, listed: true })
  const first = saExtraordinaryMeetingVote(probe)
  const second = saExtraordinaryMeetingVote({ ...probe, secondCall: true })
  if (!ordinary.applicable || !listed.applicable || !first.applicable || !second.applicable) return null
  return {
    ordinary: formatPercent(ordinary.legalQuorumPercent),
    ordinaryPercent: ordinary.legalQuorumPercent,
    extraordinaryFirst: formatPercent(first.legalQuorumPercent),
    extraordinarySecond: formatPercent(second.legalQuorumPercent),
    extraordinaryFirstPercent: first.legalQuorumPercent,
    extraordinarySecondPercent: second.legalQuorumPercent,
    listedMayRaise: listed.statutoryQuorumAllowed,
    ordinarySource: ordinary.sources[0].label,
    extraordinarySource: first.sources[0].label,
  }
}

/** How many prior exercices the minutes recall and the allowance rate of the eligible part (CGI art. 243 bis, 158, 3, 2°). */
export function priorDividendsRule(asOf: string): { exercices: number; allowance: string; source: string } | null {
  const recall = priorDividendsRecall({ asOf, distributedCents: 0, eligibleCents: 0 })
  if (!recall.applicable) return null
  return { exercices: recall.exercices, allowance: formatBp(recall.allowanceBp), source: recall.sources[0].label }
}

export interface SarlAmendmentRule {
  /** Quorum of the 2005 rule, first and second call, in percent of the parts. */
  firstCallPercent: number
  secondCallPercent: number
  /** Majority of the former rule, in percent of all the parts, with no quorum. */
  formerMajorityPercent: number
  formerWithoutQuorum: boolean
  /** Last formation day under the former rule (3 August 2005), from sarlStatutesAmendment. */
  formerLastFormationDay: string
  source: string
}

/**
 * Quorums and majority of a decision amending the statuts of a SARL, early
 * dissolution included (L223-30, `sarlStatutesAmendment`), found by asking
 * the rule on 100 parts: a company formed long after 2005 for the quorums, a
 * company formed long before (with no option for the 2005 rule) for the
 * former majority. Null when @kledg/law holds no version on `asOf`.
 */
export function sarlAmendmentRule(asOf: string): SarlAmendmentRule | null {
  const ask = (formedOn: string, presentParts: number, votesFor: number, secondCall = false) =>
    sarlStatutesAmendment({ asOf, decision: 'other', formedOn, totalParts: 100, presentParts, votesFor, secondCall })
  const recent = asOf
  const former = '1900-01-01'
  const lowest = (met: (n: number) => boolean) => {
    for (let n = 0; n <= 100; n += 1) if (met(n)) return n
    return null
  }
  const probe = ask(recent, 100, 100)
  if (!probe.applicable) return null
  const firstCall = lowest((n) => { const r = ask(recent, n, n); return r.applicable && r.quorumMet })
  const secondCall = lowest((n) => { const r = ask(recent, n, n, true); return r.applicable && r.quorumMet })
  const formerMajority = lowest((n) => { const r = ask(former, 100, n); return r.applicable && r.adopted })
  const withoutQuorum = ask(former, 0, 100)
  const formerLastFormationDay = sarlFormerRuleLastFormationDay(asOf)
  if (firstCall === null || secondCall === null || formerMajority === null || !withoutQuorum.applicable || formerLastFormationDay === null) return null
  return {
    firstCallPercent: firstCall,
    secondCallPercent: secondCall,
    formerMajorityPercent: formerMajority,
    formerWithoutQuorum: withoutQuorum.quorumMet,
    formerLastFormationDay,
    source: probe.sources[0].label,
  }
}
