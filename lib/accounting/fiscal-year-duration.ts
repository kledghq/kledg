/**
 * Length of an exercice (#139, GAPS 116). Code de commerce art. L123-12 caps
 * nothing: it asks for an inventory "au moins une fois tous les douze mois".
 * An exercice longer than twelve months is accepted, with a notice that an
 * interim inventory is due before its closing (`Ccom_l123_12.dureeDeLExercice` of
 * @kledg/law). Pure: used by the fiscal year service, the FEC import and the
 * company wizard (client side too).
 */

import * as Ccom_l123_12 from '@kledg/law/Ccom_l123_12'
import { date, isoDate, textInForce } from '@kledg/law/valeurs'
import { formatIsoDateFr } from '@/lib/utils/date'

/**
 * The notice for an exercice from `startDay` to `endDay` (ISO days, both
 * included): null within twelve months, else the interim inventory L123-12
 * asks for, with the day it is due by. Dates the law holds no version of
 * L123-12 for get a notice saying so.
 */
export function fiscalYearInventoryNotice(startDay: string, endDay: string): string | null {
  if (!textInForce(Ccom_l123_12, startDay)) {
    return `Durée de l'exercice non vérifiée : Kledg ne connaît pas la version de l'article L123-12 du Code de commerce en vigueur le ${formatIsoDateFr(startDay)}.`
  }
  const length = Ccom_l123_12.dureeDeLExercice({ dateAppreciationIn: date(startDay), premierJourIn: date(startDay), dernierJourIn: date(endDay) })
  if (!length.inventaireIntermediaireRequis) return null
  return `Un inventaire est à établir au plus tard le ${formatIsoDateFr(isoDate(length.dernierJourDInventaire))}, avant la clôture du ${formatIsoDateFr(endDay)} (Code de commerce, art. L123-12).`
}
