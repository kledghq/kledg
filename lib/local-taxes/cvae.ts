/**
 * Cotisation sur la valeur ajoutée des entreprises (CVAE) of a calendar
 * year, from the turnover and the value added of the fiscal years closed in
 * that year, laid out as the forms 1329-DEF (liquidation) and 1329-AC
 * (instalments) lay it out. Pure: no database, amounts in integer cents.
 * Server side only: the rules come from @kledg/law (the Catala modules of
 * the articles), never from constants kept here.
 *
 * - Liability (CGI art. 1586 ter): turnover above 152 500 €; abolished from
 *   2030 (loi n° 2025-127 du 14 février 2025, art. 62). `Cgi_1586_ter.assujettissement`.
 * - Rate and dégrèvement (art. 1586 quater): nil under 500 000 € of
 *   turnover, then a progressive rate by band rounded to the hundredth of a
 *   percent, the maximum above 50 000 000 € (0,28 % in 2024, 2026 and 2027,
 *   0,19 % in 2025 and 2028, 0,09 % in 2029); dégrèvement under 2 000 000 €
 *   of turnover (188 €, 125 € or 63 €). `Cgi_1586_quater.tauxCvae`.
 * - Value added (art. 1586 sexies, I, 7): at most 80 % of the turnover of
 *   the same period up to 7 600 000 €, 85 % above; a negative value added
 *   is kept as it is. `Cgi_1586_sexies.plafondValeurAjoutee`.
 * - Franchise (art. 1586 septies, since 2024): no CVAE when its annual
 *   amount does not exceed 63 €. Until 2023 the article held a cotisation
 *   minimum instead (250 €, 125 € then 63 €). `Cgi_1586_septies.cotisationDue`.
 * - Exemptions and réduction supplémentaire (boxes G and H of both forms),
 *   entered by the user: the books do not hold them. Box D0 (financial
 *   companies and the like, notice of the 1329-DEF): no cap of the value
 *   added.
 * - Taxe additionnelle (art. 1600, III, taxe pour frais de chambres de
 *   commerce et d'industrie): a fraction of the CVAE due, paid with each
 *   instalment and with the liquidation, unless the company is exempt
 *   (box J0 of the 1329-DEF, M0 of the 1329-AC). `Cgi_1600.taxeAdditionnelleCvae` gives
 *   the rate; the base is box I1 (L on the relevé), as the forms take it.
 * - Contribution complémentaire of 2025 (loi n° 2025-127, art. 62, not
 *   codified): 47,4 % of the CVAE of 2025; neither the taxe additionnelle
 *   nor the plafonnement apply to it (notice of the 1329-DEF 2025). Read
 *   from box L1 of `liquidation` of the Cvae1329def modules (millésime 2025).
 * - The forms: for the years @kledg/law holds the 1329-DEF (2024 and 2025)
 *   the boxes B to E, I1, J1 and L1 are read from `liquidation` of the Cvae1329def modules,
 *   with its numbered lines 01 to 26 and box K0, and for the years it holds
 *   the relevé 1329-AC (2025 and 2026) the boxes L, M and P from
 *   `releveDAcompte` of the Cvae1329ac modules, with its lines 01 to 18 and box N0; the other
 *   years compose the rules of the articles above the way the forms lay
 *   them out (the 1329-DEF from `settlementOfLaw`). The 1330-CVAE-SD (2025 and 2026) is `chiffreDAffairesDeReference` of the Cvae1330 modules:
 *   boxes A3 and A2, whether it is due and whether the employees are to be
 *   split by establishment.
 * - Instalments (art. 1679 septies): two of 50 % of the CVAE computed on
 *   the last value added declared, when the CVAE of the year before exceeds
 *   1 500 €. `Cgi_1679_septies.acomptesCvae`. No payment for an instalment of 750 € at
 *   most: the rule is written on the forms 1329-AC-SD 2025 and 2026 (line
 *   19) and in no article; `releveDAcompte` of the Cvae1329ac modules applies it to those years,
 *   and Kledg says so for the other years. In 2025 a single instalment of
 *   the contribution complémentaire was due on 15 September (loi n°
 *   2025-127, art. 62, V, F): box O of the relevé of September.
 * - Rounding: the forms take whole euros, "les bases imposables et le
 *   montant de l'impôt sont arrondis à l'euro le plus proche", 0,50 counting
 *   for 1 (notices of the 1329-AC and 1329-DEF).
 * - Plafonnement of the CET (art. 1647 B sexies). `Cgi_1647_b_sexies.plafonnement`.
 *
 * - Instalments paid (boxes I2, J2 and L2 of the 1329-DEF): the payments
 *   of the year Kledg finds (load-local-taxes.service.ts), split between
 *   the CVAE, the taxe additionnelle and the contribution complémentaire in
 *   the proportion of the relevés of the year (`splitCvaeInstalmentsPaid`):
 *   a relevé is paid as a whole, so a payment carries each part in that
 *   proportion (notice of the 1329-DEF: "acomptes versés").
 *
 * - Adjustment of the first instalment (boxes J and K of the relevé of
 *   September, art. 1679 septies, third paragraph): when the declaration of
 *   results whose value added the June instalment used is no longer the
 *   last one required on 15 September, the September relevé is computed on
 *   the newer value added and carries the difference with the first
 *   instalment paid (`cvaeAcomptes`, option `secondReference`; boxes J and K
 *   from `Cgi_1679_septies.ajustementSecondAcompte`).
 * - Liquidation through the instalments paid (lines 27 and 28 of the
 *   1329-DEF, last paragraph of art. 1679 septies): the balance to pay with
 *   the declaration or the excess the SIE refunds (`CvaeComputation.settlement`,
 *   from `liquidation` of the Cvae1329def modules or `settlementOfLaw`).
 *
 * Not covered: groups (consolidated turnover, art. 1586 quater, I bis), the
 * particular value added of the companies of box D0, the exemptions of box
 * G and the réduction of box H, which the user enters (no rule of @kledg/law
 * gives them from the books).
 */

import * as Cgi1586quater from '@kledg/law/Cgi_1586_quater'
import * as Cgi1586septies from '@kledg/law/Cgi_1586_septies'
import * as Cgi1586sexies from '@kledg/law/Cgi_1586_sexies'
import * as Cgi1586ter from '@kledg/law/Cgi_1586_ter'
import * as Cgi1600 from '@kledg/law/Cgi_1600'
import * as Cgi1647bsexies from '@kledg/law/Cgi_1647_b_sexies'
import * as Cgi1679septies from '@kledg/law/Cgi_1679_septies'
import * as Cgi1724 from '@kledg/law/Cgi_1724'
import * as Loi2025127art62 from '@kledg/law/Loi_2025_127_62'
import * as Cvae1329ac2025 from '@kledg/law/Cvae1329ac_2025_releve'
import * as Cvae1329ac2026 from '@kledg/law/Cvae1329ac_2026_releve'
import * as Cvae1329def2024 from '@kledg/law/Cvae1329def_2024_declaration'
import * as Cvae1329def2025 from '@kledg/law/Cvae1329def_2025_declaration'
import * as Cvae1330_2025 from '@kledg/law/Cvae1330_2025_declaration'
import * as Cvae1330_2026 from '@kledg/law/Cvae1330_2026_declaration'
import { absent, cents, decimalOf, integer, money, type Decimal, cents as centsOf, date, isoDate, textInForce } from '@kledg/law/valeurs'
import * as Cgi1649undecies from '@kledg/law/Cgi_1649_undecies'
import * as Cgi223 from '@kledg/law/Cgi_223'
import { nearestHeldMillesime } from '@/lib/forms/millesime'
import type { CvaePeriod } from './period'

