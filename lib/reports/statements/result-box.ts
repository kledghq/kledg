/**
 * The box of the poste « RÉSULTAT DE L'EXERCICE (bénéfice ou perte) » in the
 * passif of the balance sheet: box DI of the 2051-SD and line 136 of the
 * 2033-A-SD, the box whose role is `ResultatDeLExercice` in `casesDuTableau`
 * of their modules. Pure, shared by the client (named import).
 */

import { nearestHeldMillesime } from '@/lib/forms/millesime'
import * as F2033A2025 from '@kledg/law/F2033_2025_2033_a'
import * as F2033A2026 from '@kledg/law/F2033_2026_2033_a'
import * as F2051_2025 from '@kledg/law/F2050_2025_2051'
import * as F2051_2026 from '@kledg/law/F2050_2026_2051'
import { liasseMillesimeOf } from '@/lib/corporate-tax/rules'

// LAW-IN-KLEDG: the millésimes of the 2051-SD and 2033-A-SD held (2025 and 2026), each to its module
const F2051 = { 2025: { casesDuTableau: F2051_2025.casesDuTableau }, 2026: { casesDuTableau: F2051_2026.casesDuTableau } }
const F2033A = { 2025: { casesDuTableau: F2033A2025.casesDuTableau }, 2026: { casesDuTableau: F2033A2026.casesDuTableau } }

type Cases = ReadonlyArray<{ caseDuTableau: { tag: string }; role: { tag: string } }>
const resultBoxOf = (cases: Cases) => cases.find((c) => c.role.tag === 'ResultatDeLExercice')?.caseDuTableau.tag.replace(/^Case/, '') ?? null

function heldResultBoxes(millesime: number): string[] | null {
  const complete = F2051[millesime as keyof typeof F2051]
  const simplified = F2033A[millesime as keyof typeof F2033A]
  if (!complete || !simplified) return null
  const boxes = [resultBoxOf(complete.casesDuTableau({}).cases), resultBoxOf(simplified.casesDuTableau({}).cases)]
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
