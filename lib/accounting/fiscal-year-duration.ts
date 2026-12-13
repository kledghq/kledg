/**
 * Length of an exercice (#139, GAPS 116). Code de commerce art. L123-12 caps
 * nothing: it asks for an inventory "au moins une fois tous les douze mois".
 * An exercice longer than twelve months is accepted, with a notice that an
 * interim inventory is due before its closing (`fiscalYearLength` of
 * @kledg/law). Pure: used by the fiscal year service, the FEC import and the
 * company wizard (client side too).
 */

import { fiscalYearLength } from '@kledg/law'
import { formatIsoDateFr } from '@/lib/utils/date'

/**
 * The notice for an exercice from `startDay` to `endDay` (ISO days, both
 * included): null within twelve months, else the interim inventory L123-12
 * asks for, with the day it is due by. Dates the law holds no version of
 * L123-12 for get a notice saying so.
 */
export function fiscalYearInventoryNotice(startDay: string, endDay: string): string | null {
  const length = fiscalYearLength({ start: startDay, end: endDay })
  if (!length.applicable) {
    return `Durée de l'exercice non vérifiée : Kledg ne connaît pas la version de l'article L123-12 du Code de commerce en vigueur le ${formatIsoDateFr(startDay)}.`
  }
  if (!length.interimInventoryRequired) return null
  return `Exercice de plus de douze mois : un inventaire est à établir au plus tard le ${formatIsoDateFr(length.inventoryDueBy)}, avant la clôture (Code de commerce, art. L123-12, « au moins une fois tous les douze mois »).`
}
