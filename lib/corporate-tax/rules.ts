/**
 * The rules of the impôt sur les sociétés Kledg reads from @kledg/law
 * (docs/impot-societes.md), and the arithmetic around them. Usable on both
 * sides: client components reach it (the group simulation, the
 * remuneration simulator) through named imports of the package.
 *
 * - CGI art. 219, I: normal and reduced rates, the profit ceiling of the
 *   reduced rate "par période de douze mois" and the chiffre d'affaires
 *   ceiling, `corporateTax`.
 * - CGI art. 235 ter ZC: contribution sociale, its allowance and its
 *   exemption, `socialContribution`.
 * - CGI art. 209, I: the deficits a profit may absorb, `deficitCarryForward`.
 * - CGI art. 1668, 1, a and b: floor of the last acompte of a large
 *   company, `lastInstalmentMinimum`.
 * - CGI art. 145 and 216: parent-subsidiary regime from 5 % of the capital
 *   and quote-part de frais et charges, `parentSubsidiaryThresholds` and
 *   `dividendCostShare`.
 *
 * A day the law holds no rule for throws (French message): Kledg never
 * falls back on an old figure.
 *
 * Amounts in cents; rates in basis points (2 500 = 25 %); stakes in basis
 * points of a percent (500 = 5 %), as lib/group reads them.
 */

import * as Cgi_1657 from '@kledg/law/Cgi_1657'
import { cents as centsOf, date, money, textInForce, CatalaError, cents, decimal, integer, percentOf, type Versioned } from '@kledg/law/valeurs'
import * as Cgi_1724 from '@kledg/law/Cgi_1724'
import * as Cgi_145 from '@kledg/law/Cgi_145'
import * as Cgi_1649_undecies from '@kledg/law/Cgi_1649_undecies'
import * as Cgi_1668 from '@kledg/law/Cgi_1668'
import * as Cgi_209 from '@kledg/law/Cgi_209'
import * as Cgi_216 from '@kledg/law/Cgi_216'
import * as Cgi_219 from '@kledg/law/Cgi_219'
import * as Cgi_220_quinquies from '@kledg/law/Cgi_220_quinquies'
import * as Cgi_235_ter_zc from '@kledg/law/Cgi_235_ter_zc'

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
 * A tax base rounded to the euro, 0,50 € counting for one, a negative
 * amount like its absolute value (CGI art. 1649 undecies, `taxBaseRounding`;
 * the forms are filled in whole euros). `asOf`: the closing day.
 */
export function roundToEuro(amountCents: number, asOf: string): number {
  inForce(Cgi_1649_undecies, 'l’arrondi des bases d’imposition (CGI, art. 1649 undecies)', asOf)
  return cents(Cgi_1649_undecies.arrondiDeLaBase({ dateAppreciationIn: date(asOf), montantIn: money(amountCents) }).montantArrondi)
}

/**
 * An amount of tax (IS, contribution, credit or reduction) rounded to the
 * euro, 0,50 € counting for one (CGI art. 1657, 1, fourth paragraph,
 * `Cgi_1657.arrondiCotisation`). Before the versions of art. 1657 @kledg/law holds
 * (2023), the same rounding of art. 1724, "toutes sommes à recevoir"
 * (`Cgi_1724.arrondiEuro`, from 31 March 2002). `asOf`: the closing day.
 */
export function roundTaxToEuro(cents: number, asOf: string): number {
  if (textInForce(Cgi_1657, asOf)) return centsOf(Cgi_1657.arrondiCotisation({ dateAppreciationIn: date(asOf), montantIn: money(cents, 'amountCents') }).montantArrondi)
  return inForce(Cgi_1724, 'l’arrondi des impositions à l’euro (CGI, art. 1657 et 1724)', asOf, () => centsOf(Cgi_1724.arrondiEuro({ dateAppreciationIn: date(asOf), montantIn: money(cents, 'amountCents') }).montantArrondi))
}

/** A rate in basis points applied to an amount, rounded to the cent. */
export function applyRate(cents: number, rateBp: number): number {
  return mulDivRound(cents, rateBp, 10_000)
}

