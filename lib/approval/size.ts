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
 * judged with the same set: the thresholds, the revenue brought to twelve
 * months and the categories are the Catala rules of @kledg/law
 * (`Ccom_l123_16.categorieEntreprise`, `Ccom_l123_16_1.dansLesSeuils`,
 * `Ccom_d123_200.seuils`), which hold the versions of D123-200 of 2014
 * (LEGIARTI000028620622, fiscal years opened from 20 February 2014: no
 * medium companies, `thresholds.medium` null, above the small thresholds a
 * company is large), of 2019 (LEGIARTI000038617141, from 31 May 2019), of
 * décret n° 2020-101 (LEGIARTI000041553396, from 9 February 2020) and of
 * décret n° 2024-152, art. 4 (LEGIARTI000049216681, from 1 January 2024).
 * A fiscal year opened earlier is judged with the first version held, the
 * proposal saying so (`notice`) and never certain.
 *
 * Imported by the approval form (client) through named imports only.
 *
 * Kledg reads the balance sheet total and the revenue from the books; the
 * headcount is not in the books and is asked. The category is a proposal:
 * the user confirms it, since an earlier year may keep the company in its
 * previous category.
 */

import { seuils, texteApplicable as thresholdsText, type Seuil } from '@kledg/law/Ccom_d123_200'
import { Categorie, categorieEntreprise, texteApplicable as categoriesText } from '@kledg/law/Ccom_l123_16'
import { dansLesSeuils, type Exercice } from '@kledg/law/Ccom_l123_16_1'
import { absent, cents, date, integer, money, present, UNIT } from '@kledg/law/valeurs'

export const SIZE_CATEGORIES = ['micro', 'small', 'medium', 'large'] as const
export type SizeCategory = (typeof SIZE_CATEGORIES)[number]

export const SIZE_LABELS: Record<SizeCategory, string> = {
  micro: 'Micro-entreprise',
  small: 'Petite entreprise',
  medium: 'Moyenne entreprise',
  large: 'Grande entreprise',
}

export interface Thresholds {
  totalAssetsCents: number
  revenueCents: number
  employees: number
}

/** Thresholds of D123-200; `medium` is null for fiscal years opened before 2019-05-31 (no medium companies then). */
export type ThresholdSet = { micro: Thresholds; small: Thresholds; medium: Thresholds | null }

interface CompanySize {
  /** Category at the end of the last closed fiscal year (two consecutive fiscal years rule). */
  category: SizeCategory
  /** The category the last fiscal year's figures alone would give. */
  categoryOfYear: SizeCategory
  /** Revenue brought to twelve months. */
  annualRevenueCents: number
  thresholds: ThresholdSet
}

const CATEGORIES: Record<Categorie['tag'], SizeCategory> = { Micro: 'micro', Petite: 'small', Moyenne: 'medium', Grande: 'large' }

/** A fiscal year as C. com. L123-16-1 reads it; an unknown headcount counts as above every threshold (a prudent reading, not the law's). */
function exercice(y: YearSize, name: string): Exercice {
  return {
    totalBilan: money(y.totalAssetsCents, `${name}.totalAssetsCents`),
    chiffreAffaires: money(y.revenueCents, `${name}.revenueCents`),
    salaries: y.employees === null ? BigInt(Number.MAX_SAFE_INTEGER) : integer(y.employees, `${name}.employees`),
    dureeMois: integer(y.months ?? 12, `${name}.months`),
  }
}

const thresholdsOf = (s: Seuil): Thresholds => ({ totalAssetsCents: cents(s.totalBilan), revenueCents: cents(s.chiffreAffaires), employees: Number(s.salaries) })

/**
 * The category of a company (C. com. L123-16, L123-16-1) with the thresholds
 * of D123-200 on `asOf`; null when @kledg/law holds no version of D123-200
 * or L123-16 that day. Without a previous year, the previous category is
 * micro, as the rule of two consecutive years needs one.
 */
