/**
 * What the management report and the annexe say of the company's
 * participations and of its own holders (C. com. L233-6, L233-13, L233-15):
 * the stakes taken during the year in French companies, the holders of the
 * capital or the voting rights above the fractions of L233-13 named in the
 * report, and whether the annexe carries the table of subsidiaries and
 * participations.
 *
 * The fractions and the outcome are the rule of @kledg/law
 * `participationsDisclosure`, named import. Kledg gives it the stakes it
 * holds: those entered on the approval form with the share at the opening
 * and the closing (stakes.ts), and the holdings at the closing of the
 * register of the group, of the participations of a holding and of the
 * companies held outside Kledg entered for the annexe, whose share at the
 * opening is not known (read as unchanged: they carry no L233-6 mention of
 * their own); and the holders of the share register (capital composition at
 * the closing, read as unchanged during the year). Pure and client-safe.
 */

import { participationsDisclosure, type HolderThreshold, type LawSource, type StakeThreshold } from '@kledg/law'
import { basisPointsOf } from './stakes'

export interface DisclosureStake {
  name: string
  openingBasisPoints: number
  closingBasisPoints: number
  seatInFrance: boolean
  controlTaken?: boolean
}

export interface DisclosureHolder {
  name: string
  openingBasisPoints: number
  closingBasisPoints: number
}

export interface ParticipationsDisclosureView {
  stakesToMention: Array<{ name: string; thresholdExceeded: StakeThreshold; controlTaken: boolean }>
  holdersToMention: Array<{ name: string; thresholdExceeded: HolderThreshold; changedDuringYear: boolean; mention: string }>
  /** Null when the library holds no version of L233-15 on the closing day. */
  annexTableRequired: boolean | null
  sources: LawSource[]
}

const HOLDER_FRACTIONS: Record<Exclude<HolderThreshold, 'none'>, string> = {
  twentieth: 'du vingtième',
  tenth: 'du dixième',
  'three-twentieths': 'des trois vingtièmes',
  fifth: 'du cinquième',
  quarter: 'du quart',
  third: 'du tiers',
  half: 'de la moitié',
  'two-thirds': 'des deux tiers',
  'eighteen-twentieths': 'des dix-huit vingtièmes',
  'nineteen-twentieths': 'des dix-neuf vingtièmes',
}

/** The stakes entered on the approval form (percent at the opening and the closing) and the holdings known at the closing only, once each by name. */
export function disclosureStakes(entered: ReadonlyArray<{ company: string | null; seatInFrance: boolean; openingPercent: number; closingPercent: number; controlTaken: boolean }>, heldAtClosing: ReadonlyArray<{ name: string; ownershipBp: number }>): DisclosureStake[] {
  const out: DisclosureStake[] = entered.map((s) => ({ name: s.company ?? '', openingBasisPoints: basisPointsOf(s.openingPercent), closingBasisPoints: basisPointsOf(s.closingPercent), seatInFrance: s.seatInFrance, controlTaken: s.controlTaken }))
  const named = new Set(out.map((s) => s.name.trim().toLowerCase()))
  for (const h of heldAtClosing) {
    const key = h.name.trim().toLowerCase()
    if (named.has(key)) continue
    named.add(key)
    out.push({ name: h.name, openingBasisPoints: h.ownershipBp, closingBasisPoints: h.ownershipBp, seatInFrance: true })
  }
  return out
}

/** The holders of the share register at the closing, as basis points of the shares (read unchanged during the year). */
export function disclosureHolders(holders: ReadonlyArray<{ name: string; shares: number | null }>, totalShares: number | null): DisclosureHolder[] {
  const total = totalShares && totalShares > 0 ? totalShares : holders.reduce((s, h) => s + (h.shares ?? 0), 0)
  if (total <= 0) return []
  return holders.filter((h) => (h.shares ?? 0) > 0).map((h) => {
    const bp = Math.round(((h.shares ?? 0) * 10_000) / total)
    return { name: h.name, openingBasisPoints: bp, closingBasisPoints: bp }
  })
}

/** The disclosures of the exercice closed on `asOf`, or null when @kledg/law holds no version of the articles that day. */
export function participationsDisclosureOf(input: { asOf: string; stakes: DisclosureStake[]; holders: DisclosureHolder[] }): ParticipationsDisclosureView | null {
  const law = participationsDisclosure({ asOf: input.asOf, stakes: input.stakes, holders: input.holders })
  if (!law.applicable) return null
  return {
    stakesToMention: law.stakesToMention,
    holdersToMention: law.holdersToMention.map((h) => ({
      ...h,
      mention:
        h.thresholdExceeded === 'none'
          ? `${h.name}\u00a0: position modifiée au cours de l’exercice.`
          : `${h.name} détient plus ${HOLDER_FRACTIONS[h.thresholdExceeded]} du capital social ou des droits de vote${h.changedDuringYear ? '\u00a0; sa position a changé au cours de l’exercice' : ''}.`,
    })),
    annexTableRequired: law.annexTableRequired,
    sources: law.sources,
  }
}