// LAW-MISSING: dispense of an instalment of CVAE of 750 € at most for the years whose relevé 1329-AC @kledg/law does not hold (it holds 2025 and 2026, line 19; no article holds the rule)
/**
 * No payment for an instalment of 750 € at most: "Vous êtes dispensé du
 * paiement de l'acompte si celui-ci est inférieur ou égal à 750 €" (forms
 * 1329-AC-SD 2025 and 2026, line 19). For those years the relevé of
 * @kledg/law (`releveDAcompte` of the Cvae1329ac modules) says so; for the others Kledg only
 * flags an instalment under this amount as not checked.
 */
const CVAE_INSTALMENT_DISPENSE_CENTS = 75_000

/** 1 January of `year`: the yearly rules of the CVAE take the version in force that day. */
const yearStart = (year: number) => `${year}-01-01`

/**
 * The contribution complémentaire on the CVAE of `year` (loi n° 2025-127,
 * art. 62, V, not codified, @kledg/law `Loi_2025_127_62.contributionComplementaire`, read
 * on `asOf`, 31 December of the year by default): due on the CVAE of 2025 only. Null when the
 * law holds no rule (before the loi) or the contribution is not due.
 */
function complementaryOn(year: number, cvaeCents: number, asOf = `${year}-12-31`): { contributionCents: number; instalmentDueDate: string } | null {
  if (!textInForce(Loi2025127art62, asOf)) return null
  const law = Loi2025127art62.contributionComplementaire({ dateAppreciationIn: date(asOf), anneeCotisationIn: integer(year, 'year'), cotisationIn: money(cvaeCents, 'cvaeCents') })
  return law.due ? { contributionCents: centsOf(law.contribution), instalmentDueDate: isoDate(law.dateAcompte) } : null
}

/** The rate and the dégrèvement of CGI art. 1586 quater (@kledg/law `Cgi_1586_quater.tauxCvae`) for a turnover; null without a version for the year. */
function rateLaw(year: number, turnoverCents: number) {
  return textInForce(Cgi1586quater, yearStart(year)) ? Cgi1586quater.tauxCvae({ dateAppreciationIn: date(yearStart(year)), chiffreAffairesIn: money(turnoverCents, 'turnoverCents') }) : null
}

/** The CVAE due after the minimum or the franchise of CGI art. 1586 septies (@kledg/law `Cgi_1586_septies.cotisationDue`); null without a version for the year. */
function dueLaw(year: number, turnoverCents: number, cvaeCents: number, wholeValueAddedExempt = false) {
  return textInForce(Cgi1586septies, yearStart(year))
    ? Cgi1586septies.cotisationDue({ dateAppreciationIn: date(yearStart(year)), chiffreAffairesIn: money(turnoverCents, 'turnoverCents'), cotisationIn: money(cvaeCents, 'cvaeCents'), valeurAjouteeIntegralementExonereeIn: wholeValueAddedExempt })
    : null
}

/** The taxe additionnelle of CGI art. 1600, III (@kledg/law `Cgi_1600.taxeAdditionnelleCvae`) on a CVAE; null when no text gives its rate for the year. */
function chamberTaxLaw(year: number, cvaeCents: number) {
  if (!textInForce(Cgi1600, yearStart(year))) return null
  const law = Cgi1600.taxeAdditionnelleCvae({ dateAppreciationIn: date(yearStart(year)), cotisationIn: money(cvaeCents, 'cvaeCents') })
  return law.taxeExiste && law.tauxFixe ? { ratePercent: decimalOf(law.taux), taxCents: centsOf(law.taxe) } : null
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
  const held = textInForce(Cgi1586ter, yearStart(year)) !== null && textInForce(Cgi1586sexies, yearStart(year)) !== null
  if (held) return 'in-force'
  if (!textInForce(Cgi1586quater, yearStart(year))) return 'not-covered'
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
  const scale = rateLaw(year, 0)
  return scale ? percentLabel(decimalOf(scale.tauxE)) : null
}

/** The rate of the taxe additionnelle of a year as a French percentage, null when Kledg does not hold it. */
export function cvaeAdditionalTaxRateLabel(year: number): string | null {
  const percent = additionalTaxPercent(year)
  return percent === null ? null : percentLabel(percent)
}

/**
 * The rate of the taxe additionnelle of a year (CGI art. 1600, III, 1,
 * @kledg/law `Cgi_1600.taxeAdditionnelleCvae`), in percent; null when no text gives it (before
 * 2014, from 2015 to 2019 where the rate came from a formula, from 2030).
 */
function additionalTaxPercent(year: number): number | null {
  return chamberTaxLaw(year, 0)?.ratePercent ?? null
}

/**
 * The taxe additionnelle on `cvaeCents` (box I1 of the 1329-DEF, box L of
 * the 1329-AC), to the euro; null when the rate of the year is not given.
 */
function additionalTaxOn(year: number, cvaeCents: number): number | null {
  const tax = chamberTaxLaw(year, cvaeCents)
  return tax ? dueToEuro(tax.taxCents, year) : null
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
 * undecies, @kledg/law `Cgi_1649_undecies.arrondiDeLaBase`, read on 31 December of the year);
 * still in cents.
 */
export function roundToEuro(cents: number, year: number): number {
  const asOf = `${year}-12-31`
  if (textInForce(Cgi1649undecies, asOf) === null) throw new Error(`CGI art. 1649 undecies: no rule for ${year}`)
  return centsOf(Cgi1649undecies.arrondiDeLaBase({ dateAppreciationIn: date(asOf), montantIn: money(cents) }).montantArrondi)
}

/** A sum of CVAE or taxe additionnelle to pay for `year`, rounded to the euro (CGI art. 1724, @kledg/law `Cgi_1724.arrondiEuro`, read on `asOf`, 31 December of the year by default); in cents. */
function dueToEuro(cents: number, year: number, asOf = `${year}-12-31`): number {
  if (!textInForce(Cgi1724, asOf)) throw new Error(`CGI art. 1724: no rule for ${year}`)
  return centsOf(Cgi1724.arrondiEuro({ dateAppreciationIn: date(asOf), montantIn: money(cents, 'amountCents') }).montantArrondi)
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
  /** Box D: cap of the value added, to the euro (0 with box D0). */
  capCents: number
  capped: boolean
  /** Value added kept: the smaller of C and D. */
  keptCents: number
  /** Box E: gross CVAE, to the euro. */
  grossCents: number
  /** Box F of the 1329-DEF: E less the dégrèvement, never negative. */
  beforeReductionCents: number
}

/** What Kledg knows of a year for `settlementOfLaw`: the boxes A1, A2, C, D0, G, H, J0 and the instalments paid (I2, J2, L2). */
type SettlementFigures = Pick<CvaeInput, 'year' | 'turnoverCents' | 'turnoverAnnualCents' | 'valueAddedCents' | 'noValueAddedCap' | 'exemptionsCents' | 'reductionCents' | 'additionalTaxExempt' | 'instalmentsPaid'>