/** @kledg/law holds no rule for the day: the message says which (French). The server turns it into a ValidationError. */
/**
 * The millésime of the liasse fiscale (2065-SD, 2033-SD, 2050-LIASSE) of an
 * exercice closed on `closingDate`: N for the exercices closed from 31
 * December N-1 to 30 December N. The forms of a millésime are those of the
 * returns filed that year: cadres F and I of the 2065-SD 2026 serve "les
 * exercices clos à compter du 31 décembre 2025", and the 2033-SD and 2050
 * 2026 follow the accounts of règlement ANC n° 2022-06 (exercices opened
 * from 1 January 2025), which the 2025 tables, with the comptes 791 to 797,
 * predate. The millésime is an input of the form rules of @kledg/law.
 */
export function liasseMillesimeOf(closingDate: string): number {
  const year = Number(closingDate.slice(0, 4))
  return closingDate.slice(5, 10) === '12-31' ? year + 1 : year
}

export class LawNotHeldError extends Error {
  constructor(what: string, asOf: string) {
    super(`Kledg ne connaît pas ${what} en vigueur le ${asOf} : @kledg/law n’en tient pas de version à cette date.`)
    this.name = 'LawNotHeldError'
  }
}

/** An input outside what the text covers, said before the rule asserts it (French message). The server turns it into a ValidationError. */
export class LawInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LawInputError'
  }
}

/** The answer of a rule of @kledg/law, or LawNotHeldError when it holds none for the day (a rule that fails before its first version counts as none). */
export function held<T extends { applicable: boolean }>(rule: T | (() => T), what: string, asOf: string): Extract<T, { applicable: true }> {
  let answer: T
  try {
    answer = typeof rule === 'function' ? (rule as () => T)() : rule
  } catch (error) {
    if (error instanceof Error && error.name.startsWith('Catala')) throw new LawNotHeldError(what, asOf)
    throw error
  }
  if (!answer.applicable) throw new LawNotHeldError(what, asOf)
  return answer as Extract<T, { applicable: true }>
}

/**
 * The text of `module` in force on `asOf`, or LawNotHeldError when it holds
 * none for the day. With `compute`, runs it after the check, a rule that
 * fails (CatalaError) counting as none, and returns its answer.
 */
export function inForce<Tag extends string>(module: Versioned<Tag>, what: string, asOf: string): void
export function inForce<Tag extends string, T>(module: Versioned<Tag>, what: string, asOf: string, compute: () => T): T
export function inForce<Tag extends string, T>(module: Versioned<Tag>, what: string, asOf: string, compute?: () => T): T | void {
  if (textInForce(module, asOf) === null) throw new LawNotHeldError(what, asOf)
  if (!compute) return
  try {
    return compute()
  } catch (error) {
    if (error instanceof CatalaError) throw new LawNotHeldError(what, asOf)
    throw error
  }
}

/** The length of a fiscal year as the Catala reads it (Cgi_219.DureeExercice): whole months, else days. */
export function dureeOf(duration: FiscalYearDuration): Cgi_219.DureeExercice {
  return duration.months !== null ? Cgi_219.DureeExercice.MoisEntiers(positiveCount(duration.months, 'months')) : Cgi_219.DureeExercice.Jours(positiveCount(duration.days, 'days'))
}

function positiveCount(n: number, name: string) {
  if (!Number.isSafeInteger(n) || n <= 0) throw new RangeError(`${name} must be a positive whole number, got ${n}`)
  return integer(n)
}

/**
 * The input of Cgi_219.impotSurLesSocietes that reads the rates and ceilings of art. 219, I in force on `asOf`: no
 * profit, twelve months, the capital conditions met (tauxNormal, tauxReduit, plafondBeneficeDouzeMois...).
 */
export const corporateTaxRatesQuery = (asOf: string): Cgi_219.ImpotSurLesSocietesIn => ({
  dateAppreciationIn: date(asOf),
  beneficeImposableIn: money(0),
  chiffreAffairesIn: money(0),
  dureeExerciceIn: Cgi_219.DureeExercice.MoisEntiers(integer(12)),
  capitalEntierementLibereIn: true,
  detentionPersonnesPhysiquesIn: true,
})

/** A percent of @kledg/law in basis points (25 gives 2 500). */
const bpOf = (percent: number) => Math.round(percent * 100)

/** Normal and reduced rates of art. 219, I on `asOf`, in basis points (`corporateTaxRates`). */
export function corporateTaxRates(asOf: string): { normalBp: number; reducedBp: number } {
  inForce(Cgi_219, 'les taux de l’impôt sur les sociétés (CGI, art. 219)', asOf)
  const rule = Cgi_219.impotSurLesSocietes(corporateTaxRatesQuery(asOf))
  return { normalBp: bpOf(percentOf(rule.tauxNormal)), reducedBp: bpOf(percentOf(rule.tauxReduit)) }
}

