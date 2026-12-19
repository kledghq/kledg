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
 * managerTreatedAsEmployee): a cadre's contributions on the remuneration of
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
import {
  apprenticeshipTax,
  cappedBase,
  complementaryHoursPremium,
  complementaryPension,
  complementaryPensionRates,
  crdsContribution,
  csgBase,
  csgContribution,
  csgDeductibleSplit,
  defaultWithholding,
  dialogueSocialContribution,
  employerThresholds,
  executiveDeathCover,
  familyContribution,
  fixedTermEndIndemnity,
  fixedTermTrainingContribution,
  flatRateExpenseDeductionRules,
  fnalContribution,
  forfaitSocial,
  forfaitSocialLiability,
  generalReduction,
  generalReductionMinimumWage,
  generalReductionRegularisation,
  generalReductionSplit,
  healthContribution,
  legalWorkingTime,
  managerTreatedAsEmployee,
  minimumWage,
  minimumWageHourlyPay,
  mobilityPayment,
  mobilityPaymentLiability,
  nonResidentSalaryWithholding,
  oldAgeContributions,
  overtimeEmployeeReduction,
  overtimeEmployerDeduction,
  overtimePremium,
  overtimeTaxExemption,
  periodCeiling,
  socialNetAmount,
  socialSecurityCeiling,
  solidarityAutonomyContribution,
  trainingContribution,
  unemploymentInsurance,
  workAccidentPricingMode,
} from '@kledg/law'
import type { Applicable, ComplementaryPensionRateShare, ComplementaryPensionShare, Dated, LawSource, ManagerOffice, ManagerStatus } from '@kledg/law'
import { ConflictError, ValidationError } from '@/lib/accounting/errors'
import { lastDayOfMonth } from '@/lib/utils/date'
import { formatLawDay } from '@/lib/utils/law-format'
import { NON_RESIDENT_THRESHOLD_WORDING } from '@/lib/invoices/non-resident-withholding'

/** First month Kledg computes: the reductions of the maladie and allocations familiales rates of CSS art. L241-2-1 and L241-6-1 are repealed from that day. */
export const FIRST_PAYROLL_MONTH = '2026-01'

/** Who collects a line: it decides the payable account of the payroll entry. */
export type Collector = 'urssaf' | 'retraite' | 'prevoyance' | 'etat'

/** An item of the gross pay. */
export interface PayItem {
  key: 'salaire-base' | 'remuneration-mandat' | 'absence' | 'heures-supplementaires' | 'heures-complementaires' | 'prime' | 'indemnite-fin-cdd' | 'avantage-nature' | BenefitKey | 'autres-elements'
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
}

export interface PayslipEmployer {
  /** Annual headcount of the year (CSS art. L130-1, I). */
  headcount: number
  /** Annual headcounts of the five previous years (CSS art. L130-1, II). */
  previousHeadcounts: number[]
  accidentRateBp: number
  mobilityRateBp: number
  mobilityPopulation: number | null
  /** Revaluation rates of the benefits in kind, one per year from 2026 (arrêté du 25 février 2025, art. 8). */
  benefitRevaluationRatesBp?: number[]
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
}

export const NO_ELEMENTS: PayElements = { absenceHours: 0, absenceDays: 0, weeklyOvertimeHours: [], bonusCents: 0, benefitInKindCents: 0, advanceCents: 0, leaveDaysTaken: 0, endIndemnityOwed: true }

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
   * The employee is not domiciled in France for tax purposes (CGI art. 4 B, Employee.taxCountry): the pay bears the
   * withholding of CGI art. 182 A, not the prélèvement à la source (CGI art. 204 A, II, 1°). Default false.
   */
  taxDomicileAbroad?: boolean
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
  benefitsInKindCents: number
  advanceCents: number
  /** Net pay of the overtime exempt of income tax this month (CGI art. 81 quater), declared in the DSN. */
  overtimeExemptCents: number
  /** Paid to the employee: net before tax, less the prélèvement, the benefits in kind and the advance. */
  netPayCents: number
  employerCostCents: number
  leaveDaysTaken: number
  lines: PayslipLine[]
  yearToDate: YearToDate
  /** What the employer should check on this payslip, in French. */
  notes: string[]
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The result of a rule, or a French error naming what @kledg/law does not hold. */
function need<T>(result: Dated<T>, what: string): Applicable & T {
  if (!result.applicable) throw new ConflictError(`Kledg ne connaît pas la règle ${what} au ${result.asOf} : la paie de ce mois ne peut pas être calculée.`)
  return result
}

