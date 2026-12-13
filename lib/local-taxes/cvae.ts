/**
 * Cotisation sur la valeur ajoutée des entreprises (CVAE) of a calendar
 * year, from the turnover and the value added of the fiscal years closed in
 * that year, laid out as the forms 1329-DEF (liquidation) and 1329-AC
 * (instalments) lay it out. Pure: no database, amounts in integer cents.
 * Server side only: the rules come from @kledg/law (the Catala modules of
 * the articles), never from constants kept here.
 *
 * - Liability (CGI art. 1586 ter): turnover above 152 500 €; abolished from
 *   2030 (loi n° 2025-127 du 14 février 2025, art. 62). `cvaeLiability`.
 * - Rate and dégrèvement (art. 1586 quater): nil under 500 000 € of
 *   turnover, then a progressive rate by band rounded to the hundredth of a
 *   percent, the maximum above 50 000 000 € (0,28 % in 2024, 2026 and 2027,
 *   0,19 % in 2025 and 2028, 0,09 % in 2029); dégrèvement under 2 000 000 €
 *   of turnover (188 €, 125 € or 63 €). `cvaeRate`.
 * - Value added (art. 1586 sexies, I, 7): at most 80 % of the turnover of
 *   the same period up to 7 600 000 €, 85 % above; a negative value added
 *   is kept as it is. `cvaeValueAddedCap`.
 * - Franchise (art. 1586 septies, since 2024): no CVAE when its annual
 *   amount does not exceed 63 €. Until 2023 the article held a cotisation
 *   minimum instead, which @kledg/law does not hold: Kledg says so.
 * - Taxe additionnelle (art. 1600, III, taxe pour frais de chambres de
 *   commerce et d'industrie): a fraction of the CVAE due, paid with each
 *   instalment and with the liquidation. Rates below.
 * - Contribution complémentaire of 2025 (loi n° 2025-127, art. 62, not
 *   codified): 47,4 % of the CVAE of 2025; neither the taxe additionnelle
 *   nor the plafonnement apply to it (notice of the 1329-DEF 2025).
 * - Instalments (art. 1679 septies): two of 50 % of the CVAE computed on
 *   the last value added declared, when the CVAE of the year before exceeds
 *   1 500 €. `cvaeInstalments`. No payment for an instalment of 750 € at
 *   most (form 1329-AC-SD 2026, line 19).
 * - Rounding: the forms take whole euros, "les bases imposables et le
 *   montant de l'impôt sont arrondis à l'euro le plus proche", 0,50 counting
 *   for 1 (notices of the 1329-AC and 1329-DEF). The tests compare every
 *   box with `cvaeLiquidation1329Def` (millésime 2025) and
 *   `cvaeInstalment1329Ac` (millésime 2026) of @kledg/law.
 * - Plafonnement of the CET (art. 1647 B sexies). `cetCap`.
 *
 * Not covered: groups (consolidated turnover, art. 1586 quater, I bis), the
 * exemptions and the additional reduction (boxes G and H), financial
 * companies (box D0), the single instalment of the contribution
 * complémentaire paid on 15 September 2025.
 */

import { cetCap, cvaeInstalments, cvaeLiability, cvaeRate, cvaeValueAddedCap } from '@kledg/law'
import { CVAE_LAST_YEAR } from '@/lib/deadlines/engine'

export { CVAE_LAST_YEAR }

/** Nil rate under this turnover (CGI art. 1586 quater, I, a): the page's hint and the calendar setting. */
export const CVAE_PAYMENT_THRESHOLD_CENTS = 50_000_000
/** Declaration 1330-CVAE above this turnover (CGI art. 1586 ter, I), checked against `cvaeLiability` in the tests. */
export const CVAE_DECLARATION_THRESHOLD_CENTS = 15_250_000
/** Franchise of CGI art. 1586 septies, in force from 2024 (LEGIARTI000048846991). */
const CVAE_FRANCHISE_CENTS = 6_300
const CVAE_FRANCHISE_FIRST_YEAR = 2024
/** No payment for an instalment of 750 € at most (form 1329-AC-SD 2026, line 19). */
const CVAE_INSTALMENT_DISPENSE_CENTS = 75_000

