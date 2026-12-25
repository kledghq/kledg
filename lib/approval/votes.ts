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
 *   LEGIARTI000042339455); until 31 December 2020 the statuts of a company
 *   whose shares are listed on a regulated market could not raise it
 *   (`saListed`). Majority of the votes cast, abstentions, blank and void
 *   votes not counted, for a meeting held from 21 July 2019 (loi
 *   n° 2019-744); before, majority of the votes of the shareholders present
 *   or represented, an abstention counting against (L225-98 al. 3, wording
 *   of 2009, LEGIARTI000020148456).
 * - Extraordinary decisions (the early dissolution): the legal quorums of
 *   L225-96 al. 2 (SA, LEGIARTI000042339458) and L223-30 al. 3 (SARL under
 *   the 2005 rule, LEGIARTI000038799345) are a quarter on first call and a
 *   fifth on second call; both texts let the statuts set higher quorums,
 *   read from `extraordinaryStatutoryQuorum` (for a listed SA, from 2021
 *   only). An SA decides by two thirds of the votes cast from 21 July 2019,
 *   of the votes of the shareholders present or represented before (an
 *   abstention then counts against). The higher majority the statuts of a
 *   SARL may set (same al. 3) is not modelled.
 * - SAS and SCI: the rule of the statuts (L227-9; C. civ. 1853), unanimity
 *   of the associés, counted by head, when the statuts of a société civile
 *   are silent (C. civ. 1852, LEGIARTI000006444292).
 * - EURL and SASU: the associé unique decides alone (L223-31, L227-9).
 *
 * The outcomes and the SA quorums are the Catala rules of @kledg/law
 * (`Ccom_l223_29.majoriteOrdinaire`, `Ccom_l225_98.assembleeOrdinaire`,
 * `Ccom_l225_96.assembleeExtraordinaire`, `Civil_1852.decisionCollective`,
 * `Ccom_l223_30.modificationStatuts`) read on the day of the
 * decision (today when not given). On a day before the first version they
 * hold, Kledg does not decide (`adopted` and `quorumMet` null). The higher
 * quorum the statuts of a SARL may set is Kledg's.
 */

import * as Ccom_l223_29 from '@kledg/law/Ccom_l223_29'
import * as Ccom_l225_96 from '@kledg/law/Ccom_l225_96'
import * as Ccom_l225_98 from '@kledg/law/Ccom_l225_98'
import * as Civil_1852 from '@kledg/law/Civil_1852'
import { date, integer, textInForce } from '@kledg/law/valeurs'
import { saMeetingIn, saMeetingVote, sarlOrdinaryAdopted, sarlStatutesAmendment, type SaMeetingVote } from './meeting-law'
import type { ApprovalRegime } from './legal-regime'
import type { ApprovalDetails, VoteInput } from './schemas'

const DAY_MS = 86_400_000
const isoOfDayNumber = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10)
const dayNumberOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS

/** Civil_1852.decisionCollective with the statuts silent; null before its first version. */
function civilCompanyDecision(asOf: string, totalAssociates: number, associatesFor: number) {
  if (!textInForce(Civil_1852, asOf)) return null
  const r = Civil_1852.decisionCollective({ dateAppreciationIn: date(asOf), statutsFixentUneRegleIn: false, associesIn: integer(totalAssociates, 'totalAssociates'), associesPourIn: integer(associatesFor, 'associatesFor') })
  return { unanimityRequired: r.unanimiteRequise, adopted: r.unanimiteRequise ? r.unanimiteAtteinte : null }
}

/**
 * The last formation day of a SARL that keeps the former rule of C. com.
 * L223-30 al. 2 (three quarters of the parts, no quorum) unless it opted
 * for the 2005 rule, as `Ccom_l223_30.modificationStatuts` decides it on `asOf`: the
 * formation days are searched for the one after which the rule of al. 3
 * applies. Null when @kledg/law holds no rule for `asOf` or no such day.
 */
