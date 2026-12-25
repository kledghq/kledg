/**
 * The collective health cover of the employees (mutuelle d'entreprise, docs/paie.md), from the modules of
 * @kledg/law:
 *
 * - Securite_sociale_d911_2.dispense: the cases an employee may decline the cover whatever the act that set it up says (CSS art.
 *   D911-2: CSS, ACS until 31 October 2019, an individual insurance, a cover from another job);
 * - Securite_sociale_r242_1_6.dispenseAdhesion: the cases of CSS art. R242-1-6 the act may open (hired before a unilateral decision, CDD,
 *   part-timers and apprentices), on their conditions, without the employer losing the exclusion of its contributions;
 * - Securite_sociale_l911_7 (lib/payroll/compute-payslip.ts): the employer pays half of the cover at least (CSS art. L911-7);
 * - Securite_sociale_l911_8.portabilite (lib/payroll/end-of-contract-documents.service.ts): the free continuation of the cover after the contract (CSS art. L911-8).
 *
 * A waiver is read first against D911-2, then against R242-1-6. Pure, client-safe.
 */

import * as Securite_sociale_d911_2 from '@kledg/law/Securite_sociale_d911_2'
import * as Securite_sociale_r242_1_6 from '@kledg/law/Securite_sociale_r242_1_6'
import { UNIT, date, integer, money, textInForce } from '@kledg/law/valeurs'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { periodEnd } from '@/lib/utils/date'

export const HEALTH_COVER_WAIVERS = ['hired_before_unilateral_decision', 'fixed_term_12_months_or_more', 'fixed_term_under_12_months', 'part_time_or_apprentice', 'css', 'acs', 'individual_insurance', 'other_collective_cover'] as const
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
const DISPENSE: Partial<Record<HealthCoverWaiverKind, Securite_sociale_d911_2.MotifDispense>> = {
  css: Securite_sociale_d911_2.MotifDispense.ComplementaireSanteSolidaire(UNIT),
  acs: Securite_sociale_d911_2.MotifDispense.AideAcquisitionComplementaire(UNIT),
  individual_insurance: Securite_sociale_d911_2.MotifDispense.AssuranceIndividuelle(UNIT),
  other_collective_cover: Securite_sociale_d911_2.MotifDispense.CouvertureAutreEmploi(UNIT),
}

/** The cases of R242-1-6 as its module names them. */
const WAIVER_CASE: Record<HealthCoverWaiverKind, (v: typeof UNIT) => Securite_sociale_r242_1_6.CasDispense> = {
  hired_before_unilateral_decision: Securite_sociale_r242_1_6.CasDispense.EmbaucheAvantDecisionUnilaterale,
  fixed_term_12_months_or_more: Securite_sociale_r242_1_6.CasDispense.ContratCourtDouzeMoisOuPlus,
  fixed_term_under_12_months: Securite_sociale_r242_1_6.CasDispense.ContratCourtMoinsDeDouzeMois,
  part_time_or_apprentice: Securite_sociale_r242_1_6.CasDispense.TempsPartielOuApprenti,
  css: Securite_sociale_r242_1_6.CasDispense.ComplementaireSanteSolidaire,
  acs: Securite_sociale_r242_1_6.CasDispense.AideAcquisitionComplementaire,
  individual_insurance: Securite_sociale_r242_1_6.CasDispense.AssuranceIndividuelle,
  other_collective_cover: Securite_sociale_r242_1_6.CasDispense.AutreCouvertureCollective,
}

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
  sources: TextSource[]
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
    const text = textInForce(Securite_sociale_d911_2, asOf)
    if (text && Securite_sociale_d911_2.dispense({ dateAppreciationIn: date(asOf), motifIn: reason, couvertureEnCoursIn: coverRunning }).dispensePossible)
      return { allowed: true, rule: 'D911-2', version: text.version, sources: textSources(asOf, [['CSS, art. D911-2', Securite_sociale_d911_2]]) }
  }
  const contractMonths = employee.contractEnd ? monthsOf(employee.contractStart, employee.contractEnd) : undefined
  const text = textInForce(Securite_sociale_r242_1_6, asOf)
  if (!text) return null
  const r = Securite_sociale_r242_1_6.dispenseAdhesion({
    dateAppreciationIn: date(asOf),
    casIn: WAIVER_CASE[waiver.kind](UNIT),
    actePrevoitLeCasIn: waiver.providedByAct,
    decisionUnilateraleIn: employee.act === 'unilateral',
    dureeContratMoisIn: integer(contractMonths ?? 0, 'contractMonths'),
    justificatifProduitIn: waiver.proofGiven,
    cotisationSalarialeIn: money(employee.employeeContributionCents ?? 0, 'employeeContributionCents'),
    remunerationBruteIn: money(employee.grossPayCents ?? 0, 'grossPayCents'),
    couvertureEnCoursIn: coverRunning,
  })
  return { allowed: r.dispenseAdmise, rule: 'R242-1-6', version: text.version, sources: textSources(asOf, [['CSS, art. R242-1-6', Securite_sociale_r242_1_6]]) }
}

/** The waiver as stored, or null when the employee is covered (an unknown case reads as none). */
export function healthCoverWaiverOf(row: { healthCoverWaiver: string | null; healthCoverWaiverProof: boolean; healthCoverWaiverInAct: boolean; healthCoverWaiverUntil: string | null }): HealthCoverWaiverFacts | null {
  const kind = HEALTH_COVER_WAIVERS.find((k) => k === row.healthCoverWaiver)
  return kind ? { kind, proofGiven: row.healthCoverWaiverProof, providedByAct: row.healthCoverWaiverInAct, until: row.healthCoverWaiverUntil } : null
}

export const healthCoverActOf = (value: string | null | undefined): HealthCoverAct | null => HEALTH_COVER_ACTS.find((a) => a === value) ?? null