/**
 * Taxe additionnelle à la CVAE (CGI art. 1600, III, 1), in hundredths of a
 * percent of the CVAE due: 13,84 % for 2025, 9,23 % for 2026 and 2027,
 * 13,84 % for 2028, 27,68 % for 2029 (BOI-IF-AUT-10 §380; versions
 * LEGIARTI000053562172, LEGIARTI000049534935, LEGIARTI000051242816 and
 * LEGIARTI000051249045 of the article; forms 1329-DEF 2025, line 15, and
 * 1329-AC-SD 2026, line 15). 2024: the level "appliqué en 2024" that the
 * loi n° 2025-127 kept for 2026 and 2027 (BOI-IF-AUT-10 §380, remark).
 * Earlier years are not held: null.
 */
const ADDITIONAL_TAX_HUNDREDTHS: Readonly<Record<number, number>> = { 2024: 923, 2025: 1384, 2026: 923, 2027: 923, 2028: 1384, 2029: 2768 }

/** Contribution complémentaire of 2025: 47,4 % of the CVAE (loi n° 2025-127, art. 62; form 1329-DEF 2025, line 20). */
const COMPLEMENTARY_YEAR = 2025
const COMPLEMENTARY_PER_MILLE = 474

export type CvaeYearStatus = 'in-force' | 'abolished' | 'not-covered'

/**
 * In force for the years @kledg/law holds both the liability (art. 1586
 * ter) and the cap of the value added (art. 1586 sexies): 2014 to 2029.
 * Abolished from 2030; earlier years are not covered.
 */
export function cvaeYearStatus(year: number): CvaeYearStatus {
  if (year > CVAE_LAST_YEAR) return 'abolished'
  const held = cvaeLiability({ year, turnoverCents: 0 }).applicable && cvaeValueAddedCap({ year, turnoverCents: 0, valueAddedCents: 0 }).applicable
  return held ? 'in-force' : 'not-covered'
}

/** A rate as a French percentage, with the decimals it needs: "0,08 %", "0,375 %", "9,23 %". */
function percentLabel(percent: number): string {
  const text = percent.toFixed(3).replace(/0$/, '')
  return `${text.replace('.', ',')} %`
}

/** The maximum rate of a year as a French percentage ("0,28 %"), null outside the years in force. */
export function cvaeMaxRateLabel(year: number): string | null {
  if (cvaeYearStatus(year) !== 'in-force') return null
  // Any turnover above 50 000 000 € gives the maximum rate (art. 1586 quater, I, e).
  const rate = cvaeRate({ year, turnoverCents: 100_000_000_000 })
  return rate.applicable ? percentLabel(rate.ratePercent) : null
}

/** The rate of the taxe additionnelle of a year as a French percentage, null when Kledg does not hold it. */
export function cvaeAdditionalTaxRateLabel(year: number): string | null {
  const hundredths = ADDITIONAL_TAX_HUNDREDTHS[year]
  return hundredths === undefined ? null : percentLabel(hundredths / 100)
}

const ZERO = BigInt(0)
const big = (n: number) => BigInt(Math.round(n))

/** a / b rounded half away from zero, on BigInts (b positive). */
function divRound(a: bigint, b: bigint): bigint {
  const q = ((a < ZERO ? -a : a) * BigInt(2) + b) / (BigInt(2) * b)
  return a < ZERO ? -q : q
}

/** An amount in cents rounded to the nearest euro, 0,50 counting for 1 (still in cents). */
export function roundToEuro(cents: number): number {
  return Number(divRound(big(cents), BigInt(100))) * 100
}

