/**
 * The annual headcount of the employer for the pay of a calendar year and
 * the thresholds it crosses (CSS art. L130-1, R130-1), from the averages of
 * each calendar year that lib/payroll/headcount.service.ts reads (the
 * contracts of the payroll through lib/annexe/headcount.ts, which calls
 * Securite_sociale_r130_1.partDuSalarie and Securite_sociale_r130_1.effectifAnnuel of @kledg/law, else the
 * headcounts entered in the payroll settings).
 *
 * - The headcount of year Y (L130-1, I, @kledg/law Securite_sociale_l130_1.effectifDeLAnnee) is the
 *   average of the months of the year before, Y - 1, to the hundredth
 *   (R130-1, I); in the year of the first hire, the headcount on the last
 *   day of the month of that hire.
 * - A threshold crossed upwards counts after five consecutive calendar
 *   years at or above it (L130-1, II): the headcounts of Y - 1 to Y - 5,
 *   so the averages of Y - 2 to Y - 6 (headcountThresholds lists the
 *   thresholds in force, each from the seuilEffectif scope of its article,
 *   and which follow the rule; employerThresholds says whether each is
 *   reached and applies, by Securite_sociale_l130_1.franchissementSeuil).
 *
 * The month of the payroll stores a whole headcount, and some payslip rules
 * of @kledg/law (DSN deadlines, réduction générale) take a whole one: since
 * every threshold is a whole number, the headcount cut to its whole part
 * reaches exactly the same thresholds (`payslipHeadcount`). The rules that
 * take a decimal headcount (FNAL, AT/MP pricing, forfait social) get the
 * headcount itself. Pure, client-safe.
 */

import * as Construction_et_de_l_habitation_l313_1 from '@kledg/law/Construction_et_de_l_habitation_l313_1'
import * as Construction_et_de_l_habitation_l813_5 from '@kledg/law/Construction_et_de_l_habitation_l813_5'
import * as General_des_collectivites_territoriales_l2333_64 from '@kledg/law/General_des_collectivites_territoriales_l2333_64'
import * as Securite_sociale_l130_1 from '@kledg/law/Securite_sociale_l130_1'
import * as Securite_sociale_l137_15 from '@kledg/law/Securite_sociale_l137_15'
import * as Travail_l3322_2 from '@kledg/law/Travail_l3322_2'
import * as Travail_l5212_1 from '@kledg/law/Travail_l5212_1'
import * as Travail_l6241_1_1 from '@kledg/law/Travail_l6241_1_1'
import * as Travail_l6242_1 from '@kledg/law/Travail_l6242_1'
import * as Travail_l6331_3 from '@kledg/law/Travail_l6331_3'
import { date, int, textInForce, type CDate, type Versioned } from '@kledg/law/valeurs'
import { textSource, textSources, type TextSource } from '@/lib/law/text-source'
import { quantity, quantityOf } from '@/lib/law/numbers'

/**
 * The measures whose rule changes at a headcount threshold, each set by its own article:
 * - `training_contribution`: contribution à la formation professionnelle at 1 % from the threshold (C. trav. L6331-3);
 * - `apprenticeship_tax_apprentices`: under it, apprentices' pay is left out of the taxe d'apprentissage (L6241-1-1);
 * - `additional_apprenticeship_contribution`: contribution supplémentaire à l'apprentissage (L6242-1);
 * - `forfait_social_supplementary_benefits`: forfait social on the employer's prévoyance (CSS L137-15);
 * - `fnal_full_rate`: FNAL at 0,50 % of the whole pay (CCH L813-5);
 * - `mobility_payment`: versement mobilité (CGCT L2333-64);
 * - `disabled_employment`: obligation to employ disabled workers (C. trav. L5212-1);
 * - `profit_sharing`: participation of the employees in the results (C. trav. L3322-2);
 * - `housing_contribution`: participation des employeurs à l'effort de construction (CCH L313-1).
 */
export type HeadcountMeasure =
  | 'training_contribution'
  | 'apprenticeship_tax_apprentices'
  | 'additional_apprenticeship_contribution'
  | 'forfait_social_supplementary_benefits'
  | 'fnal_full_rate'
  | 'mobility_payment'
  | 'disabled_employment'
  | 'profit_sharing'
  | 'housing_contribution'

interface ThresholdModule extends Versioned<string> {
  seuilEffectif(input: { dateAppreciationIn: CDate }): { applicable: boolean; seuil: bigint }
}

