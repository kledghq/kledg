/**
 * Late payments between businesses (docs/retards-de-paiement.md), as plain
 * values: the penalties and the fixed recovery indemnity a customer owes
 * when it pays a sales invoice after its due date (C. com. L441-10, II;
 * D441-5), and the delay of a supplier invoice the company paid late or
 * still owes (L441-10, I; L441-16).
 *
 * The penalties run from the day after the due date (II: "exigibles le jour
 * suivant la date de règlement figurant sur la facture") to the payment day,
 * without any reminder, on what is left unpaid each day (all taxes
 * included: the price the customer owes), as simple interest at the annual
 * rate of each semester over a year of 365 days, rounded to the cent per
 * period. The rate is Ccom_l441_10.tauxPenalitesRetard of @kledg/law: the
 * rate of the conditions of sale when it is at least three times the legal
 * interest rate of the semester (legal-interest-rate.ts), else the ECB rate plus 10
 * points (an agreed rate below that floor is not valid: the default rate
 * applies); the ECB rate is Kledg's table (law-missing.ts, no French text
 * publishes it). The indemnity is Ccom_d441_5.indemniteForfaitaire of
 * @kledg/law (D441-5, 40 €), due once per invoice paid late, when
 * Ccom_l441_9.mentionsDeReglement applies. Neither bears VAT (no consideration
 * for a service).
 *
 * Pure: no database, no clock.
 */

import * as Ccom_d441_5 from '@kledg/law/Ccom_d441_5'
import * as Ccom_l441_10 from '@kledg/law/Ccom_l441_10'
import * as Ccom_l441_16 from '@kledg/law/Ccom_l441_16'
import * as Ccom_l441_9 from '@kledg/law/Ccom_l441_9'
import { UNIT, absent, cents, date, decimal, option, present, textInForce } from '@kledg/law/valeurs'
import { held } from '@/lib/law/held'
import { percentCut } from '@/lib/law/numbers'
import { addIsoDays } from '@/lib/utils/date'
import { textSource, textSourceIn, type TextSource } from '@/lib/law/text-source'
import { daysBetween } from '@/lib/reports/third-parties/payment-terms'
import { LATE_PAYMENT_SOURCES, ecbRefinancingRate, semesterOf } from './law-missing'
import { bpOfRate, legalInterestRateOn } from './legal-interest-rate'

/**
 * Ccom_l441_10.tauxPenalitesRetard on `day` for an agreed rate of
 * `agreedRateBp` (null: none) over an ECB rate `ecbRate` (a fraction), with
 * the legal interest rate of the semester; null when L441-10 is not in force
 * or the arrêté of the semester is not held.
 */
function penaltyRateOn(day: string, agreedRateBp: number | null, ecbRate: number) {
  if (!textInForce(Ccom_l441_10, day)) return null
  const legal = legalInterestRateOn(day)
  if (!legal) return null
  const r = Ccom_l441_10.tauxPenalitesRetard({
    dateAppreciationIn: date(day),
    tauxConvenuIn: agreedRateBp === null ? absent : present(decimal(`${agreedRateBp}/10000`)),
    tauxInteretLegalIn: legal.otherCasesRate,
    tauxBceIn: decimal(ecbRate),
  })
  const article = textSource('Code de commerce, art. L441-10, II', Ccom_l441_10, day)
  return { r, legal, sources: [...(article ? [article] : []), ...legal.sources] }
}

export interface LatePenaltyRate {
  /** Rate applied on the semester of the day, basis points a year; null when Kledg does not hold the rates of that semester (ECB rate, or the legal interest rate arrêté). */
  rateBp: number | null
  /** agreed: the rate of the conditions of sale; default: the ECB rate plus 10 points (none agreed, or one agreed below the floor). */
  basis: 'agreed' | 'default'
  /** Three times the legal interest rate of the semester, basis points: the lowest rate the conditions of sale may set; null when not held. */
  floorBp: number | null
  /** Legal interest rate of the semester for a professional creditor (CMF L313-2), basis points; null when not held. */
  legalInterestRateBp: number | null
  /** The agreed rate is at least the floor; null when none is agreed or the floor is not known. */
  agreedRateValid: boolean | null
  sources: TextSource[]
}

