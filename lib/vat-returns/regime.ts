/**
 * The réel simplifié of VAT ends on 31 December 2026: from 1 January 2027 a
 * company files under the réel normal (CA3) or the franchise en base (loi
 * n° 2025-127 du 14 février 2025, art. 38). The CA12 of 2026 is the last
 * one, and no acompte of July and December is due after it (#142). For an
 * exercice that does not end on 31 December the regime lasts until the end
 * of the exercice that includes 31 December 2026 (CGI art. 287, NOTA,
 * LEGIARTI000051190827): simplifiedVatEnd in lib/deadlines/engine.ts. Both
 * read @kledg/law (`entreeEnVigueur` of module Loi_2025_127_38, art. 38, VI).
 */

import * as Loi_2025_127_38 from '@kledg/law/Loi_2025_127_38'
import { date, isoDate, textInForce } from '@kledg/law/valeurs'
import { addIsoDays } from '@/lib/utils/date'

/**
 * True when the CA12 of a calendar period ending on `endDay` is the last
 * one: the day after it is the first day without the simplified regime, so
 * no acompte follows it. Before loi n° 2025-127 no end of the regime was
 * set: false.
 */
export function lastSimplifiedReturn(endDay: string): boolean {
  if (!textInForce(Loi_2025_127_38, endDay)) return false
  const law = Loi_2025_127_38.entreeEnVigueur({ dateAppreciationIn: date(endDay), exerciceDecaleAuRegimeSimplifieIn: false, finExerciceComprenant31Decembre2026In: date('2026-12-31') })
  return addIsoDays(endDay, 1) >= isoDate(law.premierJour)
}
