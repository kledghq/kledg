/**
 * The label a table 2050-SD to 2053-SD prints for one of its boxes
 * (box-label-parts.ts), for the surfaces that name a box of those
 * forms as the source of a figure: "2052 FL, Chiffres d'affaires nets".
 * The millésime is the one of the liasse of the closing date, else the
 * nearest one held (lib/forms/millesime.ts). The 2033 tables are not
 * covered: their labels stay with the tables.
 *
 * Pure and client-safe.
 */

import { liasseMillesimeOf } from '@/lib/corporate-tax/rules'
import { nearestHeldMillesime } from '@/lib/forms/millesime'
import { FORM_BOX_LABEL_PARTS } from './box-label-parts'

/** A table whose box labels are held: 2050-SD to 2053-SD. */
export type LabelledTable = keyof typeof FORM_BOX_LABEL_PARTS

/** The label of `box` on the table `table` of `millesime` (or the nearest held); null when none is held. The parts of a line are joined by " – ". */
export function formBoxLabel(table: LabelledTable, box: string, millesime: number): string | null {
  const parts = FORM_BOX_LABEL_PARTS[table]
  const held = nearestHeldMillesime(millesime, (m) => m in parts)
  return held ? (parts[held.millesime]?.[box]?.join(' – ') ?? null) : null
}

/** "2052 FL, Chiffres d'affaires nets" for an exercice closed on `closingDate`; "2052 FL" when the law gives no label. */
export function formBoxWithLabel(table: LabelledTable, box: string, closingDate: string): string {
  const label = formBoxLabel(table, box, liasseMillesimeOf(closingDate))
  return label ? `${table} ${box}, ${label}` : `${table} ${box}`
}

const LABELLED_TABLES: readonly LabelledTable[] = ['2050', '2051', '2052', '2053']
/** A table 2050 to 2053 followed by its boxes, joined by " + ", " - ", " à " or ", " ("2052 FY + FZ", "2052 FQ, F1", "2050 BL à BT"). */
const TABLE_BOXES = /\b(2050|2051|2052|2053) ([A-Z][A-Z0-9](?:(?: \+ | - | à |, )[A-Z][A-Z0-9](?![A-Za-z0-9]))*)(?![A-Za-z0-9])/g

/**
 * `text` with the label of each box of a table 2050-SD to 2053-SD it names, as
 * the form of the exercice closed on `closingDate` prints it:
 * "707, 7097 (2052 FC ; 2033-B 210)" gives
 * "707, 7097 (2052 FC « Ventes de marchandises » ; 2033-B 210)". The label is
 * quoted, not set after a comma, because sources join boxes with commas
 * ("2052 FQ, F1"). A box without a label, and the 2033 tables, stay as they are.
 */
export function withFormBoxLabels(text: string, closingDate: string): string {
  const millesime = liasseMillesimeOf(closingDate)
  return text.replace(TABLE_BOXES, (_match, table: string, boxes: string) => {
    if (!LABELLED_TABLES.includes(table as LabelledTable)) return `${table} ${boxes}`
    const labelled = boxes.replace(/[A-Z][A-Z0-9]/g, (box) => {
      const label = formBoxLabel(table as LabelledTable, box, millesime)
      return label ? `${box} «\u00a0${label}\u00a0»` : box
    })
    return `${table} ${labelled}`
  })
}
