/**
 * The figures of the late payment penalties that @kledg/law does not give
 * yet (0.16.0): latePaymentMentions gives the fixed recovery indemnity
 * (D441-5, 40 €), not the penalty rate of C. com. L441-10, II. Each figure
 * is isolated here behind a function shaped like the law function expected
 * from kledghq/law, with a LAW-MISSING note: swapping a provisional value
 * for the law is a change of this file only. Pure and client-safe.
 *
 * C. com. L441-10, II (LEGIARTI000038414392, unchanged in substance from
 * 2027-01-01, LEGIARTI000054567689): "Sauf disposition contraire qui ne peut
 * toutefois fixer un taux inférieur à trois fois le taux d'intérêt légal, ce
 * taux est égal au taux d'intérêt appliqué par la Banque centrale européenne
 * à son opération de refinancement la plus récente majoré de 10 points de
 * pourcentage. Dans ce cas, le taux applicable pendant le premier semestre
 * de l'année concernée est le taux en vigueur au 1er janvier de l'année en
 * question. Pour le second semestre de l'année concernée, il est le taux en
 * vigueur au 1er juillet". The penalties are due "le jour suivant la date de
 * règlement figurant sur la facture", without a reminder.
 */

import type { LawSource } from '@kledg/law'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const source = (label: string, id: string): LawSource => ({ label, url: `${LEGIFRANCE}${id}` })

export const LATE_PAYMENT_SOURCES = {
  L441_10: source('C. com., art. L441-10', 'LEGIARTI000038414392'),
  D441_5: source('C. com., art. D441-5', 'LEGIARTI000043197457'),
  L441_16: source('C. com., art. L441-16', 'LEGIARTI000043750778'),
  CMF_L313_2: { label: 'CMF, art. L313-2 (taux de l’intérêt légal)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000029401471' },
} as const

/** "2026-H1" for a day of January to June, "2026-H2" otherwise. */
export function semesterOf(day: string): string {
  return `${day.slice(0, 4)}-${Number(day.slice(5, 7)) <= 6 ? 'H1' : 'H2'}`
}

/**
 * Rate of the most recent main refinancing operation of the ECB in force on
 * 1 January (first semester) or 1 July (second semester), in basis points:
 * 2,50 % from 2022-12-21, 4,00 % from 2023-06-21, 4,50 % from 2023-09-20,
 * 4,25 % from 2024-06-12, 3,15 % from 2024-12-18, 2,15 % from 2025-06-11,
 * 2,40 % from 2026-06-17 (ECB decisions of 11 June 2026).
 */
// LAW-MISSING: ECB main refinancing rate by semester for C. com. L441-10, II (expected from kledghq/law as "latePaymentPenaltyRate"): provisional table 2023-H1 to 2026-H2, null after
const ECB_REFINANCING_BP: Record<string, number> = {
  '2023-H1': 250,
  '2023-H2': 400,
  '2024-H1': 450,
  '2024-H2': 425,
  '2025-H1': 315,
  '2025-H2': 215,
  '2026-H1': 215,
  '2026-H2': 240,
}

/**
 * Legal interest rate for a creditor acting for professional needs
 * ("tous les autres cas", CMF L313-2, arrêtés semestriels), basis points:
 * 2023: 2,06 % then 4,22 %; 2024: 5,07 % then 4,92 %; 2025: 3,71 % then
 * 2,76 %; 2026: 2,62 % then 2,75 % (arrêté of 26 June 2026).
 */
// LAW-MISSING: legal interest rate of CMF L313-2 by semester, professional creditor (expected from kledghq/law as "legalInterestRate"): provisional table 2023-H1 to 2026-H2, null after
const LEGAL_INTEREST_PRO_BP: Record<string, number> = {
  '2023-H1': 206,
  '2023-H2': 422,
  '2024-H1': 507,
  '2024-H2': 492,
  '2025-H1': 371,
  '2025-H2': 276,
  '2026-H1': 262,
  '2026-H2': 275,
}

/** Legal interest rate (professional creditor) of the semester of `day`, basis points; null when not held. */
export function legalInterestRateBp(day: string): number | null {
  return LEGAL_INTEREST_PRO_BP[semesterOf(day)] ?? null
}

export interface LatePenaltyRate {
  /** Rate applied on the semester of the day, basis points a year; null when Kledg does not hold the rates of that semester. */
  rateBp: number | null
  /** legal: ECB + 10 points; agreed: the rate of the conditions of sale; floor: the agreed rate raised to three times the legal interest rate. */
  basis: 'legal' | 'agreed' | 'floor'
  /** Three times the legal interest rate of the semester, basis points (the lowest rate the conditions of sale may set); null when not held. */
  floorBp: number | null
  sources: LawSource[]
}

/**
 * Late payment penalty rate of C. com. L441-10, II on `day`: the rate the
 * conditions of sale set (`agreedRateBp`), never below three times the
 * legal interest rate; else the ECB refinancing rate of the semester plus
 * 10 points.
 */
// LAW-MISSING: late payment penalty rate of C. com. L441-10, II (expected from kledghq/law as "latePaymentPenaltyRate"): provisional, ECB + 1 000 basis points, floor three times the legal interest rate
export function latePenaltyRate(input: { day: string; agreedRateBp: number | null }): LatePenaltyRate {
  const PROVISIONAL_MARGIN_BP = 1_000
  const PROVISIONAL_FLOOR_FACTOR = 3
  const legal = legalInterestRateBp(input.day)
  const floorBp = legal === null ? null : legal * PROVISIONAL_FLOOR_FACTOR
  const sources = [LATE_PAYMENT_SOURCES.L441_10, LATE_PAYMENT_SOURCES.CMF_L313_2]
  if (input.agreedRateBp !== null) {
    if (floorBp !== null && input.agreedRateBp < floorBp) return { rateBp: floorBp, basis: 'floor', floorBp, sources }
    return { rateBp: input.agreedRateBp, basis: 'agreed', floorBp, sources }
  }
  const ecb = ECB_REFINANCING_BP[semesterOf(input.day)]
  return { rateBp: ecb === undefined ? null : ecb + PROVISIONAL_MARGIN_BP, basis: 'legal', floorBp, sources }
}

/**
 * Administrative fine for payment terms beyond the caps of L441-10, I (C.
 * com. L441-16, a): up to 75 000 € for a natural person and 2 000 000 €
 * for a legal person.
 */
// LAW-MISSING: administrative fine of C. com. L441-16 (expected from kledghq/law as "paymentTermsFine"): provisional 2 000 000 € for a legal person, 75 000 € for a natural person
export function paymentTermsFine(input: { legalPerson: boolean }): { maxFineCents: number; sources: LawSource[] } {
  return { maxFineCents: input.legalPerson ? 200_000_000 : 7_500_000, sources: [LATE_PAYMENT_SOURCES.L441_16] }
}
