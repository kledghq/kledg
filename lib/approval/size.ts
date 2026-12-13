/**
 * Size categories of a company (micro, petite, moyenne, grande), which decide
 * the management report exemption (C. com. L232-1 IV) and the confidentiality
 * options at filing (L232-25). Pure, amounts in cents.
 *
 * A company belongs to a category when it does not exceed two of the three
 * thresholds (total du bilan, chiffre d'affaires net, average headcount),
 * "au titre du dernier exercice comptable clos et sur une base annuelle"
 * (C. com. L123-16, LEGIARTI000038611029; L123-16-1, LEGIARTI000028556285):
 * the revenue of a fiscal year that does not last twelve months is brought
 * to twelve months; the balance sheet total is a figure at one day and the
 * headcount an average, neither is prorated. A change of category only
 * counts when it holds for two consecutive fiscal years (L123-16, L123-16-1,
 * D230-1). Categories are exclusive (L230-1).
 *
 * Thresholds of C. com. D123-200 (and D230-1), picked by the opening day of
 * the fiscal year whose accounts are drawn up, the two years compared being
 * judged with the same set:
 * - fiscal years opened from 1 January 2024: décret n° 2024-152, art. 4
 *   (LEGIARTI000049216681);
 * - fiscal years opened from 9 February 2020: décret n° 2020-101
 *   (LEGIARTI000041553396). Earlier fiscal years are judged with this set
 *   too: @kledg/law holds no earlier version, so that reading is not
 *   checked.
 *
 * This module is imported by the approval form (client): it does not import
 * @kledg/law. Its thresholds and its categories are compared with the Catala
 * rule (`companySize`) in the tests.
 *
 * Kledg reads the balance sheet total and the revenue from the books; the
 * headcount is not in the books and is asked. The category is a proposal:
 * the user confirms it, since an earlier year may keep the company in its
 * previous category.
 */

export const SIZE_CATEGORIES = ['micro', 'small', 'medium', 'large'] as const
export type SizeCategory = (typeof SIZE_CATEGORIES)[number]

export const SIZE_LABELS: Record<SizeCategory, string> = {
  micro: 'Micro-entreprise',
  small: 'Petite entreprise',
  medium: 'Moyenne entreprise',
  large: 'Grande entreprise',
}

interface Thresholds {
  totalAssetsCents: number
  revenueCents: number
  employees: number
}

type ThresholdSet = Record<Exclude<SizeCategory, 'large'>, Thresholds>

/** D123-200 (décret n° 2024-152 du 28 février 2024, LEGIARTI000049216681): fiscal years opened from 1 January 2024. */
export const SIZE_THRESHOLDS: ThresholdSet = {
  micro: { totalAssetsCents: 45_000_000, revenueCents: 90_000_000, employees: 10 },
  small: { totalAssetsCents: 750_000_000, revenueCents: 1_500_000_000, employees: 50 },
  medium: { totalAssetsCents: 2_500_000_000, revenueCents: 5_000_000_000, employees: 250 },
}

/** D123-200 (décret n° 2020-101, LEGIARTI000041553396): fiscal years opened before 1 January 2024. */
export const SIZE_THRESHOLDS_2020: ThresholdSet = {
  micro: { totalAssetsCents: 35_000_000, revenueCents: 70_000_000, employees: 10 },
  small: { totalAssetsCents: 600_000_000, revenueCents: 1_200_000_000, employees: 50 },
  medium: { totalAssetsCents: 2_000_000_000, revenueCents: 4_000_000_000, employees: 250 },
}

/** First opening day judged with the thresholds of décret n° 2024-152 (its art. 4). */
export const SIZE_THRESHOLDS_2024_FROM = '2024-01-01'

/** The thresholds of a fiscal year opened on `openedOn` (yyyy-mm-dd); the current ones when the day is not given. */
export function sizeThresholdsFor(openedOn?: string | null): ThresholdSet {
  return openedOn && openedOn < SIZE_THRESHOLDS_2024_FROM ? SIZE_THRESHOLDS_2020 : SIZE_THRESHOLDS
}

