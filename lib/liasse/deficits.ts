/**
 * Suivi des déficits reportables (pure; inputs in cents, boxes in whole
 * euros; 984 / K6 and 870 / YK come from `deficitsReportables` and
 * `suiviDesDeficits` of the 2033-D and 2058-B modules, which add the rounded lines): cadre II of form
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

import * as F2033D2025 from '@kledg/law/F2033_2025_2033_d'
import * as F2033D2026 from '@kledg/law/F2033_2026_2033_d'
import * as F2058B2025 from '@kledg/law/F2050_2025_2058_b'
import * as F2058B2026 from '@kledg/law/F2050_2026_2058_b'
import * as F2033D from '@kledg/law/F2033_2033_d'
import * as F2058B from '@kledg/law/F2050_2058_b'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { money } from '@kledg/law/valeurs'
import { amount, cell, eurosAmount, lawEuros, lawModule, manual, sumCells, type LiasseCell, type LiasseRow, type LiasseSection, liasseDay } from './cells'

// LAW-IN-KLEDG: the millésimes of the 2033-D-SD and 2058-B-SD held (2025 and 2026), each to its module, for `casesDesDeficits`, whose CasesDesDeficits differ by millésime (F2033_2033_d and F2050_2058_b dispatch the totals)
const DEFICITS_BOXES = {
  simplified: {
    2025: { casesDesDeficits: F2033D2025.casesDesDeficits },
    2026: { casesDesDeficits: F2033D2026.casesDesDeficits },
  },
  normal: {
    2025: { casesDesDeficits: F2058B2025.casesDesDeficits },
    2026: { casesDesDeficits: F2058B2026.casesDesDeficits },
  },
} as const

/** Whether Kledg holds the deficits table of the regime for the millésime (`millesimesDisponibles` of the form module). */
export const holdsDeficitsTable = (regime: DeficitsRegime, millesime: number): boolean => holdsMillesime(regime === 'normal' ? F2058B : F2033D, millesime)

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

const formOf = (regime: DeficitsRegime) => (regime === 'normal' ? '2058-B-SD' : '2033-D-SD')

/**
 * The boxes of the deficits table of the millésime, by role, in the order of
 * the form (`casesDesDeficits` of the module): opening, transferred by right,
 * number of transfers, imputed, reportable, deficit of the exercice, total.
 */
export function deficitCodes(regime: DeficitsRegime, millesime: number): DeficitCodes {
  const m = lawModule<{ casesDesDeficits: (i: Record<string, never>) => { cases: readonly { tag: string }[] } }>(DEFICITS_BOXES[regime], millesime, formOf(regime))
  const [opening, transferred, operations, imputed, reportable, created, total] = m
    .casesDesDeficits({})
    .cases.map((c) => c.tag.replace(/^Case/, '').replace(/Bis$/, ' bis').replace(/Ter$/, ' ter'))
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

/** Déficits reportables (984 / K6) and total left to carry (870 / YK), from the scope of the module. */
function deficitTotals(regime: DeficitsRegime, openingCents: number, transferredCents: number, imputedCents: number, createdCents: number, millesime: number): { reportable: number; total: number } {
  if (regime === 'normal') {
    const r = F2058B.suiviDesDeficits({
      millesimeIn: millesimeIn(F2058B, millesime, '2058-B-SD'),
      ligneK4In: money(openingCents),
      ligneK4BisIn: money(transferredCents),
      ligneXbIn: money(0),
      ligneXlIn: money(imputedCents),
      ligneXoIn: money(createdCents),
    })
    return { reportable: lawEuros(r.ligneK6), total: lawEuros(r.ligneYk) }
  }
  const r = F2033D.deficitsReportables({
    millesimeIn: millesimeIn(F2033D, millesime, '2033-D-SD'),
    ligne982In: money(openingCents),
    ligne982BisIn: money(transferredCents),
    ligne983In: money(imputedCents),
    ligne860In: money(createdCents),
  })
  return { reportable: lawEuros(r.ligne984), total: lawEuros(r.ligne870) }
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
