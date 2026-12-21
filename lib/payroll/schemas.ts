/**
 * Input of the payroll module (docs/paie.md): employees with the identity
 * the DSN declares and the contract their payslips are computed from, the
 * payroll settings of the company, the variable elements of a month, the
 * values of a month that @kledg/law takes as inputs, and the DSN files.
 * Pure (zod only), usable on both sides.
 */

import { z } from 'zod'
import { SALARY_PAYMENT_METHODS } from './salary-payment'
import { calendarDay, centsField, optionalCalendarDay, optionalText } from '@/lib/api/zod-fields'
import { HEALTH_COVER_ACTS, HEALTH_COVER_WAIVERS } from './health-cover'
import { AGREEMENT_CATEGORIES, WORKING_TIME_ARRANGEMENTS } from './collective-agreement'

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
export const monthField = z.string({ error: 'Le mois est requis' }).regex(MONTH, 'Mois invalide (AAAA-MM)')

const name = (label: string) => z.string({ error: `${label} est requis` }).trim().min(1, `${label} est requis`).max(100, '100 caractères au maximum')
const basisPoints = (max: number, message: string) => z.number({ error: message }).int(message).min(0, message).max(max, message)
const pattern = (re: RegExp, message: string) =>
  z
    .string()
    .nullable()
    .transform((v) => (v?.trim() ? v.trim().toUpperCase().replace(/\s+/g, '') : null))
    .refine((v) => v === null || re.test(v), message)
    .optional()

/** NIR without its key: sex, year, month, department (2A, 2B in Corsica), commune, order (13 characters). */
export const NIR = /^[12378][0-9]{4}(2A|2B|[0-9]{2})[0-9]{6}$/

const identity = {
  usageName: optionalText(100),
  jobTitle: optionalText(120),
  employeeNumber: optionalText(30),
  nir: pattern(NIR, 'NIR invalide : les 13 premiers caractères du numéro de sécurité sociale, sans la clé.'),
  birthDate: optionalCalendarDay('Date de naissance invalide'),
  birthPlace: optionalText(60),
  birthDepartment: pattern(/^([0-9]{2,3}|2A|2B)$/, 'Département de naissance invalide (99 à l’étranger)'),
  birthCountry: pattern(/^[A-Z]{2}$/, 'Pays de naissance invalide : le code ISO à deux lettres, FR par exemple.'),
  addressLine: optionalText(120),
  postalCode: optionalText(10),
  city: optionalText(60),
  /** Country of the tax domicile when it is not France (CGI art. 4 B): the withholding of CGI art. 182 A replaces the prélèvement à la source. */
  taxCountry: pattern(/^[A-Z]{2}$/, 'Pays du domicile fiscal invalide : le code ISO à deux lettres, BE par exemple.'),
  /** Waiver of the collective health cover (lib/payroll/health-cover.ts), its proof, whether the act provides it, and the end of the cover it rests on. */
  healthCoverWaiver: z.enum(HEALTH_COVER_WAIVERS, { error: 'Cas de dispense de la complémentaire santé inconnu' }).nullable().optional(),
  healthCoverWaiverProof: z.boolean().optional(),
  healthCoverWaiverInAct: z.boolean().optional(),
  healthCoverWaiverUntil: optionalCalendarDay('Date de fin de la couverture invalide'),
  /** The employee asked to be paid in cash (C. trav. art. L3241-1, alinéa 3) and for the advance of the fortnight (L3242-1, alinéa 3): lib/payroll/salary-payment.ts. */
  cashPaymentRequested: z.boolean().optional(),
  fortnightAdvanceRequested: z.boolean().optional(),
}

const optionalCents = (message: string) => z.number({ error: message }).int(message).min(0, message).max(10_000_000_000, message).optional()

