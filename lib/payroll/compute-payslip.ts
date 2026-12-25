/**
 * The payslip of one employment contract for one month (docs/paie.md).
 *
 * Every legal value comes from @kledg/law: the SMIC, the legal working
 * time, the social security ceiling of the period, every rate, the overtime
 * premiums and reductions, the CSG base, the general reduction, AGIRC-ARRCO,
 * the end-of-contract indemnity of a CDD, the default rate of the
 * prélèvement à la source, and the headcount thresholds. This module holds
 * no rate, ceiling or threshold of its own. What @kledg/law takes as an
 * input, and Kledg therefore asks the employer for, is passed in
 * `employer`: the AT/MP rate notified to the establishment, the versement
 * mobilité rate voted by the mobility authority and its population, the
 * annual headcount and those of the five previous years (CSS art. L130-1).
 * The personalised rate of the prélèvement à la source is the
 * administration's, on the contract.
 *
 * The pay of the month: the monthly pay of the contract, prorated on the
 * calendar days of the contract within the month, less unpaid hours of
 * absence at the hourly rate of the contract (monthly pay over the monthly
 * hours of the contract), plus overtime (or the complementary hours of part
 * time) week by week, the bonus, the benefits in kind and, at the end of a
 * CDD, its indemnity. Prorating on calendar days and deducting absences at
 * the monthly hourly rate are Kledg's method, not a legal value: a
 * collective agreement may set another one (docs/paie.md).
 *
 * Year to date: the capped base of the old-age contributions and the FNAL
 * and the general reduction are regularised progressively over the calendar
 * year (CSS art. R242-2, II; D241-9), from the amounts of the previous
 * payslips of the employee with the same employer (`yearToDate`).
 *
 * A rule @kledg/law does not hold for the month stops the computation with
 * a French message: Kledg never guesses a rule (docs/law-as-code.md).
 *
 * A corporate officer (mandat social: président of a SAS or SASU, officers
 * of a SA) is affiliated to the régime général as an employee without an
 * employment contract (CSS art. L311-3, 12° and 23°, checked with
 * Securite_sociale_l311_3.dirigeantAssimileSalarie): a cadre's contributions on the remuneration of
 * the mandate, without unemployment insurance nor AGS (C. trav. art.
 * L5422-13 covers employees under a contract of employment), without the
 * réduction générale (CSS art. L241-13, I: pay under a contract of
 * employment), and without working time, overtime, paid leave or SMIC
 * (C. trav. art. L3121-1 and following, L3141-1, L3231-2 concern
 * employees). The same choices as the remuneration simulator
 * (docs/remuneration-dividendes.md).
 *
 * Pure: no database, no clock. Amounts in integer cents.
 */

import { valueBenefits, type BenefitKey, type ContractBenefits, type MealFacts } from './benefits-in-kind'
import { checkHealthCoverWaiver, type HealthCoverAct, type HealthCoverWaiverFacts } from './health-cover'
import { compensatoryLeave, completeMonthsBetween, dismissalNote, leaveReferenceStart, legalDismissalIndemnity, SERIOUS_MISCONDUCT_REASONS } from './end-of-contract'
import { checkAgreementPay, conventionalDismissalIndemnity, NO_CLASSIFICATION, type ContractClassification, type PayslipAgreement } from './collective-agreement'
import * as Ags_taux from '@kledg/law/Ags_taux'
import * as Arrete_2016_02_25_106923_1 from '@kledg/law/Arrete_2016_02_25_106923_1'
import * as Cgi_154_quinquies from '@kledg/law/Cgi_154_quinquies'
import * as Cgi_182_a from '@kledg/law/Cgi_182_a'
import * as Cgi_204_h from '@kledg/law/Cgi_204_h'
import * as Cgi_80_duodecies from '@kledg/law/Cgi_80_duodecies'
import * as Cgi_81_quater from '@kledg/law/Cgi_81_quater'
import * as Cgi_83 from '@kledg/law/Cgi_83'
import * as Construction_et_de_l_habitation_l813_5 from '@kledg/law/Construction_et_de_l_habitation_l813_5'
import * as General_des_collectivites_territoriales_l2333_64 from '@kledg/law/General_des_collectivites_territoriales_l2333_64'
import * as General_des_collectivites_territoriales_l2333_67 from '@kledg/law/General_des_collectivites_territoriales_l2333_67'
import * as Ordonnance_96_50_19 from '@kledg/law/Ordonnance_96_50_19'
import * as Prevoyance_cadres_1er from '@kledg/law/Prevoyance_cadres_1er'
import * as Reglement_chomage_2019_49 from '@kledg/law/Reglement_chomage_2019_49'
import * as Reglement_chomage_2019_50_1 from '@kledg/law/Reglement_chomage_2019_50_1'
import * as Securite_sociale_d241_21 from '@kledg/law/Securite_sociale_d241_21'
import * as Securite_sociale_d241_24 from '@kledg/law/Securite_sociale_d241_24'
import * as Securite_sociale_d241_3_1 from '@kledg/law/Securite_sociale_d241_3_1'
import * as Securite_sociale_d241_7 from '@kledg/law/Securite_sociale_d241_7'
import * as Securite_sociale_d241_9 from '@kledg/law/Securite_sociale_d241_9'
import * as Securite_sociale_d242_3 from '@kledg/law/Securite_sociale_d242_3'
import * as Securite_sociale_d242_4 from '@kledg/law/Securite_sociale_d242_4'
import * as Securite_sociale_d242_6_2 from '@kledg/law/Securite_sociale_d242_6_2'
import * as Securite_sociale_l133_10 from '@kledg/law/Securite_sociale_l133_10'
import * as Securite_sociale_l136_1_1 from '@kledg/law/Securite_sociale_l136_1_1'
import * as Securite_sociale_l136_2 from '@kledg/law/Securite_sociale_l136_2'
import * as Securite_sociale_l136_8 from '@kledg/law/Securite_sociale_l136_8'
import * as Securite_sociale_l137_12 from '@kledg/law/Securite_sociale_l137_12'
import * as Securite_sociale_l137_15 from '@kledg/law/Securite_sociale_l137_15'
import * as Securite_sociale_l137_16 from '@kledg/law/Securite_sociale_l137_16'
import * as Securite_sociale_l137_40 from '@kledg/law/Securite_sociale_l137_40'
import * as Securite_sociale_l241_13 from '@kledg/law/Securite_sociale_l241_13'
import * as Securite_sociale_l241_17 from '@kledg/law/Securite_sociale_l241_17'
import * as Securite_sociale_l241_18 from '@kledg/law/Securite_sociale_l241_18'
import * as Securite_sociale_l241_18_1 from '@kledg/law/Securite_sociale_l241_18_1'
import * as Securite_sociale_l242_1 from '@kledg/law/Securite_sociale_l242_1'
import * as Securite_sociale_l311_3 from '@kledg/law/Securite_sociale_l311_3'
import * as Securite_sociale_l911_7 from '@kledg/law/Securite_sociale_l911_7'
import * as Securite_sociale_l911_8 from '@kledg/law/Securite_sociale_l911_8'
import * as Securite_sociale_r242_2 from '@kledg/law/Securite_sociale_r242_2'
import * as Travail_d1226_1 from '@kledg/law/Travail_d1226_1'
import * as Travail_d1226_2 from '@kledg/law/Travail_d1226_2'
import * as Travail_d1226_3 from '@kledg/law/Travail_d1226_3'
import * as Travail_d1226_4 from '@kledg/law/Travail_d1226_4'
import * as Travail_d1226_5 from '@kledg/law/Travail_d1226_5'
import * as Travail_d2135_34 from '@kledg/law/Travail_d2135_34'
import * as Travail_d3231_5 from '@kledg/law/Travail_d3231_5'
import * as Travail_d3231_6 from '@kledg/law/Travail_d3231_6'
import * as Travail_l1226_1 from '@kledg/law/Travail_l1226_1'
import * as Travail_l1243_8 from '@kledg/law/Travail_l1243_8'
import * as Travail_l3121_27 from '@kledg/law/Travail_l3121_27'
import * as Travail_l3121_36 from '@kledg/law/Travail_l3121_36'
import * as Travail_l3121_41 from '@kledg/law/Travail_l3121_41'
import * as Travail_l3123_29 from '@kledg/law/Travail_l3123_29'
import * as Travail_l3242_1 from '@kledg/law/Travail_l3242_1'
import * as Travail_l3322_2 from '@kledg/law/Travail_l3322_2'
import * as Travail_l5422_9 from '@kledg/law/Travail_l5422_9'
import * as Travail_l6241_1_1 from '@kledg/law/Travail_l6241_1_1'
import * as Travail_l6241_2 from '@kledg/law/Travail_l6241_2'
import * as Travail_l6331_1 from '@kledg/law/Travail_l6331_1'
import * as Travail_l6331_3 from '@kledg/law/Travail_l6331_3'
import * as Travail_l6331_6 from '@kledg/law/Travail_l6331_6'
import * as Travail_r3261_1 from '@kledg/law/Travail_r3261_1'
import * as Travail_r3261_4 from '@kledg/law/Travail_r3261_4'
import * as Travail_r3261_9 from '@kledg/law/Travail_r3261_9'
import * as Unedic_2017_4 from '@kledg/law/Unedic_2017_4'
import * as Unedic_2024_convention_11 from '@kledg/law/Unedic_2024_convention_11'
import * as Unedic_2024_reglement_49 from '@kledg/law/Unedic_2024_reglement_49'
import * as Unedic_2024_reglement_50_1 from '@kledg/law/Unedic_2024_reglement_50_1'
import { Decimal, UNIT, absent, cents, date, decimal, integer, int, isoDate, money, textInForce, type Versioned } from '@kledg/law/valeurs'
import { bpOf as bpOfRate, bpRate, percentOf4, quantity } from '@/lib/law/numbers'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { complementaryPension, type ComplementaryPension, type ComplementaryPensionRateShare, type ComplementaryPensionShare } from './complementary-pension'
import { employerThresholds } from './headcount'
import { minimumWage } from './minimum-wage'
import { managerStatus, type ManagerOffice, type ManagerStatus } from './officer'
import { socialSecurityCeiling } from './social-security-ceiling'
import { ConflictError, ValidationError } from '@/lib/accounting/errors'
import { addIsoDays, isoDaysBetween, lastDayOfMonth } from '@/lib/utils/date'
import { formatEuros, formatLawDay } from '@/lib/utils/law-format'
import { NON_RESIDENT_THRESHOLD_WORDING, withholdingPaymentOf } from '@/lib/invoices/non-resident-withholding'

/** First month Kledg computes: the reductions of the maladie and allocations familiales rates of CSS art. L241-2-1 and L241-6-1 are repealed from that day. */
export const FIRST_PAYROLL_MONTH = '2026-01'

/** Who collects a line: it decides the payable account of the payroll entry. */
export type Collector = 'urssaf' | 'retraite' | 'prevoyance' | 'sante' | 'etat'

/** An item of the gross pay. */
export interface PayItem {
  key:
    | 'salaire-base'
    | 'remuneration-mandat'
    | 'absence'
    | 'heures-supplementaires'
    | 'heures-complementaires'
    | 'prime'
    | 'indemnite-fin-cdd'
    | 'maintien-salaire'
    | 'indemnite-rupture'
    | 'indemnite-conges-payes'
    | 'avantage-nature'
    | BenefitKey
    | 'autres-elements'
    | ExemptItemKey
  label: string
  quantity: number | null
  unit: 'heures' | 'jours' | null
  /** Rate per unit, cents. */
  rateCents: number | null
  /** Negative for a deduction. */
  amountCents: number
  version: string
  sources: LawSource[]
}

/** Sums paid with the pay outside the contribution base: they are not in the gross, and are added to the net pay. */
export type ExemptItemKey = 'remboursement-transport' | 'indemnite-rupture-exoneree' | 'interessement' | 'participation'

/** A sum paid outside the gross, with the account the payroll entry debits (PCG art. 932-1). */
export interface ExemptItem extends Omit<PayItem, 'key'> {
  key: ExemptItemKey
  account: string
}

export interface PayslipLine {
  key: string
  label: string
  /** Base of the line, cents; null when the line has none of its own. */
  baseCents: number | null
  /** Rates in basis points (100 = 1 %), null when the rule gives only the amount. */
  employeeRateBp: number | null
  employerRateBp: number | null
  /** Negative for a reduction. */
  employeeCents: number
  employerCents: number
  collector: Collector
  /** Charge account (PCG) of the employer part. */
  chargeAccount: string
  /** CSG not deductible and CRDS: added back to the taxable pay (CGI art. 154 quinquies). */
  nonDeductible: boolean
  /** Which case of the rule applied, when the DSN declares the cases apart: FNAL within the ceiling or on the
   * whole pay ('plafonne', 'totalite'), formation under or from eleven employees ('moins-11', '11'). */
  variant?: string
  /** Version of the rule and its sources, as @kledg/law gives them. */
  version: string
  sources: LawSource[]
}

export type ContractKind = 'permanent' | 'fixed_term' | 'corporate_officer'

export interface PayslipContract {
  /** permanent (CDI), fixed_term (CDD), or corporate_officer (mandat social without employment contract). */
  kind: ContractKind
  /** A corporate officer's office, as CSS art. L311-3 names it (required for kind corporate_officer). */
  office?: ManagerOffice
  executive: boolean
  /** corporate_officer only: the company chose to pay the death cover of cadres for the officer (no obligation for a mandat social). */
  officerDeathCover?: boolean
  /** yyyy-mm-dd */
  startDate: string
  endDate: string | null
  monthlyGrossCents: number
  /** 1 for full time. */
  workingTimeShare: number
  /** Personalised rate sent by the administration, basis points; null: the default rate. */
  withholdingRateBp: number | null
  /** Housing, vehicle and NTIC tools provided, valued each month under the arrêté du 25 février 2025. */
  benefits?: ContractBenefits | null
  /** IDCC of the collective agreement (S21.G00.40.017), the company's when the contract names none; 9999 or null: none. */
  idcc?: string | null
  /** Classification of the employee in the agreement's grid, and the working-time arrangement (IDCC 1486). */
  classification?: ContractClassification | null
  /** Reason of the end of the contract, DSN code S21.G00.62.002 (licenciement, rupture conventionnelle...); null: not given. */
  endReason?: string | null
}

export interface PayslipEmployer {
  /** Annual headcount of the year (CSS art. L130-1, I), whole: the one of the month. */
  headcount: number
  /**
   * The same headcount with its decimals, when the month takes the one Kledg computed (its whole part is
   * `headcount`): FNAL, AT/MP pricing and forfait social take it as it is. Null or absent: `headcount`.
   */
  annualHeadcount?: number | null
  /** Annual headcounts of the five previous years (CSS art. L130-1, II). */
  previousHeadcounts: number[]
  accidentRateBp: number
  mobilityRateBp: number
  mobilityPopulation: number | null
  /** Revaluation rates of the benefits in kind, one per year from 2026 (arrêté du 25 février 2025, art. 8). */
  benefitRevaluationRatesBp?: number[]
  /** Collective health cover of the employees (CSS art. L911-7): monthly contribution per employee and its employer part. */
  healthCover?: { monthlyCents: number; employerCents: number; act: HealthCoverAct | null } | null
}

/** How a contract ended, for the indemnity paid with the last pay (CSS art. L137-12, L242-1, II, 7°). */
/**
 * How the contract or the office ended: for an employee, a rupture conventionnelle, a mise à la retraite or a
 * dismissal; for a corporate officer, a forced departure (CGI art. 80 duodecies, 2: révocation, non-renouvellement
 * imposed) or another departure (resignation, end of term sought), whose indemnity is wholly taxable.
 */
export type TerminationEnd = 'agreed_termination' | 'forced_retirement' | 'dismissal' | 'officer_forced_departure' | 'officer_departure'
export const EMPLOYEE_TERMINATION_ENDS = ['agreed_termination', 'forced_retirement', 'dismissal'] as const satisfies readonly TerminationEnd[]
export const OFFICER_TERMINATION_ENDS = ['officer_forced_departure', 'officer_departure'] as const satisfies readonly TerminationEnd[]
/** The nature of the indemnity of each end, as CGI art. 80 duodecies names it: a corporate officer's other departure is wholly taxable. */
const SEVERANCE_NATURE: Record<TerminationEnd, () => Cgi_80_duodecies.NatureIndemnite> = {
  agreed_termination: () => Cgi_80_duodecies.NatureIndemnite.RuptureConventionnelle(UNIT),
  forced_retirement: () => Cgi_80_duodecies.NatureIndemnite.MiseALaRetraite(UNIT),
  dismissal: () => Cgi_80_duodecies.NatureIndemnite.Licenciement(UNIT),
  officer_forced_departure: () => Cgi_80_duodecies.NatureIndemnite.CessationForceeDesFonctions(UNIT),
  officer_departure: () => Cgi_80_duodecies.NatureIndemnite.AutreIndemnite(UNIT),
}
const isOfficerEnd = (kind: TerminationEnd | null | undefined): boolean => kind === 'officer_forced_departure' || kind === 'officer_departure'

/** A work stoppage of the contract (WorkStoppage), with what the sick pay needs. */
export interface StoppageFacts {
  id: string
  /** Motif de l'arrêt (S21.G00.60.001): 01 maladie, 04 accident de trajet, 05 maladie professionnelle, 06 accident du travail. */
  reason: string
  lastWorkedDay: string
  expectedEndDate: string
  returnDate: string | null
  certifiedWithin48Hours: boolean
  /** Daily allowances recorded on the pay elements of the months of the stoppage before this one. */
  allowancesBeforeCents: number
}

