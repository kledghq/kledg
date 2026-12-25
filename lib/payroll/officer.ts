/**
 * The office of a corporate officer by legal form, as CSS art. L311-3 names
 * it (@kledg/law Securite_sociale_l311_3.dirigeantAssimileSalarie): the forms
 * whose officers the payroll covers. Président of a SAS, SASU or SELAS (23°),
 * président, directeur général or directeur général délégué of a SA (12°).
 * The gérant of a SARL (11°, assimilé only when the gérants hold half the
 * capital or less) is not covered yet.
 */

import * as Securite_sociale_l311_3 from '@kledg/law/Securite_sociale_l311_3'
import { UNIT, date, int, money, textInForce } from '@kledg/law/valeurs'
import type { ContractKind } from './compute-payslip'

/** An office of CSS art. L311-3: gérant of a SARL (11°), officer of a SA (12°), of a SCOP (13°), of a SAS (23°). */
export type ManagerOffice = 'sarl_manager' | 'sa_officer' | 'scop_officer' | 'sas_officer'

const FUNCTION: Record<ManagerOffice, Securite_sociale_l311_3.FonctionDirigeant> = {
  sarl_manager: Securite_sociale_l311_3.FonctionDirigeant.GerantSarl(UNIT),
  sa_officer: Securite_sociale_l311_3.FonctionDirigeant.DirigeantSocieteAnonyme(UNIT),
  scop_officer: Securite_sociale_l311_3.FonctionDirigeant.DirigeantCooperativeProduction(UNIT),
  sas_officer: Securite_sociale_l311_3.FonctionDirigeant.DirigeantSas(UNIT),
}

export interface ManagerStatus {
  /** Affiliated to the general scheme as an employee (assimilé salarié). */
  treatedAsEmployee: boolean
  /** The item of L311-3 that gives the affiliation (11, 12, 13 or 23), else null. */
  item: number | null
}

/**
 * Whether a manager holding `office` is affiliated to the general scheme on `asOf` (CSS art. L311-3, 11°, 12°, 13°,
 * 23°); null when @kledg/law holds no version of the article that day. A gérant of a SARL needs the capital and the
 * shares all the gérants hold.
 */
export function managerStatus(input: { asOf: string; office: ManagerOffice; capitalCents?: number; managersSharesCents?: number; paid?: boolean; employedInCompany?: boolean }): ManagerStatus | null {
  if (!textInForce(Securite_sociale_l311_3, input.asOf)) return null
  if (input.office === 'sarl_manager' && (input.capitalCents === undefined || input.managersSharesCents === undefined)) {
    throw new TypeError('capitalCents and managersSharesCents are required for a SARL manager (CSS L311-3, 11°)')
  }
  const r = Securite_sociale_l311_3.dirigeantAssimileSalarie({
    dateAppreciationIn: date(input.asOf),
    fonctionIn: FUNCTION[input.office],
    capitalIn: money(input.capitalCents ?? 0, 'capitalCents'),
    partsDesGerantsIn: money(input.managersSharesCents ?? 0, 'managersSharesCents'),
    remunereIn: input.paid ?? true,
    emploiSalarieDansLaSocieteIn: input.employedInCompany ?? false,
  })
  const item = int(r.alinea)
  return { treatedAsEmployee: r.assimileSalarie, item: item === 0 ? null : item }
}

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
export const OFFICER_FORMS = 'La paie d’un mandataire social couvre le président d’une SAS, SASU ou SELAS et les dirigeants d’une SA : indiquez une de ces formes juridiques dans les réglages de la société.'