/** Benefits in kind a contract gives each month, valued under the arrêté du 25 février 2025 (lib/payroll/benefits-in-kind.ts). */
export const ContractBenefitsSchema = z.object({
  housing: z.object({ rooms: z.number({ error: 'Nombre de pièces invalide' }).int('Nombre de pièces invalide').min(1, 'Nombre de pièces invalide').max(20, 'Nombre de pièces invalide') }).nullable().optional(),
  vehicle: z
    .object({
      providedOn: calendarDay('Date de mise à disposition du véhicule invalide'),
      method: z.enum(['flat', 'actual'], { error: 'Évaluation du véhicule inconnue : forfait (flat) ou dépenses réelles (actual)' }),
      leased: z.boolean(),
      olderThanFiveYears: z.boolean().default(false),
      fuelPaidByEmployer: z.boolean().default(false),
      fuelInFlatRate: z.boolean().optional(),
      electricEligible: z.boolean().optional(),
      purchaseCostCents: optionalCents('Coût d’achat du véhicule invalide'),
      yearlyLeaseCostCents: optionalCents('Coût annuel de la location invalide'),
      yearlyFuelCents: optionalCents('Carburant annuel invalide'),
      yearlyInsuranceAndMaintenanceCents: optionalCents('Assurance et entretien annuels invalides'),
    })
    .refine((v) => (v.leased ? v.yearlyLeaseCostCents !== undefined : v.purchaseCostCents !== undefined), { message: 'Indiquez le coût d’achat du véhicule, ou son coût annuel de location s’il est loué.' })
    .nullable()
    .optional(),
  ntic: z
    .object({
      method: z.enum(['flat', 'actual'], { error: 'Évaluation des outils numériques inconnue : forfait (flat) ou dépenses réelles (actual)' }),
      costCents: z.number({ error: 'Coût des outils numériques invalide' }).int('Coût des outils numériques invalide').min(0, 'Coût des outils numériques invalide'),
      actualYearlyCents: optionalCents('Dépenses réelles des outils numériques invalides'),
    })
    .nullable()
    .optional(),
})
export type ContractBenefitsInput = z.infer<typeof ContractBenefitsSchema>

const contractFields = {
  executive: z.boolean(),
  /** Mandat social only: the company pays the death cover of cadres for the officer. */
  officerDeathCover: z.boolean(),
  monthlyGrossCents: centsField({ min: 0, negative: 'Le salaire brut ne peut pas être négatif' }),
  workingTimeShare: z.number({ error: 'Temps de travail invalide' }).gt(0, 'Temps de travail invalide').max(1, 'Le temps de travail est au plus un temps plein'),
  withholdingRateBp: basisPoints(4_300, 'Taux de prélèvement à la source invalide').nullable(),
  /** Identifier of the rate in the DGFiP's compte rendu (S21.G00.50.008). */
  withholdingRateId: pattern(/^[1-9][0-9]{0,17}$/, 'Identifiant du taux de prélèvement invalide : le nombre du compte rendu de la DGFiP, 18 chiffres au plus.'),
  contractNumber: optionalText(20),
  conventionalStatus: pattern(/^[0-9]{2}$/, 'Statut conventionnel invalide (code à deux chiffres de la norme DSN)'),
  pcsEse: z
    .string()
    .nullable()
    .transform((v) => (v?.trim() ? v.trim().toLowerCase() : null))
    .refine((v) => v === null || /^[0-9]{3}[a-z]$/.test(v), 'Code PCS-ESE invalide : trois chiffres et une lettre, 462b par exemple.')
    .optional(),
  fixedTermReason: pattern(/^[0-9]{2}$/, 'Motif de recours invalide (code à deux chiffres de la norme DSN, 02 pour un accroissement d’activité)'),
  idcc: pattern(/^[0-9A-Z]{4}$/, 'IDCC invalide : quatre caractères, 9999 sans convention collective.'),
  /** Classification in the agreement's grid (lib/payroll/collective-agreement.ts): IDCC 1486 category and coefficient, IDCC 1979 level and échelon, IDCC 2216 level and période d'accueil. */
  agreementCategory: z.enum(AGREEMENT_CATEGORIES, { error: 'Catégorie inconnue : etam (ETAM) ou ic (ingénieurs et cadres)' }).nullable().optional(),
  agreementCoefficient: z.number({ error: 'Coefficient invalide' }).int('Coefficient invalide').min(1, 'Coefficient invalide').max(9_999, 'Coefficient invalide').nullable().optional(),
  agreementLevel: z.number({ error: 'Niveau invalide' }).int('Niveau invalide').min(1, 'Niveau invalide').max(99, 'Niveau invalide').nullable().optional(),
  agreementEchelon: z.number({ error: 'Échelon invalide' }).int('Échelon invalide').min(1, 'Échelon invalide').max(99, 'Échelon invalide').nullable().optional(),
  agreementWelcomePeriod: z.boolean({ error: 'Période d’accueil invalide' }).optional(),
  /** IDCC 1486 working-time arrangement (accord du 22 juin 1999, chap. II): standard, missions or forfait-jours. */
  workingTimeArrangement: z.enum(WORKING_TIME_ARRANGEMENTS, { error: 'Modalité de temps de travail inconnue : standard, missions ou forfait-jours' }).nullable().optional(),
  benefits: ContractBenefitsSchema.nullable().optional(),
}