export interface PayElements {
  absenceHours: number
  absenceDays: number
  /** Overtime (full time) or complementary hours (part time) of each week. */
  weeklyOvertimeHours: number[]
  bonusCents: number
  /** Other benefits in kind, at the value the user gives. */
  benefitInKindCents: number
  /** Meals provided in the month, valued under the arrêté du 25 février 2025, art. 1. */
  meals?: MealFacts | null
  advanceCents: number
  leaveDaysTaken: number
  endIndemnityOwed: boolean
  /** Cost of the public transport or bike-hire passes the employee bought for the month (C. trav. art. R3261-1). */
  transportPassCostCents?: number
  /**
   * Indemnity paid at the end of the contract and how the contract ended; the indemnity the collective agreement sets
   * when it is above the legal one Kledg computes (CGI art. 80 duodecies, 1; CSS art. L136-1-1, III, 5°), and, for a
   * rupture conventionnelle, whether the employee may claim a pension of a mandatory scheme (80 duodecies, 1, 6°).
   */
  terminationIndemnityCents?: number
  terminationConventionalCents?: number
  terminationPensionEntitled?: boolean
  terminationKind?: TerminationEnd | null
  /** Intéressement and participation paid in the month. */
  incentiveBonusCents?: number
  profitSharingCents?: number
  /** Daily allowances and employer-funded prévoyance for the days of a work stoppage in the month (C. trav. art. D1226-5). */
  sickAllowancesCents?: number
  /** Days of paid leave earned and not taken, paid at the end of the contract (C. trav. art. L3141-28). */
  leaveDaysOwed?: number
}

export const NO_ELEMENTS: PayElements = {
  absenceHours: 0,
  absenceDays: 0,
  weeklyOvertimeHours: [],
  bonusCents: 0,
  benefitInKindCents: 0,
  advanceCents: 0,
  leaveDaysTaken: 0,
  endIndemnityOwed: true,
  transportPassCostCents: 0,
  terminationIndemnityCents: 0,
  terminationConventionalCents: 0,
  terminationPensionEntitled: false,
  terminationKind: null,
  incentiveBonusCents: 0,
  profitSharingCents: 0,
  sickAllowancesCents: 0,
}

/** Amounts of the employee with the employer since 1 January, the payslip included. */
export interface YearToDate {
  grossCents: number
  ceilingsCents: number
  cappedBaseCents: number
  minimumWageCents: number
  reductionCents: number
  overtimePayCents: number
  overtimeExemptCents: number
  taxableCents: number
  withholdingCents: number
  netPayCents: number
}

export const EMPTY_YEAR_TO_DATE: YearToDate = { grossCents: 0, ceilingsCents: 0, cappedBaseCents: 0, minimumWageCents: 0, reductionCents: 0, overtimePayCents: 0, overtimeExemptCents: 0, taxableCents: 0, withholdingCents: 0, netPayCents: 0 }

export interface PayslipInput {
  /** yyyy-mm */
  month: string
  contract: PayslipContract
  employer: PayslipEmployer
  elements?: PayElements
  /** The employee's amounts of the same year before this payslip. */
  yearToDate?: YearToDate
  /** Gross pay of this contract before this month (end-of-contract indemnity). */
  contractGrossToDateCents?: number
  /**
   * Gross pay of this contract in the months before this one, as the payslips of Kledg hold it: the last twelve (and
   * how many there are) and the last three, for the legal dismissal indemnity (C. trav. art. R1234-4), and since the
   * start of the reference period of paid leave (1 June, R3141-4), for the indemnité compensatrice (L3141-24).
   */
  previousPay?: { last12MonthsCents: number; months: number; last3MonthsCents: number; leavePeriodCents: number; previousYearCents?: number }
  /**
   * The employee is not domiciled in France for tax purposes (CGI art. 4 B, Employee.taxCountry): the pay bears the
   * withholding of CGI art. 182 A, not the prélèvement à la source (CGI art. 204 A, II, 1°). Default false.
   */
  taxDomicileAbroad?: boolean
  /** The employee declined the collective health cover (Employee.healthCoverWaiver); null: covered. */
  healthCoverWaiver?: HealthCoverWaiverFacts | null
  /** The work stoppages of the contract, the earlier ones included (the days of sick pay already used). */
  stoppages?: StoppageFacts[]
  /** Day of birth of the employee (yyyy-mm-dd), for the top-up to the SMIC of an employee of 18 or more (C. trav. art. D3231-5); null: not known. */
  employeeBirthDate?: string | null
}

/** The tax taken from the pay: the prélèvement à la source (CGI art. 204 A) or the withholding of a non-resident (art. 182 A). */
export type WithholdingKind = 'pas' | 'non-resident'

export interface Payslip {
  month: string
  daysEmployed: number
  daysInMonth: number
  contractHours: number
  workedHours: number
  overtimeHours: number
  hourlySmicCents: number
  grossCents: number
  ceilingCents: number
  items: PayItem[]
  /** Employee contributions, CSG and CRDS included. */
  employeeContributionsCents: number
  /** Employer contributions and taxes on pay, less the reductions. */
  employerContributionsCents: number
  /** Net taxable pay (base of the prélèvement à la source, CGI art. 204 F). */
  taxableCents: number
  withholdingCents: number
  withholdingRateBp: number
  /** The prélèvement à la source, or the withholding of CGI art. 182 A of an employee domiciled abroad. */
  withholdingKind: WithholdingKind
  /** Non-resident: last day to declare (2494-SD) and pay the withholding (CGI art. 1671 A), null when nothing is withheld. */
  withholdingDueDate: string | null
  /** Net pay before the prélèvement à la source. */
  netBeforeTaxCents: number
  /** Montant net social (arrêté du 25 février 2016, art. 1, II), shown on the payslip and declared in DSN block S21.G00.58 type 03. */
  socialNetCents: number
  /**
   * Base of the taxe sur les salaires (CGI art. 231, 1: the base of the CSG on activity income, CSS art. L136-1-1,
   * before the abatement for professional expenses of L136-2): the assiette of Securite_sociale_l136_2.assietteCsg plus its reduction.
   */
  payrollTaxBaseCents: number
  benefitsInKindCents: number
  advanceCents: number
  /** Net pay of the overtime exempt of income tax this month (CGI art. 81 quater), declared in the DSN. */
  overtimeExemptCents: number
  /** Paid to the employee: net before tax, less the prélèvement, the benefits in kind and the advance. */
  netPayCents: number
  employerCostCents: number
  leaveDaysTaken: number
  /** Sums paid outside the gross (transport passes, exempt part of an end-of-contract indemnity, intéressement, participation), in the net pay. */
  exemptItems: ExemptItem[]
  lines: PayslipLine[]
  yearToDate: YearToDate
  /** What the employer should check on this payslip, in French. */
  notes: string[]
  /** The collective agreement named on the payslip (C. trav. art. R3243-1, 4°) and its minimum wage checked; null: none. */
  agreement: PayslipAgreement | null
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A text of the law a line cites: its label and its page on Légifrance. */
export type LawSource = TextSource

/** The version of the text a line applies (a case of the Texte enumeration of its module) and its sources. */
interface Rule {
  version: string
  sources: LawSource[]
}

const unknownRule = (what: string, day: string) => new ConflictError(`Kledg ne connaît pas la règle ${what} au ${day} : la paie de ce mois ne peut pas être calculée.`)

/** The result of a rule, or a French error naming what @kledg/law does not hold on `day`. */
function need<T>(result: T | null, what: string, day: string): T {
  if (result === null) throw unknownRule(what, day)
  return result
}

/** The answer of a scope, or the French error of `need` when the scope says it does not apply on `day`. */
function held<T extends { applicable: boolean }>(answer: T, what: string, day: string): T {
  if (!answer.applicable) throw unknownRule(what, day)
  return answer
}

/** The version of `module` in force on `day` with its source and the other texts `more` cites, or the French error of `need`. */
function rule(module: Versioned<string>, label: string, what: string, day: string, ...more: (readonly [string, Versioned<string>])[]): Rule {
  const t = textInForce(module, day)
  if (!t) throw unknownRule(what, day)
  return { version: t.version, sources: textSources(day, [[label, module], ...more]) }
}

/** A Catala rate as basis points, kept to four decimals (AGS 0,25 % is 25; 0,016 % is 1,6). */
const bp4 = (d: Decimal) => Number((d.num * BigInt(100_000_000)) / d.den) / 10_000
/** A Catala rate as whole basis points, rounded from its percentage cut to four decimals. */
const bpRounded = (d: Decimal) => Math.round(percentOf4(d) * 100)
/** A Catala decimal as a number rounded half up to `places` decimals. */
function rounded(d: Decimal, places = 4): number {
  const scale = BigInt(10) ** BigInt(places)
  const two = BigInt(2)
  const n = d.num * scale * two + d.den
  const q = n / (d.den * two)
  return Number(n < BigInt(0) && n % (d.den * two) !== BigInt(0) ? q - BigInt(1) : q) / Number(scale)
}
/** A Catala decimal as the nearest number. */
const ratio = (d: Decimal) => Number(d.num) / Number(d.den)
/** A money times a rate, rounded to the nearest cent as Catala rounds it (both zero or more). */
const times = (amount: bigint, r: Decimal): number => cents((BigInt(2) * amount * r.num + r.den) / (BigInt(2) * r.den))

/** A rate in percent as basis points, kept to three decimals (APEC: 0,024 % is 2,4 bp). */
const bpOf = (percent: number) => Math.round(percent * 100_000) / 1_000
const ofRate = (baseCents: number, rateBp: number) => Math.round((baseCents * rateBp) / 10_000)
const sum = (values: number[]) => values.reduce((s, v) => s + v, 0)
const isCents = (v: number) => Number.isInteger(v) && v >= 0
const frNumber = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 2 })

const euroFr = (cents: number) => `${frNumber(cents / 100)}\u00a0€`

/**
 * The withholding of CGI art. 182 A on the pay of the month of an employee not domiciled in France, paid on `paymentDay`:
 * its base is the net taxable pay after the deduction for professional expenses (182 A, II excludes only the real
 * expenses), at the rate of CGI art. 83, 3° (Cgi_83.deductionForfaitaire); the monthly tariff, the 8 € threshold and
 * the due date of the 2494-SD come from Cgi_182_a.retenue and withholdingPaymentOf (CGI art. 1671 A). Kledg applies the rate of the deduction to the
 * month: its yearly floor and cap are not applied month by month. A treaty that sets the withholding aside is the
 * employer's to apply.
 */
function nonResidentWithholdingOf(taxableCents: number, paymentDay: string): { withholdingCents: number; dueDate: string | null; note: string } {
  rule(Cgi_83, 'CGI, art. 83, 3°', 'de la déduction forfaitaire pour frais professionnels (CGI, art. 83, 3°)', paymentDay)
  const deductionPercent = percentOf4(Cgi_83.deductionForfaitaire({ dateAppreciationIn: date(paymentDay), revenuBrutIn: money(0) }).taux)
  const baseCents = Math.max(taxableCents - Math.round((taxableCents * deductionPercent) / 100), 0)
  const what = 'de la retenue à la source sur les salaires des non-résidents (CGI, art. 182 A)'
  rule(Cgi_182_a, 'CGI, art. 182 A', what, paymentDay)
  const t = held(
    Cgi_182_a.retenue({
      dateAppreciationIn: date(paymentDay),
      baseIn: money(baseCents, 'baseCents'),
      periodeIn: Cgi_182_a.Periode.Mois(UNIT),
      nombreDePeriodesIn: integer(1),
      sommesDeSourceFrancaiseIn: true,
      beneficiaireNonDomicilieIn: true,
      salairesDeLArticle182ABisIn: false,
      gainDuIvDeLArticle163BisHIn: false,
      outreMerIn: false,
    }),
    what,
    paymentDay,
  )
  const r = { ...withholdingPaymentOf(paymentDay, t.dansLeChamp, cents(t.retenue)), lowerLimitCents: cents(t.limiteBasse), upperLimitCents: cents(t.limiteHaute) }
  const withholdingCents = r.withheld ? cents(t.retenue) : 0
  const tariff = `0\u00a0% jusqu’à ${euroFr(r.lowerLimitCents)}, puis le taux moyen jusqu’à ${euroFr(r.upperLimitCents)} et le taux supérieur au-delà, pour le mois`
  const note = r.withheld
    ? `Salarié domicilié fiscalement hors de France : retenue à la source de l’article 182 A du CGI de ${euroFr(withholdingCents)} au lieu du prélèvement à la source, sur ${euroFr(baseCents)} (net imposable après la déduction de ${frNumber(deductionPercent)}\u00a0% pour frais professionnels, appliquée au mois sans son plancher ni son plafond annuels\u00a0; tarif ${tariff}). Elle se déclare sur la 2494-SD et se verse au plus tard le ${r.dueDate ? formatLawDay(r.dueDate) : 'jour que fixe l’article 1671 A'}${r.byTransfer ? ' par virement au Trésor' : ''}, et s’impute sur l’impôt du salarié (CGI, art. 197 A). Une convention fiscale peut l’écarter\u00a0: Kledg ne l’applique pas.`
    : `Salarié domicilié fiscalement hors de France\u00a0: aucune retenue de l’article 182 A du CGI ce mois (base de ${euroFr(baseCents)}, sous le seuil du tarif ou retenue de ${NON_RESIDENT_THRESHOLD_WORDING.replace(' ', '\u00a0')} au plus, CGI art. 1671 A), et pas de prélèvement à la source.`
  return { withholdingCents, dueDate: r.withheld ? r.dueDate : null, note }
}

/** Origin of a stoppage the employer's sick pay covers, by its DSN motif; null for the other motifs (maternity, paternity...). */
const SICK_ORIGIN: Record<string, () => Travail_d1226_3.OrigineArret> = {
  '01': () => Travail_d1226_3.OrigineArret.AutreCause(UNIT),
  '04': () => Travail_d1226_3.OrigineArret.AccidentDeTrajet(UNIT),
  '05': () => Travail_d1226_3.OrigineArret.AccidentDuTravailOuMaladieProfessionnelle(UNIT),
  '06': () => Travail_d1226_3.OrigineArret.AccidentDuTravailOuMaladieProfessionnelle(UNIT),
}

/** Whether the employee is entitled to the employer's sick pay of a stoppage begun on `first` (C. trav. art. L1226-1); null when no version is held. */
function sickPayEntitlement(first: string, hireDate: string, certifiedWithin48Hours: boolean): (Rule & { enoughService: boolean; entitled: boolean }) | null {
  const t = textInForce(Travail_l1226_1, first)
  if (!t) return null
  const r = Travail_l1226_1.droit({
    dateAppreciationIn: date(first),
    dateEntreeEntrepriseIn: date(hireDate),
    justifieeSous48HeuresIn: certifiedWithin48Hours,
    personneL169_1In: false,
    priseEnChargeSecuriteSocialeIn: true,
    soigneFranceUeEeeIn: true,
    categorieExclueIn: false,
    fraudeAvereeIn: false,
  })
  return { version: t.version, sources: textSources(first, [['Code du travail, art. L1226-1', Travail_l1226_1]]), enoughService: r.ancienneteSuffisante, entitled: r.droit }
}

interface SickPayFacts {
  first: string
  reason: string
  daysOff: number
  yearsOfService: number
  daysAt90Used?: number
  daysAtTwoThirdsUsed?: number
  dailyPayCents: number
  dailyAllowancesCents?: number
}

/**
 * The employer's sick pay of a stoppage begun on `first` over `daysOff` days (C. trav. art. D1226-1 to D1226-5): its
 * days of waiting, at 90 % and at two thirds, the guarantee and the top-up above the daily allowances; null when no
 * version is held.
 *
 * LAW-IN-KLEDG: the guarantee of D1226-1 fed into the top-up of D1226-5; C. trav. art. D1226-1, D1226-5.
 */
function sickPay(f: SickPayFacts): (Rule & { waitingDays: number; daysAt90: number; daysAtTwoThirds: number; guaranteeCents: number; topUpCents: number }) | null {
  const t = textInForce(Travail_d1226_1, f.first)
  if (!t) return null
  const day = date(f.first)
  const r = Travail_d1226_1.indemnite({
    dateAppreciationIn: day,
    origineIn: SICK_ORIGIN[f.reason](),
    joursAbsenceIn: integer(f.daysOff, 'daysOff'),
    anneesAncienneteIn: integer(f.yearsOfService, 'yearsOfService'),
    joursDejaA90In: integer(f.daysAt90Used ?? 0, 'daysAt90Used'),
    joursDejaAuxDeuxTiersIn: integer(f.daysAtTwoThirdsUsed ?? 0, 'daysAtTwoThirdsUsed'),
    remunerationJournaliereIn: money(f.dailyPayCents, 'dailyPayCents'),
  })
  const topUp = Travail_d1226_5.complement({ dateAppreciationIn: day, garantieIn: r.garantie, indemnitesJournalieresIn: money(f.dailyAllowancesCents ?? 0, 'dailyAllowancesCents'), prevoyancePartEmployeurIn: money(0) })
  return {
    version: t.version,
    sources: textSources(f.first, [
      ['Code du travail, art. D1226-1', Travail_d1226_1],
      ['Code du travail, art. D1226-2', Travail_d1226_2],
      ['Code du travail, art. D1226-3', Travail_d1226_3],
      ['Code du travail, art. D1226-4', Travail_d1226_4],
      ['Code du travail, art. D1226-5', Travail_d1226_5],
    ]),
    waitingDays: int(r.joursCarence),
    daysAt90: int(r.joursA90),
    daysAtTwoThirds: int(r.joursAuxDeuxTiers),
    guaranteeCents: cents(r.garantie),
    topUpCents: cents(topUp.indemniteComplementaire),
  }
}

/** First day off and last day of a stoppage: the day after the last worked day, and the day before the return or its expected end. */
function stoppageDays(s: StoppageFacts): { first: string; last: string } {
  return { first: addIsoDays(s.lastWorkedDay, 1), last: s.returnDate ? addIsoDays(s.returnDate, -1) : s.expectedEndDate }
}

