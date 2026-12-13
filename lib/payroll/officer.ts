/**
 * The office of a corporate officer by legal form, as CSS art. L311-3 names
 * it (@kledg/law managerTreatedAsEmployee): the forms whose officers the
 * payroll covers. Président of a SAS, SASU or SELAS (23°), président,
 * directeur général or directeur général délégué of a SA (12°). The gérant
 * of a SARL (11°, assimilé only when the gérants hold half the capital or
 * less) is not covered yet.
 */

import type { ManagerOffice } from '@kledg/law'
import type { ContractKind } from './compute-payslip'

const OFFICES: Record<string, ManagerOffice> = { SAS: 'sas_officer', SASU: 'sas_officer', SELAS: 'sas_officer', SA: 'sa_officer' }

/** The office of the officers of a company of this legal type, or null when the payroll does not cover them. */
export function officerOffice(legalType: string | null | undefined): ManagerOffice | null {
  return legalType ? (OFFICES[legalType] ?? null) : null
}

/** A contract kind stored in the database, as the payroll knows it. */
export function contractKindOf(kind: string): ContractKind {
  return kind === 'fixed_term' || kind === 'corporate_officer' ? kind : 'permanent'
}

/** Why a mandat social cannot be paid in this company. */
export const OFFICER_FORMS = 'La paie d’un mandataire social couvre le président d’une SAS, SASU ou SELAS et les dirigeants d’une SA : indiquez une de ces formes juridiques dans les réglages de la société.'
