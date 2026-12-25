/**
 * Stakes taken during the fiscal year that the report to the associés
 * mentions (C. com. art. L233-6 al. 1, LEGIARTI000006229196, one wording
 * since 21 September 2000): "Lorsqu'une société a pris, au cours d'un
 * exercice, une participation dans une société ayant son siège social sur
 * le territoire de la République française représentant plus du vingtième,
 * du dixième, du cinquième, du tiers ou de la moitié du capital de cette
 * société ou s'est assuré le contrôle d'une telle société, il en est fait
 * mention dans le rapport présenté aux associés sur les opérations de
 * l'exercice".
 *
 * Kledg does not hold the share of the capital of the participations it
 * books (accounts 261 and 266 carry amounts): the user gives, per company,
 * the share held at the opening and at the closing of the year. A stake
 * "was taken" when the share held at the closing exceeds a fraction it did
 * not exceed at the opening; "plus du" is strict, and the third is exact
 * (three times the share against the whole).
 *
 * The fractions and the outcome are the Catala rule of @kledg/law
 * (`Ccom_l233_6.priseDeParticipation`, module subpath: the approval form
 * bundles it); this module only names the fractions in French. Pure.
 */

import { priseDeParticipation, texteApplicable, type Seuil } from '@kledg/law/Ccom_l233_6'
import { date } from '@kledg/law/valeurs'
import { bpRate } from '@/lib/law/numbers'

/** The fractions of L233-6, lowest first, with their French wording. */
export const STAKE_THRESHOLDS = [
  { id: 'twentieth', label: 'le vingtième', of: 'du vingtième' },
  { id: 'tenth', label: 'le dixième', of: 'du dixième' },
  { id: 'fifth', label: 'le cinquième', of: 'du cinquième' },
  { id: 'third', label: 'le tiers', of: 'du tiers' },
  { id: 'half', label: 'la moitié', of: 'de la moitié' },
] as const

export type StakeThresholdId = (typeof STAKE_THRESHOLDS)[number]['id']

export interface StakeInput {
  /** Name of the company held. */
  company: string | null
  /** Its registered office is in France. */
  seatInFrance: boolean
  /** Share of its capital held at the opening of the year, in percent. */
  openingPercent: number
  /** Share of its capital held at the closing of the year, in percent. */
  closingPercent: number
  /** Control of the company was taken during the year (C. com. L233-3). */
  controlTaken: boolean
}

export interface StakeOutcome {
  /** Fractions the share exceeds at the closing and did not exceed at the opening, lowest first. */
  crossed: StakeThresholdId[]
  /** Highest fraction the share held at the closing exceeds; null below a twentieth. */
  exceeded: StakeThresholdId | null
  /** The report mentions the stake: French seat, and a fraction crossed or control taken. */
  mentionRequired: boolean
}

/** A share in percent (two decimals at most) as basis points. */
export const basisPointsOf = (percent: number): number => Math.round(percent * 100)

/** The cases of the Catala `Seuil` of L233-6, the rank of each fraction in STAKE_THRESHOLDS (-1 below a twentieth). */
const RANK: Record<Seuil['tag'], number> = { AucunSeuil: -1, Vingtieme: 0, Dixieme: 1, Cinquieme: 2, Tiers: 3, Moitie: 4 }

/** L233-6, al. 1 (`Ccom_l233_6.priseDeParticipation`) read on `asOf`, shares in basis points; throws before its first version. */
function stakeLaw(asOf: string, openingBasisPoints: number, closingBasisPoints: number, seatInFrance: boolean, controlTaken: boolean) {
  const day = date(asOf)
  if (texteApplicable({ dateAppreciationIn: day }).texte.tag === 'AucunTexte') throw new RangeError(`No version of Code de commerce art. L233-6 on ${asOf}`)
  return priseDeParticipation({
    dateAppreciationIn: day,
    fractionALOuvertureIn: bpRate(openingBasisPoints, 'openingBasisPoints'),
    fractionALaClotureIn: bpRate(closingBasisPoints, 'closingBasisPoints'),
    siegeEnFranceIn: seatInFrance,
    controlePrisIn: controlTaken,
  })
}

/**
 * The fractions of L233-6 a stake crossed during the year, and whether the
 * report mentions it (`Ccom_l233_6.priseDeParticipation`, read on `asOf`,
 * the closing day of the fiscal year).
 */
export function stakeOutcome(stake: Pick<StakeInput, 'seatInFrance' | 'openingPercent' | 'closingPercent' | 'controlTaken'>, asOf: string): StakeOutcome {
  const openingBasisPoints = basisPointsOf(stake.openingPercent)
  const closingBasisPoints = basisPointsOf(stake.closingPercent)
  const law = stakeLaw(asOf, openingBasisPoints, closingBasisPoints, stake.seatInFrance, stake.controlTaken)
  // Rank of the highest fraction the opening share exceeds: the rule read with that share at both ends
  const opening = RANK[stakeLaw(asOf, openingBasisPoints, openingBasisPoints, true, false).seuilDepasse.tag]
  const closing = RANK[law.seuilDepasse.tag]
  const crossed = STAKE_THRESHOLDS.slice(opening + 1, closing + 1).map((t) => t.id)
  return { crossed, exceeded: closing >= 0 ? STAKE_THRESHOLDS[closing].id : null, mentionRequired: law.mentionRequise }
}

/** "12,5 %": a share in percent, French decimal comma, no-break space before the sign. */
export const percentFr = (percent: number): string => `${String(Math.round(percent * 100) / 100).replace('.', ',')} %`

const joinFr = (items: string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`)

/**
 * The mention of a stake in the report, in French; null when the text asks
 * for none (seat outside France, or no fraction crossed and no control taken).
 */
export function stakeMention(stake: StakeInput, asOf: string): string | null {
  const outcome = stakeOutcome(stake, asOf)
  if (!outcome.mentionRequired) return null
  const name = stake.company ?? ''
  const shares = `sa part du capital est passée de ${percentFr(stake.openingPercent)} à l'ouverture de l'exercice à ${percentFr(stake.closingPercent)} à la clôture`
  if (outcome.crossed.length === 0) {
    return `Au cours de l'exercice, la société s'est assuré le contrôle de la société ${name}, dont le siège social est en France ; ${shares}.`
  }
  const fractions = joinFr(outcome.crossed.map((id) => STAKE_THRESHOLDS.find((t) => t.id === id)!.of))
  const control = stake.controlTaken ? ' La société s’en est assuré le contrôle au cours de l’exercice.' : ''
  return `Au cours de l'exercice, la société a pris une participation dans la société ${name}, dont le siège social est en France, représentant plus ${fractions} du capital de cette société : ${shares}.${control}`
}
