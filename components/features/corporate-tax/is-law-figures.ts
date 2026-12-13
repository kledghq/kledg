/**
 * Figures of the corporate tax rules shown in copy (rates, ceilings,
 * thresholds), read from @kledg/law on the day the copy is about: each one
 * is the answer of the law function to a probe input, never a local copy.
 * A rule with no version on that day gives null, and the copy says so.
 */

import { corporateTax, corporateTaxInstalment, deficitCarryForward, isInstalment2571, socialContribution, socialContributionInstalments } from '@kledg/law'

const TWELVE_MONTHS = { months: 12 } as const
/** A round probe base (10 000 000 €), so a rate reads exactly from a tax rounded to the euro. */
const PROBE_CENTS = 1_000_000_000
/** Upper bound of the threshold searches (10 Md€). */
const SEARCH_MAX_CENTS = 1_000_000_000_000

/** A percent with up to three decimals: 0.825 gives "0,825 %". */
export function formatPrecisePercent(percent: number): string {
  return `${percent.toLocaleString('fr-FR', { maximumFractionDigits: 3 })}\u202f%`
}

/** Largest whole number in [0, max] for which `holds` is true, `holds` being true then false. */
export function largestWhere(max: number, holds: (n: number) => boolean): number | null {
  if (!holds(0)) return null
  let lo = 0
  let hi = max
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2)
    if (holds(mid)) lo = mid
    else hi = mid - 1
  }
  return lo
}

function memo<T>(compute: (key: string) => T): (key: string) => T {
  const cache = new Map<string, T>()
  return (key) => {
    if (!cache.has(key)) cache.set(key, compute(key))
    return cache.get(key) as T
  }
}

export interface CorporateTaxRates {
  /** Basis points. */
  reducedBp: number
  normalBp: number
  /** Ceiling of the reduced rate for twelve months. */
  reducedCeilingCents: number
  /** Largest turnover (twelve months) that keeps the reduced rate. */
  reducedTurnoverMaxCents: number | null
}

/** Rates of CGI art. 219, I and the ceilings of the reduced rate (b), for an exercice closed on `asOf`. */
export const corporateTaxRates = memo((asOf: string): CorporateTaxRates | null => {
  const run = (profitCents: number, turnoverCents: number) =>
    corporateTax({ asOf, taxableProfitCents: profitCents, turnoverCents, length: TWELVE_MONTHS, capitalFullyPaidUp: true, heldByNaturalPersons75: true })
  const first = run(SEARCH_MAX_CENTS, 0)
  if (!first.applicable) return null
  const ceiling = first.reducedRateCeilingCents
  const probe = run(ceiling + PROBE_CENTS, 0)
  if (!probe.applicable) return null
  const reducedTurnoverMaxCents = largestWhere(SEARCH_MAX_CENTS, (turnover) => {
    const r = run(PROBE_CENTS, turnover)
    return r.applicable && r.reducedRateApplies
  })
  return {
    reducedBp: Math.round((probe.reducedTaxCents * 10000) / probe.reducedBaseCents),
    normalBp: Math.round((probe.normalTaxCents * 10000) / probe.normalBaseCents),
    reducedCeilingCents: ceiling,
    reducedTurnoverMaxCents,
  }
})

/** Contribution sociale of CGI art. 235 ter ZC: rate and allowance for an exercice closed on `asOf`. */
export const socialContributionFigures = memo((asOf: string): { rateBp: number; allowanceCents: number } | null => {
  const run = (taxCents: number) =>
    socialContribution({ asOf, corporateTaxCents: taxCents, turnoverCents: SEARCH_MAX_CENTS, length: TWELVE_MONTHS, capitalFullyPaidUp: false, heldByNaturalPersons75: false })
  const first = run(SEARCH_MAX_CENTS)
  if (!first.applicable) return null
  const probe = run(first.allowanceCents + PROBE_CENTS)
  if (!probe.applicable) return null
  return { rateBp: Math.round((probe.contributionCents * 10000) / probe.baseCents), allowanceCents: first.allowanceCents }
})

