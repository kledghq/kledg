/**
 * What the management report and the annexe say of the company's
 * participations and of its own holders (C. com. L233-6, L233-13, L233-15):
 * the stakes taken during the year in French companies, the holders of the
 * capital or the voting rights above the fractions of L233-13 named in the
 * report, and whether the annexe carries the table of subsidiaries and
 * participations.
 *
 * The fractions and the outcome are the Catala of @kledg/law, module
 * subpaths: `Ccom_l233_6.priseDeParticipation`, `Ccom_l233_13.detenteur`,
 * `Ccom_l233_15.tableau`. Kledg gives it the stakes it
 * holds: those entered on the approval form with the share at the opening
 * and the closing (stakes.ts), and the holdings at the closing of the
 * register of the group, of the participations of a holding and of the
 * companies held outside Kledg entered for the annexe, whose share at the
 * opening is not known (read as unchanged: they carry no L233-6 mention of
 * their own); and the holders of the share register (capital composition at
 * the closing, read as unchanged during the year). Pure and client-safe.
 */

import * as Ccom_l233_6 from '@kledg/law/Ccom_l233_6'
import * as Ccom_l233_13 from '@kledg/law/Ccom_l233_13'
import * as Ccom_l233_15 from '@kledg/law/Ccom_l233_15'
import { date } from '@kledg/law/valeurs'
import { bpRate } from '@/lib/law/numbers'
import { textSource, type TextSource } from '@/lib/law/text-source'
import { basisPointsOf } from './stakes'

/** Highest fraction of L233-6 the share held at the closing exceeds. */
export type StakeThreshold = 'none' | 'twentieth' | 'tenth' | 'fifth' | 'third' | 'half'

/** Highest fraction of L233-13 a holder exceeds. */
export type HolderThreshold = 'none' | 'twentieth' | 'tenth' | 'three-twentieths' | 'fifth' | 'quarter' | 'third' | 'half' | 'two-thirds' | 'eighteen-twentieths' | 'nineteen-twentieths'

const STAKE_THRESHOLD: Record<Ccom_l233_6.Seuil['tag'], StakeThreshold> = { AucunSeuil: 'none', Vingtieme: 'twentieth', Dixieme: 'tenth', Cinquieme: 'fifth', Tiers: 'third', Moitie: 'half' }

const HOLDER_THRESHOLD: Record<Ccom_l233_13.Seuil['tag'], HolderThreshold> = {
  AucunSeuil: 'none',
  Vingtieme: 'twentieth',
  Dixieme: 'tenth',
  TroisVingtiemes: 'three-twentieths',
  Cinquieme: 'fifth',
  Quart: 'quarter',
  Tiers: 'third',
  Moitie: 'half',
  DeuxTiers: 'two-thirds',
  DixHuitVingtiemes: 'eighteen-twentieths',
  DixNeufVingtiemes: 'nineteen-twentieths',
}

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
  holdersToMention: Array<{ name: string; thresholdExceeded: HolderThreshold; changedDuringYear: boolean; controlledCompanyShareMentioned: boolean; mention: string }>
  /** Null when the library holds no version of L233-15 on the closing day. */
  annexTableRequired: boolean | null
  sources: TextSource[]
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

/** The disclosures of the exercice closed on `asOf` (`Ccom_l233_6.participationsDeLExercice`: L233-6 al. 1, L233-15, L233-13), or null when @kledg/law holds no version of L233-6 that day. Kledg names each result after the stake or holder of the same rank. */
export function participationsDisclosureOf(input: { asOf: string; stakes: DisclosureStake[]; holders: DisclosureHolder[] }): ParticipationsDisclosureView | null {
  const law = Ccom_l233_6.participationsDeLExercice({
    dateAppreciationIn: date(input.asOf),
    participationsIn: input.stakes.map((s) => ({
      fractionALOuverture: bpRate(s.openingBasisPoints, 'openingBasisPoints'),
      fractionALaCloture: bpRate(s.closingBasisPoints, 'closingBasisPoints'),
      siegeEnFrance: s.seatInFrance,
      controlePris: s.controlTaken ?? false,
    })),
    detenteursIn: input.holders.map((h) => ({
      fractionALOuverture: bpRate(h.openingBasisPoints, 'openingBasisPoints'),
      fractionALaCloture: bpRate(h.closingBasisPoints, 'closingBasisPoints'),
    })),
  })
  if (!law.applicable) return null
  const sources: TextSource[] = []
  const cite = (label: string, module: Parameters<typeof textSource>[1]) => {
    const s = textSource(label, module, input.asOf)
    if (s) sources.push(s)
  }
  cite('Code de commerce, art. L233-6', Ccom_l233_6)
  const stakesToMention: ParticipationsDisclosureView['stakesToMention'] = []
  law.prisesDeParticipation.forEach((r, i) => {
    const s = input.stakes[i]
    if (r.mentionRequise) stakesToMention.push({ name: s.name, thresholdExceeded: STAKE_THRESHOLD[r.seuilDepasse.tag], controlTaken: s.controlTaken ?? false })
  })
  let annexTableRequired: boolean | null = null
  if (law.tableauApplicable) {
    annexTableRequired = law.tableauRequis
    cite('Code de commerce, art. L233-15', Ccom_l233_15)
  }
  const holdersToMention: ParticipationsDisclosureView['holdersToMention'] = []
  if (law.detenteursApplicable) {
    for (const [i, r] of law.detentions.entries()) {
      const h = input.holders[i]
      if (!(r.identiteMentionnee || r.modification || r.partDeLaSocieteControleeMentionnee)) continue
      const thresholdExceeded = HOLDER_THRESHOLD[r.seuilDepasse.tag]
      holdersToMention.push({
        name: h.name,
        thresholdExceeded,
        changedDuringYear: r.modification,
        controlledCompanyShareMentioned: r.partDeLaSocieteControleeMentionnee,
        mention:
          thresholdExceeded === 'none'
            ? `${h.name}\u00a0: position modifiée au cours de l’exercice.`
            : `${h.name} détient plus ${HOLDER_FRACTIONS[thresholdExceeded]} du capital social ou des droits de vote${r.modification ? '\u00a0; sa position a changé au cours de l’exercice' : ''}.`,
      })
    }
    if (input.holders.length > 0) cite('Code de commerce, art. L233-13', Ccom_l233_13)
  }
  return { stakesToMention, holdersToMention, annexTableRequired, sources }
}