export function sarlFormerRuleLastFormationDay(asOf: string): string | null {
  const rule2005 = (formedOn: string) => sarlStatutesAmendment({ asOf, formedOn, totalParts: 1, presentParts: 1, votesFor: 1 })?.regimeDe2005 ?? null
  let low = dayNumberOf('1900-01-01')
  let high = dayNumberOf(asOf)
  if (rule2005(isoOfDayNumber(low)) !== false || rule2005(isoOfDayNumber(high)) !== true) return null
  // rule2005 is false on low and true on high: the last false day
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2)
    if (rule2005(isoOfDayNumber(mid))) high = mid
    else low = mid
  }
  return isoOfDayNumber(low)
}

export interface VoteContext {
  /** Votes of every holder of the company. */
  totalVotes: number
  /** Votes of the holders present, represented or taking part remotely. */
  presentVotes: number
  secondCall: boolean
  statutoryRule: ApprovalDetails['statutoryRule']
  /** SARL formed on or before the last day of the former rule of L223-30 al. 2 (sarlFormerRuleLastFormationDay), that never opted for al. 3. */
  sarlBefore2005?: boolean
  /** Day the company was formed (Company.foundationDate), when recorded: L223-30 decides from it which rule applies, `sarlBefore2005` then says the company never opted for the 2005 rule (al. 4). */
  formedOn?: string | null
  /** Day of the decision (yyyy-mm-dd): picks the SA majority rule; null or absent: the rule in force now. */
  decisionDay?: string | null
  /** SARL: the statuts set aside the second consultation rule of L223-29 al. 2. */
  statutesExcludeSecondConsultation?: boolean
  /** SA: quorum of the statuts on first call, in percent of the voting shares, when higher than one fifth (L225-98 al. 2). */
  saStatutoryQuorumPercent?: number | null
  /** SA whose shares are admitted to trading on a regulated market: until 2020 its statuts could not raise the quorums (L225-96, L225-98). */
  saListed?: boolean
  /** SA and SARL under the 2005 rule: quorums of the statuts for extraordinary decisions, in percent, when higher than the legal ones (L225-96 al. 2, L223-30 al. 3). */
  extraordinaryStatutoryQuorum?: { firstCallPercent: number | null; secondCallPercent: number | null } | null
  /** Société civile: associés of the company and those present or represented, counted by head (C. civ. 1852). */
  totalHolders?: number
  presentHolders?: number
}

const todayIso = () => new Date().toISOString().slice(0, 10)
const dayOf = (context: Pick<VoteContext, 'decisionDay'>) => context.decisionDay ?? todayIso()

type SaContext = Pick<VoteContext, 'decisionDay' | 'secondCall' | 'saStatutoryQuorumPercent' | 'saListed'>

/**
 * The ordinary meeting of an SA as @kledg/law reads it on the day (L225-98):
 * its quorum and, with the counts, its outcome; null before the first
 * version the law holds.
 */
function saOrdinary(context: SaContext, counts: { voting: number; present: number; for: number; against: number }): (SaMeetingVote & { sources: Array<{ label: string }> }) | null {
  const asOf = dayOf(context)
  if (!textInForce(Ccom_l225_98, asOf)) return null
  const r = Ccom_l225_98.assembleeOrdinaire(saMeetingIn({
    asOf,
    ...counts,
    secondCall: context.secondCall,
    ...(context.saStatutoryQuorumPercent != null && { statutoryQuorumPercent: context.saStatutoryQuorumPercent }),
    listed: context.saListed ?? false,
  }))
  return { ...saMeetingVote(r), sources: [{ label: 'Code de commerce, art. L225-98' }] }
}

/**
 * Whether the SA majority counts the votes cast only (true, from 21 July
 * 2019) or every vote present or represented (false): asked to
 * saOrdinaryMeetingVote with one vote for and two abstentions out of three.
 */
const saVotesCast = (context: SaContext) => {
  const law = saOrdinary({ ...context, secondCall: true }, { voting: 3, present: 3, for: 1, against: 0 })
  return law === null || law.adopted
}