/**
 * `cents` x numerator / denominator, to the cent then to the euro, as the
 * forms compute a box from another (the Catala rules of the forms round a
 * product to the cent before rounding it to the euro).
 */
function shareToEuro(cents: number, numerator: number, denominator: number): number {
  return roundToEuro(Number(divRound(big(cents) * big(numerator), big(denominator))))
}

interface Base {
  /** Box B, in percent. */
  ratePercent: number
  /** Dégrèvement of art. 1586 quater, II for this turnover (0 from 2 000 000 €). */
  reliefCents: number
  /** Box C: value added produced, to the euro. */
  producedCents: number
  /** Box D: cap of the value added, to the euro. */
  capCents: number
  capped: boolean
  /** Value added kept: the smaller of C and D. */
  keptCents: number
  /** Box E: gross CVAE, to the euro. */
  grossCents: number
}

/** Boxes B to E, shared by the liquidation and the instalments; null when the law holds no rule for the year. */
function baseOf(year: number, turnoverCents: number, turnoverAnnualCents: number, valueAddedCents: number): Base | null {
  const rate = cvaeRate({ year, turnoverCents: roundToEuro(turnoverAnnualCents) })
  const producedCents = roundToEuro(valueAddedCents)
  const cap = cvaeValueAddedCap({ year, turnoverCents: Math.max(roundToEuro(turnoverCents), 0), valueAddedCents: producedCents })
  if (!rate.applicable || !cap.applicable) return null
  const capCents = roundToEuro(cap.capCents)
  const capped = producedCents > capCents
  const keptCents = capped ? capCents : producedCents
  // The rate has at most three decimals (0,375 % in 2023): thousandths of a percent.
  const grossCents = keptCents > 0 ? shareToEuro(keptCents, Math.round(rate.ratePercent * 1000), 100_000) : 0
  return { ratePercent: rate.ratePercent, reliefCents: rate.reliefCents, producedCents, capCents, capped, keptCents, grossCents }
}

export interface CvaeInput {
  year: number
  /** Turnover of the period (comptes 70), in cents: box A2, which the cap of the value added uses. */
  turnoverCents: number
  /** Turnover brought to twelve months: box A1, which sets the rate and the thresholds (art. 1586 quinquies, II). */
  turnoverAnnualCents: number
  /** Value added of the period after the manual adjustments, before the cap. */
  valueAddedCents: number
}

export interface CvaeComputation {
  year: number
  status: CvaeYearStatus
  /** 1330-CVAE due: turnover above 152 500 €. */
  declarationRequired: boolean
  /** Turnover above 500 000 €: a CVAE may be due. */
  taxable: boolean
  /** In cents, each rounded to the euro as boxes C and D; `cents` is the value added kept, negative when the value added is. */
  valueAdded: { beforeCapCents: number; capCents: number; capped: boolean; cents: number }
  /** Box B, in percent (0,08 for 0,08 %). */
  ratePercent: number
  rateLabel: string
  /** Box E. */
  grossCents: number
  degrevementCents: number
  /** Box I1: after the dégrèvement, zero under the franchise of 63 €. Whole euros. */
  cvaeCents: number
  franchise: boolean
  /** A year before 2024, when art. 1586 septies set a cotisation minimum Kledg does not apply. */
  minimumNotApplied: boolean
  /** 2025 only: 47,4 % of the CVAE (loi n° 2025-127, art. 62). */
  complementaryCents: number
  /** CVAE and contribution complémentaire, without the taxe additionnelle. */
  totalCents: number
  /** Taxe additionnelle of art. 1600, III on the CVAE due; null when Kledg does not hold the rate of the year. */
  additionalTaxCents: number | null
  /** "9,23 %", null when the rate is not held. */
  additionalTaxRateLabel: string | null
  /** What the 1329-DEF asks before the instalments paid: CVAE, taxe additionnelle and contribution complémentaire. */
  totalWithAdditionalTaxCents: number
}

