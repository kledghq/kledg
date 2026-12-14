/**
 * Maturities of the receivables and debts at the closing, from the books and
 * the loan register (pure module, amounts in cents): the parts of the état
 * des créances (PCG art. 832-9) and of the état des dettes (PCG art. 832-15;
 * form 2057) that Kledg can tell without asking.
 *
 * Debts: a borrowing (accounts 16 and 17, the current account 455) covered
 * by a row of the loan register takes the maturities of that row's schedule
 * (lib/loans/rules.ts loanMaturities), capped by the balance of the books;
 * a current account of an associé no register row describes is repayable on
 * demand, so due within the year (C. civ. art. 1900: a loan without a term
 * is returned when asked, the judge may only grant a delay). Every
 * other debt of the balance sheet (suppliers, State, social bodies, accrued
 * interest, overdrafts, deferred income) is due within the year. A borrowing
 * of the books no register row covers cannot be split: it is returned in
 * `uncovered` and the annexe asks for the figures.
 *
 * Receivables: dépôts et cautionnements versés (275) are given back at the
 * end of the contract they guarantee (the lease of the premises): more than
 * one year. Loans granted and receivables tied to participations (267, 268,
 * 274, 276) have no schedule in Kledg: `uncovered`. Every other receivable
 * (customers, State, associés, prepaid expenses) is due within the year.
 */

import type { LoanKind } from '@/lib/loans/law-missing'
import type { AccountYear } from './build-annexe'

export interface RecordedLoan {
  /** Account of the books the loan is booked on; null: found by its kind. */
  accountCode: string | null
  kind: LoanKind
  /** Principal due after the closing, and the parts due after one and five years (loanMaturities). */
  remainingCents: number
  overOneYearCents: number
  overFiveYearsCents: number
}

export interface ComputedMaturities {
  overOneYearCents: number
  overFiveYearsCents: number
  /** Account codes whose maturity Kledg cannot tell. */
  uncovered: string[]
  /** How the figures were obtained, one French sentence each. */
  basis: string[]
}

const balanceOf = (a: AccountYear) => a.openingCents + a.debitCents - a.creditCents
const starts = (code: string, prefixes: readonly string[]) => prefixes.some((p) => code.startsWith(p))

/** Account roots of the loans received by kind, when a register row names no account (lib/loans/law-missing.ts loanAccounts). */
const KIND_ROOTS: Record<LoanKind, string[]> = {
  bank: ['164'],
  'other-loan': ['168', '165', '166', '167', '17'],
  'associate-loan': ['168', '455'],
  'associate-current-account': ['455'],
}

/** Borrowings of the balance sheet: 16 and 17 (accrued interest 1688 and redemption premiums 169 excluded), current accounts 455. */
function isBorrowing(code: string): boolean {
  return (starts(code, ['16', '17']) && !starts(code, ['1688', '169'])) || code.startsWith('455')
}

function matches(loan: RecordedLoan, code: string): boolean {
  if (loan.accountCode) return code.startsWith(loan.accountCode) || loan.accountCode.startsWith(code)
  return starts(code, KIND_ROOTS[loan.kind])
}

export function debtMaturities(accounts: readonly AccountYear[], loans: readonly RecordedLoan[]): ComputedMaturities {
  const used = new Set<number>()
  let over1 = 0
  let over5 = 0
  const uncovered: string[] = []
  let onDemand = 0
  let fromRegister = 0
  for (const a of accounts) {
    if (!isBorrowing(a.code)) continue
    const balance = -balanceOf(a)
    if (balance <= 0) continue
    // Each register row serves one account: two accounts never count the same loan twice
    const own = loans.map((l, i) => [l, i] as const).filter(([l, i]) => !used.has(i) && matches(l, a.code))
    if (own.length === 0) {
      if (a.code.startsWith('455')) onDemand += balance
      else uncovered.push(a.code)
      continue
    }
    for (const [, i] of own) used.add(i)
    const o1 = Math.min(balance, own.reduce((s, [l]) => s + l.overOneYearCents, 0))
    const o5 = Math.min(o1, own.reduce((s, [l]) => s + l.overFiveYearsCents, 0))
    over1 += o1
    over5 += o5
    fromRegister += balance
  }
  const basis: string[] = []
  if (fromRegister > 0) basis.push("Les emprunts sont ventilés d'après l'échéancier du registre des emprunts de Kledg, dans la limite du solde comptable.")
  if (onDemand > 0) basis.push("Les comptes courants d'associés, sans terme convenu, sont remboursables à la demande : ils sont classés à un an au plus.")
  basis.push('Les autres dettes (fournisseurs, dettes fiscales et sociales, intérêts courus, concours bancaires) sont à un an au plus.')
  return { overOneYearCents: over1, overFiveYearsCents: over5, uncovered, basis }
}

/** Receivables without a schedule in Kledg: loans granted and receivables tied to participations. */
const UNKNOWN_RECEIVABLES = ['267', '268', '274', '276']

export function receivableMaturities(accounts: readonly AccountYear[]): ComputedMaturities {
  let over1 = 0
  const uncovered: string[] = []
  for (const a of accounts) {
    const balance = balanceOf(a)
    if (balance <= 0) continue
    if (a.code.startsWith('275')) over1 += balance
    else if (starts(a.code, UNKNOWN_RECEIVABLES) && !a.code.startsWith('2768')) uncovered.push(a.code)
  }
  const basis: string[] = []
  if (over1 > 0) basis.push('Les dépôts et cautionnements versés, restitués à la fin du contrat qu’ils garantissent, sont à plus d’un an.')
  basis.push('Les autres créances (clients, État, associés, charges constatées d’avance) sont à un an au plus.')
  return { overOneYearCents: over1, overFiveYearsCents: 0, uncovered, basis }
}
