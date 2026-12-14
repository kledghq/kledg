/**
 * Form 2057-SD 2026, "État des échéances des créances et des dettes à la
 * clôture de l'exercice" (régime réel normal, CGI art. 53 A), on plain
 * values (pure; inputs in cents, boxes in whole euros; the totals VT and VY
 * come from form2057Receivables and form2057Debts of @kledg/law, which add
 * the rounded lines).
 *
 * Gross amounts (before impairment, notice 2032-NOT-SD: "pour leur montant
 * brut (avant provision)") are the balances of the accounts at the closing,
 * account by account: a debit balance is a receivable, a credit balance a
 * debt. The lines, their boxes and the accounts each takes for the sense of
 * its balance come from liasseTableLines and liasseLinesOfAccount of
 * @kledg/law (the accounts of the list of PCG art. 1121-1 that bear the
 * label of the line, or that the IR4 table of art. 821-1 puts on the poste
 * of the same name). An account no line takes (an advance received on 419,
 * a suspense account of 47, a supplier in debit) is left out and listed in
 * the warnings.
 *
 * Maturities are not in the books: the part of the receivables at more than
 * one year, and of the debts at more than one and more than five years, is
 * the answer of the annexe. When the answer is zero, every line is due
 * within a year; otherwise the totals come from the answer and the split
 * line by line is to fill by hand. Without an answer, the split is asked.
 *
 * The bank debts split by their term at origin (VG one year at most, VH
 * more than one year): an account the law puts on VG alone (the overdrafts
 * of 51) goes there; the loans of 164, on either line by their term at
 * origin, which the books do not hold, leave both boxes to fill by hand.
 *
 * Box codes: form n° 2057-SD 2026 (liasse 2050, impots.gouv.fr). The form
 * prints codes for the gross amount of every line, for the split of the
 * three lines of financial assets (UL to US, UT to UW) and for the totals
 * (VT, VU, VV; VY, VZ); the other columns have no code.
 */

import type { AccountYear } from '@/lib/annexe/build-annexe'
import { formatCentsFr } from '@/lib/utils/money'
import { currentAccountAccounts, form2057Debts, form2057Receivables, liasseLinesOfAccount, liasseTableLines, type LiasseLine } from '@kledg/law'
import { amount, cell, check, eurosAmount, eurosOf, lawForm, manual, sumCells, wholeEuros, type LiasseCell, type LiasseCheck, type LiasseForm, type LiasseRow, liasseDay } from './cells'

/** The partners' current account, 455 (PCG art. 1214-45). */
const PARTNERS_ACCOUNT = currentAccountAccounts().partners.number

const balanceOf = (a: AccountYear) => a.openingCents + a.debitCents - a.creditCents
const matches = (code: string, prefixes: readonly string[]) => prefixes.some((p) => code.startsWith(p))

interface LineGross {
  /** Accounts the law puts on this line alone. */
  cents: number
  accounts: string[]
  /** Accounts the law puts on this line or another by a fact the books do not hold (164: the term at origin); their amount is counted on the last of those lines, as a hint. */
  undecided: boolean
  undecidedCents: number
  undecidedAccounts: string[]
}

/**
 * Gross amount of each line of a cadre: each account with a balance on the
 * side of the cadre goes to the lines `liasseLinesOfAccount` gives (the
 * first when two take it unconditionally), or is undecided between
 * conditional lines; an account no line takes is `unplaced`.
 */
