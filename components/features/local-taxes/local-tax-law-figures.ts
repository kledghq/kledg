/**
 * Figures of the CFE and CVAE rules shown in copy, read from @kledg/law for
 * the year of imposition: the parameter functions of the law
 * (cfeInstalmentRules, cfeMinimumBaseTable, cvaeRateScale,
 * cvaeValueAddedCapRates, cvaeMinimumRules, cvaeInstalment1329AcRates), and
 * the days and thresholds its rules return. Null when the law holds no rule
 * (or no form) for that year.
 */

import {
  cfeDeclarationsDue,
  cfeInstalment,
  cfeInstalmentRules,
  cfeMinimumBaseTable,
  cfeYearSituation,
  cvaeInstalment1329AcRates,
  cvaeInstalments,
  cvaeLiability,
  cvaeMinimumRules,
  cvaeRateScale,
  cvaeValueAddedCapRates,
} from '@kledg/law'

function memo<T>(compute: (year: number) => T): (year: number) => T {
  const cache = new Map<number, T>()
  return (year) => {
    if (!cache.has(year)) cache.set(year, compute(year))
    return cache.get(year) as T
  }
}

/** CFE instalment (CGI art. 1679 quinquies): threshold and share of last year's CFE (cfeInstalmentRules), due day and day the balance is payable from (cfeInstalment). */
export const cfeInstalmentFigures = memo((year: number) => {
  const rules = cfeInstalmentRules({ year })
  const days = cfeInstalment({ year, previousYearCfeCents: 0 })
  if (!rules.applicable || !days.applicable) return null
  return { thresholdCents: rules.thresholdCents, shareBp: Math.round(rules.sharePercent * 100), dueOn: days.dueOn, balancePayableFrom: days.balancePayableFrom }
})

/** CFE of the creation years (CGI art. 1478, II) and the day the 1447-C is due (art. 1477). */
export const cfeCreationFigures = memo((year: number) => {
  const first = cfeYearSituation({ year: year + 1, creationYear: year })
  const due = cfeDeclarationsDue({ year })
  if (!first.applicable || !due.applicable) return null
  return { firstYearReductionBp: Math.round((1 - first.baseShare) * 10000), creationDueOn: due.creationDueOn }
})

/** Turnover up to which no cotisation minimum of CFE is due (CGI art. 1647 D, cfeMinimumBaseTable), in the version in force on `asOf`. */
export function cfeMinimumExemptUpTo(asOf: string): number | null {
  const table = cfeMinimumBaseTable({ asOf })
  return table.applicable ? table.exemptUpToCents : null
}

/** CVAE of a year: thresholds of liability, of the maximum rate and of the value added cap, the franchise, the first year without CVAE. */
export const cvaeFigures = memo((year: number) => {
  const liability = cvaeLiability({ year, turnoverCents: 0 })
  const scale = cvaeRateScale({ year })
  if (!liability.applicable || !scale.applicable) return null
  const top = scale.bands[scale.bands.length - 1]
  const cap = cvaeValueAddedCapRates({ year })
  const minimum = cvaeMinimumRules({ year })
  let abolishedFrom: number | null = null
  for (let y = year + 1; y <= year + 30; y++) {
    if (!cvaeLiability({ year: y, turnoverCents: 0 }).applicable) {
      abolishedFrom = y
      break
    }
  }
  return {
    liabilityThresholdCents: liability.thresholdCents,
    maxRatePercent: top.startPercent,
    maxRateAboveCents: top.fromCents,
    lowCapPercent: cap.applicable ? cap.upToPercent : null,
    highCapPercent: cap.applicable ? cap.abovePercent : null,
    lowCapUpToCents: cap.applicable ? cap.thresholdCents : null,
    franchiseUpToCents: minimum.applicable && minimum.franchiseProvided && minimum.franchiseUpToCents > 0 ? minimum.franchiseUpToCents : null,
    minimumCents: minimum.applicable ? minimum.minimumCents : 0,
    minimumAboveCents: minimum.applicable && minimum.minimumCents > 0 ? minimum.minimumAboveTurnoverCents : null,
    abolishedFrom,
  }
})

/** CVAE instalments of a year (CGI art. 1679 septies) and the 1329-AC form of that millésime (cvaeInstalment1329AcRates): days, threshold, dispense, complementary contribution of 2025. */
export const cvaeInstalmentFigures = memo((year: number) => {
  const r = cvaeInstalments({ year, previousYearCvaeCents: 0, referenceCvaeCents: 0 })
  if (!r.applicable) return null
  const form = cvaeInstalment1329AcRates({ millesime: year })
  return {
    thresholdCents: r.thresholdCents,
    firstDueOn: r.firstDueOn,
    secondDueOn: r.secondDueOn,
    dispenseUpToCents: form.available ? form.exemptUpToCents : null,
    complementaryPercent: form.available ? form.complementaryContributionPercent : null,
  }
})
