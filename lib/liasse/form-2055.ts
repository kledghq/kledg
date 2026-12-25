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
 * to Z9 and Z8, 169 to SP and SR) come from `lignesDuTableau` of the 2055 module.
 * Only the dotation of the year (Z9, SP) and the net amount at the end (Z8,
 * SR) carry a box code. Both accounts are amortised directly: the debits of
 * the year are the increases, the credits the dotations (PCG art. 1121-1,
 * accounts 481, 169, 6812, 6861).
 *
 * Whole euros: each column is rounded, the amount at the end comes from the
 * rounded columns: both come from `amortissementsDerogatoires` and
 * `chargesReparties` of the 2055 module.
 * Source: form n° 2055-SD 2026 (liasse 2050) and notice n° 2032-NOT-SD.
 */

import type { AccountYear } from '@/lib/annexe/build-annexe'
import { ACQUISITION_COSTS_ROW, DEROGATORY_LINES, answered, centsAt, type LiasseAnswers } from './answers'
import * as F2055_2025 from '@kledg/law/F2050_2025_2055'
import * as F2055_2026 from '@kledg/law/F2050_2026_2055'
import * as F2055Form from '@kledg/law/F2050_2055'
import { millesimeIn } from '@/lib/law/millesime'
import * as F2056_2025 from '@kledg/law/F2050_2025_2056'
import * as F2056_2026 from '@kledg/law/F2050_2026_2056'
import { integer, money, type Money } from '@kledg/law/valeurs'
import { liasseLineOf, type LiasseLine } from './table-lines'
import { cell, check, eurosAmount, lawEuros, lawModule, manual, wholeEuros, type LiasseCell, type LiasseCheck, type LiasseForm, type LiasseRow, liasseDay } from './cells'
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

// LAW-IN-KLEDG: the millésimes of the 2055-SD and 2056-SD held (2025 and 2026), each to its module, for the scopes whose lines and columns differ by millésime (F2050_2055 dispatches `chargesReparties`)
const F2055 = { 2025: { amortissementsDerogatoires: F2055_2025.amortissementsDerogatoires, colonnesDuCadreB: F2055_2025.colonnesDuCadreB, lignesDuTableau: F2055_2025.lignesDuTableau }, 2026: { amortissementsDerogatoires: F2055_2026.amortissementsDerogatoires, colonnesDuCadreB: F2055_2026.colonnesDuCadreB, lignesDuTableau: F2055_2026.lignesDuTableau } }
const F2056 = { 2025: { lignesDuTableau: F2056_2025.lignesDuTableau }, 2026: { lignesDuTableau: F2056_2026.lignesDuTableau } }

// LAW-IN-KLEDG: the headings of the origins of the columns of cadre B of the 2055-SD, as the form prints them
const DEROGATORY_ORIGINS = {
  DifferentielDeDureeEtAutres: 'Différentiel de durée et autres',
  ModeDegressif: 'Mode dégressif',
  AmortissementFiscalExceptionnel: 'Amortissement fiscal exceptionnel',
} as const

/** Columns 1 to 6 of cadre B (`colonnesDuCadreB` of the 2055 module): dotation or reprise, and the heading of its origin. */
function derogatoryColumns(millesime: number) {
  const m = lawModule(F2055, millesime, '2055-SD')
  return [1, 2, 3, 4, 5, 6].map((column) => {
    const c = m.colonnesDuCadreB({ colonneIn: integer(column) })
    return { movement: c.mouvement.tag === 'Dotation' ? ('allowance' as const) : ('reversal' as const), label: DEROGATORY_ORIGINS[c.origine.tag] }
  })
}

/** The row of the acquisition costs of titres de participations (total III), served in columns 1 and 4 (`colonnesDuCadreB`). */
function acquisitionCosts(millesime: number) {
  const f = lawModule(F2055, millesime, '2055-SD').colonnesDuCadreB({ colonneIn: integer(1) })
  return {
    allowanceBox: f.caseDeLaDotationDesFrais.tag.slice(4),
    reversalBox: f.caseDeLaRepriseDesFrais.tag.slice(4),
    netBox: f.caseDuMouvementNetDesFrais.tag.slice(4),
    allowanceColumn: Number(f.colonneDeLaDotationDesFrais),
    reversalColumn: Number(f.colonneDeLaRepriseDesFrais),
  }
}

