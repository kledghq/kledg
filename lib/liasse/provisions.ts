/**
 * Provisions of the liasse fiscale on plain values (pure; inputs in cents,
 * boxes in whole euros):
 * the relevé des provisions of form 2033-D-SD (cadre I A, régime simplifié),
 * the movements of the amortissements dérogatoires (cadre I B) and the
 * dotations of provisions that are not deductible (cadre I C).
 *
 * Every column comes from the validated entries of the year, like the
 * fixed asset forms (lib/annexe/movements.ts): the opening entry gives the
 * amount at the start, credits are dotations, debits are reprises, the
 * amount at the end is their algebraic sum, and an entry cancelled by a
 * contre-passation of the same year is left out. The closing entry never
 * touches these accounts.
 *
 * Whole euros (notice 2032-NOT-SD, "Les arrondis fiscaux"): the three
 * movement columns of a line are rounded, its amount at the end is opening
 * + dotations - reprises of the rounded columns, and a total adds the
 * rounded lines: the totals (and the amounts at the end on the 2056-SD)
 * come from `provisions` of the 2033-D module and `provisionsInscritesAuBilan` of the 2056 module.
 * The checks against the register, the balance sheet and the income
 * statement stay on the cents of the books.
 *
 * Lines, boxes and accounts of the relevé (2033-D-SD cadre I A, 600 to 686)
 * and of the 2056-SD: `lignesDuTableau` of their modules (PCG art. 1121-1 as
 * amended by règlement ANC 2022-06: 145 amortissements dérogatoires, other
 * 14 provisions réglementées, 15 provisions pour risques et charges, 29
 * dépréciations des immobilisations, 39 des stocks et en-cours, 491 des
 * comptes clients, 495, 496 and 59 the other dépréciations). The most
 * specific account wins.
 *
 * Cadre I B (681 to 775) comes from `lignesDuTableau` too (section B): the
 * account 145 goes to its lines `conditional` on the asset the derogatory
 * depreciation relates to, which the books do not tell: the user splits
 * the movements in the answers of the liasse (grid derogatory2033D), the
 * totals 770 and 775 are the movements of 145 and the split is checked
 * against them.
 *
 * Deductibility (CGI art. 39, 1-5°): Kledg knows it only for the provisions
 * of its register (lib/provisions, flag taxDeductible); the dotations of
 * those marked non deductible fill cadre I C (total 780, carried to line
 * 322 of 2033-B-SD). A dotation the register does not explain is flagged.
 *
 * Box codes: form n° 2033-D-SD 2026 (liasse 2033-SD, impots.gouv.fr) and
 * its notice n° 2033-NOT-SD.
 */

import * as Pcg2019_932_1 from '@kledg/law/Pcg2019_932_1'
import { compteDuRole, Role } from '@kledg/law/Pcg_1121_1'
import * as F2033D2025 from '@kledg/law/F2033_2025_2033_d'
import * as F2033D2026 from '@kledg/law/F2033_2026_2033_d'
import * as F2033DForm from '@kledg/law/F2033_2033_d'
import { millesimeIn } from '@/lib/law/millesime'
import { date, money, UNIT } from '@kledg/law/valeurs'
import { liasseLineOf, type LiasseLine } from './table-lines'
import { cancelledEntries, type LedgerLine } from '@/lib/annexe/movements'
import { answered as answeredGrid, centsAt, type LiasseAnswers } from './answers'
import { currentChartDay, roleAccount } from '@/lib/accounting/pcg-labels'
import type { ProvisionCategory } from '@/lib/provisions/rules'
import { formatCentsFr } from '@/lib/utils/money'
import { DEROGATORY_ACCOUNT, DEROGATORY_ALLOWANCE_ACCOUNT, DEROGATORY_REVERSAL_ACCOUNT, provisionAccountOf, provisionAllowanceOf } from './law-accounts'
import { amount, cell, check, eurosAmount, lawEuros, lawModule, manual, sumCells, wholeEuros, type LiasseCheck, type LiasseRow, type LiasseSection, liasseDay } from './cells'

// LAW-IN-KLEDG: the millésimes of the 2033-D-SD held (2025 and 2026), each to its module, for `lignesDuTableau`, whose lines differ by millésime (F2033_2033_d dispatches `provisions`)
const F2033D = { 2025: { lignesDuTableau: F2033D2025.lignesDuTableau }, 2026: { lignesDuTableau: F2033D2026.lignesDuTableau } }

/** The lines of cadre I of the 2033-D-SD of a millésime (`lignesDuTableau` of the 2033-D module). */
function lines2033D(millesime: number): LiasseLine[] {
  return lawModule(F2033D, millesime, '2033-D-SD')
    .lignesDuTableau({})
    .lignes.map((l) => liasseLineOf('2033-D', l))
}

