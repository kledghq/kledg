/**
 * The figures of the late payment penalties that @kledg/law does not give:
 * the rate of the ECB (no French text publishes it) and the fine of L441-16.
 * The penalty rate itself (C. com. L441-10, II) and the legal interest rate
 * come from @kledg/law (Ccom_l441_10.tauxPenalitesRetard, the arrêtés of the taux de l'intérêt légal in legal-interest-rate.ts, called in
 * rules.ts), which takes the ECB rate as an input. Pure and client-safe.
 */

import type { TextSource } from '@/lib/law/text-source'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const source = (label: string, id: string): TextSource => ({ label, url: `${LEGIFRANCE}${id}` })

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
 * 2,40 % from 2026-06-17 (ECB decisions of 11 June 2026). The ECB publishes
 * it (OJEU, C series), no French text does: Ccom_l441_10.tauxPenalitesRetard of
 * @kledg/law takes it as an input and names the reference day.
 */
// LAW-MISSING: ECB main refinancing rate by semester for C. com. L441-10, II (published by the ECB, not in the JORF; Ccom_l441_10.tauxPenalitesRetard takes it as input): provisional table 2023-H1 to 2026-H2, null after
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

/** The ECB rate of the semester of `day` (in force on its 1 January or 1 July), a fraction; null when Kledg does not hold it. */
export function ecbRefinancingRate(day: string): number | null {
  const bp = ECB_REFINANCING_BP[semesterOf(day)]
  return bp === undefined ? null : bp / 10_000
}

/**
 * Administrative fine for payment terms beyond the caps of L441-10, I (C.
 * com. L441-16, a): up to 75 000 € for a natural person and 2 000 000 €
 * for a legal person.
 */
// LAW-MISSING: administrative fine of C. com. L441-16 (expected from kledghq/law as "paymentTermsFine"): provisional 2 000 000 € for a legal person, 75 000 € for a natural person
export function paymentTermsFine(input: { legalPerson: boolean }): { maxFineCents: number; sources: TextSource[] } {
  return { maxFineCents: input.legalPerson ? 200_000_000 : 7_500_000, sources: [LATE_PAYMENT_SOURCES.L441_16] }
}

/**
 * The margin of the default penalty rate over the ECB rate (C. com. L441-10,
 * II: "majoré de 10 points de pourcentage"), used only on a day
 * Ccom_l441_10.tauxPenalitesRetard of @kledg/law does not answer (a semester whose
 * legal interest rate arrêté it does not hold yet): rules.ts,
 * defaultPenaltyMargin, asks the law first.
 */
// LAW-MISSING: the margin of the default rate of C. com. L441-10, II (LEGIARTI000038414392, "majoré de 10 points de pourcentage") does not depend on the legal interest rate, but latePaymentPenaltyRate is not applicable for a semester whose arrêté it does not hold: provisional 10 points on those days
export const DEFAULT_PENALTY_MARGIN_POINTS = 10