/**
 * The late payment penalty rate of C. com. L441-10, II on `day`
 * (Ccom_l441_10.tauxPenalitesRetard of @kledg/law), for a rate of the conditions of
 * sale of `agreedRateBp` (null: none). Client-safe.
 */
export function latePenaltyRate(input: { day: string; agreedRateBp: number | null }): LatePenaltyRate {
  const ecb = ecbRefinancingRate(input.day)
  // Without the ECB rate of the semester the default rate is not known; the floor, and so whether an agreed rate holds, does not depend on it
  const law = penaltyRateOn(input.day, input.agreedRateBp, ecb ?? 0)
  if (!law) {
    const legal = legalInterestRateOn(input.day)
    return { rateBp: null, basis: input.agreedRateBp === null ? 'default' : 'agreed', floorBp: null, legalInterestRateBp: legal ? bpOfRate(legal.otherCasesRate) : null, agreedRateValid: null, sources: legal ? legal.sources : [] }
  }
  const basis = law.r.tauxEstConvenu ? 'agreed' : 'default'
  return {
    rateBp: basis === 'default' && ecb === null ? null : bpOfRate(law.r.taux),
    basis,
    floorBp: bpOfRate(law.r.plancher),
    legalInterestRateBp: bpOfRate(law.legal.otherCasesRate),
    agreedRateValid: input.agreedRateBp === null ? null : law.r.tauxConvenuValable,
    sources: law.sources,
  }
}

/**
 * The default rate of C. com. L441-10, II on `day`, as invoices and
 * reminders state it: the ECB refinancing rate plus `points` points
 * (Ccom_l441_10.tauxPenalitesRetard of @kledg/law, the default rate with no agreed
 * rate over an ECB rate of zero). On a day the law does not answer (a
 * semester whose legal interest rate it does not hold yet), the margin of
 * L441-10, II alone (`Ccom_l441_10.majorationDuTauxSuppletif`). Throws
 * LawNotHeldError before 2019-04-26. Client-safe.
 */
export function defaultPenaltyMargin(day: string): { points: number; fromLaw: boolean; sources: TextSource[] } {
  const law = penaltyRateOn(day, null, 0)
  if (!law) {
    const margin = Ccom_l441_10.majorationDuTauxSuppletif({ dateAppreciationIn: date(day) })
    held(margin, 'l’article L441-10 du code de commerce', day)
    return { points: percentCut(margin.majoration), fromLaw: false, sources: [LATE_PAYMENT_SOURCES.L441_10] }
  }
  return { points: bpOfRate(law.r.taux) / 100, fromLaw: true, sources: law.sources }
}

/**
 * The ceiling of the administrative fine for payment terms beyond the caps
 * of L441-10 (C. com. L441-16, `Ccom_l441_16.amende`) on `asOf`: 75 000 €
 * for a natural person, 2 000 000 € for a legal person, doubled on a
 * repeat within two years of a first final sanction.
 */
export function paymentTermsFine(input: { asOf: string; legalPerson: boolean; firstFinalSanctionOn?: string | null }): { maxFineCents: number; repeat: boolean; sources: TextSource[] } {
  const r = Ccom_l441_16.amende({ dateAppreciationIn: date(input.asOf), personneMoraleIn: input.legalPerson, manquementIn: Ccom_l441_16.Manquement.DelaiL441_10(UNIT), premiereSanctionDefinitiveIn: option(input.firstFinalSanctionOn ? date(input.firstFinalSanctionOn) : null) })
  held(r, 'l’article L441-16 du code de commerce', input.asOf)
  return { maxFineCents: cents(r.plafond), repeat: r.reiteration, sources: textSourceIn('C. com., art. L441-16', Ccom_l441_16, input.asOf) }
}

export interface PaymentOn {
  /** Day of the payment (the date of its entry). */
  date: string
  cents: number
}

export interface PenaltyPeriod {
  from: string
  /** Last day of the period, included. */
  to: string
  days: number
  /** What was left unpaid during the period, all taxes included. */
  outstandingCents: number
  rateBp: number | null
  basis: LatePenaltyRate['basis']
  /** Null when Kledg does not hold the rate of the semester. */
  penaltyCents: number | null
}