export type ProvisionColumn = 'opening' | 'increase' | 'decrease' | 'closing'
export const PROVISION_COLUMNS: readonly ProvisionColumn[] = ['opening', 'increase', 'decrease', 'closing']

export const PROVISION_COLUMN_LABELS: Record<ProvisionColumn, string> = {
  opening: "Montant au début de l'exercice",
  increase: "Augmentations : dotations de l'exercice",
  decrease: "Diminutions : reprises de l'exercice",
  closing: "Montant à la fin de l'exercice",
}

export interface AccountMovement {
  code: string
  openingCents: number
  increaseCents: number
  decreaseCents: number
  closingCents: number
}

/** The account of the list bearing a role (`Pcg_1121_1.compteDuRole`, PCG art. 1121-1; art. 932-1 on a day before it holds). */
function listed(role: Role['tag'] & Pcg2019_932_1.Role['tag']): string {
  const day = date(currentChartDay())
  const found = roleAccount(compteDuRole({ dateAppreciationIn: day, roleIn: Role[role](UNIT) }), () => Pcg2019_932_1.compteDuRole({ dateAppreciationIn: day, roleIn: Pcg2019_932_1.Role[role](UNIT) }))
  if (!found) throw new Error(`@kledg/law holds no list of accounts on ${currentChartDay()}`)
  return found.number
}

/** Provisions réglementées, 14 (PCG art. 1211-14, `Pcg_1121_1.compteDuRole`). */
export const REGULATED_PROVISIONS_ACCOUNT = listed('ProvisionsReglementees')

/** Headings of the provisions and dépréciations: 14, and 15, 29, 39, 49, 59 (`provisionAccountOf`). */
const PROVISION_HEADINGS = [REGULATED_PROVISIONS_ACCOUNT, ...(['riskOrCharge', 'fixedAssets', 'stocks', 'thirdParties', 'securities'] as const).map(provisionAccountOf)]

/** Accounts of provisions and dépréciations: 14, 15, 29, 39, 49, 59. */
export function isProvisionAccount(code: string): boolean {
  return PROVISION_HEADINGS.some((heading) => code.startsWith(heading))
}

/** Movements of every provision account in `lines` (credit-balance accounts: credits increase them). */
export function provisionMovements(lines: readonly LedgerLine[]): AccountMovement[] {
  const cancelled = cancelledEntries(lines)
  const by = new Map<string, AccountMovement>()
  for (const l of lines) {
    if (!isProvisionAccount(l.code) || cancelled.has(l.entryId)) continue
    const m = by.get(l.code) ?? { code: l.code, openingCents: 0, increaseCents: 0, decreaseCents: 0, closingCents: 0 }
    if (l.opening) m.openingCents += l.creditCents - l.debitCents
    else {
      m.increaseCents += l.creditCents
      m.decreaseCents += l.debitCents
    }
    m.closingCents = m.openingCents + m.increaseCents - m.decreaseCents
    by.set(l.code, m)
  }
  return [...by.values()].sort((a, b) => a.code.localeCompare(b.code))
}

export interface ProvisionLineDef {
  kind: 'line'
  /** The line as the module names it ('AmortissementsDerogatoires'). */
  id: string
  label: string
  prefixes: readonly string[]
  excluded: readonly string[]
  /** Box codes: start, dotations, reprises, end. */
  codes: Record<ProvisionColumn, string>
}
export interface ProvisionTotalDef {
  kind: 'total'
  id: string
  label: string
  of: readonly string[]
  codes: Record<ProvisionColumn, string>
}
/** A "dont" line, a part of the amount of the line `of` ("Dont majorations exceptionnelles de 30 %"). */
export interface ProvisionPartDef {
  kind: 'of'
  id: string
  label: string
  of: string
  codes: Record<ProvisionColumn, string>
}
export type ProvisionDef = ProvisionLineDef | ProvisionTotalDef | ProvisionPartDef

const c = (opening: string, increase: string, decrease: string, closing: string): Record<ProvisionColumn, string> => ({ opening, increase, decrease, closing })

/**
 * The lines of a table of provisions (2033-D-SD cadre I A, 2056-SD) as
 * `lignesDuTableau` of their module gives them, in the order of the form:
 * their label, boxes (opening, dotations, reprises, end) and accounts. A
 * total adds the lines since the total before it; a total right after
 * another (TOTAL GÉNÉRAL) adds every line.
 */
