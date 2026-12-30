/**
 * The loans of the register (lib/loans) lent by a related or associée
 * enterprise, as CGI art. 212, I takes them (`Cgi_212.Pret` of @kledg/law,
 * passed to `Cgi_212.interetsDUnPret` in partner-interest.ts), and the
 * average sums of art. 212 bis, VII (thin capitalisation). Pure, server
 * side.
 *
 * Who the lender is comes from the register (Loan.lenderLink, the `Preteur`
 * of the law); a loan not answered is left out, and the worksheet says so.
 * The sums and the interest of each loan over the exercice are read from its
 * terms (Kledg's schedule, lib/loans/rules.ts), not from the books, which
 * cannot tell which lender of 6615 or 661 an interest is paid to:
 * - a loan repaid by instalments: the principal outstanding each day the
 *   loan ran in the exercice, averaged over those days, and the interest of
 *   the instalments that fall in the exercice;
 * - a loan repayable on demand (a current account): the credit balance of
 *   its account day by day when the register names one (`booksAverageCents`),
 *   else the principal recorded, and the interest at the rate of the
 *   register over the days it ran.
 * The part of the year is those days over the days of the exercice, times
 * the exercice brought to twelve months.
 */

import * as Cgi_212 from '@kledg/law/Cgi_212'
import { decimal, money, UNIT } from '@kledg/law/valeurs'
import { loanInstalments } from '@/lib/loans/rules'
import type { LenderLink, LoanKind, Repayment } from '@/lib/loans/law-missing'
import { addIsoDays, isoDateToUtc, utcDaysInclusive } from '@/lib/utils/date'
import type { FiscalYearDuration } from './rules'

/** A loan of the register, with what art. 212, I needs of it. */
export interface RegisterLoan {
  id: string
  kind: LoanKind
  lenderName: string
  lenderLink: LenderLink | null
  marketRateBp: number | null
  accountCode: string | null
  concludedOn: string
  principalCents: number
  rateBp: number | null
  durationMonths: number | null
  repayment: Repayment
  firstRepaymentOn: string | null
}

/** A loan of a related or associée enterprise over the exercice. */
export interface RelatedLoanFigures {
  loanId: string
  lenderName: string
  lender: Extract<LenderLink, 'related' | 'associate'>
  /** Interest of the exercice by the terms of the register. */
  interestPaidCents: number
  /** Average sums lent over the days the loan ran in the exercice. */
  averageSumsCents: number
  /** Part of the year the sums were lent (1 for twelve months). */
  yearFraction: number
  marketRateBp: number | null
  /** On a partners' current account (455): its interest is in 6615 and its sums in the 455 average of art. 39, 1, 3°. */
  onCurrentAccount: boolean
  /** Where the sums come from: the balance of its account in the books, or the register. */
  sumsFrom: 'books' | 'register'
}

export interface RegisterLoanSums {
  related: RelatedLoanFigures[]
  /** Associate kinds (current account, loan of the associé) whose lender is not answered. */
  unanswered: Array<{ loanId: string; lenderName: string }>
  /** Art. 212 bis, VII: average sums lent by related enterprises, and by every lender of the register, over the exercice. */
  relatedSumsCents: number
  totalSumsCents: number
}

const days = (from: string, to: string) => (from > to ? 0 : utcDaysInclusive(isoDateToUtc(from), isoDateToUtc(to)))

/** The principal outstanding at the end of each day of the exercice the loan ran, summed, and those days. */
function outstandingDays(loan: RegisterLoan, opening: string, closing: string): { sumCents: number; days: number; interestCents: number } {
  const from = loan.concludedOn > opening ? loan.concludedOn : opening
  if (from > closing) return { sumCents: 0, days: 0, interestCents: 0 }
  const instalments = loanInstalments(loan)
  if (instalments.length === 0) {
    const n = days(from, closing)
    return { sumCents: loan.principalCents * n, days: n, interestCents: 0 }
  }
  let balance = loan.principalCents - instalments.filter((i) => i.day < from).reduce((s, i) => s + i.principalCents, 0)
  const byDay = new Map<string, number>()
  for (const i of instalments) if (i.day >= from && i.day <= closing) byDay.set(i.day, (byDay.get(i.day) ?? 0) + i.principalCents)
  let sum = 0
  let ran = 0
  for (let d = from; d <= closing && balance > 0; d = addIsoDays(d, 1)) {
    sum += balance
    ran += 1
    balance -= byDay.get(d) ?? 0
  }
  const interestCents = instalments.filter((i) => i.day >= opening && i.day <= closing).reduce((s, i) => s + i.interestCents, 0)
  return { sumCents: sum, days: ran, interestCents }
}

