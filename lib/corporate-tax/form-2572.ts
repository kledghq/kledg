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
 * - II-D01: the acomptes recorded as paid;
 * - III: the base of the contribution sociale (the IS above the allowance);
 *   its versements anticipés are not recorded apart, so box 03 is the whole
 *   contribution;
 * - IV: the rents subject to the contribution sur les revenus locatifs,
 *   when the caller gives them (Kledg does not know which rents are).
 * A refundable credit above the tax shows no excess here (box 06 is the
 * excess of payments): its refund is asked on form 2573-SD.
 * Not fed: I-A03 and I-A04 (long-term gains taxed at 10 %, 15 % or 19 %),
 * the exceptional contributions (V and VI), the surplus set against a later
 * acompte (box 13).
 *
 * Sources: form https://www.impots.gouv.fr/sites/default/files/formulaires/2572-sd/2026/2572-sd_5285.pdf,
 * notice https://www.impots.gouv.fr/sites/default/files/formulaires/2572-sd/2026/2572-sd_5286.pdf.
 */

import { isBalance2572 } from '@kledg/law'
import { formatBp } from '@/lib/utils/law-format'


export interface Balance2572Input {
  /** Year the relevé is filed in (the form of a year serves the returns filed with it). */
  filingYear: number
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
}

export interface Balance2572Line {
  /** Line or box as printed on the form ("I-A01", "01"). */
  code: string
  label: string
  /** Whole euros. */
  euros: number
}

export interface Balance2572 {
  /** Millésime of the form used; `published` false when @kledg/law does not hold the form of the filing year (the nearest one is used). */
  millesime: number
  published: boolean
  lines: Balance2572Line[]
  /** Box 11 (to pay) and box 12 (excess), whole euros. */
  toPayEuros: number
  excessEuros: number
}

/** Bases fed to the form to read its rates (100 000 €). */
const RATE_PROBE_CENTS = 10_000_000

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
    })
  // The form of the filing year, else the nearest millésime @kledg/law holds (`published` false)
  let form = feed(input.filingYear)
  const published = form.available
  for (let gap = 1; !form.available && gap <= 10; gap++) {
    form = feed(input.filingYear + gap)
    if (!form.available) form = feed(input.filingYear - gap)
  }
  if (!form.available) return null
  // The rates the form applies (I-A01, I-A02, III-A01, IV-A02), read from it on bases of 100 000 €: each line is then a whole number of euros
  const probe = isBalance2572({ millesime: form.millesime, normalRateBaseCents: RATE_PROBE_CENTS, reducedRateBaseCents: RATE_PROBE_CENTS, carriedCreditsCents: [], refundableCreditsCents: [], isPaidCents: 0, socialContributionBaseCents: RATE_PROBE_CENTS, rentalIncomeCents: RATE_PROBE_CENTS })
  if (!probe.available) return null
  const rate = (euros: number) => formatBp((euros * 100 * 10_000) / RATE_PROBE_CENTS)
  // The 2572-SD 2025 has one more line in II-A (the press réduction) and in II-C (II-C23): its sub-totals of II-C are II-C25 and II-C26
  const [iiC24, iiC25] = form.millesime === 2025 ? ['II-C25', 'II-C26'] : ['II-C24', 'II-C25']
  const lines: Balance2572Line[] = [
    { code: 'I-A01', label: `Impôt au taux normal de ${rate(probe.lineIA01)}`, euros: form.lineIA01 },
    { code: 'I-A02', label: `Impôt au taux réduit de ${rate(probe.lineIA02)}`, euros: form.lineIA02 },
    { code: 'I-A05', label: 'Impôt sur les sociétés brut', euros: form.lineIA05 },
    { code: 'II-B22', label: 'Créances reportables (dont réduction mécénat)', euros: form.lineIIB22 },
    { code: 'II-B23', label: 'Impôt après créances reportables', euros: form.lineIIB23 },
    { code: iiC24, label: 'Créances restituables', euros: form.lineIIC24 },
    { code: iiC25, label: 'Impôt après créances restituables', euros: form.lineIIC25 },
    { code: 'II-D01', label: 'Acomptes versés', euros: form.lineIID01 },
    { code: '01', label: 'Impôt sur les sociétés à payer', euros: form.box01 },
    { code: '06', label: 'Excédent d’impôt sur les sociétés', euros: form.box06 },
    { code: 'III-A01', label: `Contribution sociale de ${rate(probe.lineIIIA01)}`, euros: form.lineIIIA01 },
    { code: '03', label: 'Contribution sociale à payer', euros: form.box03 },
    { code: 'IV-A02', label: `Contribution sur les revenus locatifs de ${rate(probe.lineIVA02)}`, euros: form.lineIVA02 },
    { code: '04', label: 'Contribution sur les revenus locatifs à payer', euros: form.box04 },
    { code: '11', label: 'Montant total à payer', euros: form.box11 },
    { code: '12', label: 'Excédent total', euros: form.box12 },
  ]
  return { millesime: form.millesime, published, lines, toPayEuros: form.box11, excessEuros: form.box12 }
}
