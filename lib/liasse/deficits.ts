/**
 * Suivi des déficits reportables (pure; inputs in cents, boxes in whole
 * euros; 984 / K6 and 870 / YK come from form2033DDeficits and
 * form2058BDeficits of @kledg/law, which add the rounded lines): cadre II of form
 * 2033-D-SD (régime simplifié) and cadre I of form 2058-B-SD (régime
 * normal), from the impôt sur les sociétés worksheet (lib/corporate-tax),
 * which carries the deficits from the returns recorded for earlier years
 * and imputes them under CGI art. 209, I.
 *
 * Lines (forms 2033-D-SD and 2058-B-SD 2026, notice 2033-NOT-SD):
 * - 982 / K4: deficits left at the end of the previous year (line 870 / YK
 *   of the previous form);
 * - 982 bis / K4 bis and 982 ter / K4 ter: deficits transferred de plein
 *   droit (art. 209, II-2 of the CGI) and the number of operations: Kledg
 *   does not follow mergers or splits, they are filled by hand;
 * - 983 / K5: deficits imputed this year (line 360 of 2033-B-SD, XB and XL
 *   of 2058-A-SD);
 * - 984 / K6: reportables, 982 + 982 bis - 983;
 * - 860 / YJ: deficit of the year (line 372 of 2033-B-SD, XO of 2058-A-SD),
 *   that is the deficit left after the part carried back on option (line
 *   356 of 2033-B-SD, ZL of 2058-A-SD, CGI art. 220 quinquies,
 *   https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053560738):
 *   the part carried back is a claim on the Treasury, not a deficit to
 *   carry forward;
 * - 870 / YK: total left to carry, 984 + 860.
 */

import { deficitTableBoxes, form2033DDeficits, form2058BDeficits } from '@kledg/law'
import { amount, cell, eurosAmount, lawForm, manual, sumCells, type LiasseCell, type LiasseRow, type LiasseSection, liasseDay } from './cells'

export interface DeficitCodes {
  opening: string
  transferred: string
  operations: string
  imputed: string
  reportable: string
  created: string
  total: string
}

/** The deficits table of the liasse: cadre II of the 2033-D-SD (régime simplifié) or cadre I of the 2058-B-SD (régime normal). */
export type DeficitsRegime = 'simplified' | 'normal'

/** The boxes of the deficits table of the millésime, by role: `deficitTableBoxes` of @kledg/law. */
export function deficitCodes(regime: DeficitsRegime, millesime: number): DeficitCodes {
  const { opening, transferred, operations, imputed, reportable, created, total } = lawForm(deficitTableBoxes({ millesime, regime }), regime === 'normal' ? '2058-B-SD' : '2033-D-SD')
  return { opening, transferred, operations, imputed, reportable, created, total }
}

export interface DeficitsInput {
  /** The opening is known: recorded for the year or carried from the returns of earlier years. */
  known: boolean
  openingCents: number
  imputedCents: number
  createdCents: number
  /** Part of the deficit of the year carried back on option (356 / ZL); 0 or left out without the option. */
  carriedBackCents?: number
  /** Deficits transferred by right (CGI art. 209, II, 2), typed on the corporate tax page; 0 or left out without one. */
  transferredCents?: number
}

/** Box of the carry-back on the tax result table, by deficits table. */
const CARRY_BACK_BOX: Record<DeficitsRegime, string> = { simplified: 'ligne 356 du tableau n° 2033-B-SD', normal: 'case ZL du tableau n° 2058-A-SD' }

const FROM_WORKSHEET = 'Calcul de la page Impôt sur les sociétés.'