/**
 * The 1329-DEF of a year whose form @kledg/law does not hold, composed from
 * the articles (CGI art. 1586 quater to 1586 septies, 1600, III, loi
 * n° 2025-127, art. 62): the value added capped on the turnover of the
 * period (A2, art. 1586 sexies, I, 7), the rate on the turnover brought to
 * twelve months (A1, art. 1586 quinquies, II), every box rounded to the euro
 * as the form, J1 and L1 on the rounded I1, and the balances against the
 * instalments paid. Null when the law holds no rule for the year.
 */
// LAW-IN-KLEDG: the CVAE settlement of a year whose 1329-DEF @kledg/law does not hold, composed from the articles as the form lays it out (CGI art. 1586 sexies, I, 7 on the turnover of the period, 1586 quater and 1586 quinquies on the turnover of twelve months, 1586 septies, 1600, III, loi n° 2025-127, art. 62, every box rounded to the euro by CGI art. 1724, the 1329-DEF notice « Les arrondis fiscaux »)
function settlementOfLaw(input: SettlementFigures, wholeValueAddedExempt = false) {
  const year = input.year
  const asOf = yearStart(year)
  if (!textInForce(Cgi1724, asOf) || !textInForce(Cgi1586sexies, asOf) || !textInForce(Cgi1586quater, asOf)) return null
  const d = date(asOf)
  const euro = (c: number): number => centsOf(Cgi1724.arrondiEuro({ dateAppreciationIn: d, montantIn: money(c) }).montantArrondi)
  const pos = (x: number) => Math.max(0, x)
  const paidIn = input.instalmentsPaid
  const turnover = euro(Math.max(input.turnoverAnnualCents, 0))
  const periodTurnover = euro(Math.max(input.turnoverCents, 0))
  const valueAdded = euro(input.valueAddedCents)
  const cap = Cgi1586sexies.plafondValeurAjoutee({ dateAppreciationIn: d, chiffreAffairesIn: money(periodTurnover), valeurAjouteeIn: money(valueAdded) })
  const capCents = input.noValueAddedCap === true ? null : euro(centsOf(cap.plafond))
  const kept = capCents === null || valueAdded <= capCents ? valueAdded : capCents
  const c = Cgi1586quater.cotisationCvae({ dateAppreciationIn: d, chiffreAffairesIn: money(turnover), valeurAjouteeIn: money(kept) })
  const gross = euro(centsOf(c.cotisationAvantDegrevement))
  const beforeReduction = pos(gross - euro(centsOf(c.degrevement)))
  const afterReductions = pos(beforeReduction - euro(Math.max(input.exemptionsCents ?? 0, 0)) - euro(Math.max(input.reductionCents ?? 0, 0)))
  const due = dueLaw(year, turnover, afterReductions, wholeValueAddedExempt)
  const dueCents = due ? euro(centsOf(due.cotisationDue)) : afterReductions
  const paid = euro(Math.max(paidIn?.cvaeCents ?? 0, 0))
  const chamber = input.additionalTaxExempt === true ? null : chamberTaxLaw(year, dueCents)
  const chamberTaxCents = input.additionalTaxExempt === true ? 0 : chamber ? euro(chamber.taxCents) : null
  const chamberPaid = euro(Math.max(paidIn?.additionalTaxCents ?? 0, 0))
  // The contribution complémentaire is due on the CVAE of 2025 only, settled on 5 May 2026 (loi n° 2025-127, art. 62, V, B and F)
  const compl = year === 2025 ? complementaryOn(2025, dueCents, '2026-05-05') : null
  const complementaryCents = compl ? euro(compl.contributionCents) : 0
  const complPaid = euro(Math.max(paidIn?.complementaryCents ?? 0, 0))
  const n = chamberTaxCents === null ? null : pos(dueCents - paid) + pos(chamberTaxCents - chamberPaid) + pos(complementaryCents - complPaid)
  const o = chamberTaxCents === null ? null : pos(paid - dueCents) + pos(chamberPaid - chamberTaxCents) + pos(complPaid - complementaryCents)
  return {
    valueAddedCents: valueAdded,
    capCents,
    valueAddedKeptCents: kept,
    ratePercent: decimalOf(c.taux),
    grossCents: gross,
    beforeReductionCents: beforeReduction,
    dueCents,
    balanceCents: pos(dueCents - paid),
    excessCents: pos(paid - dueCents),
    chamberTaxCents,
    chamberBalanceCents: chamberTaxCents === null ? null : pos(chamberTaxCents - chamberPaid),
    chamberExcessCents: chamberTaxCents === null ? null : pos(chamberPaid - chamberTaxCents),
    complementaryCents,
    complementaryBalanceCents: pos(complementaryCents - complPaid),
    complementaryExcessCents: pos(complPaid - complementaryCents),
    toPayCents: n === null || o === null ? null : pos(n - o),
    overpaidCents: n === null || o === null ? null : pos(o - n),
  }
}

type LawSettlement = NonNullable<ReturnType<typeof settlementOfLaw>>

// LAW-MISSING: the box layout of the relevé 1329-AC (F = 50 % of E less the dégrèvement, I = F - G - H) for the years @kledg/law holds no relevé of (it holds 2025 and 2026); boxes B to E come from settlementOfLaw (CGI art. 1586 sexies and 1586 quater)
/** Boxes B to F as `settlementOfLaw` gives them, shared by the liquidation and the instalments. */
function baseOfLaw(law: LawSettlement, noValueAddedCap = false): Base {
  const capCents = noValueAddedCap ? 0 : (law.capCents ?? 0)
  return {
    ratePercent: law.ratePercent,
    reliefCents: law.grossCents - law.beforeReductionCents,
    producedCents: law.valueAddedCents,
    capCents,
    capped: !noValueAddedCap && law.valueAddedCents > capCents,
    keptCents: law.valueAddedKeptCents,
    grossCents: law.grossCents,
    beforeReductionCents: law.beforeReductionCents,
  }
}

/** Boxes B to E of a reference of the relevé, from `settlementOfLaw`; null when the law holds no rule for the year. */
function baseOf(year: number, figures: CvaeReference, noValueAddedCap = false): Base | null {
  const law = settlementOfLaw({ year, ...figures, noValueAddedCap })
  return law ? baseOfLaw(law, noValueAddedCap) : null
}

/** Boxes B to E as a form of @kledg/law gives them (1329-DEF or 1329-AC of the year), in whole euros; the dégrèvement from `Cgi_1586_quater.tauxCvae`. */
function baseOfForm(year: number, turnoverAnnualCents: number, form: { boxB: number; boxC: number; boxD: number; boxE: number }, noValueAddedCap = false): Base | null {
  const law = rateLaw(year, roundToEuro(turnoverAnnualCents, year))
  if (!law) return null
  const rate = { reliefCents: centsOf(law.degrevement) }
  const producedCents = form.boxC * 100
  const capCents = form.boxD * 100
  const capped = !noValueAddedCap && producedCents > capCents
  const grossCents = Math.max(form.boxE, 0) * 100
  return { ratePercent: form.boxB, reliefCents: rate.reliefCents, producedCents, capCents, capped, keptCents: capped ? capCents : producedCents, grossCents, beforeReductionCents: Math.max(grossCents - rate.reliefCents, 0) }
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
  /** The turnover up to which the rate is nil (CGI art. 1586 quater, I, a, `Cgi_1586_quater.tauxCvae`), null when the year is not in force. */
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
  /** The liquidation through the instalments paid (boxes I2 to O, lines 27 and 28 of the 1329-DEF). */
  settlement: CvaeSettlement
}

