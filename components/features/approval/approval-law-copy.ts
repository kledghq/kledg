/**
 * Hints of the approval form read from @kledg/law on the day of the
 * decision: written consultation of a SARL (C. com. L223-27), second
 * consultation (L223-29), quorums of the SA meetings (L225-96, L225-98),
 * recall of prior dividends (CGI art. 243 bis). No quorum, date or rate is
 * restated here: each one is the answer of the rule for that day.
 */

import { saExtraordinaryMeetingVote, saOrdinaryMeetingVote, sarlOrdinaryVote, sarlStatutesAmendment, sarlStatutesAmendmentRules, sarlWrittenConsultationAllowed } from '@kledg/law'
import { sarlFormerRuleLastFormationDay } from '@/lib/approval/votes'
import * as Cgi243Bis from '@kledg/law/Cgi_243_bis'
import { date, int, money, textInForce } from '@kledg/law/valeurs'
import { bpOf } from '@/lib/law/numbers'
import { textSource } from '@/lib/law/text-source'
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
  const source = textSource('CGI, art. 243 bis', Cgi243Bis, asOf)
  if (!source || !textInForce(Cgi243Bis, asOf)) return null
  const recall = Cgi243Bis.rappelDividendes({ dateAppreciationIn: date(asOf), dividendesDistribuesIn: money(0), revenusEligiblesIn: money(0) })
  return { exercices: int(recall.exercicesARappeler), allowance: formatBp(bpOf(recall.tauxAbattement)), source: source.label }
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
 * dissolution included (L223-30): the quorums of the 2005 rule and the
 * former majority from sarlStatutesAmendmentRules; whether the former rule
 * asks a quorum from the rule itself (`sarlStatutesAmendment` on a company
 * formed long before, no parameter function gives it). Null when
 * @kledg/law holds no version on `asOf`.
 */
export function sarlAmendmentRule(asOf: string): SarlAmendmentRule | null {
  const rules = sarlStatutesAmendmentRules({ asOf })
  if (!rules.applicable) return null
  const withoutQuorum = sarlStatutesAmendment({ asOf, decision: 'other', formedOn: '1900-01-01', totalParts: 100, presentParts: 0, votesFor: 100, secondCall: false })
  const formerLastFormationDay = sarlFormerRuleLastFormationDay(asOf)
  if (!withoutQuorum.applicable || formerLastFormationDay === null) return null
  return {
    firstCallPercent: rules.firstCallQuorumPercent,
    secondCallPercent: rules.secondCallQuorumPercent,
    formerMajorityPercent: rules.majorityEarlierPercent,
    formerWithoutQuorum: withoutQuorum.quorumMet,
    formerLastFormationDay,
    source: rules.sources[0].label,
  }
}
