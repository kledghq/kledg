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
 * come from form2033DProvisions and form2056Provisions of @kledg/law.
 * The checks against the register, the balance sheet and the income
 * statement stay on the cents of the books.
 *
 * Accounts (PCG art. 1121-1 as amended by règlement ANC 2022-06): 145
 * amortissements dérogatoires, other 14 provisions réglementées, 15
 * provisions pour risques et charges, 29 dépréciations des immobilisations,
 * 39 des stocks et en-cours, 491 des comptes clients, other 49 and 59 the
 * other dépréciations. The most specific prefix wins.
 *
 * Deductibility (CGI art. 39, 1-5°): Kledg knows it only for the provisions
 * of its register (lib/provisions, flag taxDeductible); the dotations of
 * those marked non deductible fill cadre I C (total 780, carried to line
 * 322 of 2033-B-SD). A dotation the register does not explain is flagged.
 *
 * Box codes: form n° 2033-D-SD 2026 (liasse 2033-SD, impots.gouv.fr) and
 * its notice n° 2033-NOT-SD.
 */

import { form2033DProvisions } from '@kledg/law'
import { cancelledEntries, type LedgerLine } from '@/lib/annexe/movements'
import type { ProvisionCategory } from '@/lib/provisions/rules'
import { formatCentsFr } from '@/lib/utils/money'
import { DEROGATORY_ACCOUNT, DEROGATORY_ALLOWANCE_ACCOUNT, DEROGATORY_REVERSAL_ACCOUNT, provisionAccountOf, provisionAllowanceOf } from './law-accounts'
import { amount, cell, check, eurosAmount, lawForm, manual, sumCells, wholeEuros, type LiasseCheck, type LiasseRow, type LiasseSection, liasseDay } from './cells'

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