/** One tax of the liquidation: due (I1, J1, L1), instalments paid (I2, J2, L2), balance to pay (I3, J3, L3), excess (I4, J4, L4); in cents, whole euros. */
export interface CvaeSettlementPart {
  dueCents: number
  paidCents: number
  balanceCents: number
  excessCents: number
}

/**
 * The 1329-DEF carried through the instalments paid (CGI art. 1679 septies,
 * last paragraph): the balance is paid with the declaration, an excess is
 * refunded within sixty days, less the other direct taxes due. In cents,
 * whole euros as the form prints them.
 */
export interface CvaeSettlement {
  cvae: CvaeSettlementPart
  /** Null when Kledg does not hold the rate of the taxe additionnelle of the year. */
  additionalTax: CvaeSettlementPart | null
  complementary: CvaeSettlementPart
  /** Box M: the instalments paid, I2 + J2 + L2. */
  instalmentsPaidCents: number
  /** Box N (I3 + J3 + L3) and box O (I4 + J4 + L4). */
  totalBalanceCents: number
  totalExcessCents: number
  /** Line 27: what is left to pay with the 1329-DEF (N - O); line 28: the excess refunded (O - N). */
  toPayCents: number
  refundCents: number
  /** The boxes come from the 1329-DEF of @kledg/law (millésimes 2024 and 2025), else from `settlementOfLaw`, which rounds every box to the euro as the form. */
  fromForm: boolean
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
  // LAW-IN-KLEDG: the millésimes of the 1329-DEF held, the year of the CVAE to its module (1329-DEF-SD 2024 and 2025)
  const mod =
    input.year === 2024
      ? { liquidation: Cvae1329def2024.liquidation, lignesDeLaDeclaration: Cvae1329def2024.lignesDeLaDeclaration }
      : input.year === 2025
        ? { liquidation: Cvae1329def2025.liquidation, lignesDeLaDeclaration: Cvae1329def2025.lignesDeLaDeclaration }
        : null
  if (!mod) return null
  const paid = input.instalmentsPaid
  const args = {
    ...cvaeFormIn(formFigures(input, input.year)),
    acomptesCvaeIn: money(paid ? Math.max(paid.cvaeCents, 0) : 0, 'cvaeInstalmentsCents'),
    acomptesTaxeAdditionnelleIn: money(paid ? Math.max(paid.additionalTaxCents, 0) : 0, 'additionalTaxInstalmentsCents'),
    acompteContributionComplementaireIn: money(paid ? Math.max(paid.complementaryCents, 0) : 0, 'complementaryContributionInstalmentCents'),
    caseJ0In: input.additionalTaxExempt ?? false,
  }
  const r = mod.liquidation(args)
  const l = mod.lignesDeLaDeclaration(args)
  const keys = ['01', '02', '03', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24', '25', '26'] as const
  const lines: Record<string, number> = { ...Object.fromEntries(keys.map((k) => [k, euros(l[`ligne${k}`])])), '04': hundredths(l.ligne04) }
  return {
    millesime: input.year,
    boxB: hundredths(r.cadreB), boxC: euros(r.cadreC), boxD: euros(r.cadreD), boxE: euros(r.cadreE),
    boxI1: euros(r.cadreI1), boxI2: euros(r.cadreI2), boxI3: euros(r.cadreI3), boxI4: euros(r.cadreI4),
    boxJ1: euros(r.cadreJ1), boxJ2: euros(r.cadreJ2), boxJ3: euros(r.cadreJ3), boxJ4: euros(r.cadreJ4),
    boxL1: euros(r.cadreL1), boxL2: euros(r.cadreL2), boxL3: euros(r.cadreL3), boxL4: euros(r.cadreL4),
    boxM: euros(r.cadreM), boxN: euros(r.cadreN), boxO: euros(r.cadreO), line27: euros(r.ligne27), line28: euros(r.ligne28),
    lines,
    boxK0: l.caseK0,
  }
}

/** The threshold of the nil rate of a year (CGI art. 1586 quater, I, a), null when the year is not in force. */
export function cvaeZeroRateBelowCents(year: number): number | null {
  if (cvaeYearStatus(year) !== 'in-force') return null
  // The first band of the scale is the nil rate (art. 1586 quater, I, a).
  const scale = rateLaw(year, 0)
  return scale ? centsOf(scale.seuilTauxNul) : null
}

/**
 * The settlement of a year without CVAE (not in force, or nothing due): each
 * instalment paid comes back as an excess (line 28). In cents, whole euros.
 */
function nothingDueSettlement(paid: CvaeInstalmentsPaid | undefined, additionalTaxHeld: boolean, year: number): CvaeSettlement {
  const euro = (cents: number) => Math.max(roundToEuro(cents, year), 0)
  const refunded = (paidCents: number): CvaeSettlementPart => ({ dueCents: 0, paidCents, balanceCents: 0, excessCents: paidCents })
  const cvaePart = refunded(euro(paid?.cvaeCents ?? 0))
  const additionalPart = refunded(euro(paid?.additionalTaxCents ?? 0))
  const complementary = refunded(euro(paid?.complementaryCents ?? 0))
  const excess = cvaePart.excessCents + additionalPart.excessCents + complementary.excessCents
  return { cvae: cvaePart, additionalTax: additionalTaxHeld ? additionalPart : null, complementary, instalmentsPaidCents: excess, totalBalanceCents: 0, totalExcessCents: excess, toPayCents: 0, refundCents: excess, fromForm: false }
}

/**
 * The settlement of `settlementOfLaw` as Kledg shows it: each box in whole
 * euros as the law rounds it. The instalments paid of a box are its due plus
 * its excess less its balance; boxes M, N and O are the sums of the boxes.
 * Without the rate of the taxe additionnelle (the law gives none for 2018
 * and 2019) what was paid for it comes back as an excess.
 */
function settlementOfLawBoxes(law: LawSettlement, additionalTaxHeld: boolean, paidAdditionalTaxCents: number, year: number): CvaeSettlement {
  const part = (dueCents: number, balanceCents: number, excessCents: number): CvaeSettlementPart => ({ dueCents, paidCents: dueCents - balanceCents + excessCents, balanceCents, excessCents })
  const cvaePart = part(law.dueCents, law.balanceCents, law.excessCents)
  const chamberGiven = law.chamberTaxCents !== null && law.chamberBalanceCents !== null && law.chamberExcessCents !== null
  const lawChamber = chamberGiven ? part(law.chamberTaxCents as number, law.chamberBalanceCents as number, law.chamberExcessCents as number) : null
  const chamberPaid = Math.max(roundToEuro(paidAdditionalTaxCents, year), 0)
  const additionalTax = additionalTaxHeld ? lawChamber : null
  const complementary = part(law.complementaryCents, law.complementaryBalanceCents, law.complementaryExcessCents)
  const parts = [cvaePart, additionalTax ?? { dueCents: 0, paidCents: chamberPaid, balanceCents: 0, excessCents: chamberPaid }, complementary]
  const totalBalanceCents = parts.reduce((sum, p) => sum + p.balanceCents, 0)
  const totalExcessCents = parts.reduce((sum, p) => sum + p.excessCents, 0)
  return {
    cvae: cvaePart,
    additionalTax,
    complementary,
    instalmentsPaidCents: parts.reduce((sum, p) => sum + p.paidCents, 0),
    totalBalanceCents,
    totalExcessCents,
    toPayCents: additionalTax && law.toPayCents !== null ? law.toPayCents : Math.max(totalBalanceCents - totalExcessCents, 0),
    refundCents: additionalTax && law.overpaidCents !== null ? law.overpaidCents : Math.max(totalExcessCents - totalBalanceCents, 0),
    fromForm: false,
  }
}

/** The settlement as the 1329-DEF of @kledg/law fills it (boxes I1 to O, lines 27 and 28, whole euros). */
function settlementOfForm(form: NonNullable<ReturnType<typeof liquidationForm>>, additionalTaxHeld: boolean): CvaeSettlement {
  const c = (euros: number) => euros * 100
  const of = (due: number, paid: number, balance: number, excess: number): CvaeSettlementPart => ({ dueCents: c(due), paidCents: c(paid), balanceCents: c(balance), excessCents: c(excess) })
  return {
    cvae: of(form.boxI1, form.boxI2, form.boxI3, form.boxI4),
    additionalTax: additionalTaxHeld ? of(form.boxJ1, form.boxJ2, form.boxJ3, form.boxJ4) : null,
    complementary: of(form.boxL1, form.boxL2, form.boxL3, form.boxL4),
    instalmentsPaidCents: c(form.boxM),
    totalBalanceCents: c(form.boxN),
    totalExcessCents: c(form.boxO),
    toPayCents: c(form.line27),
    refundCents: c(form.line28),
    fromForm: true,
  }
}

export function computeCvae(input: CvaeInput): CvaeComputation {
  const status = cvaeYearStatus(input.year)
  const liability = status === 'in-force' ? Cgi1586ter.assujettissement({ dateAppreciationIn: date(yearStart(input.year)), chiffreAffairesIn: money(input.turnoverAnnualCents, 'turnoverCents') }) : null
  const declarationRequired = liability ? liability.soumise : false
  const declarationThresholdCents = liability ? centsOf(liability.seuil) : null
  const zeroRateBelowCents = cvaeZeroRateBelowCents(input.year)
  // The boxes of the 1329-DEF of the year when the law holds it, else `settlementOfLaw` laid out as the form
  const form = status === 'in-force' ? liquidationForm(input) : null
  const exemptionsCents = Math.max(roundToEuro(input.exemptionsCents ?? 0, input.year), 0)
  const reductionCents = Math.max(roundToEuro(input.reductionCents ?? 0, input.year), 0)
  const firstLaw = status === 'in-force' && !form ? settlementOfLaw(input) : null
  // Until 2023 the minimum applied to a company "dont la valeur ajoutée n'était pas intégralement exonérée" (notice of
  // the 1329-DEF 2025, box I1): Kledg reads a box G covering the whole of box F as a value added wholly exempt.
  const whollyExemptOf = (base: Base) => exemptionsCents > 0 && exemptionsCents >= base.beforeReductionCents
  const lawSettled = firstLaw && whollyExemptOf(baseOfLaw(firstLaw, input.noValueAddedCap)) ? settlementOfLaw(input, true) : firstLaw
  const base = status !== 'in-force' ? null : form ? baseOfForm(input.year, input.turnoverAnnualCents, form, input.noValueAddedCap) : lawSettled ? baseOfLaw(lawSettled, input.noValueAddedCap) : null
  const additionalTaxRateLabel = cvaeAdditionalTaxRateLabel(input.year)
  const additionalTaxExempt = input.additionalTaxExempt === true
  const additionalTaxHeld = additionalTaxRateLabel !== null
  const form1329Def = form ? { millesime: form.millesime, lines: form.lines, boxK0: form.boxK0 } : null
  const nothing = { rateLabel: percentLabel(0), ratePercent: 0, grossCents: 0, degrevementCents: 0, exemptionsCents: 0, reductionCents: 0, cvaeCents: 0, franchise: false, minimumApplied: false, complementaryCents: 0, totalCents: 0, totalWithAdditionalTaxCents: 0, additionalTaxExempt, form1329Def }
  if (!base) {
    const beforeCapCents = roundToEuro(input.valueAddedCents, input.year)
    const settlement = nothingDueSettlement(input.instalmentsPaid, false, input.year)
    return { year: input.year, status, declarationRequired, declarationThresholdCents, taxable: false, zeroRateBelowCents, valueAdded: { beforeCapCents, capCents: 0, capped: false, cents: beforeCapCents }, ...nothing, additionalTaxCents: null, additionalTaxRateLabel: null, settlement }
  }
  const valueAdded = { beforeCapCents: base.producedCents, capCents: base.capCents, capped: base.capped, cents: base.keptCents }
  const settlementOf = () => (form ? settlementOfForm(form, additionalTaxHeld) : lawSettled === null ? null : settlementOfLawBoxes(lawSettled, additionalTaxHeld, input.instalmentsPaid?.additionalTaxCents ?? 0, input.year))
  // Until 2023 the cotisation minimum of art. 1586 septies is due above 500 000 € of turnover, even when the rate rounds to nil (`Cgi_1586_septies.cotisationDue`)
  const minimumOnNothing = dueLaw(input.year, roundToEuro(input.turnoverAnnualCents, input.year), 0)
  const taxable = declarationRequired && (base.ratePercent > 0 || (minimumOnNothing?.minimumApplique ?? false))
  if (!taxable) {
    const additionalTaxCents = additionalTaxHeld ? 0 : null
    // Instalments paid on a year that owes no CVAE come back as an excess (line 28)
    const settlement = settlementOf() ?? nothingDueSettlement(input.instalmentsPaid, additionalTaxHeld, input.year)
    return { year: input.year, status, declarationRequired, declarationThresholdCents, taxable, zeroRateBelowCents, valueAdded, ...nothing, additionalTaxCents, additionalTaxRateLabel, settlement }
  }
  // Box F: the dégrèvement never makes the CVAE negative.
  const degrevementCents = base.grossCents - base.beforeReductionCents
  // Boxes G and H, then I1 = F - G - H (never negative).
  const net = Math.max(base.beforeReductionCents - exemptionsCents - reductionCents, 0)
  // CGI art. 1586 septies (@kledg/law `Cgi_1586_septies.cotisationDue`): raised to the cotisation minimum until 2023 unless the value added
  // is wholly exempt, nothing due under the franchise of 63 € from 2024.
  const whollyExempt = whollyExemptOf(base)
  const due = dueLaw(input.year, roundToEuro(input.turnoverAnnualCents, input.year), net, whollyExempt)
  if (!due) throw new Error(`CGI art. 1586 septies: no rule for ${input.year}`)
  const franchise = due.franchise && net > 0
  const minimumApplied = due.minimumApplique
  // Boxes I1, J1 (taxe additionnelle) and L1 (contribution complémentaire of 2025): the form's when the law holds it, else `settlementOfLaw`
  const settlement = settlementOf() ?? nothingDueSettlement(input.instalmentsPaid, additionalTaxHeld, input.year)
  const cvaeCents = settlement.cvae.dueCents
  const additionalTaxCents = !additionalTaxHeld ? null : additionalTaxExempt ? 0 : (settlement.additionalTax?.dueCents ?? null)
  const complementaryCents = settlement.complementary.dueCents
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
    settlement,
  }
}