export const CreateEmployeeBodySchema = z
  .object({
    firstName: name('Le prénom'),
    lastName: name('Le nom'),
    ...identity,
    contract: z.object({
      kind: z.enum(['permanent', 'fixed_term', 'corporate_officer'], { error: 'Type de contrat inconnu : CDI, CDD ou mandat social' }).default('permanent'),
      startDate: calendarDay('Date d’embauche invalide'),
      endDate: calendarDay('Date de fin invalide').nullable().default(null),
      ...contractFields,
      executive: contractFields.executive.default(false),
      officerDeathCover: contractFields.officerDeathCover.default(false),
      workingTimeShare: contractFields.workingTimeShare.default(1),
      withholdingRateBp: contractFields.withholdingRateBp.default(null),
    }),
  })
  .refine((b) => b.contract.endDate === null || b.contract.endDate >= b.contract.startDate, { message: 'La date de fin précède la date d’embauche', path: ['contract', 'endDate'] })
  .refine((b) => b.contract.kind === 'fixed_term' || b.contract.endDate === null, { message: 'Un CDI ou un mandat n’a de date de fin qu’à sa rupture : indiquez-la en modifiant le contrat.', path: ['contract', 'endDate'] })
  .refine((b) => b.contract.kind !== 'corporate_officer' || b.contract.workingTimeShare === 1, { message: 'Un mandataire social n’a pas de temps de travail : laissez le temps plein.', path: ['contract', 'workingTimeShare'] })
export type CreateEmployeeBody = z.input<typeof CreateEmployeeBodySchema>

/** Changes to an employee and, optionally, one of its contracts: an absent field is left unchanged. */
export const UpdateEmployeeBodySchema = z.object({
  employeeId: z.string({ error: 'Salarié requis' }).min(1, 'Salarié requis'),
  firstName: name('Le prénom').optional(),
  lastName: name('Le nom').optional(),
  ...identity,
  contract: z
    .object({
      contractId: z.string({ error: 'Contrat requis' }).min(1, 'Contrat requis'),
      endDate: optionalCalendarDay('Date de fin invalide'),
      endReason: pattern(/^[0-9]{3}$/, 'Motif de rupture invalide (code à trois chiffres de la norme DSN)'),
      /** Préavis of the end of the contract (S21.G00.63), for the signalement of the end of the contract. */
      noticeType: pattern(/^[0-9]{2}$/, 'Préavis invalide (code à deux chiffres de la norme DSN, 90 sans préavis)'),
      noticeStartDate: optionalCalendarDay('Date de début du préavis invalide'),
      noticeEndDate: optionalCalendarDay('Date de fin du préavis invalide'),
      endNotifiedOn: optionalCalendarDay('Date de notification de la rupture invalide'),
      lastPaidDay: optionalCalendarDay('Dernier jour travaillé et payé invalide'),
      executive: contractFields.executive.optional(),
      officerDeathCover: contractFields.officerDeathCover.optional(),
      monthlyGrossCents: contractFields.monthlyGrossCents.optional(),
      workingTimeShare: contractFields.workingTimeShare.optional(),
      withholdingRateBp: contractFields.withholdingRateBp.optional(),
      withholdingRateId: contractFields.withholdingRateId,
      contractNumber: contractFields.contractNumber,
      conventionalStatus: contractFields.conventionalStatus,
      pcsEse: contractFields.pcsEse,
      idcc: contractFields.idcc,
      agreementCategory: contractFields.agreementCategory,
      agreementCoefficient: contractFields.agreementCoefficient,
      agreementLevel: contractFields.agreementLevel,
      agreementEchelon: contractFields.agreementEchelon,
      agreementWelcomePeriod: contractFields.agreementWelcomePeriod,
      workingTimeArrangement: contractFields.workingTimeArrangement,
      fixedTermReason: contractFields.fixedTermReason,
      benefits: contractFields.benefits,
    })
    .optional(),
})
export type UpdateEmployeeBody = z.input<typeof UpdateEmployeeBodySchema>

