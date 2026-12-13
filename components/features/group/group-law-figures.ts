/**
 * Figures of the group tax rules shown in copy, read from @kledg/law on the
 * closing day of the exercice: thresholds found by asking the law function
 * where its answer changes, rates read from its result. Null when the law
 * holds no rule on that day.
 */

import { dividendCostShare, groupDividendDeduction, groupHolding, groupMemberExercice, parentSubsidiaryRegime } from '@kledg/law'
import { largestWhere } from '@/components/features/corporate-tax/is-law-figures'

const PROBE_CENTS = 1_000_000_000
const BP = 10_000

/** Parent-subsidiary regime (CGI art. 145 and 216): capital threshold, holding years and quote-part de frais et charges. */
export function parentSubsidiaryFigures(asOf: string): { thresholdBp: number; holdingYears: number; costShareBp: number } | null {
  const run = (bp: number) =>
    parentSubsidiaryRegime({ asOf, capitalShare: bp / BP, votingShare: bp / BP, registeredOrDeposited: true, fullOrBareOwnership: true, acquiredOn: asOf })
  const below = largestWhere(BP, (bp) => {
    const r = run(bp)
    return r.applicable && !r.ordinaryThresholdMet
  })
  const probe = run(BP)
  const share = dividendCostShare({ asOf, dividendsCents: PROBE_CENTS })
  if (below === null || below >= BP || !probe.applicable || !share.applicable) return null
  return { thresholdBp: below + 1, holdingYears: probe.holdingYears, costShareBp: Math.round(share.rate * BP) }
}

/** Tax group (CGI art. 223 A, 223 B, 216, I, 1°): holding threshold (`groupHolding`), quote-part (`dividendCostShare`) and deducted share of dividends between members outside the parent-subsidiary regime (`groupDividendDeduction`). */
export function taxGroupFigures(asOf: string): { holdingThresholdBp: number; costShareBp: number; deductedBp: number } | null {
  const holding = groupHolding({ asOf, capitalSecurities: 1, heldSecurities: 0 })
  const share = dividendCostShare({ asOf, dividendsCents: PROBE_CENTS, sameTaxGroup: true, membersForMoreThanOneExercice: true })
  const deduction = groupDividendDeduction({ asOf, dividendsCents: PROBE_CENTS, parentSubsidiaryRegime: false, payerMemberForMoreThanOneExercice: true })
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
