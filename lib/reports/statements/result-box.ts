/**
 * The box of the poste « RÉSULTAT DE L'EXERCICE (bénéfice ou perte) » in the
 * passif of the balance sheet: box DI of the 2051-SD and line 136 of the
 * 2033-A-SD, the box whose role is `ResultatDeLExercice` in `casesDuTableau`
 * of their modules. Pure, shared by the client (named import).
 */

import { nearestHeldMillesime } from '@/lib/forms/millesime'
import * as F2033_2033_a from '@kledg/law/F2033_2033_a'
import * as F2050_2051 from '@kledg/law/F2050_2051'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { liasseMillesimeOf } from '@/lib/corporate-tax/rules'

type Cases = ReadonlyArray<{ caseDuTableau: { tag: string }; role: { tag: string } }>
const resultBoxOf = (cases: Cases) => cases.find((c) => c.role.tag === 'ResultatDeLExercice')?.caseDuTableau.tag.replace(/^Case/, '') ?? null

function heldResultBoxes(millesime: number): string[] | null {
  if (!holdsMillesime(F2050_2051, millesime) || !holdsMillesime(F2033_2033_a, millesime)) return null
  const boxes = [
    resultBoxOf(F2050_2051.casesDuTableau({ millesimeIn: millesimeIn(F2050_2051, millesime, '2051-SD') }).cases),
    resultBoxOf(F2033_2033_a.casesDuTableau({ millesimeIn: millesimeIn(F2033_2033_a, millesime, '2033-A-SD') }).cases),
  ]
  return boxes.every((b) => b !== null) ? (boxes as string[]) : null
}

/**
 * The form codes of the result of the year on both balance sheets, for the
 * millésime of the forms of `day` (`liasseMillesimeOf`), the nearest one
 * held otherwise, as the liasse does.
 */
export function resultFormCodes(day: string): string[] {
  const wanted = liasseMillesimeOf(day)
  const choice = nearestHeldMillesime(wanted, (millesime) => heldResultBoxes(millesime) !== null)
  const found = choice ? heldResultBoxes(choice.millesime) : null
  if (!found) throw new Error(`No 2051-SD nor 2033-A-SD table held near the millésime ${wanted}`)
  return found
}
