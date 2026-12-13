/**
 * Quorum and majority of the approval decisions, and their French wording
 * in the minutes. Pure. Votes are counted in votes, one per part or share
 * (statutory double voting rights are not modelled: enter the votes as cast).
 *
 * - SARL: adopted by associés holding more than half of the parts; on a
 *   second consultation, by the majority of the votes cast, unless the
 *   statuts say otherwise (C. com. L223-29 al. 2, LEGIARTI000038799356:
 *   `statutesExcludeSecondConsultation` keeps the first rule). Remote
 *   participants are not counted when the assembly decides on the accounts,
 *   whatever the statuts say (L223-27 al. 3, LEGIARTI000049720548): the pack
 *   leaves them out of the votes present.
 * - SA: quorum of one fifth of the voting shares on first call, or the
 *   higher quorum of the statuts, none on second call (L225-98 al. 2,
 *   LEGIARTI000042339455). Majority of the votes cast, abstentions, blank
 *   and void votes not counted, for a meeting held from 21 July 2019
 *   (loi n° 2019-744); before, majority of the votes of the shareholders
 *   present or represented, an abstention counting against (L225-98 al. 3,
 *   wording of 2009, LEGIARTI000020148456).
 * - Extraordinary decisions (the early dissolution): the legal quorums of
 *   L225-96 al. 2 (SA, LEGIARTI000042339458) and L223-30 al. 3 (SARL under
 *   the 2005 rule, LEGIARTI000038799345) are a quarter on first call and a
 *   fifth on second call; both texts let the statuts set higher quorums,
 *   read from `extraordinaryStatutoryQuorum`. The higher majority the
 *   statuts of a SARL may set (same al. 3) is not modelled.
 * - SAS and SCI: the rule of the statuts (L227-9; C. civ. 1853), unanimity
 *   of the associés, counted by head, when the statuts of a société civile
 *   are silent (C. civ. 1852, LEGIARTI000006444292).
 * - EURL and SASU: the associé unique decides alone (L223-31, L227-9).
 *
 * The outcomes are the Catala rules of @kledg/law (`sarlOrdinaryVote`,
 * `saOrdinaryMeetingVote`, `civilCompanyDecision`, `sarlStatutesAmendment`)
 * read on the day of the decision (today when not given). On a day before
 * the first version they hold, Kledg does not decide (`adopted` null). The
 * quorums the statuts may raise and the SA extraordinary decision are
 * Kledg's.
 */

import { civilCompanyDecision, saOrdinaryMeetingVote, sarlOrdinaryVote, sarlStatutesAmendment } from '@kledg/law'
import type { ApprovalRegime } from './legal-regime'
import type { ApprovalDetails, VoteInput } from './schemas'

export interface VoteContext {
  /** Votes of every holder of the company. */
  totalVotes: number
  /** Votes of the holders present, represented or taking part remotely. */
  presentVotes: number
  secondCall: boolean
  statutoryRule: ApprovalDetails['statutoryRule']
  /** SARL formed on or before 3 August 2005 (the day loi n° 2005-882 was published) under the former rule of L223-30 al. 2. */
  sarlBefore2005?: boolean
  /** Day of the decision (yyyy-mm-dd): picks the SA majority rule; null or absent: the rule in force now. */
  decisionDay?: string | null
  /** SARL: the statuts set aside the second consultation rule of L223-29 al. 2. */
  statutesExcludeSecondConsultation?: boolean
  /** SA: quorum of the statuts on first call, in percent of the voting shares, when higher than one fifth (L225-98 al. 2). */
  saStatutoryQuorumPercent?: number | null
  /** SA and SARL under the 2005 rule: quorums of the statuts for extraordinary decisions, in percent, when higher than the legal ones (L225-96 al. 2, L223-30 al. 3). */
  extraordinaryStatutoryQuorum?: { firstCallPercent: number | null; secondCallPercent: number | null } | null
  /** Société civile: associés of the company and those present or represented, counted by head (C. civ. 1852). */
  totalHolders?: number
  presentHolders?: number
}

const todayIso = () => new Date().toISOString().slice(0, 10)
const dayOf = (context: Pick<VoteContext, 'decisionDay'>) => context.decisionDay ?? todayIso()

/**
 * Whether the SA majority counts the votes cast only (true, from 21 July
 * 2019) or every vote present or represented (false): asked to
 * saOrdinaryMeetingVote with one vote for and two abstentions out of three.
 */
const saVotesCast = (context: Pick<VoteContext, 'decisionDay'>) => {
  const law = saOrdinaryMeetingVote({ asOf: dayOf(context), votingShares: 3, presentShares: 3, votesFor: 1, votesAgainst: 0 })
  return !law.applicable || law.adopted
}

