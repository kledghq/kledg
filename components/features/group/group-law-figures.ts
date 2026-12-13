/**
 * Figures of the group tax rules shown in copy, read from @kledg/law on the
 * closing day of the exercice: thresholds found by asking the law function
 * where its answer changes, rates read from its result. Null when the law
 * holds no rule on that day.
 */

import { dividendCostShare, groupDividendDeduction, groupHolding, isSubsidiary, parentSubsidiaryRegime } from '@kledg/law'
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

/** Share of the capital above which a company is a filiale (C. com. L233-1), read from isSubsidiary: "plus de" that share. */
export function subsidiaryThresholdBp(asOf: string): number | null {
  const notSubsidiary = largestWhere(BP, (bp) => {
    const r = isSubsidiary({ asOf, capitalBasisPoints: bp })
    return r.applicable && !r.subsidiary
  })
  return notSubsidiary === null || notSubsidiary >= BP ? null : notSubsidiary
}
