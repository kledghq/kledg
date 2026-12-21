/**
 * Tableau n° 2055-SD, cadres B and C (the cadre A, amortissements
 * techniques, is on the fixed asset movements page).
 *
 * Cadre B, mouvements affectant la provision pour amortissements
 * dérogatoires: the form splits dotations (columns 1 to 3) and reprises
 * (columns 4 to 6) by nature of asset and by cause (différentiel de durée,
 * mode dégressif, amortissement fiscal exceptionnel). Account 145 does not
 * say which asset or which cause a movement belongs to, so the lines are
 * typed by the user (answers.ts, grid derogatory2055) and stay to fill by
 * hand until they are; the three totals that do not depend on the split come
 * from the books: NW (total of the dotations, "NP + NQ + NR"), NY (total of
 * the reprises, "NS + NT + NU") and NZ ("NW - NY"). They are the credits
 * and debits of account 145, the amounts of boxes TM and TN of the 2056-SD:
 * "La case NZ correspond à l'agrégation des cases TM et TN" (notice
 * n° 2032-NOT-SD, tableau 2055-SD, cadre B). The typed lines give the net
 * movement of each line (columns 1 to 3 less columns 4 to 6), total I (RW to
 * SD), total II (X2 to X8), total III of the frais d'acquisition de titres
 * de participations (NL, NM, NO), "le montant des dotations et reprises est
 * mentionné dans les colonnes 1 et 4", and the grand total (NP to NV); two
 * checks compare the dotations and the reprises typed with the credits and
 * debits of account 145, in cents before any rounding, so the split adds up
 * to the movements of the account (GAPS 104); rounded box by box,
 * NP + NQ + NR may then differ from NW by an euro or so.
 *
 * Cadre C, charges réparties sur plusieurs exercices: frais d'émission
 * d'emprunt à étaler and primes de remboursement des obligations, "col. 1 +
 * col. 2 - col. 3 = col. 4": the lines, their boxes and their accounts (481
 * to Z9 and Z8, 169 to SP and SR) come from liasseTableLines of @kledg/law.
 * Only the dotation of the year (Z9, SP) and the net amount at the end (Z8,
 * SR) carry a box code. Both accounts are amortised directly: the debits of
 * the year are the increases, the credits the dotations (PCG art. 1121-1,
 * accounts 481, 169, 6812, 6861).
 *
 * Whole euros: each column is rounded, the amount at the end comes from the
 * rounded columns: both come from form2055DerogatoryDepreciation and
 * form2055DeferredCharges of @kledg/law.
 * Source: form n° 2055-SD 2026 (liasse 2050) and notice n° 2032-NOT-SD.
 */

import type { AccountYear } from '@/lib/annexe/build-annexe'
import { ACQUISITION_COSTS_ROW, DEROGATORY_LINES, answered, centsAt, type LiasseAnswers } from './answers'
import { form2055DeferredCharges, form2055DerogatoryDepreciation, liasseTableLines, type LiasseLine } from '@kledg/law'
import { cell, check, eurosAmount, lawForm, manual, wholeEuros, type LiasseCell, type LiasseCheck, type LiasseForm, type LiasseRow, liasseDay } from './cells'
import { formatCentsFr } from '@/lib/utils/money'
import type { AccountMovement } from './provisions'
import { DEROGATORY_ACCOUNT } from './law-accounts'

export interface Form2055Input {
  /** Movements of the provision accounts (provisionMovements), account 145 among them. */
  movements: readonly AccountMovement[]
  /** Accounts of the year with their opening balance. */
  accounts: readonly AccountYear[]
  /** What the user typed for the lines of cadre B (grid derogatory2055). */
  answers?: LiasseAnswers
}

