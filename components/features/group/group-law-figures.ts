/**
 * Figures of the group tax rules shown in copy, read from @kledg/law on the
 * closing day of the exercice: the parameter functions where the law has
 * them, else the rate fields of the rule's result. Null when the law holds
 * no rule on that day.
 */

import { dividendCostShare, groupDividendDeduction, groupHolding, groupMemberExercice, parentSubsidiaryThresholds } from '@kledg/law'

const BP = 10_000

/** Parent-subsidiary regime (CGI art. 145 and 216): capital threshold and holding years (`parentSubsidiaryThresholds`), quote-part de frais et charges. */
export function parentSubsidiaryFigures(asOf: string): { thresholdBp: number; holdingYears: number; costShareBp: number } | null {
  const thresholds = parentSubsidiaryThresholds({ asOf })
  // LAW-MISSING: a parameter function giving the quote-part of CGI art. 216, I (5 %, 1 % within a tax group); read from the rate field of dividendCostShare
  const share = dividendCostShare({ asOf, dividendsCents: 0 })
  if (!thresholds.applicable || !share.applicable) return null
  return { thresholdBp: Math.round(thresholds.capitalSharePercent * 100), holdingYears: thresholds.holdingYears, costShareBp: Math.round(share.rate * BP) }
}

/** Tax group (CGI art. 223 A, 223 B, 216, I, 1°): holding threshold (`groupHolding`), quote-part (`dividendCostShare`) and deducted share of dividends between members outside the parent-subsidiary regime (`groupDividendDeduction`). */
export function taxGroupFigures(asOf: string): { holdingThresholdBp: number; costShareBp: number; deductedBp: number } | null {
  // LAW-MISSING: parameter functions giving the holding threshold of CGI art. 223 A (95 %), the quote-part within a group (art. 216, I, 1 %) and the share of art. 223 B deducted (99 %); read from the rate fields of groupHolding, dividendCostShare and groupDividendDeduction
  const holding = groupHolding({ asOf, capitalSecurities: 1, heldSecurities: 0 })
  const share = dividendCostShare({ asOf, dividendsCents: 0, sameTaxGroup: true, membersForMoreThanOneExercice: true })
  const deduction = groupDividendDeduction({ asOf, dividendsCents: 0, parentSubsidiaryRegime: false, payerMemberForMoreThanOneExercice: true })
  if (!holding.applicable || !share.applicable || !deduction.applicable) return null
  return { holdingThresholdBp: Math.round(holding.thresholdRate * BP), costShareBp: Math.round(share.rate * BP), deductedBp: Math.round(deduction.deductedRate * BP) }
}

/**
 * Exercice conditions of a tax group member (CGI art. 223 A), read from
 * `groupMemberExercice` on an exercice closing on `asOf`: whether other dates
 * than the parent's, and another length than twelve months, are refused, and
 * whether another length is allowed once (the exception not yet used).
 */
export function groupExerciceConditions(asOf: string): { sameDates: boolean; twelveMonths: boolean; onceOtherLength: boolean } | null {
  // LAW-MISSING: a parameter function giving the exercice conditions of CGI art. 223 A (same dates as the parent, twelve months, another length once per option period); read from groupMemberExercice on sample exercices
  const year = Number(asOf.slice(0, 4))
  const opening = `${year - 1}${asOf.slice(4)}`
  const dayAfter = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  const twelveOpening = dayAfter(opening)
  // An exercice of one month at most: from the first day of the closing month
  const shortOpening = `${asOf.slice(0, 8)}01`
  const run = (memberOpening: string, parentOpening: string, exceptionAlreadyUsed: boolean) =>
    groupMemberExercice({ asOf, subjectToCorporateTax: true, opening: memberOpening, closing: asOf, parentOpening, parentClosing: asOf, exceptionAlreadyUsed })
  const reference = run(twelveOpening, twelveOpening, true)
  const otherDates = run(twelveOpening, shortOpening, true)
  const shortUsed = run(shortOpening, shortOpening, true)
  const shortFirst = run(shortOpening, shortOpening, false)
  if (!reference.applicable || !otherDates.applicable || !shortUsed.applicable || !shortFirst.applicable || !reference.compliant) return null
  return { sameDates: !otherDates.compliant, twelveMonths: !shortUsed.compliant, onceOtherLength: shortFirst.compliant }
}