/** Share of the capital natural persons must hold for the reduced rate of art. 219, I, b on `asOf`, in percent (`corporateTaxRates`). */
export function reducedRateNaturalPersonsShare(asOf: string): number {
  inForce(Cgi_219, 'la part du capital à détenir par des personnes physiques pour le taux réduit (CGI, art. 219, I, b)', asOf)
  return percentOf(
    Cgi_219.detentionCapital({ dateAppreciationIn: date(asOf), capitalSouscritNonAppeleIn: money(0), capitalAppeleNonVerseIn: money(0), partPersonnesPhysiquesIn: decimal(0), societesIn: [], partCapitalRisqueSansDependanceIn: decimal(0) }).partMinimalePersonnesPhysiques,
  )
}

/** Profit taxed at the reduced rate for a fiscal year of `duration` (42 500 € per twelve months, art. 219, I, b), rounded to the euro. */
export function reducedRateCeiling(asOf: string, duration: FiscalYearDuration = { months: 12, days: 365 }): number {
  inForce(Cgi_219, 'le plafond du taux réduit de l’impôt sur les sociétés (CGI, art. 219, I, b)', asOf)
  const rule = Cgi_219.impotSurLesSocietes({ dateAppreciationIn: date(asOf), beneficeImposableIn: money(0), chiffreAffairesIn: money(0), dureeExerciceIn: dureeOf(duration), capitalEntierementLibereIn: true, detentionPersonnesPhysiquesIn: true })
  return roundToEuro(cents(rule.plafondTauxReduit), asOf)
}

/** Whether the chiffre d'affaires of the year, brought to twelve months, allows the reduced rate (art. 219, I, b). */
export function reducedRateTurnover(asOf: string, turnoverCents: number, duration: FiscalYearDuration): { turnoverOk: boolean; turnoverAnnualCents: number } {
  inForce(Cgi_219, 'les conditions du taux réduit de l’impôt sur les sociétés (CGI, art. 219, I, b)', asOf)
  const rule = Cgi_219.impotSurLesSocietes({ dateAppreciationIn: date(asOf), beneficeImposableIn: money(0), chiffreAffairesIn: money(Math.max(turnoverCents, 0)), dureeExerciceIn: dureeOf(duration), capitalEntierementLibereIn: true, detentionPersonnesPhysiquesIn: true })
  return { turnoverOk: rule.tauxReduitApplicable, turnoverAnnualCents: cents(rule.chiffreAffairesDouzeMois) }
}

/**
 * Deficits a profit may absorb (CGI art. 209, I, third and fourth
 * paragraphs, `deficitCarryForward`): the whole profit up to 1 000 000 €,
 * plus 50 % of the profit above. The 1 000 000 € are raised by
 * `waiversCents`, the debt waivers granted to the company in a conciliation
 * agreement (C. com. art. L. 611-8) or an insolvency procedure opened in its
 * name. Not prorated for a short or long exercice.
 */
export function deficitCap(asOf: string, profitCents: number, waiversCents = 0): number {
  if (profitCents <= 0) return 0
  inForce(Cgi_209, 'la limite d’imputation des déficits (CGI, art. 209, I)', asOf)
  const rule = Cgi_209.imputationDeficits({ dateAppreciationIn: date(asOf), resultatFiscalIn: money(profitCents), deficitsAnterieursIn: money(0), abandonsProcedureIn: money(Math.max(waiversCents, 0)), abandonsArticle39In: money(0) })
  return Math.min(cents(rule.plafond), profitCents)
}

/**
 * Floor of the last acompte of a large company (CGI art. 1668, 1, a and b,
 * `lastInstalmentMinimum`): 95 % or 98 % of the IS estimated for the
 * exercice less the acomptes already paid; 0 below 250 000 000 € of
 * chiffre d'affaires brought to twelve months.
 */
export function lastAcompteFloor(asOf: string, turnoverTwelveMonthsCents: number, estimatedTaxCents: number, paidCents: number): { percent: 0 | 95 | 98; minimumCents: number } {
  inForce(Cgi_1668, 'le dernier acompte des grandes entreprises (CGI, art. 1668, 1)', asOf)
  const rule = Cgi_1668.dernierAcompte({ dateAppreciationIn: date(asOf), chiffreAffairesDouzeMoisIn: money(turnoverTwelveMonthsCents), impotEstimeIn: money(Math.max(estimatedTaxCents, 0)), acomptesVersesIn: money(paidCents) })
  // The share of the estimated IS of art. 1668, 1, a and b, as the rule gives it (0 below 250 M€).
  return { percent: Math.round(percentOf(rule.fraction)) as 0 | 95 | 98, minimumCents: Math.max(cents(rule.montantMinimal), 0) }
}