function companySize(asOf: string, year: YearSize, previousYear: YearSize | null): CompanySize | null {
  // LAW-IN-KLEDG: the category of the previous year from its own figures, the thresholds of the day and the annual revenue, combined, C. com. L123-16, L123-16-1, D123-200
  const day = date(asOf)
  if (thresholdsText({ dateAppreciationIn: day }).texte.tag === 'AucunTexte') return null
  if (categoriesText({ dateAppreciationIn: day }).texte.tag === 'AucunTexte') return null
  const current = exercice(year, 'year')
  const previous = previousYear === null ? null : exercice(previousYear, 'previousYear')
  const alone = (e: Exercice) => categorieEntreprise({ dateAppreciationIn: day, exerciceIn: e, exercicePrecedentIn: absent, categorieAnterieureIn: Categorie.Micro(UNIT) })
  const r = categorieEntreprise({
    dateAppreciationIn: day,
    exerciceIn: current,
    exercicePrecedentIn: previous === null ? absent : present(previous),
    categorieAnterieureIn: previous === null ? Categorie.Micro(UNIT) : alone(previous).categorie,
  })
  const s = seuils({ dateAppreciationIn: day })
  return {
    category: CATEGORIES[r.categorie.tag],
    categoryOfYear: CATEGORIES[r.categorieDeLExercice.tag],
    annualRevenueCents: cents(dansLesSeuils({ exerciceIn: current, seuilIn: s.micro }).chiffreAffairesAnnuel),
    thresholds: { micro: thresholdsOf(s.micro), small: thresholdsOf(s.petite), medium: s.moyenne.tag === 'Present' ? thresholdsOf(s.moyenne.value) : null },
  }
}

/** First opening day @kledg/law holds the thresholds of (D123-200 of 2014): earlier fiscal years are judged with them, with a notice. */
const FIRST_THRESHOLDS_DAY = '2014-02-20'

const todayIso = () => new Date().toISOString().slice(0, 10)

/** companySize on the opening day `openedOn` (today when not given), or on the first day held, with a notice, before it. */
function sizeOn(year: YearSize, previous: YearSize | null, openedOn?: string | null): CompanySize & { notice: string | null } {
  const asOf = openedOn ?? todayIso()
  let law = companySize(asOf, year, previous)
  const held = law ? asOf : FIRST_THRESHOLDS_DAY
  if (!law) law = companySize(held, year, previous)
  if (!law) throw new RangeError(`No version of C. com. D123-200 on ${held}`)
  const notice =
    held === asOf
      ? null
      : `Exercice ouvert avant le 20\u00a0février 2014\u00a0: Kledg ne connaît pas les seuils de l’article D123-200 alors en vigueur et applique ceux du décret n°\u00a02014-136. Vérifiez la catégorie.`
  return { ...law, notice }
}

/** The thresholds of a fiscal year opened on `openedOn` (yyyy-mm-dd); the current ones when the day is not given. `medium` is null before 31 May 2019. */
export function sizeThresholdsFor(openedOn?: string | null): ThresholdSet {
  return sizeOn({ totalAssetsCents: 0, revenueCents: 0, employees: 0 }, null, openedOn).thresholds
}

/**
 * Whether the medium category exists for a fiscal year opened on
 * `openedOn`: L123-16 and D123-200 know no medium companies for fiscal
 * years opened before 31 May 2019 (the law's thresholds have no `medium`).
 */
export function mediumCategoryExists(openedOn?: string | null): boolean {
  return sizeThresholdsFor(openedOn).medium !== null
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

/** Revenue "sur une base annuelle": brought to twelve months, to the nearest cent (L123-16). */
export function annualRevenueCents(year: YearSize, openedOn?: string | null): number {
  return sizeOn(year, null, openedOn).annualRevenueCents
}

/** The category of one fiscal year taken alone, with the thresholds of a fiscal year opened on `openedOn`. */
export function categoryOfYear(year: YearSize, openedOn?: string | null): SizeCategory {
  return sizeOn(year, null, openedOn).categoryOfYear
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
export function proposeCategory(
  current: YearSize,
  previous: YearSize | null,
  openedOn?: string | null,
): { category: SizeCategory; certain: boolean; notice: string | null } {
  const size = sizeOn(current, previous, openedOn)
  if (!previous) return { category: size.category, certain: false, notice: size.notice }
  const before = sizeOn(previous, null, openedOn).categoryOfYear
  const certain = size.notice === null && size.categoryOfYear === before && current.employees !== null && previous.employees !== null
  return { category: size.category, certain, notice: size.notice }
}