/** Déficits reportables (984 / K6) and total left to carry (870 / YK), from the form rule of @kledg/law. */
function deficitTotals(regime: DeficitsRegime, openingCents: number, transferredCents: number, imputedCents: number, createdCents: number, millesime: number): { reportable: number; total: number } {
  if (regime === 'normal') {
    const law = lawForm(form2058BDeficits({ millesime, boxes: { K4: openingCents, 'K4 bis': transferredCents, XL: imputedCents, XO: createdCents } }), '2058-B-SD')
    return { reportable: law.lines.K6, total: law.lines.YK }
  }
  const law = lawForm(form2033DDeficits({ millesime, boxes: { '982': openingCents, '982 bis': transferredCents, '983': imputedCents, '860': createdCents } }), '2033-D-SD')
  return { reportable: law.lines['984'], total: law.lines['870'] }
}

/** The cells of the deficits table; `null` input: no worksheet (company not subject to IS or regime unset). */
export function deficitsSection(id: string, title: string, regime: DeficitsRegime, input: DeficitsInput | null, why: string, millesime: number): LiasseSection {
  const codes = deficitCodes(regime, millesime)
  const unknown = (box: string, label: string) => manual(box, label, why)
  const opening: LiasseCell =
    input && input.known
      ? cell(codes.opening, "Déficits restant à reporter au titre de l'exercice précédent", amount(input.openingCents, liasseDay(millesime)), 'worksheet', { note: FROM_WORKSHEET })
      : unknown(codes.opening, "Déficits restant à reporter au titre de l'exercice précédent")
  const transferredCents = Math.max(input?.transferredCents ?? 0, 0)
  const transferred = transferredCents > 0 ? cell(codes.transferred, 'Déficits transférés de plein droit (article 209-II-2 du CGI)', amount(transferredCents, liasseDay(millesime)), 'worksheet', { note: FROM_WORKSHEET }) : manual(codes.transferred, 'Déficits transférés de plein droit (article 209-II-2 du CGI)', "Kledg ne suit pas les fusions, scissions et apports partiels d'actif : laissez vide sans opération de ce type.")
  const operations = manual(codes.operations, "Nombre d'opérations sur l'exercice", 'À remplir avec la case des déficits transférés, opération par opération sur un feuillet séparé.')
  const imputed: LiasseCell = input && input.known ? cell(codes.imputed, 'Déficits imputés', amount(input.imputedCents, liasseDay(millesime)), 'worksheet', { note: FROM_WORKSHEET }) : unknown(codes.imputed, 'Déficits imputés')
  const carriedBack = Math.min(Math.max(input?.carriedBackCents ?? 0, 0), Math.max(input?.createdCents ?? 0, 0))
  const law = input && input.known ? deficitTotals(regime, input.openingCents, transferredCents, input.imputedCents, input.createdCents - carriedBack, millesime) : null
  const reportable: LiasseCell =
    input && input.known && law
      ? { ...sumCells(codes.reportable, 'Déficits reportables', [opening, transferred], 'worksheet'), value: eurosAmount(law.reportable) }
      : unknown(codes.reportable, 'Déficits reportables')
  const carryBackNote =
    carriedBack > 0
      ? `Déficit de l'exercice diminué de la part reportée en arrière (${CARRY_BACK_BOX[regime]}).`
      : `Sans report en arrière\u00a0: en cas d'option (${CARRY_BACK_BOX[regime]}, article 220 quinquies du CGI), diminuez ce montant de la part reportée en arrière, qui n'est plus reportable en avant.`
  const created: LiasseCell = input
    ? cell(codes.created, "Déficit de l'exercice", amount(input.createdCents - carriedBack, liasseDay(millesime)), 'worksheet', { note: input.createdCents > 0 ? `${FROM_WORKSHEET} ${carryBackNote}` : FROM_WORKSHEET })
    : unknown(codes.created, "Déficit de l'exercice")
  const total: LiasseCell =
    input && input.known && law ? { ...sumCells(codes.total, 'Total des déficits restant à reporter', [reportable, created], 'worksheet'), value: eurosAmount(law.total) } : unknown(codes.total, 'Total des déficits restant à reporter')
  const rows: LiasseRow[] = [opening, transferred, operations, imputed, reportable, created, total].map((c, i) => ({ id: `deficits-${i}`, label: c.label, total: c === total, cells: [c] }))
  return { id, title, columns: null, rows }
}