/**
 * The loans of related and associée enterprises over the exercice from
 * `opening` to `closing`, and the sums of art. 212 bis, VII.
 * `booksAverageCents`: the average credit balance of the account of a loan
 * repayable on demand over the days it ran, by loan id, when read from the
 * books. `currentAccountRoot`: the root of the partners' current accounts
 * (455, Pcg_1214_45.comptesCourants of @kledg/law).
 */
export function registerLoanSums(input: { loans: readonly RegisterLoan[]; opening: string; closing: string; duration: FiscalYearDuration; currentAccountRoot: string; booksAverageCents?: ReadonlyMap<string, number> }): RegisterLoanSums {
  const exerciceDays = days(input.opening, input.closing)
  const twelveMonths = input.duration.months !== null ? input.duration.months / 12 : input.duration.days / 365
  const related: RelatedLoanFigures[] = []
  const unanswered: RegisterLoanSums['unanswered'] = []
  let relatedSums = 0
  let totalSums = 0
  for (const loan of input.loans) {
    const run = outstandingDays(loan, input.opening, input.closing)
    if (run.days === 0 || exerciceDays === 0) continue
    const books = loan.repayment === 'on-demand' || !loan.durationMonths ? input.booksAverageCents?.get(loan.id) : undefined
    const averageSumsCents = books !== undefined ? Math.max(books, 0) : Math.round(run.sumCents / run.days)
    const yearFraction = (twelveMonths * run.days) / exerciceDays
    // Over the exercice, each loan weighs the days it ran
    const overExercice = Math.round((averageSumsCents * run.days) / exerciceDays)
    totalSums += overExercice
    const link = loan.kind === 'bank' ? 'other' : loan.lenderLink
    if (link === null && (loan.kind === 'associate-current-account' || loan.kind === 'associate-loan')) unanswered.push({ loanId: loan.id, lenderName: loan.lenderName })
    if (link !== 'related' && link !== 'associate') continue
    if (link === 'related') relatedSums += overExercice
    const interestPaidCents = loan.repayment === 'on-demand' || !loan.durationMonths ? Math.round((averageSumsCents * (loan.rateBp ?? 0) * yearFraction) / 10_000) : run.interestCents
    related.push({
      loanId: loan.id,
      lenderName: loan.lenderName,
      lender: link,
      interestPaidCents,
      averageSumsCents,
      yearFraction,
      marketRateBp: loan.marketRateBp,
      onCurrentAccount: (loan.accountCode ?? '').startsWith(input.currentAccountRoot) || (loan.accountCode === null && loan.kind === 'associate-current-account'),
      sumsFrom: books !== undefined ? 'books' : 'register',
    })
  }
  return { related, unanswered, relatedSumsCents: relatedSums, totalSumsCents: totalSums }
}

/**
 * The interest of the current accounts of related or associée enterprises,
 * read from the terms of the register, brought down pro rata to what the
 * books hold on 6615 when it exceeds it (`bookedCents`).
 */
export function withinBookedInterest(related: readonly RelatedLoanFigures[], bookedCents: number): RelatedLoanFigures[] {
  const onAccount = related.filter((l) => l.onCurrentAccount).reduce((s, l) => s + l.interestPaidCents, 0)
  if (onAccount <= bookedCents) return [...related]
  const scale = Math.max(bookedCents, 0) / onAccount
  return related.map((l) => (l.onCurrentAccount ? { ...l, interestPaidCents: Math.floor(l.interestPaidCents * scale) } : l))
}

/** The loans as CGI art. 212, I reads them (`Cgi_212.Pret`; rates between 0 and 1). */
export function lawRelatedLoans(related: readonly RelatedLoanFigures[]): Cgi_212.Pret[] {
  return related.map((l) => ({
    preteur: l.lender === 'related' ? Cgi_212.Preteur.EntrepriseLiee(UNIT) : Cgi_212.Preteur.EntrepriseAssociee(UNIT),
    interetsServis: positiveMoney(l.interestPaidCents, 'interestPaidCents'),
    sommesMisesADisposition: positiveMoney(l.averageSumsCents, 'averageSumsCents'),
    fractionAnnee: decimal(l.yearFraction),
    tauxDeMarche: decimal(l.marketRateBp !== null ? l.marketRateBp / 10_000 : 0),
    impositionMinimaleDemontree: true,
  }))
}

const positiveMoney = (cents: number, name: string) => {
  if (cents < 0) throw new RangeError(`${name} must not be negative, got ${cents}`)
  return money(cents, name)
}