/** Accounts of provisions and dépréciations: 14, 15, 29, 39, 49, 59. */
export function isProvisionAccount(code: string): boolean {
  return /^(14|15|29|39|49|59)/.test(code)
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
  id: string
  label: string
  prefixes: readonly string[]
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
export type ProvisionDef = ProvisionLineDef | ProvisionTotalDef

const c = (opening: string, increase: string, decrease: string, closing: string): Record<ProvisionColumn, string> => ({ opening, increase, decrease, closing })

// LAW-MISSING: the box codes of the 2033-D-SD cadre I (600 to 686) and the subdivisions 14 and 491 of its lines, notice 2033-NOT-SD (no function lists them)
/** Form 2033-D-SD 2026, cadre I A. "Dont majorations exceptionnelles de 30 %" (601 to 607) is added by the builder. */
export const PROVISIONS_2033D: readonly ProvisionDef[] = [
  { kind: 'line', id: 'derogatory', label: 'Amortissements dérogatoires', prefixes: [DEROGATORY_ACCOUNT], codes: c('600', '602', '604', '606') },
  { kind: 'line', id: 'otherRegulated', label: 'Autres provisions réglementées', prefixes: ['14'], codes: c('610', '612', '614', '616') },
  { kind: 'line', id: 'riskCharges', label: 'Provisions pour risques et charges', prefixes: [provisionAccountOf('riskOrCharge')], codes: c('620', '622', '624', '626') },
  { kind: 'line', id: 'fixedAssets', label: 'Provisions pour dépréciation sur immobilisations', prefixes: [provisionAccountOf('fixedAssets')], codes: c('630', '632', '634', '636') },
  { kind: 'line', id: 'inventory', label: 'Provisions pour dépréciation sur stocks et en cours', prefixes: [provisionAccountOf('stocks')], codes: c('640', '642', '644', '646') },
  { kind: 'line', id: 'customers', label: 'Provisions pour dépréciation sur comptes clients', prefixes: ['491'], codes: c('650', '652', '654', '656') },
  { kind: 'line', id: 'otherImpairment', label: 'Autres provisions pour dépréciation', prefixes: [provisionAccountOf('thirdParties'), provisionAccountOf('securities')], codes: c('660', '662', '664', '666') },
  {
    kind: 'total',
    id: 'total',
    label: 'Total',
    of: ['derogatory', 'otherRegulated', 'riskCharges', 'fixedAssets', 'inventory', 'customers', 'otherImpairment'],
    codes: c('680', '682', '684', '686'),
  },
]

/** The line of `defs` an account belongs to: the most specific matching prefix. */
export function provisionLineOf(defs: readonly ProvisionDef[], code: string): ProvisionLineDef | null {
  let best: ProvisionLineDef | null = null
  let bestLength = -1
  for (const def of defs) {
    if (def.kind !== 'line') continue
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
  // The amounts at the end and the totals the form rule of @kledg/law computes
  for (const def of defs) {
    const t = out.get(def.id)!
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
 * Dotations and reprises of provisions and dépréciations in the income
 * statement (PCG art. 1221-68 and 1222-78, chart amended by règlement ANC
 * 2022-06): 6815, 6816, 6817 and 7815, 7816, 7817 (exploitation); 6865,
 * 6866 and 7865, 7866 (financières); 6872 to 6876 and 7872 to 7876
 * (exceptionnelles). The amortissements (6811, 6861, 6862, 6871, 7811) are
 * not provisions.
 */
export function incomeStatementProvisions(accounts: ReadonlyArray<{ code: string; debitCents: number; creditCents: number }>): IncomeStatementProvisions {
  const debit = (prefixes: string[]) => accounts.filter((a) => prefixes.some((p) => a.code.startsWith(p))).reduce((s, a) => s + a.debitCents - a.creditCents, 0)
  const credit = (prefixes: string[]) => -debit(prefixes)
  // From @kledg/law: 6817/7817 (third parties, operating), 6866/7866 (marketable securities), 6876/7876 (third parties, exceptional), 6872/7872 (derogatory depreciation)
  const thirdParties = provisionAllowanceOf('thirdParties', 'operating')
  const securities = provisionAllowanceOf('securities', 'financial')
  const thirdPartiesExceptional = provisionAllowanceOf('thirdParties', 'exceptional')
  // LAW-MISSING: the subdivisions 6815, 6816, 6865, 6873 to 6875 and 7815, 7816, 7865, 7873 to 7875 of the list of accounts (provisions for risks and charges, impairment of fixed assets, regulated provisions), PCG art. 1121-1 (`provisionAccounts` gives only 681, 686, 687 and 78, which also hold the depreciation)
  return {
    operating: { dotationsCents: debit(['6815', '6816', thirdParties.allowance]), reprisesCents: credit(['7815', '7816', thirdParties.reversal]) },
    financial: { dotationsCents: debit(['6865', securities.allowance]), reprisesCents: credit(['7865', securities.reversal]) },
    exceptional: {
      dotationsCents: debit([DEROGATORY_ALLOWANCE_ACCOUNT, '6873', '6874', '6875', thirdPartiesExceptional.allowance]),
      reprisesCents: credit([DEROGATORY_REVERSAL_ACCOUNT, '7873', '7874', '7875', thirdPartiesExceptional.reversal]),
    },
  }
}

export interface ProvisionsResult {
  sections: LiasseSection[]
  checks: LiasseCheck[]
  warnings: string[]
  /** Total of the non-deductible dotations (computed part of 780). */
  nonDeductibleCents: number
}

/** Form 2033-D-SD cadre I: A (relevé), B (amortissements dérogatoires), C (non deductible). */
export function provisions2033D(input: ProvisionsInput, millesime: number): ProvisionsResult {
  const totals = provisionTotals(PROVISIONS_2033D, input.movements)
  const law = lawForm(form2033DProvisions({ millesime, ...provisionColumnsCents(PROVISIONS_2033D, totals) }), '2033-D-SD')
  const euros = provisionEuros(PROVISIONS_2033D, totals, law.lines, millesime)
  const derogatory = totals.get('derogatory')!
  const noDerogatory = PROVISION_COLUMNS.every((col) => derogatory[col] === 0)

  // A. The relevé, with the "dont 30 %" line after the derogatory depreciation.
  const rows: LiasseRow[] = []
  for (const def of PROVISIONS_2033D) {
    rows.push(gridRow(def, euros.get(def.id)!, totals.get(def.id)!.accounts))
    if (def.id === 'derogatory') {
      const codes = c('601', '603', '605', '607')
      rows.push({
        id: 'exceptional30',
        label: 'Dont majorations exceptionnelles de 30 %',
        cells: PROVISION_COLUMNS.map((col) =>
          noDerogatory
            ? cell(codes[col], PROVISION_COLUMN_LABELS[col], amount(0, liasseDay(millesime)), 'books', { note: "Aucun amortissement dérogatoire dans les écritures (compte 145)." })
            : manual(codes[col], PROVISION_COLUMN_LABELS[col], "Kledg ne distingue pas les majorations exceptionnelles de 30 % dans le compte 145 : indiquez la part qui en relève."),
        ),
      })
    }
  }

  // B. Derogatory depreciation by line of fixed assets: only the totals are in the books.
  const derogatoryLines: Array<[string, string, string]> = [
    ['Fonds commercial', '681', '683'],
    ['Autres immobilisations incorporelles', '700', '705'],
    ['Terrains', '710', '715'],
    ['Constructions', '720', '725'],
    ['Installations techniques, matériel et outillage', '730', '735'],
    ['Installations générales, agencements et aménagements divers', '740', '745'],
    ['Matériel de transport', '750', '755'],
    ['Autres immobilisations corporelles', '760', '765'],
  ]
  const byAsset = (label: string, box: string) =>
    noDerogatory
      ? cell(box, label, amount(0, liasseDay(millesime)), 'books')
      : manual(box, label, "Kledg ne suit pas les amortissements dérogatoires immobilisation par immobilisation : ventilez les mouvements du compte 145.")
  const derogatoryRows: LiasseRow[] = [
    ...derogatoryLines.map(([label, dotation, reprise], i) => ({ id: `derogatory-${i}`, label, cells: [byAsset('Dotations', dotation), byAsset('Reprises', reprise)] })),
    {
      id: 'derogatory-total',
      label: 'Total',
      total: true,
      cells: [
        cell('770', 'Dotations', amount(derogatory.increase, liasseDay(millesime)), 'books', { accounts: derogatory.accounts }),
        cell('775', 'Reprises', amount(derogatory.decrease, liasseDay(millesime)), 'books', { accounts: derogatory.accounts }),
      ],
    },
  ]

  // C. Dotations not deductible: the register's provisions marked so.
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

  return { sections, ...provisionChecks(PROVISIONS_2033D, totals, input), nonDeductibleCents }
}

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

  // Balance sheet: regulated provisions (14) and provisions for risks and charges (15, provisionAccounts of @kledg/law).
  // LAW-MISSING: 14 "Provisions réglementées" (PCG art. 1211-14), no function of the provision accounts returns it
  const regulated = defs.filter((d) => d.kind === 'line' && d.prefixes.some((p) => p.startsWith('14'))).reduce((s, d) => s + totals.get(d.id)!.closing, 0)
  const riskOrCharge = provisionAccountOf('riskOrCharge')
  const risks = defs.filter((d) => d.kind === 'line' && d.prefixes.some((p) => p.startsWith(riskOrCharge))).reduce((s, d) => s + totals.get(d.id)!.closing, 0)
  const sheet = input.balanceSheet
  if (sheet.regulated) {
    checks.push(
      check(
        'balance-sheet-regulated',
        `Provisions réglementées à la fin et bilan (case ${sheet.regulated.box})`,
        regulated === sheet.regulated.cents,
        `Le bilan montre ${euro(sheet.regulated.cents)} de provisions réglementées, le relevé ${euro(regulated)} : un compte 14 est rangé ailleurs dans la présentation du bilan.`,
      ),
    )
  }
  if (sheet.riskCharges) {
    checks.push(
      check(
        'balance-sheet-risk-charges',
        `Provisions pour risques et charges à la fin et bilan (case ${sheet.riskCharges.box})`,
        risks === sheet.riskCharges.cents,
        `Le bilan montre ${euro(sheet.riskCharges.cents)} de provisions pour risques et charges, le relevé ${euro(risks)} : un compte 15 est rangé ailleurs dans la présentation du bilan.`,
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
        `Les dotations du relevé (${euro(books('increase'))}) diffèrent des dotations aux provisions et dépréciations du compte de résultat (${euro(dotations)}, comptes 6815 à 6817, 6865, 6866, 6872 à 6876) : une provision est dotée par un autre compte, ou une dotation n'a pas sa contrepartie dans un compte de provision.`,
      ),
      check(
        'income-statement-reprises',
        'Reprises du relevé et reprises sur provisions du compte de résultat',
        books('decrease') === reprises,
        `Les reprises du relevé (${euro(books('decrease'))}) diffèrent des reprises sur provisions et dépréciations du compte de résultat (${euro(reprises)}, comptes 7815 à 7817, 7865, 7866, 7872 à 7876) : une provision utilisée ou reprise est passée par un autre compte.`,
      ),
    )
  }
  if (!sheet.regulated || !sheet.riskCharges) warnings.push("La présentation du bilan n'a pas de ligne de provisions avec sa case officielle : le rapprochement avec le bilan n'est pas complet.")

  // Deductibility: dotations the register does not explain.
  const booksDotations = defs.filter((d) => d.kind === 'line' && !d.prefixes.some((p) => p.startsWith('14'))).reduce((s, d) => s + totals.get(d.id)!.increase, 0)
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