/** Whole years of service from the hire date to `day`. */
function yearsBetween(from: string, day: string): number {
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = day.split('-').map(Number)
  return Math.max(y2 - y1 - (m2 < m1 || (m2 === m1 && d2 < d1) ? 1 : 0), 0)
}

/**
 * The employer's sick pay of the month (C. trav. art. L1226-1, D1226-1 to D1226-5): for each stoppage of a covered
 * motif that runs in the month, the entitlement on its first day (sickPayEntitlement), then the top-up of sickPay on
 * the days of the stoppage up to the end of the month, less the top-up up to the end of the month before. The days at
 * 90 % and two thirds already used are those of the stoppages begun in the twelve months before. Kledg's methods: the
 * daily pay is the monthly gross of the contract times twelve over 365; the daily allowances of the month are counted
 * against the last stoppage of the month.
 */
function sickPayOfMonth(input: PayslipInput, elements: PayElements, monthStart: string, monthEnd: string): { topUpCents: number; rule: Rule | null; notes: string[] } {
  const notes: string[] = []
  const stoppages = (input.stoppages ?? []).filter((s) => SICK_ORIGIN[s.reason]).map((s) => ({ ...s, ...stoppageDays(s) }))
  const inMonth = stoppages.filter((s) => s.first <= monthEnd && s.last >= monthStart).sort((a, b) => (a.first < b.first ? -1 : 1))
  let topUpCents = 0
  let sickRule: Rule | null = null
  const dailyPayCents = Math.round((input.contract.monthlyGrossCents * 12) / 365)
  inMonth.forEach((s, i) => {
    const entitlement = need(sickPayEntitlement(s.first, input.contract.startDate, s.certifiedWithin48Hours), 'du maintien de salaire en cas d’arrêt de travail (C. trav., art. L1226-1)', s.first)
    if (!entitlement.entitled) {
      notes.push(`Arrêt de travail du ${formatLawDay(s.first)}\u00a0: pas de maintien de salaire légal (${entitlement.enoughService ? 'certificat médical non transmis dans les 48 heures' : 'moins d’un an d’ancienneté'}, C. trav., art. L1226-1)\u00a0; votre convention collective peut en prévoir un.`)
      return
    }
    const yearsOfService = yearsBetween(input.contract.startDate, s.first)
    // Days paid at 90 % and two thirds in the twelve months before the stoppage (D1226-4).
    const yearBefore = addIsoDays(s.first, -365)
    let daysAt90Used = 0
    let daysAtTwoThirdsUsed = 0
    for (const e of stoppages.filter((o) => o.id !== s.id && o.first >= yearBefore && o.last < s.first)) {
      const used = need(sickPay({ first: e.first, reason: e.reason, daysOff: isoDaysBetween(e.first, e.last) + 1, yearsOfService: yearsBetween(input.contract.startDate, e.first), dailyPayCents }), 'du maintien de salaire (C. trav., art. D1226-1)', e.first)
      daysAt90Used += used.daysAt90
      daysAtTwoThirdsUsed += used.daysAtTwoThirds
    }
    const allowancesMonthCents = i === inMonth.length - 1 ? (elements.sickAllowancesCents ?? 0) : 0
    const until = (day: string, allowancesCents: number) =>
      need(
        sickPay({ first: s.first, reason: s.reason, daysOff: isoDaysBetween(s.first, day) + 1, yearsOfService, daysAt90Used, daysAtTwoThirdsUsed, dailyPayCents, dailyAllowancesCents: allowancesCents }),
        'du maintien de salaire (C. trav., art. D1226-1 à D1226-5)',
        s.first,
      )
    const toEnd = until(s.last < monthEnd ? s.last : monthEnd, s.allowancesBeforeCents + allowancesMonthCents)
    const before = s.first < monthStart ? until(addIsoDays(monthStart, -1), s.allowancesBeforeCents) : null
    const monthCents = toEnd.topUpCents - (before?.topUpCents ?? 0)
    sickRule = toEnd
    topUpCents += Math.max(monthCents, 0)
    const waiting = toEnd.waitingDays ? `${toEnd.waitingDays} jours de carence, puis ` : ''
    notes.push(
      `Arrêt de travail du ${formatLawDay(s.first)}\u00a0: maintien de salaire (C. trav., art. D1226-1)\u00a0; ${waiting}${toEnd.daysAt90} jours à 90\u00a0% et ${toEnd.daysAtTwoThirds} jours aux deux tiers depuis son début, sous déduction des indemnités journalières saisies (${formatEuros(s.allowancesBeforeCents + allowancesMonthCents)}). Salaire journalier de référence\u00a0: ${formatEuros(dailyPayCents)} (salaire mensuel × 12 / 365, méthode de Kledg). Retenez l’absence du mois dans les heures d’absence\u00a0; les indemnités journalières versées par subrogation ne passent pas par le bulletin de Kledg.`,
    )
    if (monthCents < 0) notes.push('Les indemnités journalières saisies dépassent la garantie du mois\u00a0: le trop-versé des mois précédents n’est pas repris.')
  })
  return { topUpCents, rule: sickRule, notes }
}

/** The sick pay of a whole stoppage, before the daily allowances, for the page of the work stoppages. */
export interface StoppageSickPay {
  entitled: boolean
  enoughService: boolean
  waitingDays: number
  daysAt90: number
  daysAtTwoThirds: number
  /** Pay the employer guarantees over the whole stoppage, before the daily allowances (D1226-5). */
  guaranteeCents: number
  version: string
  sources: LawSource[]
}

/**
 * The entitlement (sickPayEntitlement) and the guarantee (sickPay) of a whole stoppage, with the days of the
 * stoppages begun in the twelve months before; null for a motif the employer's sick pay does not cover, or a day
 * @kledg/law holds no rule for.
 */
export function stoppageSickPay(contract: { startDate: string; monthlyGrossCents: number }, stoppage: StoppageFacts, others: readonly StoppageFacts[] = []): StoppageSickPay | null {
  if (!SICK_ORIGIN[stoppage.reason]) return null
  const { first, last } = stoppageDays(stoppage)
  const entitlement = sickPayEntitlement(first, contract.startDate, stoppage.certifiedWithin48Hours)
  if (!entitlement) return null
  const dailyPayCents = Math.round((contract.monthlyGrossCents * 12) / 365)
  const yearBefore = addIsoDays(first, -365)
  let daysAt90Used = 0
  let daysAtTwoThirdsUsed = 0
  for (const o of others.filter((o) => o.id !== stoppage.id && SICK_ORIGIN[o.reason])) {
    const d = stoppageDays(o)
    if (d.first < yearBefore || d.last >= first) continue
    const used = sickPay({ first: d.first, reason: o.reason, daysOff: isoDaysBetween(d.first, d.last) + 1, yearsOfService: yearsBetween(contract.startDate, d.first), dailyPayCents })
    if (used) {
      daysAt90Used += used.daysAt90
      daysAtTwoThirdsUsed += used.daysAtTwoThirds
    }
  }
  const pay = sickPay({ first, reason: stoppage.reason, daysOff: isoDaysBetween(first, last) + 1, yearsOfService: yearsBetween(contract.startDate, first), daysAt90Used, daysAtTwoThirdsUsed, dailyPayCents })
  if (!pay) return null
  const none = !entitlement.entitled
  return {
    entitled: entitlement.entitled,
    enoughService: entitlement.enoughService,
    waitingDays: none ? 0 : pay.waitingDays,
    daysAt90: none ? 0 : pay.daysAt90,
    daysAtTwoThirds: none ? 0 : pay.daysAtTwoThirds,
    guaranteeCents: none ? 0 : pay.guaranteeCents,
    version: pay.version,
    sources: [...entitlement.sources, ...pay.sources],
  }
}

/**
 * The legal working time of a full-time employee on `asOf`: 35 hours a week (C. trav. art. L3121-27), 35 x 52 / 12
 * hours a month (L3242-1), with the sources of both and of the yearly 1 607 hours (L3121-41).
 */
function legalWorkingTime(asOf: string): Rule & { weeklyHours: number; monthlyHours: number } {
  const law = rule(Travail_l3121_27, 'Code du travail, art. L3121-27', 'de la durée légale du travail (C. trav., art. L3121-27)', asOf, ['Code du travail, art. L3242-1', Travail_l3242_1], ['Code du travail, art. L3121-41', Travail_l3121_41])
  const day = date(asOf)
  return {
    ...law,
    weeklyHours: ratio(Travail_l3121_27.dureeLegale({ dateAppreciationIn: day }).heuresParSemaine),
    monthlyHours: ratio(Travail_l3242_1.mensualisation({ dateAppreciationIn: day, remunerationHoraireIn: money(0) }).heuresMensuelles),
  }
}

/** The ceiling of the pay period (CSS art. R242-2, I) of a month: the monthly PASS on the days under contract, less the days of absence. */
function periodCeiling(asOf: string, daysInMonth: number, daysEmployed: number, daysAbsent: number): number {
  const pass = need(socialSecurityCeiling(asOf), 'du plafond de la sécurité sociale', asOf)
  rule(Securite_sociale_r242_2, 'CSS, art. R242-2, I', 'du plafond de la période (CSS, art. R242-2)', asOf)
  const r = Securite_sociale_r242_2.plafondPeriode({
    dateAppreciationIn: date(asOf),
    valeurMensuelleIn: money(pass.monthlyCents, 'monthlyCeilingCents'),
    periodiciteIn: Securite_sociale_r242_2.Periodicite.Mensuelle(UNIT),
    joursPeriodeIn: integer(daysInMonth, 'daysInPeriod'),
    joursEmployesIn: integer(daysEmployed, 'daysEmployed'),
    joursAbsenceIn: integer(daysAbsent, 'daysAbsent'),
    correctionTempsPartielIn: false,
    dureeContractuelleIn: decimal(1),
    dureeReferenceIn: decimal(1),
  })
  return cents(r.plafond)
}

/** The SMIC of reference of the réduction générale for a month (CSS art. D241-7, I), prorated on an absence when `absence` gives the pay due and the pay without it. */
function reductionMinimumWage(asOf: string, hourlySmicCents: number, workingTimeShare: number, absence: { payDueCents: number; payWithoutAbsenceCents: number } | undefined, overtimeHours: number): number {
  rule(Securite_sociale_d241_7, 'CSS, art. D241-7', 'du SMIC de référence de la réduction générale (CSS, art. D241-7)', asOf)
  return cents(
    Securite_sociale_d241_7.salaireMinimum({
      dateAppreciationIn: date(asOf),
      periodeIn: Securite_sociale_d241_7.Periode.Mois(UNIT),
      smicHoraireIn: money(hourlySmicCents, 'hourlySmicCents'),
      quotiteIn: decimal(workingTimeShare),
      joursForfaitIn: absent,
      remunerationDueIn: money(absence?.payDueCents ?? 0, 'absence.payDueCents'),
      remunerationSansAbsenceIn: money(absence?.payWithoutAbsenceCents ?? 0, 'absence.payWithoutAbsenceCents'),
      heuresSupplementairesIn: decimal(overtimeHours),
    }).salaireMinimum,
  )
}

/**
 * Employer contributions to unemployment insurance and to the AGS on a gross pay: base capped at a multiple of the
 * ceiling of the period (C. trav. art. L5422-9), at the employer rate and multiple of the règlement général annexed to
 * the convention of 15 November 2024 for periods from 1 May 2025, else of the règlement annexed to décret n° 2019-797,
 * else of the convention of 14 April 2017 (4 % plus the contribution exceptionnelle temporaire of 0,05 %), and the AGS
 * rate set by its board. No employee contribution (L5422-9 keeps them for its 2° to 4°); the bonus-malus modulation
 * (L5422-12) is not applied.
 *
 * LAW-IN-KLEDG: the choice of the text in force among the 2024 règlement, the 2019 règlement and the 2017 convention,
 * the sum of the two 2017 employer rates, the base and the amounts rounded to the cent; C. trav. art. L5422-9,
 * L3253-18, conventions d'assurance chômage of 2017 and 2024, règlement of 2019, decisions of the board of the AGS.
 */
function unemploymentInsurance(asOf: string, grossCents: number, ceilingCents: number): Rule & { baseCents: number; employeeRateBp: number; employerRateBp: number; employeeCents: number; employerCents: number; agsRateBp: number; agsCents: number } {
  const what = 'de l’assurance chômage (C. trav., art. L5422-9)'
  const law = rule(Travail_l5422_9, 'Code du travail, art. L5422-9', what, asOf)
  const day = date(asOf)
  const zero = money(0)
  const r2024 = Unedic_2024_reglement_50_1.tauxContribution({ dateAppreciationIn: day })
  const r2019 = Reglement_chomage_2019_50_1.tauxContribution({ dateAppreciationIn: day })
  const r2017 = Unedic_2017_4.contributions({ dateAppreciationIn: day })
  const texts: { rate: Decimal; multiple: bigint; sources: LawSource[] } | null = r2024.applicable
    ? {
        rate: r2024.tauxEmployeur,
        multiple: Unedic_2024_reglement_49.assiette({ dateAppreciationIn: day, remunerationsIn: zero, plafondIn: zero }).multiplePlafond,
        sources: textSources(asOf, [
          ['Convention du 15 novembre 2024 relative à l’assurance chômage, règlement général, art. 49', Unedic_2024_reglement_49],
          ['Convention du 15 novembre 2024 relative à l’assurance chômage, règlement général, art. 50-1', Unedic_2024_reglement_50_1],
          ['Convention du 15 novembre 2024 relative à l’assurance chômage, art. 11 § 3', Unedic_2024_convention_11],
        ]),
      }
    : r2019.applicable
      ? {
          rate: r2019.tauxEmployeur,
          multiple: Reglement_chomage_2019_49.assiette({ dateAppreciationIn: day, remunerationsIn: zero, plafondIn: zero }).multiplePlafond,
          sources: textSources(asOf, [
            ['Décret n° 2019-797 du 26 juillet 2019, annexe A, règlement d’assurance chômage, art. 49', Reglement_chomage_2019_49],
            ['Décret n° 2019-797 du 26 juillet 2019, annexe A, règlement d’assurance chômage, art. 50-1', Reglement_chomage_2019_50_1],
          ]),
        }
      : r2017.applicable
        ? {
            rate: new Decimal(
              r2017.tauxEmployeur.num * r2017.tauxContributionExceptionnelle.den + r2017.tauxContributionExceptionnelle.num * r2017.tauxEmployeur.den,
              r2017.tauxEmployeur.den * r2017.tauxContributionExceptionnelle.den,
            ),
            multiple: r2017.multiplePlafond,
            sources: textSources(asOf, [['Convention du 14 avril 2017 relative à l’assurance chômage, art. 4', Unedic_2017_4]]),
          }
        : null
  const ags = Ags_taux.tauxCotisation({ dateAppreciationIn: day })
  if (texts === null || !ags.applicable || !textInForce(Ags_taux, asOf)) throw unknownRule(what, asOf)
  const base = Travail_l5422_9.assiette({ dateAppreciationIn: day, remunerationBruteIn: money(grossCents, 'grossCents'), plafondIn: money(ceilingCents, 'ceilingCents') * texts.multiple }).assiette
  return {
    version: law.version,
    sources: [...law.sources, ...texts.sources, ...textSources(asOf, [['Décision du conseil d’administration de l’AGS sur le taux de cotisation', Ags_taux]])],
    baseCents: cents(base),
    employeeRateBp: 0,
    employerRateBp: bp4(texts.rate),
    employeeCents: 0,
    employerCents: times(base, texts.rate),
    agsRateBp: bp4(ags.taux),
    agsCents: times(base, ags.taux),
  }
}

/** Whether a sum bears the forfait social (CSS art. L137-15), with the source of the article. */
function forfaitSocialLiability(asOf: string, nature: Securite_sociale_l137_15.NatureSomme, headcount: number, participationRequired: boolean): Rule & { liable: boolean } {
  const law = rule(Securite_sociale_l137_15, 'CSS, art. L137-15', 'du forfait social (CSS, art. L137-15)', asOf)
  const r = Securite_sociale_l137_15.assujettissementForfaitSocial({ dateAppreciationIn: date(asOf), natureIn: nature, effectifIn: quantity(headcount, 'headcount'), obligationParticipationIn: participationRequired })
  return { ...law, liable: r.assujetti }
}

/** The forfait social on `baseCents` at the rate of its category (CSS art. L137-16). */
function forfaitSocial(asOf: string, category: Securite_sociale_l137_16.CategorieForfait, baseCents: number): Rule & { rateBp: number; contributionCents: number } {
  const law = rule(Securite_sociale_l137_16, 'CSS, art. L137-16', 'du forfait social (CSS, art. L137-16)', asOf)
  const r = Securite_sociale_l137_16.forfaitSocial({ dateAppreciationIn: date(asOf), categorieIn: category, assietteIn: money(baseCents, 'baseCents') })
  return { ...law, rateBp: bpOfRate(r.taux), contributionCents: cents(r.contribution) }
}

/**
 * The employer's share of the transport passes of the month (C. trav. art. R3261-1), in proportion to the hours of a
 * part-time employee (R3261-9) when `partTime` gives them.
 */
function transportPassRefund(asOf: string, passCostCents: number, partTime: { weeklyHours?: number; fullTimeHours?: number }): Rule & { rateBp: number; refundCents: number } {
  const law = rule(Travail_r3261_1, 'Code du travail, art. R3261-1', 'de la prise en charge des titres de transport (C. trav., art. R3261-1)', asOf)
  const day = date(asOf)
  const cost = money(passCostCents, 'passCostCents')
  const full = Travail_r3261_1.priseEnCharge({ dateAppreciationIn: day, coutTitresIn: cost })
  const rateBp = Number((full.taux.num * BigInt(10_000)) / full.taux.den)
  if (partTime.weeklyHours === undefined || partTime.fullTimeHours === undefined) return { ...law, rateBp, refundCents: cents(full.priseEnCharge) }
  const part = rule(Travail_r3261_9, 'Code du travail, art. R3261-9', 'de la prise en charge des titres de transport (C. trav., art. R3261-9)', asOf)
  const r = Travail_r3261_9.priseEnChargeTempsPartiel({ dateAppreciationIn: day, coutTitresIn: cost, heuresSalarieIn: decimal(partTime.weeklyHours), dureeTempsCompletIn: decimal(partTime.fullTimeHours) })
  return { version: law.version, sources: [...law.sources, ...part.sources], rateBp, refundCents: cents(r.priseEnCharge) }
}