const headcounts = z.array(z.number({ error: 'Effectif invalide' }).int('Effectif invalide').min(0, 'Effectif invalide').max(1_000_000, 'Effectif invalide')).max(5, 'Les effectifs des cinq années précédentes au plus')

export const PayrollSettingsBodySchema = z.object({
  establishmentId: z.string().min(1).nullable().default(null),
  contactName: optionalText(80),
  contactEmail: z.email('Adresse e-mail invalide').max(100).nullable().optional(),
  contactPhone: optionalText(20),
  urssafId: pattern(/^[0-9]{14}$/, 'SIRET de l’URSSAF invalide (14 chiffres)'),
  pensionId: pattern(/^[0-9]{14}$/, 'SIRET du groupe de retraite complémentaire invalide (14 chiffres)'),
  paymentIban: pattern(/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/, 'IBAN invalide'),
  accidentRiskCode: pattern(/^[0-9A-Z]{5,6}$/, 'Code risque AT invalide : cinq ou six caractères, 722ZE par exemple.'),
  establishmentInseeCode: pattern(/^([0-9]{5}|2[AB][0-9]{3})$/, 'Code INSEE de la commune invalide : cinq caractères, 75056 pour Paris (ce n’est pas le code postal).'),
  deathCoverContractRef: optionalText(30),
  deathCoverInsurerCode: pattern(/^(P[0-9]{4}|A[0-9A-Z]{5}|[0-9]{9}|[0-9A-Z]{9})$/, 'Code de l’organisme de prévoyance invalide : P suivi de quatre chiffres, A suivi de cinq caractères ou neuf caractères, comme sur le contrat.'),
  deathCoverDelegateCode: pattern(/^[0-9A-Z]{6}$/, 'Code délégataire de gestion invalide : six caractères, donnés par l’organisme.'),
  previousHeadcounts: headcounts.default([]),
  /** Compte AT/MP on net-entreprises.fr (CSS art. D242-6-2): day it was opened, and the rate it notified with the day it applies from. */
  accidentAccountOpenedOn: optionalCalendarDay('Date d’ouverture du compte AT/MP invalide'),
  notifiedAccidentRateBp: basisPoints(10_000, 'Taux AT/MP notifié invalide').nullable().optional(),
  notifiedAccidentRateFrom: optionalCalendarDay('Date d’effet du taux AT/MP invalide'),
  /** Revaluation rates of the benefits in kind, one per year from 2026 (arrêté du 25 février 2025, art. 8). */
  benefitRevaluationRatesBp: z.array(basisPoints(2_000, 'Taux de revalorisation des avantages en nature invalide')).max(30, 'Trente années au plus').default([]),
  /** Collective health cover (CSS art. L911-7): monthly contribution per employee, its employer part, the act that set it up. */
  healthCoverMonthlyCents: centsField({ min: 0, negative: 'La cotisation de complémentaire santé ne peut pas être négative' }).nullable().optional(),
  healthCoverEmployerCents: centsField({ min: 0, negative: 'La part patronale ne peut pas être négative' }).nullable().optional(),
  healthCoverAct: z.enum(HEALTH_COVER_ACTS, { error: 'Acte de mise en place inconnu : unilateral, agreement ou referendum' }).nullable().optional(),
  /** IDCC of the collective agreement of the main activity (C. trav. art. L2261-2), 9999 without one: the default of the contracts. */
  idcc: pattern(/^[0-9A-Z]{4}$/, 'IDCC invalide : quatre caractères, 9999 sans convention collective.'),
})
export type PayrollSettingsBody = z.input<typeof PayrollSettingsBodySchema>