/** SA quorum on this call, in percent, as the law reads it: one fifth, or the higher quorum of the statuts when they may set it; null before the first version. */
const saQuorumPercent = (context: SaContext) => saOrdinary(context, { voting: 1, present: 0, for: 0, against: 0 })?.requiredQuorumPercent ?? null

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
  if (regime.majority === 'sa') return saOrdinary(context, { voting: context.totalVotes, present: context.presentVotes, for: 0, against: 0 })?.quorumMet ?? null
  if (regime.majority === 'statutes' && context.statutoryRule?.quorumPercent != null) {
    return context.presentVotes * 100 >= context.statutoryRule.quorumPercent * context.totalVotes
  }
  return true
}

/** Whether the decisions of a société civile whose statuts are silent need unanimity (civilCompanyDecision, C. civ. 1852). */
function civilUnanimityByDefault(asOf: string): boolean {
  return civilCompanyDecision(asOf, 1, 0)?.unanimityRequired ?? false
}

/**
 * The ordinary majority of a SARL as `Ccom_l223_29.majoriteOrdinaire` decides it on `asOf`
 * (C. com. L223-29), read on 100 parts: more than half of the parts (51 for
 * adopted, 50 not); on a second consultation, the votes cast whatever the
 * number of voters (1 for and none against adopted, 1 and 1 not), unless
 * the statuts set that rule aside. Null when @kledg/law holds no rule.
 */
function sarlOrdinaryRule(asOf: string): { moreThanHalfOfParts: boolean; votesCastOnSecond: boolean; source: string } | null {
  const adopted = (votesFor: number, votesAgainst: number, secondConsultation = false) => sarlOrdinaryAdopted({ asOf, totalParts: 100, votesFor, votesAgainst, secondConsultation })
  if (!textInForce(Ccom_l223_29, asOf)) return null
  return {
    moreThanHalfOfParts: adopted(51, 0) === true && adopted(50, 0) === false,
    votesCastOnSecond: adopted(1, 0, true) === true && adopted(1, 1, true) === false,
    source: 'Code de commerce, art. L223-29',
  }
}