/**
 * Contribution à la formation professionnelle: 0,55 % of the pay under eleven employees, apprentices' pay left out
 * (C. trav. art. L6331-1), 1 % from eleven (L6331-3); `elevenOrMore` is the threshold counted as CSS art. L130-1 says.
 */
function trainingContribution(asOf: string, payCents: number, elevenOrMore: boolean): Rule & { rateBp: number; baseCents: number; contributionCents: number } {
  const what = 'de la contribution à la formation professionnelle'
  const day = date(asOf)
  const pay = money(payCents, 'payCents')
  if (elevenOrMore) {
    const law = rule(Travail_l6331_3, 'Code du travail, art. L6331-3', what, asOf)
    const r = Travail_l6331_3.contribution({ dateAppreciationIn: day, revenuActiviteIn: pay, remunerations231BisLIn: money(0) })
    return { ...law, rateBp: bpRounded(r.taux), baseCents: cents(r.assiette), contributionCents: cents(r.montant) }
  }
  const law = rule(Travail_l6331_1, 'Code du travail, art. L6331-1', what, asOf)
  const r = Travail_l6331_1.contribution({ dateAppreciationIn: day, revenuActiviteIn: pay, remunerationsApprentisIn: money(0), remunerations231BisLIn: money(0) })
  return { ...law, rateBp: bpRounded(r.taux), baseCents: cents(r.assiette), contributionCents: cents(r.montant) }
}

/**
 * The taxe d'apprentissage of the month outside Alsace-Moselle (C. trav. art. L6241-1-1) and its part principale paid
 * with each period's contributions (L6241-2, I); `elevenOrMore` is the threshold of L6241-1-1.
 */
function apprenticeshipTax(asOf: string, payCents: number, elevenOrMore: boolean): Rule & { baseCents: number; mainPartRateBp: number; mainPartCents: number } {
  const what = 'de la taxe d’apprentissage'
  const law = rule(Travail_l6241_1_1, 'Code du travail, art. L6241-1-1', what, asOf, ['CSS, art. L133-10', Securite_sociale_l133_10])
  const parts = rule(Travail_l6241_2, 'Code du travail, art. L6241-2', what, asOf)
  const day = date(asOf)
  const r = Travail_l6241_1_1.taxe({ dateAppreciationIn: day, revenuActiviteIn: money(payCents, 'payCents'), remunerationsApprentisIn: money(0), moinsDeOnzeSalariesIn: !elevenOrMore, mutuelleIn: false, alsaceMoselleIn: false })
  const p = Travail_l6241_2.parts({ dateAppreciationIn: day, assietteIn: r.assiette, taxeIn: r.montant })
  return { version: law.version, sources: [...law.sources, ...parts.sources], baseCents: cents(r.assiette), mainPartRateBp: bpRounded(p.tauxPartPrincipale), mainPartCents: cents(p.partPrincipale) }
}

/**
 * The split of a réduction générale between the URSSAF and AGIRC-ARRCO (CSS art. D241-7, I): AGIRC-ARRCO takes the
 * part of the employer rate of pension and CEG on tranche 1 within the maximum of the coefficient.
 *
 * LAW-IN-KLEDG: the rate imputed on the URSSAF as the maximum of the coefficient less the AGIRC-ARRCO rate, rounded to
 * six decimals, fed into the imputation of D241-7; CSS art. D241-7, I, ANI du 17 novembre 2017 art. 35.
 */
function generalReductionSplit(asOf: string, reductionCents: number, fnal: Securite_sociale_d241_7.TauxFnal, pension: ComplementaryPension): Rule & { urssafCents: number; supplementaryPensionCents: number } {
  const law = rule(Securite_sociale_d241_7, 'CSS, art. D241-7', 'de la répartition de la réduction générale (CSS, art. D241-7)', asOf)
  const day = date(asOf)
  const maximum = rounded(Securite_sociale_d241_7.valeurMaximale({ dateAppreciationIn: day, fnalIn: fnal, sommeTauxEffectifsIn: absent }).valeurMaximale)
  const urssaf = Math.max(Math.round((maximum - pension.generalReductionPercent / 100) * 1_000_000) / 1_000_000, 0)
  const r = Securite_sociale_d241_7.imputation({ dateAppreciationIn: day, reductionIn: money(reductionCents, 'reductionCents'), tauxRecouvrementIn: decimal(urssaf), valeurMaximaleIn: decimal(maximum) })
  return { version: law.version, sources: [...law.sources, ...pension.sources], urssafCents: cents(r.partRecouvrement), supplementaryPensionCents: cents(r.partRetraiteComplementaire) }
}

/**
 * The employer flat deduction on overtime within the contributions still due: CSS art. L241-18 under 20 employees,
 * L241-18-1 from 20 employees, with the amounts of D241-24.
 */
function overtimeEmployerDeduction(asOf: string, headcount: number, overtimeHours: number, contributionsDueCents: number): Rule & { deductionCents: number } {
  const what = 'de la déduction forfaitaire patronale sur les heures supplémentaires (CSS, art. L241-18)'
  const amounts = ['CSS, art. D241-24', Securite_sociale_d241_24] as const
  if (!textInForce(Securite_sociale_d241_24, asOf)) throw unknownRule(what, asOf)
  const common = {
    dateAppreciationIn: date(asOf),
    effectifIn: integer(headcount, 'headcount'),
    heuresSupplementairesIn: decimal(overtimeHours),
    joursDeReposRenoncesIn: decimal(0),
    cotisationsRestantDuesIn: money(contributionsDueCents, 'contributionsDueCents'),
  }
  if (headcount < 20) {
    const law = rule(Securite_sociale_l241_18, 'CSS, art. L241-18', what, asOf, amounts)
    return { ...law, deductionCents: cents(Securite_sociale_l241_18.deductionForfaitaire({ ...common, maintienApresFranchissementIn: false }).deduction) }
  }
  const law = rule(Securite_sociale_l241_18_1, 'CSS, art. L241-18-1', what, asOf, amounts)
  return { ...law, deductionCents: cents(Securite_sociale_l241_18_1.deductionForfaitaire(common).deduction) }
}

/** The top-up owed to an employee of `age` whose hourly pay is under the SMIC (C. trav. art. D3231-5), over the hours of actual work. */
function minimumWageTopUp(asOf: string, age: number, hourlyPay: bigint, smicHourlyCents: number, hoursWorked: number): { concerned: boolean; hourlyTopUpCents: number; topUpCents: number } {
  rule(Travail_d3231_5, 'Code du travail, art. D3231-5', 'du complément au SMIC (C. trav., art. D3231-5)', asOf)
  const r = Travail_d3231_5.complementSmic({ dateAppreciationIn: date(asOf), ageIn: integer(age, 'age'), salaireHoraireIn: hourlyPay, smicHoraireIn: money(smicHourlyCents, 'smicHourlyCents'), heuresTravailEffectifIn: decimal(hoursWorked) })
  return { concerned: r.concerne, hourlyTopUpCents: cents(r.complementHoraire), topUpCents: cents(r.complement) }
}

function validate(input: PayslipInput, elements: PayElements) {
  const { month, contract, employer } = input
  if (!MONTH.test(month)) throw new ValidationError('Mois invalide (AAAA-MM)')
  if (month < FIRST_PAYROLL_MONTH) throw new ValidationError('La paie de Kledg commence en janvier 2026 : les mois antérieurs demandent des règles abrogées que Kledg ne calcule pas.')
  if (!isCents(contract.monthlyGrossCents)) throw new ValidationError('Salaire brut invalide')
  if (!(contract.workingTimeShare > 0 && contract.workingTimeShare <= 1)) throw new ValidationError('Le temps de travail est une part du temps plein, de 0 à 1.')
  if (!DAY.test(contract.startDate) || (contract.endDate !== null && !DAY.test(contract.endDate))) throw new ValidationError('Dates du contrat invalides')
  if (!Number.isInteger(employer.headcount) || employer.headcount < 0) throw new ValidationError('Effectif invalide')
  if (!(elements.absenceHours >= 0) || !Number.isInteger(elements.absenceDays) || elements.absenceDays < 0) throw new ValidationError('Absence invalide')
  if (elements.weeklyOvertimeHours.length > 6 || elements.weeklyOvertimeHours.some((h) => !(h >= 0 && h <= 48))) throw new ValidationError('Heures supplémentaires invalides : au plus six semaines, de 0 à 48 heures chacune.')
  const extra = [elements.transportPassCostCents, elements.terminationIndemnityCents, elements.terminationConventionalCents, elements.incentiveBonusCents, elements.profitSharingCents, elements.sickAllowancesCents].map((v) => v ?? 0)
  if (![elements.bonusCents, elements.benefitInKindCents, elements.advanceCents, ...extra].every(isCents)) throw new ValidationError('Montant invalide dans les éléments du mois')
  const officerContract = contract.kind === 'corporate_officer'
  if ((elements.terminationIndemnityCents ?? 0) > 0 && (!elements.terminationKind || isOfficerEnd(elements.terminationKind) !== officerContract)) {
    throw new ValidationError(
      officerContract
        ? 'Indiquez comment le mandat a pris fin\u00a0: départ contraint (révocation, non-renouvellement imposé) ou autre départ.'
        : 'Indiquez comment le contrat a pris fin\u00a0: rupture conventionnelle, mise à la retraite ou licenciement.',
    )
  }
  if (officerContract) {
    if ((elements.transportPassCostCents ?? 0) > 0) throw new ValidationError('La prise en charge des titres de transport (C. trav., art. L3261-2) concerne les salariés\u00a0: un mandataire social sans contrat de travail n’y a pas droit.')
    if ((elements.terminationConventionalCents ?? 0) > 0) throw new ValidationError('Un mandataire social sans contrat de travail n’a pas d’indemnité légale ou conventionnelle de licenciement\u00a0: saisissez seulement l’indemnité de cessation des fonctions.')
    if (elements.absenceHours > 0 || elements.absenceDays > 0 || elements.weeklyOvertimeHours.some((h) => h > 0) || elements.leaveDaysTaken > 0) {
      throw new ValidationError('Un mandataire social sans contrat de travail n’a ni absence retenue, ni heures supplémentaires, ni congés payés : saisissez seulement sa rémunération, une prime, un avantage en nature ou un acompte.')
    }
  }
}

