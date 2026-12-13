/**
 * Figures of the CFE and CVAE rules shown in copy, read from @kledg/law for
 * the year of imposition: thresholds found by asking the law function where
 * its answer changes, rates and days read from its result. Null when the law
 * holds no rule (or no form) for that year.
 */

import { cfeDeclarationsDue, cfeInstalment, cfeMinimumBase, cfeYearSituation, cvaeDue, cvaeInstalment1329Ac, cvaeInstalments, cvaeLiability, cvaeRate, cvaeValueAddedCap } from '@kledg/law'
import { largestWhere } from '@/components/features/corporate-tax/is-law-figures'

const PROBE_CENTS = 1_000_000_000
const SEARCH_MAX_CENTS = 1_000_000_000_000

function memo<T>(compute: (year: number) => T): (year: number) => T {
  const cache = new Map<number, T>()
  return (year) => {
    if (!cache.has(year)) cache.set(year, compute(year))
    return cache.get(year) as T
  }
}

/** CFE instalment (CGI art. 1679 quinquies): threshold, share of last year's CFE, due day, day the balance is payable from. */
export const cfeInstalmentFigures = memo((year: number) => {
  const r = cfeInstalment({ year, previousYearCfeCents: PROBE_CENTS })
  if (!r.applicable) return null
  return { thresholdCents: r.thresholdCents, shareBp: Math.round((r.instalmentCents * 10000) / PROBE_CENTS), dueOn: r.dueOn, balancePayableFrom: r.balancePayableFrom }
})

/** CFE of the creation years (CGI art. 1478, II) and the day the 1447-C is due (art. 1477). */
export const cfeCreationFigures = memo((year: number) => {
  const first = cfeYearSituation({ year: year + 1, creationYear: year })
  const due = cfeDeclarationsDue({ year })
  if (!first.applicable || !due.applicable) return null
  return { firstYearReductionBp: Math.round((1 - first.baseShare) * 10000), creationDueOn: due.creationDueOn }
})

/** Turnover up to which no cotisation minimum of CFE is due (CGI art. 1647 D), in the version in force on `asOf`. */
export function cfeMinimumExemptUpTo(asOf: string): number | null {
  const run = (turnoverCents: number) => cfeMinimumBase({ asOf, turnoverCents, months: 12 })
  const probe = run(0)
  if (!probe.applicable || !probe.exemptionProvided) return null
  return largestWhere(SEARCH_MAX_CENTS, (turnover) => {
    const r = run(turnover)
    return r.applicable && r.exempt
  })
}

/** CVAE of a year: thresholds of liability, of the maximum rate and of the value added cap, the franchise, the first year without CVAE. */
export const cvaeFigures = memo((year: number) => {
  const liability = cvaeLiability({ year, turnoverCents: 0 })
  const top = cvaeRate({ year, turnoverCents: SEARCH_MAX_CENTS })
  if (!liability.applicable || !top.applicable) return null
  const belowMaxRate = largestWhere(SEARCH_MAX_CENTS, (turnover) => {
    const r = cvaeRate({ year, turnoverCents: turnover })
    return r.applicable && r.ratePercent < top.ratePercent
  })
  const capAt = (turnover: number) => cvaeValueAddedCap({ year, turnoverCents: turnover, valueAddedCents: turnover })
  const lowCap = capAt(PROBE_CENTS / 1000)
  const highCap = capAt(SEARCH_MAX_CENTS)
  const lowCapUpTo = lowCap.applicable ? largestWhere(SEARCH_MAX_CENTS, (turnover) => { const r = capAt(turnover); return r.applicable && r.capPercent === lowCap.capPercent }) : null
  const franchiseUpTo = largestWhere(SEARCH_MAX_CENTS, (cvaeCents) => {
    const r = cvaeDue({ year, turnoverCents: PROBE_CENTS, cvaeCents })
    return r.applicable && r.franchise
  })
  const minimum = cvaeDue({ year, turnoverCents: SEARCH_MAX_CENTS, cvaeCents: 0 })
  const minimumFrom = largestWhere(SEARCH_MAX_CENTS, (turnover) => {
    const r = cvaeDue({ year, turnoverCents: turnover, cvaeCents: 0 })
    return r.applicable && !r.minimumApplied
  })
  let abolishedFrom: number | null = null
  for (let y = year + 1; y <= year + 30; y++) {
    if (!cvaeLiability({ year: y, turnoverCents: 0 }).applicable) {
      abolishedFrom = y
      break
    }
  }
  return {
    liabilityThresholdCents: liability.thresholdCents,
    maxRatePercent: top.ratePercent,
    maxRateAboveCents: belowMaxRate,
    lowCapPercent: lowCap.applicable ? lowCap.capPercent : null,
    highCapPercent: highCap.applicable ? highCap.capPercent : null,
    lowCapUpToCents: lowCapUpTo,
    franchiseUpToCents: franchiseUpTo === 0 ? null : franchiseUpTo,
    minimumCents: minimum.applicable ? minimum.minimumCents : 0,
    minimumAboveCents: minimumFrom,
    abolishedFrom,
  }
})

/** CVAE instalments of a year (CGI art. 1679 septies) and the 1329-AC form of that millésime: days, threshold, dispense, complementary contribution of 2025. */
export const cvaeInstalmentFigures = memo((year: number) => {
  const r = cvaeInstalments({ year, previousYearCvaeCents: 0, referenceCvaeCents: 0 })
  if (!r.applicable) return null
  const form = (valueAddedCents: number, period?: 'june' | 'september') => cvaeInstalment1329Ac({ millesime: year, turnoverCents: SEARCH_MAX_CENTS, addedValueCents: valueAddedCents, period })
  const probe = form(PROBE_CENTS * 10, 'september')
  let dispenseUpToCents: number | null = null
  let complementaryPercent: number | null = null
  if (probe.available) {
    const largestDispensed = largestWhere(SEARCH_MAX_CENTS, (va) => {
      const f = form(va)
      return f.available && f.exempt
    })
    const atBoundary = largestDispensed === null ? null : form(largestDispensed)
    dispenseUpToCents = atBoundary && atBoundary.available && atBoundary.exempt ? atBoundary.boxP * 100 : null
    complementaryPercent = probe.boxO > 0 && probe.boxL > 0 ? Math.round((probe.boxO * 1000) / (2 * probe.boxL)) / 10 : null
  }
  return { thresholdCents: r.thresholdCents, firstDueOn: r.firstDueOn, secondDueOn: r.secondDueOn, dispenseUpToCents, complementaryPercent }
})