// LAW-MISSING: the legal quorum of the SA ordinary meeting as a figure (one fifth), Code de commerce art. L225-98 al. 2 (saOrdinaryMeetingVote only says whether it is met)
/** SA quorum on first call, in percent: one fifth, or the higher quorum of the statuts. */
const saQuorumPercent = (context: Pick<VoteContext, 'saStatutoryQuorumPercent'>) => Math.max(20, context.saStatutoryQuorumPercent ?? 0)

export interface VoteOutcome {
  /** null: the counts do not let Kledg decide (no holder or vote entered). */
  adopted: boolean | null
  quorumMet: boolean | null
  /** Sentence closing the resolution in the minutes. */
  wording: string
}

/** A count with French thousands separators (no-break spaces). */
export const count = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
const voix = (n: number) => `${count(n)} voix`
const abstentions = (n: number) => (n > 1 ? `${count(n)} abstentions` : `${count(n)} abstention`)

/** Quorum of a regime, null when the law or the statuts set none. */
export function quorumMet(regime: ApprovalRegime, context: VoteContext): boolean | null {
  if (context.totalVotes <= 0) return null
  if (regime.majority === 'sa') return context.secondCall ? true : context.presentVotes * 100 >= saQuorumPercent(context) * context.totalVotes
  if (regime.majority === 'statutes' && context.statutoryRule?.quorumPercent != null) {
    return context.presentVotes * 100 >= context.statutoryRule.quorumPercent * context.totalVotes
  }
  return true
}

/** The rule in one sentence, for the opening of the minutes. */
export function majorityRuleText(
  regime: ApprovalRegime,
  context: Pick<VoteContext, 'secondCall' | 'statutoryRule' | 'decisionDay' | 'statutesExcludeSecondConsultation' | 'saStatutoryQuorumPercent'>,
): string {
  switch (regime.majority) {
    case 'sole':
      return "L'associé unique exerce les pouvoirs dévolus à la collectivité des associés."
    case 'sarl':
      if (context.secondCall && context.statutesExcludeSecondConsultation) {
        return 'Sur deuxième consultation, les statuts écartant la règle de la majorité des votes émis, les décisions restent adoptées par un ou plusieurs associés représentant plus de la moitié des parts sociales (C. com. art. L. 223-29).'
      }
      return context.secondCall
        ? "Sur deuxième consultation, les décisions sont prises à la majorité des votes émis, quel que soit le nombre de votants, sauf stipulation contraire des statuts (C. com. art. L. 223-29)."
        : 'Les décisions sont adoptées par un ou plusieurs associés représentant plus de la moitié des parts sociales (C. com. art. L. 223-29).'
    case 'sa': {
      if (!saVotesCast(context)) {
        return context.secondCall
          ? "Sur deuxième convocation, l'assemblée délibère valablement quel que soit le nombre d'actions représentées et statue à la majorité des voix dont disposent les actionnaires présents ou représentés (C. com. art. L. 225-98)."
          : `L'assemblée délibère valablement si les actionnaires présents ou représentés possèdent au moins ${saQuorumText(context)} des actions ayant le droit de vote, et statue à la majorité des voix dont disposent les actionnaires présents ou représentés (C. com. art. L. 225-98).`
      }
      if (!context.secondCall && saQuorumPercent(context) > 20) {
        return `L'assemblée délibère valablement si les actionnaires présents ou représentés possèdent au moins ${saQuorumText(context)} des actions ayant le droit de vote, et statue à la majorité des voix exprimées (C. com. art. L. 225-98).`
      }
      return context.secondCall
        ? "Sur deuxième convocation, l'assemblée délibère valablement quel que soit le nombre d'actions représentées et statue à la majorité des voix exprimées (C. com. art. L. 225-98)."
        : "L'assemblée délibère valablement si les actionnaires présents ou représentés possèdent au moins le cinquième des actions ayant le droit de vote, et statue à la majorité des voix exprimées (C. com. art. L. 225-98)."
    }
    case 'statutes': {
      const rule = context.statutoryRule
      const where = rule?.article ? `à l'article ${rule.article} des statuts` : 'aux statuts'
      if (!rule) {
        return regime.form === 'SCI'
          ? `Les décisions sont prises dans les conditions prévues par les statuts, à l'unanimité des associés à défaut (C. civ. art. 1852).`
          : 'Les décisions sont prises dans les conditions de quorum et de majorité prévues par les statuts (C. com. art. L. 227-9).'
      }
      if (rule.kind === 'unanimity') return `Les décisions sont prises à l'unanimité des associés, conformément ${where}.`
      const base = rule.base === 'cast' ? 'des voix exprimées' : rule.base === 'present' ? 'des voix des associés présents ou représentés' : 'des voix de tous les associés'
      const threshold = rule.percent === 50 ? 'à la majorité' : `à plus de ${count(rule.percent)} %`
      const quorum = rule.quorumPercent != null ? `, avec un quorum de ${count(rule.quorumPercent)} % des voix` : ''
      return `Les décisions sont prises ${threshold} ${base}${quorum}, conformément ${where}.`
    }
  }
}

