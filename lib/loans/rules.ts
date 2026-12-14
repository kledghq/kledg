/**
 * Rules of the declaration of loan contracts (2062, CGI art. 242 ter, 3;
 * ann. III art. 49 B; ann. IV art. 23 L; docs/emprunts-2062.md), on plain
 * values: the yearly schedule of a loan (the share of principal and the
 * interest of each calendar year the 2062 asks for), which contracts of a
 * year are declared, and whether the books show loans the register lacks.
 * Pure and client-safe; amounts in integer cents.
 */

import { addIsoMonths } from '@/lib/utils/date'
import { exemptKind, loanContractThreshold, type LoanKind, type Repayment } from './law-missing'

export interface LoanTerms {
  principalCents: number
  /** Annual rate in basis points; null: no interest. */
  rateBp: number | null
  durationMonths: number | null
  repayment: Repayment
  concludedOn: string
  /** First repayment day; null: one month after the contract. */
  firstRepaymentOn: string | null
}

export interface ScheduleYear {
  year: number
  principalCents: number
  interestCents: number
}

/** Interest of one month on a balance, rounded to the cent: balance × rate / 12. */
const monthlyInterest = (balanceCents: number, rateBp: number) => Math.round((balanceCents * rateBp) / 120_000)

/**
 * The share of principal and the interest of each calendar year, from
 * monthly instalments starting on `firstRepaymentOn` (one month after the
 * contract by default). Constant instalments: the annuity formula, rounded
 * to the cent, the last instalment taking the remainder; linear: the
 * principal in equal monthly parts, the remainder on the last one; in fine:
 * interest each month, the principal at the last one. On demand (a current
 * account): no schedule, the 2062 gives the conditions of the account.
 */
export function loanSchedule(terms: LoanTerms): ScheduleYear[] {
  const years = new Map<number, ScheduleYear>()
  for (const i of loanInstalments(terms)) {
    const year = Number(i.day.slice(0, 4))
    const row = years.get(year) ?? { year, principalCents: 0, interestCents: 0 }
    row.principalCents += i.principalCents
    row.interestCents += i.interestCents
    years.set(year, row)
  }
  return [...years.values()].sort((a, b) => a.year - b.year)
}

export interface Instalment {
  day: string
  principalCents: number
  interestCents: number
}

/** The monthly instalments of a loan, as loanSchedule sums them by calendar year; none for a loan repayable on demand. */
export function loanInstalments(terms: LoanTerms): Instalment[] {
  const n = terms.durationMonths
  if (terms.repayment === 'on-demand' || !n || n <= 0) return []
  const rate = terms.rateBp ?? 0
  const first = terms.firstRepaymentOn ?? addIsoMonths(terms.concludedOn, 1)
  const out: Instalment[] = []
  let balance = terms.principalCents
  const r = rate / 120_000
  // Float only for the annuity itself, rounded once to the cent; every balance and interest stays in integer cents.
  const instalment = terms.repayment === 'constant-instalments' ? (r === 0 ? Math.round(terms.principalCents / n) : Math.round((terms.principalCents * r) / (1 - Math.pow(1 + r, -n)))) : 0
  const linearPart = Math.floor(terms.principalCents / n)
  for (let k = 0; k < n; k++) {
    const day = addIsoMonths(first, k)
    const interest = monthlyInterest(balance, rate)
    const last = k === n - 1
    let principal: number
    if (terms.repayment === 'in-fine') principal = last ? balance : 0
    else if (terms.repayment === 'linear') principal = last ? balance : linearPart
    else principal = last ? balance : Math.min(balance, instalment - interest)
    balance -= principal
    out.push({ day, principalCents: principal, interestCents: interest })
  }
  return out
}

export interface LoanMaturities {
  /** Principal still due after `closing`, by the schedule. */
  remainingCents: number
  /** Of which due more than one year after the closing. */
  overOneYearCents: number
  /** Of which due more than five years after the closing. */
  overFiveYearsCents: number
}

/**
 * The principal of a loan still due at `closing` and the parts due more
 * than one and more than five years later, by its schedule (the état des
 * dettes of the annexe, PCG art. 832-15; form 2057). A loan repayable on
 * demand (a current account) is due within the year.
 */
