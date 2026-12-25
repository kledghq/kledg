/**
 * Due date of an invoice against the shorter cap of a sector of Code de
 * commerce art. L441-11, II (GAPS 62): the company's sector for its sales,
 * the supplier's for the purchases from it (`paymentSector`, none by
 * default). Computed by the Catala rule `Ccom_l441_11.delaiSectoriel` of
 * @kledg/law with the version in force on the issue day
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048639492,
 * from 2027-01-01 LEGIARTI000053151438). Server only: client components
 * use the local copy in lib/reports/third-parties/payment-terms.ts.
 *
 * Kledg holds the invoice date, not the delivery: the caps counted from the
 * delivery (1° to 3°) take the invoice day, the latest day they can start
 * from, and the warning says so. A warning, not a refusal: the invoice is
 * what was agreed, the breach is the parties' (L441-16).
 */

import * as Ccom_l441_11 from '@kledg/law/Ccom_l441_11'
import { date, isoDate, textInForce } from '@kledg/law/valeurs'
import { formatIsoDateFr } from '@/lib/utils/date'
import { deliveryCaveat, paymentSectorOf, SECTEUR, SECTOR_SOURCE, SHORTER_CAP_LABELS } from '@/lib/reports/third-parties/payment-terms'

/** Warning (French) on a due date beyond the cap of the sector; null without a sector, within the cap, or when no version names the sector. */
export function sectorDueDateWarning(sector: string | null | undefined, issueDay: string, dueDay: string): string | null {
  const known = paymentSectorOf(sector)
  if (!known) return null
  if (!textInForce(Ccom_l441_11, issueDay)) return null
  const asOf = date(issueDay)
  const rule = Ccom_l441_11.delaiSectoriel({ dateAppreciationIn: asOf, secteurIn: SECTEUR[known], dateLivraisonIn: asOf, facturePeriodiqueIn: false, factureEtablieParLAcheteurIn: false, stipulationExpresseIn: false })
  const maxDueDate = isoDate(rule.echeanceMaximale)
  if (!rule.secteurPrevu || dueDay <= maxDueDate) return null
  return `L’échéance du ${formatIsoDateFr(dueDay)} dépasse le délai maximal du secteur : ${SHORTER_CAP_LABELS[known]}, soit le ${formatIsoDateFr(maxDueDate)} au plus tard (${SECTOR_SOURCE}).${deliveryCaveat(known)}`
}