const fromPercent = (percent: number) => Math.round(percent * 100)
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
 * expenses), at the rate of CGI art. 83, 3° (flatRateExpenseDeductionRules); the monthly tariff, the 8 € threshold and
 * the due date of the 2494-SD come from nonResidentSalaryWithholding. Kledg applies the rate of the deduction to the
 * month: its yearly floor and cap are not applied month by month. A treaty that sets the withholding aside is the
 * employer's to apply.
 */
function nonResidentWithholdingOf(taxableCents: number, paymentDay: string): { withholdingCents: number; dueDate: string | null; note: string } {
  const deduction = need(flatRateExpenseDeductionRules({ asOf: paymentDay }), 'de la déduction forfaitaire pour frais professionnels (CGI, art. 83, 3°)')
  const baseCents = Math.max(taxableCents - Math.round((taxableCents * deduction.ratePercent) / 100), 0)
  const r = need(nonResidentSalaryWithholding({ asOf: paymentDay, netCents: baseCents, period: 'month' }), 'de la retenue à la source sur les salaires des non-résidents (CGI, art. 182 A)')
  const withholdingCents = r.withheld ? r.withholdingCents : 0
  const tariff = `0\u00a0% jusqu’à ${euroFr(r.lowerLimitCents)}, puis le taux moyen jusqu’à ${euroFr(r.upperLimitCents)} et le taux supérieur au-delà, pour le mois`
  const note = r.withheld
    ? `Salarié domicilié fiscalement hors de France : retenue à la source de l’article 182 A du CGI de ${euroFr(withholdingCents)} au lieu du prélèvement à la source, sur ${euroFr(baseCents)} (net imposable après la déduction de ${frNumber(deduction.ratePercent)}\u00a0% pour frais professionnels, appliquée au mois sans son plancher ni son plafond annuels\u00a0; tarif ${tariff}). Elle se déclare sur la 2494-SD et se verse au plus tard le ${r.dueDate ? formatLawDay(r.dueDate) : 'jour que fixe l’article 1671 A'}${r.byTransfer ? ' par virement au Trésor' : ''}, et s’impute sur l’impôt du salarié (CGI, art. 197 A). Une convention fiscale peut l’écarter\u00a0: Kledg ne l’applique pas.`
    : `Salarié domicilié fiscalement hors de France\u00a0: aucune retenue de l’article 182 A du CGI ce mois (base de ${euroFr(baseCents)}, sous le seuil du tarif ou retenue de ${NON_RESIDENT_THRESHOLD_WORDING.replace(' ', '\u00a0')} au plus, CGI art. 1671 A), et pas de prélèvement à la source.`
  return { withholdingCents, dueDate: r.withheld ? r.dueDate : null, note }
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
  if (![elements.bonusCents, elements.benefitInKindCents, elements.advanceCents].every(isCents)) throw new ValidationError('Montant invalide dans les éléments du mois')
  if (contract.kind === 'corporate_officer') {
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
  let affiliation: (Applicable & ManagerStatus) | null = null
  if (officer) {
    if (!contract.office) throw new ValidationError('Indiquez la fonction du mandataire social : président de SAS ou de SASU, dirigeant de SA.')
    if (contract.office === 'sarl_manager' || contract.office === 'scop_officer') throw new ValidationError('Kledg calcule la paie d’un président de SAS ou SASU ou d’un dirigeant de SA ; le gérant de SARL et le dirigeant de SCOP ne sont pas encore couverts.')
    affiliation = need(managerTreatedAsEmployee({ asOf, office: contract.office }), 'd’affiliation des dirigeants au régime général (CSS, art. L311-3)')
    if (!affiliation.treatedAsEmployee) throw new ValidationError('Ce dirigeant n’est pas assimilé salarié (CSS, art. L311-3) : sa rémunération ne passe pas par la paie.')
  }

  // SMIC and working time (C. trav. art. L3121-27, L3242-1; SMIC decrees).
  const smic = need(minimumWage({ asOf }), 'du SMIC')
  const legalTime = need(legalWorkingTime({ asOf }), 'de la durée légale du travail (C. trav., art. L3121-27)')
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
  let overtimeRule: Applicable | null = null
  for (const hours of elements.weeklyOvertimeHours.filter((h) => h > 0)) {
    overtimeHours += hours
    if (contract.workingTimeShare === 1) {
      const premium = need(overtimePremium({ asOf, overtimeHours: hours, hourlyRateCents }), 'de la majoration des heures supplémentaires (C. trav., art. L3121-36)')
      overtimePayCents += premium.totalCents
      overtimePremiumCents += premium.premiumCents
      overtimeRule = premium
    } else {
      const premium = need(complementaryHoursPremium({ asOf, contractHours: weeklyContractHours, complementaryHours: hours, hourlyRateCents }), 'de la majoration des heures complémentaires (C. trav., art. L3123-29)')
      if (premium.hoursAboveThird > 0) notes.push(`Heures complémentaires au-delà du tiers de la durée du contrat (C. trav., art. L3123-28) : ${frNumber(premium.hoursAboveThird)} heures, que la loi n’autorise pas.`)
      overtimePayCents += Math.round(hours * hourlyRateCents) + premium.premiumCents
      overtimePremiumCents += premium.premiumCents
      overtimeRule = premium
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

  // End-of-contract indemnity of a CDD (C. trav. art. L1243-8), on the gross pay of the whole contract.
  let endIndemnityCents = 0
  if (contract.kind === 'fixed_term' && endsThisMonth && elements.endIndemnityOwed) {
    const paidCents = (input.contractGrossToDateCents ?? 0) + payDueCents + overtimePayCents + elements.bonusCents + benefitsCents
    const indemnity = need(fixedTermEndIndemnity({ asOf: contract.endDate as string, totalGrossPayCents: paidCents }), 'de l’indemnité de fin de contrat (C. trav., art. L1243-8)')
    endIndemnityCents = indemnity.indemnityCents
    items.push({ key: 'indemnite-fin-cdd', label: 'Indemnité de fin de contrat', quantity: null, unit: null, rateCents: null, amountCents: endIndemnityCents, version: indemnity.version, sources: indemnity.sources })
    notes.push('Indemnité de fin de CDD calculée sur le brut versé depuis le début du contrat dans Kledg : vérifiez qu’aucun cas de l’article L1243-10 du code du travail ne l’écarte.')
  }
  for (const b of valuedBenefits) items.push({ ...b, unit: null })
  if (elements.benefitInKindCents > 0) items.push({ key: 'avantage-nature', label: valuedBenefits.length ? 'Autre avantage en nature' : 'Avantage en nature', quantity: null, unit: null, rateCents: null, amountCents: elements.benefitInKindCents, version: '', sources: [] })

  const gross = sum(items.map((i) => i.amountCents))

  // Ceiling of the period (CSS art. R242-2, I) and the capped base regularised since 1 January (R242-2, II).
  const pass = need(socialSecurityCeiling({ asOf }), 'du plafond de la sécurité sociale')
  const period = need(periodCeiling({ asOf, monthlyCeilingCents: pass.monthlyCents, daysInPeriod: daysInMonth, daysEmployed, daysAbsent: elements.absenceDays }), 'du plafond de la période (CSS, art. R242-2)')
  const ceiling = period.ceilingCents
  const capped = need(
    cappedBase({ asOf, cumulativePayCents: ytd.grossCents + gross, cumulativeCeilingsCents: ytd.ceilingsCents + ceiling, previousCappedBaseCents: ytd.cappedBaseCents }),
    'de la base plafonnée (CSS, art. R242-2)',
  )
  const periodCappedBase = capped.periodCappedBaseCents

  // Régime général, collected by the URSSAF.
  const health = need(healthContribution({ asOf, baseCents: gross }), 'de la cotisation maladie (CSS, art. D242-3)')
  add({ key: 'maladie', label: 'Maladie, maternité, invalidité, décès', baseCents: gross, employeeRateBp: health.employeeRateBp, employerRateBp: health.employerRateBp, employeeCents: health.employeeCents, employerCents: health.employerCents, collector: 'urssaf', chargeAccount: '6451', version: health.version, sources: health.sources })

  const oldAge = need(oldAgeContributions({ asOf, cappedBaseCents: periodCappedBase, totalBaseCents: gross }), 'des cotisations vieillesse (CSS, art. D242-4)')
  add({ key: 'vieillesse-plafonnee', label: 'Vieillesse plafonnée', baseCents: periodCappedBase, employeeRateBp: oldAge.cappedEmployeeRateBp, employerRateBp: oldAge.cappedEmployerRateBp, employeeCents: oldAge.cappedEmployeeCents, employerCents: oldAge.cappedEmployerCents, collector: 'urssaf', chargeAccount: '6451', version: oldAge.version, sources: oldAge.sources })
  add({ key: 'vieillesse-deplafonnee', label: 'Vieillesse déplafonnée', baseCents: gross, employeeRateBp: oldAge.uncappedEmployeeRateBp, employerRateBp: oldAge.uncappedEmployerRateBp, employeeCents: oldAge.uncappedEmployeeCents, employerCents: oldAge.uncappedEmployerCents, collector: 'urssaf', chargeAccount: '6451', version: oldAge.version, sources: oldAge.sources })

  const family = need(familyContribution({ asOf, baseCents: gross }), 'de la cotisation d’allocations familiales (CSS, art. D241-3-1)')
  add({ key: 'allocations-familiales', label: 'Allocations familiales', baseCents: gross, employeeRateBp: null, employerRateBp: family.rateBp, employeeCents: 0, employerCents: family.contributionCents, collector: 'urssaf', chargeAccount: '6451', version: family.version, sources: family.sources })

  const csa = need(solidarityAutonomyContribution({ asOf, baseCents: gross }), 'de la contribution solidarité autonomie (CSS, art. L137-40)')
  add({ key: 'csa', label: 'Contribution solidarité autonomie', baseCents: gross, employeeRateBp: null, employerRateBp: csa.rateBp, employeeCents: 0, employerCents: csa.contributionCents, collector: 'urssaf', chargeAccount: '6451', version: csa.version, sources: csa.sources })

  // Contribution au dialogue social, on the base of CSS art. L242-1 (C. trav. art. L2135-10, L2135-15-1, D2135-34).
  const dialogue = need(dialogueSocialContribution({ asOf, baseCents: gross }), 'de la contribution au dialogue social (C. trav., art. D2135-34)')
  add({ key: 'dialogue-social', label: 'Contribution au dialogue social', baseCents: gross, employeeRateBp: null, employerRateBp: dialogue.rateBp, employeeCents: 0, employerCents: dialogue.contributionCents, collector: 'urssaf', chargeAccount: '6451', version: dialogue.version, sources: dialogue.sources })

  const fnal = need(fnalContribution({ asOf, headcount: employer.headcount, cappedBaseCents: periodCappedBase, totalBaseCents: gross }), 'du FNAL (CCH, art. L813-5)')
  add({ key: 'fnal', label: 'FNAL', baseCents: fnal.baseCents, employeeRateBp: null, employerRateBp: fnal.rateBp, employeeCents: 0, employerCents: fnal.contributionCents, collector: 'urssaf', chargeAccount: '6451', variant: fnal.capped ? 'plafonne' : 'totalite', version: fnal.version, sources: fnal.sources })

  // AT/MP: the rate is notified to the establishment; the law gives how it is set (D242-6-2), shown with it.
  const pricing = need(workAccidentPricingMode({ asOf, headcount: employer.headcount }), 'de la tarification AT/MP (CSS, art. D242-6-2)')
  add({ key: 'atmp', label: `Accidents du travail et maladies professionnelles (taux notifié, tarification ${pricing.mode === 'collective' ? 'collective' : pricing.mode === 'mixed' ? 'mixte' : 'individuelle'})`, baseCents: gross, employeeRateBp: null, employerRateBp: employer.accidentRateBp, employeeCents: 0, employerCents: ofRate(gross, employer.accidentRateBp), collector: 'urssaf', chargeAccount: '6451', version: pricing.version, sources: pricing.sources })

  // Unemployment insurance and AGS, collected by the URSSAF; none for a corporate officer (C. trav. art. L5422-13).
  if (officer) notes.push('Mandataire social sans contrat de travail : ni assurance chômage ni AGS (C. trav., art. L5422-13), ni réduction générale (CSS, art. L241-13).')
  const unemployment = officer ? null : need(unemploymentInsurance({ asOf, grossCents: gross, ceilingCents: ceiling }), 'de l’assurance chômage (C. trav., art. L5422-9)')
  if (unemployment) add({ key: 'chomage', label: 'Assurance chômage', baseCents: unemployment.baseCents, employeeRateBp: unemployment.employeeRateBp || null, employerRateBp: unemployment.employerRateBp, employeeCents: unemployment.employeeCents, employerCents: unemployment.employerCents, collector: 'urssaf', chargeAccount: '6454', version: unemployment.version, sources: unemployment.sources })
  if (unemployment) add({ key: 'ags', label: 'AGS (garantie des salaires)', baseCents: unemployment.baseCents, employeeRateBp: null, employerRateBp: unemployment.agsRateBp, employeeCents: 0, employerCents: unemployment.agsCents, collector: 'urssaf', chargeAccount: '6454', version: unemployment.version, sources: unemployment.sources })

  // AGIRC-ARRCO, on the ceiling of the month.
  const executive = contract.executive || officer
  const pension = need(complementaryPension({ asOf, grossCents: gross, executive, ceilingCents: ceiling }), 'de la retraite complémentaire AGIRC-ARRCO')
  const pensionRates = need(complementaryPensionRates({ asOf }), 'des taux AGIRC-ARRCO')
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
  if (officer ? contract.officerDeathCover === true : executive) {
    const cover = need(executiveDeathCover({ asOf, grossCents: gross, ceilingCents: ceiling }), 'de la prévoyance des cadres')
    employerProvidentCents = cover.employerCents
    add({ key: 'prevoyance-cadres', label: 'Prévoyance décès des cadres', baseCents: cover.baseCents, employeeRateBp: null, employerRateBp: fromPercent(cover.ratePercent), employeeCents: 0, employerCents: cover.employerCents, collector: 'prevoyance', chargeAccount: '6452', version: cover.version, sources: cover.sources })
    const liability = need(forfaitSocialLiability({ asOf, sum: 'supplementary_benefits', headcount: employer.headcount, participationRequired: false }), 'du forfait social (CSS, art. L137-15)')
    if (liability.liable && cover.employerCents > 0) {
      const forfait = need(forfaitSocial({ asOf, category: 'supplementary_benefits', baseCents: cover.employerCents }), 'du forfait social (CSS, art. L137-16)')
      add({ key: 'forfait-social', label: 'Forfait social sur la prévoyance', baseCents: cover.employerCents, employeeRateBp: null, employerRateBp: forfait.rateBp, employeeCents: 0, employerCents: forfait.contributionCents, collector: 'urssaf', chargeAccount: '6451', version: forfait.version, sources: forfait.sources })
    }
  }

  // Taxes and contributions on pay, collected by the URSSAF; the thresholds from the headcounts.
  const training = need(trainingContribution({ asOf, payCents: gross, headcount: employer.headcount, previousFiveYears: employer.previousHeadcounts }), 'de la contribution à la formation professionnelle')
  const thresholds = need(employerThresholds({ asOf, headcount: employer.headcount, previousFiveYears: employer.previousHeadcounts }), 'des seuils d’effectif (CSS, art. L130-1)')
  const elevenOrMore = thresholds.thresholds.find((t) => t.measure === 'training_contribution')?.applies ?? false
  add({ key: 'formation', label: 'Contribution à la formation professionnelle', baseCents: training.baseCents, employeeRateBp: null, employerRateBp: fromPercent(training.ratePercent), employeeCents: 0, employerCents: training.contributionCents, collector: 'urssaf', chargeAccount: '6333', variant: elevenOrMore ? '11' : 'moins-11', version: training.version, sources: training.sources })
  const apprenticeship = need(apprenticeshipTax({ asOf, payCents: gross, headcount: employer.headcount }), 'de la taxe d’apprentissage')
  // Each month the part principale (C. trav. art. L6241-2; DSN code 130); the solde is paid once a year, with the
  // DSN of April of the next year, and is not computed here. Alsace-Moselle, not split, is not handled.
  const apprenticeshipMonthCents = apprenticeship.mainPartCents ?? apprenticeship.taxCents
  // The rate of the part principale, 0,59 % (art. L6241-2, I); the whole rate where the law does not split it.
  const apprenticeshipRateBp = fromPercent(apprenticeship.mainPartRatePercent ?? apprenticeship.ratePercent)
  add({ key: 'taxe-apprentissage', label: 'Taxe d’apprentissage, part principale', baseCents: apprenticeship.baseCents, employeeRateBp: null, employerRateBp: apprenticeshipRateBp, employeeCents: 0, employerCents: apprenticeshipMonthCents, collector: 'urssaf', chargeAccount: '6333', version: apprenticeship.version, sources: apprenticeship.sources })
  if (contract.kind === 'fixed_term') {
    const cpf = need(fixedTermTrainingContribution({ asOf, fixedTermPayCents: gross }), 'de la contribution CPF-CDD (C. trav., art. L6331-6)')
    add({ key: 'cpf-cdd', label: 'Contribution CPF des CDD', baseCents: cpf.baseCents, employeeRateBp: null, employerRateBp: fromPercent(cpf.ratePercent), employeeCents: 0, employerCents: cpf.contributionCents, collector: 'urssaf', chargeAccount: '6333', version: cpf.version, sources: cpf.sources })
  }
  if (employer.mobilityRateBp > 0) {
    const liability = need(mobilityPaymentLiability({ asOf, headcount: employer.headcount }), 'du versement mobilité (CGCT, art. L2333-64)')
    if (liability.liable && !liability.exempt) {
      if (employer.mobilityPopulation === null) throw new ValidationError('Indiquez la population de l’autorité organisatrice de la mobilité : elle fixe le taux maximal du versement mobilité.')
      const mobility = need(mobilityPayment({ asOf, baseCents: gross, rateBp: employer.mobilityRateBp, dueShareBp: liability.dueShareBp, population: employer.mobilityPopulation }), 'du versement mobilité (CGCT, art. L2333-67)')
      if (!mobility.rateWithinLimit) notes.push(`Le taux de versement mobilité saisi dépasse le maximum légal (${(mobility.maxRateBp / 100).toLocaleString('fr-FR')} %) : vérifiez-le.`)
      add({ key: 'versement-mobilite', label: 'Versement mobilité', baseCents: gross, employeeRateBp: null, employerRateBp: employer.mobilityRateBp, employeeCents: 0, employerCents: mobility.paymentCents, collector: 'urssaf', chargeAccount: '6331', version: mobility.version, sources: mobility.sources })
    }
  }

  // Employee reduction on overtime (CSS art. L241-17, D241-21): the old-age rates of the employee on the pay
  // of the hours, within the employee contributions on these hours (their share of the social contributions).
  if (overtimePayCents > 0) {
    const socialEmployeeCents = sum(lines.map((l) => l.employeeCents))
    const reduction = need(
      overtimeEmployeeReduction({
        asOf,
        overtimePayCents,
        oldAgeRatesSum: (oldAge.cappedEmployeeRateBp + oldAge.uncappedEmployeeRateBp) / 10_000,
        contributionsOnOvertimeCents: gross > 0 ? Math.round((socialEmployeeCents * overtimePayCents) / gross) : 0,
        oldAgeContributionsDueCents: oldAge.cappedEmployeeCents + oldAge.uncappedEmployeeCents,
      }),
      'de la réduction de cotisations salariales sur les heures supplémentaires (CSS, art. D241-21)',
    )
    if (reduction.amountCents > 0) add({ key: 'reduction-salariale-hs', label: 'Réduction de cotisations salariales sur les heures supplémentaires', baseCents: overtimePayCents, employeeRateBp: Math.round(reduction.rate * 10_000), employerRateBp: null, employeeCents: -reduction.amountCents, employerCents: 0, collector: 'urssaf', chargeAccount: '6451', version: reduction.version, sources: reduction.sources })
  }

  // CSG and CRDS: on the pay less 1,75 % up to four ceilings, plus the employer's provident contributions without it.
  const csgAssiette = need(csgBase({ asOf, payCents: gross, otherIncomeCents: employerProvidentCents, ceilingCents: ceiling }), 'de l’assiette de la CSG (CSS, art. L136-2)')
  const csg = need(csgContribution({ asOf, income: 'activity', baseCents: csgAssiette.baseCents }), 'de la CSG (CSS, art. L136-8)')
  const split = need(csgDeductibleSplit({ asOf, rateBp: csg.rateBp, baseCents: csgAssiette.baseCents }), 'de la CSG déductible (CGI, art. 154 quinquies)')
  add({ key: 'csg-deductible', label: 'CSG déductible de l’impôt sur le revenu', baseCents: csgAssiette.baseCents, employeeRateBp: split.deductibleBp, employerRateBp: null, employeeCents: split.deductibleCents, employerCents: 0, collector: 'urssaf', chargeAccount: '6451', version: split.version, sources: [...csg.sources, ...split.sources] })
  add({ key: 'csg-non-deductible', label: 'CSG non déductible de l’impôt sur le revenu', baseCents: csgAssiette.baseCents, employeeRateBp: split.nonDeductibleBp, employerRateBp: null, employeeCents: split.nonDeductibleCents, employerCents: 0, collector: 'urssaf', chargeAccount: '6451', nonDeductible: true, version: split.version, sources: [...csg.sources, ...split.sources] })
  const crds = need(crdsContribution({ asOf, baseCents: csgAssiette.baseCents }), 'de la CRDS')
  add({ key: 'crds', label: 'CRDS', baseCents: csgAssiette.baseCents, employeeRateBp: crds.rateBp, employerRateBp: null, employeeCents: crds.contributionCents, employerCents: 0, collector: 'urssaf', chargeAccount: '6451', nonDeductible: true, version: crds.version, sources: crds.sources })

  // Réduction générale (CSS art. L241-13, D241-7), regularised progressively (D241-9): the reduction of the
  // year to date less the reductions already applied; split between the URSSAF and AGIRC-ARRCO (D241-7).
  // None for a corporate officer, paid without a contract of employment (L241-13, I).
  const fnalRate = fnal.capped ? 'reduced' : 'full'
  let minimumWageCents = 0
  let reductionCents = 0
  if (!officer) {
    const absence = payDueCents < contract.monthlyGrossCents ? { payDueCents, payWithoutAbsenceCents: contract.monthlyGrossCents } : undefined
    minimumWageCents = need(generalReductionMinimumWage({ asOf, period: 'month', hourlySmicCents: smic.hourlyCents, workingTimeShare: contract.workingTimeShare, absence, overtimeHours }), 'du SMIC de référence de la réduction générale (CSS, art. D241-7)').minimumWageCents
    const annual = need(generalReduction({ asOf, fnal: fnalRate, minimumWageCents: ytd.minimumWageCents + minimumWageCents, remunerationCents: ytd.grossCents + gross }), 'de la réduction générale (CSS, art. D241-7)')
    const regularisation = need(generalReductionRegularisation({ asOf, computedCents: annual.amountCents, appliedCents: ytd.reductionCents }), 'de la régularisation de la réduction générale (CSS, art. D241-9)')
    reductionCents = regularisation.differenceCents
    if (reductionCents !== 0) {
      const sign = Math.sign(reductionCents)
      const allocation = need(generalReductionSplit({ asOf, reductionCents: Math.abs(reductionCents), fnal: fnalRate }), 'de la répartition de la réduction générale (CSS, art. D241-7)')
      const sources = [...annual.sources, ...regularisation.sources, ...allocation.sources]
      const label = sign > 0 ? `Réduction générale des cotisations patronales (coefficient ${annual.coefficient.toLocaleString('fr-FR')} sur le cumul de l’année)` : 'Régularisation de la réduction générale (cotisations dues)'
      add({ key: 'reduction-generale-urssaf', label, baseCents: gross, employeeRateBp: null, employerRateBp: null, employeeCents: 0, employerCents: -sign * allocation.urssafCents, collector: 'urssaf', chargeAccount: '6451', version: annual.version, sources })
      if (allocation.supplementaryPensionCents > 0) {
        add({ key: 'reduction-generale-retraite', label: 'Réduction générale imputée sur la retraite complémentaire', baseCents: gross, employeeRateBp: null, employerRateBp: null, employeeCents: 0, employerCents: -sign * allocation.supplementaryPensionCents, collector: 'retraite', chargeAccount: '6453', version: allocation.version, sources })
      }
    }
  }

  // Employer flat deduction on overtime (CSS art. L241-18, L241-18-1), within the URSSAF contributions still due.
  if (overtimeHours > 0) {
    const dueCents = sum(lines.filter((l) => l.collector === 'urssaf').map((l) => l.employerCents))
    const deduction = need(overtimeEmployerDeduction({ asOf, headcount: employer.headcount, overtimeHours, contributionsDueCents: Math.max(dueCents, 0) }), 'de la déduction forfaitaire patronale sur les heures supplémentaires (CSS, art. L241-18)')
    if (deduction.deductionCents > 0) add({ key: 'deduction-patronale-hs', label: 'Déduction forfaitaire patronale sur les heures supplémentaires', baseCents: null, employeeRateBp: null, employerRateBp: null, employeeCents: 0, employerCents: -deduction.deductionCents, collector: 'urssaf', chargeAccount: '6451', version: deduction.version, sources: deduction.sources })
  }

  const employeeContributionsCents = sum(lines.map((l) => l.employeeCents))
  const employerContributionsCents = sum(lines.map((l) => l.employerCents))
  const nonDeductibleCents = sum(lines.filter((l) => l.nonDeductible).map((l) => l.employeeCents))
  const netBeforeTaxCents = gross - employeeContributionsCents
  // Montant net social: the gross (benefits in kind included) less the employee's social contributions; no subrogated
  // daily allowances nor health cover payment in Kledg yet (arrêté du 25 février 2016, art. 1, II).
  const socialNet = need(socialNetAmount({ asOf: monthEnd, grossCents: gross, employeeContributionsCents }), 'du montant net social (arrêté du 25 février 2016, art. 1)')

  // Income tax exemption of overtime (CGI art. 81 quater), within its yearly limit: the net pay of the hours
  // (their share of the net taxable pay before the exemption).
  let overtimeExemptCents = 0
  let overtimeNetCents = 0
  const taxableBeforeExemption = netBeforeTaxCents + nonDeductibleCents
  if (overtimePayCents > 0) {
    overtimeNetCents = gross > 0 ? Math.round((taxableBeforeExemption * overtimePayCents) / gross) : 0
    const exemption = need(overtimeTaxExemption({ asOf, overtimePayCents: ytd.overtimePayCents + overtimeNetCents }), 'de l’exonération d’impôt des heures supplémentaires (CGI, art. 81 quater)')
    overtimeExemptCents = Math.max(exemption.exemptCents - ytd.overtimeExemptCents, 0)
    notes.push('Heures supplémentaires exonérées d’impôt sur le revenu (CGI, art. 81 quater) : la CSG et la CRDS sur ces heures restent à rendre non déductibles (CGI, art. 154 quinquies), règle que Kledg ne tient pas encore.')
  }
  const taxableCents = taxableBeforeExemption - overtimeExemptCents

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
    const neutral = need(defaultWithholding({ asOf, baseCents: taxableCents }), 'du taux neutre du prélèvement à la source (CGI, art. 204 H, III)')
    withholdingRateBp = fromPercent(neutral.ratePercent)
    withholdingCents = neutral.withholdingCents
    notes.push(`Prélèvement à la source au taux neutre (${neutral.grid}) faute de taux transmis par l’administration.`)
  }

  const netPayCents = netBeforeTaxCents - withholdingCents - benefitsCents - elements.advanceCents
  if (netPayCents < 0) throw new ValidationError('L’acompte et les avantages en nature dépassent le net à payer du mois.')

  // The hourly pay against the SMIC (C. trav. art. D3231-6): a warning, the age of the employee is not known.
  const workedHours = officer ? 0 : Math.max((contractHours * daysEmployed) / daysInMonth - elements.absenceHours, 0)
  if (!officer && workedHours + overtimeHours > 0) {
    const hourly = need(minimumWageHourlyPay({ asOf, payCents: gross - endIndemnityCents, overtimePremiumsCents: overtimePremiumCents, hoursWorked: workedHours + overtimeHours }), 'du salaire horaire comparé au SMIC (C. trav., art. D3231-6)')
    if (hourly.hourlyCents < smic.hourlyCents) notes.push(`Salaire horaire de ${frNumber(hourly.hourlyCents / 100)} € sous le SMIC de ${frNumber(smic.hourlyCents / 100)} € : un complément est dû (C. trav., art. D3231-5), sauf abattement d’un salarié de moins de 18 ans.`)
  }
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
    socialNetCents: socialNet.socialNetCents,
    benefitsInKindCents: benefitsCents,
    advanceCents: elements.advanceCents,
    overtimeExemptCents,
    netPayCents,
    employerCostCents: gross + employerContributionsCents,
    leaveDaysTaken: elements.leaveDaysTaken,
    lines,
    yearToDate: {
      grossCents: ytd.grossCents + gross,
      ceilingsCents: ytd.ceilingsCents + ceiling,
      cappedBaseCents: capped.cumulativeCappedBaseCents,
      minimumWageCents: ytd.minimumWageCents + minimumWageCents,
      reductionCents: ytd.reductionCents + reductionCents,
      overtimePayCents: ytd.overtimePayCents + overtimeNetCents,
      overtimeExemptCents: ytd.overtimeExemptCents + overtimeExemptCents,
      taxableCents: ytd.taxableCents + taxableCents,
      withholdingCents: ytd.withholdingCents + withholdingCents,
      netPayCents: ytd.netPayCents + netPayCents,
    },
    notes,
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

  const pass = need(socialSecurityCeiling({ asOf }), 'du plafond de la sécurité sociale')
  const period = need(periodCeiling({ asOf, monthlyCeilingCents: pass.monthlyCents, daysInPeriod: daysInMonth, daysEmployed, daysAbsent: 0 }), 'du plafond de la période (CSS, art. R242-2)')
  const smic = need(minimumWage({ asOf }), 'du SMIC')
  // The pay of a full month without absence: the restored salary, brought to the whole month.
  const fullMonthCents = daysEmployed > 0 ? Math.round(((declared.restoredPayCents || declared.basePayCents) * daysInMonth) / daysEmployed) : 0
  const absence = declared.basePayCents < fullMonthCents ? { payDueCents: declared.basePayCents, payWithoutAbsenceCents: fullMonthCents } : undefined
  const minimumWageOfMonth =
    declared.grossCents > 0 && contract.kind !== 'corporate_officer'
      ? need(generalReductionMinimumWage({ asOf, period: 'month', hourlySmicCents: smic.hourlyCents, workingTimeShare: contract.workingTimeShare, absence, overtimeHours: declared.overtimeHours }), 'du SMIC de référence de la réduction générale (CSS, art. D241-7)').minimumWageCents
      : 0

  return {
    grossCents: ytd.grossCents + declared.grossCents,
    ceilingsCents: ytd.ceilingsCents + period.ceilingCents,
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
