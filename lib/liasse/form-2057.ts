/**
 * Form 2057-SD 2026, "État des échéances des créances et des dettes à la
 * clôture de l'exercice" (régime réel normal, CGI art. 53 A), on plain
 * values (pure; inputs in cents, boxes in whole euros; the totals VT and VY
 * come from `etatDesCreances` and `etatDesDettes` of the 2057 module, which add
 * the rounded lines).
 *
 * Gross amounts (before impairment, notice 2032-NOT-SD: "pour leur montant
 * brut (avant provision)") are the balances of the accounts at the closing,
 * account by account. The lines, their boxes and the accounts each takes
 * for the sense of its balance come from `lignesDuTableau` and
 * `lignesDuCompte` of the 2057 module, read with PCG art. 821-1: an account
 * the IR4 table cites without (D) or (C) goes to its poste whatever the
 * sense of its balance, so a supplier in debit (401) lowers "Fournisseurs"
 * and a customer in credit (411) lowers "Autres créances clients". An
 * account the law puts on no line (167 other equity, 4191 advances received,
 * 4091, 169, 2768 itself, a suspense account of 47) is left out and listed
 * in the warnings when it is an account of third parties (class 4) or of a
 * heading the table takes (16, 17, 26, 27, 51).
 *
 * 4088 goes on "Fournisseurs" or "Dettes sur immobilisations" by what it
 * relates to (`byWhatItRelatesTo`, renvoi (c) of art. 821-1): the books do
 * not say, so the user splits its balance in the answers of the liasse
 * (grid relatedTo2057); until then both lines are to fill by hand.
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
 * The renvois at the foot of the form (VD, VE, VF; VJ, VK, VL) and the lines
 * each covers come from `renvoisDuTableau` of the 2057 module. Loans granted or
 * taken out are the debits (cadre A) or credits (cadre B) of the year of the
 * accounts of those lines, repayments the other side. No text says whether
 * accrued interest (1688, 27684) or bank overdrafts (51) count: Kledg leaves
 * them out (interest is not principal, the movements of a bank account are
 * not loans) and says so on the cell. VF and VL take only the partners who
 * are natural persons: computed when Kledg's shareholders say it (no
 * natural person; or only natural persons and the partners' current account
 * 455 alone on the lines), else to fill by hand with the lines' amount as a
 * hint.
 *
 * Box codes: form n° 2057-SD 2026 (liasse 2050, impots.gouv.fr). The form
 * prints codes for the gross amount of every line, for the split of the
 * three lines of financial assets (UL to US, UT to UW) and for the totals
 * (VT, VU, VV; VY, VZ); the other columns have no code.
 */

import type { AccountYear } from '@/lib/annexe/build-annexe'
import { formatCentsFr } from '@/lib/utils/money'
import { comptesCourants } from '@kledg/law/Pcg_1214_45'
import * as F2057_2025 from '@kledg/law/F2050_2025_2057'
import * as F2057_2026 from '@kledg/law/F2050_2026_2057'
import * as F2057Form from '@kledg/law/F2050_2057'
import { millesimeIn } from '@/lib/law/millesime'
import { money } from '@kledg/law/valeurs'
import { liasseLineOf, type LiasseLine } from './table-lines'
import { answered as answeredGrid, centsAt, type LiasseAnswers } from './answers'
import { amount, cell, check, eurosAmount, eurosOf, accountStarts, lawEuros, lawModule, manual, sumCells, wholeEuros, type LiasseCell, type LiasseCheck, type LiasseForm, type LiasseRow, liasseDay } from './cells'

/** The partners' current account, 455 (PCG art. 1214-45). */
const PARTNERS_ACCOUNT = String(comptesCourants({}).compteDesAssocies)