// LAW-IN-KLEDG: which article sets the threshold of each measure, and which crossings follow the five years of
// CSS L130-1, II (all but L6241-1-1, which counts the headcount of the year); C. trav. L6331-3, L6241-1-1, L6242-1,
// L5212-1, L3322-2; CSS L137-15, L130-1; CCH L813-5, L313-1; CGCT L2333-64.
const MEASURES: Record<HeadcountMeasure, { module: ThresholdModule; label: string; fiveYearRule: boolean }> = {
  training_contribution: { module: Travail_l6331_3, label: 'Code du travail, art. L6331-3', fiveYearRule: true },
  apprenticeship_tax_apprentices: { module: Travail_l6241_1_1, label: 'Code du travail, art. L6241-1-1', fiveYearRule: false },
  additional_apprenticeship_contribution: { module: Travail_l6242_1, label: 'Code du travail, art. L6242-1', fiveYearRule: true },
  forfait_social_supplementary_benefits: { module: Securite_sociale_l137_15, label: 'CSS, art. L137-15', fiveYearRule: true },
  fnal_full_rate: { module: Construction_et_de_l_habitation_l813_5, label: 'CCH, art. L813-5', fiveYearRule: true },
  mobility_payment: { module: General_des_collectivites_territoriales_l2333_64, label: 'CGCT, art. L2333-64', fiveYearRule: true },
  disabled_employment: { module: Travail_l5212_1, label: 'Code du travail, art. L5212-1', fiveYearRule: true },
  profit_sharing: { module: Travail_l3322_2, label: 'Code du travail, art. L3322-2', fiveYearRule: true },
  housing_contribution: { module: Construction_et_de_l_habitation_l313_1, label: 'CCH, art. L313-1', fiveYearRule: true },
}

export interface HeadcountThreshold {
  measure: HeadcountMeasure
  /** Number of employees from which the measure changes. */
  threshold: number
  /** The crossing follows CSS art. L130-1, II: counted after five consecutive calendar years at or above it. */
  fiveYearRule: boolean
  version: string
  source: TextSource | null
}

export interface EmployerThreshold extends HeadcountThreshold {
  /** The headcount of the year is at or above the threshold. */
  reachedThisYear: boolean
  /** The threshold applies to the employer this year (after the five years of L130-1, II, where they apply). */
  applies: boolean
}

/** The headcount thresholds in force on `asOf`, one per measure whose article applies that day; null when none does. */
export function headcountThresholds(asOf: string): { thresholds: HeadcountThreshold[]; sources: TextSource[] } | null {
  const thresholds = (Object.keys(MEASURES) as HeadcountMeasure[]).flatMap((measure): HeadcountThreshold[] => {
    const m = MEASURES[measure]
    const r = m.module.seuilEffectif({ dateAppreciationIn: date(asOf) })
    const text = textInForce(m.module, asOf)
    if (!r.applicable || !text) return []
    return [{ measure, threshold: int(r.seuil), fiveYearRule: m.fiveYearRule, version: text.version, source: textSource(m.label, m.module, asOf) }]
  })
  if (thresholds.length === 0) return null
  return { thresholds, sources: thresholds.flatMap((t) => t.source ?? []) }
}

/** A headcount kept to the hundredth, as the thresholds of L130-1, II read it. */
const hundredths = (n: number, name: string) => quantity(Math.round(n * 100) / 100, name)

/**
 * Whether a threshold applies to an employer in a year (CSS art. L130-1, II, from 2020): crossing it upwards counts
 * only once it has been reached five consecutive calendar years. `previousFiveYears`: the headcounts of the five
 * years before (fewer when the employer did not exist). Null before the first version of L130-1 held.
 */
export function thresholdCrossing(asOf: string, threshold: number, headcount: number, previousFiveYears: readonly number[]): { reachedThisYear: boolean; applies: boolean } | null {
  if (previousFiveYears.length > 5) throw new RangeError('previousFiveYears holds at most five years')
  if (!textInForce(Securite_sociale_l130_1, asOf)) return null
  const r = Securite_sociale_l130_1.franchissementSeuil({
    dateAppreciationIn: date(asOf),
    seuilIn: hundredths(threshold, 'threshold'),
    effectifAnneeIn: hundredths(headcount, 'headcount'),
    effectifsCinqAnneesPrecedentesIn: previousFiveYears.map((n, i) => hundredths(n, `previousFiveYears[${i}]`)),
  })
  return { reachedThisYear: r.seuilAtteintCetteAnnee, applies: r.seuilPrisEnCompte }
}