export function computePayslip(input: PayslipInput): Payslip {
  const elements = input.elements ?? NO_ELEMENTS
  validate(input, elements)
  const { month, contract, employer } = input
  const ytd = input.yearToDate ?? EMPTY_YEAR_TO_DATE
  const asOf = `${month}-01`
  const day = date(asOf)
  const year = Number(month.slice(0, 4))
  const daysInMonth = lastDayOfMonth(year, Number(month.slice(5, 7)))
  const monthEnd = `${month}-${String(daysInMonth).padStart(2, '0')}`

  // Calendar days of the contract within the month.
  const from = contract.startDate > asOf ? contract.startDate : asOf
  const to = contract.endDate !== null && contract.endDate < monthEnd ? contract.endDate : monthEnd
  if (from > to) throw new ValidationError(`Le contrat ne couvre aucun jour de ${month}.`)
  const daysEmployed = Number(to.slice(8, 10)) - Number(from.slice(8, 10)) + 1
  if (elements.absenceDays > daysEmployed) throw new ValidationError('Plus de jours d’absence que de jours sous contrat dans le mois.')
  const endsThisMonth = contract.endDate !== null && contract.endDate <= monthEnd

  const items: PayItem[] = []
  const lines: PayslipLine[] = []
  const notes: string[] = []
  const add = (line: Omit<PayslipLine, 'nonDeductible'> & { nonDeductible?: boolean }) => lines.push({ nonDeductible: false, ...line })

  // A corporate officer: affiliated to the régime général as an employee (CSS art. L311-3), or not paid here.
  const officer = contract.kind === 'corporate_officer'
  let affiliation: (Rule & ManagerStatus) | null = null
  if (officer) {
    if (!contract.office) throw new ValidationError('Indiquez la fonction du mandataire social : président de SAS ou de SASU, dirigeant de SA.')
    if (contract.office === 'sarl_manager' || contract.office === 'scop_officer') throw new ValidationError('Kledg calcule la paie d’un président de SAS ou SASU ou d’un dirigeant de SA ; le gérant de SARL et le dirigeant de SCOP ne sont pas encore couverts.')
    const affiliationWhat = 'd’affiliation des dirigeants au régime général (CSS, art. L311-3)'
    affiliation = { ...rule(Securite_sociale_l311_3, 'CSS, art. L311-3', affiliationWhat, asOf), ...need(managerStatus({ asOf, office: contract.office }), affiliationWhat, asOf) }
    if (!affiliation.treatedAsEmployee) throw new ValidationError('Ce dirigeant n’est pas assimilé salarié (CSS, art. L311-3) : sa rémunération ne passe pas par la paie.')
  }

  // SMIC and working time (C. trav. art. L3121-27, L3242-1; SMIC decrees).
  const smic = need(minimumWage(asOf), 'du SMIC', asOf)
  // The decimals of the computed headcount for the rules that take them; the whole headcount of the month otherwise.
  const decimalHeadcount = employer.annualHeadcount !== null && employer.annualHeadcount !== undefined && Math.floor(employer.annualHeadcount) === employer.headcount ? employer.annualHeadcount : employer.headcount
  const legalTime = legalWorkingTime(asOf)
  const contractHours = officer ? 0 : legalTime.monthlyHours * contract.workingTimeShare
  const weeklyContractHours = legalTime.weeklyHours * contract.workingTimeShare
  const hourlyRateCents = officer ? 0 : Math.round(contract.monthlyGrossCents / contractHours)

  // Base pay, prorated on calendar days, less unpaid absences at the hourly rate of the contract.
  const basePayCents = Math.round((contract.monthlyGrossCents * daysEmployed) / daysInMonth)
  if (affiliation) {
    items.push({ key: 'remuneration-mandat', label: daysEmployed < daysInMonth ? `Rémunération du mandat social (${daysEmployed} jours sur ${daysInMonth})` : 'Rémunération du mandat social', quantity: null, unit: null, rateCents: null, amountCents: basePayCents, version: affiliation.version, sources: affiliation.sources })
  } else items.push({ key: 'salaire-base', label: daysEmployed < daysInMonth ? `Salaire de base (${daysEmployed} jours sur ${daysInMonth})` : 'Salaire de base', quantity: Math.round(contractHours * 100) / 100, unit: 'heures', rateCents: hourlyRateCents, amountCents: basePayCents, version: legalTime.version, sources: legalTime.sources })
  const absenceCents = officer ? 0 : Math.min(Math.round((contract.monthlyGrossCents * elements.absenceHours) / contractHours), basePayCents)
  if (absenceCents > 0) items.push({ key: 'absence', label: 'Absence non rémunérée', quantity: elements.absenceHours, unit: 'heures', rateCents: hourlyRateCents, amountCents: -absenceCents, version: legalTime.version, sources: legalTime.sources })
  const payDueCents = basePayCents - absenceCents

  // Overtime of full time (L3121-28, L3121-36), complementary hours of part time (L3123-29), week by week.
  let overtimeHours = 0
  let overtimePayCents = 0
  let overtimePremiumCents = 0
  let overtimeRule: Rule | null = null
  for (const hours of elements.weeklyOvertimeHours.filter((h) => h > 0)) {
    overtimeHours += hours
    if (contract.workingTimeShare === 1) {
      overtimeRule = rule(Travail_l3121_36, 'Code du travail, art. L3121-36', 'de la majoration des heures supplémentaires (C. trav., art. L3121-36)', asOf)
      const premium = Travail_l3121_36.majorationLegale({ dateAppreciationIn: date(asOf), heuresSupplementairesIn: decimal(hours), tauxHoraireIn: money(hourlyRateCents, 'hourlyRateCents') })
      overtimePayCents += cents(premium.total)
      overtimePremiumCents += cents(premium.majoration)
    } else {
      overtimeRule = rule(Travail_l3123_29, 'Code du travail, art. L3123-29', 'de la majoration des heures complémentaires (C. trav., art. L3123-29)', asOf)
      const premium = Travail_l3123_29.majorationHeuresComplementaires({ dateAppreciationIn: date(asOf), heuresContratIn: decimal(weeklyContractHours), heuresComplementairesIn: decimal(hours), tauxHoraireIn: money(hourlyRateCents, 'hourlyRateCents') })
      const hoursAboveThird = ratio(premium.heuresAuDelaDuTiers)
      if (hoursAboveThird > 0) notes.push(`Heures complémentaires au-delà du tiers de la durée du contrat (C. trav., art. L3123-28) : ${frNumber(hoursAboveThird)} heures, que la loi n’autorise pas.`)
      overtimePayCents += Math.round(hours * hourlyRateCents) + cents(premium.majoration)
      overtimePremiumCents += cents(premium.majoration)
    }
  }
  if (overtimeRule) {
    const full = contract.workingTimeShare === 1
    items.push({ key: full ? 'heures-supplementaires' : 'heures-complementaires', label: full ? 'Heures supplémentaires majorées' : 'Heures complémentaires majorées', quantity: overtimeHours, unit: 'heures', rateCents: hourlyRateCents, amountCents: overtimePayCents, version: overtimeRule.version, sources: overtimeRule.sources })
  }

  if (elements.bonusCents > 0) items.push({ key: 'prime', label: 'Prime', quantity: null, unit: null, rateCents: null, amountCents: elements.bonusCents, version: '', sources: [] })

  // Benefits in kind valued with @kledg/law (arrêté du 25 février 2025), then the other ones at the value typed.
  const valuedBenefits = valueBenefits({ asOf, revaluationRatesBp: employer.benefitRevaluationRatesBp ?? [], meals: elements.meals, benefits: contract.benefits, grossBeforeBenefitsCents: payDueCents + overtimePayCents + elements.bonusCents })
  const benefitsCents = elements.benefitInKindCents + sum(valuedBenefits.map((b) => b.amountCents))

  // The employer's sick pay during a work stoppage (C. trav. art. L1226-1, D1226-1 to D1226-5); none for a corporate
  // officer, who has no employment contract.
  const sick = officer ? { topUpCents: 0, rule: null, notes: [] } : sickPayOfMonth(input, elements, asOf, monthEnd)
  notes.push(...sick.notes)
  if (sick.rule && sick.topUpCents > 0) items.push({ key: 'maintien-salaire', label: 'Indemnité complémentaire de maladie (maintien de salaire)', quantity: null, unit: null, rateCents: null, amountCents: sick.topUpCents, version: sick.rule.version, sources: sick.rule.sources })

  // End-of-contract indemnity of a CDD (C. trav. art. L1243-8), on the gross pay of the whole contract.
  let endIndemnityCents = 0
  if (contract.kind === 'fixed_term' && endsThisMonth && elements.endIndemnityOwed) {
    const paidCents = (input.contractGrossToDateCents ?? 0) + payDueCents + overtimePayCents + elements.bonusCents + benefitsCents + sick.topUpCents
    const endDate = contract.endDate as string
    const indemnity = rule(Travail_l1243_8, 'Code du travail, art. L1243-8', 'de l’indemnité de fin de contrat (C. trav., art. L1243-8)', endDate)
    endIndemnityCents = cents(Travail_l1243_8.indemniteFinDeContrat({ dateAppreciationIn: date(endDate), remunerationTotaleBruteIn: money(paidCents, 'totalGrossPayCents') }).indemnite)
    items.push({ key: 'indemnite-fin-cdd', label: 'Indemnité de fin de contrat', quantity: null, unit: null, rateCents: null, amountCents: endIndemnityCents, version: indemnity.version, sources: indemnity.sources })
    notes.push('Indemnité de fin de CDD calculée sur le brut versé depuis le début du contrat dans Kledg : vérifiez qu’aucun cas de l’article L1243-10 du code du travail ne l’écarte.')
  }
  // Indemnité compensatrice of the paid leave earned and not taken (C. trav. art. L3141-28), on the pay of the
  // reference period, the end-of-contract indemnity of a CDD included (L3141-24, I).
  const leaveDaysOwed = elements.leaveDaysOwed ?? 0
  if (leaveDaysOwed > 0 && (!endsThisMonth || contract.endDate === null)) throw new ValidationError('L’indemnité compensatrice de congés payés se verse avec la paie du mois où le contrat prend fin\u00a0: indiquez d’abord la date de fin du contrat.')
  if (leaveDaysOwed > 0 && contract.endDate !== null) {
    const monthPay = payDueCents + overtimePayCents + elements.bonusCents + benefitsCents + sick.topUpCents + endIndemnityCents
    const leave = compensatoryLeave({ startDate: contract.startDate, endDate: contract.endDate, daysPaid: leaveDaysOwed, referencePayCents: (input.previousPay?.leavePeriodCents ?? 0) + monthPay, monthlyPayCents: contract.monthlyGrossCents })
    items.push({ key: 'indemnite-conges-payes', label: 'Indemnité compensatrice de congés payés', quantity: leaveDaysOwed, unit: 'jours', rateCents: null, amountCents: leave.indemnityCents, version: leave.version, sources: leave.sources })
    notes.push(
      `Indemnité compensatrice de ${frNumber(leaveDaysOwed)} jours de congés payés non pris\u00a0: ${leave.maintainedPayApplies ? `maintien de salaire de ${formatEuros(leave.maintainedPayCents)} (salaire mensuel sur 26 jours ouvrables, méthode de Kledg)` : `dixième de ${formatEuros(leave.referencePayCents)} payés depuis le ${formatLawDay(leaveReferenceStart(contract.endDate))} dans Kledg, au prorata de ${leave.daysEarned} jours acquis`}, la plus favorable (C. trav., art. L3141-24 et L3141-28). Les jours d’une période antérieure se comptent sur la paie de cette période\u00a0: vérifiez-les.`,
    )
  }
  // Indemnity of a rupture paid with the last pay: its part not taxable (CGI art. 80 duodecies, Cgi_80_duodecies.partNonImposable),
  // the part excluded from contributions (CSS art. L242-1, II, 7°, Securite_sociale_l242_1.indemnitesRupture), paid outside the gross while the
  // rest is in it, and the part in the base of the CSG and the CRDS (L136-1-1, III, 5°, Securite_sociale_l136_1_1.indemnitesRupture); the employer
  // contribution of CSS art. L137-12 on the excluded part of a rupture conventionnelle or a mise à la retraite comes with
  // the other employer lines.
  const exemptItems: ExemptItem[] = []
  // The legal dismissal indemnity of a dismissal or the floor of a rupture conventionnelle (C. trav. art. L1234-9,
  // R1234-1 to R1234-4, L1237-13), from the reason of the end and the pay of the payslips of Kledg; put on the
  // payslip when no indemnity is entered.
  const legal =
    endsThisMonth && contract.endDate !== null && !officer
      ? legalDismissalIndemnity({
          endReason: contract.endReason,
          permanentContract: contract.kind === 'permanent',
          startDate: contract.startDate,
          endDate: contract.endDate,
          last12MonthsCents: input.previousPay?.last12MonthsCents ?? 0,
          months: input.previousPay?.months ?? 0,
          last3MonthsCents: input.previousPay?.last3MonthsCents ?? 0,
          agreedIndemnityCents: elements.terminationIndemnityCents ?? 0,
        })
      : null
  const typedTerminationCents = elements.terminationIndemnityCents ?? 0
  // The dismissal indemnity of the collective agreement, compared with the legal one: the higher applies
  // (conventionalDismissalIndemnity, IDCC 1486).
  const conventional =
    legal && legal.kind === 'dismissal' && legal.entitled && contract.endDate !== null
      ? conventionalDismissalIndemnity({
          idcc: contract.idcc,
          classification: contract.classification ?? NO_CLASSIFICATION,
          endDate: contract.endDate,
          seniorityMonths: completeMonthsBetween(contract.startDate, contract.endDate),
          last12MonthsCents: input.previousPay?.last12MonthsCents ?? 0,
          months: input.previousPay?.months ?? 0,
          last3MonthsCents: input.previousPay?.last3MonthsCents ?? 0,
          seriousMisconduct: SERIOUS_MISCONDUCT_REASONS.has(contract.endReason ?? ''),
        })
      : null
  const conventionalCents = conventional && conventional.computed && conventional.due ? conventional.conventionalCents : 0
  if (legal) {
    notes.push(dismissalNote(legal, typedTerminationCents))
    if (conventional) notes.push(conventional.note)
    if (conventionalCents > legal.indemnityCents && typedTerminationCents > 0 && typedTerminationCents < conventionalCents)
      notes.push(`L’indemnité saisie de ${formatEuros(typedTerminationCents)} est inférieure de ${formatEuros(conventionalCents - typedTerminationCents)} à l’indemnité conventionnelle de licenciement.`)
    if (legal.kind === 'agreed_termination' && legal.entitled && legal.agreedShortfallCents !== null && legal.agreedShortfallCents > 0)
      notes.push(`La convention de rupture doit prévoir au moins l’indemnité légale de licenciement\u00a0: il manque ${formatEuros(legal.agreedShortfallCents)} (C. trav., art. L1237-13).`)
  }
  const autoTermination = legal !== null && legal.entitled && legal.indemnityCents > 0 && typedTerminationCents === 0
  const terminationCents = autoTermination && legal ? Math.max(legal.indemnityCents, conventionalCents) : typedTerminationCents
  const terminationKindOf: TerminationEnd | null = autoTermination && legal ? (legal.kind === 'unfitness' ? 'dismissal' : legal.kind) : (elements.terminationKind ?? null)
  let termination: { excludedCents: number; nonTaxableCents: number; taxableCents: number; csgSubjectCents: number; inGrossCents: number; kind: TerminationEnd; endDate: string } | null = null
  if (terminationCents > 0) {
    if (!endsThisMonth || contract.endDate === null) throw new ValidationError('L’indemnité de rupture se verse avec la paie du mois où le contrat prend fin : indiquez d’abord la date de fin du contrat.')
    const kind = terminationKindOf as TerminationEnd
    const yearly = need(socialSecurityCeiling(contract.endDate), 'du plafond annuel de la sécurité sociale', contract.endDate)
    // The legal or conventional indemnity: the legal one Kledg computes, or the conventional one entered when higher.
    const legalCents = legal && legal.entitled ? legal.indemnityCents : 0
    const legalOrConventionalCents = Math.min(Math.max(legalCents, conventionalCents, elements.terminationConventionalCents ?? 0), terminationCents)
    const previousYearCents = input.previousPay?.previousYearCents ?? 0
    const pensionEntitlement = kind === 'agreed_termination' && elements.terminationPensionEntitled === true
    // A corporate officer's indemnity of cessation of office: forced departure (CGI art. 80 duodecies, 2) or wholly
    // taxable; the officer fields of Securite_sociale_l242_1 and Securite_sociale_l136_1_1.indemnitesRupture (CSS art. L242-1, II, 7°, and L136-1-1, III, 5°).
    const end = date(contract.endDate)
    const yearlyCeiling = money(yearly.yearlyCents, 'yearlyCeilingCents')
    const taxWhat = 'de la part non imposable des indemnités de rupture (CGI, art. 80 duodecies)'
    rule(Cgi_80_duodecies, 'CGI, art. 80 duodecies', taxWhat, contract.endDate)
    const tax = Cgi_80_duodecies.partNonImposable({
      dateAppreciationIn: end,
      natureIn: SEVERANCE_NATURE[kind](),
      indemniteIn: money(terminationCents, 'indemnityCents'),
      remunerationAnnuelleBruteIn: money(previousYearCents, 'annualGrossPayCents'),
      montantConventionnelOuLegalIn: money(legalOrConventionalCents, 'legalOrConventionalCents'),
      plafondAnnuelIn: yearlyCeiling,
      droitAPensionIn: pensionEntitlement,
    })
    const nonTaxableCents = cents(tax.partNonImposable)
    const taxableCents = cents(tax.partImposable)
    const amounts = officer
      ? { severanceCents: 0, officerTerminationCents: terminationCents, nonTaxableCents: 0, officerNonTaxableCents: nonTaxableCents }
      : { severanceCents: terminationCents, officerTerminationCents: 0, nonTaxableCents, officerNonTaxableCents: 0 }
    const baseWhat = 'de l’exclusion d’assiette des indemnités de rupture (CSS, art. L242-1, II, 7°)'
    const baseRule = rule(Securite_sociale_l242_1, 'CSS, art. L242-1, II, 7°', baseWhat, contract.endDate)
    const baseAnswer = Securite_sociale_l242_1.indemnitesRupture({
      dateAppreciationIn: end,
      indemnitesRuptureIn: money(amounts.severanceCents, 'severanceCents'),
      indemnitesCessationFonctionsIn: money(amounts.officerTerminationCents, 'officerTerminationCents'),
      partNonImposableIn: money(nonTaxableCents, 'nonTaxableCents'),
      plafondAnnuelIn: yearlyCeiling,
    })
    const base = { ...baseRule, excludedCents: cents(baseAnswer.partExclue), subjectCents: cents(baseAnswer.partAssujettie) }
    const csgWhat = 'de l’assiette de la CSG sur les indemnités de rupture (CSS, art. L136-1-1, III, 5°)'
    rule(Securite_sociale_l136_1_1, 'CSS, art. L136-1-1, III, 5°', csgWhat, contract.endDate)
    const csgPart = Securite_sociale_l136_1_1.indemnitesRupture({
      dateAppreciationIn: end,
      indemnitesRuptureIn: money(amounts.severanceCents, 'severanceCents'),
      montantLegalOuConventionnelIn: money(legalOrConventionalCents, 'legalOrConventionalCents'),
      partNonImposableRuptureIn: money(amounts.nonTaxableCents, 'nonTaxableCents'),
      indemnitesCessationFonctionsIn: money(amounts.officerTerminationCents, 'officerTerminationCents'),
      partNonImposableCessationIn: money(amounts.officerNonTaxableCents, 'officerNonTaxableCents'),
      plafondAnnuelIn: yearlyCeiling,
    })
    const csgSubjectCents = cents(csgPart.partAssujettie)
    termination = { excludedCents: base.excludedCents, nonTaxableCents, taxableCents, csgSubjectCents, inGrossCents: base.subjectCents, kind, endDate: contract.endDate }
    const indemnityLabel = officer ? 'Indemnité de cessation des fonctions' : 'Indemnité de rupture'
    if (base.subjectCents > 0) items.push({ key: 'indemnite-rupture', label: base.excludedCents > 0 ? `${indemnityLabel}, part soumise à cotisations` : indemnityLabel, quantity: null, unit: null, rateCents: null, amountCents: base.subjectCents, version: base.version, sources: base.sources })
    if (base.excludedCents > 0) exemptItems.push({ key: 'indemnite-rupture-exoneree', label: `${indemnityLabel}, part exclue de l’assiette des cotisations`, quantity: null, unit: null, rateCents: null, amountCents: base.excludedCents, account: '6414', version: base.version, sources: base.sources })
    const legalWording =
      elements.terminationConventionalCents && elements.terminationConventionalCents > Math.max(legalCents, conventionalCents)
        ? 'indemnité conventionnelle saisie'
        : conventionalCents > legalCents
          ? 'indemnité conventionnelle calculée par Kledg'
          : 'indemnité légale calculée par Kledg'
    if (officer) {
      notes.push(
        `Indemnité de cessation des fonctions de ${formatEuros(terminationCents)}\u00a0: ${formatEuros(nonTaxableCents)} non imposables et ${formatEuros(taxableCents)} imposables (CGI, art. 80 duodecies, 2${kind === 'officer_forced_departure' ? ', départ contraint' : '\u00a0: seul un départ contraint ouvre une part non imposable'})\u00a0; ${formatEuros(base.excludedCents)} exclus de l’assiette des cotisations (CSS, art. L242-1, II, 7°)\u00a0; ${formatEuros(csgSubjectCents)} soumis à la CSG et à la CRDS, sans abattement pour frais professionnels (CSS, art. L136-1-1, III, 5°, et L136-2, I).`,
      )
    } else notes.push(
      `Indemnité de rupture de ${formatEuros(terminationCents)}\u00a0: ${formatEuros(nonTaxableCents)} non imposables et ${formatEuros(taxableCents)} imposables (CGI, art. 80 duodecies${pensionEntitlement ? ', salarié en droit de bénéficier d’une pension de retraite' : ''}), sur ${formatEuros(legalOrConventionalCents)} d’${legalWording} et ${formatEuros(previousYearCents)} de rémunération brute de ${Number(contract.endDate.slice(0, 4)) - 1} payée dans Kledg\u00a0; ${formatEuros(base.excludedCents)} exclus de l’assiette des cotisations (CSS, art. L242-1, II, 7°)\u00a0; ${formatEuros(csgSubjectCents)} soumis à la CSG et à la CRDS, sans abattement pour frais professionnels (CSS, art. L136-1-1, III, 5°, et L136-2, I).`,
    )
    if (previousYearCents === 0 && nonTaxableCents < terminationCents && !officer) notes.push(`Aucune paie de ${Number(contract.endDate.slice(0, 4)) - 1} dans Kledg\u00a0: la part non imposable ne tient pas compte du double de la rémunération de l’année précédente (CGI, art. 80 duodecies, 1). Si le salarié était payé ailleurs, vérifiez-la.`)
    if (kind === 'dismissal') notes.push('Licenciement\u00a0: Kledg applique le régime du 3° de l’article 80 duodecies du CGI. Une indemnité fixée par le juge ou versée dans le cadre d’un plan de sauvegarde de l’emploi est entièrement non imposable (1° et 2°)\u00a0: Kledg ne la distingue pas.')
  }

  for (const b of valuedBenefits) items.push({ ...b, unit: null })
  if (elements.benefitInKindCents > 0) items.push({ key: 'avantage-nature', label: valuedBenefits.length ? 'Autre avantage en nature' : 'Avantage en nature', quantity: null, unit: null, rateCents: null, amountCents: elements.benefitInKindCents, version: '', sources: [] })

  const gross = sum(items.map((i) => i.amountCents))

  // Ceiling of the period (CSS art. R242-2, I) and the capped base regularised since 1 January (R242-2, II).
  const ceiling = periodCeiling(asOf, daysInMonth, daysEmployed, elements.absenceDays)
  rule(Securite_sociale_r242_2, 'CSS, art. R242-2, II', 'de la base plafonnée (CSS, art. R242-2)', asOf)
  const capped = Securite_sociale_r242_2.regularisationProgressive({
    dateAppreciationIn: day,
    remunerationsCumuleesIn: money(ytd.grossCents + gross, 'cumulativePayCents'),
    plafondsCumulesIn: money(ytd.ceilingsCents + ceiling, 'cumulativeCeilingsCents'),
    assiettePlafonneeAnterieureIn: money(ytd.cappedBaseCents, 'previousCappedBaseCents'),
  })
  const periodCappedBase = cents(capped.assiettePlafonneePeriode)

  // Régime général, collected by the URSSAF.
  const grossMoney = money(gross, 'grossCents')
  const healthRule = rule(Securite_sociale_d242_3, 'CSS, art. D242-3', 'de la cotisation maladie (CSS, art. D242-3)', asOf)
  const health = Securite_sociale_d242_3.cotisationMaladie({ dateAppreciationIn: day, assietteIn: grossMoney, salarieArticleL131_9In: false, reductionTauxEmployeurIn: bpRate(0) })
  add({ key: 'maladie', label: 'Maladie, maternité, invalidité, décès', baseCents: gross, employeeRateBp: bpOfRate(health.tauxSalarie), employerRateBp: bpOfRate(health.tauxEmployeur), employeeCents: cents(health.cotisationSalarie), employerCents: cents(health.cotisationEmployeur), collector: 'urssaf', chargeAccount: '6451', ...healthRule })

  const oldAgeRule = rule(Securite_sociale_d242_4, 'CSS, art. D242-4', 'des cotisations vieillesse (CSS, art. D242-4)', asOf)
  const oldAgeAnswer = Securite_sociale_d242_4.cotisationsVieillesse({ dateAppreciationIn: day, assiettePlafonneeIn: money(periodCappedBase, 'cappedBaseCents'), assietteTotaleIn: grossMoney })
  const oldAge = {
    cappedEmployeeRateBp: bpOfRate(oldAgeAnswer.tauxPlafonneSalarie),
    uncappedEmployeeRateBp: bpOfRate(oldAgeAnswer.tauxDeplafonneSalarie),
    cappedEmployeeCents: cents(oldAgeAnswer.cotisationPlafonneeSalarie),
    uncappedEmployeeCents: cents(oldAgeAnswer.cotisationDeplafonneeSalarie),
  }
  add({ key: 'vieillesse-plafonnee', label: 'Vieillesse plafonnée', baseCents: periodCappedBase, employeeRateBp: oldAge.cappedEmployeeRateBp, employerRateBp: bpOfRate(oldAgeAnswer.tauxPlafonneEmployeur), employeeCents: oldAge.cappedEmployeeCents, employerCents: cents(oldAgeAnswer.cotisationPlafonneeEmployeur), collector: 'urssaf', chargeAccount: '6451', ...oldAgeRule })
  add({ key: 'vieillesse-deplafonnee', label: 'Vieillesse déplafonnée', baseCents: gross, employeeRateBp: oldAge.uncappedEmployeeRateBp, employerRateBp: bpOfRate(oldAgeAnswer.tauxDeplafonneEmployeur), employeeCents: oldAge.uncappedEmployeeCents, employerCents: cents(oldAgeAnswer.cotisationDeplafonneeEmployeur), collector: 'urssaf', chargeAccount: '6451', ...oldAgeRule })

  const familyRule = rule(Securite_sociale_d241_3_1, 'CSS, art. D241-3-1', 'de la cotisation d’allocations familiales (CSS, art. D241-3-1)', asOf)
  const family = Securite_sociale_d241_3_1.cotisationAllocationsFamiliales({ dateAppreciationIn: day, assietteIn: grossMoney, reductionTauxIn: bpRate(0) })
  add({ key: 'allocations-familiales', label: 'Allocations familiales', baseCents: gross, employeeRateBp: null, employerRateBp: bpOfRate(family.taux), employeeCents: 0, employerCents: cents(family.cotisation), collector: 'urssaf', chargeAccount: '6451', ...familyRule })

  const csaRule = rule(Securite_sociale_l137_40, 'CSS, art. L137-40', 'de la contribution solidarité autonomie (CSS, art. L137-40)', asOf)
  const csa = Securite_sociale_l137_40.contributionSolidariteAutonomie({ dateAppreciationIn: day, assietteIn: grossMoney })
  add({ key: 'csa', label: 'Contribution solidarité autonomie', baseCents: gross, employeeRateBp: null, employerRateBp: bpOfRate(csa.taux), employeeCents: 0, employerCents: cents(csa.contribution), collector: 'urssaf', chargeAccount: '6451', ...csaRule })

  // Contribution au dialogue social, on the base of CSS art. L242-1 (C. trav. art. L2135-10, L2135-15-1, D2135-34).
  const dialogueRule = rule(Travail_d2135_34, 'Code du travail, art. D2135-34', 'de la contribution au dialogue social (C. trav., art. D2135-34)', asOf)
  const dialogue = Travail_d2135_34.contributionDialogueSocial({ dateAppreciationIn: day, assietteIn: grossMoney })
  add({ key: 'dialogue-social', label: 'Contribution au dialogue social', baseCents: gross, employeeRateBp: null, employerRateBp: Number((dialogue.taux.num * BigInt(1_000_000)) / dialogue.taux.den) / 100, employeeCents: 0, employerCents: cents(dialogue.contribution), collector: 'urssaf', chargeAccount: '6451', ...dialogueRule })

  const fnalRule = rule(Construction_et_de_l_habitation_l813_5, 'CCH, art. L813-5', 'du FNAL (CCH, art. L813-5)', asOf)
  const fnal = Construction_et_de_l_habitation_l813_5.contributionFnal({ dateAppreciationIn: day, effectifIn: quantity(decimalHeadcount, 'headcount'), employeurAgricoleIn: false, assiettePlafonneeIn: money(periodCappedBase, 'cappedBaseCents'), assietteTotaleIn: grossMoney })
  add({ key: 'fnal', label: 'FNAL', baseCents: cents(fnal.assiette), employeeRateBp: null, employerRateBp: bpOfRate(fnal.taux), employeeCents: 0, employerCents: cents(fnal.contribution), collector: 'urssaf', chargeAccount: '6451', variant: fnal.plafonnee ? 'plafonne' : 'totalite', ...fnalRule })

  // AT/MP: the rate is notified to the establishment; the law gives how it is set (D242-6-2), shown with it.
  const pricingRule = rule(Securite_sociale_d242_6_2, 'CSS, art. D242-6-2', 'de la tarification AT/MP (CSS, art. D242-6-2)', asOf)
  const pricing = { Collective: 'collective', Mixte: 'mixte', Individuelle: 'individuelle' }[Securite_sociale_d242_6_2.modeTarification({ dateAppreciationIn: day, effectifIn: quantity(decimalHeadcount, 'headcount') }).mode.tag]
  add({ key: 'atmp', label: `Accidents du travail et maladies professionnelles (taux notifié, tarification ${pricing})`, baseCents: gross, employeeRateBp: null, employerRateBp: employer.accidentRateBp, employeeCents: 0, employerCents: ofRate(gross, employer.accidentRateBp), collector: 'urssaf', chargeAccount: '6451', ...pricingRule })

  // Unemployment insurance and AGS, collected by the URSSAF; none for a corporate officer (C. trav. art. L5422-13).
  if (officer) notes.push('Mandataire social sans contrat de travail : ni assurance chômage ni AGS (C. trav., art. L5422-13), ni réduction générale (CSS, art. L241-13).')
  const unemployment = officer ? null : unemploymentInsurance(asOf, gross, ceiling)
  if (unemployment) add({ key: 'chomage', label: 'Assurance chômage', baseCents: unemployment.baseCents, employeeRateBp: unemployment.employeeRateBp || null, employerRateBp: unemployment.employerRateBp, employeeCents: unemployment.employeeCents, employerCents: unemployment.employerCents, collector: 'urssaf', chargeAccount: '6454', version: unemployment.version, sources: unemployment.sources })
  if (unemployment) add({ key: 'ags', label: 'AGS (garantie des salaires)', baseCents: unemployment.baseCents, employeeRateBp: null, employerRateBp: unemployment.agsRateBp, employeeCents: 0, employerCents: unemployment.agsCents, collector: 'urssaf', chargeAccount: '6454', version: unemployment.version, sources: unemployment.sources })

  // AGIRC-ARRCO, on the ceiling of the month.
  const executive = contract.executive || officer
  const pension = need(complementaryPension(asOf, gross, ceiling, executive), 'de la retraite complémentaire AGIRC-ARRCO', asOf)
  const pensionRates = pension.rates
  const pensionLine = (key: string, label: string, baseCents: number, pick: (s: ComplementaryPensionShare) => number, rate: (s: ComplementaryPensionRateShare) => number) =>
    add({ key, label, baseCents, employeeRateBp: bpOf(rate(pensionRates.employee)) || null, employerRateBp: bpOf(rate(pensionRates.employer)) || null, employeeCents: pick(pension.employee), employerCents: pick(pension.employer), collector: 'retraite', chargeAccount: '6453', version: pension.version, sources: pension.sources })
  pensionLine('agirc-arrco-t1', 'Retraite complémentaire tranche 1', pension.tranche1BaseCents, (s) => s.tranche1Cents, (r) => r.tranche1Percent)
  pensionLine('ceg-t1', 'Contribution d’équilibre général tranche 1', pension.tranche1BaseCents, (s) => s.cegTranche1Cents, (r) => r.cegTranche1Percent)
  if (pension.tranche2BaseCents > 0) {
    pensionLine('agirc-arrco-t2', 'Retraite complémentaire tranche 2', pension.tranche2BaseCents, (s) => s.tranche2Cents, (r) => r.tranche2Percent)
    pensionLine('ceg-t2', 'Contribution d’équilibre général tranche 2', pension.tranche2BaseCents, (s) => s.cegTranche2Cents, (r) => r.cegTranche2Percent)
  }
  if (pension.employer.cetCents + pension.employee.cetCents > 0) pensionLine('cet', 'Contribution d’équilibre technique', pension.tranche1BaseCents + pension.tranche2BaseCents, (s) => s.cetCents, (r) => r.cetPercent)
  if (pension.employer.apecCents + pension.employee.apecCents > 0) pensionLine('apec', 'APEC', pension.tranche1BaseCents + pension.tranche2BaseCents, (s) => s.apecCents, (r) => r.apecPercent)

  // Death cover of cadres (1,50 % of tranche 1), and the forfait social it may bear (CSS art. L137-15, L137-16).
  // Owed for a cadre employee (accord national interprofessionnel du 17 novembre 2017, art. 7); for a
  // corporate officer, who has no employment contract, only when the company chose to pay it.
  let employerProvidentCents = 0
  let deathCover: (Rule & { employerCents: number }) | null = null
  if (officer ? contract.officerDeathCover === true : executive) {
    const coverWhat = 'de la prévoyance des cadres'
    const coverRule = rule(Prevoyance_cadres_1er, 'Accord national interprofessionnel du 17 novembre 2017 relatif à la prévoyance des cadres, art. 1er', coverWhat, asOf)
    const cover = held(Prevoyance_cadres_1er.cotisation({ dateAppreciationIn: day, remunerationIn: grossMoney, plafondIn: money(ceiling, 'ceilingCents') }), coverWhat, asOf)
    employerProvidentCents = cents(cover.montant)
    deathCover = { ...coverRule, employerCents: employerProvidentCents }
    add({ key: 'prevoyance-cadres', label: 'Prévoyance décès des cadres', baseCents: cents(cover.assiette), employeeRateBp: null, employerRateBp: bpRounded(cover.taux), employeeCents: 0, employerCents: employerProvidentCents, collector: 'prevoyance', chargeAccount: '6452', ...coverRule })
  }

  // Collective health cover of an employee (CSS art. L911-7): the employer pays half of it at least (L911-7, checked
  // with Securite_sociale_l911_7.financementEmployeur), unless the employee declined it in a case of D911-2 or R242-1-6. Not for a
  // corporate officer: the cover is due to employees.
  let healthEmployerCents = 0
  let healthEmployeeCents = 0
  const healthCover = officer ? null : (employer.healthCover ?? null)
  if (healthCover && healthCover.monthlyCents > 0) {
    const employeePartCents = healthCover.monthlyCents - healthCover.employerCents
    const waiver = input.healthCoverWaiver ?? null
    const check = waiver ? checkHealthCoverWaiver(monthEnd, waiver, { act: healthCover.act, contractStart: contract.startDate, contractEnd: contract.endDate, employeeContributionCents: employeePartCents, grossPayCents: gross }) : null
    if (waiver && !check) throw new ConflictError(`Kledg ne connaît pas la règle des dispenses d’adhésion à la complémentaire santé au ${monthEnd} : la paie de ce mois ne peut pas être calculée.`)
    if (check?.allowed) notes.push(`Dispense d’adhésion à la complémentaire santé admise (CSS, art. ${check.rule}) : ni cotisation ni part patronale ce mois. Gardez la demande écrite du salarié et son justificatif.`)
    else {
      if (check) notes.push(`La dispense d’adhésion à la complémentaire santé saisie ne remplit pas les conditions de l’article ${check.rule} du code de la sécurité sociale (cas prévu par l’acte, demande écrite et justificatif, couverture en cours) : le salarié doit être affilié, Kledg calcule sa cotisation.`)
      const shareWhat = 'de la part patronale de la complémentaire santé (CSS, art. L911-7)'
      const shareRule = rule(Securite_sociale_l911_7, 'CSS, art. L911-7, III', shareWhat, asOf)
      const share = Securite_sociale_l911_7.financementEmployeur({ dateAppreciationIn: day, financementTotalIn: money(healthCover.monthlyCents, 'totalCents'), partEmployeurIn: money(healthCover.employerCents, 'employerCents') })
      if (!share.conforme) notes.push(`Complémentaire santé : la part patronale de ${formatEuros(healthCover.employerCents)} est sous la moitié de la cotisation (${formatEuros(cents(share.minimumEmployeur))} au moins, CSS, art. L911-7).`)
      healthEmployerCents = healthCover.employerCents
      healthEmployeeCents = employeePartCents
      add({ key: 'mutuelle', label: 'Complémentaire santé', baseCents: null, employeeRateBp: null, employerRateBp: null, employeeCents: employeePartCents, employerCents: healthCover.employerCents, collector: 'sante', chargeAccount: '6452', ...shareRule })
      notes.push('Complémentaire santé : la part patronale est ajoutée au net imposable (CGI, art. 83, 1° quater). La DSN de Kledg ne déclare pas encore le contrat de complémentaire santé (blocs S21.G00.15 et S21.G00.70) : déclarez-le avec votre organisme.')
    }
  }

  // Portabilité of the cover at the end of the contract (CSS art. L911-8), told on the last payslip: Kledg does not
  // record the misconduct nor the unemployment insurance, so the note states them as conditions.
  if (healthCover && healthCover.monthlyCents > 0 && healthEmployerCents > 0 && endsThisMonth && contract.endDate) {
    const portabilityWhat = 'de la portabilité de la complémentaire santé (CSS, art. L911-8)'
    rule(Securite_sociale_l911_8, 'CSS, art. L911-8', portabilityWhat, contract.endDate)
    const portabilityAnswer = Securite_sociale_l911_8.portabilite({ dateAppreciationIn: date(contract.endDate), debutContratsIn: date(contract.startDate), fauteLourdeIn: false, droitAssuranceChomageIn: true, droitsOuvertsChezDernierEmployeurIn: true })
    const portability = { months: int(portabilityAnswer.moisMaintien), latestEnd: isoDate(portabilityAnswer.finMaintienAuPlusTard) }
    if (portabilityAnswer.beneficie) notes.push(`Fin du contrat\u00a0: la complémentaire santé et la prévoyance continuent gratuitement ${portability.months} mois, jusqu’au ${formatLawDay(portability.latestEnd)} au plus tard, si l’ancien salarié est pris en charge par l’assurance chômage et sauf licenciement pour faute lourde (CSS, art. L911-8). Mentionnez-le sur le certificat de travail et informez l’organisme.`)
  }

  // Forfait social (CSS art. L137-15, L137-16): at 8 % on the employer's prévoyance and health cover contributions,
  // and on the intéressement and participation paid, at the rate of their category. Participation is required after
  // five consecutive years at 50 employees or more (Travail_l3322_2.obligation, C. trav. art. L3322-2), counted on the
  // annual headcounts of the previous years.
  const supplementaryCents = (deathCover?.employerCents ?? 0) + healthEmployerCents
  if (supplementaryCents > 0) {
    if (forfaitSocialLiability(asOf, Securite_sociale_l137_15.NatureSomme.PrevoyanceComplementaire(UNIT), decimalHeadcount, false).liable) {
      const forfait = forfaitSocial(asOf, Securite_sociale_l137_16.CategorieForfait.PrevoyanceComplementaire(UNIT), supplementaryCents)
      add({ key: 'forfait-social', label: healthEmployerCents > 0 ? 'Forfait social sur la prévoyance et la complémentaire santé' : 'Forfait social sur la prévoyance', baseCents: supplementaryCents, employeeRateBp: null, employerRateBp: forfait.rateBp, employeeCents: 0, employerCents: forfait.contributionCents, collector: 'urssaf', chargeAccount: '6451', version: forfait.version, sources: forfait.sources })
    }
  }
  const savings = [
    { key: 'interessement' as const, sum: Securite_sociale_l137_15.NatureSomme.Interessement(UNIT), label: 'Intéressement', cents: elements.incentiveBonusCents ?? 0, account: '6414' },
    { key: 'participation' as const, sum: Securite_sociale_l137_15.NatureSomme.Participation(UNIT), label: 'Participation aux résultats', cents: elements.profitSharingCents ?? 0, account: '4246' },
  ].filter((s) => s.cents > 0)
  let savingsCents = 0
  if (savings.length) {
    // The input counts the previous calendar years at 50 employees or more in a row, as Travail_l3322_2.obligation asks.
    const below = employer.previousHeadcounts.findIndex((h) => h < 50)
    const requiredWhat = 'de l’obligation de participation (C. trav., art. L3322-2)'
    const requiredRule = rule(Travail_l3322_2, 'Code du travail, art. L3322-2', requiredWhat, asOf)
    const required = {
      ...requiredRule,
      required: Travail_l3322_2.obligation({ dateAppreciationIn: day, moisAuMoins50TroisExercicesIn: integer(0), anneesConsecutivesAuMoins50In: integer(below === -1 ? employer.previousHeadcounts.length : below, 'consecutiveYearsAt50') }).obligation,
    }
    for (const s of savings) {
      savingsCents += s.cents
      exemptItems.push({ key: s.key, label: s.label, quantity: null, unit: null, rateCents: null, amountCents: s.cents, account: s.account, version: required.version, sources: required.sources })
      const liability = forfaitSocialLiability(asOf, s.sum, decimalHeadcount, required.required)
      if (!liability.liable) continue
      const forfait = forfaitSocial(asOf, Securite_sociale_l137_16.CategorieForfait.DroitCommun(UNIT), s.cents)
      add({ key: `forfait-social-${s.key}`, label: `Forfait social sur ${s.key === 'interessement' ? 'l’intéressement' : 'la participation'}`, baseCents: s.cents, employeeRateBp: null, employerRateBp: forfait.rateBp, employeeCents: 0, employerCents: forfait.contributionCents, collector: 'urssaf', chargeAccount: '6451', version: forfait.version, sources: [...liability.sources, ...forfait.sources] })
    }
    notes.push('Intéressement et participation versés avec la paie, hors du brut : soumis à la CSG et à la CRDS et imposables (Kledg les traite comme versés au salarié, non placés sur un plan d’épargne salariale). Ils figurent aussi sur la fiche distincte du bulletin (C. trav., art. D3313-9 et D3323-16).')
  }

  // Employer contribution on the excluded part of the indemnity of a rupture conventionnelle or a mise à la retraite
  // (CSS art. L137-12).
  if (termination && (termination.kind === 'agreed_termination' || termination.kind === 'forced_retirement')) {
    const cWhat = 'de la contribution patronale sur les indemnités de rupture (CSS, art. L137-12)'
    const cRule = rule(Securite_sociale_l137_12, 'CSS, art. L137-12', cWhat, termination.endDate)
    const cas = termination.kind === 'forced_retirement' ? Securite_sociale_l137_12.CasRupture.MiseALaRetraite(UNIT) : Securite_sociale_l137_12.CasRupture.RuptureConventionnelle(UNIT)
    const c = Securite_sociale_l137_12.contribution({ dateAppreciationIn: date(termination.endDate), casIn: cas, indemniteIn: money(terminationCents, 'indemnityCents'), partExclueIn: money(termination.excludedCents, 'exemptCents') })
    if (c.concerne && cents(c.contribution) > 0) add({ key: 'contribution-patronale-rupture', label: termination.kind === 'agreed_termination' ? 'Contribution patronale sur l’indemnité de rupture conventionnelle' : 'Contribution patronale sur l’indemnité de mise à la retraite', baseCents: cents(c.assiette), employeeRateBp: null, employerRateBp: bpOfRate(c.taux), employeeCents: 0, employerCents: cents(c.contribution), collector: 'urssaf', chargeAccount: '6451', ...cRule })
  }

  // Transport passes: the employer pays half of them, in proportion below half time (C. trav. art. R3261-1, R3261-9),
  // by the end of the month after the one they are valid for (R3261-4); excluded from contributions and income tax.
  const passCostCents = elements.transportPassCostCents ?? 0
  if (passCostCents > 0) {
    const partTime = contract.workingTimeShare < 1 ? { weeklyHours: legalTime.weeklyHours * contract.workingTimeShare, fullTimeHours: legalTime.weeklyHours } : {}
    const refund = transportPassRefund(asOf, passCostCents, partTime)
    const scheduleRule = rule(Travail_r3261_4, 'Code du travail, art. R3261-4', 'du délai de remboursement des titres de transport (C. trav., art. R3261-4)', asOf)
    const deadline = isoDate(Travail_r3261_4.remboursement({ dateAppreciationIn: day, priseEnChargeTitreAnnuelIn: money(0), moisUtilisationIn: integer(0) }).dateLimite)
    if (refund.refundCents > 0) exemptItems.push({ key: 'remboursement-transport', label: `Prise en charge des titres de transport (${frNumber(refund.rateBp / 100)} % de ${formatEuros(passCostCents)})`, quantity: null, unit: null, rateCents: null, amountCents: refund.refundCents, account: '6414', version: refund.version, sources: [...refund.sources, ...scheduleRule.sources] })
    notes.push(`Titres de transport du mois : ${formatEuros(refund.refundCents)} à rembourser au plus tard le ${formatLawDay(deadline)} (C. trav., art. R3261-4), sur présentation des justificatifs. La DSN de Kledg ne déclare pas encore cette prise en charge.`)
  }

  // Taxes and contributions on pay, collected by the URSSAF; the thresholds from the headcounts.
  const thresholds = need(employerThresholds(asOf, employer.headcount, employer.previousHeadcounts), 'des seuils d’effectif (CSS, art. L130-1)', asOf)
  const thresholdOf = (measure: string) => thresholds.thresholds.find((t) => t.measure === measure)?.applies ?? null
  // The threshold of eleven employees of the training contribution, counted as CSS art. L130-1 says (headcount.ts).
  const trainingThreshold = thresholdOf('training_contribution')
  const elevenOrMore = trainingThreshold ?? false
  const training = trainingContribution(asOf, gross, need(trainingThreshold, 'de la contribution à la formation professionnelle', asOf))
  add({ key: 'formation', label: 'Contribution à la formation professionnelle', baseCents: training.baseCents, employeeRateBp: null, employerRateBp: training.rateBp, employeeCents: 0, employerCents: training.contributionCents, collector: 'urssaf', chargeAccount: '6333', variant: elevenOrMore ? '11' : 'moins-11', version: training.version, sources: training.sources })
  const apprenticeship = apprenticeshipTax(asOf, gross, need(thresholdOf('apprenticeship_tax_apprentices'), 'de la taxe d’apprentissage', asOf))
  // Each month the part principale (C. trav. art. L6241-2; DSN code 130); the solde is paid once a year, with the
  // DSN of April of the next year, and is not computed here. Alsace-Moselle, not split, is not handled.
  // The rate of the part principale, 0,59 % (art. L6241-2, I).
  add({ key: 'taxe-apprentissage', label: 'Taxe d’apprentissage, part principale', baseCents: apprenticeship.baseCents, employeeRateBp: null, employerRateBp: apprenticeship.mainPartRateBp, employeeCents: 0, employerCents: apprenticeship.mainPartCents, collector: 'urssaf', chargeAccount: '6333', version: apprenticeship.version, sources: apprenticeship.sources })
  if (contract.kind === 'fixed_term') {
    const cpfRule = rule(Travail_l6331_6, 'Code du travail, art. L6331-6', 'de la contribution CPF-CDD (C. trav., art. L6331-6)', asOf)
    const cpf = Travail_l6331_6.contribution({ dateAppreciationIn: day, revenuActiviteCddIn: grossMoney })
    add({ key: 'cpf-cdd', label: 'Contribution CPF des CDD', baseCents: Math.max(gross, 0), employeeRateBp: null, employerRateBp: bpRounded(cpf.taux), employeeCents: 0, employerCents: cents(cpf.montant), collector: 'urssaf', chargeAccount: '6333', ...cpfRule })
  }
  if (employer.mobilityRateBp > 0) {
    const liabilityWhat = 'du versement mobilité (CGCT, art. L2333-64)'
    rule(General_des_collectivites_territoriales_l2333_64, 'CGCT, art. L2333-64', liabilityWhat, asOf)
    const liabilityAnswer = General_des_collectivites_territoriales_l2333_64.assujettissementVersementMobilite({ dateAppreciationIn: day, effectifIn: quantity(employer.headcount, 'headcount'), organismeSocialReconnuUtilitePubliqueIn: false, associationIntermediaireIn: false, rangAnneeFranchissementIn: integer(0) })
    const liability = { liable: liabilityAnswer.assujetti, exempt: liabilityAnswer.exonere, dueShare: liabilityAnswer.fractionDue }
    // The threshold of eleven employees is counted as CSS art. L130-1 says (CGCT art. L2333-64): reached five consecutive
    // calendar years before it applies (employerThresholds, measure mobility_payment).
    const mobilityThreshold = thresholds.thresholds.find((t) => t.measure === 'mobility_payment')
    const thresholdApplies = mobilityThreshold ? mobilityThreshold.applies : liability.liable
    if (liability.liable && !thresholdApplies) notes.push(`Effectif d’au moins ${mobilityThreshold?.threshold ?? 11} salariés, mais pas depuis cinq années civiles consécutives : pas de versement mobilité (CGCT, art. L2333-64 ; CSS, art. L130-1, II).`)
    if (liability.liable && thresholdApplies && !liability.exempt) {
      if (employer.mobilityPopulation === null) throw new ValidationError('Indiquez la population de l’autorité organisatrice de la mobilité : elle fixe le taux maximal du versement mobilité.')
      const mobilityRule = rule(General_des_collectivites_territoriales_l2333_67, 'CGCT, art. L2333-67', 'du versement mobilité (CGCT, art. L2333-67)', asOf)
      const mobility = General_des_collectivites_territoriales_l2333_67.versementMobilite({
        dateAppreciationIn: day,
        assietteIn: grossMoney,
        tauxIn: bpRate(employer.mobilityRateBp),
        fractionDueIn: liability.dueShare,
        populationIn: integer(employer.mobilityPopulation, 'population'),
        infrastructureDecideeIn: false,
        faculteMajorationIn: false,
        communeTouristiqueIn: false,
      })
      if (!mobility.tauxDansLaLimite) notes.push(`Le taux de versement mobilité saisi dépasse le maximum légal (${(bpOfRate(mobility.tauxMaximal) / 100).toLocaleString('fr-FR')} %) : vérifiez-le.`)
      add({ key: 'versement-mobilite', label: 'Versement mobilité', baseCents: gross, employeeRateBp: null, employerRateBp: employer.mobilityRateBp, employeeCents: 0, employerCents: cents(mobility.versement), collector: 'urssaf', chargeAccount: '6331', ...mobilityRule })
    }
  }

  // Employee reduction on overtime (CSS art. L241-17, D241-21): the old-age rates of the employee on the pay
  // of the hours, within the employee contributions on these hours (their share of the social contributions).
  if (overtimePayCents > 0) {
    const socialEmployeeCents = sum(lines.map((l) => l.employeeCents))
    const reductionWhat = 'de la réduction de cotisations salariales sur les heures supplémentaires (CSS, art. D241-21)'
    const reductionRule = rule(Securite_sociale_l241_17, 'CSS, art. L241-17', reductionWhat, asOf, ['CSS, art. D241-21', Securite_sociale_d241_21])
    if (!textInForce(Securite_sociale_d241_21, asOf)) throw unknownRule(reductionWhat, asOf)
    const reduction = Securite_sociale_l241_17.reductionSalariale({
      dateAppreciationIn: day,
      remunerationHeuresIn: money(overtimePayCents, 'overtimePayCents'),
      sommeTauxVieillesseIn: decimal((oldAge.cappedEmployeeRateBp + oldAge.uncappedEmployeeRateBp) / 10_000),
      cotisationsSurHeuresIn: money(gross > 0 ? Math.round((socialEmployeeCents * overtimePayCents) / gross) : 0, 'contributionsOnOvertimeCents'),
      cotisationsVieillesseDuesIn: money(oldAge.cappedEmployeeCents + oldAge.uncappedEmployeeCents, 'oldAgeContributionsDueCents'),
    })
    const reductionAmountCents = cents(reduction.montant)
    if (reductionAmountCents > 0) add({ key: 'reduction-salariale-hs', label: 'Réduction de cotisations salariales sur les heures supplémentaires', baseCents: overtimePayCents, employeeRateBp: Math.round(rounded(reduction.taux, 6) * 10_000), employerRateBp: null, employeeCents: -reductionAmountCents, employerCents: 0, collector: 'urssaf', chargeAccount: '6451', ...reductionRule })
  }

  // CSG and CRDS: on the pay less 1,75 % up to four ceilings, plus without it the employer's provident contributions and
  // the part of an indemnity of rupture subject to them (CSS art. L136-1-1, III, 5°; the reduction of L136-2, I, 1°
  // leaves out the sums of L242-1, II).
  const severanceCsgCents = termination ? termination.csgSubjectCents : 0
  rule(Securite_sociale_l136_2, 'CSS, art. L136-2, I', 'de l’assiette de la CSG (CSS, art. L136-2)', asOf)
  const csgAnswer = Securite_sociale_l136_2.assietteCsg({
    dateAppreciationIn: day,
    revenusAvecReductionIn: money(gross - (termination?.inGrossCents ?? 0), 'payCents'),
    revenusSansReductionIn: money(employerProvidentCents + healthEmployerCents + savingsCents + severanceCsgCents, 'otherIncomeCents'),
    plafondIn: money(ceiling, 'ceilingCents'),
  })
  const csgAssiette = { baseCents: cents(csgAnswer.assiette), reductionCents: cents(csgAnswer.reduction) }
  const csgBaseMoney = csgAnswer.assiette
  const csgRule = rule(Securite_sociale_l136_8, 'CSS, art. L136-8', 'de la CSG (CSS, art. L136-8)', asOf)
  const csg = Securite_sociale_l136_8.contributionSocialeGeneralisee({ dateAppreciationIn: day, categorieIn: Securite_sociale_l136_8.CategorieRevenu.RevenusActivite(UNIT), assietteIn: csgBaseMoney })
  const splitRule = rule(Cgi_154_quinquies, 'CGI, art. 154 quinquies, I', 'de la CSG déductible (CGI, art. 154 quinquies)', asOf)
  const splitAnswer = Cgi_154_quinquies.csgDeductible({ dateAppreciationIn: day, revenuDeRemplacementIn: false, tauxContributionIn: bpRate(bpOfRate(csg.taux)), assietteIn: csgBaseMoney })
  const split = { deductibleBp: bpOfRate(splitAnswer.pointsDeductibles) }
  const csgSources = [...csgRule.sources, ...splitRule.sources]
  add({ key: 'csg-deductible', label: 'CSG déductible de l’impôt sur le revenu', baseCents: csgAssiette.baseCents, employeeRateBp: split.deductibleBp, employerRateBp: null, employeeCents: cents(splitAnswer.contributionDeductible), employerCents: 0, collector: 'urssaf', chargeAccount: '6451', version: splitRule.version, sources: csgSources })
  add({ key: 'csg-non-deductible', label: 'CSG non déductible de l’impôt sur le revenu', baseCents: csgAssiette.baseCents, employeeRateBp: bpOfRate(splitAnswer.pointsNonDeductibles), employerRateBp: null, employeeCents: cents(splitAnswer.contributionNonDeductible), employerCents: 0, collector: 'urssaf', chargeAccount: '6451', nonDeductible: true, version: splitRule.version, sources: csgSources })
  const crdsRule = rule(Ordonnance_96_50_19, 'Ordonnance n° 96-50 du 24 janvier 1996, art. 19', 'de la CRDS', asOf)
  const crds = Ordonnance_96_50_19.contributionRemboursementDetteSociale({ dateAppreciationIn: day, assietteIn: csgBaseMoney })
  add({ key: 'crds', label: 'CRDS', baseCents: csgAssiette.baseCents, employeeRateBp: bpOfRate(crds.taux), employerRateBp: null, employeeCents: cents(crds.contribution), employerCents: 0, collector: 'urssaf', chargeAccount: '6451', nonDeductible: true, ...crdsRule })

  // Réduction générale (CSS art. L241-13, D241-7), regularised progressively (D241-9): the reduction of the
  // year to date less the reductions already applied; split between the URSSAF and AGIRC-ARRCO (D241-7).
  // None for a corporate officer, paid without a contract of employment (L241-13, I).
  // The FNAL rate of the employer for the maximum of the coefficient: the 1° of CCH art. L813-5 within the ceiling, else its 2°.
  const fnalRate = () => (fnal.plafonnee ? Securite_sociale_d241_7.TauxFnal.FnalPremier(UNIT) : Securite_sociale_d241_7.TauxFnal.FnalSecond(UNIT))
  let minimumWageCents = 0
  let reductionCents = 0
  if (!officer) {
    const absence = payDueCents < contract.monthlyGrossCents ? { payDueCents, payWithoutAbsenceCents: contract.monthlyGrossCents } : undefined
    minimumWageCents = reductionMinimumWage(asOf, smic.hourlyCents, contract.workingTimeShare, absence, overtimeHours)
    const annualWhat = 'de la réduction générale (CSS, art. D241-7)'
    const annual = rule(Securite_sociale_l241_13, 'CSS, art. L241-13', annualWhat, asOf)
    const decree = rule(Securite_sociale_d241_7, 'CSS, art. D241-7', annualWhat, asOf)
    const yearMinimumWage = money(ytd.minimumWageCents + minimumWageCents, 'minimumWageCents')
    const yearPay = money(ytd.grossCents + gross, 'remunerationCents')
    const coefficient = Securite_sociale_d241_7.coefficient({ dateAppreciationIn: day, fnalIn: fnalRate(), sommeTauxEffectifsIn: absent, salaireMinimumIn: yearMinimumWage, facteurAIn: decimal(1), remunerationIn: yearPay }).coefficient
    const annualCents = cents(Securite_sociale_l241_13.reduction({ dateAppreciationIn: day, remunerationIn: yearPay, salaireMinimumIn: yearMinimumWage, coefficientIn: coefficient }).montant)
    const regularisation = rule(Securite_sociale_d241_9, 'CSS, art. D241-9', 'de la régularisation de la réduction générale (CSS, art. D241-9)', asOf)
    reductionCents = cents(Securite_sociale_d241_9.regularisation({ dateAppreciationIn: day, reductionCalculeeIn: money(annualCents, 'computedCents'), reductionsAppliqueesIn: money(ytd.reductionCents, 'appliedCents') }).differentiel)
    if (reductionCents !== 0) {
      const sign = Math.sign(reductionCents)
      const allocation = generalReductionSplit(asOf, Math.abs(reductionCents), fnalRate(), pension)
      const sources = [...annual.sources, ...decree.sources, ...regularisation.sources, ...allocation.sources]
      const label = sign > 0 ? `Réduction générale des cotisations patronales (coefficient ${rounded(coefficient).toLocaleString('fr-FR')} sur le cumul de l’année)` : 'Régularisation de la réduction générale (cotisations dues)'
      add({ key: 'reduction-generale-urssaf', label, baseCents: gross, employeeRateBp: null, employerRateBp: null, employeeCents: 0, employerCents: -sign * allocation.urssafCents, collector: 'urssaf', chargeAccount: '6451', version: annual.version, sources })
      if (allocation.supplementaryPensionCents > 0) {
        add({ key: 'reduction-generale-retraite', label: 'Réduction générale imputée sur la retraite complémentaire', baseCents: gross, employeeRateBp: null, employerRateBp: null, employeeCents: 0, employerCents: -sign * allocation.supplementaryPensionCents, collector: 'retraite', chargeAccount: '6453', version: decree.version, sources })
      }
    }
  }

  // Employer flat deduction on overtime (CSS art. L241-18, L241-18-1), within the URSSAF contributions still due.
  if (overtimeHours > 0) {
    const dueCents = sum(lines.filter((l) => l.collector === 'urssaf').map((l) => l.employerCents))
    const deduction = overtimeEmployerDeduction(asOf, employer.headcount, overtimeHours, Math.max(dueCents, 0))
    if (deduction.deductionCents > 0) add({ key: 'deduction-patronale-hs', label: 'Déduction forfaitaire patronale sur les heures supplémentaires', baseCents: null, employeeRateBp: null, employerRateBp: null, employeeCents: 0, employerCents: -deduction.deductionCents, collector: 'urssaf', chargeAccount: '6451', version: deduction.version, sources: deduction.sources })
  }

  const employeeContributionsCents = sum(lines.map((l) => l.employeeCents))
  const employerContributionsCents = sum(lines.map((l) => l.employerCents))
  const nonDeductibleCents = sum(lines.filter((l) => l.nonDeductible).map((l) => l.employeeCents))
  const netBeforeTaxCents = gross - employeeContributionsCents
  // Montant net social (arrêté du 25 février 2016, art. 1, II): the sums due for the work, the part of an indemnity
  // of rupture excluded from contributions and the employer's health cover included, less the health cover financing of
  // CSS art. L911-7 and the employee's social contributions. No subrogated daily allowances in Kledg yet; the
  // intéressement and participation are left out.
  const exemptCents = sum(exemptItems.map((i) => i.amountCents))
  const socialNetWhat = 'du montant net social (arrêté du 25 février 2016, art. 1)'
  rule(Arrete_2016_02_25_106923_1, 'Arrêté du 25 février 2016, art. 1', socialNetWhat, monthEnd)
  const socialNet = held(
    Arrete_2016_02_25_106923_1.montantNetSocial({
      dateAppreciationIn: date(monthEnd),
      sommesDuesIn: money(gross + (termination?.excludedCents ?? 0) + healthEmployerCents, 'grossCents'),
      indemnitesJournalieresSubrogeesIn: money(0),
      financementSanteL911_7In: money(healthEmployerCents, 'healthCoverPaymentCents'),
      cotisationsSalarialesIn: money(employeeContributionsCents, 'employeeContributionsCents'),
    }),
    socialNetWhat,
    monthEnd,
  )

  // Income tax exemption of overtime (CGI art. 81 quater), within its yearly limit: the net pay of the hours
  // (their share of the net taxable pay before the exemption).
  let overtimeExemptCents = 0
  let overtimeNetCents = 0
  const taxableBeforeExemption = netBeforeTaxCents + nonDeductibleCents
  if (overtimePayCents > 0) {
    overtimeNetCents = gross > 0 ? Math.round((taxableBeforeExemption * overtimePayCents) / gross) : 0
    rule(Cgi_81_quater, 'CGI, art. 81 quater', 'de l’exonération d’impôt des heures supplémentaires (CGI, art. 81 quater)', asOf)
    const exemption = Cgi_81_quater.exoneration({ dateAppreciationIn: day, remunerationsIn: money(ytd.overtimePayCents + overtimeNetCents, 'overtimePayCents'), remunerationsEtatDUrgenceIn: money(0) })
    overtimeExemptCents = Math.max(cents(exemption.montantExonere) - ytd.overtimeExemptCents, 0)
    notes.push('Heures supplémentaires exonérées d’impôt sur le revenu (CGI, art. 81 quater) : la CSG et la CRDS sur ces heures restent à rendre non déductibles (CGI, art. 154 quinquies), règle que Kledg ne tient pas encore.')
  }
  // Added to the net taxable pay: the employer's health cover and the deductible prévoyance contributions above their
  // limit (CGI art. 83, 1° quater, Cgi_83.prevoyanceComplementaire, on the ceiling and the gross of the month: the yearly limit
  // spread by month, method of Kledg), and the intéressement and participation paid; taken out, the part of an
  // indemnity of rupture in the gross that is not taxable (CGI art. 80 duodecies, above).
  let addedToTaxableCents = 0
  const providentEmployerCents = healthEmployerCents + (deathCover?.employerCents ?? 0)
  if (providentEmployerCents > 0) {
    rule(Cgi_83, 'CGI, art. 83, 1° quater', 'de la part patronale de prévoyance imposable (CGI, art. 83, 1° quater)', asOf)
    const healthShare = Cgi_83.prevoyanceComplementaire({
      dateAppreciationIn: day,
      remunerationAnnuelleBruteIn: grossMoney,
      plafondAnnuelIn: money(ceiling, 'yearlyCeilingCents'),
      cotisationsEmployeurSanteIn: money(healthEmployerCents, 'employerHealthCents'),
      cotisationsEmployeurAutresIn: money(deathCover?.employerCents ?? 0, 'employerOtherCents'),
      cotisationsSalarieIn: money(healthEmployeeCents, 'employeeCents'),
    })
    addedToTaxableCents = cents(healthShare.montantAjoute)
    const excessCents = cents(healthShare.excedent)
    if (excessCents > 0) notes.push(`Prévoyance\u00a0: les cotisations dépassent de ${formatEuros(excessCents)} la limite de déduction du mois (${formatEuros(cents(healthShare.limite))}, 5\u00a0% du plafond de la sécurité sociale et 2\u00a0% de la rémunération, au plus 2\u00a0% de 8 plafonds)\u00a0: l’excédent est ajouté au net imposable (CGI, art. 83, 1° quater).`)
  }
  const notTaxableInGrossCents = termination ? Math.max(termination.nonTaxableCents - termination.excludedCents, 0) : 0
  // The CSG on the part of the indemnity that is not taxable is not deductible (CGI art. 154 quinquies, I: on income
  // subject to income tax): its deductible share is added back.
  const csgOnNonTaxableCents = termination ? Math.round((Math.max(termination.csgSubjectCents - termination.taxableCents, 0) * split.deductibleBp) / 10_000) : 0
  const taxableCents = Math.max(taxableBeforeExemption - overtimeExemptCents + addedToTaxableCents + savingsCents - notTaxableInGrossCents + csgOnNonTaxableCents, 0)

  // Prélèvement à la source (CGI art. 204 A, 204 H): the rate sent by the administration, else the default grid.
  // An employee domiciled abroad: the withholding of CGI art. 182 A instead (204 A, II, 1°).
  let withholdingCents: number
  let withholdingRateBp: number
  let withholdingKind: WithholdingKind = 'pas'
  let withholdingDueDate: string | null = null
  if (input.taxDomicileAbroad) {
    const nonResident = nonResidentWithholdingOf(taxableCents, monthEnd)
    withholdingKind = 'non-resident'
    withholdingCents = nonResident.withholdingCents
    withholdingRateBp = taxableCents > 0 ? Math.round((withholdingCents * 10_000) / taxableCents) : 0
    withholdingDueDate = nonResident.dueDate
    notes.push(nonResident.note)
  } else if (contract.withholdingRateBp !== null) {
    withholdingRateBp = contract.withholdingRateBp
    withholdingCents = ofRate(taxableCents, withholdingRateBp)
  } else {
    const neutralWhat = 'du taux neutre du prélèvement à la source (CGI, art. 204 H, III)'
    const neutral = Cgi_204_h.tauxNeutre({
      dateAppreciationIn: day,
      territoireIn: Cgi_204_h.Territoire.Metropole(UNIT),
      baseIn: money(taxableCents, 'baseCents'),
      proportionPeriodeIn: decimal(1),
      contratCourtIn: false,
      demiSmicMensuelIn: money(0),
    })
    if (neutral.grille.tag === 'AucuneGrille') throw unknownRule(neutralWhat, asOf)
    withholdingRateBp = bpRounded(neutral.taux)
    withholdingCents = cents(neutral.retenue)
    notes.push(`Prélèvement à la source au taux neutre (${neutral.grille.tag}) faute de taux transmis par l’administration.`)
  }

  const netPayCents = netBeforeTaxCents - withholdingCents - benefitsCents - elements.advanceCents + exemptCents
  if (netPayCents < 0) throw new ValidationError('L’acompte et les avantages en nature dépassent le net à payer du mois.')

  // The hourly pay against the SMIC (C. trav. art. D3231-6): a warning, the age of the employee is not known.
  const workedHours = officer ? 0 : Math.max((contractHours * daysEmployed) / daysInMonth - elements.absenceHours, 0)
  if (!officer && workedHours + overtimeHours > 0) {
    rule(Travail_d3231_6, 'Code du travail, art. D3231-6', 'du salaire horaire comparé au SMIC (C. trav., art. D3231-6)', asOf)
    const hoursWorked = workedHours + overtimeHours
    const hourlyPay = Travail_d3231_6.salaireHoraireCompare({
      dateAppreciationIn: day,
      remunerationIn: money(gross - endIndemnityCents, 'payCents'),
      remboursementsDeFraisIn: money(0),
      majorationsHeuresSupplementairesIn: money(overtimePremiumCents, 'overtimePremiumsCents'),
      primeDeTransportIn: money(0),
      heuresTravailEffectifIn: decimal(hoursWorked),
    }).salaireHoraire
    const hourly = { hourlyCents: cents(hourlyPay) }
    if (hourly.hourlyCents < smic.hourlyCents) {
      const age = input.employeeBirthDate && DAY.test(input.employeeBirthDate) ? yearsBetween(input.employeeBirthDate, monthEnd) : null
      const topUp = age === null ? null : minimumWageTopUp(asOf, age, hourlyPay, smic.hourlyCents, hoursWorked)
      const below = `Salaire horaire de ${euroFr(hourly.hourlyCents)} sous le SMIC de ${euroFr(smic.hourlyCents)}`
      notes.push(
        topUp && topUp.concerned
          ? `${below}\u00a0: un complément de ${euroFr(topUp.topUpCents)} est dû (${euroFr(topUp.hourlyTopUpCents)} par heure de travail effectif, C. trav., art. D3231-5). Ajoutez-le en prime et recalculez le bulletin.`
          : `${below}\u00a0: un complément est dû (C. trav., art. D3231-5), sauf abattement d’un salarié de moins de 18 ans${age === null ? ' (date de naissance inconnue)' : ''}.`,
      )
    }
  }
  // The collective agreement of the contract (C. trav. art. L2261-2, R3243-1, 4°): its minimum wage for the
  // classification against the base pay of the contract for full time, or its hourly rate (IDCC 1979), and for IDCC 1486
  // the pay floor of the working-time arrangement (checkAgreementPay). An agreement
  // @kledg/law does not hold is named with a notice. Not for a corporate officer, outside the agreement.
  const agreement = officer
    ? null
    : checkAgreementPay({
        idcc: contract.idcc,
        asOf,
        classification: contract.classification ?? NO_CLASSIFICATION,
        monthlyFullTimeCents: Math.round(contract.monthlyGrossCents / contract.workingTimeShare),
        hourlyCents: hourlyRateCents,
        partTime: contract.workingTimeShare < 1,
      })
  if (agreement) notes.push(...agreement.notes)
  if (daysEmployed < daysInMonth) notes.push(`Mois incomplet : salaire de base proratisé sur ${daysEmployed} jours calendaires sur ${daysInMonth} (méthode de Kledg ; votre convention collective peut en prévoir une autre).`)
  if (absenceCents > 0) notes.push('Absence retenue au taux horaire du contrat (salaire mensuel sur l’horaire mensuel ; votre convention collective peut prévoir une autre méthode).')
  if (elements.leaveDaysTaken > 0) notes.push(`${frNumber(elements.leaveDaysTaken)} jours de congés payés pris, salaire maintenu ; la comparaison avec la règle du dixième (C. trav., art. L3141-24) se fait sur la période de référence.`)

  return {
    month,
    daysEmployed,
    daysInMonth,
    contractHours: Math.round(contractHours * 100) / 100,
    workedHours: Math.round(workedHours * 100) / 100,
    overtimeHours,
    hourlySmicCents: smic.hourlyCents,
    grossCents: gross,
    ceilingCents: ceiling,
    items,
    employeeContributionsCents,
    employerContributionsCents,
    taxableCents,
    withholdingCents,
    withholdingRateBp,
    withholdingKind,
    withholdingDueDate,
    netBeforeTaxCents,
    socialNetCents: cents(socialNet.montantNetSocial),
    payrollTaxBaseCents: csgAssiette.baseCents + csgAssiette.reductionCents,
    benefitsInKindCents: benefitsCents,
    advanceCents: elements.advanceCents,
    overtimeExemptCents,
    netPayCents,
    employerCostCents: gross + employerContributionsCents + exemptCents,
    leaveDaysTaken: elements.leaveDaysTaken,
    exemptItems,
    lines,
    yearToDate: {
      grossCents: ytd.grossCents + gross,
      ceilingsCents: ytd.ceilingsCents + ceiling,
      cappedBaseCents: cents(capped.assiettePlafonneeCumulee),
      minimumWageCents: ytd.minimumWageCents + minimumWageCents,
      reductionCents: ytd.reductionCents + reductionCents,
      overtimePayCents: ytd.overtimePayCents + overtimeNetCents,
      overtimeExemptCents: ytd.overtimeExemptCents + overtimeExemptCents,
      taxableCents: ytd.taxableCents + taxableCents,
      withholdingCents: ytd.withholdingCents + withholdingCents,
      netPayCents: ytd.netPayCents + netPayCents,
    },
    notes,
    agreement,
  }
}