const DEROGATORY = DEROGATORY_ACCOUNT
const GRID = 'derogatory2055' as const
const NO_SPLIT = "Le compte 145 ne dit ni l'immobilisation ni la cause du mouvement (différentiel de durée, mode dégressif, amortissement fiscal exceptionnel) : saisissez la ventilation dans les saisies de la liasse."
/** The headings of columns 1 to 6 (dotations, reprises, by origin) from form2055DerogatoryDepreciation, and the net movement. */
function columnLabels(millesime: number): string[] {
  const law = lawForm(form2055DerogatoryDepreciation({ millesime, boxes: {} }), '2055-SD')
  return [...law.columns.map((c) => `${c.movement === 'allowance' ? 'Dotations' : 'Reprises'} : ${c.label.charAt(0).toLowerCase()}${c.label.slice(1)}`), "Mouvement net des amortissements à la fin de l'exercice"]
}
/** The row of the acquisition costs of titres de participations (total III): its boxes by column and its values, from the law. */
function acquisitionRow(millesime: number): { boxes: (string | null)[]; values: (nl: number, nm: number, no: number) => number[] } {
  const a = lawForm(form2055DerogatoryDepreciation({ millesime, boxes: {} }), '2055-SD').acquisitionCosts
  const at = <T,>(fill: T, allowance: T, reversal: T, net: T) => Array.from({ length: 7 }, (_, i) => (i === a.allowanceColumn - 1 ? allowance : i === a.reversalColumn - 1 ? reversal : i === 6 ? net : fill))
  return { boxes: at<string | null>(null, a.allowanceBox, a.reversalBox, a.netBox), values: (nl, nm, no) => at(0, nl, nm, no) }
}
const COLUMN_IDS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'] as const
type Seven = readonly [string, string, string, string, string, string, string]
const TOTAL_I: Seven = ['RW', 'RX', 'RY', 'RZ', 'SB', 'SC', 'SD']
const TOTAL_II: Seven = ['X2', 'X3', 'X4', 'X5', 'X6', 'X7', 'X8']
const GRAND_TOTAL: Seven = ['NP', 'NQ', 'NR', 'NS', 'NT', 'NU', 'NV']

/** The amounts typed in the given columns of every line of cadre B, in cents. */
function typedCents(answers: LiasseAnswers, columns: readonly string[]): number {
  const rows = [...DEROGATORY_LINES.map((l) => l.id), ACQUISITION_COSTS_ROW]
  return rows.reduce((sum, rowId) => sum + columns.reduce((s, c) => s + centsAt(answers, GRID, rowId, c), 0), 0)
}

function derogatoryRows(answers: LiasseAnswers | undefined, moved: boolean, millesime: number): { rows: LiasseRow[]; typed: { dotationsCents: number; reprisesCents: number } | null } {
  const lineRow = (id: string, label: string, boxes: readonly (string | null)[], cells: (box: string | null, column: string, i: number) => LiasseCell, total = false): LiasseRow => ({
    id,
    label,
    ...(total ? { total } : {}),
    cells: columnLabels(millesime).map((column, i) => cells(boxes[i], column, i)),
  })
  const acquisition = acquisitionRow(millesime)
  const acquisitionBoxes = acquisition.boxes
  if (!answers || !answered(answers, GRID)) {
    const blank = (box: string | null, column: string) =>
      moved ? manual(box, column, NO_SPLIT) : cell(box, column, eurosAmount(0), 'books', { note: 'Aucun amortissement dérogatoire dans les écritures (compte 145).' })
    return {
      rows: [
        ...DEROGATORY_LINES.filter((l) => l.group === 'intangible').map((l) => lineRow(`derogatory-${l.id}`, l.label, l.boxes, blank)),
        lineRow('derogatory-total-1', 'Total I', TOTAL_I, blank, true),
        ...DEROGATORY_LINES.filter((l) => l.group === 'tangible').map((l) => lineRow(`derogatory-${l.id}`, l.label, l.boxes, blank)),
        lineRow('derogatory-total-2', 'Total II', TOTAL_II, blank, true),
        lineRow('derogatory-total-3', "Frais d'acquisition de titres de participations (total III)", acquisitionBoxes, blank, true),
        lineRow('derogatory-grand-total', 'Total général (I + II + III)', GRAND_TOTAL, blank, true),
      ],
      typed: null,
    }
  }
  const typedCell = (euros: number, computed: boolean) => (box: string | null, column: string) => cell(box, column, eurosAmount(euros), 'answer', computed ? { note: 'Calculé sur les montants saisis.' } : {})
  // The six typed columns of each line, in cents; the net movements and every total come from form2055DerogatoryDepreciation
  const boxes: Record<string, number> = {}
  for (const l of DEROGATORY_LINES) COLUMN_IDS.forEach((c, i) => (boxes[l.boxes[i]] = centsAt(answers, GRID, l.id, c)))
  const costs = lawForm(form2055DerogatoryDepreciation({ millesime, boxes: {} }), '2055-SD').acquisitionCosts
  boxes[costs.allowanceBox] = centsAt(answers, GRID, ACQUISITION_COSTS_ROW, `c${costs.allowanceColumn}`)
  boxes[costs.reversalBox] = centsAt(answers, GRID, ACQUISITION_COSTS_ROW, `c${costs.reversalColumn}`)
  const law = lawForm(form2055DerogatoryDepreciation({ millesime, boxes }), '2055-SD').lines as Readonly<Record<string, number>>
  const euros = new Map<string, number[]>()
  for (const l of DEROGATORY_LINES) euros.set(l.id, [...COLUMN_IDS.map((_, i) => wholeEuros(boxes[l.boxes[i]], liasseDay(millesime))), law[l.boxes[6]]])
  const totalI = TOTAL_I.map((box) => law[box])
  const totalII = TOTAL_II.map((box) => law[box])
  const totalIII = acquisition.values(wholeEuros(boxes[costs.allowanceBox], liasseDay(millesime)), wholeEuros(boxes[costs.reversalBox], liasseDay(millesime)), law[costs.netBox])
  const grand = GRAND_TOTAL.map((box) => law[box])
  const rowOf = (id: string, label: string, boxes: readonly (string | null)[], values: readonly number[], total = false) =>
    lineRow(id, label, boxes, (box, column, i) => typedCell(values[i], total || i === 6)(box, column), total)
  return {
    rows: [
      ...DEROGATORY_LINES.filter((l) => l.group === 'intangible').map((l) => rowOf(`derogatory-${l.id}`, l.label, l.boxes, euros.get(l.id)!)),
      rowOf('derogatory-total-1', 'Total I', TOTAL_I, totalI, true),
      ...DEROGATORY_LINES.filter((l) => l.group === 'tangible').map((l) => rowOf(`derogatory-${l.id}`, l.label, l.boxes, euros.get(l.id)!)),
      rowOf('derogatory-total-2', 'Total II', TOTAL_II, totalII, true),
      rowOf('derogatory-total-3', "Frais d'acquisition de titres de participations (total III)", acquisitionBoxes, totalIII, true),
      rowOf('derogatory-grand-total', 'Total général (I + II + III)', GRAND_TOTAL, grand, true),
    ],
    // In cents, as typed: the split is compared with the account before any rounding
    typed: { dotationsCents: typedCents(answers, ['c1', 'c2', 'c3']), reprisesCents: typedCents(answers, ['c4', 'c5', 'c6']) },
  }
}