/** "le cinquième", or the higher quorum of the statuts in percent. */
function saQuorumText(context: Pick<VoteContext, 'saStatutoryQuorumPercent'>): string {
  const percent = saQuorumPercent(context)
  return percent > 20 ? `${String(percent).replace('.', ',')}\u00a0%, quorum fixé par les statuts,` : 'le cinquième'
}

// LAW-MISSING: quorums of the SA extraordinary meeting, Code de commerce art. L225-96 al. 2 (sarlStatutesAmendment holds those of the SARL)
/** Legal quorums of an extraordinary decision, in percent: a quarter on first call, a fifth on second call (L225-96 al. 2, L223-30 al. 3). */
export const EXTRAORDINARY_QUORUM_PERCENT = { firstCall: 25, secondCall: 20 } as const

/** Quorum of an extraordinary decision on this call, in percent: the legal one, or the higher quorum of the statuts. */
export function extraordinaryQuorumPercent(context: Pick<VoteContext, 'secondCall' | 'extraordinaryStatutoryQuorum'>): number {
  const legal = context.secondCall ? EXTRAORDINARY_QUORUM_PERCENT.secondCall : EXTRAORDINARY_QUORUM_PERCENT.firstCall
  const statutory = context.secondCall ? context.extraordinaryStatutoryQuorum?.secondCallPercent : context.extraordinaryStatutoryQuorum?.firstCallPercent
  return Math.max(legal, statutory ?? 0)
}

/** Whether a resolution is adopted, and the sentence that says so. */
export function voteOutcome(regime: ApprovalRegime, context: VoteContext, vote: VoteInput | undefined): VoteOutcome {
  if (regime.majority === 'sole') {
    return { adopted: true, quorumMet: true, wording: "Cette décision est prise par l'associé unique." }
  }
  const quorum = quorumMet(regime, context)
  if (quorum === false) {
    return {
      adopted: false,
      quorumMet: false,
      wording: "Le quorum requis n'étant pas atteint, cette résolution n'a pu être valablement mise aux voix.",
    }
  }
  if (!vote || context.totalVotes <= 0) return { adopted: null, quorumMet: quorum, wording: '' }

  const forVotes = vote.unanimous ? context.presentVotes : vote.for
  const against = vote.unanimous ? 0 : vote.against
  const abstain = vote.unanimous ? 0 : vote.abstain
  if (forVotes + against + abstain === 0) return { adopted: null, quorumMet: quorum, wording: '' }

  const asOf = dayOf(context)
  const undecided = { adopted: null, quorumMet: quorum, wording: '' }
  let adopted: boolean
  switch (regime.majority) {
    case 'sarl': {
      // L223-29 al. 2: the majority of the votes cast on a second consultation, "sauf stipulation contraire des statuts"
      const law = sarlOrdinaryVote({
        asOf,
        totalParts: context.totalVotes,
        votesFor: forVotes,
        votesAgainst: against,
        secondConsultation: context.secondCall,
        statutesExcludeSecondConsultation: context.statutesExcludeSecondConsultation ?? false,
      })
      if (!law.applicable) return undecided
      adopted = law.adopted
      break
    }
    case 'sa': {
      // L225-98 al. 3: votes cast from 21 July 2019; before, every vote present or represented (an abstention counts against)
      const law = saOrdinaryMeetingVote({
        asOf,
        votingShares: context.totalVotes,
        presentShares: context.presentVotes,
        votesFor: forVotes,
        votesAgainst: against,
        secondCall: context.secondCall,
      })
      if (!law.applicable) return undecided
      adopted = law.adopted
      break
    }
    case 'statutes': {
      const rule = context.statutoryRule
      if (!rule) {
        // SAS: no legal default, the statuts must say; Kledg does not guess.
        if (regime.form !== 'SCI') return { adopted: null, quorumMet: quorum, wording: '' }
        // Société civile: unanimity of the associés when the statuts are silent (C. civ. 1852), counted by head:
        // every associé takes part and none votes against or abstains.
        const byHead = context.totalHolders !== undefined && context.presentHolders !== undefined
        const everyoneFor = byHead
          ? context.presentHolders === context.totalHolders && against === 0 && abstain === 0 && forVotes === context.presentVotes
          : forVotes === context.totalVotes
        const totalAssociates = byHead ? (context.totalHolders as number) : context.totalVotes
        const law = civilCompanyDecision({ asOf, statutesSetRule: false, totalAssociates, associatesFor: everyoneFor ? totalAssociates : 0 })
        if (!law.applicable || law.adopted === null) return undecided
        adopted = totalAssociates > 0 && law.adopted
        break
      }
      if (rule.kind === 'unanimity') {
        adopted = forVotes === context.totalVotes
        break
      }
      const base = rule.base === 'cast' ? forVotes + against : rule.base === 'present' ? context.presentVotes : context.totalVotes
      adopted = base > 0 && forVotes * 100 > rule.percent * base
      break
    }
  }
  return { adopted, quorumMet: quorum, wording: resultWording(adopted, vote.unanimous, forVotes, against, abstain) }
}

