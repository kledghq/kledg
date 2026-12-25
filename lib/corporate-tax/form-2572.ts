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
 *   typed on the worksheet; its versements anticipés (III-A04) are those
 *   due for the exercice on the IS of the exercice before, taken out of the
 *   payments recorded (the relevé 2571-SD pays both with one amount), and
 *   box 03 is the balance `socialContributionBalance` gives (CGI art. 1668
 *   D, I), paid with the IS balance;
 * - V (2026 form): the contribution exceptionnelle of large companies, its
 *   turnover, base and rate (`exceptionalContribution`, compute.ts) when the
 *   company is liable, and its advance payment when the user typed it
 *   (V-A07, manual kind exceptional-advance-paid);
 * - IV: the rents subject to the contribution sur les revenus locatifs (the
 *   premises let, rental-income.ts, or the rents typed) and what was paid
 *   of it (IV-A03): the part of the payments of the acomptes that is line
 *   B01 (recorded with the payment, else the B01 of the last relevé due,
 *   acomptes.ts contributionsPaid), taken out of the IS paid like the
 *   contribution sociale, plus what the user typed as paid apart.
 * A refundable credit above the tax shows no excess here (box 06 is the
 * excess of payments): its refund is asked on form 2573-SD.
 * Not fed: I-A03 and I-A04 (long-term gains taxed at 10 %, 15 % or 19 %),
 * the contribution of shipping companies under the tonnage tax (VI), the
 * surplus set against a later acompte (box 13).
 *
 * Sources: form https://www.impots.gouv.fr/sites/default/files/formulaires/2572-sd/2026/2572-sd_5285.pdf,
 * notice https://www.impots.gouv.fr/sites/default/files/formulaires/2572-sd/2026/2572-sd_5286.pdf.
 */

import { isBalance2572, isBalance2572LineCode, type IsBalance2572Line } from '@kledg/law'
import * as Cgi1668d from '@kledg/law/Cgi_1668_d'
import * as Cgi234quindecies from '@kledg/law/Cgi_234_quindecies'
import { cents, date, isoDate, money, percentOf, textInForce } from '@kledg/law/valeurs'
import { formatBp } from '@/lib/utils/law-format'
import { readNearestMillesime } from '@/lib/forms/millesime'
import { corporateTaxRates, LawNotHeldError, socialContributionRateBp } from './rules'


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
  /** Contribution sur les revenus locatifs paid for the exercice apart from the acomptes (typed), IV-A03; absent: none. */
  rentalContributionPaidCents?: number
  /** Part of `acomptesPaidCents` that paid the contribution sur les revenus locatifs (line B01 of the last relevé 2571-SD), IV-A03; absent: none. */
  rentalContributionInstalmentPaidCents?: number
  /** Foreign tax credits set off against the contribution sociale, III-A02 (code 19); absent: none. */
  socialContributionForeignCreditsCents?: number
  /** IS excluded from the calculation of the next acomptes (net long-term gains), II-E01 (code 38); absent: none. */
  excludedFromInstalmentsCents?: number
  /** Contribution sociale of the exercice and its versements anticipés paid, part of `acomptesPaidCents` (III-A04); absent: none paid. */
  socialContributionCents?: number
  socialContributionInstalmentsPaidCents?: number
  /** Contribution exceptionnelle (cadre V, form 2026): turnover brought to twelve months, base and rate, and the advance payment made with the last acompte as typed (V-A07; absent: none recorded); absent: not liable. */
  exceptional?: { turnoverCents: number; baseCents: number; ratePercent: number; paidCents?: number } | null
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
  /** Balance of the contribution sociale and its due day (CGI art. 1668 D, I, `socialContributionBalance`); null when @kledg/law holds no text for the closing. */
  socialContribution: { dueDate: string; balanceCents: number; excessCents: number; instalmentsPaidCents: number } | null
}

