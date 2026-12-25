/**
 * The meeting rules of @kledg/law as the approval reads them: the inputs of
 * the SA meeting scopes (Ccom_l225_98.assembleeOrdinaire,
 * Ccom_l225_96.assembleeExtraordinaire) from counts of shares, their quorums
 * back in percent, the SARL ordinary majority (Ccom_l223_29.majoriteOrdinaire)
 * and the amendment of the statuts (Ccom_l223_30.modificationStatuts) on a
 * day the module holds a version for. Conversions only, pure and usable in
 * the browser.
 */

import * as Ccom_l223_29 from '@kledg/law/Ccom_l223_29'
import * as Ccom_l223_30 from '@kledg/law/Ccom_l223_30'
import { date, decimal, integer, textInForce, UNIT, type Decimal } from '@kledg/law/valeurs'
import { percentOf4 } from '@/lib/law/numbers'

/** Quorum and majority of an SA meeting (Ccom_l225_98.assembleeOrdinaire, Ccom_l225_96.assembleeExtraordinaire), in percent. */
export interface SaMeetingVote {
  /** Legal quorum of this call, in percent of the voting shares (0: none). */
  legalQuorumPercent: number
  /** The statuts may set a higher quorum. */
  statutoryQuorumAllowed: boolean
  /** Quorum that applies: the legal one, or the higher one of the statuts when they may set it. */
  requiredQuorumPercent: number
  quorumMet: boolean
  adopted: boolean
}

/** A percent of the voting shares as a fraction (33.33 gives 0.3333); none given: 0. */
function quorumFraction(percent: number | undefined): Decimal {
  if (percent === undefined) return decimal(0)
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new RangeError(`statutoryQuorumPercent must be a percent from 0 to 100, got ${percent}`)
  const d = decimal(percent)
  return decimal(`${d.num}/${d.den * BigInt(100)}`)
}

export interface SaMeetingCounts {
  asOf: string
  voting: number
  present: number
  for: number
  against: number
  secondCall: boolean
  statutoryQuorumPercent?: number
  listed: boolean
}

/** The inputs both SA meeting scopes take. */
export function saMeetingIn(c: SaMeetingCounts) {
  return {
    dateAppreciationIn: date(c.asOf),
    actionsAvecDroitDeVoteIn: integer(c.voting, 'votingShares'),
    actionsPresentesIn: integer(c.present, 'presentShares'),
    voixPresentesIn: integer(c.present, 'presentVotes'),
    voixPourIn: integer(c.for, 'votesFor'),
    voixContreIn: integer(c.against, 'votesAgainst'),
    deuxiemeConvocationIn: c.secondCall,
    quorumStatutaireIn: quorumFraction(c.statutoryQuorumPercent),
    actionsAdmisesSurUnMarcheReglementeIn: c.listed,
  }
}

export const saMeetingVote = (r: { quorumLegal: Decimal; quorumStatutairePermis: boolean; quorumRequis: Decimal; quorumAtteint: boolean; adoptee: boolean }): SaMeetingVote => ({
  legalQuorumPercent: percentOf4(r.quorumLegal),
  statutoryQuorumAllowed: r.quorumStatutairePermis,
  requiredQuorumPercent: percentOf4(r.quorumRequis),
  quorumMet: r.quorumAtteint,
  adopted: r.adoptee,
})

/** Ccom_l223_30.modificationStatuts for an amendment other than those al. 1 names (the early dissolution among them); null before its first version. */
export function sarlStatutesAmendment(input: { asOf: string; formedOn: string; optedFor2005Rule?: boolean; totalParts: number; presentParts: number; votesFor: number; secondCall?: boolean }) {
  if (!textInForce(Ccom_l223_30, input.asOf)) return null
  return Ccom_l223_30.modificationStatuts({
    dateAppreciationIn: date(input.asOf),
    decisionIn: Ccom_l223_30.Decision.AutreModification(UNIT),
    dateConstitutionIn: date(input.formedOn),
    optionPourLeRegimeDe2005In: input.optedFor2005Rule ?? false,
    partsTotalesIn: integer(input.totalParts, 'totalParts'),
    partsPresentesIn: integer(input.presentParts, 'presentParts'),
    voixPourIn: integer(input.votesFor, 'votesFor'),
    deuxiemeConvocationIn: input.secondCall ?? false,
  })
}

/** Ccom_l223_29.majoriteOrdinaire: whether an ordinary decision of a SARL is adopted; null before its first version. */
export function sarlOrdinaryAdopted(input: { asOf: string; totalParts: number; votesFor: number; votesAgainst: number; secondConsultation?: boolean; statutesExcludeSecondConsultation?: boolean }): boolean | null {
  if (!textInForce(Ccom_l223_29, input.asOf)) return null
  return Ccom_l223_29.majoriteOrdinaire({
    dateAppreciationIn: date(input.asOf),
    partsTotalesIn: integer(input.totalParts, 'totalParts'),
    voixPourIn: integer(input.votesFor, 'votesFor'),
    voixContreIn: integer(input.votesAgainst, 'votesAgainst'),
    secondeConsultationIn: input.secondConsultation ?? false,
    statutsEcartentLaSecondeConsultationIn: input.statutesExcludeSecondConsultation ?? false,
  }).adoptee
}