const SEVEN = [0, 1, 2, 3, 4, 5] as const
/**
 * Cadre B by `amortissementsDerogatoires` of the 2055 module, from the boxes
 * in cents (the six typed columns of each line of DEROGATORY_LINES, NL and
 * NM): the net movement of each line and every total, in whole euros, by box.
 */
function derogatoryBoxes(millesime: number, boxes: Readonly<Record<string, number>>): Record<string, number> {
  const value = (box: string) => money(boxes[box] ?? 0, `2055-SD ${box}`)
  const group = (g: 'intangible' | 'tangible') => DEROGATORY_LINES.filter((l) => l.group === g)
  const column = (g: 'intangible' | 'tangible', i: number): Money[] => group(g).map((l) => value(l.boxes[i]))
  const [d1, d2, d3, r4, r5, r6] = SEVEN.map((i) => ({ intangible: column('intangible', i), tangible: column('tangible', i) }))
  const r = lawModule(F2055, millesime, '2055-SD').amortissementsDerogatoires({
    incorporellesDotationsDureeIn: d1.intangible,
    incorporellesDotationsDegressifIn: d2.intangible,
    incorporellesDotationsExceptionnelIn: d3.intangible,
    incorporellesReprisesDureeIn: r4.intangible,
    incorporellesReprisesDegressifIn: r5.intangible,
    incorporellesReprisesExceptionnelIn: r6.intangible,
    corporellesDotationsDureeIn: d1.tangible,
    corporellesDotationsDegressifIn: d2.tangible,
    corporellesDotationsExceptionnelIn: d3.tangible,
    corporellesReprisesDureeIn: r4.tangible,
    corporellesReprisesDegressifIn: r5.tangible,
    corporellesReprisesExceptionnelIn: r6.tangible,
    ligneNlIn: value('NL'),
    ligneNmIn: value('NM'),
    ligneTmIn: money(0),
    ligneTnIn: money(0),
  })
  const totals = (codes: Seven, t: typeof r.incorporelles) =>
    Object.fromEntries(
      codes.map((code, i) => [code, lawEuros([t.totalDotationsDuree, t.totalDotationsDegressif, t.totalDotationsExceptionnel, t.totalReprisesDuree, t.totalReprisesDegressif, t.totalReprisesExceptionnel, t.totalMouvementNet][i])]),
    )
  const nets = (g: 'intangible' | 'tangible', t: typeof r.incorporelles) => Object.fromEntries(group(g).map((l, i) => [l.boxes[6], lawEuros(t.mouvementsNets[i] ?? money(0))]))
  return {
    ...nets('intangible', r.incorporelles),
    ...nets('tangible', r.corporelles),
    ...totals(TOTAL_I, r.incorporelles),
    ...totals(TOTAL_II, r.corporelles),
    NO: lawEuros(r.ligneNo), NP: lawEuros(r.ligneNp), NQ: lawEuros(r.ligneNq), NR: lawEuros(r.ligneNr), NS: lawEuros(r.ligneNs), NT: lawEuros(r.ligneNt),
    NU: lawEuros(r.ligneNu), NV: lawEuros(r.ligneNv), NW: lawEuros(r.ligneNw), NY: lawEuros(r.ligneNy), NZ: lawEuros(r.ligneNz),
  }
}