export function computeCvae(input: CvaeInput): CvaeComputation {
  const status = cvaeYearStatus(input.year)
  const liability = status === 'in-force' ? cvaeLiability({ year: input.year, turnoverCents: input.turnoverAnnualCents }) : null
  const declarationRequired = liability?.applicable ? liability.liable : false
  const base = status === 'in-force' ? baseOf(input.year, input.turnoverCents, input.turnoverAnnualCents, input.valueAddedCents) : null
  const additionalTaxRateLabel = cvaeAdditionalTaxRateLabel(input.year)
  const nothing = { rateLabel: percentLabel(0), ratePercent: 0, grossCents: 0, degrevementCents: 0, cvaeCents: 0, franchise: false, minimumNotApplied: false, complementaryCents: 0, totalCents: 0, totalWithAdditionalTaxCents: 0 }
  if (!base) {
    const beforeCapCents = roundToEuro(input.valueAddedCents)
    return { year: input.year, status, declarationRequired, taxable: false, valueAdded: { beforeCapCents, capCents: 0, capped: false, cents: beforeCapCents }, ...nothing, additionalTaxCents: null, additionalTaxRateLabel: null }
  }
  const valueAdded = { beforeCapCents: base.producedCents, capCents: base.capCents, capped: base.capped, cents: base.keptCents }
  const taxable = declarationRequired && base.ratePercent > 0
  if (!taxable) {
    return { year: input.year, status, declarationRequired, taxable, valueAdded, ...nothing, additionalTaxCents: additionalTaxRateLabel === null ? null : 0, additionalTaxRateLabel }
  }
  // Box F: the dégrèvement never makes the CVAE negative.
  const degrevementCents = Math.min(base.grossCents, base.reliefCents)
  const net = base.grossCents - degrevementCents
  const franchise = input.year >= CVAE_FRANCHISE_FIRST_YEAR && net > 0 && net <= CVAE_FRANCHISE_CENTS
  const cvaeCents = franchise ? 0 : net
  const additionalHundredths = ADDITIONAL_TAX_HUNDREDTHS[input.year]
  const additionalTaxCents = additionalHundredths === undefined ? null : shareToEuro(cvaeCents, additionalHundredths, 10_000)
  const complementaryCents = input.year === COMPLEMENTARY_YEAR ? shareToEuro(cvaeCents, COMPLEMENTARY_PER_MILLE, 1000) : 0
  return {
    year: input.year,
    status,
    declarationRequired,
    taxable,
    valueAdded,
    ratePercent: base.ratePercent,
    rateLabel: percentLabel(base.ratePercent),
    grossCents: base.grossCents,
    degrevementCents,
    cvaeCents,
    franchise,
    minimumNotApplied: input.year < CVAE_FRANCHISE_FIRST_YEAR,
    complementaryCents,
    totalCents: cvaeCents + complementaryCents,
    additionalTaxCents,
    additionalTaxRateLabel,
    totalWithAdditionalTaxCents: cvaeCents + complementaryCents + (additionalTaxCents ?? 0),
  }
}

export interface CvaeAcomptes {
  /** Null when the CVAE of the year before is not known. */
  due: boolean | null
  /** Box L of the 1329-AC: each instalment of CVAE, to the euro; null when it cannot be computed. */
  eachCents: number | null
  /** Box M: taxe additionnelle on each instalment; null when the rate of the year is not held. */
  additionalTaxCents: number | null
  /** Box P: what each relevé asks, CVAE and taxe additionnelle. */
  totalCents: number | null
  /** Box P of 750 € at most: no payment (line 19 of the 1329-AC-SD). */
  dispensed: boolean
}

const NO_ACOMPTE = { eachCents: null, additionalTaxCents: null, totalCents: null, dispensed: false } as const

