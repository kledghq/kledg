/**
 * The two entries of a fiscal year closing, computed from account balances.
 * Pure: no database access. Amounts are integer cents.
 *
 * 1. Closing entry (journal CL, last day of the year): every class 6 and 7
 *    account is brought to zero and the difference, the result of the year,
 *    is booked in 120 "Résultat de l'exercice - bénéfice" (credit) or 129
 *    "Résultat de l'exercice - perte" (debit) (PCG art. 1211-12, compte 12).
 *    The result stays there until the shareholders decide its allocation
 *    (affectation to accounts 106, 11 or 457).
 * 2. Opening entry (journal AN, first day of the next year): the balance of
 *    every balance sheet account (classes 1 to 5) after the closing entry is
 *    brought forward, so the opening balance sheet of the next year equals
 *    the closing balance sheet of the year (Code de commerce art. L. 123-19:
 *    "le bilan d'ouverture d'un exercice doit correspondre au bilan de
 *    clôture de l'exercice précédent").
 */

import * as Pcg_1111_1 from '@kledg/law/Pcg_1111_1'
import * as Pcg_1211_12 from '@kledg/law/Pcg_1211_12'
import { cents, money, optional, UNIT } from '@kledg/law/valeurs'
import { accountClassIn, classAccounts, classDigit, listed } from '../pcg-labels'

export interface ClosingAccountBalance {
  code: string
  label?: string
  debitCents: number
  creditCents: number
}

export interface ClosingLine {
  code: string
  debitCents: number
  creditCents: number
  /** Tiers of an opening line on a customer or supplier account (FEC CompAuxNum and CompAuxLib). */
  auxiliaryAccountNumber?: string
  auxiliaryAccountLabel?: string | null
  /**
   * Opening line of a receivable or debt in a foreign currency still open at
   * the closing: its foreign amount (positive, hundredths) and ISO code (FEC
   * Montantdevise and Idevise), so the next closing converts it too
   * (PCG art. 420-5, openingCurrencyLines of lib/year-end/foreign-currency.ts).
   */
  currencyAmountCents?: number
  currencyCode?: string
}

/** Balance of one tiers on one account (cents, debit positive). */
export interface AuxiliaryBalance {
  code: string
  auxiliaryAccountNumber: string
  auxiliaryAccountLabel: string | null
  balanceCents: number
}

/**
 * The opening lines split per tiers (#140): an account whose lines carry
 * auxiliary accounts (411 per customer, 401 per supplier) brings forward
 * one line per tiers with its balance, plus a line without tiers for what
 * no tiers holds, so the per-tiers balances, the aged balance and the
 * lettering of the next year start from the right amounts. The total per
 * account is unchanged.
 */
export function splitOpeningByTiers(opening: ClosingLine[], auxiliary: AuxiliaryBalance[]): ClosingLine[] {
  const byCode = new Map<string, AuxiliaryBalance[]>()
  for (const a of auxiliary) {
    if (a.balanceCents === 0) continue
    const list = byCode.get(a.code) ?? []
    list.push(a)
    byCode.set(a.code, list)
  }
  const out: ClosingLine[] = []
  for (const line of opening) {
    const tiers = byCode.get(line.code)
    if (!tiers) {
      out.push(line)
      continue
    }
    let rest = line.debitCents - line.creditCents
    for (const t of [...tiers].sort((x, y) => x.auxiliaryAccountNumber.localeCompare(y.auxiliaryAccountNumber))) {
      rest -= t.balanceCents
      out.push({
        code: line.code,
        debitCents: Math.max(t.balanceCents, 0),
        creditCents: Math.max(-t.balanceCents, 0),
        auxiliaryAccountNumber: t.auxiliaryAccountNumber,
        auxiliaryAccountLabel: t.auxiliaryAccountLabel,
      })
    }
    if (rest !== 0) out.push({ code: line.code, debitCents: Math.max(rest, 0), creditCents: Math.max(-rest, 0) })
  }
  return out
}

/** Result accounts of a company, number and label of the list (Pcg_1211_12.soldeDuResultat of @kledg/law, PCG art. 1211-12 and 1121-1). */
const resultAccount = (profit: boolean) => {
  const { number, label } = listed(Pcg_1211_12.soldeDuResultat({ formeIn: Pcg_1211_12.FormeDeLEntite.Societe(UNIT), beneficeIn: profit, comptes120Et129In: true, comptes110Et119In: true }).compteDuResultat)
  return { code: number, label }
}
export const PROFIT_ACCOUNT = resultAccount(true)
export const LOSS_ACCOUNT = resultAccount(false)

