/**
 * Expenses paid to payees established abroad that the user types on the IS
 * page (facts.ts foreignExpenses): interest, royalties and service fees
 * paid to a payee under a privileged tax regime or in a non-cooperative
 * State, and payments to accounts held there.
 *
 * - `foreignExpenseDeductibility` (CGI art. 238 A) says whether each one is
 *   deductible: covered by the first paragraph (privileged regime: not
 *   taxable there, or taxed 40 % or more below the French tax) it is only
 *   with the proof of real, normal operations; by the third
 *   (non-cooperative State), also with the proof that the main purpose is
 *   not to locate the expense there. A non-deductible one is added back on
 *   the « divers » line of the table (`liasseAdjustmentLine` otherAddBack:
 *   no line of the 2033-B-SD or the 2058-A-SD names it).
 * - `returnStatements` (CGI art. 54 quater) says whether the second relevé
 *   of the expenses of art. 238 A, third paragraph, deducted is filed with
 *   the return, and which expenses go on it.
 *
 * Kledg holds no list of the non-cooperative States nor the proofs: the
 * user says them. Pure, client-safe.
 */

import { foreignExpenseDeductibility, returnStatements } from '@kledg/law'
import type { Adjustment } from './compute'
import { toLawForeignExpense, type ForeignExpenseFact } from './facts'
import { liasseLinesOf } from './liasse-lines'

export interface ForeignExpenseRow {
  label: string
  kind: ForeignExpenseFact['kind']
  amountCents: number
  privilegedRegime: boolean
  /** Covered by art. 238 A: first paragraph (privileged regime) or third (non-cooperative State). */
  covered: 'privileged-regime' | 'non-cooperative-state' | null
  deductible: boolean
  /** Goes on the relevé of art. 54 quater (deducted and covered by the third paragraph). */
  onStatement: boolean
}

export interface ForeignExpensesResult {
  rows: ForeignExpenseRow[]
  adjustments: Adjustment[]
  /** The relevé of the expenses of art. 238 A, third paragraph, is due with the return; null when @kledg/law holds no rule. */
  statement: { due: boolean; totalCents: number } | null
}

const NONE: ForeignExpensesResult = { rows: [], adjustments: [], statement: null }

/** The expenses typed for the exercice closed on `closing`, as art. 238 A and 54 quater read them; none when none is typed or @kledg/law holds no rule that day. */
export function foreignExpensesOf(expenses: readonly ForeignExpenseFact[], closing: string): ForeignExpensesResult {
  if (expenses.length === 0) return NONE
  const law = expenses.map((e) => foreignExpenseDeductibility({ asOf: closing, expense: toLawForeignExpense(e) }))
  const held = law.flatMap((r) => (r.applicable ? [r] : []))
  if (held.length !== law.length) return NONE
  const statements = returnStatements({ asOf: closing, generalExpensesAboveThreshold: false, foreignExpenses: expenses.map(toLawForeignExpense) })
  const onStatement = new Set(statements.applicable ? statements.statementExpenseIndices : [])
  const rows = expenses.map((e, i): ForeignExpenseRow => {
    const r = held[i]
    return {
      label: e.label,
      kind: e.kind,
      amountCents: e.amountCents,
      privilegedRegime: r.privilegedRegime,
      covered: r.thirdParagraph ? 'non-cooperative-state' : r.firstParagraph ? 'privileged-regime' : null,
      deductible: r.deductible,
      onStatement: onStatement.has(i),
    }
  })
  const adjustments = rows.flatMap((row, i): Adjustment[] => {
    if (row.deductible || row.amountCents <= 0) return []
    return [{
      id: `foreign-expense-${i + 1}`,
      kind: 'reintegration',
      origin: 'manual',
      label: `Dépense payée à l’étranger non déductible (CGI, art. 238 A)\u00a0: ${row.label}`.slice(0, 200),
      amountCents: row.amountCents,
      form: liasseLinesOf(closing, 'otherAddBack').form,
      source: null,
      hint: row.covered === 'non-cooperative-state'
        ? 'Bénéficiaire ou compte dans un État ou territoire non coopératif\u00a0: la dépense n’est déductible qu’avec la preuve d’opérations réelles et normales et que leur objet principal n’est pas de localiser la dépense dans cet État (CGI, art. 238 A, troisième alinéa).'
        : 'Bénéficiaire soumis à un régime fiscal privilégié\u00a0: la dépense n’est déductible qu’avec la preuve d’opérations réelles, ni anormales ni exagérées (CGI, art. 238 A, premier alinéa).',
    }]
  })
  return { rows, adjustments, statement: statements.applicable ? { due: statements.nonCooperativeStateStatement, totalCents: statements.statementTotalCents } : null }
}