const DEROGATORY = DEROGATORY_ACCOUNT
const GRID = 'derogatory2055' as const
const NO_SPLIT = "Le compte 145 ne dit ni l'immobilisation ni la cause du mouvement (différentiel de durée, mode dégressif, amortissement fiscal exceptionnel) : saisissez la ventilation dans les saisies de la liasse."
/** The headings of columns 1 to 6 (dotations, reprises, by origin) from `colonnesDuCadreB`, and the net movement. */
function columnLabels(millesime: number): string[] {
  return [...derogatoryColumns(millesime).map((c) => `${c.movement === 'allowance' ? 'Dotations' : 'Reprises'} : ${c.label.charAt(0).toLowerCase()}${c.label.slice(1)}`), "Mouvement net des amortissements à la fin de l'exercice"]
}
/** The row of the acquisition costs of titres de participations (total III): its boxes by column and its values, from the law. */
function acquisitionRow(millesime: number): { boxes: (string | null)[]; values: (nl: number, nm: number, no: number) => number[] } {
  const a = acquisitionCosts(millesime)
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
  // The six typed columns of each line, in cents; the net movements and every total come from `amortissementsDerogatoires`
  const boxes: Record<string, number> = {}
  for (const l of DEROGATORY_LINES) COLUMN_IDS.forEach((c, i) => (boxes[l.boxes[i]] = centsAt(answers, GRID, l.id, c)))
  const costs = acquisitionCosts(millesime)
  boxes[costs.allowanceBox] = centsAt(answers, GRID, ACQUISITION_COSTS_ROW, `c${costs.allowanceColumn}`)
  boxes[costs.reversalBox] = centsAt(answers, GRID, ACQUISITION_COSTS_ROW, `c${costs.reversalColumn}`)
  const law = derogatoryBoxes(millesime, boxes)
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

/** A line of cadre C (`lignesDuTableau` of the 2055 module): its accounts, its boxes (dotation of the year, amount at the end) and its label. */
function deferredRow(line: LiasseLine, accounts: readonly AccountYear[], millesime: number): { row: LiasseRow; used: boolean; accounts: readonly string[] } {
  const [dotationBox, closingBox] = line.boxes as [string, string]
  if (dotationBox !== 'Z9' && dotationBox !== 'SP') throw new Error(`2055-SD cadre C: box ${dotationBox} of line ${line.line} is not one \`chargesReparties\` takes`)
  const id = line.line
  const label = line.label
  const list = accounts.filter((a) => line.accounts.some((p) => a.code.startsWith(p)) && !line.excluded.some((p) => a.code.startsWith(p)))
  const codes = list.map((a) => a.code)
  const openingCents = list.reduce((s, a) => s + a.openingCents, 0)
  const increasesCents = list.reduce((s, a) => s + a.debitCents, 0)
  const dotationCents = list.reduce((s, a) => s + a.creditCents, 0)
  const issue = dotationBox === 'Z9'
  const r = F2055Form.chargesReparties({
    millesimeIn: millesimeIn(F2055Form, millesime, '2055-SD'),
    fraisDEmissionDebutIn: money(issue ? openingCents : 0),
    fraisDEmissionAugmentationsIn: money(issue ? increasesCents : 0),
    ligneZ9In: money(issue ? dotationCents : 0),
    primesDebutIn: money(issue ? 0 : openingCents),
    primesAugmentationsIn: money(issue ? 0 : increasesCents),
    ligneSpIn: money(issue ? 0 : dotationCents),
  })
  const law = { lines: { Z8: lawEuros(r.ligneZ8), SR: lawEuros(r.ligneSr) } }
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
  const unsplit = derogatoryBoxes(millesime, { Q2: dotationsCents, Q5: reprisesCents })
  const nw = unsplit.NW
  const ny = unsplit.NY
  const moved = nw !== 0 || ny !== 0
  // NW and NY are the dotations and reprises of account 145 on the 2056-SD: the boxes of its line there (TM, TN), `lignesDuTableau` of the 2056 module
  const line2056 = lawModule(F2056, millesime, '2056-SD')
    .lignesDuTableau({})
    .lignes.map((l) => liasseLineOf('2056', l))
    .find((l) => l.role === 'amount' && l.accounts.includes(DEROGATORY))
  if (!line2056) throw new Error(`The 2056 module puts account ${DEROGATORY} on no line of the 2056-SD ${millesime}`)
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

  // Cadre C: its lines, boxes and accounts (481 to Z9/Z8, 169 to SP/SR) from `lignesDuTableau` of the 2055 module
  const deferred = lawModule(F2055, millesime, '2055-SD')
    .lignesDuTableau({})
    .lignes.map((l) => liasseLineOf('2055', l))
    .filter((l) => l.section === 'C' && l.role === 'amount')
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
