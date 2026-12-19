/**
 * The annual headcount of the employer for the pay of a calendar year and
 * the thresholds it crosses (CSS art. L130-1, R130-1), from the averages of
 * each calendar year that lib/payroll/headcount.service.ts reads (the
 * contracts of the payroll through lib/annexe/headcount.ts, which calls
 * monthlyHeadcountShare and annualHeadcount of @kledg/law, else the
 * headcounts entered in the payroll settings).
 *
 * - The headcount of year Y (L130-1, I, @kledg/law yearHeadcount) is the
 *   average of the months of the year before, Y - 1, to the hundredth
 *   (R130-1, I); in the year of the first hire, the headcount on the last
 *   day of the month of that hire.
 * - A threshold crossed upwards counts after five consecutive calendar
 *   years at or above it (L130-1, II): the headcounts of Y - 1 to Y - 5,
 *   so the averages of Y - 2 to Y - 6 (headcountThresholds lists the
 *   thresholds in force and which follow the rule, employerThresholds says
 *   whether each is reached and applies, headcountThreshold of each one is
 *   what employerThresholds calls).
 *
 * The month of the payroll stores a whole headcount, and some payslip rules
 * of @kledg/law (DSN deadlines, réduction générale) take a whole one: since
 * every threshold is a whole number, the headcount cut to its whole part
 * reaches exactly the same thresholds (`payslipHeadcount`). The rules that
 * take a decimal headcount (FNAL, AT/MP pricing, forfait social) get the
 * headcount itself. Pure, client-safe.
 */

import { employerThresholds, headcountThresholds, yearHeadcount, type HeadcountMeasure, type LawSource } from '@kledg/law'

/** The average headcount of a calendar year and where Kledg read it. */
export interface YearHeadcount {
  value: number
  from: 'payroll' | 'settings' | 'none'
}

export const HEADCOUNT_MEASURE_LABELS: Record<HeadcountMeasure, string> = {
  training_contribution: 'Contribution à la formation professionnelle à 1\u00a0% (C. trav., art. L6331-3)',
  apprenticeship_tax_apprentices: 'Taxe d’apprentissage sur les salaires des apprentis (C. trav., art. L6241-1-1)',
  additional_apprenticeship_contribution: 'Contribution supplémentaire à l’apprentissage (C. trav., art. L6242-1)',
  forfait_social_supplementary_benefits: 'Forfait social sur la prévoyance (CSS, art. L137-15)',
  fnal_full_rate: 'FNAL à 0,50\u00a0% sur la totalité des salaires (CCH, art. L813-5)',
  mobility_payment: 'Versement mobilité (CGCT, art. L2333-64)',
  disabled_employment: 'Obligation d’emploi des travailleurs handicapés (C. trav., art. L5212-1)',
  profit_sharing: 'Participation des salariés aux résultats (C. trav., art. L3322-2)',
  housing_contribution: 'Participation des employeurs à l’effort de construction (CCH, art. L313-1)',
}

export interface HeadcountThresholdView {
  measure: HeadcountMeasure
  label: string
  threshold: number
  /** The crossing follows the five consecutive years of L130-1, II. */
  fiveYearRule: boolean
  /** The headcount of the year is at or above the threshold; null when the headcount is unknown. */
  reachedThisYear: boolean | null
  /** The threshold applies this year; null when a headcount it needs is unknown. */
  applies: boolean | null
  source: { label: string; url: string } | null
}

export interface EmployerHeadcount {
  /** The year of the pay. */
  year: number
  /** Headcount of the year under L130-1, I: the average of the year before; null when Kledg cannot tell. */
  headcount: number | null
  /** Where the average of the year before comes from; `first_hire`: the year of the first hire, the headcount at the end of its month. */
  from: YearHeadcount['from'] | 'first_hire' | null
  /** The whole headcount the payslip rules take (whole part: the same thresholds). Null when unknown. */
  payslipHeadcount: number | null
  /** Headcounts under L130-1 of the five years before, most recent first (fewer when the employer did not exist); null when one is unknown. */
  previousFiveYears: number[] | null
  thresholds: HeadcountThresholdView[]
  /** The law holds no thresholds on the day (before the first version Kledg holds). */
  covered: boolean
  sources: Array<{ label: string; url: string }>
}

const link = (s: LawSource) => ({ label: s.label, url: s.url })

/** Headcounts under L130-1 of years `year - 1` back to `year - 5`: the averages of the year before each; null when one is unknown. */
export function previousFiveYearsOf(year: number, averages: Readonly<Record<number, YearHeadcount | null>>): number[] | null {
  const out: number[] = []
  for (let y = year - 1; y >= year - 5; y--) {
    const h = averages[y - 1]
    if (h === null || h === undefined) return null
    if (h.from === 'none') break // the employer did not exist yet
    out.push(h.value)
  }
  return out
}

/**
 * The headcount of the pay of `year` and the thresholds in force on its last day, from the averages of the
 * calendar years (the year before and the five before it are read). `firstHire`: `year` is the year of the
 * employer's first hire, with the headcount on the last day of its month (L130-1, I, second sentence).
 */
export function employerHeadcountOf(year: number, averages: Readonly<Record<number, YearHeadcount | null>>, firstHire: { headcountAtEndOfMonth: number } | null = null): EmployerHeadcount {
  const asOf = `${year}-12-31`
  const own = averages[year - 1] ?? null
  // The average of the months of the year before is Kledg's annualHeadcount of @kledg/law (lib/annexe/headcount.ts):
  // given as the one monthly value of that year, yearHeadcount gives it back.
  const law = firstHire
    ? yearHeadcount({ asOf, firstHireYear: true, headcountAtEndOfFirstHireMonth: firstHire.headcountAtEndOfMonth })
    : own
      ? yearHeadcount({ asOf, firstHireYear: false, monthlyHeadcounts: [own.value] })
      : null
  const headcount = law && law.applicable ? law.headcount : null
  const previousFiveYears = previousFiveYearsOf(year, averages)
  const listed = headcountThresholds({ asOf })
  const base = { year, headcount, from: headcount === null ? null : firstHire ? ('first_hire' as const) : (own?.from ?? null), payslipHeadcount: headcount === null ? null : Math.floor(headcount), previousFiveYears }
  if (!listed.applicable) return { ...base, thresholds: [], covered: false, sources: [] }
  const reached = headcount === null ? null : employerThresholds({ asOf, headcount, previousFiveYears: previousFiveYears ?? [] })
  const thresholds = listed.thresholds.map((t): HeadcountThresholdView => {
    const r = reached && reached.applicable ? reached.thresholds.find((o) => o.measure === t.measure) : undefined
    // Without the five years before, a threshold under the five-year rule is unknown once reached; never applied by default.
    const applies = r === undefined ? null : r.reachedThisYear && t.fiveYearRule && previousFiveYears === null ? null : r.applies
    return { measure: t.measure, label: HEADCOUNT_MEASURE_LABELS[t.measure], threshold: t.threshold, fiveYearRule: t.fiveYearRule, reachedThisYear: r ? r.reachedThisYear : null, applies, source: t.source ? link(t.source) : null }
  })
  const sources = [...(law && law.applicable ? law.sources : []), ...listed.sources, ...(reached && reached.applicable ? reached.sources : [])].map(link).filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i)
  return { ...base, thresholds, covered: true, sources }
}
