/**
 * Figures of the CFE and CVAE rules shown in copy, read from the parameter
 * functions of @kledg/law for the year of imposition. Null when the law
 * holds no rule (or no form) for that year.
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
  cvaeValueAddedCapRates,
} from '@kledg/law'

function memo<T>(compute: (year: number) => T): (year: number) => T {
  const cache = new Map<number, T>()
  return (year) => {
    if (!cache.has(year)) cache.set(year, compute(year))
    return cache.get(year) as T
  }
}

/** CFE instalment (CGI art. 1679 quinquies): threshold and share of last year's CFE (`cfeInstalmentRules`), due day and day the balance is payable from (`cfeInstalment`). */
export const cfeInstalmentFigures = memo((year: number) => {
  const rules = cfeInstalmentRules({ year })
  // LAW-MISSING: a parameter function giving the days of art. 1679 quinquies (15 June, 1 December); cfeInstalment gives them whatever the CFE of the year before
  const days = cfeInstalment({ year, previousYearCfeCents: 0 })
  if (!rules.applicable || !days.applicable) return null
  return { thresholdCents: rules.thresholdCents, shareBp: Math.round(rules.sharePercent * 100), dueOn: days.dueOn, balancePayableFrom: days.balancePayableFrom }
})

/** CFE of the creation years (CGI art. 1478, II) and the day the 1447-C is due (art. 1477). */
export const cfeCreationFigures = memo((year: number) => {
  // LAW-MISSING: a parameter function giving the reduction of the base of the first year taxed (CGI art. 1478, II, 50 %); read here from cfeYearSituation of a company created the year before
  const first = cfeYearSituation({ year: year + 1, creationYear: year })
  const due = cfeDeclarationsDue({ year })
  if (!first.applicable || !due.applicable) return null
  return { firstYearReductionBp: Math.round((1 - first.baseShare) * 10000), creationDueOn: due.creationDueOn }
})

/** Turnover up to which no cotisation minimum of CFE is due (CGI art. 1647 D, `cfeMinimumBaseTable`), in the version in force on `asOf`. */
export function cfeMinimumExemptUpTo(asOf: string): number | null {
  const table = cfeMinimumBaseTable({ asOf })
  return table.applicable ? table.exemptUpToCents : null
}

/** The first year without CVAE after `year` (loi n° 2025-127, art. 62), null when the law holds none. */
function cvaeAbolishedAfter(year: number): number | null {
  // LAW-MISSING: a parameter function giving the last year of the CVAE (2029, CGI art. 1586 ter as amended by loi n° 2025-127, art. 62); found here as the first year cvaeLiability holds no rule for
  for (let y = year + 1; y <= year + 30; y++) {
    if (!cvaeLiability({ year: y, turnoverCents: 0 }).applicable) return y
  }
  return null
}

/** CVAE of a year: threshold of liability, cap of the value added, franchise or minimum, the first year without CVAE. */
export const cvaeFigures = memo((year: number) => {
  // LAW-MISSING: a parameter function giving the threshold of liability of CGI art. 1586 ter (152 500 €); read from cvaeLiability, which gives it whatever the turnover
  const liability = cvaeLiability({ year, turnoverCents: 0 })
  const cap = cvaeValueAddedCapRates({ year })
  const minimum = cvaeMinimumRules({ year })
  if (!liability.applicable || !cap.applicable || !minimum.applicable) return null
  return {
    liabilityThresholdCents: liability.thresholdCents,
    lowCapPercent: cap.upToPercent,
    highCapPercent: cap.abovePercent,
    lowCapUpToCents: cap.thresholdCents,
    franchiseUpToCents: minimum.franchiseProvided ? minimum.franchiseUpToCents : null,
    minimumCents: minimum.minimumCents,
    minimumAboveCents: minimum.minimumCents > 0 ? minimum.minimumAboveTurnoverCents : null,
    abolishedFrom: cvaeAbolishedAfter(year),
  }
})

/** No CVAE in `year`, after years that had one (abolished, loi n° 2025-127, art. 62). */
export const cvaeAbolishedIn = memo((year: number) => {
  if (cvaeLiability({ year, turnoverCents: 0 }).applicable) return false
  for (let y = year - 1; y >= year - 30; y--) {
    if (cvaeLiability({ year: y, turnoverCents: 0 }).applicable) return true
  }
  return false
})

/** CVAE instalments of a year (CGI art. 1679 septies) and the 1329-AC form of that millésime: days, threshold, dispense, complementary contribution of 2025. */
export const cvaeInstalmentFigures = memo((year: number) => {
  // LAW-MISSING: a parameter function giving the threshold and the days of CGI art. 1679 septies (1 500 €, 15 June, 15 September); cvaeInstalments gives them whatever the CVAE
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