export const PayPeriodSettingsSchema = z.object({
  headcount: z.number({ error: 'Effectif invalide' }).int('Effectif invalide').min(0, 'Effectif invalide').max(1_000_000, 'Effectif invalide'),
  accidentRateBp: basisPoints(10_000, 'Taux AT/MP invalide'),
  mobilityRateBp: basisPoints(10_000, 'Taux de versement mobilité invalide').default(0),
  mobilityPopulation: z.number({ error: 'Population invalide' }).int('Population invalide').min(0, 'Population invalide').max(100_000_000, 'Population invalide').nullable().default(null),
  /** Date the pay is paid (C. trav. art. R3243-1, 9°); null: the last day of the month. */
  paymentDate: calendarDay('Date de paiement invalide').nullable().default(null),
  /** How the net pay is paid (C. trav. art. L3241-1). */
  paymentMethod: z.enum(SALARY_PAYMENT_METHODS, { error: 'Mode de paiement inconnu : virement, chèque barré ou espèces' }).default('transfer'),
})
export type PayPeriodSettings = z.infer<typeof PayPeriodSettingsSchema>

export const PayElementsSchema = z.object({
  absenceHours: z.number({ error: 'Heures d’absence invalides' }).min(0, 'Heures d’absence invalides').max(400, 'Heures d’absence invalides').default(0),
  absenceDays: z.number({ error: 'Jours d’absence invalides' }).int('Jours d’absence invalides').min(0, 'Jours d’absence invalides').max(31, 'Jours d’absence invalides').default(0),
  weeklyOvertimeHours: z.array(z.number({ error: 'Heures supplémentaires invalides' }).min(0, 'Heures supplémentaires invalides').max(48, 'Heures supplémentaires invalides')).max(6, 'Six semaines au plus').default([]),
  bonusCents: centsField({ min: 0 }).default(0),
  benefitInKindCents: centsField({ min: 0 }).default(0),
  /** Meals provided in the month (arrêté du 25 février 2025, art. 1). */
  meals: z
    .object({
      count: z.number({ error: 'Nombre de repas invalide' }).int('Nombre de repas invalide').min(0, 'Nombre de repas invalide').max(62, 'Nombre de repas invalide'),
      contributionPerMealCents: z.number({ error: 'Participation par repas invalide' }).int('Participation par repas invalide').min(0, 'Participation par repas invalide').max(10_000, 'Participation par repas invalide').default(0),
      canteen: z.boolean().default(false),
    })
    .nullable()
    .default(null),
  advanceCents: centsField({ min: 0 }).default(0),
  leaveDaysTaken: z.number({ error: 'Jours de congés invalides' }).min(0, 'Jours de congés invalides').max(31, 'Jours de congés invalides').default(0),
  endIndemnityOwed: z.boolean().default(true),
  /** Public transport or bike-hire passes bought by the employee for the month (C. trav. art. R3261-1). */
  transportPassCostCents: centsField({ min: 0 }).default(0),
  /**
   * Indemnity of rupture paid with the last pay, how the contract ended, the indemnity of the collective agreement when
   * it is above the legal one, and for a rupture conventionnelle whether the employee may claim a pension (CGI art. 80
   * duodecies, 1, 6°): Kledg computes the part not taxable with @kledg/law.
   */
  terminationIndemnityCents: centsField({ min: 0 }).default(0),
  terminationConventionalCents: centsField({ min: 0 }).default(0),
  terminationPensionEntitled: z.boolean().default(false),
  /** For a corporate officer: officer_forced_departure (CGI art. 80 duodecies, 2) or officer_departure. */
  terminationKind: z
    .enum(['agreed_termination', 'forced_retirement', 'dismissal', 'officer_forced_departure', 'officer_departure'], { error: 'Fin du contrat inconnue : agreed_termination, forced_retirement, dismissal, officer_forced_departure ou officer_departure' })
    .nullable()
    .default(null),
  /** Intéressement and participation paid in the month. */
  incentiveBonusCents: centsField({ min: 0 }).default(0),
  profitSharingCents: centsField({ min: 0 }).default(0),
  /** Daily allowances of the sécurité sociale and employer-funded prévoyance for the days of a work stoppage in the month. */
  sickAllowancesCents: centsField({ min: 0 }).default(0),
  /** Days of paid leave earned and not taken, paid at the end of the contract (C. trav. art. L3141-28). */
  leaveDaysOwed: z.number({ error: 'Jours de congés dus invalides' }).min(0, 'Jours de congés dus invalides').max(60, 'Jours de congés dus invalides').default(0),
})
export type PayElementsInput = z.infer<typeof PayElementsSchema>

