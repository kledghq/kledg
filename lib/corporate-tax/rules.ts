/**
 * Rates, thresholds and durations of the impôt sur les sociétés
 * (docs/impot-societes.md). Pure, no imports: usable on both sides.
 *
 * - CGI art. 219, I: normal rate 25 %; reduced rate 15 % on the first
 *   42 500 € of taxable profit "par période de douze mois", for a company
 *   whose chiffre d'affaires, "ramené s'il y a lieu à douze mois", does not
 *   exceed 10 000 000 € ("n'excédant pas"), whose capital is entièrement
 *   libéré and held for 75 % at least by natural persons (directly, or
 *   through companies meeting the same conditions). BOI-IS-LIQ-20-10.
 * - CGI art. 235 ter ZC: contribution sociale of 3,3 % on the IS minus an
 *   allowance of 763 000 € per twelve months; companies with a chiffre
 *   d'affaires under 7 630 000 € (twelve months) meeting the same capital
 *   conditions are exempt.
 * - CGI art. 209, I: earlier deficits are deducted within 1 000 000 €,
 *   plus 50 % of the profit above that amount (per exercice, not
 *   prorated). The 1 000 000 € are raised by the debt waivers granted to
 *   the company in a conciliation agreement (C. com. art. L. 611-8) or a
 *   sauvegarde, redressement or liquidation judiciaire (fourth paragraph).
 * - CGI art. 1668, 1, a and b: the last acompte of a company whose chiffre
 *   d'affaires, brought to twelve months, is of 250 000 000 € or more
 *   brings the acomptes to 95 % of the IS estimated for the exercice (98 %
 *   above 1 000 000 000 €).
 * - CGI art. 1668 D: the contribution sociale is paid in four versements
 *   anticipés of a quarter of 3,3 % of the IS of the exercice before, less
 *   the allowance.
 *
 * This module is reached by client components (the group simulation), so it
 * does not import @kledg/law: its constants are local and
 * __tests__/law-rules.test.ts compares each rule with the package.
 * - CGI art. 1668 and BOI-IS-DECLA-20-10 § 360: no acompte when the IS of
 *   the reference profit does not exceed 3 000 €.
 * - CGI art. 145 and 216: parent-subsidiary regime from 5 % of the capital,
 *   quote-part de frais et charges of 5 % of the dividends.
 *
 * Amounts in cents; rates in basis points (2 500 = 25 %); stakes in basis
 * points of a percent (500 = 5 %), as lib/group reads them.
 */

const NORMAL_RATE_BP = 2_500
const REDUCED_RATE_BP = 1_500
export const REDUCED_RATE_PROFIT_CEILING_CENTS = 4_250_000
export const REDUCED_RATE_TURNOVER_CEILING_CENTS = 1_000_000_000
export const SOCIAL_CONTRIBUTION_RATE_BP = 330
export const SOCIAL_CONTRIBUTION_ALLOWANCE_CENTS = 76_300_000
export const SOCIAL_CONTRIBUTION_TURNOVER_CENTS = 763_000_000
const DEFICIT_CAP_BASE_CENTS = 100_000_000
const DEFICIT_CAP_EXCESS_SHARE_BP = 5_000
export const ACOMPTE_EXEMPTION_CENTS = 300_000
/** Chiffre d'affaires from which the last acompte has a floor of 95 % of the estimated IS, and above which it is 98 % (CGI art. 1668, 1, a and b). */
export const LAST_ACOMPTE_TURNOVER_CENTS = 25_000_000_000
export const LAST_ACOMPTE_HIGH_TURNOVER_CENTS = 100_000_000_000
export const PARENT_SUBSIDIARY_MIN_STAKE_BP = 500
export const PARENT_QUOTE_PART_BP = 500

const DAY_MS = 86_400_000

/** Length of a fiscal year: whole calendar months when it runs from a 1st to a month end, and its days. */
export interface FiscalYearDuration {
  months: number | null
  days: number
}

const lastDayOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

export function durationOf(start: string, end: string): FiscalYearDuration {
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS) + 1
  const [sy, sm, sd] = start.split('-').map(Number)
  const [ey, em, ed] = end.split('-').map(Number)
  const whole = sd === 1 && ed === lastDayOfMonth(ey, em)
  return { months: whole ? (ey - sy) * 12 + (em - sm) + 1 : null, days }
}