/** The rule in one sentence, for the opening of the minutes. */
export function majorityRuleText(
  regime: ApprovalRegime,
  context: Pick<VoteContext, 'secondCall' | 'statutoryRule' | 'decisionDay' | 'statutesExcludeSecondConsultation' | 'saStatutoryQuorumPercent' | 'saListed'>,
): string {
  switch (regime.majority) {
    case 'sole':
      return "L'associé unique exerce les pouvoirs dévolus à la collectivité des associés."
    case 'sarl': {
      const rule = sarlOrdinaryRule(dayOf(context))
      if (rule === null) return 'Kledg ne connaît pas la règle de majorité des décisions ordinaires de SARL à la date de la décision.'
      const parts = rule.moreThanHalfOfParts ? 'plus de la moitié des parts sociales' : 'la majorité des parts sociales fixée par la loi'
      if (context.secondCall && context.statutesExcludeSecondConsultation) {
        return `Sur deuxième consultation, les statuts écartant la règle de la majorité des votes émis, les décisions restent adoptées par un ou plusieurs associés représentant ${parts} (${rule.source}).`
      }
      if (context.secondCall && rule.votesCastOnSecond) {
        return `Sur deuxième consultation, les décisions sont prises à la majorité des votes émis, quel que soit le nombre de votants, sauf stipulation contraire des statuts (${rule.source}).`
      }
      return `Les décisions sont adoptées par un ou plusieurs associés représentant ${parts} (${rule.source}).`
    }
    case 'sa': {
      // L225-98 as saOrdinaryMeetingVote reads it: the quorum of the call (none on second call), the majority of the votes
      // cast (from 21 July 2019) or of the votes of the shareholders present or represented
      const majority = saVotesCast(context) ? 'à la majorité des voix exprimées' : 'à la majorité des voix dont disposent les actionnaires présents ou représentés'
      const quorum = context.secondCall && saQuorumPercent(context) === 0
        ? "Sur deuxième convocation, l'assemblée délibère valablement quel que soit le nombre d'actions représentées"
        : `${context.secondCall ? 'Sur deuxième convocation, l' : 'L'}'assemblée délibère valablement si les actionnaires présents ou représentés possèdent au moins ${saQuorumText(context)} des actions ayant le droit de vote`
      const source = saOrdinary(context, { voting: 1, present: 0, for: 0, against: 0 })?.sources[0]?.label ?? 'C. com. art. L. 225-98'
      return `${quorum} et statue ${majority} (${source}).`
    }
    case 'statutes': {
      const rule = context.statutoryRule
      const where = rule?.article ? `à l'article ${rule.article} des statuts` : 'aux statuts'
      if (!rule) {
        // Société civile with statuts silent: unanimity when civilCompanyDecision says so (C. civ. 1852)
        return regime.form === 'SCI'
          ? civilUnanimityByDefault(dayOf(context))
            ? `Les décisions sont prises dans les conditions prévues par les statuts, à l'unanimité des associés à défaut (C. civ. art. 1852).`
            : `Les décisions sont prises dans les conditions prévues par les statuts (C. civ. art. 1852).`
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

/** The quorum of the statuts is the one that applies on this call (higher than the legal one, and the statuts may set it). */
function saStatutoryQuorumApplies(context: SaContext): boolean {
  const law = saOrdinary(context, { voting: 1, present: 0, for: 0, against: 0 })
  return law !== null && law.requiredQuorumPercent > law.legalQuorumPercent
}

/** A quorum in words: the fractions the articles use, a percentage otherwise. */
function quorumWords(percent: number): string {
  const fractions: Record<number, string> = { 20: 'le cinquième', 25: 'le quart', 50: 'la moitié' }
  return fractions[percent] ?? `${String(percent).replace('.', ',')}\u00a0%`
}

/** The legal quorum of the first call (saOrdinaryMeetingVote legalQuorumPercent, L225-98), or the higher quorum of the statuts in percent. */
function saQuorumText(context: SaContext): string {
  const percent = saQuorumPercent(context)
  if (percent !== null && saStatutoryQuorumApplies(context)) return `${String(percent).replace('.', ',')}\u00a0%, quorum fixé par les statuts,`
  const law = saOrdinary(context, { voting: 1, present: 0, for: 0, against: 0 })
  if (law === null) throw new RangeError(`No version of Code de commerce art. L225-98 on ${dayOf(context)}`)
  return quorumWords(law.legalQuorumPercent)
}

/**
 * Quorum of an extraordinary decision on this call, in percent: the legal
 * one (a quarter, a fifth: L225-96 al. 2 as @kledg/law reads it), or the
 * higher quorum of the statuts when they may set it; null before the first
 * version the law holds.
 */
export function extraordinaryQuorumPercent(context: Pick<VoteContext, 'secondCall' | 'extraordinaryStatutoryQuorum' | 'decisionDay' | 'saListed'>): number | null {
  const law = saExtraordinary(context, { voting: 1, present: 0, for: 0, against: 0 })
  return law?.requiredQuorumPercent ?? null
}

/** The statutory quorum of the call held, in percent, when the statuts set one. */
const extraordinaryStatutory = (context: Pick<VoteContext, 'secondCall' | 'extraordinaryStatutoryQuorum'>) =>
  (context.secondCall ? context.extraordinaryStatutoryQuorum?.secondCallPercent : context.extraordinaryStatutoryQuorum?.firstCallPercent) ?? null

/** The extraordinary meeting of an SA as @kledg/law reads it on the day (L225-96); null before the first version it holds. */
function saExtraordinary(
  context: Pick<VoteContext, 'secondCall' | 'extraordinaryStatutoryQuorum' | 'decisionDay' | 'saListed'>,
  counts: { voting: number; present: number; for: number; against: number },
): SaMeetingVote | null {
  const statutory = extraordinaryStatutory(context)
  const asOf = dayOf(context)
  if (!textInForce(Ccom_l225_96, asOf)) return null
  return saMeetingVote(Ccom_l225_96.assembleeExtraordinaire(saMeetingIn({
    asOf,
    ...counts,
    secondCall: context.secondCall,
    ...(statutory !== null && { statutoryQuorumPercent: statutory }),
    listed: context.saListed ?? false,
  })))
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
      const law = sarlOrdinaryAdopted({
        asOf,
        totalParts: context.totalVotes,
        votesFor: forVotes,
        votesAgainst: against,
        secondConsultation: context.secondCall,
        statutesExcludeSecondConsultation: context.statutesExcludeSecondConsultation ?? false,
      })
      if (law === null) return undecided
      adopted = law
      break
    }
    case 'sa': {
      // L225-98 al. 3: votes cast from 21 July 2019; before, every vote present or represented (an abstention counts against)
      const law = saOrdinary(context, { voting: context.totalVotes, present: context.presentVotes, for: forVotes, against })
      if (law === null) return undecided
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
        const law = civilCompanyDecision(asOf, totalAssociates, everyoneFor ? totalAssociates : 0)
        if (law === null || law.adopted === null) return undecided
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
  const forVotes = vote?.unanimous ? context.presentVotes : (vote?.for ?? 0)
  const against = vote?.unanimous ? 0 : (vote?.against ?? 0)
  const abstain = vote?.unanimous ? 0 : (vote?.abstain ?? 0)
  const asOf = dayOf(context)
  const notMet = (statutoryPercent: number | null): VoteOutcome => ({
    adopted: false,
    quorumMet: false,
    wording:
      statutoryPercent !== null
        ? `Le quorum de ${String(statutoryPercent).replace('.', ',')}\u00a0% fixé par les statuts pour une décision extraordinaire n'étant pas atteint, cette résolution n'a pu être valablement mise aux voix.`
        : "Le quorum requis pour une décision extraordinaire n'étant pas atteint, cette résolution n'a pu être valablement mise aux voix.",
  })
  let adopted: boolean | null
  let quorum: boolean | null
  if (regime.majority === 'sa') {
    // L225-96: quorums of the call (the statuts' when they may set one), two thirds of the votes cast from 21 July 2019, of the votes present before
    const law = saExtraordinary(context, { voting: context.totalVotes, present: context.presentVotes, for: forVotes, against })
    if (law === null) return { adopted: null, quorumMet: null, wording: '' }
    quorum = law.quorumMet
    if (!quorum) return notMet(law.requiredQuorumPercent > law.legalQuorumPercent ? law.requiredQuorumPercent : null)
    adopted = law.adopted
  } else if (regime.majority === 'sarl') {
    // L223-30: from the day the SARL was formed when Kledg holds it (a company formed before the 2005 rule and that did not
    // opt for it, sarlBefore2005, keeps al. 2); without it, the user's answer picks a day on either side of the cut-off the
    // law sets (sarlFormerRuleLastFormationDay)
    const lastFormer = context.formedOn ? null : sarlFormerRuleLastFormationDay(asOf)
    if (!context.formedOn && lastFormer === null) return { adopted: null, quorumMet: null, wording: '' }
    const law = sarlStatutesAmendment({
      asOf,
      formedOn: context.formedOn ?? (former ? (lastFormer as string) : isoOfDayNumber(dayNumberOf(lastFormer as string) + 1)),
      optedFor2005Rule: context.formedOn ? !context.sarlBefore2005 : false,
      totalParts: context.totalVotes,
      presentParts: context.presentVotes,
      votesFor: forVotes,
      secondCall: context.secondCall,
    })
    if (law === null) return { adopted: null, quorumMet: null, wording: '' }
    // Al. 3: the statuts may set higher quorums (not under the former rule of al. 2, which has none)
    const statutory = law.regimeDe2005 ? extraordinaryStatutory(context) : null
    if (!law.quorumAtteint) return notMet(null)
    if (statutory !== null && context.presentVotes * 100 < statutory * context.totalVotes) return notMet(statutory)
    quorum = true
    adopted = law.adoptee
  } else {
    quorum = true
    adopted = forVotes === context.totalVotes ? true : null
  }
  if (!vote || forVotes + against + abstain === 0) return { adopted: null, quorumMet: quorum, wording: '' }
  return { adopted, quorumMet: quorum, wording: resultWording(adopted, vote.unanimous, forVotes, against, abstain) }
}