/** Instalments of the contribution sociale (CGI art. 1668 D): rate of one instalment on the reference tax above the allowance. */
export const socialContributionInstalmentFigures = memo((asOf: string): { instalmentPercent: number; allowanceCents: number } | null => {
  const contribution = socialContributionFigures(asOf)
  if (!contribution) return null
  const r = socialContributionInstalments({ asOf, previousCorporateTaxCents: contribution.allowanceCents + PROBE_CENTS, allowanceCents: contribution.allowanceCents })
  if (!r.applicable || r.instalments === 0) return null
  return { instalmentPercent: Math.round((r.totalCents * 100000) / r.instalments / r.baseCents) / 1000, allowanceCents: contribution.allowanceCents }
})

/** Deficit carry-forward of CGI art. 209, I: the fixed limit and the share of the profit above it, for an exercice closed on `asOf`. */
export const deficitFigures = memo((asOf: string): { limitCents: number; shareAboveBp: number } | null => {
  const run = (profitCents: number) => deficitCarryForward({ asOf, taxResultCents: profitCents, openingDeficitsCents: SEARCH_MAX_CENTS * 10 })
  const first = run(SEARCH_MAX_CENTS)
  if (!first.applicable) return null
  const probe = run(first.limitCents + PROBE_CENTS)
  if (!probe.applicable) return null
  return { limitCents: first.limitCents, shareAboveBp: Math.round(((probe.capCents - probe.limitCents) * 10000) / PROBE_CENTS) }
})

/** Acomptes of the IS (CGI art. 1668, 1) due on `asOf`: share of the reference tax per acompte, and the reference tax up to which none is due. */
export const instalmentFigures = memo((asOf: string): { shareBp: number; exemptUpToCents: number | null } | null => {
  const run = (profitCents: number) => corporateTaxInstalment({ asOf, referenceProfitCents: profitCents, length: TWELVE_MONTHS, reducedRate: false })
  const probe = run(PROBE_CENTS * 4)
  if (!probe.applicable) return null
  const largestExemptProfit = largestWhere(SEARCH_MAX_CENTS, (profit) => {
    const r = run(profit)
    return r.applicable && r.exempt
  })
  const atBoundary = largestExemptProfit === null ? null : run(largestExemptProfit)
  return {
    shareBp: Math.round((probe.instalmentCents * 10000) / probe.referenceTaxCents),
    exemptUpToCents: atBoundary && atBoundary.applicable ? atBoundary.referenceTaxCents : null,
  }
})

/** Rates of the calculation aid of the relevé 2571-SD of a millésime: lines A01, A02, B01, and the B01 amount up to which nothing is paid. */
export const instalmentFormFigures = memo((key: string): { a01Bp: number; a02Bp: number; b01Bp: number; b01FreeUpToCents: number | null } | null => {
  const millesime = Number(key)
  const probe = isInstalment2571({ millesime, normalRateProfitCents: PROBE_CENTS, reducedRateProfitCents: PROBE_CENTS, rentalIncomeCents: PROBE_CENTS })
  if (!probe.available) return null
  // Lines are whole euros; the probe base is PROBE_CENTS / 100 euros.
  const bp = (line: number) => Math.round((line * 100 * 10000) / PROBE_CENTS)
  const largestFreeRents = largestWhere(SEARCH_MAX_CENTS, (rents) => {
    const r = isInstalment2571({ millesime, rentalIncomeCents: rents })
    return r.available && r.rentalContributionPayable === 0
  })
  const atBoundary = largestFreeRents === null ? null : isInstalment2571({ millesime, rentalIncomeCents: largestFreeRents })
  return {
    a01Bp: bp(probe.lineA01),
    a02Bp: bp(probe.lineA02),
    b01Bp: bp(probe.lineB01),
    b01FreeUpToCents: atBoundary && atBoundary.available ? atBoundary.lineB01 * 100 : null,
  }
})