/**
 * Whether an employer reaches each threshold in force on `asOf`, from its headcount of the year (L130-1, I) and
 * those of the five years before. A measure that counts the year's headcount only, or a day before L130-1, II,
 * applies as soon as the headcount reaches it. Null when no threshold is in force.
 */
export function employerThresholds(asOf: string, headcount: number, previousFiveYears: readonly number[] = []): { thresholds: EmployerThreshold[]; sources: TextSource[] } | null {
  if (previousFiveYears.length > 5) throw new RangeError('previousFiveYears holds at most five years')
  const all = headcountThresholds(asOf)
  if (!all) return null
  const thresholds = all.thresholds.map((t): EmployerThreshold => {
    const reached = headcount >= t.threshold
    const crossing = t.fiveYearRule ? thresholdCrossing(asOf, t.threshold, headcount, previousFiveYears) : null
    return crossing ? { ...t, ...crossing } : { ...t, reachedThisYear: reached, applies: reached }
  })
  return { thresholds, sources: [...all.sources, ...textSources(asOf, [['CSS, art. L130-1, II', Securite_sociale_l130_1]])] }
}

/**
 * Headcount of an employer for a calendar year (CSS art. L130-1, I): in the year of its first hire, the headcount
 * on the last day of the month of that hire; otherwise the average of R130-1 over the months of the year before.
 * Null before the first version of L130-1 held.
 */
export function yearHeadcount(asOf: string, input: { firstHireYear: boolean; headcountAtEndOfFirstHireMonth?: number; monthlyHeadcounts?: readonly number[] }): number | null {
  if (!textInForce(Securite_sociale_l130_1, asOf)) return null
  const r = Securite_sociale_l130_1.effectifDeLAnnee({
    dateAppreciationIn: date(asOf),
    anneeDeLaPremiereEmbaucheIn: input.firstHireYear,
    effectifFinDuMoisDeLaPremiereEmbaucheIn: quantity(input.headcountAtEndOfFirstHireMonth ?? 0, 'headcountAtEndOfFirstHireMonth'),
    effectifsMensuelsAnneePrecedenteIn: (input.monthlyHeadcounts ?? []).map((n, i) => quantity(n, `monthlyHeadcounts[${i}]`)),
  })
  return quantityOf(r.effectif)
}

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
  // The average of the months of the year before is Securite_sociale_r130_1.effectifAnnuel (lib/annexe/headcount.ts):
  // given as the one monthly value of that year, yearHeadcount gives it back.
  const headcount = firstHire
    ? yearHeadcount(asOf, { firstHireYear: true, headcountAtEndOfFirstHireMonth: firstHire.headcountAtEndOfMonth })
    : own
      ? yearHeadcount(asOf, { firstHireYear: false, monthlyHeadcounts: [own.value] })
      : null
  const previousFiveYears = previousFiveYearsOf(year, averages)
  const listed = headcountThresholds(asOf)
  const base = { year, headcount, from: headcount === null ? null : firstHire ? ('first_hire' as const) : (own?.from ?? null), payslipHeadcount: headcount === null ? null : Math.floor(headcount), previousFiveYears }
  if (!listed) return { ...base, thresholds: [], covered: false, sources: [] }
  const reached = headcount === null ? null : employerThresholds(asOf, headcount, previousFiveYears ?? [])
  const thresholds = listed.thresholds.map((t): HeadcountThresholdView => {
    const r = reached ? reached.thresholds.find((o) => o.measure === t.measure) : undefined
    // Without the five years before, a threshold under the five-year rule is unknown once reached; never applied by default.
    const applies = r === undefined ? null : r.reachedThisYear && t.fiveYearRule && previousFiveYears === null ? null : r.applies
    return { measure: t.measure, label: HEADCOUNT_MEASURE_LABELS[t.measure], threshold: t.threshold, fiveYearRule: t.fiveYearRule, reachedThisYear: r ? r.reachedThisYear : null, applies, source: t.source }
  })
  const own130 = headcount === null ? [] : textSources(asOf, [['Code de la sécurité sociale, art. L130-1, I', Securite_sociale_l130_1]])
  const sources = [...own130, ...listed.sources, ...(reached ? reached.sources : [])].filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i)
  return { ...base, thresholds, covered: true, sources }
}