export function loanMaturities(terms: LoanTerms, closing: string): LoanMaturities {
  if (terms.repayment === 'on-demand' || !terms.durationMonths) {
    return { remainingCents: terms.concludedOn <= closing ? terms.principalCents : 0, overOneYearCents: 0, overFiveYearsCents: 0 }
  }
  if (terms.concludedOn > closing) return { remainingCents: 0, overOneYearCents: 0, overFiveYearsCents: 0 }
  const oneYear = addIsoMonths(closing, 12)
  const fiveYears = addIsoMonths(closing, 60)
  const due = (after: string) => loanInstalments(terms).filter((i) => i.day > after).reduce((s, i) => s + i.principalCents, 0)
  return { remainingCents: due(closing), overOneYearCents: due(oneYear), overFiveYearsCents: due(fiveYears) }
}

export interface RegisteredLoan {
  id: string
  kind: LoanKind
  intermediaryName: string | null
  principalCents: number
  concludedOn: string
  accountCode: string | null
}

/** Why a contract concluded in the year is, or is not, on the company's 2062. */
export type LoanDeclaration = 'to-declare' | 'under-threshold' | 'exempt' | 'intermediary'

/**
 * The contracts concluded in `year` and what to do of each (ann. III art.
 * 49 B, 2 and 3; ann. IV art. 23 L): a bank loan is dispensed (4°); one
 * concluded through an intermediary is declared by it; the others are
 * declared when their principal exceeds the threshold (1°), or all of them
 * when together they exceed it (49 B, 2, b). A current account counts once,
 * the year it opens (BOI § 230).
 */
export function loanDeclarations(year: number, loans: RegisteredLoan[]): { declarations: Map<string, LoanDeclaration>; thresholdCents: number; totalCents: number } {
  const ofYear = loans.filter((l) => Number(l.concludedOn.slice(0, 4)) === year)
  const thresholdCents = loanContractThreshold({ concludedOn: `${year}-12-31` }).thresholdCents
  const declarations = new Map<string, LoanDeclaration>()
  const counted = ofYear.filter((l) => !exemptKind(l.kind).exempt && !l.intermediaryName)
  const totalCents = counted.reduce((s, l) => s + l.principalCents, 0)
  for (const l of ofYear) {
    if (exemptKind(l.kind).exempt) declarations.set(l.id, 'exempt')
    else if (l.intermediaryName) declarations.set(l.id, 'intermediary')
    else declarations.set(l.id, totalCents > thresholdCents ? 'to-declare' : 'under-threshold')
  }
  return { declarations, thresholdCents, totalCents }
}

export interface BookLoanMovement {
  /** Account code of the books (164100, 455100...). */
  accountCode: string
  auxiliary: string | null
  /** Sums credited in the year: money lent to the company. */
  creditCents: number
  /** Sums debited in the year: repayments. */
  debitCents: number
  firstCreditOn: string | null
  /** The kind the account root suggests (loanAccounts). */
  kind: LoanKind
}

/** A movement of the books is covered by a register row of its account (or of its kind when the row names no account). */
export function coveredBy(movement: BookLoanMovement, loans: RegisteredLoan[]): RegisteredLoan | null {
  return (
    loans.find((l) => l.accountCode && (movement.accountCode.startsWith(l.accountCode) || l.accountCode.startsWith(movement.accountCode))) ??
    loans.find((l) => !l.accountCode && (l.kind === movement.kind || (movement.kind === 'other-loan' && l.kind === 'associate-loan'))) ??
    null
  )
}

export type LoanReturnStatus = 'required' | 'to-check' | 'not-required'

/**
 * The 2062 of `year`: required when a contract of the year is to declare;
 * to check when the books show sums lent by an associé or another lender
 * (455, 168) above the threshold that no register row covers; not required
 * otherwise. Bank loans (164) never make it due.
 */
export function loanReturnStatus(year: number, loans: RegisteredLoan[], movements: BookLoanMovement[]): { status: LoanReturnStatus; declarations: Map<string, LoanDeclaration>; uncovered: BookLoanMovement[]; thresholdCents: number; totalCents: number } {
  const { declarations, thresholdCents, totalCents } = loanDeclarations(year, loans)
  const uncovered = movements.filter((m) => m.creditCents > 0 && !coveredBy(m, loans))
  const uncoveredCents = uncovered.filter((m) => !exemptKind(m.kind).exempt).reduce((s, m) => s + m.creditCents, 0)
  const status: LoanReturnStatus = [...declarations.values()].includes('to-declare') ? 'required' : uncoveredCents > thresholdCents ? 'to-check' : 'not-required'
  return { status, declarations, uncovered, thresholdCents, totalCents }
}