// LAW-IN-KLEDG: the millésimes of the 2057-SD held (2025 and 2026), each to its module, for the scopes whose lines and renvois differ by millésime (F2050_2057 dispatches the états des créances et des dettes)
const F2057 = { 2025: { lignesDuCompte: F2057_2025.lignesDuCompte, lignesDuTableau: F2057_2025.lignesDuTableau, renvoisDuTableau: F2057_2025.renvoisDuTableau }, 2026: { lignesDuCompte: F2057_2026.lignesDuCompte, lignesDuTableau: F2057_2026.lignesDuTableau, renvoisDuTableau: F2057_2026.renvoisDuTableau } }
const module2057 = (millesime: number) => lawModule(F2057, millesime, '2057-SD')

/** A renvoi at the foot of the 2057-SD (`renvoisDuTableau`): its box, the lines where the form calls it, and what it counts. */
interface Form2057Footnote {
  box: string
  lines: string[]
  amount: 'granted-or-taken' | 'repaid' | 'closing'
}
const FOOTNOTE_AMOUNTS: Record<string, Form2057Footnote['amount']> = { AccordesOuSouscrits: 'granted-or-taken', Rembourses: 'repaid', MontantALaCloture: 'closing' }

/** The gross amounts of the amount lines of a cadre, in the order of the form, as `etatDesCreances` and `etatDesDettes` take them. */
const grossColumn = (lines: readonly LiasseLine[], cents: Readonly<Record<string, number>>) =>
  lines.filter((l) => l.role === 'amount').map((l) => money(cents[l.boxes[0]!] ?? 0, `2057-SD ${l.boxes[0]}`))

/**
 * Accrued interest on the loans of the renvois (1688 on the borrowings,
 * 27684 on the loans granted): `renvoisDuTableau` leaves to the caller whether
 * it counts as loans granted, taken out or repaid. Kledg choice: no, interest
 * is not principal. Bank overdrafts (51, on the line VG) are left out too:
 * the movements of a bank account are not loans.
 */
const NOT_LOANS = ['1688', '27684', '51']

const balanceOf = (a: AccountYear) => a.openingCents + a.debitCents - a.creditCents
const matches = (code: string, prefixes: readonly string[]) => prefixes.some((p) => code.startsWith(p))
const onLine = (code: string, l: LiasseLine) => matches(code, l.accounts) && !matches(code, l.excluded)

interface LineGross {
  /** Accounts the law puts on this line alone, signed: a balance in the other sense lowers the line. */
  cents: number
  accounts: string[]
  /** Accounts the law puts on this line or another by a fact the books do not hold (164: the term at origin); their amount is counted on the last of those lines, as a hint. */
  undecided: boolean
  undecidedCents: number
  undecidedAccounts: string[]
}

/** An account the law puts on several lines by what it relates to (4088), and its balance in the sense of the lines. */
interface RelatedAccount {
  root: string
  lines: string[]
  cents: number
  accounts: string[]
}

/**
 * Gross amount of each line of both cadres: each account with a balance
 * goes to the lines `lignesDuCompte` gives for the sense of its
 * balance (the first when two take it unconditionally), signed by the cadre
 * (a debit balance adds to a receivable and lowers a debt); an account
 * several lines take by what it relates to is set apart (`related`); one
 * conditional lines share is undecided; an account no line takes is
 * `unplaced`.
 */