// Income statement accounts (classes 6 and 7) and balance sheet accounts (classes 1 to 5): Pcg_1111_1.classeDeCompte of @kledg/law (PCG art. 1111-1)
const isIncomeStatementAccount = (code: string) => code.length > 0 && classAccounts(Pcg_1111_1.classeDeCompte(accountClassIn(code))) === 'Gestion'
const isBalanceSheetAccount = (code: string) => code.length > 0 && classAccounts(Pcg_1111_1.classeDeCompte(accountClassIn(code))) === 'Bilan'

/**
 * Lines of the closing entry: each class 6 and 7 balance reversed, and the
 * result in 120 (profit) or 129 (loss). No lines when classes 6 and 7 are
 * all at zero.
 */
export function computeClosingEntry(balances: ClosingAccountBalance[]): {
  lines: ClosingLine[]
  resultCents: number
} {
  const lines: ClosingLine[] = []
  let incomeCents = 0
  let expensesCents = 0
  for (const b of [...balances].sort((x, y) => x.code.localeCompare(y.code))) {
    if (!isIncomeStatementAccount(b.code)) continue
    const balance = b.debitCents - b.creditCents
    if (balance === 0) continue
    if (classDigit(b.code) === 7) incomeCents -= balance
    else expensesCents += balance
    lines.push(
      balance > 0
        ? { code: b.code, debitCents: 0, creditCents: balance }
        : { code: b.code, debitCents: -balance, creditCents: 0 }
    )
  }
  if (lines.length === 0) return { lines, resultCents: 0 }
  // Income minus expenses, to 120 (profit) or 129 (loss) (Pcg_1211_12.resultat of @kledg/law, PCG art. 1211-12)
  const result = Pcg_1211_12.resultat({ totalDesProduitsIn: money(incomeCents, 'incomeCents'), totalDesChargesIn: money(expensesCents, 'expensesCents') })
  const account = optional(result.compteSubdivise)
  const resultCents = cents(result.solde)
  if (account !== null && String(account) === PROFIT_ACCOUNT.code) {
    lines.push({ code: PROFIT_ACCOUNT.code, debitCents: 0, creditCents: resultCents })
  } else if (account !== null && String(account) === LOSS_ACCOUNT.code) {
    lines.push({ code: LOSS_ACCOUNT.code, debitCents: -resultCents, creditCents: 0 })
  }
  return { lines, resultCents }
}

/** Balances after applying entry lines (by account code). */
export function applyLines(
  balances: ClosingAccountBalance[],
  lines: ClosingLine[]
): ClosingAccountBalance[] {
  const byCode = new Map(balances.map((b) => [b.code, { ...b }]))
  for (const line of lines) {
    const current = byCode.get(line.code) ?? { code: line.code, debitCents: 0, creditCents: 0 }
    current.debitCents += line.debitCents
    current.creditCents += line.creditCents
    byCode.set(line.code, current)
  }
  return [...byCode.values()]
}

/**
 * Lines of the opening entry of the next year from the balances of the year
 * after its closing entry: one line per balance sheet account with a
 * balance, on the side of the balance. Throws when they do not balance
 * (classes 6 and 7 not closed, or an unbalanced ledger).
 */
/** The balance sheet accounts do not balance after closing: the ledger itself is unbalanced. */
export class OpeningEntryImbalanceError extends Error {}

export function computeOpeningEntry(balancesAfterClosing: ClosingAccountBalance[]): ClosingLine[] {
  const lines: ClosingLine[] = []
  let total = 0
  for (const b of [...balancesAfterClosing].sort((x, y) => x.code.localeCompare(y.code))) {
    if (!isBalanceSheetAccount(b.code)) continue
    const balance = b.debitCents - b.creditCents
    if (balance === 0) continue
    total += balance
    lines.push(
      balance > 0
        ? { code: b.code, debitCents: balance, creditCents: 0 }
        : { code: b.code, debitCents: 0, creditCents: -balance }
    )
  }
  if (total !== 0) {
    throw new OpeningEntryImbalanceError(
      `Les soldes des comptes de bilan ne s'équilibrent pas (écart de ${(total / 100).toFixed(2)} €) : l'écriture d'à-nouveaux ne peut pas être générée.`
    )
  }
  return lines
}