export function provisionDefs(lines: readonly LiasseLine[]): ProvisionDef[] {
  const defs: ProvisionDef[] = []
  const all: string[] = []
  let pending: string[] = []
  for (const l of lines) {
    if (l.boxes.length !== 4) throw new Error(`Line ${l.line} of a table of provisions has ${l.boxes.length} boxes, not 4`)
    const codes = c(l.boxes[0], l.boxes[1], l.boxes[2], l.boxes[3])
    if (l.role === 'amount') {
      defs.push({ kind: 'line', id: l.line, label: l.label, prefixes: l.accounts, excluded: l.excluded, codes })
      all.push(l.line)
      pending.push(l.line)
    } else if (l.role === 'total') {
      defs.push({ kind: 'total', id: l.line, label: l.label, of: pending.length > 0 ? pending : [...all], codes })
      pending = []
    } else if (l.of) defs.push({ kind: 'of', id: l.line, label: l.label, of: l.of, codes })
  }
  return defs
}

/** Form 2033-D-SD, cadre I A, of a millésime (`lignesDuTableau` of the 2033-D module, section A). */
export function provisions2033DDefs(millesime: number): readonly ProvisionDef[] {
  return provisionDefs(lines2033D(millesime).filter((l) => l.section === 'A'))
}

/**
 * Form 2033-D-SD, cadre I B, of a millésime (`lignesDuTableau` of the
 * 2033-D module, section B): a line per kind of asset, dotations and reprises of
 * the derogatory depreciation (145, `conditional`: the asset it relates to),
 * and their total.
 */
export function derogatory2033DLines(millesime: number): { lines: LiasseLine[]; total: LiasseLine } {
  const section = lines2033D(millesime).filter((l) => l.section === 'B')
  const total = section.find((l) => l.role === 'total')
  if (!total) throw new Error(`The 2033-D module gives no total of cadre I B of the 2033-D-SD ${millesime}`)
  return { lines: section.filter((l) => l.role !== 'total'), total }
}

/** The line of the derogatory depreciation, 145, in `defs`. */
export function derogatoryLineOf(defs: readonly ProvisionDef[]): ProvisionLineDef {
  const line = defs.find((d): d is ProvisionLineDef => d.kind === 'line' && d.prefixes.includes(DEROGATORY_ACCOUNT))
  if (!line) throw new Error(`The table module puts account ${DEROGATORY_ACCOUNT} on no line of the table`)
  return line
}

/** The line of `defs` an account belongs to: the most specific matching account, not excluded. */
export function provisionLineOf(defs: readonly ProvisionDef[], code: string): ProvisionLineDef | null {
  let best: ProvisionLineDef | null = null
  let bestLength = -1
  for (const def of defs) {
    if (def.kind !== 'line' || def.excluded.some((x) => code.startsWith(x))) continue
    for (const prefix of def.prefixes) {
      if (code.startsWith(prefix) && prefix.length > bestLength) {
        best = def
        bestLength = prefix.length
      }
    }
  }
  return best
}

export type LineTotals = Record<ProvisionColumn, number>

/** Totals of each line and total of `defs`, by id. */
export function provisionTotals(defs: readonly ProvisionDef[], movements: readonly AccountMovement[]): Map<string, LineTotals & { accounts: string[] }> {
  const out = new Map<string, LineTotals & { accounts: string[] }>()
  for (const def of defs) if (def.kind === 'line') out.set(def.id, { opening: 0, increase: 0, decrease: 0, closing: 0, accounts: [] })
  for (const m of movements) {
    const def = provisionLineOf(defs, m.code)
    if (!def) continue
    const t = out.get(def.id)!
    t.opening += m.openingCents
    t.increase += m.increaseCents
    t.decrease += m.decreaseCents
    t.closing += m.closingCents
    t.accounts.push(m.code)
  }
  for (const def of defs) {
    if (def.kind !== 'total') continue
    const t = { opening: 0, increase: 0, decrease: 0, closing: 0, accounts: [] as string[] }
    for (const id of def.of) {
      const part = out.get(id)
      if (!part) continue
      for (const col of PROVISION_COLUMNS) t[col] += part[col]
    }
    out.set(def.id, t)
  }
  return out
}

/**
 * The boxes of each line and total of `defs` in whole euros, by id: columns
 * rounded line by line, the end from the rounded columns, totals adding the
 * rounded lines.
 */