export interface CvaeAcomptes {
  /** Null when the CVAE of the year before is not known. */
  due: boolean | null
  /** Box L of the relevé 1329-AC of June: the first instalment of CVAE, to the euro; null when it cannot be computed. */
  eachCents: number | null
  /** Box M: taxe additionnelle on the first instalment; null when the rate of the year is not held. */
  additionalTaxCents: number | null
  /** Box P: what the relevé of June asks, CVAE and taxe additionnelle. */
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
   * 2025 of September (L x 2 x 47,4 %, @kledg/law `releveDAcompte` of the Cvae1329ac modules).
   * Null the other years and when the instalments cannot be computed.
   */
  complementaryCents: number | null
  /** The day the instalment of the contribution complémentaire is due (`Loi_2025_127_62.contributionComplementaire`); null with `complementaryCents`. */
  complementaryDueOn: string | null
  /** The relevé 1329-AC of June as @kledg/law fills it (2025 and 2026): its numbered lines 01 to 18 in whole euros (04 in percent) and box N0; null for another year. */
  form1329Ac: { millesime: number; lines: Record<string, number>; boxN0: boolean } | null
  /** The relevé of 15 September, with the adjustment of the first instalment (boxes J and K); null when the instalments cannot be computed. */
  second: CvaeSecondInstalment | null
}

