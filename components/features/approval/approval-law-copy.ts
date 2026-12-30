/**
 * Hints of the approval form read from @kledg/law on the day of the
 * decision: written consultation of a SARL (C. com. L223-27), second
 * consultation (L223-29), quorums of the SA meetings (L225-96, L225-98),
 * recall of prior dividends (CGI art. 243 bis). No quorum, date or rate is
 * restated here: each one is the answer of the rule for that day.
 */

import * as Ccom_l223_27 from '@kledg/law/Ccom_l223_27'
import * as Ccom_l225_96 from '@kledg/law/Ccom_l225_96'
import * as Ccom_l225_98 from '@kledg/law/Ccom_l225_98'
import { date, textInForce, int, money } from '@kledg/law/valeurs'
import * as Cgi_243_bis from '@kledg/law/Cgi_243_bis'
import { saMeetingIn, saMeetingVote, sarlOrdinaryAdopted, sarlStatutesAmendment } from '@/lib/approval/meeting-law'
import { percentOf4 } from '@/lib/law/numbers'
import { sarlFormerRuleLastFormationDay } from '@/lib/approval/votes'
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
  if (!textInForce(Ccom_l223_27, asOf)) return NO_RULE
  const allowed = Ccom_l223_27.consultationEcrite({ dateAppreciationIn: date(asOf), statutsLeStipulentIn: true, approbationDesComptesIn: true }).permise
  const source = 'Code de commerce, art. L223-27'
  return allowed
    ? `Sans cette clause, la décision se prend en assemblée. À cette date, elle peut porter sur l'approbation des comptes (${source}).`
    : `Sans cette clause, la décision se prend en assemblée. À cette date, l'approbation des comptes ne peut pas se faire par consultation écrite (${source}).`
}

/** The majority of a second consultation of a SARL (L223-29), probed on a vote of 2 parts for, 1 against, out of 100. */
export function sarlSecondConsultationHint(asOf: string): string {
  const probe = { asOf, totalParts: 100, votesFor: 2, votesAgainst: 1, secondConsultation: true }
  const byDefault = sarlOrdinaryAdopted(probe)
  const excluded = sarlOrdinaryAdopted({ ...probe, statutesExcludeSecondConsultation: true })
  if (byDefault === null || excluded === null) return NO_RULE
  const source = 'Code de commerce, art. L223-29'
  if (byDefault && !excluded) {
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
  if (!textInForce(Ccom_l225_98, asOf) || !textInForce(Ccom_l225_96, asOf)) return null
  const probe = { asOf, voting: 100, present: 100, for: 100, against: 0, secondCall: false, listed: false }
  const ordinary = saMeetingVote(Ccom_l225_98.assembleeOrdinaire(saMeetingIn(probe)))
  const listed = saMeetingVote(Ccom_l225_98.assembleeOrdinaire(saMeetingIn({ ...probe, listed: true })))
  const first = saMeetingVote(Ccom_l225_96.assembleeExtraordinaire(saMeetingIn(probe)))
  const second = saMeetingVote(Ccom_l225_96.assembleeExtraordinaire(saMeetingIn({ ...probe, secondCall: true })))
  return {
    ordinary: formatPercent(ordinary.legalQuorumPercent),
    ordinaryPercent: ordinary.legalQuorumPercent,
    extraordinaryFirst: formatPercent(first.legalQuorumPercent),
    extraordinarySecond: formatPercent(second.legalQuorumPercent),
    extraordinaryFirstPercent: first.legalQuorumPercent,
    extraordinarySecondPercent: second.legalQuorumPercent,
    listedMayRaise: listed.statutoryQuorumAllowed,
    ordinarySource: 'Code de commerce, art. L225-98',
    extraordinarySource: 'Code de commerce, art. L225-96',
  }
}

/** How many prior exercices the minutes recall and the allowance rate of the eligible part (CGI art. 243 bis, 158, 3, 2°). */
export function priorDividendsRule(asOf: string): { exercices: number; allowance: string; source: string } | null {
  const source = textSource('CGI, art. 243 bis', Cgi_243_bis, asOf)
  if (!source || !textInForce(Cgi_243_bis, asOf)) return null
  const recall = Cgi_243_bis.rappelDividendes({ dateAppreciationIn: date(asOf), dividendesDistribuesIn: money(0), revenusEligiblesIn: money(0) })
  return { exercices: int(recall.exercicesARappeler), allowance: formatBp(bpOf(recall.tauxAbattement)), source: source.label }
}

export interface SarlAmendmentRule {
  /** Quorum of the 2005 rule, first and second call, in percent of the parts. */
  firstCallPercent: number
  secondCallPercent: number
  /** Majority of the former rule, in percent of all the parts, with no quorum. */
  formerMajorityPercent: number
  formerWithoutQuorum: boolean
  /** Last formation day under the former rule (3 August 2005), from Ccom_l223_30.modificationStatuts. */
  formerLastFormationDay: string
  source: string
}

/**
 * Quorums and majority of a decision amending the statuts of a SARL, early
 * dissolution included (L223-30): the quorums of the 2005 rule and the
 * former majority, and whether the former rule asks a quorum, from
 * `Ccom_l223_30.modificationStatuts` (on a company formed on the day, and
 * on one formed long before). Null when
 * @kledg/law holds no version on `asOf`.
 */
export function sarlAmendmentRule(asOf: string): SarlAmendmentRule | null {
  // The quorums and majorities of al. 2 and 3 on a company formed on `asOf`; whether the former rule asks a quorum on one formed long before
  const rules = sarlStatutesAmendment({ asOf, formedOn: asOf, totalParts: 100, presentParts: 100, votesFor: 100 })
  const withoutQuorum = sarlStatutesAmendment({ asOf, formedOn: '1900-01-01', totalParts: 100, presentParts: 0, votesFor: 100, secondCall: false })
  const formerLastFormationDay = sarlFormerRuleLastFormationDay(asOf)
  if (rules === null || withoutQuorum === null || formerLastFormationDay === null) return null
  return {
    firstCallPercent: percentOf4(rules.quorumPremiereConvocation),
    secondCallPercent: percentOf4(rules.quorumDeuxiemeConvocation),
    formerMajorityPercent: percentOf4(rules.majoriteRegimeAnterieur),
    formerWithoutQuorum: withoutQuorum.quorumAtteint,
    formerLastFormationDay,
    source: 'Code de commerce, art. L223-30',
  }
}
