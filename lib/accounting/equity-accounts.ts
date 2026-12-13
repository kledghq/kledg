/**
 * Capitaux propres, share capital and écart de réévaluation from the
 * balances of a fiscal year, as the balance sheet places them: the rubrique
 * Capitaux propres and its postes Capital and Ecarts de réévaluation of the
 * model of PCG art. 821-1 (`balanceSheetPlacement` of @kledg/law, on the
 * closing day, each account on the side of its balance). Balances read
 * without the closing entry carry the result in classes 6 and 7
 * (`accountNumber`, PCG art. 1111-1): it is added, as the poste Résultat de
 * l'exercice. One computation for the allocation of the result, the approval
 * pack and the deadline calendar (C. com. L232-11 al. 3, L223-42, L225-248).
 */

import { accountNumber, balanceSheetPlacement } from '@kledg/law'
import { ValidationError } from './errors'

export interface EquityBalanceRow {
  code: string
  debitCents: number
  creditCents: number
}

export interface EquityBalances {
  /** Capitaux propres, the result of the year included (credit positive). */
  equityCents: number
  /** Poste Capital (101, and 108 of an individual entrepreneur), credit positive, never below zero. */
  capitalCents: number
  /** Poste Ecarts de réévaluation (105), credit positive. */
  revaluationCents: number
  /** Result read in classes 6 and 7 (zero once the closing entry carried it to 12). */
  incomeStatementResultCents: number
}

const frDay = (iso: string) => iso.split('-').reverse().join('/')

export function equityOfBalances(rows: ReadonlyArray<EquityBalanceRow>, asOf: string): EquityBalances {
  let equityCents = 0
  let capitalCents = 0
  let revaluationCents = 0
  let incomeStatementResultCents = 0
  for (const row of rows) {
    const balance = row.creditCents - row.debitCents
    if (balance === 0) continue
    if (accountNumber(row.code).kind === 'incomeStatement') {
      incomeStatementResultCents += balance
      continue
    }
    const placement = balanceSheetPlacement(row.code, asOf, balance < 0 ? 'debit' : 'credit')
    if (!placement.applicable) throw new ValidationError(`Kledg ne connaît pas le modèle de bilan du PCG (art. 821-1) au ${frDay(asOf)}.`)
    const place = placement.placements[0]
    if (place?.heading !== 'CapitauxPropresI') continue
    equityCents += balance
    if (place.line === 'Capital') capitalCents += balance
    if (place.line === 'EcartsDeReevaluation') revaluationCents += balance
  }
  return { equityCents: equityCents + incomeStatementResultCents, capitalCents: Math.max(0, capitalCents), revaluationCents, incomeStatementResultCents }
}