export function provisionEuros(defs: readonly ProvisionDef[], totals: ReadonlyMap<string, LineTotals>, law: Readonly<Record<string, number>>, millesime: number): Map<string, LineTotals> {
  const out = new Map<string, LineTotals>()
  for (const def of defs) {
    if (def.kind !== 'line') continue
    const t = totals.get(def.id)!
    const opening = wholeEuros(t.opening, liasseDay(millesime))
    const increase = wholeEuros(t.increase, liasseDay(millesime))
    const decrease = wholeEuros(t.decrease, liasseDay(millesime))
    out.set(def.id, { opening, increase, decrease, closing: opening + increase - decrease })
  }
  for (const def of defs) {
    if (def.kind !== 'total') continue
    const t: LineTotals = { opening: 0, increase: 0, decrease: 0, closing: 0 }
    for (const id of def.of) {
      const part = out.get(id)
      if (!part) continue
      for (const col of PROVISION_COLUMNS) t[col] += part[col]
    }
    out.set(def.id, t)
  }
  // The amounts at the end and the totals the scope of the module computes
  for (const def of defs) {
    const t = out.get(def.id)
    if (!t) continue
    for (const col of PROVISION_COLUMNS) {
      const value = law[def.codes[col]]
      if (value !== undefined) t[col] = value
    }
  }
  return out
}

/** Cents of each movement column of the lines of `defs`, in their order. */
export function provisionColumnsCents(defs: readonly ProvisionDef[], totals: ReadonlyMap<string, LineTotals>): { openingCents: number[]; increasesCents: number[]; decreasesCents: number[] } {
  const lines = defs.filter((d) => d.kind === 'line').map((d) => totals.get(d.id)!)
  return { openingCents: lines.map((t) => t.opening), increasesCents: lines.map((t) => t.increase), decreasesCents: lines.map((t) => t.decrease) }
}

/** Boxes of the movement columns of the lines of `defs`, in cents, as the form rules take them. */
export function provisionBoxesCents(defs: readonly ProvisionDef[], totals: ReadonlyMap<string, LineTotals>): Record<string, number> {
  const boxes: Record<string, number> = {}
  for (const def of defs) {
    if (def.kind !== 'line') continue
    const t = totals.get(def.id)!
    boxes[def.codes.opening] = t.opening
    boxes[def.codes.increase] = t.increase
    boxes[def.codes.decrease] = t.decrease
  }
  return boxes
}

/** A row of the grid from its boxes in whole euros (provisionEuros). */
export function gridRow(def: ProvisionDef, euros: LineTotals, accounts: readonly string[] = []): LiasseRow {
  return {
    id: def.id,
    label: def.label,
    total: def.kind === 'total',
    cells: PROVISION_COLUMNS.map((col) => cell(def.codes[col], PROVISION_COLUMN_LABELS[col], eurosAmount(euros[col]), 'books', def.kind === 'line' ? { accounts: [...accounts] } : {})),
  }
}

export interface ProvisionRegisterItem {
  label: string
  category: ProvisionCategory
  accountCode: string
  taxDeductible: boolean
  /** Validated movement of the year booked for this provision: positive dotation, negative reprise. */
  movementCents: number
  /** Balance at the end of the year from the register (validated movements only). */
  closingCents: number
}

/** Line of the relevé (2033-D) a provision of the register belongs to, by its allowance account. */
function registerLine(defs: readonly ProvisionDef[], item: ProvisionRegisterItem): string | null {
  return provisionLineOf(defs, item.accountCode)?.id ?? null
}

const euro = formatCentsFr

export interface ProvisionsInput {
  movements: readonly AccountMovement[]
  register: readonly ProvisionRegisterItem[]
  /** Balance sheet lines of the company's layout: provisions réglementées and provisions pour risques et charges, with their box; null when the layout has none. */
  balanceSheet: { regulated: { box: string; cents: number } | null; riskCharges: { box: string; cents: number } | null }
  /** Dotations and reprises of provisions in the income statement; null: not checked. */
  incomeStatement: IncomeStatementProvisions | null
}

export interface IncomeStatementProvisions {
  operating: { dotationsCents: number; reprisesCents: number }
  financial: { dotationsCents: number; reprisesCents: number }
  exceptional: { dotationsCents: number; reprisesCents: number }
}

/**
 * The allowance and reversal accounts of provisions and dépréciations in
 * the income statement, by level (PCG art. 1221-68 and 1222-78, list of art.
 * 1121-1 as amended by règlement ANC 2022-06, `Pcg_1121_1.compteDuRole`): 6815,
 * 6816, 6817 and 7815, 7816, 7817 (exploitation); 6865, 6866 and 7865, 7866
 * (financières); 6872 to 6876 and 7872 to 7876 (exceptionnelles). The
 * amortissements (6811, 6861, 6862, 6871, 7811) are not provisions.
 */