export interface LatePenalties {
  /** Days from the due date to the payment of the whole (or to `asOf` when still unpaid). */
  daysLate: number
  /** Day the whole was paid, null while something is left. */
  paidOn: string | null
  /** Left unpaid on `asOf`. */
  outstandingCents: number
  periods: PenaltyPeriod[]
  /** Sum of the penalties of the periods whose rate is known. */
  penaltyCents: number
  /** False when a period has no known rate: the total is then a minimum. */
  complete: boolean
  /** Fixed recovery indemnity (D441-5), 0 when not late; null when the law holds no version on the due date. */
  indemnityCents: number | null
}

const sumBefore = (payments: readonly PaymentOn[], day: string) => payments.filter((p) => p.date < day).reduce((s, p) => s + p.cents, 0)

/**
 * The penalties and the indemnity of one invoice of `amountCents` (all
 * taxes included) due on `dueDate`, paid by `payments`, read on `asOf`.
 * `agreedRateBp`: the rate of the conditions of sale, null for the legal one.
 */
export function latePenalties(input: { amountCents: number; dueDate: string; payments: readonly PaymentOn[]; asOf: string; agreedRateBp: number | null }): LatePenalties {
  const payments = [...input.payments].sort((a, b) => a.date.localeCompare(b.date))
  // The day the whole is paid: the first payment after which nothing is left
  let paid = 0
  let paidOn: string | null = null
  for (const p of payments) {
    paid += p.cents
    if (paid >= input.amountCents) {
      paidOn = p.date
      break
    }
  }
  const outstandingCents = Math.max(0, input.amountCents - sumBefore(payments, addIsoDays(input.asOf, 1)))
  const lastDay = paidOn ?? input.asOf
  const periods: PenaltyPeriod[] = []
  let day = addIsoDays(input.dueDate, 1)
  while (day <= lastDay) {
    // Outstanding on `day`: a payment made on a day counts from the next one (the delay runs to the payment day)
    const outstanding = Math.max(0, input.amountCents - sumBefore(payments, day))
    const rate = latePenaltyRate({ day, agreedRateBp: input.agreedRateBp })
    const last = periods.at(-1)
    if (last && last.outstandingCents === outstanding && semesterOf(last.to) === semesterOf(day) && last.to === addIsoDays(day, -1)) {
      last.to = day
      last.days += 1
    } else if (outstanding > 0) {
      periods.push({ from: day, to: day, days: 1, outstandingCents: outstanding, rateBp: rate.rateBp, basis: rate.basis, penaltyCents: null })
    }
    day = addIsoDays(day, 1)
  }
  for (const p of periods) p.penaltyCents = p.rateBp === null ? null : Math.round((p.outstandingCents * p.rateBp * p.days) / (10_000 * 365))
  const daysLate = Math.max(0, daysBetween(input.dueDate, lastDay))
  const dueDay = date(input.dueDate)
  // L441-9, I asks for the indemnity of D441-5 on an invoice between professionals: due when the article applies
  const mentions = Ccom_l441_9.mentionsDeReglement({ dateAppreciationIn: dueDay, activiteProfessionnelleIn: true, bonDeCommandeEtabliIn: false, personneMoraleIn: true, reiterationIn: false })
  return {
    daysLate,
    paidOn,
    outstandingCents,
    periods,
    penaltyCents: periods.reduce((s, p) => s + (p.penaltyCents ?? 0), 0),
    complete: periods.every((p) => p.penaltyCents !== null),
    indemnityCents: !mentions.applicable ? null : daysLate > 0 ? cents(Ccom_d441_5.indemniteForfaitaire({ dateAppreciationIn: dueDay }).montant) : 0,
  }
}

/** A customer is a business (the penalties and the indemnity of L441-10, II apply) when Kledg holds its SIREN or VAT number. */
export const isProfessionalTiers = (tiers: { siren: string | null; vatNumber: string | null }) => Boolean(tiers.siren || tiers.vatNumber)

/** "12,15 %" from basis points. */
export function formatRateBp(bp: number): string {
  return `${(bp / 100).toFixed(2).replace('.', ',')} %`
}