/**
 * IS of art. 219, I on a taxable profit (`corporateTax`): the profit rounded
 * to the euro, split between the reduced rate (up to 42 500 € per twelve
 * months of `duration`, when the chiffre d'affaires brought to twelve months
 * and the capital conditions open it) and the normal rate, each tax rounded
 * to the euro. An unanswered capital condition counts as not met.
 */
export function corporateTaxOf(
  asOf: string,
  input: { profitCents: number; turnoverCents: number; duration: FiscalYearDuration; capitalPaidUp: boolean | null; naturalPersons75: boolean | null },
): { reducedRateApplies: boolean; ceilingCents: number; reducedBaseCents: number; normalBaseCents: number; reducedTaxCents: number; normalTaxCents: number; taxCents: number } {
  inForce(Cgi_219, 'l’impôt sur les sociétés (CGI, art. 219)', asOf)
  const rule = Cgi_219.impotSurLesSocietes({
    dateAppreciationIn: date(asOf),
    beneficeImposableIn: money(Math.max(input.profitCents, 0)),
    chiffreAffairesIn: money(Math.max(input.turnoverCents, 0)),
    dureeExerciceIn: dureeOf(input.duration),
    capitalEntierementLibereIn: input.capitalPaidUp === true,
    detentionPersonnesPhysiquesIn: input.naturalPersons75 === true,
  })
  return {
    reducedRateApplies: rule.tauxReduitApplicable,
    ceilingCents: cents(rule.plafondTauxReduit),
    reducedBaseCents: cents(rule.baseTauxReduit),
    normalBaseCents: cents(rule.baseTauxNormal),
    reducedTaxCents: cents(rule.impotTauxReduit),
    normalTaxCents: cents(rule.impotTauxNormal),
    taxCents: cents(rule.impot),
  }
}

/**
 * IS of an exercice that had the reduced rate or not, as filed (the
 * exercice before of a carry-back, the reference of the acomptes): the
 * reduced rate is asked as the exercice had it, the chiffre d'affaires and
 * the capital set to the values that open or close it, as CGI ann. III
 * art. 359 does in @kledg/law (`corporateTax`).
 */
export function corporateTaxAsFiled(asOf: string, profitCents: number, reducedRate: boolean, duration: FiscalYearDuration) {
  return corporateTaxOf(asOf, { profitCents, turnoverCents: 0, duration, capitalPaidUp: reducedRate, naturalPersons75: reducedRate })
}

/**
 * IS at the rates of art. 219, I with the reduced rate up to a ceiling the
 * caller gives: the remuneration simulator, whose ceiling is an input of
 * the scenario the user may change (@kledg/law Cgi_219.impotAuPlafond: the
 * profit rounded to the euro, each tax rounded by art. 1657). A loss counts
 * as no profit.
 */
export function taxAtRates(asOf: string, profitCents: number, reducedRate: boolean, ceilingCents: number): { reducedBaseCents: number; normalBaseCents: number; reducedTaxCents: number; normalTaxCents: number; taxCents: number } {
  const rule = inForce(Cgi_219, 'l’impôt sur les sociétés (CGI, art. 219)', asOf, () =>
    Cgi_219.impotAuPlafond({ dateAppreciationIn: date(asOf), beneficeImposableIn: money(Math.max(profitCents, 0)), tauxReduitApplicableIn: reducedRate, plafondTauxReduitIn: money(Math.max(ceilingCents, 0)) }),
  )
  return { reducedBaseCents: cents(rule.baseTauxReduit), normalBaseCents: cents(rule.baseTauxNormal), reducedTaxCents: cents(rule.impotTauxReduit), normalTaxCents: cents(rule.impotTauxNormal), taxCents: cents(rule.impot) }
}

/**
 * Contribution sociale of CGI art. 235 ter ZC (`socialContribution`): 3,3 %
 * of the IS above 763 000 € per twelve months, rounded to the euro; exempt
 * under 7 630 000 € of chiffre d'affaires brought to twelve months when the
 * capital conditions of art. 219, I, b are met (an unanswered one counts as
 * not met).
 */
