/**
 * The collective health cover of the employees (mutuelle d'entreprise, docs/paie.md), from @kledg/law
 * (paie-obligations.ts, paie-autres.ts):
 *
 * - healthCoverDispense: the cases an employee may decline the cover whatever the act that set it up says (CSS art.
 *   D911-2: CSS, ACS until 31 October 2019, an individual insurance, a cover from another job);
 * - healthCoverWaiver: the cases of CSS art. R242-1-6 the act may open (hired before a unilateral decision, CDD,
 *   part-timers and apprentices), on their conditions, without the employer losing the exclusion of its contributions;
 * - healthCoverEmployerShare: the employer pays half of the cover at least (CSS art. L911-7);
 * - healthCoverPortability: the free continuation of the cover after the contract (CSS art. L911-8).
 *
 * A waiver is read first against D911-2, then against R242-1-6. Pure, client-safe.
 */

import { healthCoverDispense, healthCoverWaiver, type HealthCoverDispenseReason, type HealthCoverWaiverCase, type LawSource } from '@kledg/law'
import { periodEnd } from '@/lib/utils/date'

export const HEALTH_COVER_WAIVERS = ['hired_before_unilateral_decision', 'fixed_term_12_months_or_more', 'fixed_term_under_12_months', 'part_time_or_apprentice', 'css', 'acs', 'individual_insurance', 'other_collective_cover'] as const satisfies readonly HealthCoverWaiverCase[]
export type HealthCoverWaiverKind = (typeof HEALTH_COVER_WAIVERS)[number]

export const HEALTH_COVER_WAIVER_LABELS: Record<HealthCoverWaiverKind, string> = {
  hired_before_unilateral_decision: 'Embauché avant la décision unilatérale qui a mis en place la couverture',
  fixed_term_12_months_or_more: 'CDD de douze mois ou plus, avec une couverture individuelle',
  fixed_term_under_12_months: 'CDD de moins de douze mois',
  part_time_or_apprentice: 'Temps partiel ou apprenti dont la cotisation atteint 10 % du salaire brut',
  css: 'Bénéficiaire de la complémentaire santé solidaire',
  acs: 'Bénéficiaire de l’aide au paiement d’une complémentaire santé (jusqu’au 31 octobre 2019)',
  individual_insurance: 'Couvert par un contrat individuel',
  other_collective_cover: 'Couvert par une autre couverture collective (autre emploi, conjoint)',
}

export const HEALTH_COVER_ACTS = ['unilateral', 'agreement', 'referendum'] as const
export type HealthCoverAct = (typeof HEALTH_COVER_ACTS)[number]

/** The reasons of D911-2 a waiver case matches. */
const DISPENSE: Partial<Record<HealthCoverWaiverKind, HealthCoverDispenseReason>> = { css: 'css', acs: 'acs', individual_insurance: 'individual_insurance', other_collective_cover: 'cover_from_other_job' }

/** Months of a contract from its first to its last day, a month begun counting whole. */
export function monthsOf(start: string, end: string): number {
  let months = 1
  while (periodEnd(start, months) < end && months < 1200) months++
  return months
}

/** A waiver recorded on the employee (Employee.healthCoverWaiver and the fields after it). */
export interface HealthCoverWaiverFacts {
  kind: HealthCoverWaiverKind
  proofGiven: boolean
  providedByAct: boolean
  /** Last day of the cover or the right the waiver rests on; null: still running. */
  until: string | null
}

export interface HealthCoverWaiverCheck {
  allowed: boolean
  /** The article that admits it, or the one whose conditions failed. */
  rule: 'D911-2' | 'R242-1-6'
  version: string
  sources: LawSource[]
}

/**
 * Whether the waiver of an employee holds on `asOf`; null when @kledg/law holds no rule for that day. `employee`
 * gives the facts R242-1-6 weighs: the act, the contract months of a CDD, and for a part-timer the employee's
 * contribution and gross pay of the month.
 */
export function checkHealthCoverWaiver(
  asOf: string,
  waiver: HealthCoverWaiverFacts,
  employee: { act: HealthCoverAct | null; contractStart: string; contractEnd: string | null; employeeContributionCents?: number; grossPayCents?: number },
): HealthCoverWaiverCheck | null {
  const coverRunning = waiver.until === null || waiver.until >= asOf
  const reason = DISPENSE[waiver.kind]
  if (reason) {
    const dispense = healthCoverDispense({ asOf, reason, coverRunning })
    if (dispense.applicable && dispense.allowed) return { allowed: true, rule: 'D911-2', version: dispense.version, sources: [...dispense.sources] }
  }
  const contractMonths = employee.contractEnd ? monthsOf(employee.contractStart, employee.contractEnd) : undefined
  const r = healthCoverWaiver({
    asOf,
    case: waiver.kind,
    providedByAct: waiver.providedByAct,
    unilateralDecision: employee.act === 'unilateral',
    ...(contractMonths !== undefined && { contractMonths }),
    proofGiven: waiver.proofGiven,
    ...(employee.employeeContributionCents !== undefined && { employeeContributionCents: employee.employeeContributionCents }),
    ...(employee.grossPayCents !== undefined && { grossPayCents: employee.grossPayCents }),
    coverRunning,
  })
  if (!r.applicable) return null
  return { allowed: r.allowed, rule: 'R242-1-6', version: r.version, sources: [...r.sources] }
}

/** The waiver as stored, or null when the employee is covered (an unknown case reads as none). */
export function healthCoverWaiverOf(row: { healthCoverWaiver: string | null; healthCoverWaiverProof: boolean; healthCoverWaiverInAct: boolean; healthCoverWaiverUntil: string | null }): HealthCoverWaiverFacts | null {
  const kind = HEALTH_COVER_WAIVERS.find((k) => k === row.healthCoverWaiver)
  return kind ? { kind, proofGiven: row.healthCoverWaiverProof, providedByAct: row.healthCoverWaiverInAct, until: row.healthCoverWaiverUntil } : null
}

export const healthCoverActOf = (value: string | null | undefined): HealthCoverAct | null => HEALTH_COVER_ACTS.find((a) => a === value) ?? null
