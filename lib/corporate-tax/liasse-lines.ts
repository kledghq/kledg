/**
 * The line of the tax result table on which an adjustment Kledg books is
 * added back or deducted: 2033-B-SD (régime simplifié) and 2058-A-SD
 * (régime réel normal), with the « dont » box it is also shown in
 * (@kledg/law `liasseAdjustmentLine`). The millésime is the closing's
 * (`liasseMillesimeOf`), else the nearest one @kledg/law holds until its
 * forms are published (lib/forms/millesime.ts; the worksheet says so through
 * `tableMillesime`). Pure, shared by the client (named import).
 */

import { liasseAdjustmentLine, type LiasseAdjustment } from '@kledg/law'
import { readNearestMillesime } from '@/lib/forms/millesime'
import { LawNotHeldError, liasseMillesimeOf } from './rules'

export interface LiasseLines {
  /** The line of each table. */
  form: { simplified: string; normal: string }
  /** The « dont » box of each table, null when none. */
  memo: { simplified: string | null; normal: string | null }
  /** Added back (réintégration); false for a deduction. */
  addBack: boolean
}

function lineOn(millesime: number, regime: 'simplified' | 'normal', adjustment: LiasseAdjustment) {
  return readNearestMillesime(millesime, (m) => liasseAdjustmentLine({ millesime: m, regime, adjustment }))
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
