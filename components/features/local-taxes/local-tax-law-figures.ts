/**
 * Figures of the CFE and CVAE rules shown in copy, read from the parameter
 * functions of @kledg/law for the year of imposition. Null when the law
 * holds no rule (or no form) for that year.
 */

import {
  cfeDeclarationsDue,
  cfeFirstYearReduction,
  cfeInstalmentRules,
  cfeMinimumBaseTable,
  cvaeInstalment1329AcRates,
  cvaeInstalmentRules,
  cvaeLiabilityRules,
  cvaeMinimumRules,
  cvaeValueAddedCapRates,
} from '@kledg/law'

function memo<T>(compute: (year: number) => T): (year: number) => T {
  const cache = new Map<number, T>()
  return (year) => {
    if (!cache.has(year)) cache.set(year, compute(year))
    return cache.get(year) as T
  }
}

/** CFE instalment (CGI art. 1679 quinquies, `cfeInstalmentRules`): threshold and share of last year's CFE, due day and day the balance is payable from. */
export const cfeInstalmentFigures = memo((year: number) => {
  const rules = cfeInstalmentRules({ year })
  if (!rules.applicable) return null
  return { thresholdCents: rules.thresholdCents, shareBp: Math.round(rules.sharePercent * 100), dueOn: rules.instalmentDueOn, balancePayableFrom: rules.balancePayableFrom }
})

/** CFE of the creation years (CGI art. 1478, II) and the day the 1447-C is due (art. 1477). */
export const cfeCreationFigures = memo((year: number) => {
  const first = cfeFirstYearReduction({ year: year + 1 })
  const due = cfeDeclarationsDue({ year })
  if (!first.applicable || !due.applicable) return null
  return { firstYearReductionBp: Math.round(first.reductionPercent * 100), creationDueOn: due.creationDueOn }
})

/** Turnover up to which no cotisation minimum of CFE is due (CGI art. 1647 D, `cfeMinimumBaseTable`), in the version in force on `asOf`. */
export function cfeMinimumExemptUpTo(asOf: string): number | null {
  const table = cfeMinimumBaseTable({ asOf })
  return table.applicable ? table.exemptUpToCents : null
}

/** CVAE of a year: threshold of liability, cap of the value added, franchise or minimum, the first year without CVAE. */
export const cvaeFigures = memo((year: number) => {
  const liability = cvaeLiabilityRules({ year })
  const cap = cvaeValueAddedCapRates({ year })
  const minimum = cvaeMinimumRules({ year })
  if (!liability.applicable || !cap.applicable || !minimum.applicable) return null
  return {
    liabilityThresholdCents: liability.liableAboveTurnoverCents,
    lowCapPercent: cap.upToPercent,
    highCapPercent: cap.abovePercent,
    lowCapUpToCents: cap.thresholdCents,
    franchiseUpToCents: minimum.franchiseProvided ? minimum.franchiseUpToCents : null,
    minimumCents: minimum.minimumCents,
    minimumAboveCents: minimum.minimumCents > 0 ? minimum.minimumAboveTurnoverCents : null,
    // The first year without CVAE (CGI art. 1586 ter, loi n° 2025-127, art. 62)
    abolishedFrom: liability.lastYear + 1,
  }
})

/** No CVAE in `year`, after years that had one (abolished, loi n° 2025-127, art. 62). */
export const cvaeAbolishedIn = memo((year: number) => {
  if (cvaeLiabilityRules({ year }).applicable) return false
  for (let y = year - 1; y >= year - 30; y--) {
    const rules = cvaeLiabilityRules({ year: y })
    if (rules.applicable) return year > rules.lastYear
  }
  return false
})

/** CVAE instalments of a year (CGI art. 1679 septies) and the 1329-AC form of that millésime: days, threshold, dispense, complementary contribution of 2025. */
export const cvaeInstalmentFigures = memo((year: number) => {
  const r = cvaeInstalmentRules({ year })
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