function grossByLine(lines: readonly LiasseLine[], accounts: readonly AccountYear[], side: 'debit' | 'credit', millesime: number) {
  const out = new Map<string, LineGross>(lines.map((l) => [l.line, { cents: 0, accounts: [], undecided: false, undecidedCents: 0, undecidedAccounts: [] }]))
  const unplaced: string[] = []
  for (const a of accounts) {
    const b = side === 'debit' ? balanceOf(a) : -balanceOf(a)
    if (b <= 0) continue
    const candidates = /^[1-9]\d*$/.test(a.code) ? lawForm(liasseLinesOfAccount({ millesime, table: '2057', account: a.code, balance: side }), '2057-SD').lines.filter((l) => out.has(l.line)) : []
    if (candidates.length === 0) {
      unplaced.push(a.code)
      continue
    }
    if (candidates.length > 1 && candidates.every((l) => l.conditional)) {
      for (const l of candidates) {
        const g = out.get(l.line)!
        g.undecided = true
        g.undecidedAccounts.push(a.code)
      }
      out.get(candidates.at(-1)!.line)!.undecidedCents += b
      continue
    }
    const g = out.get(candidates[0]!.line)!
    g.cents += b
    g.accounts.push(a.code)
  }
  return { byLine: out, unplaced }
}

export interface Form2057Input {
  /** Opening balance and movements of the year of every account (validated entries, closing entry excluded). */
  accounts: readonly AccountYear[]
  /** Answers of the annexe: part of the receivables at more than one year, of the debts at more than one and five years. */
  receivableMaturities: { overOneYearCents: number } | null
  debtMaturities: { overOneYearCents: number; overFiveYearsCents: number } | null
  /** "Dettes" of the complete balance sheet (box EC), null when the layout has none. */
  balanceSheetDebtsCents: number | null
}

const ASK_RECEIVABLES = "Indiquez la part des créances à plus d'un an dans l'annexe (état des créances)."
const ASK_DEBTS = "Indiquez la part des dettes à plus d'un an et à plus de cinq ans dans l'annexe (état des dettes)."
const SPLIT_BY_HAND = "La part à plus d'un an répondue dans l'annexe n'est pas nulle : ventilez-la ligne par ligne."

