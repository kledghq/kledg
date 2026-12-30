/**
 * The relevé de solde 2572-SD line by line (docs/impot-societes.md): the
 * gross IS by rate, the credits set off in the order the form prints
 * (reductions that are neither carried nor refunded, then those carried
 * forward, then the refundable ones, each "dans la limite de l'impôt dû"),
 * the payments, then the contribution sociale and the contribution sur les
 * revenus locatifs, and the summary boxes. The arithmetic is the form's
 * (`releveDeSolde` of the Solde2572 modules, notice n° 2572-NOT-SD): each base and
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
 *   `releveDeSolde`;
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

import * as Cgi_1668_d from '@kledg/law/Cgi_1668_d'
import * as Cgi_234_quindecies from '@kledg/law/Cgi_234_quindecies'
import * as Solde2572_releve from '@kledg/law/Solde2572_releve'
import * as Solde2572_releve_types from '@kledg/law/Solde2572_releve_types'
import { UNIT, cents, date, decimal, isoDate, money, optional, percentOf, textInForce } from '@kledg/law/valeurs'
import { formatBp } from '@/lib/utils/law-format'
import { nearestHeldMillesime } from '@/lib/forms/millesime'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { corporateTaxRates, socialContributionRateBp } from './rules'
import { LawInputError, LawNotHeldError } from '@/lib/law/held'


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
  /** Millésime of the form used: that of the filing year (`requestedMillesime`), else the nearest one held (`published` false; lib/forms/millesime.ts). */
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
    textInForce(Cgi_1668_d, input.closingDate) === null
      ? null
      : Cgi_1668_d.soldeDeLaContribution({ dateAppreciationIn: date(input.closingDate), contributionIn: money(Math.max(input.socialContributionCents ?? 0, 0)), versementsAnticipesPayesIn: money(socialPaidCents) })
  const exceptional = input.exceptional ?? null
  // The form of the filing year, else the nearest millésime held (`published` false): its relevé comes out during that year
  const choice = nearestHeldMillesime(input.filingYear, (millesime) => holdsMillesime(Solde2572_releve, millesime))
  if (!choice) return null
  const pos = (c: number | undefined, name: string) => money(Math.max(c ?? 0, 0), name)
  const common = {
    baseTauxNormalIn: pos(input.normalRateBaseCents, 'normalRateBaseCents'),
    baseTauxReduitIn: pos(input.reducedRateBaseCents, 'reducedRateBaseCents'),
    impotPlusValuesIn: money(0),
    impotTauxParticulierIn: money(0),
    creancesNonReportablesIn: [],
    creancesReportablesIn: input.carriedCreditsCents.map((c) => pos(c, 'carriedCreditsCents')),
    creancesRestituablesIn: input.refundableCreditsCents.map((c) => pos(c, 'refundableCreditsCents')),
    versementsIsIn: money(Math.max(input.acomptesPaidCents, 0) - socialPaidCents - rentalInstalmentCents, 'isPaidCents'),
    baseContributionSocialeIn: pos(input.socialContributionBaseCents, 'socialContributionBaseCents'),
    creditsEtrangersContributionSocialeIn: pos(input.socialContributionForeignCreditsCents, 'socialContributionForeignCreditsCents'),
    versementsContributionSocialeIn: money(socialPaidCents, 'socialContributionPaidCents'),
    recettesRevenusLocatifsIn: pos(input.rentalIncomeCents, 'rentalIncomeCents'),
    versementsRevenusLocatifsIn: money(Math.max(input.rentalContributionPaidCents ?? 0, 0) + rentalInstalmentCents, 'rentalContributionPaidCents'),
    excedentAImputerSurPremierAcompteIn: money(0),
    imputationSurEcheanceFutureIn: money(0),
  }
  const extra = { nouvelleCreanceReportableIn: money(0), nouvelleCreanceRestituableIn: money(0), montantExcluDesAcomptesIn: pos(input.excludedFromInstalmentsCents, 'excludedFromInstalmentsCents') }
  const euros = (m: Parameters<typeof cents>[0]) => cents(m) / 100
  // Cadre V is on the form of 2026 and after only: zero on the 2025 one
  const withCadreV = choice.millesime !== 2025
  // The form knows the rates of the contribution exceptionnelle from 0 to 41,2 % only (asserted by the 2572 of 2026)
  const cesRatePercent = exceptional?.ratePercent ?? 0
  if (withCadreV && !(Number.isFinite(cesRatePercent) && cesRatePercent >= 0 && cesRatePercent <= 41.2)) throw new LawInputError(`Le taux de la contribution exceptionnelle (${String(cesRatePercent).replace('.', ',')}\u00a0%) n’est pas l’un de ceux du relevé de solde 2572 (de 0 à 41,2\u00a0%).`)
  const cadreV = {
    assietteCesIn: withCadreV ? pos(exceptional?.baseCents, 'exceptionalBaseCents') : money(0),
    // The rate in percent with four decimals at most, as a share (20,6 % gives 0,206)
    tauxCesIn: decimal(withCadreV ? (Math.round(cesRatePercent * 10_000) / 1_000_000).toFixed(6) : 0),
    creditsEtrangersCesIn: money(0),
    versementAnticipeCesIn: withCadreV ? pos(exceptional?.paidCents, 'exceptionalPaidCents') : money(0),
    assietteCtmIn: money(0),
    versementAnticipeCtmIn: money(0),
  }
  const args = { ...common, ...cadreV, millesimeIn: millesimeIn(Solde2572_releve, choice.millesime, '2572-SD') }
  const r = Solde2572_releve.releveDeSolde(args)
  const l = Solde2572_releve.lignesComplementaires({ ...args, ...extra, chiffreDAffairesCesIn: withCadreV ? pos(exceptional?.turnoverCents, 'exceptionalTurnoverCents') : money(0), chiffreDAffairesCtmIn: money(0) })
  // The lines of cadre V, absent on the 2025 form
  const cadreVLines = { vA01: optional(l.vA01), vA04: optional(r.vA04), vA07: optional(l.vA07), caseA0: optional(r.caseA0), caseA3: optional(r.caseA3) }
  const v = cadreVLines.vA01 !== null && cadreVLines.vA04 !== null && cadreVLines.vA07 !== null && cadreVLines.caseA0 !== null && cadreVLines.caseA3 !== null ? { vA01: cadreVLines.vA01, vA04: cadreVLines.vA04, vA07: cadreVLines.vA07, caseA0: cadreVLines.caseA0, caseA3: cadreVLines.caseA3 } : null
  const published = choice.millesime === choice.requestedMillesime
  // The rates the lines cite, those of the closing day (CGI art. 219, I; 235 ter ZC; 234 quindecies)
  const rates = corporateTaxRates(input.closingDate)
  const socialBp = socialContributionRateBp(input.closingDate)
  const rental = Cgi_234_quindecies.contribution({ dateAppreciationIn: date(input.closingDate), baseIn: money(Math.max(input.rentalIncomeCents ?? 0, 0)) })
  if (!rental.applicable) throw new LawNotHeldError('la contribution sur les revenus locatifs (CGI, art. 234 quindecies)', input.closingDate)
  const rentalPercent = percentOf(rental.taux)
  // The code the millésime prints for a line (`codeDeLaLigne`): the 2572-SD 2025 has one more line in II-A and in II-C
  const millesime = choice.millesime
  const code = (line: Line2572) => Solde2572_releve.codeDeLaLigne({ millesimeIn: millesimeIn(Solde2572_releve, millesime, '2572-SD'), ligneIn: Solde2572_releve_types.LigneDuReleve[`R${line}`](UNIT) }).code.tag.replace(/^(IV|III|II|I)([A-D])(\d\d)$/, '$1-$2$3')
  const lines: Balance2572Line[] = [
    { code: code('IA01'), label: `Impôt au taux normal de ${formatBp(rates.normalBp)}`, euros: euros(r.iA01) },
    { code: code('IA02'), label: `Impôt au taux réduit de ${formatBp(rates.reducedBp)}`, euros: euros(r.iA02) },
    { code: code('IA05'), label: 'Impôt sur les sociétés brut', euros: euros(r.iA05) },
    { code: code('IIB22'), label: 'Créances reportables (dont réduction mécénat)', euros: euros(r.iiB22) },
    { code: code('IIB23'), label: 'Impôt après créances reportables', euros: euros(r.iiB23) },
    { code: code('IIC24'), label: 'Créances restituables', euros: euros(r.iiC24) },
    { code: code('IIC25'), label: 'Impôt après créances restituables', euros: euros(r.iiC25) },
    { code: code('IID01'), label: 'Acomptes versés', euros: euros(r.iiD01) },
    { code: 'II-D02', label: 'Solde d’impôt sur les sociétés (positif à payer, négatif en excédent)', euros: euros(l.iiD02) },
    { code: 'II-E01', label: 'Impôt exclu du calcul des acomptes (plus-values nettes à long terme)', euros: euros(l.iiE01) },
    { code: '01', label: 'Impôt sur les sociétés à payer', euros: euros(r.case01) },
    { code: '06', label: 'Excédent d’impôt sur les sociétés', euros: euros(r.case06) },
    { code: code('IIIA01'), label: `Contribution sociale de ${formatBp(socialBp)}`, euros: euros(r.iiiA01) },
    { code: 'III-A02', label: 'Crédits d’impôt étrangers imputés sur la contribution sociale', euros: euros(l.ligne19) },
    { code: code('IIIA03'), label: 'Contribution sociale nette des crédits d’impôt étrangers', euros: euros(r.iiiA03) },
    ...(socialPaidCents > 0 ? [{ code: 'III-A04', label: 'Versements anticipés de contribution sociale', euros: Math.round(socialPaidCents / 100) }] : []),
    { code: '03', label: 'Contribution sociale à payer', euros: euros(r.case03) },
    ...(euros(r.case08) > 0 ? [{ code: '08', label: 'Excédent de contribution sociale', euros: euros(r.case08) }] : []),
    { code: code('IVA02'), label: `Contribution sur les revenus locatifs de ${formatBp(Math.round(rentalPercent * 100))}`, euros: euros(r.ivA02) },
    { code: 'IV-A03', label: 'Contribution sur les revenus locatifs versée (acompte, moins les remboursements obtenus)', euros: euros(l.ivA03) },
    { code: '04', label: 'Contribution sur les revenus locatifs à payer', euros: euros(r.case04) },
    { code: '09', label: 'Excédent de contribution sur les revenus locatifs', euros: euros(r.case09) },
    ...(exceptional && v
      ? [
          { code: 'V-A01', label: 'Chiffre d’affaires de la contribution exceptionnelle', euros: euros(v.vA01) },
          { code: 'V-A04', label: `Contribution exceptionnelle sur les bénéfices des grandes entreprises (${String(exceptional.ratePercent).replace('.', ',')}\u00a0%)`, euros: euros(v.vA04) },
          ...(exceptional.paidCents !== undefined ? [{ code: 'V-A07', label: 'Versement anticipé de la contribution exceptionnelle', euros: euros(v.vA07) }] : []),
          { code: 'A0', label: 'Contribution exceptionnelle à payer', euros: euros(v.caseA0) },
          { code: 'A3', label: 'Excédent de contribution exceptionnelle', euros: euros(v.caseA3) },
        ]
      : []),
    { code: '11', label: 'Montant total à payer', euros: euros(r.case11) },
    { code: '12', label: 'Excédent total', euros: euros(r.case12) },
  ]
  return {
    millesime: choice.millesime,
    requestedMillesime: choice.requestedMillesime,
    published,
    lines,
    toPayEuros: euros(r.case11),
    excessEuros: euros(r.case12),
    taxAfterCreditsEuros: euros(r.iiC25),
    socialContribution: social ? { dueDate: isoDate(social.dateLimite), balanceCents: cents(social.solde), excessCents: cents(social.excedent), instalmentsPaidCents: socialPaidCents } : null,
  }
}

/** A line of the relevé whose code moves from one millésime to the next. */
type Line2572 = 'IA01' | 'IA02' | 'IA05' | 'IIB22' | 'IIB23' | 'IIC24' | 'IIC25' | 'IID01' | 'IIIA01' | 'IIIA03' | 'IVA02'

