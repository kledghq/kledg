/**
 * The relevé de solde 2572-SD line by line (docs/impot-societes.md): the
 * gross IS by rate, the credits set off in the order the form prints
 * (reductions that are neither carried nor refunded, then those carried
 * forward, then the refundable ones, each "dans la limite de l'impôt dû"),
 * the payments, then the contribution sociale and the contribution sur les
 * revenus locatifs, and the summary boxes. The arithmetic is the form's
 * (`isBalance2572` of @kledg/law, notice n° 2572-NOT-SD): each base and
 * each amount rounded to the nearest euro. Server side only (the law
 * package is not bundled for the browser); the page reads the result.
 *
 * What Kledg feeds it:
 * - I-A01 and I-A02: the profit taxed at 25 % and at 15 % of the worksheet;
 * - II-B: the mécénat reduction (carried forward five years when the IS
 *   cannot absorb it); II-C: the crédits d'impôt typed by the user, which
 *   Kledg cannot classify and takes as refundable;
 * - II-D01: the acomptes paid: those recorded on the worksheet, else the
 *   payments the books show on 444 (load-corporate-tax.service.ts); II-D02
 *   the balance of the IS after them, from the complementary lines of
 *   `isBalance2572`;
 * - II-E01: the IS on the net long-term gains, excluded from the next
 *   acomptes (CGI art. 1668, 1): the separate tax of the titres de
 *   participation typed on the worksheet (0 at the rate of 0 %);
 * - III: the base of the contribution sociale (the IS above the allowance)
 *   and the foreign tax credits set off against it (III-A02, code 19),
 *   typed on the worksheet; its versements anticipés are not recorded
 *   apart, so box 03 is the whole contribution;
 * - IV: the rents subject to the contribution sur les revenus locatifs and
 *   what was paid of it (IV-A03), when the caller gives them (Kledg does
 *   not know which rents are, nor which part of a 2571 payment is the CRL).
 * A refundable credit above the tax shows no excess here (box 06 is the
 * excess of payments): its refund is asked on form 2573-SD.
 * Not fed: I-A03 and I-A04 (long-term gains taxed at 10 %, 15 % or 19 %),
 * the exceptional contributions (V and VI: companies with a turnover of
 * 1 000 000 000 € or more, and shipping companies under the tonnage tax,
 * outside what Kledg covers), the surplus set against a later acompte
 * (box 13).
 *
 * Sources: form https://www.impots.gouv.fr/sites/default/files/formulaires/2572-sd/2026/2572-sd_5285.pdf,
 * notice https://www.impots.gouv.fr/sites/default/files/formulaires/2572-sd/2026/2572-sd_5286.pdf.
 */

import { isBalance2572, isBalance2572LineCode, rentalIncomeContribution, type IsBalance2572Line } from '@kledg/law'
import { formatBp } from '@/lib/utils/law-format'
import { readNearestMillesime } from '@/lib/forms/millesime'
import { corporateTaxRates, held, socialContributionRateBp } from './rules'


export interface Balance2572Input {
  /** Year the relevé is filed in (the form of a year serves the returns filed with it). */
  filingYear: number
  /** Closing day of the exercice: the rates the lines cite are those of that day. */
  closingDate: string
  normalRateBaseCents: number
  reducedRateBaseCents: number
  /** Reductions carried forward when the IS cannot absorb them (mécénat), II-B. */
  carriedCreditsCents: number[]
  /** Refundable credits, II-C. */
  refundableCreditsCents: number[]
  /** Acomptes paid for the exercice, II-D01. */
  acomptesPaidCents: number
  /** Base of the contribution sociale: the IS above the allowance (0 when exempt). */
  socialContributionBaseCents: number
  /** Rents subject to the contribution sur les revenus locatifs; absent: none. */
  rentalIncomeCents?: number
  /** Contribution sur les revenus locatifs paid for the exercice, IV-A03; absent: none. */
  rentalContributionPaidCents?: number
  /** Foreign tax credits set off against the contribution sociale, III-A02 (code 19); absent: none. */
  socialContributionForeignCreditsCents?: number
  /** IS excluded from the calculation of the next acomptes (net long-term gains), II-E01 (code 38); absent: none. */
  excludedFromInstalmentsCents?: number
}

export interface Balance2572Line {
  /** Line or box as printed on the form ("I-A01", "01"). */
  code: string
  label: string
  /** Whole euros. */
  euros: number
}

export interface Balance2572 {
  /** Millésime of the form used: that of the filing year (`requestedMillesime`), else the nearest one @kledg/law holds (`published` false; lib/forms/millesime.ts). */
  millesime: number
  requestedMillesime: number
  published: boolean
  lines: Balance2572Line[]
  /** Box 11 (to pay) and box 12 (excess), whole euros. */
  toPayEuros: number
  excessEuros: number
  /** The IS after the credits set off (II-C25), whole euros: the tax the acomptes pay. */
  taxAfterCreditsEuros: number
}