export const INCOME_STATEMENT_PROVISION_ACCOUNTS: Record<keyof IncomeStatementProvisions, { dotations: readonly string[]; reprises: readonly string[] }> = {
  operating: {
    dotations: [listed('DotationsAuxProvisionsDExploitation'), listed('DotationsPourDepreciationsDesImmobilisations'), listed('DotationsPourDepreciationsDesActifsCirculants')],
    reprises: [listed('ReprisesSurProvisionsDExploitation'), listed('ReprisesSurDepreciationsDesImmobilisations'), listed('ReprisesSurDepreciationsDesActifsCirculants')],
  },
  financial: {
    dotations: [listed('DotationsAuxProvisionsFinancieres'), listed('DotationsPourDepreciationDesElementsFinanciers')],
    reprises: [listed('ReprisesSurProvisionsFinancieres'), listed('ReprisesSurDepreciationsDesElementsFinanciers')],
  },
  exceptional: {
    dotations: [
      listed('DotationsAuxProvisionsReglementeesImmobilisations'),
      listed('DotationsAuxProvisionsReglementeesStocks'),
      listed('DotationsAuxAutresProvisionsReglementees'),
      listed('DotationsAuxProvisionsExceptionnelles'),
      listed('DotationsPourDepreciationsExceptionnelles'),
    ],
    reprises: [
      listed('ReprisesSurProvisionsReglementeesImmobilisations'),
      listed('ReprisesSurProvisionsReglementeesStocks'),
      listed('ReprisesSurAutresProvisionsReglementees'),
      listed('ReprisesSurProvisionsExceptionnelles'),
      listed('ReprisesSurDepreciationsExceptionnelles'),
    ],
  },
}
// The derogatory depreciation (6872, 7872) and the impairments of third parties (6817, 7817; 6876, 7876) and of marketable securities (6866, 7866) are among them
for (const [code, level, side] of [
  [DEROGATORY_ALLOWANCE_ACCOUNT, 'exceptional', 'dotations'],
  [DEROGATORY_REVERSAL_ACCOUNT, 'exceptional', 'reprises'],
  [provisionAllowanceOf('thirdParties', 'operating').allowance, 'operating', 'dotations'],
  [provisionAllowanceOf('securities', 'financial').allowance, 'financial', 'dotations'],
  [provisionAllowanceOf('thirdParties', 'exceptional').allowance, 'exceptional', 'dotations'],
] as const) {
  if (!INCOME_STATEMENT_PROVISION_ACCOUNTS[level][side].some((a) => code.startsWith(a))) throw new Error(`Account ${code} is not among the ${level} ${side} of provisions of the list (Pcg_1121_1.compteDuRole)`)
}

/** Dotations and reprises of provisions and dépréciations in the income statement (INCOME_STATEMENT_PROVISION_ACCOUNTS). */
export function incomeStatementProvisions(accounts: ReadonlyArray<{ code: string; debitCents: number; creditCents: number }>): IncomeStatementProvisions {
  const debit = (prefixes: readonly string[]) => accounts.filter((a) => prefixes.some((p) => a.code.startsWith(p))).reduce((s, a) => s + a.debitCents - a.creditCents, 0)
  const of = (level: keyof IncomeStatementProvisions) => ({ dotationsCents: debit(INCOME_STATEMENT_PROVISION_ACCOUNTS[level].dotations), reprisesCents: -debit(INCOME_STATEMENT_PROVISION_ACCOUNTS[level].reprises) })
  return { operating: of('operating'), financial: of('financial'), exceptional: of('exceptional') }
}

export interface ProvisionsResult {
  sections: LiasseSection[]
  checks: LiasseCheck[]
  warnings: string[]
  /** Total of the non-deductible dotations (computed part of 780). */
  nonDeductibleCents: number
}