export const SavePayElementsBodySchema = z.object({ month: monthField, contractId: z.string({ error: 'Contrat requis' }).min(1, 'Contrat requis'), elements: PayElementsSchema })
export type SavePayElementsBody = z.input<typeof SavePayElementsBodySchema>

export const PayPeriodQuerySchema = z.object({ month: monthField })

export const ComputePayPeriodBodySchema = z
  .object({ month: monthField, settings: PayPeriodSettingsSchema })
  .refine((b) => b.settings.paymentDate === null || paymentDateFits(b.month, b.settings.paymentDate), {
    message: 'La date de paiement tombe dans le mois de la paie ou dans le mois suivant.',
    path: ['settings', 'paymentDate'],
  })

/** A pay is paid in its month or in the next one. */
export function paymentDateFits(month: string, day: string): boolean {
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return day.slice(0, 7) === month || day.slice(0, 7) === next
}
export type ComputePayPeriodBody = z.input<typeof ComputePayPeriodBodySchema>

export const MonthBodySchema = z.object({ month: monthField })
export type MonthBody = z.input<typeof MonthBodySchema>
export const PayrollEntryBodySchema = MonthBodySchema
export type PayrollEntryBody = MonthBody

export const PayslipQuerySchema = z.object({ payslipId: z.string({ error: 'Bulletin requis' }).min(1, 'Bulletin requis'), format: z.enum(['pdf', 'json']).default('pdf') })

/** A DSN file read in the browser and sent as text (at most 5 MB). */
export const ImportDsnBodySchema = z.object({
  fileName: z.string({ error: 'Nom de fichier requis' }).trim().min(1, 'Nom de fichier requis').max(200, '200 caractères au maximum'),
  content: z.string({ error: 'Fichier DSN requis' }).min(1, 'Le fichier DSN est vide').max(5_000_000, 'Fichier DSN trop volumineux (5 Mo au plus)'),
})
export type ImportDsnBody = z.input<typeof ImportDsnBodySchema>

export const ExportDsnQuerySchema = z.object({ month: monthField, test: z.enum(['true', 'false']).default('false').transform((v) => v === 'true') })

const stoppageReason = z.enum(['01', '02', '03', '04', '05', '06', '07', '09', '19', '20'], { error: 'Motif de l’arrêt invalide (code de la norme DSN : 01 maladie, 06 accident du travail...)' })
const stoppageFields = {
  reason: stoppageReason,
  lastWorkedDay: calendarDay('Dernier jour travaillé invalide'),
  expectedEndDate: calendarDay('Date de fin prévisionnelle invalide'),
  knownOn: calendarDay('Date à laquelle l’employeur a eu connaissance de l’arrêt invalide'),
  accidentDate: optionalCalendarDay('Date de l’accident invalide'),
  subrogation: z.boolean().default(false),
  subrogationStartDate: optionalCalendarDay('Date de début de subrogation invalide'),
  subrogationEndDate: optionalCalendarDay('Date de fin de subrogation invalide'),
  returnDate: optionalCalendarDay('Date de reprise invalide'),
  returnReason: z.enum(['01', '03'], { error: 'Motif de reprise invalide (01 reprise normale, 03 temps partiel pour raison personnelle)' }).nullable().optional(),
  /** The medical certificate reached the employer within 48 hours (C. trav. art. L1226-1). */
  certifiedWithin48Hours: z.boolean().default(true),
}

/** A work stoppage of a contract (arrêt de travail), the facts its signalement declares (S21.G00.60). */
export const WorkStoppageBodySchema = z.object({ contractId: z.string({ error: 'Contrat requis' }).min(1, 'Contrat requis'), ...stoppageFields })
export type WorkStoppageBody = z.input<typeof WorkStoppageBodySchema>

/** Changes to a work stoppage, its return to work for instance: an absent field is left unchanged. */
export const UpdateWorkStoppageBodySchema = z.object({
  stoppageId: z.string({ error: 'Arrêt requis' }).min(1, 'Arrêt requis'),
  reason: stoppageReason.optional(),
  lastWorkedDay: stoppageFields.lastWorkedDay.optional(),
  expectedEndDate: stoppageFields.expectedEndDate.optional(),
  knownOn: stoppageFields.knownOn.optional(),
  accidentDate: stoppageFields.accidentDate,
  subrogation: z.boolean().optional(),
  subrogationStartDate: stoppageFields.subrogationStartDate,
  subrogationEndDate: stoppageFields.subrogationEndDate,
  returnDate: stoppageFields.returnDate,
  returnReason: stoppageFields.returnReason,
  certifiedWithin48Hours: z.boolean().optional(),
})
export type UpdateWorkStoppageBody = z.input<typeof UpdateWorkStoppageBodySchema>