export function balance2572(input: Balance2572Input): Balance2572 | null {
  const feed = (millesime: number) =>
    isBalance2572({
      millesime,
      normalRateBaseCents: Math.max(input.normalRateBaseCents, 0),
      reducedRateBaseCents: Math.max(input.reducedRateBaseCents, 0),
      carriedCreditsCents: input.carriedCreditsCents.map((c) => Math.max(c, 0)),
      refundableCreditsCents: input.refundableCreditsCents.map((c) => Math.max(c, 0)),
      isPaidCents: Math.max(input.acomptesPaidCents, 0),
      socialContributionBaseCents: Math.max(input.socialContributionBaseCents, 0),
      rentalIncomeCents: Math.max(input.rentalIncomeCents ?? 0, 0),
      rentalContributionPaidCents: Math.max(input.rentalContributionPaidCents ?? 0, 0),
      socialContributionForeignCreditsCents: Math.max(input.socialContributionForeignCreditsCents ?? 0, 0),
      excludedFromInstalmentsCents: Math.max(input.excludedFromInstalmentsCents ?? 0, 0),
    })
  // The form of the filing year, else the nearest millésime @kledg/law holds (`published` false): its relevé comes out during that year
  const form = readNearestMillesime(input.filingYear, feed)
  if (!form) return null
  const published = form.millesime === form.requestedMillesime
  // The rates the lines cite, those of the closing day (CGI art. 219, I; 235 ter ZC; 234 quindecies)
  const rates = corporateTaxRates(input.closingDate)
  const socialBp = socialContributionRateBp(input.closingDate)
  const rentalPercent = held(rentalIncomeContribution({ asOf: input.closingDate, baseCents: Math.max(input.rentalIncomeCents ?? 0, 0) }), 'la contribution sur les revenus locatifs (CGI, art. 234 quindecies)', input.closingDate).ratePercent
  // The code the millésime prints for a line (`isBalance2572LineCode`): the 2572-SD 2025 has one more line in II-A and in II-C
  const millesime = form.millesime
  const code = (line: IsBalance2572Line) => {
    const printed = isBalance2572LineCode({ millesime, line })
    if (!printed.available) throw new RangeError(`No code of line ${line} on the 2572-SD ${millesime}`)
    return printed.code
  }
  // A line of `lines` of isBalance2572 as printed (lineIID02: II-D02), the millésimes 2025 and 2026 numbering it alike
  const printedLine = (key: `line${string}`) => key.slice(4).replace(/^([IV]+)([A-Z])/, '$1-$2')
  const lines: Balance2572Line[] = [
    { code: code('IA01'), label: `Impôt au taux normal de ${formatBp(rates.normalBp)}`, euros: form.lineIA01 },
    { code: code('IA02'), label: `Impôt au taux réduit de ${formatBp(rates.reducedBp)}`, euros: form.lineIA02 },
    { code: code('IA05'), label: 'Impôt sur les sociétés brut', euros: form.lineIA05 },
    { code: code('IIB22'), label: 'Créances reportables (dont réduction mécénat)', euros: form.lineIIB22 },
    { code: code('IIB23'), label: 'Impôt après créances reportables', euros: form.lineIIB23 },
    { code: code('IIC24'), label: 'Créances restituables', euros: form.lineIIC24 },
    { code: code('IIC25'), label: 'Impôt après créances restituables', euros: form.lineIIC25 },
    { code: code('IID01'), label: 'Acomptes versés', euros: form.lineIID01 },
    { code: printedLine('lineIID02'), label: 'Solde d’impôt sur les sociétés (positif à payer, négatif en excédent)', euros: form.lines.lineIID02 },
    { code: printedLine('lineIIE01'), label: 'Impôt exclu du calcul des acomptes (plus-values nettes à long terme)', euros: form.lines.lineIIE01 },
    { code: '01', label: 'Impôt sur les sociétés à payer', euros: form.box01 },
    { code: '06', label: 'Excédent d’impôt sur les sociétés', euros: form.box06 },
    { code: code('IIIA01'), label: `Contribution sociale de ${formatBp(socialBp)}`, euros: form.lineIIIA01 },
    { code: 'III-A02', label: 'Crédits d’impôt étrangers imputés sur la contribution sociale', euros: form.lines.line19 },
    { code: code('IIIA03'), label: 'Contribution sociale nette des crédits d’impôt étrangers', euros: form.lineIIIA03 },
    { code: '03', label: 'Contribution sociale à payer', euros: form.box03 },
    { code: code('IVA02'), label: `Contribution sur les revenus locatifs de ${formatBp(Math.round(rentalPercent * 100))}`, euros: form.lineIVA02 },
    { code: printedLine('lineIVA03'), label: 'Contribution sur les revenus locatifs versée (acompte, moins les remboursements obtenus)', euros: form.lines.lineIVA03 },
    { code: '04', label: 'Contribution sur les revenus locatifs à payer', euros: form.box04 },
    { code: '09', label: 'Excédent de contribution sur les revenus locatifs', euros: form.box09 },
    { code: '11', label: 'Montant total à payer', euros: form.box11 },
    { code: '12', label: 'Excédent total', euros: form.box12 },
  ]
  return { millesime: form.millesime, requestedMillesime: form.requestedMillesime, published, lines, toPayEuros: form.box11, excessEuros: form.box12, taxAfterCreditsEuros: form.lineIIC25 }
}
