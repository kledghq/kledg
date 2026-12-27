/**
 * Capitaux propres, share capital and écart de réévaluation from the
 * balances of a fiscal year, as the balance sheet places them: the rubrique
 * Capitaux propres and its postes Capital and Ecarts de réévaluation of the
 * model of PCG art. 821-1 (`Pcg_821_1.posteDuCompte` of @kledg/law, on the
 * closing day, each account on the side of its balance). Balances read
 * without the closing entry carry the result in classes 6 and 7
 * (`Pcg_1111_1.classeDeCompte`, PCG art. 1111-1): it is added, as the poste Résultat de
 * l'exercice. One computation for the allocation of the result, the approval
 * pack and the deadline calendar (C. com. L232-11 al. 3, L223-42, L225-248).
 */

import * as Pcg_1111_1 from '@kledg/law/Pcg_1111_1'
import * as Pcg_821_1 from '@kledg/law/Pcg_821_1'
import { date } from '@kledg/law/valeurs'
import { accountClassIn, classAccounts } from './pcg-labels'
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

/** The numbers formed by the first digits of an account number ('512' gives 5, 51, 512), as `Pcg_821_1.posteDuCompte` reads the table. */
function numberStarts(account: string): bigint[] {
  if (!/^[1-9]\d{0,17}$/.test(account)) throw new RangeError(`account must be an account number (digits, not starting with 0), got ${account}`)
  return Array.from({ length: account.length }, (_, k) => BigInt(account.slice(0, k + 1)))
}

export function equityOfBalances(rows: ReadonlyArray<EquityBalanceRow>, asOf: string): EquityBalances {
  let equityCents = 0
  let capitalCents = 0
  let revaluationCents = 0
  let incomeStatementResultCents = 0
  for (const row of rows) {
    const balance = row.creditCents - row.debitCents
    if (balance === 0) continue
    if (classAccounts(Pcg_1111_1.classeDeCompte(accountClassIn(row.code))) === 'Gestion') {
      incomeStatementResultCents += balance
      continue
    }
    const placement = Pcg_821_1.posteDuCompte({ dateAppreciationIn: date(asOf), debutsDuNumeroIn: numberStarts(row.code), soldeDebiteurIn: balance < 0 })
    if (!placement.applicable) throw new ValidationError(`Kledg ne connaît pas le modèle de bilan du PCG (art. 821-1) au ${frDay(asOf)}.`)
    const place = placement.affectations[0]
    if (place?.rubrique.tag !== 'CapitauxPropresI') continue
    equityCents += balance
    if (place.poste.tag === 'Capital') capitalCents += balance
    if (place.poste.tag === 'EcartsDeReevaluation') revaluationCents += balance
  }
  return { equityCents: equityCents + incomeStatementResultCents, capitalCents: Math.max(0, capitalCents), revaluationCents, incomeStatementResultCents }
}
