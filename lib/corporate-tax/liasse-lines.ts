/**
 * The line of the tax result table on which an adjustment Kledg books is
 * added back or deducted: 2033-B-SD (régime simplifié) and 2058-A-SD
 * (régime réel normal), with the « dont » box it is also shown in
 * (@kledg/law `liasseAdjustmentLine`). The millésime is the closing's
 * (`liasseMillesimeOf`), the latest held for a later closing until its
 * forms are published. Pure, shared by the client (named import).
 */

import { liasseAdjustmentLine, type LiasseAdjustment } from '@kledg/law'
import { LawNotHeldError, liasseMillesimeOf } from './rules'

/** Latest millésime of the 2033-B-SD and 2058-A-SD whose lines @kledg/law holds. */
const LATEST_MILLESIME = 2026

export interface LiasseLines {
  /** The line of each table. */
  form: { simplified: string; normal: string }
  /** The « dont » box of each table, null when none. */
  memo: { simplified: string | null; normal: string | null }
  /** Added back (réintégration); false for a deduction. */
  addBack: boolean
}

function lineOn(millesime: number, regime: 'simplified' | 'normal', adjustment: LiasseAdjustment) {
  let law = liasseAdjustmentLine({ millesime, regime, adjustment })
  if (!law.available && millesime > LATEST_MILLESIME) law = liasseAdjustmentLine({ millesime: LATEST_MILLESIME, regime, adjustment })
  return law.available ? law : null
}

/** The lines of an adjustment on both tables for an exercice closed on `closingDate`. Throws LawNotHeldError on a millésime @kledg/law holds no table for. */
export function liasseLinesOf(closingDate: string, adjustment: LiasseAdjustment): LiasseLines {
  const millesime = liasseMillesimeOf(closingDate)
  const simplified = lineOn(millesime, 'simplified', adjustment)
  const normal = lineOn(millesime, 'normal', adjustment)
  if (!simplified || !normal) throw new LawNotHeldError('les tableaux 2033-B-SD et 2058-A-SD', closingDate)
  return {
    form: { simplified: simplified.line, normal: normal.line },
    memo: { simplified: simplified.dont, normal: normal.dont },
    addBack: simplified.addBack,
  }
}