export function socialContributionOf(
  asOf: string,
  input: { taxCents: number; turnoverCents: number; duration: FiscalYearDuration; capitalPaidUp: boolean | null; naturalPersons75: boolean | null },
): { exempt: boolean; allowanceCents: number; baseCents: number; cents: number } {
  const rule = inForce(Cgi_235_ter_zc, 'la contribution sociale sur l’impôt sur les sociétés (CGI, art. 235 ter ZC)', asOf, () =>
    Cgi_235_ter_zc.contributionSociale({
      dateAppreciationIn: date(asOf),
      impotSurLesSocietesIn: money(Math.max(input.taxCents, 0)),
      chiffreAffairesIn: money(Math.max(input.turnoverCents, 0)),
      dureeExerciceIn: dureeOf(input.duration),
      capitalEntierementLibereIn: input.capitalPaidUp === true,
      detentionPersonnesPhysiquesIn: input.naturalPersons75 === true,
    }),
  )
  return { exempt: rule.exoneree, allowanceCents: cents(rule.abattement), baseCents: cents(rule.base), cents: cents(rule.contribution) }
}

/** Whether a stake reaches the threshold of the parent-subsidiary regime (5 % of the capital, CGI art. 145, 1, b, `parentSubsidiaryThresholds`). */
export function parentSubsidiaryStakeMet(asOf: string, stakeBp: number): boolean {
  return stakeBp >= parentSubsidiaryThresholdBp(asOf)
}

/** Quote-part de frais et charges on the dividends of the parent-subsidiary regime (CGI art. 216, I, `dividendCostShare`): 5 % outside a tax group. */
export function parentQuotePart(asOf: string, dividendsCents: number): number {
  if (dividendsCents < 0) throw new RangeError(`dividendsCents must not be negative, got ${dividendsCents}`)
  inForce(Cgi_216, 'la quote-part de frais et charges (CGI, art. 216)', asOf)
  return cents(costShare216(asOf, dividendsCents).quotePart)
}

/** Part of a deficit carried back on the option of the exercice closed on `asOf` (CGI art. 220 quinquies, `carryBack`), within the 1 000 000 € limit; null when @kledg/law holds no rule for that day. */
export function carriedBackOf(asOf: string, deficitCents: number, requestedCents: number): number | null {
  if (textInForce(Cgi_220_quinquies, asOf) === null) return null
  const rule = Cgi_220_quinquies.reportEnArriere({
    dateAppreciationIn: date(asOf),
    deficitIn: money(deficitCents),
    montantOptionIn: money(requestedCents),
    beneficePrecedentIn: money(deficitCents),
    beneficeDistribueIn: money(0),
    beneficeExcluIn: money(0),
    beneficeImpotPayeParCreditsIn: money(0),
    optionExclueIn: false,
  })
  return Math.min(cents(rule.deficitReporteEnArriere), deficitCents)
}

/** The legal cap of the carry-back of art. 220 quinquies, I in force on `asOf` (1 000 000 €), from `carryBackCap`. */
export function carryBackCap(asOf: string): number {
  inForce(Cgi_220_quinquies, 'le report en arrière des déficits (CGI, art. 220 quinquies)', asOf)
  return cents(Cgi_220_quinquies.parametresReportEnArriere({ dateAppreciationIn: date(asOf) }).montantMaximal)
}

const INSTALMENT_THRESHOLDS = 'les seuils des acomptes d’impôt sur les sociétés (CGI, art. 1668, 1)'

/**
 * Chiffre d'affaires, brought to twelve months, from which the last acompte
 * of a large company has a floor on `asOf` (CGI art. 1668, 1, a; 250 M€),
 * from `corporateTaxInstalmentThresholds`, in cents.
 */
export function largeCompanyTurnoverCents(asOf: string): number {
  inForce(Cgi_1668, INSTALMENT_THRESHOLDS, asOf)
  return cents(Cgi_1668.dernierAcompte({ dateAppreciationIn: date(asOf), chiffreAffairesDouzeMoisIn: money(0), impotEstimeIn: money(0), acomptesVersesIn: money(0) }).seuilA)
}

/** Share of the capital from which the parent-subsidiary regime is open on `asOf` (CGI art. 145, 1, b; 5 %), in basis points, from `parentSubsidiaryThresholds`. */
export function parentSubsidiaryThresholdBp(asOf: string): number {
  return bpOf(percentOf(parentSubsidiaryFigures(asOf).seuilCapital))
}