/**
 * The two instalments of `year` (1329-AC, art. 1679 septies): due when the
 * CVAE of the year before exceeds the threshold (1 500 € since 2021), each
 * 50 % of the CVAE computed with the scale of the year on the last value
 * added declared (`reference`, the figures of the year before), after the
 * dégrèvement, plus the taxe additionnelle; no payment when the total of a
 * relevé is 750 € at most. None after the abolition.
 */
export function cvaeAcomptes(year: number, previousCvaeCents: number | null, reference: Omit<CvaeInput, 'year'> | null): CvaeAcomptes {
  if (cvaeYearStatus(year) !== 'in-force') return { due: false, ...NO_ACOMPTE }
  if (previousCvaeCents === null) return { due: null, ...NO_ACOMPTE }
  const law = cvaeInstalments({ year, previousYearCvaeCents: previousCvaeCents, referenceCvaeCents: 0 })
  if (!law.applicable) return { due: null, ...NO_ACOMPTE }
  if (!law.due) return { due: false, ...NO_ACOMPTE }
  const base = reference ? baseOf(year, reference.turnoverCents, reference.turnoverAnnualCents, reference.valueAddedCents) : null
  if (!base) return { due: true, ...NO_ACOMPTE }
  // Box F: (E - dégrèvement) x 50 %, nothing when E does not exceed the dégrèvement.
  const eachCents = base.grossCents <= base.reliefCents ? 0 : shareToEuro(base.grossCents - base.reliefCents, 50, 100)
  const additionalHundredths = ADDITIONAL_TAX_HUNDREDTHS[year]
  const additionalTaxCents = additionalHundredths === undefined ? null : shareToEuro(eachCents, additionalHundredths, 10_000)
  const totalCents = eachCents + (additionalTaxCents ?? 0)
  return { due: true, eachCents, additionalTaxCents, totalCents, dispensed: totalCents <= CVAE_INSTALMENT_DISPENSE_CENTS }
}

/**
 * The rate of the plafonnement of the CET in thousandths of a percent of
 * the value added (CGI art. 1647 B sexies, I): 3 % until 2020, 2 % in 2021
 * and 2022, 1,625 % in 2023, 1,531 % in 2024, 2026 and 2027, 1,438 % in
 * 2025 and 2028, 1,344 % in 2029, 1,25 % from 2030 (CFE alone then). Null
 * before the first version @kledg/law holds (31 July 2011).
 */
export function plafonnementRate(year: number): number | null {
  const cap = cetCap({ year, valueAddedCents: 0, cfeCents: 0, cvaeCents: 0, minimumCfeCents: 0 })
  return cap.applicable ? Math.round(cap.ratePercent * 1000) : null
}

/**
 * An estimate of the dégrèvement of CFE the plafonnement could give (CGI
 * art. 1647 B sexies): the CFE and the CVAE above the rate of the value
 * added, taken on the CFE and never bringing it under the cotisation
 * minimum of art. 1647 D (IV of the article). The value added is the one
 * kept for the CVAE, brought to a full year by the caller (I of the
 * article); a negative one gives a ceiling of zero. Neither the taxe
 * additionnelle (II of the article) nor the contribution complémentaire of
 * 2025 count. Kledg does not know the cotisation minimum of the commune:
 * the caller passes it when it does, 0 otherwise, and the page says the
 * estimate ignores that floor. Null when the CFE or the value added is
 * unknown.
 */
export function plafonnementEstimate(
  year: number,
  cfeCents: number | null,
  cvaeCents: number,
  valueAddedCents: number | null,
  minimumCfeCents = 0,
): { rate: number; ceilingCents: number; excessCents: number } | null {
  if (cfeCents === null || valueAddedCents === null) return null
  const cap = cetCap({ year, valueAddedCents, cfeCents, cvaeCents, minimumCfeCents })
  if (!cap.applicable) return null
  return { rate: Math.round(cap.ratePercent * 1000), ceilingCents: cap.capCents, excessCents: cap.reliefCents }
}