export function buildForm2057(input: Form2057Input, millesime: number): LiasseForm {
  const euro = formatCentsFr
  const rm = input.receivableMaturities
  const dm = input.debtMaturities
  const day = liasseDay(millesime)
  const sumOf = (list: readonly AccountYear[], prefixes: readonly string[], side: 'debit' | 'credit', except: readonly string[] = []) =>
    list.filter((a) => matches(a.code, prefixes) && !matches(a.code, except)).reduce((s, a) => s + (side === 'debit' ? a.debitCents : a.creditCents), 0)
  const table = lawForm(liasseTableLines({ millesime, table: '2057' }), '2057-SD').lines
  const cadre = (section: 'A' | 'B') => table.filter((l) => l.section === section)
  const amountLines = (section: 'A' | 'B') => cadre(section).filter((l) => l.role === 'amount' && l.accounts.length > 0)
  const totalOf = (section: 'A' | 'B') => cadre(section).find((l) => l.role === 'total')!
  const partOf = (l: LiasseLine) => table.find((x) => x.role === 'of' && x.of === l.line)

  // Cadre A
  const receivables = grossByLine(amountLines('A'), input.accounts, 'debit', millesime)
  const receivableRows: LiasseRow[] = []
  const receivableGross: LiasseCell[] = []
  const receivableCents: Record<string, number> = {}
  for (const l of cadre('A')) {
    if (l.role !== 'amount') continue
    const [box, shortBox = null, longBox = null] = l.boxes
    if (l.accounts.length === 0) {
      // A line no account bears (Z1, titres prêtés): Kledg does not follow it
      const part = partOf(l)
      const lent = manual(box!, 'Montant brut', `${l.label} : Kledg ne suit pas les prêts de titres.${part ? ` La dépréciation antérieurement constituée va en case ${part.boxes[0]}.` : ''}`)
      receivableGross.push(lent)
      receivableRows.push({ id: `receivable-${l.line}`, label: l.label, cells: [lent, manual(shortBox, 'À 1 an au plus', `Voir la case ${box}.`), manual(longBox, "À plus d'un an", `Voir la case ${box}.`)] })
      continue
    }
    const g = receivables.byLine.get(l.line)!
    const gross = cell(box!, 'Montant brut', amount(g.cents, day), 'books', { accounts: g.accounts })
    receivableGross.push(gross)
    receivableCents[box!] = g.cents
    const split: LiasseCell[] =
      rm === null
        ? [manual(shortBox, 'À 1 an au plus', ASK_RECEIVABLES), manual(longBox, "À plus d'un an", ASK_RECEIVABLES)]
        : rm.overOneYearCents === 0
          ? [cell(shortBox, 'À 1 an au plus', amount(g.cents, day), 'answer', { note: `Aucune créance à plus d'un an (réponse de l'annexe).` }), cell(longBox, "À plus d'un an", amount(0, day), 'answer')]
          : [manual(shortBox, 'À 1 an au plus', SPLIT_BY_HAND), manual(longBox, "À plus d'un an", SPLIT_BY_HAND)]
    receivableRows.push({ id: `receivable-${l.line}`, label: l.label, cells: [gross, ...split] })
  }
  const receivableTotal = totalOf('A')
  const [vtBox, vuBox, vvBox] = receivableTotal.boxes as [string, string, string]
  const receivableLaw = lawForm(form2057Receivables({ millesime, gross: receivableCents as Parameters<typeof form2057Receivables>[0]['gross'] }), '2057-SD')
  const vt = { ...sumCells(vtBox, 'Montant brut', receivableGross), value: eurosAmount(receivableLaw.lines.VT) }
  const vtEuros = eurosOf(vt) ?? 0
  /** Exact total of the books, for the checks: the boxes are rounded. */
  const vtCents = [...receivables.byLine.values()].reduce((s, g) => s + g.cents, 0)
  receivableRows.push({
    id: 'receivable-total',
    label: 'Totaux',
    total: true,
    cells: [
      vt,
      rm === null ? manual(vuBox, 'À 1 an au plus', ASK_RECEIVABLES) : { ...cell(vuBox, 'À 1 an au plus', eurosAmount(vtEuros - wholeEuros(rm.overOneYearCents, day)), 'answer'), ...(vt.pending ? { pending: vt.pending } : {}) },
      rm === null ? manual(vvBox, "À plus d'un an", ASK_RECEIVABLES) : cell(vvBox, "À plus d'un an", amount(rm.overOneYearCents, day), 'answer', { note: "Part répondue dans l'annexe." }),
    ],
  })
  // LAW-MISSING: the boxes of the renvois of cadre A (VD, VE, VF) and of cadre B (VJ, VK, VL), form 2057-SD (liasseTableLines leaves the renvois out); the loans are the accounts of its line "Prêts"
  const loans = table.find((l) => l.line === 'Prets')
  const loanAccounts = loans?.accounts ?? []
  const loansGranted = sumOf(input.accounts, loanAccounts, 'debit')
  const loansRepaid = sumOf(input.accounts, loanAccounts, 'credit')
  const associatesDebit = input.accounts.filter((a) => a.code.startsWith(PARTNERS_ACCOUNT)).reduce((s, a) => s + Math.max(balanceOf(a), 0), 0)
  const receivableNotes = [
    cell('VD', "Montant des prêts accordés en cours d'exercice", amount(loansGranted, day), 'books', { accounts: [...loanAccounts] }),
    cell('VE', "Montant des remboursements obtenus en cours d'exercice", amount(loansRepaid, day), 'books', { accounts: [...loanAccounts] }),
    manual('VF', 'Prêts et avances consentis aux associés (personnes physiques)', `Kledg ne distingue pas les associés personnes physiques dans le compte ${PARTNERS_ACCOUNT}.`, associatesDebit > 0 ? amount(associatesDebit, day) : undefined),
  ]

  // Cadre B
  const debts = grossByLine(amountLines('B'), input.accounts, 'credit', millesime)
  const debtSplit = (g: number): LiasseCell[] =>
    dm === null
      ? [manual(null, 'À 1 an au plus', ASK_DEBTS), manual(null, "À plus d'1 an et 5 ans au plus", ASK_DEBTS), manual(null, 'À plus de 5 ans', ASK_DEBTS)]
      : dm.overOneYearCents === 0
        ? [cell(null, 'À 1 an au plus', amount(g, day), 'answer', { note: `Aucune dette à plus d'un an (réponse de l'annexe).` }), cell(null, "À plus d'1 an et 5 ans au plus", amount(0, day), 'answer'), cell(null, 'À plus de 5 ans', amount(0, day), 'answer')]
        : [manual(null, 'À 1 an au plus', SPLIT_BY_HAND), manual(null, "À plus d'1 an et 5 ans au plus", SPLIT_BY_HAND), manual(null, 'À plus de 5 ans', SPLIT_BY_HAND)]
  const debtRows: LiasseRow[] = []
  const debtGross: LiasseCell[] = []
  const debtCents: Record<string, number> = {}
  /** Exact total of the computed lines, for the checks: the boxes are rounded. */
  let vyCents = 0
  for (const l of cadre('B')) {
    if (l.role !== 'amount') continue
    const box = l.boxes[0]!
    if (l.accounts.length === 0) {
      // A line no account bears (Z2, titres empruntés): Kledg does not follow it
      const borrowed = manual(box, 'Montant brut', `${l.label} : Kledg ne suit pas les prêts de titres.`)
      debtGross.push(borrowed)
      debtRows.push({ id: `debt-${l.line}`, label: l.label, cells: [borrowed, ...debtSplit(0).map((c) => ({ ...c, value: null, source: 'manual' as const, note: `Voir la case ${box}.` }))] })
      continue
    }
    const g = debts.byLine.get(l.line)!
    if (g.undecided) {
      const why = `Kledg ne connaît pas la durée à l'origine des emprunts du compte ${g.undecidedAccounts.join(', ')} : répartissez-les entre les lignes des emprunts auprès des établissements de crédit.`
      const hint = g.cents + g.undecidedCents
      const gross = manual(box, 'Montant brut', why, hint > 0 ? amount(hint, day) : undefined)
      debtGross.push(gross)
      debtRows.push({ id: `debt-${l.line}`, label: l.label, cells: [gross, ...debtSplit(0).map((c) => ({ ...c, value: null, source: 'manual' as const, note: why }))] })
      continue
    }
    const note = l.conditional && g.cents > 0 ? { note: "Découverts et concours bancaires, à un an au plus à l'origine." } : {}
    const gross = cell(box, 'Montant brut', amount(g.cents, day), 'books', { accounts: g.accounts, ...note })
    debtGross.push(gross)
    vyCents += g.cents
    debtCents[box] = g.cents
    debtRows.push({ id: `debt-${l.line}`, label: l.label, cells: [gross, ...debtSplit(g.cents)] })
  }
  const debtTotal = totalOf('B')
  const [vyBox, vzBox] = debtTotal.boxes as [string, string]
  const vy = { ...sumCells(vyBox, 'Montant brut', debtGross), value: eurosAmount(lawForm(form2057Debts({ millesime, gross: debtCents as Parameters<typeof form2057Debts>[0]['gross'] }), '2057-SD').lines.VY) }
  const vyEuros = eurosOf(vy) ?? 0
  // Columns 3 and 4 are rounded, column 2 is the rest of the rounded total.
  // Kledg holds the parts at more than one and five years for all the debts,
  // not line by line, so form2057Debts cannot split them: the totals of the
  // columns are those of the annexe.
  const overFive = dm ? wholeEuros(dm.overFiveYearsCents, day) : 0
  const oneToFive = dm ? wholeEuros(dm.overOneYearCents - dm.overFiveYearsCents, day) : 0
  debtRows.push({
    id: 'debt-total',
    label: 'Totaux',
    total: true,
    cells: [
      vy,
      dm === null ? manual(vzBox, 'À 1 an au plus', ASK_DEBTS) : { ...cell(vzBox, 'À 1 an au plus', eurosAmount(vyEuros - oneToFive - overFive), 'answer'), ...(vy.pending ? { pending: vy.pending } : {}) },
      dm === null ? manual(null, "À plus d'1 an et 5 ans au plus", ASK_DEBTS) : cell(null, "À plus d'1 an et 5 ans au plus", eurosAmount(oneToFive), 'answer'),
      dm === null ? manual(null, 'À plus de 5 ans', ASK_DEBTS) : cell(null, 'À plus de 5 ans', eurosAmount(overFive), 'answer'),
    ],
  })
  const loanPrefixes = ['16']
  const loanExcept = ['1688', '169']
  const associatesCredit = input.accounts.filter((a) => a.code.startsWith(PARTNERS_ACCOUNT)).reduce((s, a) => s + Math.max(-balanceOf(a), 0), 0)
  const debtNotes = [
    cell('VJ', "Emprunts souscrits en cours d'exercice", amount(sumOf(input.accounts, loanPrefixes, 'credit', loanExcept), day), 'books', { accounts: ['16'], note: 'Crédits des comptes 16, intérêts courus (1688) exclus.' }),
    cell('VK', "Emprunts remboursés en cours d'exercice", amount(sumOf(input.accounts, loanPrefixes, 'debit', loanExcept), day), 'books', { accounts: ['16'] }),
    manual('VL', 'Montant des divers emprunts et dettes contractés auprès des associés personnes physiques', `Kledg ne distingue pas les associés personnes physiques dans le compte ${PARTNERS_ACCOUNT}.`, associatesCredit > 0 ? amount(associatesCredit, day) : undefined),
  ]

  const checks: LiasseCheck[] = []
  const warnings: string[] = []
  if (input.balanceSheetDebtsCents !== null) {
    checks.push(
      check(
        'balance-sheet-debts',
        'Total des dettes (VY) et dettes du bilan (case EC)',
        vyCents === input.balanceSheetDebtsCents,
        `Le bilan montre ${euro(input.balanceSheetDebtsCents)} de dettes, l'état des échéances ${euro(vyCents)} : un compte de dettes est rangé ailleurs dans la présentation du bilan, ou un compte de la classe 4 a un solde inhabituel.`,
      ),
    )
  } else warnings.push("Le bilan n'a pas de ligne « Dettes » (case EC) : le rapprochement avec le bilan n'est pas fait.")
  if (rm && rm.overOneYearCents > vtCents) warnings.push(`La part des créances à plus d'un an répondue dans l'annexe (${euro(rm.overOneYearCents)}) dépasse le total des créances.`)
  const unplaced = [...receivables.unplaced.map((code) => `${code} (débiteur)`), ...debts.unplaced.map((code) => `${code} (créditeur)`)]
  if (unplaced.length > 0) {
    warnings.push(`Aucune ligne de l'état des échéances ne reprend ${unplaced.length > 1 ? 'les comptes' : 'le compte'} ${unplaced.join(', ')} (lignes de la liasse de @kledg/law) : reportez ${unplaced.length > 1 ? 'leur solde' : 'son solde'} à la main sur la ligne qui convient s'il s'agit d'une créance ou d'une dette.`)
  }
  if (dm && dm.overOneYearCents > vyCents) warnings.push(`La part des dettes à plus d'un an répondue dans l'annexe (${euro(dm.overOneYearCents)}) dépasse le total des dettes.`)

  return {
    id: '2057',
    number: '2057-SD',
    title: "État des échéances des créances et des dettes à la clôture de l'exercice",
    sections: [
      { id: 'receivables', title: 'Cadre A. État des créances', columns: ['Montant brut', 'À 1 an au plus', "À plus d'un an"], rows: receivableRows },
      { id: 'receivable-notes', title: 'Cadre A. Renvois', columns: null, rows: receivableNotes.map((c, i) => ({ id: `receivable-note-${i}`, label: c.label, cells: [c] })) },
      { id: 'debts', title: 'Cadre B. État des dettes', columns: ['Montant brut', 'À 1 an au plus', "À plus d'1 an et 5 ans au plus", 'À plus de 5 ans'], rows: debtRows },
      { id: 'debt-notes', title: 'Cadre B. Renvois', columns: null, rows: debtNotes.map((c, i) => ({ id: `debt-note-${i}`, label: c.label, cells: [c] })) },
    ],
    checks,
    warnings,
    required: { value: true, reason: null },
  }
}