/** A line of cadre C (`liasseTableLines`, table '2055'): its accounts, its boxes (dotation of the year, amount at the end) and its label. */
function deferredRow(line: LiasseLine, accounts: readonly AccountYear[], millesime: number): { row: LiasseRow; used: boolean; accounts: readonly string[] } {
  const [dotationBox, closingBox] = line.boxes as [string, string]
  if (dotationBox !== 'Z9' && dotationBox !== 'SP') throw new Error(`2055-SD cadre C: box ${dotationBox} of line ${line.line} is not one form2055DeferredCharges takes`)
  const id = line.line
  const label = line.label
  const list = accounts.filter((a) => line.accounts.some((p) => a.code.startsWith(p)) && !line.excluded.some((p) => a.code.startsWith(p)))
  const codes = list.map((a) => a.code)
  const openingCents = list.reduce((s, a) => s + a.openingCents, 0)
  const increasesCents = list.reduce((s, a) => s + a.debitCents, 0)
  const dotationCents = list.reduce((s, a) => s + a.creditCents, 0)
  const charge = { openingCents, increasesCents }
  const law = lawForm(
    form2055DeferredCharges({ millesime, ...(dotationBox === 'Z9' ? { issueCosts: charge } : { redemptionPremiums: charge }), boxes: { [dotationBox]: dotationCents } }),
    '2055-SD',
  )
  const opening = wholeEuros(openingCents, liasseDay(millesime))
  const increase = wholeEuros(increasesCents, liasseDay(millesime))
  const dotation = wholeEuros(dotationCents, liasseDay(millesime))
  const extra = codes.length ? { accounts: codes } : {}
  return {
    used: list.some((a) => a.openingCents !== 0 || a.debitCents !== 0 || a.creditCents !== 0),
    accounts: line.accounts,
    row: {
      id,
      label,
      cells: [
        cell(null, "Montant net au début de l'exercice", eurosAmount(opening), 'books', extra),
        cell(null, 'Augmentations', eurosAmount(increase), 'books', extra),
        cell(dotationBox, "Dotations de l'exercice aux amortissements", eurosAmount(dotation), 'books', extra),
        cell(closingBox, "Montant net à la fin de l'exercice", eurosAmount((law.lines as Record<string, number>)[closingBox]!), 'books', extra),
      ],
    },
  }
}