function resultWording(adopted: boolean | null, unanimous: boolean, forVotes: number, against: number, abstain: number): string {
  if (adopted === null) return ''
  if (unanimous && adopted) return 'Cette résolution, mise aux voix, est adoptée à l’unanimité des voix des présents et représentés.'
  const detail = `${voix(forVotes)} pour, ${voix(against)} contre et ${abstentions(abstain)}`
  return adopted ? `Cette résolution, mise aux voix, est adoptée par ${detail}.` : `Cette résolution, mise aux voix, est rejetée par ${detail}.`
}

/**
 * The extraordinary decision on an early dissolution after a loss of half
 * the capital (C. com. L223-42, L225-248): taken at the majority required
 * to amend the statuts.
 * - SARL (L223-30): quorum of a quarter of the parts on first call, a fifth
 *   on second call, or the higher quorums of the statuts (al. 3, last
 *   sentence); adopted by two thirds of the parts held by the associés
 *   present or represented. A SARL formed on or before the day loi
 *   n° 2005-882 was published (3 August 2005: al. 3 covers the companies
 *   formed "après la publication") keeps al. 2 unless its associés opted
 *   unanimously for al. 3 (al. 4): three quarters of all the parts, no
 *   quorum.
 * - SA (L225-96): quorum of a quarter of the voting shares on first call, a
 *   fifth on second call, or the higher quorums of the statuts (al. 2, last
 *   sentence); two thirds of the votes cast.
 * - SAS: the rule of the statuts, which Kledg does not model: adopted only
 *   when unanimous, otherwise the outcome is left to the user.
 * - EURL and SASU: the associé unique decides alone.
 */
export function extraordinaryOutcome(regime: ApprovalRegime, context: VoteContext, vote: VoteInput | undefined): VoteOutcome {
  if (regime.majority === 'sole') return { adopted: true, quorumMet: true, wording: "Cette décision est prise par l'associé unique." }
  if (context.totalVotes <= 0) return { adopted: null, quorumMet: null, wording: '' }
  const former = regime.majority === 'sarl' && context.sarlBefore2005 === true
  const legal = (regime.majority === 'sarl' && !former) || regime.majority === 'sa'
  const percent = extraordinaryQuorumPercent(context)
  const quorum = legal ? context.presentVotes * 100 >= percent * context.totalVotes : true
  if (!quorum) {
    const statutory = percent > (context.secondCall ? EXTRAORDINARY_QUORUM_PERCENT.secondCall : EXTRAORDINARY_QUORUM_PERCENT.firstCall)
    return {
      adopted: false,
      quorumMet: false,
      wording: statutory
        ? `Le quorum de ${String(percent).replace('.', ',')}\u00a0% fixé par les statuts pour une décision extraordinaire n'étant pas atteint, cette résolution n'a pu être valablement mise aux voix.`
        : "Le quorum requis pour une décision extraordinaire n'étant pas atteint, cette résolution n'a pu être valablement mise aux voix.",
    }
  }
  if (!vote) return { adopted: null, quorumMet: quorum, wording: '' }
  const forVotes = vote.unanimous ? context.presentVotes : vote.for
  const against = vote.unanimous ? 0 : vote.against
  const abstain = vote.unanimous ? 0 : vote.abstain
  if (forVotes + against + abstain === 0) return { adopted: null, quorumMet: quorum, wording: '' }
  let adopted: boolean | null
  if (regime.majority === 'sarl') {
    // L223-30: the user says whether the SARL was formed on or before 3 August 2005 (al. 2) or after (al. 3)
    const law = sarlStatutesAmendment({
      asOf: dayOf(context),
      decision: 'other',
      formedOn: former ? '2005-08-03' : '2005-08-04',
      totalParts: context.totalVotes,
      presentParts: context.presentVotes,
      votesFor: forVotes,
      secondCall: context.secondCall,
    })
    adopted = law.applicable ? law.adopted : null
  }
  // LAW-MISSING: two thirds of the votes cast at the SA extraordinary meeting, Code de commerce art. L225-96 al. 3
  else if (regime.majority === 'sa') adopted = forVotes * 3 >= (forVotes + against) * 2
  else adopted = forVotes === context.totalVotes ? true : null
  return { adopted, quorumMet: quorum, wording: resultWording(adopted, vote.unanimous, forVotes, against, abstain) }
}