/** What a DSN declares of a past month, to carry the year to date into the months Kledg computes. */
export interface DeclaredMonth {
  month: string
  /** Contract dates and working time, as the DSN declares them. */
  contract: Pick<PayslipContract, 'kind' | 'startDate' | 'endDate' | 'workingTimeShare'>
  grossCents: number
  /** Base salary paid (S21.G00.51 type 010) and the salary had there been no absence (type 003). */
  basePayCents: number
  restoredPayCents: number
  /** Assiette brute plafonnée (S21.G00.78 code 02). */
  cappedBaseCents: number
  /** Réduction générale of the month, URSSAF and AGIRC-ARRCO parts, positive. */
  reductionCents: number
  overtimeHours: number
  overtimeExemptCents: number
  taxableCents: number
  withholdingCents: number
  netPayCents: number
}

/**
 * The year to date after a month declared in a past DSN. The ceiling of the month (CSS art. R242-2) and
 * the SMIC of reference of the réduction générale (D241-7) are not in the DSN: they come from
 * @kledg/law as computePayslip takes them, from the days under contract and the pay of the month.
 * The overtime net pay counted against the tax exemption limit is the exempt amount declared.
 */
export function yearToDateAfterDeclaredMonth(ytd: YearToDate, declared: DeclaredMonth): YearToDate {
  const { month, contract } = declared
  if (!MONTH.test(month)) throw new ValidationError('Mois invalide (AAAA-MM)')
  const asOf = `${month}-01`
  const daysInMonth = lastDayOfMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)))
  const monthEnd = `${month}-${String(daysInMonth).padStart(2, '0')}`
  const from = contract.startDate > asOf ? contract.startDate : asOf
  const to = contract.endDate !== null && contract.endDate < monthEnd ? contract.endDate : monthEnd
  const daysEmployed = from > to ? 0 : Number(to.slice(8, 10)) - Number(from.slice(8, 10)) + 1

  const ceiling = periodCeiling(asOf, daysInMonth, daysEmployed, 0)
  const smic = need(minimumWage(asOf), 'du SMIC', asOf)
  // The pay of a full month without absence: the restored salary, brought to the whole month.
  const fullMonthCents = daysEmployed > 0 ? Math.round(((declared.restoredPayCents || declared.basePayCents) * daysInMonth) / daysEmployed) : 0
  const absence = declared.basePayCents < fullMonthCents ? { payDueCents: declared.basePayCents, payWithoutAbsenceCents: fullMonthCents } : undefined
  const minimumWageOfMonth =
    declared.grossCents > 0 && contract.kind !== 'corporate_officer'
      ? reductionMinimumWage(asOf, smic.hourlyCents, contract.workingTimeShare, absence, declared.overtimeHours)
      : 0

  return {
    grossCents: ytd.grossCents + declared.grossCents,
    ceilingsCents: ytd.ceilingsCents + ceiling,
    cappedBaseCents: ytd.cappedBaseCents + declared.cappedBaseCents,
    minimumWageCents: ytd.minimumWageCents + minimumWageOfMonth,
    reductionCents: ytd.reductionCents + declared.reductionCents,
    overtimePayCents: ytd.overtimePayCents + declared.overtimeExemptCents,
    overtimeExemptCents: ytd.overtimeExemptCents + declared.overtimeExemptCents,
    taxableCents: ytd.taxableCents + declared.taxableCents,
    withholdingCents: ytd.withholdingCents + declared.withholdingCents,
    netPayCents: ytd.netPayCents + declared.netPayCents,
  }
}
