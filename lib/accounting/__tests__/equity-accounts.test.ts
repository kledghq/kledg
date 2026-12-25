/**
 * Capitaux propres, capital and écart de réévaluation as the balance sheet of
 * PCG art. 821-1 places the accounts (Pcg_821_1.posteDuCompte of @kledg/law).
 */

import { describe, expect, it } from 'vitest'
import { equityOfBalances } from '../equity-accounts'

const row = (code: string, debitCents: number, creditCents: number) => ({ code, debitCents, creditCents })

describe('equityOfBalances', () => {
  it('adds the rubrique Capitaux propres and the result of classes 6 and 7, above 2^31 cents', () => {
    const rows = [
      row('101', 0, 5_000_000_000), // capital 50 000 000 €
      row('105', 0, 300_000_000),
      row('1061', 0, 500_000_000),
      row('119', 200_000_000, 0), // report à nouveau débiteur
      row('131', 0, 100_000_000),
      row('164', 0, 9_000_000_000), // a loan is not equity
      row('109', 1_000_000_000, 0), // capital souscrit non appelé: an asset
      row('706', 0, 4_000_000_000),
      row('601', 3_000_000_000, 0),
      row('512', 9_000_000_000, 0),
    ]
    expect(equityOfBalances(rows, '2026-12-31')).toEqual({
      equityCents: 5_000_000_000 + 300_000_000 + 500_000_000 - 200_000_000 + 100_000_000 + 1_000_000_000,
      capitalCents: 5_000_000_000,
      revaluationCents: 300_000_000,
      incomeStatementResultCents: 1_000_000_000,
    })
  })

  it('counts the result already carried to 120 / 129 once the closing entry is booked', () => {
    expect(equityOfBalances([row('101', 0, 100_000), row('129', 40_000, 0)], '2026-12-31')).toMatchObject({ equityCents: 60_000, capitalCents: 100_000, incomeStatementResultCents: 0 })
  })
})
