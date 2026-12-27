import * as Loi_2025_127_38 from '@kledg/law/Loi_2025_127_38'
import { date, isoDate, textInForce } from '@kledg/law/valeurs'
import { formatLawDay } from '@/lib/utils/law-format'

/**
 * Whether the régime simplifié of VAT can still be chosen for a period, by
 * the end that loi n° 2025-127 (art. 38, VI) sets to it (`entreeEnVigueur`
 * of module Loi_2025_127_38 of @kledg/law): 31 December 2026, or the closing of an exercice that is
 * not the calendar year and includes that day, for a company that already
 * applies the regime on that day. Before that law (no rule held on the
 * day) the regime has no end.
 */
export interface SimplifiedVatRegimeAvailability {
  offered: boolean
  /** Last day of the regime for this period, null when the law sets none. */
  lastDay: string | null
  /** French explanation: the end of the regime, and why it is not offered. */
  note: string | null
}

/**
 * `start`: first day the regime would apply (start of the regime entry or of
 * the exercice); `exerciceEnd`: closing of the exercice that runs on the last
 * day, when known; `asOf`: the day the regime must still apply (today for a
 * new company, the start date for a dated entry).
 */
export function simplifiedVatRegimeAvailability(input: { start: string; asOf?: string; exerciceEnd?: string | null }): SimplifiedVatRegimeAvailability {
  const day = input.asOf && input.asOf > input.start ? input.asOf : input.start
  if (!textInForce(Loi_2025_127_38, input.start)) return { offered: true, lastDay: null, note: null }
  const plain = regimeEnd(input.start)
  const source = 'Loi n° 2025-127 du 14 février 2025, art. 38, VI'
  // The regime can only continue past its plain end, never start after it
  if (input.start > plain.lastDay) {
    return {
      offered: false,
      lastDay: plain.lastDay,
      note: `Le réel simplifié de TVA n'existe plus à compter du ${formatLawDay(plain.firstDayAfter)} (${source}) : une période qui commence après le ${formatLawDay(plain.lastDay)} relève du régime normal ou de la franchise en base.`,
    }
  }
  const shifted = input.exerciceEnd && textInForce(Loi_2025_127_38, day) ? regimeEnd(day, input.exerciceEnd) : plain
  const lastDay = shifted.lastDay
  if (day > lastDay) {
    return {
      offered: false,
      lastDay,
      note: `Le réel simplifié de TVA a pris fin le ${formatLawDay(lastDay)} (${source}).`,
    }
  }
  const shiftedNote =
    lastDay === plain.lastDay
      ? ', ou à la clôture de l’exercice en cours à cette date s’il ne suit pas l’année civile'
      : ', à la clôture de l’exercice en cours à la fin de l’année civile'
  return {
    offered: true,
    lastDay,
    note: `Le réel simplifié de TVA prend fin le ${formatLawDay(lastDay)}${shiftedNote} (${source}). Ensuite, la société déclare au régime normal.`,
  }
}

/** First day without the simplified regime and its last day (loi n° 2025-127, art. 38, VI), for a calendar exercice or one closing on `shiftedExerciceEnd`. */
function regimeEnd(asOf: string, shiftedExerciceEnd?: string): { firstDayAfter: string; lastDay: string } {
  const r = Loi_2025_127_38.entreeEnVigueur({
    dateAppreciationIn: date(asOf),
    exerciceDecaleAuRegimeSimplifieIn: shiftedExerciceEnd !== undefined,
    finExerciceComprenant31Decembre2026In: date(shiftedExerciceEnd ?? '2026-12-31'),
  })
  return { firstDayAfter: isoDate(r.premierJour), lastDay: isoDate(r.dernierJourRegimeSimplifie) }
}
