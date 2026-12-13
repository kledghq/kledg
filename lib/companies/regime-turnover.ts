/**
 * Turnover conditions of the tax regimes a company declares (GAPS 80):
 * Kledg stores the regime the user chose, these checks say when the
 * turnover of the books no longer allows it. Server only (@kledg/law).
 *
 * Régime simplifié d'imposition (CGI art. 302 septies A bis, III, b and IV):
 * open when the turnover of the previous calendar year, adjusted to a full
 * year, is within the ceiling of the main activity, and kept the first year
 * after the one the ceiling was passed. Until 2026 the ceiling is the one of
 * CIBS art. L162-4 (indexed, art. A162-7); from 2027 the article sets it
 * (840 000 € for sales and lodging, 254 000 € for the other activities).
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054374027
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051221167
 *
 * Micro regime (CGI art. 50-0, 1): turnover of the previous year or of the
 * year before within the ceilings of each category.
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373853
 *
 * Kledg does not know the main activity of a company: both ceilings are
 * read, the excess is certain above the higher one and depends on the
 * activity between the two.
 */

import { microRegime, simplifiedRegime, simplifiedRegimeCeilings, simplifiedVatRegimeThresholds, type MicroTurnover } from '@kledg/law'
import { eur } from '@/lib/approval/documents/model'

export interface SimplifiedRegimeTurnover {
  /** Last day of the fiscal year declared (calendar day). */
  asOf: string
  /** Turnover excluding tax of the calendar year before, adjusted to a full year; null when Kledg does not hold it. */
  previousYearCents: number | null
  /** The same for the year before that one. */
  yearBeforeCents: number | null
}

export interface SimplifiedRegimeCheck {
  /** Ceilings read, null when the law in force on the day gives none. */
  ceilings: { salesCents: number; otherCents: number } | null
  /** Closed whatever the activity, closed for the activities other than sales and lodging, or open. */
  status: 'open' | 'closed' | 'closed-unless-sales' | 'unknown'
  warning: string | null
}

/** Ceilings of III, b on a day: the article itself from 2027, CIBS art. L162-4 before. */
export function simplifiedRegimeCeilingsOn(asOf: string): { salesCents: number; otherCents: number } | null {
  const own = simplifiedRegimeCeilings({ asOf })
  if (own.applicable && own.salesCeilingCents !== null && own.otherCeilingCents !== null) return { salesCents: own.salesCeilingCents, otherCents: own.otherCeilingCents }
  const sales = simplifiedVatRegimeThresholds({ asOf, activity: 'sales_lodging' })
  const other = simplifiedVatRegimeThresholds({ asOf, activity: 'other' })
  if (!sales.applicable || !other.applicable) return null
  return { salesCents: sales.previousYearCents, otherCents: other.previousYearCents }
}

/** Whether the turnover of the books still allows the régime simplifié the company declares. */
export function simplifiedRegimeCheck(input: SimplifiedRegimeTurnover): SimplifiedRegimeCheck {
  const ceilings = simplifiedRegimeCeilingsOn(input.asOf)
  if (!ceilings || input.previousYearCents === null) return { ceilings, status: 'unknown', warning: null }
  const previous = input.previousYearCents
  // Without the year before in Kledg, the grace year of IV cannot be ruled out: the turnover of that year counts as within the ceiling.
  const open = (ceilingCents: number) =>
    simplifiedRegime({ asOf: input.asOf, ceilingCents, previousYearTurnoverCents: previous, yearBeforeTurnoverCents: input.yearBeforeCents ?? 0 })
  const sales = open(ceilings.salesCents)
  const other = open(ceilings.otherCents)
  if (!sales.applicable || !other.applicable) return { ceilings, status: 'unknown', warning: null }
  const source = 'CGI, art. 302 septies A bis, III et IV'
  const grace = (r: { keptAfterExcess: boolean }, ceilingCents: number) =>
    r.keptAfterExcess
      ? `Le chiffre d'affaires de l'exercice précédent (${eur(previous)}) dépasse le seuil du régime simplifié d'imposition (${eur(ceilingCents)}) : le régime est conservé cette année, la première après le dépassement, et le régime réel normal s'applique l'an prochain si le seuil reste dépassé (${source}).`
      : null
  if (!sales.open) {
    return {
      ceilings,
      status: 'closed',
      warning: `Le chiffre d'affaires des deux exercices précédents dépasse le seuil du régime simplifié d'imposition (${eur(ceilings.salesCents)} pour les ventes et l'hébergement, ${eur(ceilings.otherCents)} pour les autres activités) : la société relève du régime réel normal (liasse 2050), à renseigner dans ses régimes fiscaux (${source}).`,
    }
  }
  if (!other.open) {
    return {
      ceilings,
      status: 'closed-unless-sales',
      warning: `Le chiffre d'affaires des deux exercices précédents dépasse le seuil du régime simplifié d'imposition des activités autres que les ventes et l'hébergement (${eur(ceilings.otherCents)}) : si telle est l'activité principale de la société, elle relève du régime réel normal (liasse 2050). Kledg ne connaît pas l'activité principale (${source}).`,
    }
  }
  return { ceilings, status: 'open', warning: grace(sales, ceilings.salesCents) ?? grace(other, ceilings.otherCents) }
}

/**
 * Whether the turnover allows the micro regime (CGI art. 50-0, 1): the
 * ceilings are met the previous calendar year or the year before. `asOf` is
 * 31 December of the year. The turnover by category is given by the caller.
 */
export function microRegimeTurnoverCheck(input: { asOf: string; previousYear: MicroTurnover; yearBefore: MicroTurnover }): { applies: boolean | null; warning: string | null } {
  const result = microRegime(input)
  if (!result.applicable) return { applies: null, warning: null }
  if (result.applies) return { applies: true, warning: null }
  return {
    applies: false,
    warning:
      "Le chiffre d'affaires des deux années précédentes dépasse les seuils du régime micro-entreprise : le bénéfice relève d'un régime réel, à renseigner dans les régimes fiscaux de la société (CGI, art. 50-0, 1).",
  }
}
