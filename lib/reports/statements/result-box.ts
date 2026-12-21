/**
 * The box of the poste « RÉSULTAT DE L'EXERCICE (bénéfice ou perte) » in the
 * passif of the balance sheet: box DI of the 2051-SD (`resultBox` of
 * form2051Liabilities) and line 136 of the 2033-A-SD (`resultLine` of
 * form2033ABalanceSheet), from @kledg/law. Pure, shared by the client
 * (named import).
 */

import { nearestHeldMillesime } from '@/lib/forms/millesime'
import { form2033ABalanceSheet, form2051Liabilities } from '@kledg/law'
import { liasseMillesimeOf } from '@/lib/corporate-tax/rules'

function heldResultBoxes(millesime: number): string[] | null {
  const complete = form2051Liabilities({ millesime, boxes: {}, netAssetsCents: 0 })
  const simplified = form2033ABalanceSheet({ millesime, boxes: {} })
  if (!complete.available || !simplified.available) return null
  return [complete.resultBox, simplified.resultLine]
}

/**
 * The form codes of the result of the year on both balance sheets, for the
 * millésime of the forms of `day` (`liasseMillesimeOf`), the nearest one
 * @kledg/law holds otherwise, as the liasse does.
 */
export function resultFormCodes(day: string): string[] {
  const wanted = liasseMillesimeOf(day)
  const choice = nearestHeldMillesime(wanted, (millesime) => heldResultBoxes(millesime) !== null)
  const found = choice ? heldResultBoxes(choice.millesime) : null
  if (!found) throw new Error(`No 2051-SD nor 2033-A-SD table held near the millésime ${wanted}`)
  return found
}
