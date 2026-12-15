/**
 * Figures of the group tax rules shown in copy, read from @kledg/law on the
 * closing day of the exercice. Null when the law holds no rule on that day.
 */

import { dividendCostShareRates, groupDividendDeductionRate, groupMemberExercice, groupRules, parentSubsidiaryThresholds } from '@kledg/law'

const bp = (percent: number) => Math.round(percent * 100)

/** Parent-subsidiary regime (CGI art. 145 and 216): capital threshold and holding years (`parentSubsidiaryThresholds`), quote-part de frais et charges. */
export function parentSubsidiaryFigures(asOf: string): { thresholdBp: number; holdingYears: number; costShareBp: number } | null {
  const thresholds = parentSubsidiaryThresholds({ asOf })
  const share = dividendCostShareRates({ asOf })
  if (!thresholds.applicable || !share.applicable) return null
  return { thresholdBp: bp(thresholds.capitalSharePercent), holdingYears: thresholds.holdingYears, costShareBp: bp(share.ratePercent) }
}

/** Tax group (CGI art. 223 A, 223 B, 216, I, 1°): holding threshold (`groupRules`), quote-part within the group (`dividendCostShareRates`) and deducted share of dividends between members outside the parent-subsidiary regime (`groupDividendDeductionRate`). */
export function taxGroupFigures(asOf: string): { holdingThresholdBp: number; costShareBp: number; deductedBp: number } | null {
  const rules = groupRules({ asOf })
  const share = dividendCostShareRates({ asOf })
  const deduction = groupDividendDeductionRate({ asOf })
  if (!rules.applicable || !share.applicable || !deduction.applicable) return null
  return { holdingThresholdBp: bp(rules.holdingThresholdPercent), costShareBp: bp(share.reducedRatePercent), deductedBp: bp(deduction.deductedPercent) }
}

/**
 * Exercice conditions of a tax group member (CGI art. 223 A) on an exercice
 * closing on `asOf`: whether other dates than the parent's are refused (read
 * from `groupMemberExercice`), the length of the exercices and how many of
 * another length an option period allows (`groupRules`).
 */
export function groupExerciceConditions(asOf: string): { sameDates: boolean; months: number; otherLengthPerOption: number } | null {
  const rules = groupRules({ asOf })
  // LAW-MISSING: a parameter function giving whether the members close on the same dates as the parent (CGI art. 223 A); read from groupMemberExercice on sample exercices
  const year = Number(asOf.slice(0, 4))
  const opening = `${year - 1}${asOf.slice(4)}`
  const dayAfter = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  const twelveOpening = dayAfter(opening)
  // An exercice of one month at most: from the first day of the closing month
  const shortOpening = `${asOf.slice(0, 8)}01`
  const run = (memberOpening: string, parentOpening: string) =>
    groupMemberExercice({ asOf, subjectToCorporateTax: true, opening: memberOpening, closing: asOf, parentOpening, parentClosing: asOf, exceptionAlreadyUsed: true })
  const reference = run(twelveOpening, twelveOpening)
  const otherDates = run(twelveOpening, shortOpening)
  if (!rules.applicable || !reference.applicable || !otherDates.applicable || !reference.compliant) return null
  return { sameDates: !otherDates.compliant, months: rules.exerciceMonths, otherLengthPerOption: rules.otherLengthExercicesPerOption }
}