/** Rate of the quote-part de frais et charges (CGI art. 216, I, `dividendCostShareRates`) as a fraction: 0.05, or within a tax group between members for more than one exercice (0.01 from 2016). */
export function parentQuotePartRate(asOf: string, inTaxGroup = false): number {
  inForce(Cgi_216, 'la quote-part de frais et charges (CGI, art. 216)', asOf)
  const rates = costShare216(asOf, 0)
  return percentOf(inTaxGroup ? rates.tauxReduit : rates.tauxNormal) / 100
}

/** Rate of the contribution sociale (CGI art. 235 ter ZC; 3,3 %) on `asOf`, in basis points, from `socialContributionRates`. */
export function socialContributionRateBp(asOf: string): number {
  inForce(Cgi_235_ter_zc, 'la contribution sociale sur l’impôt sur les sociétés (CGI, art. 235 ter ZC)', asOf)
  return bpOf(percentOf(Cgi_235_ter_zc.parametresContributionSociale({ dateAppreciationIn: date(asOf) }).taux))
}

const deficitLimits = (asOf: string) => {
  inForce(Cgi_209, 'la limite d’imputation des déficits (CGI, art. 209, I)', asOf)
  return Cgi_209.parametresImputationDeficits({ dateAppreciationIn: date(asOf) })
}

/** Profit up to which the deficits are imputed in full on `asOf` (CGI art. 209, I; 1 000 000 €), in cents, from `deficitCarryForwardLimits`. */
export function deficitWholeImputationCents(asOf: string): number {
  return cents(deficitLimits(asOf).montantFixe)
}

/** Share of the profit above `deficitWholeImputationCents` the deficits may also absorb on `asOf` (CGI art. 209, I; 50 %), in basis points, from `deficitCarryForwardLimits`. */
export function deficitShareAboveBp(asOf: string): number {
  return bpOf(percentOf(deficitLimits(asOf).fractionExcedent))
}

/**
 * Shares of the capital and of the voting rights from which a holding company controlled by non-profit bodies
 * meets the threshold of the parent-subsidiary regime on `asOf` (CGI art. 145, 1, b; 2,5 % and 5 %), in basis
 * points, from `parentSubsidiaryThresholds`; null when the version of the day has no such threshold.
 */
export function parentSubsidiaryNonProfitThresholds(asOf: string): { capitalBp: number; votingBp: number } | null {
  const rule = parentSubsidiaryFigures(asOf)
  const capital = percentOf(rule.seuilCapital)
  const derogatory = percentOf(rule.seuilCapitalDerogatoire)
  if (derogatory <= 0 || derogatory >= capital) return null
  return { capitalBp: bpOf(derogatory), votingBp: bpOf(percentOf(rule.seuilDroitsDeVoteDerogatoire)) }
}

/** Chiffre d'affaires under which a non-profit body of art. 206, 1 bis pays no acompte on `asOf` (CGI art. 1668, 1; 84 000 €), in cents, from `corporateTaxInstalmentThresholds`. */
export function nonProfitAcompteTurnoverCents(asOf: string): number {
  inForce(Cgi_1668, INSTALMENT_THRESHOLDS, asOf)
  return cents(
    Cgi_1668.dispenseAcomptes({ dateAppreciationIn: date(asOf), premierExerciceIn: false, organismeSansButLucratifIn: false, chiffreAffairesDernierExerciceIn: money(0), tauxArticle219BisIn: false, acomptesCouvrentLImpotIn: false }).seuilOrganismes,
  )
}

/** Thresholds of the parent-subsidiary regime (CGI art. 145, 1, b) on `asOf`. */
function parentSubsidiaryFigures(asOf: string) {
  inForce(Cgi_145, 'le seuil du régime des sociétés mères (CGI, art. 145)', asOf)
  return Cgi_145.parametresRegimeSocietesMeres({ dateAppreciationIn: date(asOf) })
}

/** Quote-part of art. 216, I on dividends outside a tax group. */
function costShare216(asOf: string, dividendsCents: number) {
  return Cgi_216.quotePartFraisEtCharges({ dateAppreciationIn: date(asOf), produitsDesParticipationsIn: money(dividendsCents), societesDuMemeGroupeIn: false, membresDepuisPlusDUnExerciceIn: false, filialeEuropeenneEligibleIn: false })
}
