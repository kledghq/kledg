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
 *   minimum instead (250 €, 125 € then 63 €). `cvaeDue`.
 * - Exemptions and réduction supplémentaire (boxes G and H of both forms),
 *   entered by the user: the books do not hold them. Box D0 (financial
 *   companies and the like, notice of the 1329-DEF): no cap of the value
 *   added.
 * - Taxe additionnelle (art. 1600, III, taxe pour frais de chambres de
 *   commerce et d'industrie): a fraction of the CVAE due, paid with each
 *   instalment and with the liquidation, unless the company is exempt
 *   (box J0 of the 1329-DEF, M0 of the 1329-AC). `cvaeChamberTax` gives
 *   the rate; the base is box I1 (L on the relevé), as the forms take it.
 * - Contribution complémentaire of 2025 (loi n° 2025-127, art. 62, not
 *   codified): 47,4 % of the CVAE of 2025; neither the taxe additionnelle
 *   nor the plafonnement apply to it (notice of the 1329-DEF 2025). Read
 *   from box L1 of `cvaeLiquidation1329Def` (millésime 2025).
 * - The forms: for the years @kledg/law holds the 1329-DEF (2024 and 2025)
 *   the boxes B to E, I1, J1 and L1 are read from `cvaeLiquidation1329Def`,
 *   with its numbered lines 01 to 26 and box K0, and for the years it holds
 *   the relevé 1329-AC (2025 and 2026) the boxes L, M and P from
 *   `cvaeInstalment1329Ac`, with its lines 01 to 18 and box N0; the other
 *   years compose the rules of the articles above the way the forms lay
 *   them out. The 1330-CVAE-SD (2025 and 2026) is `cvaeReference1330`:
 *   boxes A3 and A2, whether it is due and whether the employees are to be
 *   split by establishment.
 * - Instalments (art. 1679 septies): two of 50 % of the CVAE computed on
 *   the last value added declared, when the CVAE of the year before exceeds
 *   1 500 €. `cvaeInstalments`. No payment for an instalment of 750 € at
 *   most: the rule is written on the forms 1329-AC-SD 2025 and 2026 (line
 *   19) and in no article; `cvaeInstalment1329Ac` applies it to those years,
 *   and Kledg says so for the other years. In 2025 a single instalment of
 *   the contribution complémentaire was due on 15 September (loi n°
 *   2025-127, art. 62, V, F): box O of the relevé of September.
 * - Rounding: the forms take whole euros, "les bases imposables et le
 *   montant de l'impôt sont arrondis à l'euro le plus proche", 0,50 counting
 *   for 1 (notices of the 1329-AC and 1329-DEF).
 * - Plafonnement of the CET (art. 1647 B sexies). `cetCap`.
 *
 * - Instalments paid (boxes I2, J2 and L2 of the 1329-DEF): the payments
 *   of the year Kledg finds (load-local-taxes.service.ts), split between
 *   the CVAE, the taxe additionnelle and the contribution complémentaire in
 *   the proportion of the relevés of the year (`splitCvaeInstalmentsPaid`):
 *   a relevé is paid as a whole, so a payment carries each part in that
 *   proportion (notice of the 1329-DEF: "acomptes versés").
 *
 * Not covered: groups (consolidated turnover, art. 1586 quater, I bis), the
 * adjustment of the first instalment (boxes J and K of the 1329-AC), the
 * particular value added of the companies of box D0.
 */

import { cetCap, cvae, cvaeChamberTax, cvaeComplementaryContribution, cvaeDue, cvaeInstalment1329Ac, cvaeInstalments, cvaeLiability, cvaeLiquidation1329Def, cvaeRate, cvaeReference1330, cvaeRateScale, cvaeValueAddedCap, cvaeValueAddedCapRates, taxBaseRounding, taxRoundedToEuro } from '@kledg/law'
import { readNearestMillesime } from '@/lib/forms/millesime'

// LAW-MISSING: dispense of an instalment of CVAE of 750 € at most for the years whose relevé 1329-AC @kledg/law does not hold (it holds 2025 and 2026, line 19; no article holds the rule)
/**
 * No payment for an instalment of 750 € at most: "Vous êtes dispensé du
 * paiement de l'acompte si celui-ci est inférieur ou égal à 750 €" (forms
 * 1329-AC-SD 2025 and 2026, line 19). For those years the relevé of
 * @kledg/law (`cvaeInstalment1329Ac`) says so; for the others Kledg only
 * flags an instalment under this amount as not checked.
 */
const CVAE_INSTALMENT_DISPENSE_CENTS = 75_000

/**
 * The contribution complémentaire on the CVAE of `year` (loi n° 2025-127,
 * art. 62, V, not codified, @kledg/law `cvaeComplementaryContribution`, read
 * on 31 December of the year): due on the CVAE of 2025 only. Null when the
 * law holds no rule (before the loi) or the contribution is not due.
 */
function complementaryOn(year: number, cvaeCents: number) {
  const law = cvaeComplementaryContribution({ asOf: `${year}-12-31`, year, cvaeCents })
  return law.applicable && law.due ? law : null
}

export type CvaeYearStatus = 'in-force' | 'abolished' | 'not-covered'

/**
 * In force for the years @kledg/law holds both the liability (art. 1586
 * ter) and the cap of the value added (art. 1586 sexies): 2014 to 2029.
 * Abolished after the last of them (from 2030, loi n° 2025-127, art. 62);
 * earlier years are not covered (the rate of art. 1586 quater answers from
 * 2011, the liability from 2014).
 */
export function cvaeYearStatus(year: number): CvaeYearStatus {
  const held = cvaeLiability({ year, turnoverCents: 0 }).applicable && cvaeValueAddedCapRates({ year }).applicable
  if (held) return 'in-force'
  if (!cvaeRateScale({ year }).applicable) return 'not-covered'
  return cvaeYearStatus(year - 1) === 'not-covered' ? 'not-covered' : 'abolished'
}

/** The first year without CVAE for an abolished `year` (loi n° 2025-127, art. 62): the year after the last one in force. */
export function cvaeAbolishedFrom(year: number): number {
  let first = year
  while (cvaeYearStatus(first - 1) === 'abolished') first -= 1
  return first
}

/** The first year Kledg computes the CVAE for, from a year not covered: the first year in force after it (2014). */
export function cvaeFirstCoveredYear(year: number): number | null {
  for (let y = year + 1; y <= year + 30; y++) if (cvaeYearStatus(y) === 'in-force') return y
  return null
}

/** A rate as a French percentage, with the decimals it needs: "0,08 %", "0,375 %", "9,23 %". */
function percentLabel(percent: number): string {
  const text = percent.toFixed(3).replace(/0$/, '')
  return `${text.replace('.', ',')} %`
}

/** The maximum rate of a year as a French percentage ("0,28 %"), null outside the years in force. */
export function cvaeMaxRateLabel(year: number): string | null {
  if (cvaeYearStatus(year) !== 'in-force') return null
  // The last band of the scale (art. 1586 quater, I, e) is flat at the maximum rate.
  const scale = cvaeRateScale({ year })
  const last = scale.applicable ? scale.bands[scale.bands.length - 1] : undefined
  return last ? percentLabel(last.startPercent + last.risePercent) : null
}

/** The rate of the taxe additionnelle of a year as a French percentage, null when Kledg does not hold it. */
export function cvaeAdditionalTaxRateLabel(year: number): string | null {
  const percent = additionalTaxPercent(year)
  return percent === null ? null : percentLabel(percent)
}

/**
 * The rate of the taxe additionnelle of a year (CGI art. 1600, III, 1,
 * @kledg/law `cvaeChamberTax`), in percent; null when no text gives it (before
 * 2014, from 2015 to 2019 where the rate came from a formula, from 2030).
 */
function additionalTaxPercent(year: number): number | null {
  const tax = cvaeChamberTax({ year, cvaeCents: 0 })
  return tax.applicable ? tax.ratePercent : null
}

/**
 * The taxe additionnelle on `cvaeCents` (box I1 of the 1329-DEF, box L of
 * the 1329-AC), to the euro; null when the rate of the year is not given.
 */
function additionalTaxOn(year: number, cvaeCents: number): number | null {
  const tax = cvaeChamberTax({ year, cvaeCents })
  return tax.applicable && tax.taxCents !== null ? dueToEuro(tax.taxCents, year) : null
}

const ZERO = BigInt(0)
const big = (n: number) => BigInt(Math.round(n))

/** a / b rounded half away from zero, on BigInts (b positive). */
function divRound(a: bigint, b: bigint): bigint {
  const q = ((a < ZERO ? -a : a) * BigInt(2) + b) / (BigInt(2) * b)
  return a < ZERO ? -q : q
}

/**
 * A base or box of the CVAE of `year` rounded to the nearest euro, 0,50
 * counting for 1, a negative amount like its absolute value (CGI art. 1649
 * undecies, @kledg/law `taxBaseRounding`, read on 31 December of the year);
 * still in cents.
 */
export function roundToEuro(cents: number, year: number): number {
  const law = taxBaseRounding({ asOf: `${year}-12-31`, amountCents: cents })
  if (!law.applicable) throw new Error(`CGI art. 1649 undecies: no rule for ${year}`)
  return law.roundedCents
}

/** A sum of CVAE or taxe additionnelle to pay for `year`, rounded to the euro (CGI art. 1724, @kledg/law `taxRoundedToEuro`); in cents. */
function dueToEuro(cents: number, year: number): number {
  const law = taxRoundedToEuro({ asOf: `${year}-12-31`, amountCents: cents })
  if (!law.applicable) throw new Error(`CGI art. 1724: no rule for ${year}`)
  return law.amountCents
}

/**
 * `cents` x numerator / denominator, to the cent then to the euro, as the
 * forms compute a box from another (the Catala rules of the forms round a
 * product to the cent before rounding it to the euro).
 */
function shareToEuro(cents: number, numerator: number, denominator: number, year: number): number {
  return roundToEuro(Number(divRound(big(cents) * big(numerator), big(denominator))), year)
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

// LAW-MISSING: the box layout of the 1329 (B to E) for the years @kledg/law holds no form of (it holds 1329-DEF and 1329-AC 2025 and 2026); the amounts come from cvaeRate, cvaeValueAddedCap and cvae (CGI art. 1586 sexies and 1586 quater)
/** Boxes B to E, shared by the liquidation and the instalments; null when the law holds no rule for the year. */
function baseOf(year: number, turnoverCents: number, turnoverAnnualCents: number, valueAddedCents: number, noValueAddedCap = false): Base | null {
  const rate = cvaeRate({ year, turnoverCents: roundToEuro(turnoverAnnualCents, year) })
  const producedCents = roundToEuro(valueAddedCents, year)
  const cap = cvaeValueAddedCap({ year, turnoverCents: Math.max(roundToEuro(turnoverCents, year), 0), valueAddedCents: producedCents })
  if (!rate.applicable || !cap.applicable) return null
  // Box D0: no amount in box D, and E is C x B (forms 1329-DEF and 1329-AC).
  const capCents = noValueAddedCap ? 0 : roundToEuro(cap.capCents, year)
  const capped = !noValueAddedCap && producedCents > capCents
  const keptCents = capped ? capCents : producedCents
  // Box E: the value added kept x the rate of art. 1586 quater (`cvae`, to the cent), rounded to the euro like the boxes.
  const gross = cvae({ year, turnoverCents: roundToEuro(turnoverAnnualCents, year), valueAddedCents: Math.max(keptCents, 0) })
  if (!gross.applicable) return null
  const grossCents = keptCents > 0 ? roundToEuro(gross.beforeReliefCents, year) : 0
  return { ratePercent: rate.ratePercent, reliefCents: rate.reliefCents, producedCents, capCents, capped, keptCents, grossCents }
}

/** Boxes B to E as a form of @kledg/law gives them (1329-DEF or 1329-AC of the year), in whole euros; the dégrèvement from `cvaeRate`. */
function baseOfForm(year: number, turnoverAnnualCents: number, form: { boxB: number; boxC: number; boxD: number; boxE: number }, noValueAddedCap = false): Base | null {
  const rate = cvaeRate({ year, turnoverCents: roundToEuro(turnoverAnnualCents, year) })
  if (!rate.applicable) return null
  const producedCents = form.boxC * 100
  const capCents = form.boxD * 100
  const capped = !noValueAddedCap && producedCents > capCents
  return { ratePercent: form.boxB, reliefCents: rate.reliefCents, producedCents, capCents, capped, keptCents: capped ? capCents : producedCents, grossCents: Math.max(form.boxE, 0) * 100 }
}

export interface CvaeInput {
  year: number
  /** Turnover of the period (comptes 70), in cents: box A2, which the cap of the value added uses. */
  turnoverCents: number
  /** Turnover brought to twelve months: box A1, which sets the rate and the thresholds (art. 1586 quinquies, II). */
  turnoverAnnualCents: number
  /** Value added of the period after the manual adjustments, before the cap. */
  valueAddedCents: number
  /** Box D0: a company "notamment à caractère financier" (notice of the 1329-DEF), whose value added is not capped. */
  noValueAddedCap?: boolean
  /** Box G: exemptions (the facultative ones of art. 1586 nonies), as the user computed them. */
  exemptionsCents?: number
  /** Box H: réduction supplémentaire, taken by the company "sous sa responsabilité". */
  reductionCents?: number
  /** Box J0 (1329-DEF) or M0 (1329-AC): exempt from the taxe additionnelle. */
  additionalTaxExempt?: boolean
  /** Boxes I2, J2 and L2 of the 1329-DEF: the instalments of the year paid (`splitCvaeInstalmentsPaid`); absent: none known. */
  instalmentsPaid?: CvaeInstalmentsPaid
}

/** The instalments of a year paid, by part (boxes I2, J2 and L2 of the 1329-DEF), in cents. */
export interface CvaeInstalmentsPaid {
  cvaeCents: number
  additionalTaxCents: number
  complementaryCents: number
}

export interface CvaeComputation {
  year: number
  status: CvaeYearStatus
  /** 1330-CVAE due: turnover above 152 500 €. */
  declarationRequired: boolean
  /** The threshold of the declaration (CGI art. 1586 ter), null when the year is not in force. */
  declarationThresholdCents: number | null
  /** Turnover above the threshold of the nil rate (`zeroRateBelowCents`, 500 000 €): a CVAE may be due. */
  taxable: boolean
  /** The turnover up to which the rate is nil (CGI art. 1586 quater, I, a, `cvaeRate`), null when the year is not in force. */
  zeroRateBelowCents: number | null
  /** In cents, each rounded to the euro as boxes C and D; `cents` is the value added kept, negative when the value added is. */
  valueAdded: { beforeCapCents: number; capCents: number; capped: boolean; cents: number }
  /** Box B, in percent (0,08 for 0,08 %). */
  ratePercent: number
  rateLabel: string
  /** Box E. */
  grossCents: number
  degrevementCents: number
  /** Boxes G and H, to the euro. */
  exemptionsCents: number
  reductionCents: number
  /** Box I1: F - G - H, zero under the franchise of 63 € (from 2024), raised to the cotisation minimum (until 2023). Whole euros. */
  cvaeCents: number
  franchise: boolean
  /** Until 2023: the CVAE was raised to the cotisation minimum of art. 1586 septies (250 €, 125 € or 63 €). */
  minimumApplied: boolean
  /** 2025 only: 47,4 % of the CVAE (loi n° 2025-127, art. 62). */
  complementaryCents: number
  /** CVAE and contribution complémentaire, without the taxe additionnelle. */
  totalCents: number
  /** Taxe additionnelle of art. 1600, III on the CVAE due, zero for an exempt company; null when Kledg does not hold the rate of the year. */
  additionalTaxCents: number | null
  /** Box J0: the company said it is exempt from the taxe additionnelle. */
  additionalTaxExempt: boolean
  /** "9,23 %", null when the rate is not held. */
  additionalTaxRateLabel: string | null
  /** What the 1329-DEF asks before the instalments paid: CVAE, taxe additionnelle and contribution complémentaire. */
  totalWithAdditionalTaxCents: number
  /** The 1329-DEF of the year as @kledg/law fills it (2024 and 2025): its numbered lines in whole euros (04 in percent) and box K0; null for another year. */
  form1329Def: { millesime: number; lines: Record<string, number>; boxK0: boolean } | null
}

/**
 * Why a form of the CVAE of `year` is not filled: unlike the 1330, the
 * 1329-DEF and the 1329-AC carry the rates of the year, which fall every
 * year until the CVAE is abolished (loi n° 2025-127, art. 62), so Kledg does
 * not fill them on the form of another year; the amounts computed from the
 * articles stay on the page and in the exports.
 */
export function cvaeFormNotHeldNotice(form: '1329-DEF' | '1329-AC', year: number): string {
  return `Kledg ne tient pas encore le formulaire ${form} de ${year}\u00a0: ses lignes portent les taux de CVAE de l’année, qui baissent chaque année jusqu’à sa suppression, Kledg ne le remplit donc pas sur le formulaire d’une autre année. Reportez les montants calculés par Kledg sur le formulaire de l’année.`
}

/** The 1329-DEF of the year with Kledg's figures, when @kledg/law holds it (2024 and 2025): no other millésime, see cvaeFormNotHeldNotice. */
function liquidationForm(input: CvaeInput) {
  const paid = input.instalmentsPaid
  const form = cvaeLiquidation1329Def({
    millesime: input.year,
    ...formFigures(input, input.year),
    ...(paid
      ? {
          cvaeInstalmentsCents: Math.max(paid.cvaeCents, 0),
          additionalTaxInstalmentsCents: Math.max(paid.additionalTaxCents, 0),
          complementaryContributionInstalmentCents: Math.max(paid.complementaryCents, 0),
        }
      : {}),
  })
  return form.available ? form : null
}

/** The threshold of the nil rate of a year (CGI art. 1586 quater, I, a), null when the year is not in force. */
export function cvaeZeroRateBelowCents(year: number): number | null {
  if (cvaeYearStatus(year) !== 'in-force') return null
  // The first band of the scale is the nil rate (art. 1586 quater, I, a).
  const scale = cvaeRateScale({ year })
  const first = scale.applicable ? scale.bands[0] : undefined
  return first && first.startPercent === 0 && first.risePercent === 0 ? first.toCents : null
}

export function computeCvae(input: CvaeInput): CvaeComputation {
  const status = cvaeYearStatus(input.year)
  const liability = status === 'in-force' ? cvaeLiability({ year: input.year, turnoverCents: input.turnoverAnnualCents }) : null
  const declarationRequired = liability?.applicable ? liability.liable : false
  const declarationThresholdCents = liability?.applicable ? liability.thresholdCents : null
  const zeroRateBelowCents = cvaeZeroRateBelowCents(input.year)
  // The boxes of the 1329-DEF of the year when the law holds it, else the rules of the articles laid out as the form
  const form = status === 'in-force' ? liquidationForm(input) : null
  const base =
    status !== 'in-force'
      ? null
      : form
        ? baseOfForm(input.year, input.turnoverAnnualCents, form, input.noValueAddedCap)
        : baseOf(input.year, input.turnoverCents, input.turnoverAnnualCents, input.valueAddedCents, input.noValueAddedCap)
  const additionalTaxRateLabel = cvaeAdditionalTaxRateLabel(input.year)
  const additionalTaxExempt = input.additionalTaxExempt === true
  const form1329Def = form ? { millesime: form.millesime, lines: form.lines, boxK0: form.boxK0 } : null
  const nothing = { rateLabel: percentLabel(0), ratePercent: 0, grossCents: 0, degrevementCents: 0, exemptionsCents: 0, reductionCents: 0, cvaeCents: 0, franchise: false, minimumApplied: false, complementaryCents: 0, totalCents: 0, totalWithAdditionalTaxCents: 0, additionalTaxExempt, form1329Def }
  if (!base) {
    const beforeCapCents = roundToEuro(input.valueAddedCents, input.year)
    return { year: input.year, status, declarationRequired, declarationThresholdCents, taxable: false, zeroRateBelowCents, valueAdded: { beforeCapCents, capCents: 0, capped: false, cents: beforeCapCents }, ...nothing, additionalTaxCents: null, additionalTaxRateLabel: null }
  }
  const valueAdded = { beforeCapCents: base.producedCents, capCents: base.capCents, capped: base.capped, cents: base.keptCents }
  const taxable = declarationRequired && base.ratePercent > 0
  if (!taxable) {
    return { year: input.year, status, declarationRequired, declarationThresholdCents, taxable, zeroRateBelowCents, valueAdded, ...nothing, additionalTaxCents: additionalTaxRateLabel === null ? null : 0, additionalTaxRateLabel }
  }
  // Box F: the dégrèvement never makes the CVAE negative.
  const degrevementCents = Math.min(base.grossCents, base.reliefCents)
  // Boxes G and H, then I1 = F - G - H (never negative).
  const exemptionsCents = Math.max(roundToEuro(input.exemptionsCents ?? 0, input.year), 0)
  const reductionCents = Math.max(roundToEuro(input.reductionCents ?? 0, input.year), 0)
  const net = Math.max(base.grossCents - degrevementCents - exemptionsCents - reductionCents, 0)
  // CGI art. 1586 septies (@kledg/law `cvaeDue`): raised to the cotisation minimum until 2023, nothing due
  // under the franchise of 63 € from 2024. Until 2023 the minimum applied to a company "dont la valeur
  // ajoutée n'était pas intégralement exonérée" (notice of the 1329-DEF 2025, box I1): a box G covering the
  // whole of box F counts as a value added wholly exempt, and the minimum is not applied.
  const due = cvaeDue({ year: input.year, turnoverCents: roundToEuro(input.turnoverAnnualCents, input.year), cvaeCents: net })
  if (!due.applicable) throw new Error(`CGI art. 1586 septies: no rule for ${input.year}`)
  const whollyExempt = exemptionsCents > 0 && exemptionsCents >= base.grossCents - degrevementCents
  const franchise = due.franchise && net > 0
  const minimumApplied = due.minimumApplied && !whollyExempt
  // Box I1, J1 (taxe additionnelle) and L1 (contribution complémentaire of 2025): the form's when the law holds it
  const cvaeCents = form ? form.boxI1 * 100 : franchise ? 0 : minimumApplied ? dueToEuro(due.dueCents, input.year) : net
  const additionalTaxCents = additionalTaxRateLabel === null ? null : additionalTaxExempt ? 0 : form ? form.boxJ1 * 100 : additionalTaxOn(input.year, cvaeCents)
  const complementary = form ? null : complementaryOn(input.year, cvaeCents)
  const complementaryCents = form ? form.boxL1 * 100 : complementary ? dueToEuro(complementary.contributionCents, input.year) : 0
  return {
    year: input.year,
    status,
    declarationRequired,
    declarationThresholdCents,
    taxable,
    zeroRateBelowCents,
    valueAdded,
    ratePercent: base.ratePercent,
    rateLabel: percentLabel(base.ratePercent),
    grossCents: base.grossCents,
    degrevementCents,
    exemptionsCents,
    reductionCents,
    cvaeCents,
    franchise,
    minimumApplied,
    complementaryCents,
    totalCents: cvaeCents + complementaryCents,
    additionalTaxCents,
    additionalTaxExempt,
    additionalTaxRateLabel,
    totalWithAdditionalTaxCents: cvaeCents + complementaryCents + (additionalTaxCents ?? 0),
    form1329Def,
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
  /** Box P of 750 € at most on a relevé @kledg/law holds (2025 and 2026): no payment (line 19 of the 1329-AC-SD). */
  dispensed: boolean
  /** Box P of 750 € at most in another year: the relevés of 2025 and 2026 dispense from paying, Kledg does not hold the relevé of this year. */
  dispenseNotChecked: boolean
  /**
   * 2025 only: the single instalment of the contribution complémentaire due
   * on 15 September 2025 (box O of the relevé of September, carried to box
   * L2 of the 1329-DEF), 100 % of the contribution "calculé d'après la
   * cotisation sur la valeur ajoutée retenue pour le paiement du second
   * acompte" (loi n° 2025-127, art. 62, V, F): box O of the relevé 1329-AC-SD
   * 2025 of September (L x 2 x 47,4 %, @kledg/law `cvaeInstalment1329Ac`).
   * Null the other years and when the instalments cannot be computed.
   */
  complementaryCents: number | null
  /** The day the instalment of the contribution complémentaire is due (`cvaeComplementaryContribution`); null with `complementaryCents`. */
  complementaryDueOn: string | null
  /** The relevé 1329-AC of June as @kledg/law fills it (2025 and 2026): its numbered lines 01 to 18 in whole euros (04 in percent) and box N0; null for another year. */
  form1329Ac: { millesime: number; lines: Record<string, number>; boxN0: boolean } | null
}

/**
 * The instalments of a year paid, `paidCents` in all, split between the CVAE
 * (box I2 of the 1329-DEF), the taxe additionnelle (J2) and the contribution
 * complémentaire (L2) in the proportion of what the relevés of the year ask:
 * twice box L, twice box M and box O. Without a relevé computed, all goes to
 * the CVAE. Each part to the cent, the CVAE taking the rounding.
 */
export function splitCvaeInstalmentsPaid(paidCents: number, acomptes: Pick<CvaeAcomptes, 'eachCents' | 'additionalTaxCents' | 'complementaryCents'>): CvaeInstalmentsPaid {
  const paid = Math.max(paidCents, 0)
  const cvaePart = 2 * Math.max(acomptes.eachCents ?? 0, 0)
  const additionalPart = 2 * Math.max(acomptes.additionalTaxCents ?? 0, 0)
  const complementaryPart = Math.max(acomptes.complementaryCents ?? 0, 0)
  const expected = cvaePart + additionalPart + complementaryPart
  if (expected === 0) return { cvaeCents: paid, additionalTaxCents: 0, complementaryCents: 0 }
  const additionalTaxCents = Math.round((paid * additionalPart) / expected)
  const complementaryCents = Math.round((paid * complementaryPart) / expected)
  return { cvaeCents: paid - additionalTaxCents - complementaryCents, additionalTaxCents, complementaryCents }
}

const NO_ACOMPTE = { eachCents: null, additionalTaxCents: null, totalCents: null, dispensed: false, dispenseNotChecked: false, complementaryCents: null, complementaryDueOn: null, form1329Ac: null } as const

/** What the user ticks or enters on the relevé 1329-AC of a year: boxes D0, G, H and M0. */
export interface CvaeAcompteOptions {
  noValueAddedCap?: boolean
  /** Box G of each relevé. */
  exemptionsCents?: number
  /** Box H of each relevé. */
  reductionCents?: number
  additionalTaxExempt?: boolean
}

/**
 * The two instalments of `year` (1329-AC, art. 1679 septies): due when the
 * CVAE of the year before exceeds the threshold (1 500 € since 2021), each
 * 50 % of the CVAE computed with the scale of the year on the last value
 * added declared (`reference`, the figures of the year before), after the
 * dégrèvement, less the exemptions and the réduction supplémentaire of the
 * relevé (boxes G and H), plus the taxe additionnelle unless the company is
 * exempt (box M0); no payment when the total of a relevé is 750 € at most
 * (2026). None after the abolition.
 */
export function cvaeAcomptes(
  year: number,
  previousCvaeCents: number | null,
  reference: Pick<CvaeInput, 'turnoverCents' | 'turnoverAnnualCents' | 'valueAddedCents'> | null,
  options: CvaeAcompteOptions = {},
): CvaeAcomptes {
  if (cvaeYearStatus(year) !== 'in-force') return { due: false, ...NO_ACOMPTE }
  if (previousCvaeCents === null) return { due: null, ...NO_ACOMPTE }
  const law = cvaeInstalments({ year, previousYearCvaeCents: previousCvaeCents, referenceCvaeCents: 0 })
  if (!law.applicable) return { due: null, ...NO_ACOMPTE }
  if (!law.due) return { due: false, ...NO_ACOMPTE }
  // The relevé of the year, when @kledg/law holds it (1329-AC-SD 2025 and 2026): boxes L, M and P, line 19
  // that dispenses an instalment of 750 € at most, and in 2025 box O of the relevé of September, the single
  // instalment of the contribution complémentaire (L x 2 x 47,4 %, loi n° 2025-127, art. 62, V, F).
  const releveOf = (period: 'june' | 'september') => {
    if (!reference) return null
    const form = cvaeInstalment1329Ac({
      millesime: year,
      ...formFigures({ ...reference, noValueAddedCap: options.noValueAddedCap, exemptionsCents: options.exemptionsCents, reductionCents: options.reductionCents, additionalTaxExempt: options.additionalTaxExempt }, year),
      period,
    })
    return form.available ? form : null
  }
  const releve = releveOf('june')
  // The contribution complémentaire is computed on the CVAE kept for the second instalment (V, F): twice box L.
  const complementary = releve ? complementaryOn(year, releve.boxL * 2 * 100) : null
  const september = complementary ? releveOf('september') : null
  const additionalTaxHeld = cvaeAdditionalTaxRateLabel(year) !== null
  if (releve) {
    const additionalTaxCents = additionalTaxHeld ? releve.boxM * 100 : null
    return {
      due: true,
      eachCents: releve.boxL * 100,
      additionalTaxCents,
      totalCents: additionalTaxCents === null ? releve.boxL * 100 : releve.boxP * 100,
      dispensed: releve.exempt,
      dispenseNotChecked: false,
      complementaryCents: september ? september.boxO * 100 : null,
      complementaryDueOn: september && complementary ? complementary.instalmentDueDate : null,
      form1329Ac: { millesime: releve.millesime, lines: releve.lines, boxN0: releve.boxN0 },
    }
  }
  // Other years: the rules of the articles laid out as the relevé
  const base = reference ? baseOf(year, reference.turnoverCents, reference.turnoverAnnualCents, reference.valueAddedCents, options.noValueAddedCap) : null
  if (!base) return { due: true, ...NO_ACOMPTE }
  // Box F: (E - dégrèvement) x 50 %, nothing when E does not exceed the dégrèvement.
  const beforeReductionCents = base.grossCents <= base.reliefCents ? 0 : shareToEuro(base.grossCents - base.reliefCents, 50, 100, year)
  // Box I: F - G - H, never negative; box L is box I without the adjustment of the first instalment (J and K).
  const eachCents = Math.max(beforeReductionCents - Math.max(roundToEuro(options.exemptionsCents ?? 0, year), 0) - Math.max(roundToEuro(options.reductionCents ?? 0, year), 0), 0)
  const additionalTaxCents = !additionalTaxHeld ? null : options.additionalTaxExempt ? 0 : additionalTaxOn(year, eachCents)
  const totalCents = eachCents + (additionalTaxCents ?? 0)
  const ownComplementary = complementaryOn(year, eachCents * 2)
  return {
    due: true,
    eachCents,
    additionalTaxCents,
    totalCents,
    dispensed: false,
    dispenseNotChecked: totalCents <= CVAE_INSTALMENT_DISPENSE_CENTS,
    complementaryCents: ownComplementary ? dueToEuro(ownComplementary.contributionCents, year) : null,
    complementaryDueOn: ownComplementary ? ownComplementary.instalmentDueDate : null,
    form1329Ac: null,
  }
}

/** The 1330-CVAE-SD of a year (`cvaeDeclaration1330`). */
export interface CvaeDeclaration1330 {
  /** The millésime of the form used: the year of the CVAE (`requestedMillesime`), else the nearest one @kledg/law holds (`published` false; lib/forms/millesime.ts). */
  millesime: number
  requestedMillesime: number
  published: boolean
  /** Box A3: the turnover of the reference period brought to a full year; box A2: the value added; whole euros. */
  boxA3: number
  boxA2: number
  /** Turnover above 152 500 €: the declaration is due. */
  declarationRequired: boolean
  /** Millésime 2025: reference turnover of 500 000 € at most, the CVAE is relieved in full; null for another millésime. */
  automaticFullRelief: boolean | null
  /**
   * The employees are to be split by establishment: false for a single
   * establishment without employees working more than three months outside
   * the company, which the CVAE frame of the 2033-E or 2059-E then serves
   * (notice 1330-CVAE-SD, déclaration simplifiée).
   */
  employeeSplitRequired: boolean
}

/**
 * The 1330-CVAE-SD of `year` (@kledg/law `cvaeReference1330`, millésime: the
 * year of the CVAE): the turnover of the period and its length in months
 * (the turnover brought to twelve months by Kledg when the period is not in
 * whole months), the value added of the period, and the employees of the
 * year. Kledg does not know where the employees work: it counts them in
 * the establishments it holds (none working outside the company) and does
 * not split them, so only whether the split is required is read. Null when
 * no millésime is held.
 */
export function cvaeDeclaration1330(
  year: number,
  input: { turnoverCents: number; turnoverAnnualCents: number; months: number | null; valueAddedCents: number; establishments: number; employees: number },
): CvaeDeclaration1330 | null {
  const establishments = Math.max(input.establishments, 1)
  const of = (millesime: number) =>
    cvaeReference1330({
      millesime,
      turnoverCents: Math.max(input.months === null ? input.turnoverAnnualCents : input.turnoverCents, 0),
      months: input.months ?? 12,
      boxes: {
        valueAddedCents: input.valueAddedCents,
        // The employees counted in the first establishment: the split is not Kledg's to make
        establishmentEmployees: Array.from({ length: establishments }, (_, i) => (i === 0 ? Math.max(input.employees, 0) : 0)),
      },
    })
  // The form of the year, else the nearest millésime held (a year before the first or after the last): the 1330 only reports the turnover and the value added
  const law = readNearestMillesime(year, of)
  if (!law || !law.boxes) return null
  return {
    millesime: law.millesime,
    requestedMillesime: law.requestedMillesime,
    published: law.millesime === year,
    boxA3: law.boxA3,
    boxA2: law.boxes.boxA2,
    declarationRequired: law.declarationRequired,
    automaticFullRelief: law.automaticFullRelief ?? null,
    employeeSplitRequired: law.boxes.employeeSplitRequired,
  }
}

/** The figures of Kledg as the boxes A1, A2, C, D0, G, H and J0 / M0 of the forms 1329-AC and 1329-DEF. */
function formFigures(input: Pick<CvaeInput, 'turnoverCents' | 'turnoverAnnualCents' | 'valueAddedCents' | 'noValueAddedCap' | 'exemptionsCents' | 'reductionCents' | 'additionalTaxExempt'>, year: number) {
  return {
    turnoverCents: roundToEuro(input.turnoverAnnualCents, year),
    actualTurnoverCents: input.turnoverCents === input.turnoverAnnualCents ? undefined : Math.max(roundToEuro(input.turnoverCents, year), 0),
    addedValueCents: roundToEuro(input.valueAddedCents, year),
    noAddedValueCap: input.noValueAddedCap ?? false,
    exemptionsCents: Math.max(roundToEuro(input.exemptionsCents ?? 0, year), 0),
    additionalReductionCents: Math.max(roundToEuro(input.reductionCents ?? 0, year), 0),
    exemptFromAdditionalTax: input.additionalTaxExempt ?? false,
  }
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
 * 2025 count. The cotisation minimum of the commune is the one the user
 * entered (local_taxes.cfeMinimum): the caller passes it, 0 while it is
 * not entered, and the page then says the estimate ignores that floor.
 * Null when the CFE or the value added is unknown.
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