/** The relevé 1329-AC of September (CGI art. 1679 septies), in cents, whole euros. */
export interface CvaeSecondInstalment {
  /**
   * The value added of the declaration of results required on 15 September
   * is not the one the June relevé used: box I is computed on the newer one
   * and boxes J or K adjust the first instalment.
   */
  adjusted: boolean
  /** Box I: the instalment due on the value added of the last declaration required on 15 September. */
  dueCents: number
  /** Box J: what the first instalment paid lacks (I of September above L of June); box K: what it paid too much. Never both. */
  increaseCents: number
  decreaseCents: number
  /** Box L: I + J - K, never negative. */
  eachCents: number
  /** Box M; null when the rate of the year is not held. */
  additionalTaxCents: number | null
  /** Box P. */
  totalCents: number
  dispensed: boolean
  dispenseNotChecked: boolean
  /** The relevé of September as @kledg/law fills it (2025 and 2026); null for another year. */
  form1329Ac: { millesime: number; lines: Record<string, number>; boxN0: boolean } | null
}

/**
 * The instalments of a year paid, `paidCents` in all, split between the CVAE
 * (box I2 of the 1329-DEF), the taxe additionnelle (J2) and the contribution
 * complémentaire (L2) in the proportion of what the relevés of the year ask:
 * box L and box M of June and of September, and box O. Without a relevé
 * computed, all goes to the CVAE. Each part to the cent, the CVAE taking the
 * rounding.
 */
export function splitCvaeInstalmentsPaid(paidCents: number, acomptes: Pick<CvaeAcomptes, 'eachCents' | 'additionalTaxCents' | 'complementaryCents'> & { second?: Pick<CvaeSecondInstalment, 'eachCents' | 'additionalTaxCents'> | null }): CvaeInstalmentsPaid {
  const paid = Math.max(paidCents, 0)
  const second = acomptes.second ?? { eachCents: acomptes.eachCents ?? 0, additionalTaxCents: acomptes.additionalTaxCents }
  const cvaePart = Math.max(acomptes.eachCents ?? 0, 0) + Math.max(second.eachCents, 0)
  const additionalPart = Math.max(acomptes.additionalTaxCents ?? 0, 0) + Math.max(second.additionalTaxCents ?? 0, 0)
  const complementaryPart = Math.max(acomptes.complementaryCents ?? 0, 0)
  const expected = cvaePart + additionalPart + complementaryPart
  if (expected === 0) return { cvaeCents: paid, additionalTaxCents: 0, complementaryCents: 0 }
  const additionalTaxCents = Math.round((paid * additionalPart) / expected)
  const complementaryCents = Math.round((paid * complementaryPart) / expected)
  return { cvaeCents: paid - additionalTaxCents - complementaryCents, additionalTaxCents, complementaryCents }
}

const NO_ACOMPTE = { eachCents: null, additionalTaxCents: null, totalCents: null, dispensed: false, dispenseNotChecked: false, complementaryCents: null, complementaryDueOn: null, form1329Ac: null, second: null } as const

/** The figures of a declaration of results the relevés take: turnover, turnover over twelve months, value added. */
export type CvaeReference = Pick<CvaeInput, 'turnoverCents' | 'turnoverAnnualCents' | 'valueAddedCents'>

/** What the user ticks or enters on the relevé 1329-AC of a year: boxes D0, G, H and M0. */
export interface CvaeAcompteOptions {
  noValueAddedCap?: boolean
  /** Box G of each relevé. */
  exemptionsCents?: number
  /** Box H of each relevé. */
  reductionCents?: number
  additionalTaxExempt?: boolean
  /**
   * The figures of the declaration of results required on 15 September
   * when it is not the one of `reference` (a declaration filed between the
   * two instalments, CGI art. 1679 septies, third paragraph): the second
   * instalment is computed on it and adjusts the first (boxes J and K).
   */
  secondReference?: CvaeReference | null
}

/**
 * Boxes J and K of the relevé 1329-AC of September (CGI art. 1679 septies, fourth paragraph; @kledg/law
 * `Cgi_1679_septies.ajustementSecondAcompte`): the second instalment due on the newer value added (box I, half the CVAE of
 * the year on it) set against the first instalment paid (box L of June). Box L of September is I + J - K, never
 * negative. Null when the law holds no rule for the year.
 */
export function firstInstalmentAdjustment(year: number, previousCvaeCents: number, firstPaidCents: number, secondDueCents: number): { increaseCents: number; decreaseCents: number; secondInstalmentCents: number } | null {
  if (!textInForce(Cgi1679septies, yearStart(year))) return null
  const law = Cgi1679septies.ajustementSecondAcompte({
    dateAppreciationIn: date(yearStart(year)),
    cotisationAnneePrecedenteIn: money(previousCvaeCents, 'previousYearCvaeCents'),
    cotisationDeReferenceSecondAcompteIn: money(secondDueCents * 2, 'secondReferenceCvaeCents'),
    premierAcompteVerseIn: money(firstPaidCents, 'firstInstalmentPaidCents'),
  })
  return { increaseCents: centsOf(law.augmentation), decreaseCents: centsOf(law.diminution), secondInstalmentCents: centsOf(law.secondAcompte) }
}

/**
 * The two instalments of `year` (1329-AC, art. 1679 septies): due when the
 * CVAE of the year before exceeds the threshold (1 500 € since 2021), each
 * 50 % of the CVAE computed with the scale of the year on the value added
 * of the last declaration of results required on the day of the
 * instalment (`reference` for June, `options.secondReference` for
 * September when a newer declaration was required in between), after the
 * dégrèvement, less the exemptions and the réduction supplémentaire of the
 * relevé (boxes G and H), plus the taxe additionnelle unless the company is
 * exempt (box M0); the September relevé adjusts the first instalment
 * (boxes J and K); no payment when the total of a relevé is 750 € at most
 * (2025 and 2026). None after the abolition.
 */