/** Form 2033-D-SD cadre I: A (relevé), B (amortissements dérogatoires, from the answers), C (non deductible). */
export function provisions2033D(input: ProvisionsInput, millesime: number, answers: LiasseAnswers = {}): ProvisionsResult {
  const defs = provisions2033DDefs(millesime)
  const totals = provisionTotals(defs, input.movements)
  // The totals of the relevé (680 to 686): `provisions` of the 2033-D module, on the boxes of its TOTAL line
  const columns = provisionColumnsCents(defs, totals)
  const r = F2033DForm.provisions({
    millesimeIn: millesimeIn(F2033DForm, millesime, '2033-D-SD'),
    debutIn: columns.openingCents.map((c) => money(c)),
    augmentationsIn: columns.increasesCents.map((c) => money(c)),
    diminutionsIn: columns.decreasesCents.map((c) => money(c)),
  })
  const releveTotal = defs.find((d) => d.kind === 'total')
  if (!releveTotal) throw new Error(`The 2033-D module gives no total of cadre I A of the 2033-D-SD ${millesime}`)
  const law = {
    [releveTotal.codes.opening]: lawEuros(r.totalDebut),
    [releveTotal.codes.increase]: lawEuros(r.totalAugmentations),
    [releveTotal.codes.decrease]: lawEuros(r.totalDiminutions),
    [releveTotal.codes.closing]: lawEuros(r.totalFin),
  }
  const euros = provisionEuros(defs, totals, law, millesime)
  const derogatory = totals.get(derogatoryLineOf(defs).id)!
  const noDerogatory = PROVISION_COLUMNS.every((col) => derogatory[col] === 0)

  // A. The relevé, with the "dont 30 %" line after the derogatory depreciation.
  const rows: LiasseRow[] = []
  for (const def of defs) {
    if (def.kind === 'of') rows.push(derogatoryPartRow(def, noDerogatory, millesime))
    else rows.push(gridRow(def, euros.get(def.id)!, totals.get(def.id)!.accounts))
  }

  // B. Derogatory depreciation by kind of asset (`lignesDuTableau`, section B): the account 145 does not
  // tell the asset, so the lines come from the answers (grid derogatory2033D), the totals from the books.
  const cadreB = derogatory2033DLines(millesime)
  const answered = answeredGrid(answers, 'derogatory2033D')
  const byAsset = (l: LiasseLine, column: 'increase' | 'decrease', label: string) => {
    const box = l.boxes[column === 'increase' ? 0 : 1]!
    if (noDerogatory) return cell(box, label, amount(0, liasseDay(millesime)), 'books', { note: `Aucun amortissement dérogatoire dans les écritures (compte ${DEROGATORY_ACCOUNT}).` })
    if (answered) return cell(box, label, amount(centsAt(answers, 'derogatory2033D', l.line, column), liasseDay(millesime)), 'answer', { note: 'Saisie de la liasse (cadre I B).' })
    return manual(box, label, `Le compte ${DEROGATORY_ACCOUNT} ne dit pas à quelle immobilisation se rapporte l'amortissement dérogatoire : répartissez ses mouvements dans les saisies de la liasse (2033-D-SD, cadre I B).`)
  }
  const [totalIncrease, totalDecrease] = cadreB.total.boxes as [string, string]
  const derogatoryRows: LiasseRow[] = [
    ...cadreB.lines.map((l) => ({ id: `derogatory-${l.line}`, label: l.label, cells: [byAsset(l, 'increase', 'Dotations'), byAsset(l, 'decrease', 'Reprises')] })),
    {
      id: 'derogatory-total',
      label: cadreB.total.label,
      total: true,
      cells: [
        cell(totalIncrease, 'Dotations', amount(derogatory.increase, liasseDay(millesime)), 'books', { accounts: derogatory.accounts }),
        cell(totalDecrease, 'Reprises', amount(derogatory.decrease, liasseDay(millesime)), 'books', { accounts: derogatory.accounts }),
      ],
    },
  ]
  const derogatoryChecks: LiasseCheck[] = []
  if (!noDerogatory && answered) {
    for (const [column, books, box] of [['increase', derogatory.increase, totalIncrease], ['decrease', derogatory.decrease, totalDecrease]] as const) {
      const typed = cadreB.lines.reduce((s, l) => s + centsAt(answers, 'derogatory2033D', l.line, column), 0)
      derogatoryChecks.push(
        check(
          `derogatory-${column}`,
          `Cadre I B : ${column === 'increase' ? 'dotations' : 'reprises'} réparties et compte ${DEROGATORY_ACCOUNT} (case ${box})`,
          typed === books,
          `Les ${column === 'increase' ? 'dotations' : 'reprises'} réparties par immobilisation font ${euro(typed)}, le compte ${DEROGATORY_ACCOUNT} ${euro(books)} : corrigez la répartition dans les saisies de la liasse.`,
        ),
      )
    }
  }

  // C. Dotations not deductible: the register's provisions marked so. No text names the accounts of
  // cadre I C (`lignesDuTableau` gives it no line: no account tells whether a provision is deductible),
  // so it stays what the user records: the deductibility typed in the provisions register, and by hand.
  const nonDeductible = input.register.filter((p) => !p.taxDeductible && p.movementCents > 0)
  const nonDeductibleCells = nonDeductible.map((p) => cell(null, p.label, amount(p.movementCents, liasseDay(millesime)), 'record', { accounts: [p.accountCode], note: 'Provision marquée non déductible dans le registre des provisions.' }))
  const paidLeave = manual(
    null,
    'Indemnités pour congés à payer, charges sociales et fiscales correspondantes',
    "Ligne 1 : seulement pour les entreprises placées sous le régime optionnel de l'article 39-1-1° bis, 2e alinéa du CGI (notice 2033-NOT-SD).",
  )
  const accrued = manual(null, 'Charges à payer non déductibles', "Kledg ne sait pas quelles charges à payer ne sont pas déductibles : ajoutez-les s'il y en a.")
  const total780 = sumCells('780', 'Total à reporter ligne 322 du tableau n° 2033-B-SD', [paidLeave, ...nonDeductibleCells, accrued], 'record')
  const nonDeductibleCents = nonDeductible.reduce((s, p) => s + p.movementCents, 0)

  const sections: LiasseSection[] = [
    { id: 'provisions', title: 'I A. Relevé des provisions, amortissements dérogatoires', columns: PROVISION_COLUMNS.map((col) => PROVISION_COLUMN_LABELS[col]), rows },
    {
      id: 'derogatory',
      title: 'I B. Mouvements affectant la provision pour amortissements dérogatoires',
      columns: ['Dotations', 'Reprises'],
      rows: derogatoryRows,
    },
    {
      id: 'non-deductible',
      title: "I C. Ventilation des dotations aux provisions et charges à payer non déductibles pour l'assiette de l'impôt",
      columns: null,
      rows: [
        ...[paidLeave, ...nonDeductibleCells, accrued].map((x, i): LiasseRow => ({ id: `non-deductible-${i}`, label: x.label, cells: [x] })),
        { id: 'non-deductible-total', label: total780.label, total: true, cells: [total780] },
      ],
    },
  ]

  const { checks, warnings } = provisionChecks(defs, totals, input)
  return { sections, checks: [...checks, ...derogatoryChecks], warnings, nonDeductibleCents }
}