function grossByLine(table: readonly LiasseLine[], accounts: readonly AccountYear[], millesime: number) {
  const lines = table.filter((l) => l.role === 'amount' && l.accounts.length > 0)
  const out = new Map<string, LineGross>(lines.map((l) => [l.line, { cents: 0, accounts: [], undecided: false, undecidedCents: 0, undecidedAccounts: [] }]))
  const sectionOf = new Map(lines.map((l) => [l.line, l.section]))
  const related = new Map<string, RelatedAccount>()
  const unplaced: string[] = []
  // The accounts of third parties (class 4) and the headings of the other accounts the table takes (16, 17, 26, 27, 51):
  // another account (capital, a charge) is no receivable nor debt
  const headings = new Set(lines.flatMap((l) => l.accounts.map((a) => a.slice(0, 2))))
  const mayBeOnTheTable = (code: string) => code.startsWith('4') || headings.has(code.slice(0, 2))
  for (const a of accounts) {
    const balance = balanceOf(a)
    if (balance === 0) continue
    const side = balance > 0 ? 'debit' : 'credit'
    const candidates = /^[1-9]\d*$/.test(a.code)
      ? module2057(millesime)
          .lignesDuCompte({ debutsDuNumeroIn: accountStarts(a.code), soldeDebiteurIn: side === 'debit' })
          .lignes.map((l) => liasseLineOf('2057', l))
          .filter((l) => out.has(l.line))
      : []
    if (candidates.length === 0) {
      if (mayBeOnTheTable(a.code)) unplaced.push(`${a.code} (${side === 'debit' ? 'débiteur' : 'créditeur'})`)
      continue
    }
    const signed = (line: string) => (sectionOf.get(line) === 'A' ? balance : -balance)
    const root = candidates.flatMap((l) => l.byWhatItRelatesTo).find((r) => a.code.startsWith(r))
    if (root && candidates.length > 1) {
      const r = related.get(root) ?? { root, lines: candidates.filter((l) => l.byWhatItRelatesTo.includes(root)).map((l) => l.line), cents: 0, accounts: [] }
      r.cents += signed(r.lines[0]!)
      r.accounts.push(a.code)
      related.set(root, r)
      continue
    }
    if (candidates.length > 1 && candidates.every((l) => l.conditional)) {
      for (const l of candidates) {
        const g = out.get(l.line)!
        g.undecided = true
        g.undecidedAccounts.push(a.code)
      }
      out.get(candidates.at(-1)!.line)!.undecidedCents += signed(candidates.at(-1)!.line)
      continue
    }
    const line = candidates[0]!.line
    const g = out.get(line)!
    g.cents += signed(line)
    g.accounts.push(a.code)
  }
  return { byLine: out, related: [...related.values()], unplaced }
}

export interface Form2057Input {
  /** Opening balance and movements of the year of every account (validated entries, closing entry excluded). */
  accounts: readonly AccountYear[]
  /** Answers of the annexe: part of the receivables at more than one year, of the debts at more than one and five years. */
  receivableMaturities: { overOneYearCents: number } | null
  debtMaturities: { overOneYearCents: number; overFiveYearsCents: number } | null
  /** "Dettes" of the complete balance sheet (box EC), null when the layout has none. */
  balanceSheetDebtsCents: number | null
  /** What the user typed for the liasse: the split of 4088 (grid relatedTo2057). */
  answers?: LiasseAnswers
  /** The shareholders of the company by kind (capital composition); null when Kledg holds none. */
  partners?: { naturalPersons: number; legalPersons: number } | null
}

const ASK_RECEIVABLES = "Indiquez la part des créances à plus d'un an dans l'annexe (état des créances)."
const ASK_DEBTS = "Indiquez la part des dettes à plus d'un an et à plus de cinq ans dans l'annexe (état des dettes)."
const SPLIT_BY_HAND = "La part à plus d'un an répondue dans l'annexe n'est pas nulle : ventilez-la ligne par ligne."

/** The label printed for a renvoi of the 2057-SD, by its cadre and what it counts. */
const FOOTNOTE_LABELS: Record<'A' | 'B', Record<Form2057Footnote['amount'], string>> = {
  A: {
    'granted-or-taken': "Montant des prêts accordés en cours d'exercice",
    repaid: "Montant des remboursements obtenus en cours d'exercice",
    closing: 'Prêts et avances consentis aux associés (personnes physiques)',
  },
  B: {
    'granted-or-taken': "Emprunts souscrits en cours d'exercice",
    repaid: "Emprunts remboursés en cours d'exercice",
    closing: 'Montant des divers emprunts et dettes contractés auprès des associés personnes physiques',
  },
}