export function cvaeAcomptes(year: number, previousCvaeCents: number | null, reference: CvaeReference | null, options: CvaeAcompteOptions = {}): CvaeAcomptes {
  if (cvaeYearStatus(year) !== 'in-force') return { due: false, ...NO_ACOMPTE }
  if (previousCvaeCents === null) return { due: null, ...NO_ACOMPTE }
  if (!textInForce(Cgi1679septies, yearStart(year))) return { due: null, ...NO_ACOMPTE }
  const law = Cgi1679septies.acomptesCvae({ dateAppreciationIn: date(yearStart(year)), cotisationAnneePrecedenteIn: money(previousCvaeCents, 'previousYearCvaeCents'), cotisationDeReferenceIn: money(0) })
  if (!law.acomptesDus) return { due: false, ...NO_ACOMPTE }
  const secondReference = options.secondReference ?? null
  const boxes = { noValueAddedCap: options.noValueAddedCap, exemptionsCents: options.exemptionsCents, reductionCents: options.reductionCents, additionalTaxExempt: options.additionalTaxExempt }
  // The relevé of the year, when @kledg/law holds it (1329-AC-SD 2025 and 2026): boxes I to P, line 19 that
  // dispenses an instalment of 750 € at most, and in 2025 box O of the relevé of September, the single
  // instalment of the contribution complémentaire (L x 2 x 47,4 %, loi n° 2025-127, art. 62, V, F).
  const releveOf = (figures: CvaeReference, period: 'june' | 'september', adjustment?: { increaseCents: number; decreaseCents: number }) =>
    releve1329Ac(year, { ...cvaeFormIn(formFigures({ ...figures, ...boxes }, year)), augmentationIn: money(adjustment?.increaseCents ?? 0, 'increaseCents'), diminutionIn: money(adjustment?.decreaseCents ?? 0, 'decreaseCents'), caseM0In: boxes.additionalTaxExempt ?? false }, period)
  const releve = reference ? releveOf(reference, 'june') : null
  const additionalTaxHeld = cvaeAdditionalTaxRateLabel(year) !== null
  if (releve && reference) {
    // September: box I on the value added of the declaration required on 15 September, then J or K against box L of June
    const septemberFigures = secondReference ?? reference
    const unadjusted = releveOf(septemberFigures, 'september')
    const lawAdjustment = secondReference && unadjusted ? firstInstalmentAdjustment(year, previousCvaeCents, releve.boxL * 100, unadjusted.boxI * 100) : null
    const adjustment = lawAdjustment ? { increaseCents: lawAdjustment.increaseCents, decreaseCents: lawAdjustment.decreaseCents } : { increaseCents: 0, decreaseCents: 0 }
    const september = unadjusted && (adjustment.increaseCents > 0 || adjustment.decreaseCents > 0) ? releveOf(septemberFigures, 'september', adjustment) : unadjusted
    // The contribution complémentaire is computed on the CVAE kept for the second instalment (V, F): twice box L of September.
    const complementary = september ? complementaryOn(year, september.boxL * 2 * 100) : null
    const additionalTaxCents = additionalTaxHeld ? releve.boxM * 100 : null
    const second: CvaeSecondInstalment | null = september
      ? {
          adjusted: secondReference !== null,
          dueCents: september.boxI * 100,
          increaseCents: adjustment.increaseCents,
          decreaseCents: adjustment.decreaseCents,
          eachCents: september.boxL * 100,
          additionalTaxCents: additionalTaxHeld ? september.boxM * 100 : null,
          totalCents: additionalTaxHeld ? september.boxP * 100 : september.boxL * 100,
          dispensed: september.exempt,
          dispenseNotChecked: false,
          form1329Ac: { millesime: september.millesime, lines: september.lines, boxN0: september.boxN0 },
        }
      : null
    return {
      due: true,
      eachCents: releve.boxL * 100,
      additionalTaxCents,
      totalCents: additionalTaxCents === null ? releve.boxL * 100 : releve.boxP * 100,
      dispensed: releve.exempt,
      dispenseNotChecked: false,
      complementaryCents: september && complementary ? september.boxO * 100 : null,
      complementaryDueOn: september && complementary ? complementary.instalmentDueDate : null,
      form1329Ac: { millesime: releve.millesime, lines: releve.lines, boxN0: releve.boxN0 },
      second,
    }
  }
  // Other years: the rules of the articles laid out as the relevé
  const instalmentOf = (figures: CvaeReference | null): number | null => {
    const base = figures ? baseOf(year, figures, options.noValueAddedCap) : null
    if (!base) return null
    // Box F: (E - dégrèvement) x 50 %, nothing when E does not exceed the dégrèvement.
    const beforeReductionCents = shareToEuro(base.beforeReductionCents, 50, 100, year)
    // Box I: F - G - H, never negative.
    return Math.max(beforeReductionCents - Math.max(roundToEuro(options.exemptionsCents ?? 0, year), 0) - Math.max(roundToEuro(options.reductionCents ?? 0, year), 0), 0)
  }
  const eachCents = instalmentOf(reference)
  if (eachCents === null) return { due: true, ...NO_ACOMPTE }
  const taxOn = (cents: number) => (!additionalTaxHeld ? null : options.additionalTaxExempt ? 0 : additionalTaxOn(year, cents))
  const additionalTaxCents = taxOn(eachCents)
  const totalCents = eachCents + (additionalTaxCents ?? 0)
  // September: box I on the newer value added, then J or K; box L = I + J - K
  const secondDue = secondReference ? instalmentOf(secondReference) : eachCents
  const lawAdjustment = secondReference && secondDue !== null ? firstInstalmentAdjustment(year, previousCvaeCents, eachCents, secondDue) : null
  const adjustment = lawAdjustment ? { increaseCents: lawAdjustment.increaseCents, decreaseCents: lawAdjustment.decreaseCents } : { increaseCents: 0, decreaseCents: 0 }
  const secondEach = lawAdjustment ? lawAdjustment.secondInstalmentCents : (secondDue ?? eachCents)
  const secondTax = taxOn(secondEach)
  const secondTotal = secondEach + (secondTax ?? 0)
  const ownComplementary = complementaryOn(year, secondEach * 2)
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
    second: {
      adjusted: secondReference !== null && secondDue !== null,
      dueCents: secondDue ?? eachCents,
      ...adjustment,
      eachCents: secondEach,
      additionalTaxCents: secondTax,
      totalCents: secondTotal,
      dispensed: false,
      dispenseNotChecked: secondTotal <= CVAE_INSTALMENT_DISPENSE_CENTS,
      form1329Ac: null,
    },
  }
}

/** Whose figures a relevé of `year` takes: the declaration of results of the fiscal years closed the year before, or of those closed in `year`. */
export interface CvaeInstalmentReferences {
  june: 'previous' | 'current'
  september: 'previous' | 'current'
  /** The day the declaration of results of the fiscal years closed in `year` is due (CGI art. 223, 1, `Cgi_223.delaiDeclaration`); null without a closed period. */
  currentDeclarationDueOn: string | null
}

/**
 * Which declaration of results each instalment of `year` is computed on:
 * "la valeur ajoutée mentionnée dans la dernière déclaration de résultat
 * exigée en application de l'article 53 A à la date du paiement des
 * acomptes" (CGI art. 1679 septies). The declaration of the fiscal years
 * closed in `year` is required on the day @kledg/law `Cgi_223.delaiDeclaration`
 * gives (second working day after 1 May for a closing on 31 December, three
 * months after the closing otherwise); before it, the one of the year
 * before. The days of the instalments are those of `Cgi_1679_septies.acomptesCvae`.
 * A period still running (an estimate) is never taken.
 */
