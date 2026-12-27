/**
 * Opening balances (bilan d'ouverture) of a company that existed before
 * Kledg: one entry in the à-nouveaux journal (AN) on the first day of its
 * first fiscal year in Kledg, carrying the balance of every balance sheet
 * account of the previous closing.
 *
 * Rules (pure, shared by the form and the service):
 * - the opening balance sheet equals the closing balance sheet of the
 *   previous exercice, before the allocation of its result (Code de
 *   commerce art. L123-19, al. 3; PCG art. 112-2, intangibilité du bilan
 *   d'ouverture): the previous result stays in 120 (bénéfice) or 129
 *   (perte) until the shareholders allocate it;
 * - only balance sheet accounts are brought forward, classes 1 to 5:
 *   classes 6 and 7 are closed into the result at the end of each
 *   exercice (same rule as the closing, fiscal-year-closure/constants.ts);
 * - the entry balances to the cent (debits = credits) on two lines at least
 *   (Pcg_1031_1.ecriture of @kledg/law, PCG art. 1031-1).
 */

import * as Pcg_1111_1 from '@kledg/law/Pcg_1111_1'
import { entryBalance } from '../entry-balance'
import { accountClassIn, classAccounts, listedAccount } from '../pcg-labels'

export interface OpeningLineInput {
  accountCode: string
  debitCents: number
  creditCents: number
}

export interface OpeningCheck {
  errors: string[]
  debitCents: number
  creditCents: number
}

/** Checks the lines of an opening entry; amounts are integer cents. */
export function checkOpeningLines(lines: OpeningLineInput[]): OpeningCheck {
  const errors: string[] = []
  const seen = new Set<string>()
  const filled = lines.filter((l) => l.debitCents !== 0 || l.creditCents !== 0)
  filled.forEach((line, index) => {
    const n = index + 1
    const code = line.accountCode.trim()
    if (!/^\d+$/.test(code) || classAccounts(Pcg_1111_1.classeDeCompte(accountClassIn(code))) !== 'Bilan') {
      errors.push(`Ligne ${n} : le compte ${code || '(vide)'} n'est pas un compte de bilan (classes 1 à 5).`)
    }
    if (seen.has(code)) errors.push(`Ligne ${n} : le compte ${code} apparaît deux fois, regroupez ses montants.`)
    seen.add(code)
    if (!Number.isSafeInteger(line.debitCents) || !Number.isSafeInteger(line.creditCents) || line.debitCents < 0 || line.creditCents < 0) {
      errors.push(`Ligne ${n} : montant invalide.`)
    } else if (line.debitCents > 0 && line.creditCents > 0) {
      errors.push(`Ligne ${n} : un solde est soit au débit, soit au crédit.`)
    }
  })
  const balance = entryBalance(filled.map((l) => ({ debitCents: Math.max(0, l.debitCents), creditCents: Math.max(0, l.creditCents) })))
  const debitCents = Number(balance.totalDebitCents)
  const creditCents = Number(balance.totalCreditCents)
  if (!balance.atLeastTwoLines) errors.push('Saisissez au moins deux soldes (par exemple la banque et le capital).')
  if (!balance.sidesEqual) {
    errors.push('Le total des débits doit égaler le total des crédits : le bilan d’ouverture doit être équilibré.')
  }
  return { errors, debitCents, creditCents }
}

/** A guided line of the form: where a beginner finds the amount on the last balance sheet. */
export interface OpeningPreset {
  accountCode: string
  label: string
  side: 'debit' | 'credit'
  hint: string
}

/**
 * The usual lines of a small company's balance sheet, in the order of the
 * bilan, on accounts every new chart of accounts has (lib/accounting/pcg-data.ts),
 * with their label in the list of PCG art. 1121-1 (Pcg_1121_1.compteDuPlan, through listedAccount).
 */
export const OPENING_PRESETS: readonly OpeningPreset[] = (
  [
    ['1013', 'credit', 'Capital social, au passif.'],
    ['1061', 'credit', 'Réserves, au passif.'],
    ['110', 'credit', 'Report à nouveau positif.'],
    ['119', 'debit', 'Report à nouveau négatif (pertes antérieures).'],
    ['120', 'credit', "Bénéfice de l'exercice précédent, pas encore affecté."],
    ['129', 'debit', "Perte de l'exercice précédent, pas encore affectée."],
    ['164', 'credit', 'Capital restant dû des emprunts.'],
    ['455', 'credit', 'Sommes avancées par les associés.'],
    ['401', 'credit', 'Factures fournisseurs non payées à la clôture.'],
    ['411', 'debit', 'Factures clients non encaissées à la clôture.'],
    ['4455', 'credit', 'TVA due à la clôture.'],
    ['4456', 'debit', 'TVA à récupérer à la clôture.'],
    ['512', 'debit', 'Solde bancaire au jour de la clôture (relevé).'],
  ] as const
).map(([accountCode, side, hint]) => ({ accountCode, label: listedAccount(accountCode).label, side, hint }))
