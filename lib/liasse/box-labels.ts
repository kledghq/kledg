/**
 * The label a table 2050-SD to 2053-SD prints for one of its boxes
 * (@kledg/law formBoxLabels), for the surfaces that name a box of those
 * forms as the source of a figure: "2052 FL, Chiffres d'affaires nets".
 * The millésime is the one of the liasse of the closing date, else the
 * nearest one the law holds (lib/forms/millesime.ts). The 2033 tables are not
 * covered by formBoxLabels: their labels stay with the tables.
 *
 * Pure and client-safe.
 */

import { formBoxLabels, type LabelledTable } from '@kledg/law'
import { liasseMillesimeOf } from '@/lib/corporate-tax/rules'
import { readNearestMillesime } from '@/lib/forms/millesime'

/** The label of `box` on the table `table` of `millesime` (or the nearest held); null when the law gives none. */
export function formBoxLabel(table: LabelledTable, box: string, millesime: number): string | null {
  const read = readNearestMillesime(millesime, (m) => formBoxLabels({ millesime: m, table }))
  return read?.labels[box] ?? null
}

/** "2052 FL, Chiffres d'affaires nets" for an exercice closed on `closingDate`; "2052 FL" when the law gives no label. */
export function formBoxWithLabel(table: LabelledTable, box: string, closingDate: string): string {
  const label = formBoxLabel(table, box, liasseMillesimeOf(closingDate))
  return label ? `${table} ${box}, ${label}` : `${table} ${box}`
}