export function cvaeInstalmentReferences(year: number, period: Pick<CvaePeriod, 'fiscalYears' | 'estimate'> | null): CvaeInstalmentReferences {
  const previous: CvaeInstalmentReferences = { june: 'previous', september: 'previous', currentDeclarationDueOn: null }
  const law = textInForce(Cgi1679septies, yearStart(year)) ? Cgi1679septies.acomptesCvae({ dateAppreciationIn: date(yearStart(year)), cotisationAnneePrecedenteIn: money(0), cotisationDeReferenceIn: money(0) }) : null
  const last = period && !period.estimate ? period.fiscalYears[period.fiscalYears.length - 1] : undefined
  if (!law || !last) return previous
  const rules = { firstDueOn: isoDate(law.datePremierAcompte), secondDueOn: isoDate(law.dateSecondAcompte) }
  if (textInForce(Cgi223, last.endDate) === null) return previous
  const due = isoDate(Cgi223.delaiDeclaration({ dateAppreciationIn: date(last.endDate) }).dateLimite)
  return { june: due <= rules.firstDueOn ? 'current' : 'previous', september: due <= rules.secondDueOn ? 'current' : 'previous', currentDeclarationDueOn: due }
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
 * The 1330-CVAE-SD of `year` (@kledg/law `chiffreDAffairesDeReference` of the Cvae1330 modules, millésime: the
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
  // LAW-IN-KLEDG: the millésimes of the 1330-CVAE-SD held (2025 and 2026), the year to its module
  const forms = { 2025: Cvae1330_2025.casesDeLaDeclaration, 2026: Cvae1330_2026.casesDeLaDeclaration } as const
  // The form of the year, else the nearest millésime held (a year before the first or after the last): the 1330 only reports the turnover and the value added
  const held = nearestHeldMillesime(year, (m) => m in forms)
  if (!held) return null
  const reference = { chiffreDAffairesIn: money(Math.max(input.months === null ? input.turnoverAnnualCents : input.turnoverCents, 0), 'turnoverCents'), dureeEnMoisIn: integer(input.months ?? 12, 'months') }
  const boxes = forms[held.millesime as keyof typeof forms]({
    dateDeCessationIn: absent,
    valeurAjouteeIn: money(input.valueAddedCents, 'valueAddedCents'),
    chiffresDAffairesDuGroupeIn: [],
    // The employees counted in the first establishment: the split is not Kledg's to make
    etablissementsIn: Array.from({ length: establishments }, (_, i) => ({ nombreDeSalaries: integer(i === 0 ? Math.max(input.employees, 0) : 0, 'employees') })),
    lieuxHorsDeLEntrepriseIn: [],
  })
  const ca2025 = held.millesime === 2025 ? Cvae1330_2025.chiffreDAffairesDeReference(reference) : null
  const ca = ca2025 ?? Cvae1330_2026.chiffreDAffairesDeReference(reference)
  return {
    millesime: held.millesime,
    requestedMillesime: held.requestedMillesime,
    published: held.millesime === year,
    boxA3: euros(ca.caseA3),
    boxA2: euros(boxes.caseA2),
    declarationRequired: ca.declarationObligatoire,
    automaticFullRelief: ca2025 ? ca2025.degrevementAutomatiqueTotal : null,
    employeeSplitRequired: boxes.repartitionDesSalariesDue,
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

/** The figures of `formFigures` as the boxes A1 to H the 1329-AC and the 1329-DEF modules take. */
function cvaeFormIn(f: ReturnType<typeof formFigures>) {
  return {
    chiffreDAffairesA1In: money(f.turnoverCents, 'turnoverCents'),
    periodeDifferenteDeDouzeMoisIn: f.actualTurnoverCents !== undefined,
    chiffreDAffairesReelA2In: money(f.actualTurnoverCents ?? 0, 'actualTurnoverCents'),
    membreDUnGroupeIn: false,
    chiffreDAffairesGroupeA3In: money(0),
    valeurAjouteeIn: money(f.addedValueCents, 'addedValueCents'),
    caseD0In: f.noAddedValueCap,
    exonerationsIn: money(f.exemptionsCents, 'exemptionsCents'),
    reductionSupplementaireIn: money(f.additionalReductionCents, 'additionalReductionCents'),
  }
}

/** A Catala amount of a form in whole euros; a rate of a form (box B, in percent) to the hundredth. */
const euros = (m: bigint) => cents(m) / 100
const hundredths = (d: Decimal) => Math.round(decimalOf(d) * 100) / 100

/**
 * The relevé d'acompte 1329-AC-SD of `year` with Kledg's figures, when
 * @kledg/law holds it (2025 and 2026): boxes B to P, line 19, the numbered
 * lines 01 to 18 in whole euros (04 in percent) and box N0; null for another
 * year. Only the relevé of 2025 has box O, due in September.
 */
function releve1329Ac(year: number, common: Cvae1329ac2026.ReleveDAcompteIn, period: 'june' | 'september') {
  // LAW-IN-KLEDG: the millésimes of the 1329-AC held, the year of the CVAE to its module (1329-AC-SD 2025 and 2026)
  const pair =
    year === 2025
      ? { r: Cvae1329ac2025.releveDAcompte({ ...common, acompteDeSeptembreIn: period === 'september' }), l: Cvae1329ac2025.lignesDuReleve({ ...common, acompteDeSeptembreIn: period === 'september' }) }
      : year === 2026
        ? { r: { ...Cvae1329ac2026.releveDAcompte(common), cadreO: money(0) }, l: Cvae1329ac2026.lignesDuReleve(common) }
        : null
  if (!pair) return null
  const { r, l } = pair
  const keys = ['01', '02', '03', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18'] as const
  return {
    millesime: year,
    boxB: hundredths(r.cadreB), boxC: euros(r.cadreC), boxD: euros(r.cadreD), boxE: euros(r.cadreE), boxF: euros(r.cadreF),
    boxI: euros(r.cadreI), boxL: euros(r.cadreL), boxM: euros(r.cadreM), boxO: euros(r.cadreO), boxP: euros(r.cadreP),
    exempt: r.dispenseDePaiement,
    line19: euros(r.ligne19),
    lines: { ...Object.fromEntries(keys.map((k) => [k, euros(l[`ligne${k}`])])), '04': hundredths(l.ligne04) } as Record<string, number>,
    boxN0: l.caseN0,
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
  const cap = cetCapLaw(year, 0, 0, 0, 0)
  return cap ? Math.round(decimalOf(cap.taux) * 1000) : null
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
  const cap = cetCapLaw(year, valueAddedCents, cfeCents, cvaeCents, minimumCfeCents)
  if (!cap) return null
  return { rate: Math.round(decimalOf(cap.taux) * 1000), ceilingCents: centsOf(cap.plafond), excessCents: centsOf(cap.degrevement) }
}

/** The plafonnement of CGI art. 1647 B sexies (@kledg/law `Cgi_1647_b_sexies.plafonnement`) of `year`; null without a version for the year. */
function cetCapLaw(year: number, valueAddedCents: number, cfeCents: number, cvaeCents: number, minimumCfeCents: number) {
  if (!textInForce(Cgi1647bsexies, yearStart(year))) return null
  return Cgi1647bsexies.plafonnement({
    dateAppreciationIn: date(yearStart(year)),
    valeurAjouteeIn: money(valueAddedCents, 'valueAddedCents'),
    cotisationFonciereIn: money(cfeCents, 'cfeCents'),
    cotisationValeurAjouteeIn: money(cvaeCents, 'cvaeCents'),
    cotisationMinimumIn: money(minimumCfeCents, 'minimumCfeCents'),
  })
}