/** a x b / c rounded half away from zero, exact for any amount of the Decimal(15, 2) columns. */
export function mulDivRound(a: number, b: number, c: number): number {
  const n = BigInt(a) * BigInt(b)
  const d = BigInt(c)
  const negative = n < BigInt(0) !== d < BigInt(0)
  const absN = n < BigInt(0) ? -n : n
  const absD = d < BigInt(0) ? -d : d
  const q = (absN * BigInt(2) + absD) / (absD * BigInt(2))
  return Number(negative ? -q : q)
}

/**
 * An amount "par période de douze mois" for a fiscal year of another
 * length, prorata temporis: by months when the year is made of whole
 * months, else by days over 365.
 */
export function prorate(cents: number, duration: FiscalYearDuration): number {
  if (duration.months !== null) return mulDivRound(cents, duration.months, 12)
  return mulDivRound(cents, duration.days, 365)
}

/** An amount of the year "ramené à douze mois" (chiffre d'affaires, profit of reference). */
export function annualize(cents: number, duration: FiscalYearDuration): number {
  if (duration.months !== null) return mulDivRound(cents, 12, duration.months)
  return mulDivRound(cents, 365, duration.days)
}

/** Rounded to the euro, 0,50 € and more counting for one (the forms are filled in whole euros). */
export function roundToEuro(cents: number): number {
  return mulDivRound(cents, 1, 100) * 100
}

/** A rate in basis points applied to an amount, rounded to the cent. */
export function applyRate(cents: number, rateBp: number): number {
  return mulDivRound(cents, rateBp, 10_000)
}

/**
 * Deficits a profit may absorb (CGI art. 209, I, third and fourth
 * paragraphs, https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048847486):
 * the whole profit up to 1 000 000 €, plus 50 % of the profit above. The
 * 1 000 000 € are raised by `waiversCents`, the debt waivers granted to the
 * company in a conciliation agreement (C. com. art. L. 611-8) or an
 * insolvency procedure opened in its name; "ce premier montant" is read as
 * the limit so raised. Not prorated for a short or long exercice (the
 * article sets a limit per exercice).
 */
export function deficitCap(profitCents: number, waiversCents = 0): number {
  if (profitCents <= 0) return 0
  const limit = DEFICIT_CAP_BASE_CENTS + Math.max(waiversCents, 0)
  if (profitCents <= limit) return profitCents
  return limit + mulDivRound(profitCents - limit, DEFICIT_CAP_EXCESS_SHARE_BP, 10_000)
}

/**
 * Floor of the last acompte of a large company (CGI art. 1668, 1, a and b):
 * 95 % of the IS estimated for the exercice when the chiffre d'affaires of
 * the last exercice closed, brought to twelve months, is between
 * 250 000 000 € and 1 000 000 000 €, 98 % above, less the acomptes already
 * paid; rounded to the euro. 0 below 250 000 000 €.
 */
export function lastAcompteFloor(turnoverTwelveMonthsCents: number, estimatedTaxCents: number, paidCents: number): { percent: 0 | 95 | 98; minimumCents: number } {
  const percent = turnoverTwelveMonthsCents > LAST_ACOMPTE_HIGH_TURNOVER_CENTS ? 98 : turnoverTwelveMonthsCents >= LAST_ACOMPTE_TURNOVER_CENTS ? 95 : 0
  if (percent === 0) return { percent, minimumCents: 0 }
  return { percent, minimumCents: Math.max(roundToEuro(mulDivRound(Math.max(estimatedTaxCents, 0), percent, 100) - paidCents), 0) }
}

/**
 * IS at the rates of art. 219, I on a taxable profit, with the reduced rate
 * up to `ceilingCents` when eligible. Each tax is rounded to the euro, 0,50 €
 * counting for one (CGI art. 1657, 1 bis; the 2065 and the relevé de solde
 * 2572 are filled in whole euros, #141).
 */
export function taxAtRates(profitCents: number, reducedRate: boolean, ceilingCents: number): { reducedBaseCents: number; normalBaseCents: number; reducedTaxCents: number; normalTaxCents: number; taxCents: number } {
  const profit = Math.max(profitCents, 0)
  const reducedBaseCents = reducedRate ? Math.min(profit, ceilingCents) : 0
  const normalBaseCents = profit - reducedBaseCents
  const reducedTaxCents = roundToEuro(applyRate(reducedBaseCents, REDUCED_RATE_BP))
  const normalTaxCents = roundToEuro(applyRate(normalBaseCents, NORMAL_RATE_BP))
  return { reducedBaseCents, normalBaseCents, reducedTaxCents, normalTaxCents, taxCents: reducedTaxCents + normalTaxCents }
}