export function buildForm2055(input: Form2055Input, millesime: number): LiasseForm {
  const derogatory = input.movements.filter((m) => m.code.startsWith(DEROGATORY))
  const codes = derogatory.map((m) => m.code)
  const extra = codes.length ? { accounts: codes } : {}
  const dotationsCents = derogatory.reduce((s, m) => s + m.increaseCents, 0)
  const reprisesCents = derogatory.reduce((s, m) => s + m.decreaseCents, 0)
  // Account 145 does not say the line or the column: its dotations go to column 1 and its reprises to column 4 of one line, which gives NW, NY and NZ
  const unsplit = lawForm(form2055DerogatoryDepreciation({ millesime, boxes: { Q2: dotationsCents, Q5: reprisesCents } }), '2055-SD').lines
  const nw = unsplit.NW
  const ny = unsplit.NY
  const moved = nw !== 0 || ny !== 0
  // NW and NY are the dotations and reprises of account 145 on the 2056-SD: the boxes of its line there (TM, TN), liasseTableLines
  const line2056 = lawForm(liasseTableLines({ millesime, table: '2056' }), '2056-SD').lines.find((l) => l.role === 'amount' && l.accounts.includes(DEROGATORY))
  if (!line2056) throw new Error(`@kledg/law puts account ${DEROGATORY} on no line of the 2056-SD ${millesime}`)
  const [, tm, tn] = line2056.boxes

  const totals: LiasseRow[] = [
    cell('NW', 'Total général non ventilé des dotations (NP + NQ + NR)', eurosAmount(nw), 'books', { ...extra, note: `Case ${tm} du tableau n° 2056-SD.` }),
    cell('NY', 'Total général non ventilé des reprises (NS + NT + NU)', eurosAmount(ny), 'books', { ...extra, note: `Case ${tn} du tableau n° 2056-SD.` }),
    cell('NZ', "Mouvement net des amortissements à la fin de l'exercice (NW − NY)", eurosAmount(unsplit.NZ), 'books', extra),
  ].map((c, i) => ({ id: `derogatory-unsplit-${i}`, label: c.label, total: true, cells: [c] }))
  const split = derogatoryRows(input.answers, moved, millesime)
  const checks: LiasseCheck[] = split.typed
    ? [
        check(
          '2055-dotations',
          'Dotations ventilées (NP + NQ + NR) et dotations du compte 145 (NW)',
          split.typed.dotationsCents === dotationsCents,
          `Les dotations saisies par ligne font ${formatCentsFr(split.typed.dotationsCents)}, le compte 145 en porte ${formatCentsFr(dotationsCents)} (case ${tm} du tableau n° 2056-SD) : corrigez la ventilation, ou les écritures.`,
        ),
        check(
          '2055-reprises',
          'Reprises ventilées (NS + NT + NU) et reprises du compte 145 (NY)',
          split.typed.reprisesCents === reprisesCents,
          `Les reprises saisies par ligne font ${formatCentsFr(split.typed.reprisesCents)}, le compte 145 en porte ${formatCentsFr(reprisesCents)} (case ${tn} du tableau n° 2056-SD) : corrigez la ventilation, ou les écritures.`,
        ),
      ]
    : []

  // Cadre C: its lines, boxes and accounts (481 to Z9/Z8, 169 to SP/SR) from liasseTableLines
  const deferred = lawForm(liasseTableLines({ millesime, table: '2055' }), '2055-SD')
    .lines.filter((l) => l.section === 'C' && l.role === 'amount')
    .map((l) => deferredRow(l, input.accounts, millesime))
  const used = moved || split.typed !== null || deferred.some((d) => d.used)
  const deferredAccounts = deferred.flatMap((d) => d.accounts).join(' et ')

  return {
    id: '2055-BC',
    number: '2055-SD',
    title: 'Amortissements : cadres B et C',
    sections: [
      { id: 'derogatory', title: 'Cadre B. Mouvements affectant la provision pour amortissements dérogatoires', columns: columnLabels(millesime), rows: split.rows },
      { id: 'derogatory-unsplit', title: 'Cadre B. Totaux non ventilés', columns: null, rows: totals },
      {
        id: 'deferred',
        title: 'Cadre C. Mouvements affectant les charges réparties sur plusieurs exercices',
        columns: ["Montant net au début de l'exercice", 'Augmentations', "Dotations de l'exercice aux amortissements", "Montant net à la fin de l'exercice"],
        rows: deferred.map((d) => d.row),
      },
    ],
    checks,
    warnings: [],
    required: { value: true, reason: used ? null : `Aucun amortissement dérogatoire (compte ${DEROGATORY}) ni charge répartie (comptes ${deferredAccounts}) dans les écritures : cadres B et C à zéro.` },
  }
}