export interface YearSize {
  totalAssetsCents: number
  revenueCents: number
  /** Average headcount; null when unknown (then two of the two known figures must stay below). */
  employees: number | null
  /** Length of the fiscal year in months, default 12: the revenue is brought to twelve months (fiscalYearMonths). */
  months?: number
}

/**
 * Length of a fiscal year in whole months, 1 at least: the months from its
 * first day to its last, a part of a month counting when it reaches half of
 * it (1 January to 31 December: 12; 1 July 2025 to 31 December 2026: 18;
 * 15 March to 31 December: 10).
 */
export function fiscalYearMonths(startDate: string, endDate: string): number {
  const [sy, sm, sd] = startDate.split('-').map(Number)
  const [ey, em, ed] = endDate.split('-').map(Number)
  // Day after the closing, so that 1 January to 31 December counts twelve months exactly
  const next = new Date(Date.UTC(ey, em - 1, ed + 1))
  const whole = (next.getUTCFullYear() - sy) * 12 + (next.getUTCMonth() + 1 - sm)
  const days = next.getUTCDate() - sd
  return Math.max(1, whole + (days >= 15 ? 1 : days <= -15 ? -1 : 0))
}

/** Revenue "sur une base annuelle": brought to twelve months, to the nearest cent. */
export function annualRevenueCents(year: YearSize): number {
  const months = year.months ?? 12
  return months === 12 || months <= 0 ? year.revenueCents : Math.round((year.revenueCents * 12) / months)
}

/** Whether a year stays within a set of thresholds: no more than one of the three exceeded. */
function within(year: YearSize, t: Thresholds): boolean {
  let exceeded = 0
  if (year.totalAssetsCents > t.totalAssetsCents) exceeded++
  if (annualRevenueCents(year) > t.revenueCents) exceeded++
  if (year.employees === null) return exceeded === 0
  if (year.employees > t.employees) exceeded++
  return exceeded <= 1
}

/** The category of one fiscal year taken alone, with the thresholds of a fiscal year opened on `openedOn`. */
export function categoryOfYear(year: YearSize, openedOn?: string | null): SizeCategory {
  const thresholds = sizeThresholdsFor(openedOn)
  if (within(year, thresholds.micro)) return 'micro'
  if (within(year, thresholds.small)) return 'small'
  if (within(year, thresholds.medium)) return 'medium'
  return 'large'
}

/**
 * Proposed category from the year and the previous one. Crossing a set of
 * thresholds, or falling back below it, "n'a d'incidence que si elle se
 * produit pendant deux exercices consécutifs" (C. com. L123-16 al. 5,
 * L123-16-1 al. 3, version in force since 2019-05-24; D230-1 last al.:
 * "réputés franchis à la date de clôture de deux exercices consécutifs").
 * So:
 * - the same category both years is certain (when both headcounts are known);
 * - different categories: the company keeps the category it had before
 *   this year, which Kledg approximates by the previous year's figures,
 *   with `certain: false` (that category itself depended on the year before,
 *   which Kledg does not read): a small company becoming medium for one year
 *   stays small, a medium company becoming small for one year stays medium;
 * - no previous year: this year's figures, to be confirmed.
 * `openedOn` is the opening day of the fiscal year whose accounts are drawn
 * up: both years are judged with its thresholds (D123-200).
 */
export function proposeCategory(current: YearSize, previous: YearSize | null, openedOn?: string | null): { category: SizeCategory; certain: boolean } {
  const now = categoryOfYear(current, openedOn)
  if (!previous) return { category: now, certain: false }
  const before = categoryOfYear(previous, openedOn)
  if (now === before) return { category: now, certain: current.employees !== null && previous.employees !== null }
  return { category: before, certain: false }
}
