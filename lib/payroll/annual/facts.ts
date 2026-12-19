/**
 * What the company tells Kledg of a calendar year for the yearly and
 * headcount-threshold payroll obligations (PayrollAnnualFacts), the facts
 * the articles leave to the employer and the payroll of Kledg does not
 * hold: the beneficiaries of the employment obligation of disabled workers
 * and the deductions of their contribution (C. trav. art. D5212-3, D5212-20
 * to D5212-24), the work-study employees (L6242-1), the construction effort
 * invested (CCH art. L313-1), a value-sharing scheme in place (loi n°
 * 2023-1107, art. 5), the BTP activity (C. trav. art. D3141-12), the
 * exposures to risk factors (D4163-2), the foreign workers hired (CESEDA
 * art. L436-10) and the apprenticeship contracts signed (D6224-1).
 * Pure (zod only), usable on both sides.
 */

import { z } from 'zod'
import { calendarDay, centsField } from '@/lib/api/zod-fields'

const count = (message: string, max = 1_000_000) => z.number({ error: message }).min(0, message).max(max, message)
const whole = (message: string, max = 1_000_000) => count(message, max).int(message)
const name = z.string({ error: 'Le nom est requis' }).trim().min(1, 'Le nom est requis').max(100, '100 caractères au maximum')
const cents = (message: string) => centsField({ min: 0, negative: message }).default(0)
const optionalWhole = (message: string, max = 10_000) => whole(message, max).optional()

/** Hours, nights or interventions of an employee over the year beyond which a risk factor is declared (C. trav. art. D4163-2). */
export const RiskExposureFactsSchema = z.object({
  employeeName: name,
  nightWorkNights: optionalWhole('Nombre de nuits invalide', 366),
  alternatingShiftNights: optionalWhole('Nombre de nuits invalide', 366),
  repetitiveWorkHours: optionalWhole('Nombre d’heures invalide', 8_784),
  noiseHours: optionalWhole('Nombre d’heures invalide', 8_784),
  noisePeaks: optionalWhole('Nombre de pics invalide', 100_000),
  extremeTemperatureHours: optionalWhole('Nombre d’heures invalide', 8_784),
  hyperbaricInterventions: optionalWhole('Nombre d’interventions invalide', 10_000),
  /** The contract ended in the year (null: still running on 31 December), and lasted less than one month (C. trav. art. R4163-8, I and II). */
  contractEnd: calendarDay('Date de fin du contrat invalide').nullable().optional(),
  shortContract: z.boolean().optional(),
})

/** A foreign worker hired or admitted to work in France in the year (CESEDA art. L436-10, D436-1). */
export const ForeignWorkerFactsSchema = z.object({
  employeeName: name,
  /** First day of work in France. */
  firstWorkDay: calendarDay('Premier jour de travail invalide'),
  /** Day of the taxable event (visa of the contract or work permit); the first work day when not given. */
  taxableEventOn: calendarDay('Date de l’autorisation de travail invalide').nullable().optional(),
  contractMonths: whole('Durée du contrat invalide (en mois)', 600),
  monthlyGrossCents: centsField({ min: 0, negative: 'Le salaire ne peut pas être négatif' }),
  seasonal: z.boolean().default(false),
  seasonalMonths: optionalWhole('Nombre de mois invalide', 12),
  youngProfessional: z.boolean().default(false),
  languageAssistant: z.boolean().default(false),
  exempt: z.boolean().default(false),
})

/** An apprenticeship contract signed in the year, to send to the OPCO (C. trav. art. D6224-1). */
export const ApprenticeContractFactsSchema = z.object({
  employeeName: name,
  startDate: calendarDay('Date de début du contrat invalide'),
})

export const PayrollAnnualFactsSchema = z.object({
  /** OETH: beneficiaries employed in the year, under 50 and from 50 (annual average, D5212-3), and the deductions of the contribution. */
  disabledBeneficiaries: count('Nombre de bénéficiaires invalide').default(0),
  disabledBeneficiaries50AndOver: count('Nombre de bénéficiaires invalide').default(0),
  /** Price excluding VAT of the contracts with the sheltered sector, less their costs (D5212-22). */
  shelteredContractsNetCents: cents('Le montant ne peut pas être négatif'),
  /** Deductible expenses of L5212-11 (D5212-23). */
  disabledExpensesCents: cents('Le montant ne peut pas être négatif'),
  /** Headcount in jobs requiring particular aptitude (D5212-24). */
  aptitudeJobsHeadcount: count('Effectif invalide').default(0),
  /** For more than three years: no beneficiary employed, no contract with the sheltered sector and no agreement (D5212-21). */
  noDisabledActionThreeYears: z.boolean().default(false),
  /** CSA: work-study employees of the year and of the year before (annual headcount, L6242-1, II). */
  workStudyHeadcount: count('Effectif invalide').default(0),
  previousWorkStudyHeadcount: count('Effectif invalide').default(0),
  /** PEEC: amount invested with Action Logement on the pay of the year, and the surplus invested before (CCH art. L313-1). */
  constructionInvestedCents: cents('Le montant ne peut pas être négatif'),
  constructionCarriedSurplusCents: cents('Le montant ne peut pas être négatif'),
  /** A participation, intéressement, employee savings contribution or value-sharing bonus already applies (loi n° 2023-1107, art. 5). */
  valueSharingSchemeInPlace: z.boolean().default(false),
  /** Main activity under the national agreements of building and public works (D3141-12). */
  constructionActivity: z.boolean().default(false),
  mainActivityOtherAgreement: z.boolean().default(false),
  d3141_15Agreement: z.boolean().default(false),
  riskExposures: z.array(RiskExposureFactsSchema).max(500, '500 salariés au maximum').default([]),
  foreignWorkers: z.array(ForeignWorkerFactsSchema).max(500, '500 salariés au maximum').default([]),
  apprenticeContracts: z.array(ApprenticeContractFactsSchema).max(500, '500 contrats au maximum').default([]),
})
export type PayrollAnnualFacts = z.output<typeof PayrollAnnualFactsSchema>
export type PayrollAnnualFactsInput = z.input<typeof PayrollAnnualFactsSchema>
export type RiskExposureFacts = z.output<typeof RiskExposureFactsSchema>
export type ForeignWorkerFacts = z.output<typeof ForeignWorkerFactsSchema>

export const EMPTY_ANNUAL_FACTS: PayrollAnnualFacts = PayrollAnnualFactsSchema.parse({})

/** The facts stored for a year, read leniently: a value that no longer parses falls back to the empty facts. */
export function parseAnnualFacts(value: unknown): PayrollAnnualFacts {
  const parsed = PayrollAnnualFactsSchema.safeParse(value ?? {})
  return parsed.success ? parsed.data : EMPTY_ANNUAL_FACTS
}

const yearField = z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2020, 'Année invalide').max(2100, 'Année invalide')

export const AnnualPayrollQuerySchema = z.object({ year: yearField.optional() })
export type AnnualPayrollQuery = z.input<typeof AnnualPayrollQuerySchema>

export const SaveAnnualFactsBodySchema = z.object({ year: yearField, facts: PayrollAnnualFactsSchema })
export type SaveAnnualFactsBody = z.input<typeof SaveAnnualFactsBodySchema>