export function balance2572(input: Balance2572Input): Balance2572 | null {
  // The versements anticipés of the contribution sociale come out of the payments recorded, which pay the IS and them together
  const socialPaidCents = Math.min(Math.max(input.socialContributionInstalmentsPaidCents ?? 0, 0), Math.max(input.acomptesPaidCents, 0))
  const rentalInstalmentCents = Math.min(Math.max(input.rentalContributionInstalmentPaidCents ?? 0, 0), Math.max(input.acomptesPaidCents, 0) - socialPaidCents)
  const social =
    textInForce(Cgi1668d, input.closingDate) === null
      ? null
      : Cgi1668d.soldeDeLaContribution({ dateAppreciationIn: date(input.closingDate), contributionIn: money(Math.max(input.socialContributionCents ?? 0, 0)), versementsAnticipesPayesIn: money(socialPaidCents) })
  const exceptional = input.exceptional ?? null
  const feed = (millesime: number) =>
    isBalance2572({
      millesime,
      normalRateBaseCents: Math.max(input.normalRateBaseCents, 0),
      reducedRateBaseCents: Math.max(input.reducedRateBaseCents, 0),
      carriedCreditsCents: input.carriedCreditsCents.map((c) => Math.max(c, 0)),
      refundableCreditsCents: input.refundableCreditsCents.map((c) => Math.max(c, 0)),
      isPaidCents: Math.max(input.acomptesPaidCents, 0) - socialPaidCents - rentalInstalmentCents,
      socialContributionBaseCents: Math.max(input.socialContributionBaseCents, 0),
      socialContributionPaidCents: socialPaidCents,
      // Cadre V is on the form of 2026 and after only
      ...(exceptional && millesime >= 2026 ? { exceptionalTurnoverCents: Math.max(exceptional.turnoverCents, 0), exceptionalBaseCents: Math.max(exceptional.baseCents, 0), exceptionalRatePercent: exceptional.ratePercent, exceptionalPaidCents: Math.max(exceptional.paidCents ?? 0, 0) } : {}),
      rentalIncomeCents: Math.max(input.rentalIncomeCents ?? 0, 0),
      rentalContributionPaidCents: Math.max(input.rentalContributionPaidCents ?? 0, 0) + rentalInstalmentCents,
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
  const rental = Cgi234quindecies.contribution({ dateAppreciationIn: date(input.closingDate), baseIn: money(Math.max(input.rentalIncomeCents ?? 0, 0)) })
  if (!rental.applicable) throw new LawNotHeldError('la contribution sur les revenus locatifs (CGI, art. 234 quindecies)', input.closingDate)
  const rentalPercent = percentOf(rental.taux)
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
    ...(socialPaidCents > 0 ? [{ code: 'III-A04', label: 'Versements anticipés de contribution sociale', euros: Math.round(socialPaidCents / 100) }] : []),
    { code: '03', label: 'Contribution sociale à payer', euros: form.box03 },
    ...(form.box08 > 0 ? [{ code: '08', label: 'Excédent de contribution sociale', euros: form.box08 }] : []),
    { code: code('IVA02'), label: `Contribution sur les revenus locatifs de ${formatBp(Math.round(rentalPercent * 100))}`, euros: form.lineIVA02 },
    { code: printedLine('lineIVA03'), label: 'Contribution sur les revenus locatifs versée (acompte, moins les remboursements obtenus)', euros: form.lines.lineIVA03 },
    { code: '04', label: 'Contribution sur les revenus locatifs à payer', euros: form.box04 },
    { code: '09', label: 'Excédent de contribution sur les revenus locatifs', euros: form.box09 },
    ...(exceptional && form.lineVA04 !== undefined
      ? [
          { code: 'V-A01', label: 'Chiffre d’affaires de la contribution exceptionnelle', euros: form.lines.lineVA01 ?? 0 },
          { code: 'V-A04', label: `Contribution exceptionnelle sur les bénéfices des grandes entreprises (${String(exceptional.ratePercent).replace('.', ',')}\u00a0%)`, euros: form.lineVA04 },
          ...(exceptional.paidCents !== undefined ? [{ code: 'V-A07', label: 'Versement anticipé de la contribution exceptionnelle', euros: form.lines.lineVA07 ?? 0 }] : []),
          { code: 'A0', label: 'Contribution exceptionnelle à payer', euros: form.boxA0 ?? 0 },
          { code: 'A3', label: 'Excédent de contribution exceptionnelle', euros: form.boxA3 ?? 0 },
        ]
      : []),
    { code: '11', label: 'Montant total à payer', euros: form.box11 },
    { code: '12', label: 'Excédent total', euros: form.box12 },
  ]
  return {
    millesime: form.millesime,
    requestedMillesime: form.requestedMillesime,
    published,
    lines,
    toPayEuros: form.box11,
    excessEuros: form.box12,
    taxAfterCreditsEuros: form.lineIIC25,
    socialContribution: social ? { dueDate: isoDate(social.dateLimite), balanceCents: cents(social.solde), excessCents: cents(social.excedent), instalmentsPaidCents: socialPaidCents } : null,
  }
}