/** The "dont majorations exceptionnelles de 30 %" row of the derogatory depreciation: zero without account 145 in the entries, else to fill by hand. */
export function derogatoryPartRow(def: ProvisionPartDef, noDerogatory: boolean, millesime: number): LiasseRow {
  return {
    id: def.id,
    label: def.label,
    cells: PROVISION_COLUMNS.map((col) =>
      noDerogatory
        ? cell(def.codes[col], PROVISION_COLUMN_LABELS[col], amount(0, liasseDay(millesime)), 'books', { note: `Aucun amortissement dérogatoire dans les écritures (compte ${DEROGATORY_ACCOUNT}).` })
        : manual(def.codes[col], PROVISION_COLUMN_LABELS[col], `Kledg ne distingue pas les majorations exceptionnelles de 30 % dans le compte ${DEROGATORY_ACCOUNT} : indiquez la part qui en relève.`),
    ),
  }
}

/** The allowance or reversal accounts of provisions, listed for a message ("6815, 6816, 6817, 6865..."). */
const incomeStatementAccounts = (side: 'dotations' | 'reprises') => Object.values(INCOME_STATEMENT_PROVISION_ACCOUNTS).flatMap((level) => level[side]).join(', ')

/** Checks of a relevé des provisions against the register and the balance sheet, and the warnings on deductibility. */
export function provisionChecks(
  defs: readonly ProvisionDef[],
  totals: Map<string, LineTotals & { accounts: string[] }>,
  input: ProvisionsInput,
): { checks: LiasseCheck[]; warnings: string[] } {
  const checks: LiasseCheck[] = []
  const warnings: string[] = []

  // Register, line by line where it follows something.
  const registerByLine = new Map<string, number>()
  for (const item of input.register) {
    const line = registerLine(defs, item)
    if (line) registerByLine.set(line, (registerByLine.get(line) ?? 0) + item.closingCents)
  }
  for (const def of defs) {
    if (def.kind !== 'line' || !registerByLine.has(def.id)) continue
    const books = totals.get(def.id)!.closing
    const register = registerByLine.get(def.id)!
    checks.push(
      check(
        `register-${def.id}`,
        `${def.label} : montant à la fin, écritures et registre des provisions`,
        books === register,
        `Les écritures donnent ${euro(books)} à la fin, le registre des provisions ${euro(register)} (écart de ${euro(Math.abs(books - register))}) : une provision comptabilisée n'est pas au registre, ou un mouvement du registre n'est pas validé.`,
      ),
    )
  }

  // Balance sheet: regulated provisions (14, Pcg_1121_1.compteDuRole) and provisions for risks and charges (15, Pcg_1211_15.compteDeProvision).
  const isRegulated = (d: ProvisionDef) => d.kind === 'line' && d.prefixes.some((p) => p.startsWith(REGULATED_PROVISIONS_ACCOUNT))
  const regulated = defs.filter(isRegulated).reduce((s, d) => s + totals.get(d.id)!.closing, 0)
  const riskOrCharge = provisionAccountOf('riskOrCharge')
  const risks = defs.filter((d) => d.kind === 'line' && d.prefixes.some((p) => p.startsWith(riskOrCharge))).reduce((s, d) => s + totals.get(d.id)!.closing, 0)
  const sheet = input.balanceSheet
  if (sheet.regulated) {
    checks.push(
      check(
        'balance-sheet-regulated',
        `Provisions réglementées à la fin et bilan (case ${sheet.regulated.box})`,
        regulated === sheet.regulated.cents,
        `Le bilan montre ${euro(sheet.regulated.cents)} de provisions réglementées, le relevé ${euro(regulated)} : un compte ${REGULATED_PROVISIONS_ACCOUNT} est rangé ailleurs dans la présentation du bilan.`,
      ),
    )
  }
  if (sheet.riskCharges) {
    checks.push(
      check(
        'balance-sheet-risk-charges',
        `Provisions pour risques et charges à la fin et bilan (case ${sheet.riskCharges.box})`,
        risks === sheet.riskCharges.cents,
        `Le bilan montre ${euro(sheet.riskCharges.cents)} de provisions pour risques et charges, le relevé ${euro(risks)} : un compte ${riskOrCharge} est rangé ailleurs dans la présentation du bilan.`,
      ),
    )
  }
  if (input.incomeStatement) {
    const lines = defs.filter((d) => d.kind === 'line')
    const books = (col: ProvisionColumn) => lines.reduce((s, d) => s + totals.get(d.id)![col], 0)
    const is = input.incomeStatement
    const dotations = is.operating.dotationsCents + is.financial.dotationsCents + is.exceptional.dotationsCents
    const reprises = is.operating.reprisesCents + is.financial.reprisesCents + is.exceptional.reprisesCents
    checks.push(
      check(
        'income-statement-dotations',
        'Dotations du relevé et dotations aux provisions du compte de résultat',
        books('increase') === dotations,
        `Les dotations du relevé (${euro(books('increase'))}) diffèrent des dotations aux provisions et dépréciations du compte de résultat (${euro(dotations)}, comptes ${incomeStatementAccounts('dotations')}) : une provision est dotée par un autre compte, ou une dotation n'a pas sa contrepartie dans un compte de provision.`,
      ),
      check(
        'income-statement-reprises',
        'Reprises du relevé et reprises sur provisions du compte de résultat',
        books('decrease') === reprises,
        `Les reprises du relevé (${euro(books('decrease'))}) diffèrent des reprises sur provisions et dépréciations du compte de résultat (${euro(reprises)}, comptes ${incomeStatementAccounts('reprises')}) : une provision utilisée ou reprise est passée par un autre compte.`,
      ),
    )
  }
  if (!sheet.regulated || !sheet.riskCharges) warnings.push("La présentation du bilan n'a pas de ligne de provisions avec sa case officielle : le rapprochement avec le bilan n'est pas complet.")

  // Accounts of provisions that no line of the table takes (`lignesDuTableau`)
  const unplaced = input.movements.filter((m) => (m.openingCents !== 0 || m.increaseCents !== 0 || m.decreaseCents !== 0) && !provisionLineOf(defs, m.code)).map((m) => m.code)
  if (unplaced.length > 0) warnings.push(`Aucune ligne du tableau ne reprend ${unplaced.length > 1 ? 'les comptes' : 'le compte'} ${unplaced.join(', ')} : reportez-en les mouvements à la main sur la ligne qui convient.`)

  // Deductibility: dotations the register does not explain.
  const booksDotations = defs.filter((d) => d.kind === 'line' && !isRegulated(d)).reduce((s, d) => s + totals.get(d.id)!.increase, 0)
  const registerDotations = input.register.filter((p) => p.movementCents > 0).reduce((s, p) => s + p.movementCents, 0)
  if (booksDotations > registerDotations) {
    warnings.push(
      `${euro(booksDotations - registerDotations)} de dotations aux provisions et dépréciations ne correspondent à aucune provision du registre : Kledg ne sait pas si elles sont déductibles. Enregistrez-les dans Risques et charges ou Dépréciations.`,
    )
  }
  const taxedReprises = input.register.filter((p) => !p.taxDeductible && p.movementCents < 0).reduce((s, p) => s - p.movementCents, 0)
  if (taxedReprises > 0) {
    warnings.push(`Reprises de provisions non déductibles de l'exercice : ${euro(taxedReprises)}. Déjà taxées lors de leur dotation, elles se déduisent du résultat fiscal.`)
  }
  return { checks, warnings }
}