/**
 * A signalement d'évènement to export: a work stoppage (by its id), an early return (by the id of its stoppage) or
 * the end of a contract (by the contract id); cancel only for the end of a contract, to withdraw the one sent.
 */
export const ExportSignalQuerySchema = z.object({
  kind: z.enum(['work_stoppage', 'work_return', 'end_of_contract'], { error: 'Signalement inconnu : work_stoppage, work_return ou end_of_contract' }),
  id: z.string({ error: 'Arrêt ou contrat requis' }).min(1, 'Arrêt ou contrat requis'),
  test: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  cancel: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
})
export type ExportSignalQuery = z.input<typeof ExportSignalQuerySchema>

export const WorkStoppageQuerySchema = z.object({ stoppageId: z.string({ error: 'Arrêt requis' }).min(1, 'Arrêt requis') })

/** An exercise of options or BSPCE, or a final acquisition of free shares (lib/payroll/equity-gains.ts). */
const EquityGainFields = z.object({
  employeeId: z.string().min(1).max(100).nullable().optional(),
  beneficiaryName: name('Le nom du bénéficiaire'),
  plan: z.enum(['stock_options', 'free_shares', 'bspce'], { error: 'Dispositif inconnu\u00a0: stock_options, free_shares ou bspce' }),
  grantedOn: optionalCalendarDay('Date d’attribution invalide'),
  acquiredOn: calendarDay('Date de levée ou d’acquisition définitive invalide'),
  soldOn: optionalCalendarDay('Date de cession invalide'),
  gainCents: centsField({ min: 0, negative: 'Le gain ne peut pas être négatif' }).nullable().optional(),
  nonResident: z.boolean().default(false),
  threeYearsInCompany: z.boolean().default(true),
  inDsn: z.boolean().default(true),
  accountKeptElsewhere: z.boolean().default(false),
  /** Employer contribution of CSS art. L137-13: base of the options and its value, or the value of the free shares acquired; the exemption conditions of free shares. */
  optionsBase: z.enum(['fair_value', 'quarter_of_shares'], { error: 'Base des options inconnue : fair_value ou quarter_of_shares' }).nullable().optional(),
  contributionValueCents: centsField({ min: 0, negative: 'La valeur ne peut pas être négative' }).nullable().optional(),
  noDividendSinceCreation: z.boolean().default(false),
  companySize: z.enum(['sme', 'mid_cap'], { error: 'Taille de société inconnue : sme ou mid_cap' }).nullable().optional(),
  deMinimisRespected: z.boolean().default(false),
  /** The gain is taxed as salary (CSS art. L137-14). */
  gainTaxedAsSalary: z.boolean().default(false),
})
type EquityGainFieldsOut = z.output<typeof EquityGainFields>
const grantDated = (b: EquityGainFieldsOut) => b.plan === 'bspce' || !!b.grantedOn
const soldAfter = (b: EquityGainFieldsOut) => !b.soldOn || b.soldOn >= b.acquiredOn
const GRANT_MESSAGE = { message: 'Indiquez la date d’attribution des options ou des actions gratuites.', path: ['grantedOn'] }
const SALE_MESSAGE = { message: 'La cession ne peut pas précéder la levée ou l’acquisition.', path: ['soldOn'] }

export const EquityGainBodySchema = EquityGainFields.refine(grantDated, GRANT_MESSAGE).refine(soldAfter, SALE_MESSAGE)
export type EquityGainBody = z.input<typeof EquityGainBodySchema>

export const UpdateEquityGainBodySchema = EquityGainFields.extend({ equityGainId: z.string({ error: 'Gain requis' }).min(1, 'Gain requis') }).refine(grantDated, GRANT_MESSAGE).refine(soldAfter, SALE_MESSAGE)
export type UpdateEquityGainBody = z.input<typeof UpdateEquityGainBodySchema>

export const EquityGainQuerySchema = z.object({ equityGainId: z.string({ error: 'Gain requis' }).min(1, 'Gain requis') })