export function buildForm2057(input: Form2057Input, millesime: number): LiasseForm {
  const euro = formatCentsFr
  const rm = input.receivableMaturities
  const dm = input.debtMaturities
  const answers = input.answers ?? {}
  const day = liasseDay(millesime)
  const table = module2057(millesime)
    .lignesDuTableau({})
    .lignes.map((l) => liasseLineOf('2057', l))
  const cadre = (section: 'A' | 'B') => table.filter((l) => l.section === section)
  const totalOf = (section: 'A' | 'B') => cadre(section).find((l) => l.role === 'total')!
  const zeros = (section: 'A' | 'B') => cadre(section).filter((l) => l.role === 'amount').map(() => money(0))
  const partOf = (l: LiasseLine) => table.find((x) => x.role === 'of' && x.of === l.line)
  const gross = grossByLine(table, input.accounts, millesime)
  const checks: LiasseCheck[] = []
  const warnings: string[] = []

  // 4088 by what it relates to: the parts typed in the answers (grid relatedTo2057), else to fill by hand
  const relatedAnswered = answeredGrid(answers, 'relatedTo2057')
  const relatedOf = (line: string) => gross.related.filter((r) => r.lines.includes(line) && r.cents !== 0)
  for (const r of gross.related) {
    if (r.cents === 0) continue
    if (!relatedAnswered) continue
    for (const line of r.lines) {
      const g = gross.byLine.get(line)!
      g.cents += centsAt(answers, 'relatedTo2057', line, r.root)
      g.accounts.push(...r.accounts)
    }
    const typed = r.lines.reduce((s, line) => s + centsAt(answers, 'relatedTo2057', line, r.root), 0)
    const boxes = r.lines.map((line) => table.find((l) => l.line === line)!.boxes[0]).join(', ')
    checks.push(
      check(
        `related-${r.root}`,
        `Compte ${r.root} réparti entre les cases ${boxes} et solde à la clôture`,
        typed === r.cents,
        `Les parts saisies du compte ${r.root} font ${euro(typed)}, son solde à la clôture ${euro(r.cents)} : corrigez la répartition dans les saisies de la liasse.`,
      ),
    )
  }
  const pendingRelated = (line: string) => (relatedAnswered ? [] : relatedOf(line))

  // Cadre A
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
    const g = gross.byLine.get(l.line)!
    const grossCell = cell(box!, 'Montant brut', amount(g.cents, day), 'books', { accounts: g.accounts })
    receivableGross.push(grossCell)
    receivableCents[box!] = g.cents
    const split: LiasseCell[] =
      rm === null
        ? [manual(shortBox, 'À 1 an au plus', ASK_RECEIVABLES), manual(longBox, "À plus d'un an", ASK_RECEIVABLES)]
        : rm.overOneYearCents === 0
          ? [cell(shortBox, 'À 1 an au plus', amount(g.cents, day), 'answer', { note: `Aucune créance à plus d'un an (réponse de l'annexe).` }), cell(longBox, "À plus d'un an", amount(0, day), 'answer')]
          : [manual(shortBox, 'À 1 an au plus', SPLIT_BY_HAND), manual(longBox, "À plus d'un an", SPLIT_BY_HAND)]
    receivableRows.push({ id: `receivable-${l.line}`, label: l.label, cells: [grossCell, ...split] })
  }
  const receivableTotal = totalOf('A')
  const [vtBox, vuBox, vvBox] = receivableTotal.boxes as [string, string, string]
  const receivableLaw = F2057Form.etatDesCreances({ millesimeIn: millesimeIn(F2057Form, millesime, '2057-SD'), brutIn: grossColumn(cadre('A'), receivableCents), aUnAnAuPlusIn: zeros('A') })
  const vt = { ...sumCells(vtBox, 'Montant brut', receivableGross), value: eurosAmount(lawEuros(receivableLaw.ligneVt)) }
  const vtEuros = eurosOf(vt) ?? 0
  /** Exact total of the books, for the checks: the boxes are rounded. */
  const vtCents = cadre('A').reduce((s, l) => s + (gross.byLine.get(l.line)?.cents ?? 0), 0)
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

  // Cadre B
  const debtSplit = (g: number): LiasseCell[] =>
    dm === null
      ? [manual(null, 'À 1 an au plus', ASK_DEBTS), manual(null, "À plus d'1 an et 5 ans au plus", ASK_DEBTS), manual(null, 'À plus de 5 ans', ASK_DEBTS)]
      : dm.overOneYearCents === 0
        ? [cell(null, 'À 1 an au plus', amount(g, day), 'answer', { note: `Aucune dette à plus d'un an (réponse de l'annexe).` }), cell(null, "À plus d'1 an et 5 ans au plus", amount(0, day), 'answer'), cell(null, 'À plus de 5 ans', amount(0, day), 'answer')]
        : [manual(null, 'À 1 an au plus', SPLIT_BY_HAND), manual(null, "À plus d'1 an et 5 ans au plus", SPLIT_BY_HAND), manual(null, 'À plus de 5 ans', SPLIT_BY_HAND)]
  const byHand = (cells: LiasseCell[], note: string) => cells.map((c) => ({ ...c, value: null, source: 'manual' as const, note }))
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
      debtRows.push({ id: `debt-${l.line}`, label: l.label, cells: [borrowed, ...byHand(debtSplit(0), `Voir la case ${box}.`)] })
      continue
    }
    const g = gross.byLine.get(l.line)!
    if (g.undecided) {
      const why = `Kledg ne connaît pas la durée à l'origine des emprunts du compte ${g.undecidedAccounts.join(', ')} : répartissez-les entre les lignes des emprunts auprès des établissements de crédit.`
      const hint = g.cents + g.undecidedCents
      const grossCell = manual(box, 'Montant brut', why, hint > 0 ? amount(hint, day) : undefined)
      debtGross.push(grossCell)
      debtRows.push({ id: `debt-${l.line}`, label: l.label, cells: [grossCell, ...byHand(debtSplit(0), why)] })
      continue
    }
    const pending = pendingRelated(l.line)
    if (pending.length > 0) {
      const why = pending
        .map((r) => `Le compte ${r.root} (solde de ${euro(r.cents)}) va sur cette ligne ou sur une autre selon ce à quoi il se rapporte (PCG, art. 821-1) : indiquez la part de chaque ligne dans les saisies de la liasse (2057-SD).`)
        .join(' ')
      const grossCell = manual(box, 'Montant brut', why, g.cents !== 0 ? amount(g.cents, day) : undefined)
      debtGross.push(grossCell)
      debtRows.push({ id: `debt-${l.line}`, label: l.label, cells: [grossCell, ...byHand(debtSplit(0), why)] })
      continue
    }
    const note = l.conditional && g.cents > 0 ? { note: "Découverts et concours bancaires, à un an au plus à l'origine." } : {}
    const grossCell = cell(box, 'Montant brut', amount(g.cents, day), 'books', { accounts: g.accounts, ...note })
    debtGross.push(grossCell)
    vyCents += g.cents
    debtCents[box] = g.cents
    debtRows.push({ id: `debt-${l.line}`, label: l.label, cells: [grossCell, ...debtSplit(g.cents)] })
  }
  const debtTotal = totalOf('B')
  const [vyBox, vzBox] = debtTotal.boxes as [string, string]
  const vy = { ...sumCells(vyBox, 'Montant brut', debtGross), value: eurosAmount(lawEuros(F2057Form.etatDesDettes({ millesimeIn: millesimeIn(F2057Form, millesime, '2057-SD'), brutIn: grossColumn(cadre('B'), debtCents), aUnAnAuPlusIn: zeros('B'), aPlusDUnAnEtCinqAnsAuPlusIn: zeros('B') }).ligneVy)) }
  const vyEuros = eurosOf(vy) ?? 0
  // Columns 3 and 4 are rounded, column 2 is the rest of the rounded total.
  // Kledg holds the parts at more than one and five years for all the debts,
  // not line by line, so `etatDesDettes` cannot split them: the totals of the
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

  // The renvois (`renvoisDuTableau`): the accounts of the lines each one covers
  const footnotes: Form2057Footnote[] = module2057(millesime)
    .renvoisDuTableau({})
    .renvois.map((r) => ({ box: r.caseDuRenvoi.tag, lines: r.lignes.map((l) => l.tag), amount: FOOTNOTE_AMOUNTS[r.montant.tag]! }))
  const footnoteCells = (section: 'A' | 'B') =>
    footnotes.filter((f) => f.lines.every((name) => table.find((l) => l.line === name)?.section === section))
      .map((f) => footnoteCell(f, section))
  const footnoteCell = (f: Form2057Footnote, section: 'A' | 'B'): LiasseCell => {
    const lines = f.lines.map((name) => table.find((l) => l.line === name)!)
    const label = FOOTNOTE_LABELS[section][f.amount]
    if (f.amount === 'closing') {
      // The gross amount of the lines at the closing; only the part of the partners who are natural persons
      const parts = f.lines.map((name) => gross.byLine.get(name)).filter((g): g is LineGross => g !== undefined)
      const codes = parts.flatMap((g) => g.accounts)
      const cents = parts.reduce((s, g) => s + g.cents, 0)
      if (codes.length === 0) return cell(f.box, label, amount(0, day), 'books', { note: 'Aucun solde sur les lignes concernées.' })
      const partners = input.partners
      if (partners && partners.naturalPersons === 0 && partners.legalPersons > 0) return cell(f.box, label, amount(0, day), 'record', { note: 'Aucun associé personne physique dans la composition du capital.' })
      if (partners && partners.legalPersons === 0 && partners.naturalPersons > 0 && codes.every((code) => code.startsWith(PARTNERS_ACCOUNT))) {
        return cell(f.box, label, amount(cents, day), 'books', { accounts: codes, note: `Comptes courants d'associés (${PARTNERS_ACCOUNT}) : tous les associés sont des personnes physiques.` })
      }
      return manual(f.box, label, `Seulement la part des associés personnes physiques : Kledg ne la distingue pas dans les comptes ${codes.join(', ')}.`, amount(cents, day))
    }
    // Movements of the year: loans granted or borrowed, repayments (debits of the receivables, credits of the debts, and the reverse)
    const loans = input.accounts.filter((a) => lines.some((l) => onLine(a.code, l)) && !matches(a.code, NOT_LOANS))
    const side: 'debit' | 'credit' = (f.amount === 'granted-or-taken') === (section === 'A') ? 'debit' : 'credit'
    const cents = loans.reduce((s, a) => s + (side === 'debit' ? a.debitCents : a.creditCents), 0)
    const left = NOT_LOANS.filter((x) => lines.some((l) => l.accounts.some((p) => x.startsWith(p) || p.startsWith(x))))
    return cell(f.box, label, amount(cents, day), 'books', {
      accounts: loans.filter((a) => (side === 'debit' ? a.debitCents : a.creditCents) !== 0).map((a) => a.code),
      ...(left.length > 0 ? { note: `${side === 'debit' ? 'Débits' : 'Crédits'} de l'exercice des comptes des lignes, sans ${left.join(', ')} (intérêts courus, découverts bancaires : ce ne sont pas des emprunts ni des prêts).` } : {}),
    })
  }
  const receivableNotes = footnoteCells('A')
  const debtNotes = footnoteCells('B')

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
  if (gross.unplaced.length > 0) {
    const n = gross.unplaced.length
    warnings.push(`Aucune ligne de l'état des échéances ne reprend ${n > 1 ? 'les comptes' : 'le compte'} ${gross.unplaced.join(', ')} (PCG, art. 821-1, lignes de la liasse de @kledg/law) : ${n > 1 ? 'leur solde' : 'son solde'} n'est ni une créance ni une dette du tableau (autres fonds propres, avances reçues...) ; sinon, reportez-le à la main sur la ligne qui convient.`)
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
