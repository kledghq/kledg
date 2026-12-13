/**
 * The payslip of one employment contract for one month (docs/paie.md).
 *
 * Every legal value comes from @kledg/law: the social security ceiling,
 * every rate, the CSG base, the general reduction, AGIRC-ARRCO, the default
 * rate of the prélèvement à la source. This module holds no rate, ceiling
 * or threshold of its own. What @kledg/law takes as an input, and Kledg
 * therefore asks the employer for, is passed in `employer`: the hourly SMIC
 * of the month (set by decree, not yet in @kledg/law), the AT/MP rate
 * notified to the establishment, the versement mobilité rate voted by the
 * mobility authority, the headcount and whether the threshold of eleven
 * employees applies (CSS art. L130-1, II). The personalised rate of the
 * prélèvement à la source is the administration's, on the contract.
 *
 * A rule @kledg/law does not hold for the month stops the computation with
 * a French message: Kledg never guesses a rule (docs/law-as-code.md).
 *
 * Scope of the draft: a whole month of a contract (no entry or exit within
 * the month, no absence), from January 2026 (the reductions of the maladie
 * and allocations familiales rates of CSS art. L241-2-1 and L241-6-1, which
 * need the SMIC of past dates, are repealed from that day), the ceiling of
 * the month without progressive regularisation (CSS art. R242-2, II).
 *
 * Pure: no database, no clock. Amounts in integer cents.
 */

import * as law from '@kledg/law'
import type { Dated, LawSource } from '@kledg/law'
import { ConflictError, ValidationError } from '@/lib/accounting/errors'
import { lastDayOfMonth } from '@/lib/utils/date'

/** First month the draft computes (see the module header). */
export const FIRST_PAYROLL_MONTH = '2026-01'

/** Who collects a line: it decides the payable account of the payroll entry. */
export type Collector = 'urssaf' | 'retraite' | 'prevoyance' | 'etat'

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
  /** Version of the rule and its sources, as @kledg/law gives them. */
  version: string
  sources: LawSource[]
}

export interface PayslipContract {
  kind: 'permanent' | 'fixed_term'
  executive: boolean
  monthlyGrossCents: number
  /** 1 for full time. */
  workingTimeShare: number
  /** Personalised rate sent by the administration, basis points; null: the default rate. */
  withholdingRateBp: number | null
}

export interface PayslipEmployer {
  hourlySmicCents: number
  headcount: number
  elevenOrMore: boolean
  accidentRateBp: number
  mobilityRateBp: number
  mobilityPopulation: number | null
}

export interface PayslipInput {
  /** yyyy-mm */
  month: string
  contract: PayslipContract
  employer: PayslipEmployer
}

export interface Payslip {
  month: string
  grossCents: number
  ceilingCents: number
  /** Employee contributions, CSG and CRDS included. */
  employeeContributionsCents: number
  /** Employer contributions and taxes on pay, less the general reduction. */
  employerContributionsCents: number
  /** Net taxable pay (base of the prélèvement à la source, CGI art. 204 F). */
  taxableCents: number
  withholdingCents: number
  withholdingRateBp: number
  /** Net pay before the prélèvement à la source. */
  netBeforeTaxCents: number
  netPayCents: number
  employerCostCents: number
  lines: PayslipLine[]
  /** What the draft leaves out for this payslip, in French. */
  notes: string[]
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/

/** The result of a rule, or a French error naming what @kledg/law does not hold. */
function need<T>(result: Dated<T>, what: string): law.Applicable & T {
  if (!result.applicable) throw new ConflictError(`Kledg ne connaît pas la règle ${what} au ${result.asOf} : la paie de ce mois ne peut pas être calculée.`)
  return result
}

const fromPercent = (percent: number) => Math.round(percent * 100)
const ofRate = (baseCents: number, rateBp: number) => Math.round((baseCents * rateBp) / 10_000)

export function computePayslip(input: PayslipInput): Payslip {
  const { month, contract, employer } = input
  if (!MONTH.test(month)) throw new ValidationError('Mois invalide (AAAA-MM)')
  if (month < FIRST_PAYROLL_MONTH) throw new ValidationError('La paie de Kledg commence en janvier 2026 : les mois antérieurs demandent des règles que le brouillon ne couvre pas.')
  if (!Number.isInteger(contract.monthlyGrossCents) || contract.monthlyGrossCents < 0) throw new ValidationError('Salaire brut invalide')
  if (!(contract.workingTimeShare > 0 && contract.workingTimeShare <= 1)) throw new ValidationError('Le temps de travail est une part du temps plein, de 0 à 1.')
  if (!Number.isInteger(employer.hourlySmicCents) || employer.hourlySmicCents <= 0) throw new ValidationError('Indiquez le SMIC horaire du mois.')

  const asOf = `${month}-01`
  const gross = contract.monthlyGrossCents
  const lines: PayslipLine[] = []
  const notes: string[] = []
  const add = (line: Omit<PayslipLine, 'nonDeductible'> & { nonDeductible?: boolean }) => lines.push({ nonDeductible: false, ...line })

  // Ceiling of the month (CSS art. D242-17 for the value, R242-2 for the period): a whole month of work.
  const pass = need(law.socialSecurityCeiling({ asOf }), 'du plafond de la sécurité sociale')
  const days = lastDayOfMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)))
  const period = need(law.periodCeiling({ asOf, monthlyCeilingCents: pass.monthlyCents, daysInPeriod: days, daysEmployed: days }), 'du plafond de la période (CSS, art. R242-2)')
  const ceiling = period.ceilingCents
  const capped = need(law.cappedBase({ asOf, cumulativePayCents: gross, cumulativeCeilingsCents: ceiling, previousCappedBaseCents: 0 }), 'de la base plafonnée (CSS, art. R242-2)')
  const cappedBase = capped.periodCappedBaseCents

  // Régime général, collected by the URSSAF.
  const health = need(law.healthContribution({ asOf, baseCents: gross }), 'de la cotisation maladie (CSS, art. D242-3)')
  add({ key: 'maladie', label: 'Maladie, maternité, invalidité, décès', baseCents: gross, employeeRateBp: health.employeeRateBp, employerRateBp: health.employerRateBp, employeeCents: health.employeeCents, employerCents: health.employerCents, collector: 'urssaf', chargeAccount: '6451', version: health.version, sources: health.sources })

  const oldAge = need(law.oldAgeContributions({ asOf, cappedBaseCents: cappedBase, totalBaseCents: gross }), 'des cotisations vieillesse (CSS, art. D242-4)')
  add({ key: 'vieillesse-plafonnee', label: 'Vieillesse plafonnée', baseCents: cappedBase, employeeRateBp: oldAge.cappedEmployeeRateBp, employerRateBp: oldAge.cappedEmployerRateBp, employeeCents: oldAge.cappedEmployeeCents, employerCents: oldAge.cappedEmployerCents, collector: 'urssaf', chargeAccount: '6451', version: oldAge.version, sources: oldAge.sources })
  add({ key: 'vieillesse-deplafonnee', label: 'Vieillesse déplafonnée', baseCents: gross, employeeRateBp: oldAge.uncappedEmployeeRateBp, employerRateBp: oldAge.uncappedEmployerRateBp, employeeCents: oldAge.uncappedEmployeeCents, employerCents: oldAge.uncappedEmployerCents, collector: 'urssaf', chargeAccount: '6451', version: oldAge.version, sources: oldAge.sources })

  const family = need(law.familyContribution({ asOf, baseCents: gross }), 'de la cotisation d’allocations familiales (CSS, art. D241-3-1)')
  add({ key: 'allocations-familiales', label: 'Allocations familiales', baseCents: gross, employeeRateBp: null, employerRateBp: family.rateBp, employeeCents: 0, employerCents: family.contributionCents, collector: 'urssaf', chargeAccount: '6451', version: family.version, sources: family.sources })

  const csa = need(law.solidarityAutonomyContribution({ asOf, baseCents: gross }), 'de la contribution solidarité autonomie (CSS, art. L137-40)')
  add({ key: 'csa', label: 'Contribution solidarité autonomie', baseCents: gross, employeeRateBp: null, employerRateBp: csa.rateBp, employeeCents: 0, employerCents: csa.contributionCents, collector: 'urssaf', chargeAccount: '6451', version: csa.version, sources: csa.sources })

  const fnal = need(law.fnalContribution({ asOf, headcount: employer.headcount, cappedBaseCents: cappedBase, totalBaseCents: gross }), 'du FNAL (CCH, art. L813-5)')
  add({ key: 'fnal', label: 'FNAL', baseCents: fnal.baseCents, employeeRateBp: null, employerRateBp: fnal.rateBp, employeeCents: 0, employerCents: fnal.contributionCents, collector: 'urssaf', chargeAccount: '6451', version: fnal.version, sources: fnal.sources })

  // AT/MP: the rate is notified to the establishment; the law gives how it is set (D242-6-2), shown with it.
  const pricing = need(law.workAccidentPricingMode({ asOf, headcount: employer.headcount }), 'de la tarification AT/MP (CSS, art. D242-6-2)')
  add({ key: 'atmp', label: `Accidents du travail et maladies professionnelles (taux notifié, tarification ${pricing.mode === 'collective' ? 'collective' : pricing.mode === 'mixed' ? 'mixte' : 'individuelle'})`, baseCents: gross, employeeRateBp: null, employerRateBp: employer.accidentRateBp, employeeCents: 0, employerCents: ofRate(gross, employer.accidentRateBp), collector: 'urssaf', chargeAccount: '6451', version: pricing.version, sources: pricing.sources })

  // Unemployment insurance and AGS, collected by the URSSAF.
  const unemployment = need(law.unemploymentInsurance({ asOf, grossCents: gross, ceilingCents: ceiling }), 'de l’assurance chômage (C. trav., art. L5422-9)')
  add({ key: 'chomage', label: 'Assurance chômage', baseCents: unemployment.baseCents, employeeRateBp: null, employerRateBp: null, employeeCents: unemployment.employeeCents, employerCents: unemployment.employerCents, collector: 'urssaf', chargeAccount: '6454', version: unemployment.version, sources: unemployment.sources })
  add({ key: 'ags', label: 'AGS (garantie des salaires)', baseCents: unemployment.baseCents, employeeRateBp: null, employerRateBp: null, employeeCents: 0, employerCents: unemployment.agsCents, collector: 'urssaf', chargeAccount: '6454', version: unemployment.version, sources: unemployment.sources })

  // AGIRC-ARRCO.
  const pension = need(law.complementaryPension({ asOf, grossCents: gross, executive: contract.executive, ceilingCents: ceiling }), 'de la retraite complémentaire AGIRC-ARRCO')
  const pensionLine = (key: string, label: string, baseCents: number, pick: (s: law.ComplementaryPensionShare) => number) =>
    add({ key, label, baseCents, employeeRateBp: null, employerRateBp: null, employeeCents: pick(pension.employee), employerCents: pick(pension.employer), collector: 'retraite', chargeAccount: '6453', version: pension.version, sources: pension.sources })
  pensionLine('agirc-arrco-t1', 'Retraite complémentaire tranche 1', pension.tranche1BaseCents, (s) => s.tranche1Cents)
  pensionLine('ceg-t1', 'Contribution d’équilibre général tranche 1', pension.tranche1BaseCents, (s) => s.cegTranche1Cents)
  if (pension.tranche2BaseCents > 0) {
    pensionLine('agirc-arrco-t2', 'Retraite complémentaire tranche 2', pension.tranche2BaseCents, (s) => s.tranche2Cents)
    pensionLine('ceg-t2', 'Contribution d’équilibre général tranche 2', pension.tranche2BaseCents, (s) => s.cegTranche2Cents)
  }
  if (pension.employer.cetCents + pension.employee.cetCents > 0) pensionLine('cet', 'Contribution d’équilibre technique', pension.tranche1BaseCents + pension.tranche2BaseCents, (s) => s.cetCents)
  if (pension.employer.apecCents + pension.employee.apecCents > 0) pensionLine('apec', 'APEC', pension.tranche1BaseCents + pension.tranche2BaseCents, (s) => s.apecCents)

  // Death cover of cadres (1,50 % of tranche 1), and the forfait social it may bear (CSS art. L137-15, L137-16).
  let employerProvidentCents = 0
  if (contract.executive) {
    const cover = need(law.executiveDeathCover({ asOf, grossCents: gross, ceilingCents: ceiling }), 'de la prévoyance des cadres')
    employerProvidentCents = cover.employerCents
    add({ key: 'prevoyance-cadres', label: 'Prévoyance décès des cadres', baseCents: cover.baseCents, employeeRateBp: null, employerRateBp: fromPercent(cover.ratePercent), employeeCents: 0, employerCents: cover.employerCents, collector: 'prevoyance', chargeAccount: '6452', version: cover.version, sources: cover.sources })
    const liability = need(law.forfaitSocialLiability({ asOf, sum: 'supplementary_benefits', headcount: employer.headcount, participationRequired: false }), 'du forfait social (CSS, art. L137-15)')
    if (liability.liable) {
      const forfait = need(law.forfaitSocial({ asOf, category: 'supplementary_benefits', baseCents: cover.employerCents }), 'du forfait social (CSS, art. L137-16)')
      add({ key: 'forfait-social', label: 'Forfait social sur la prévoyance', baseCents: cover.employerCents, employeeRateBp: null, employerRateBp: forfait.rateBp, employeeCents: 0, employerCents: forfait.contributionCents, collector: 'urssaf', chargeAccount: '6451', version: forfait.version, sources: forfait.sources })
    }
  }

  // Taxes and contributions on pay, collected by the URSSAF.
  const training = need(law.trainingContribution({ asOf, payCents: gross, elevenOrMore: employer.elevenOrMore }), 'de la contribution à la formation professionnelle')
  add({ key: 'formation', label: 'Contribution à la formation professionnelle', baseCents: training.baseCents, employeeRateBp: null, employerRateBp: fromPercent(training.ratePercent), employeeCents: 0, employerCents: training.contributionCents, collector: 'urssaf', chargeAccount: '6333', version: training.version, sources: training.sources })
  const apprenticeship = need(law.apprenticeshipTax({ asOf, payCents: gross, underEleven: !employer.elevenOrMore }), 'de la taxe d’apprentissage')
  add({ key: 'taxe-apprentissage', label: 'Taxe d’apprentissage', baseCents: apprenticeship.baseCents, employeeRateBp: null, employerRateBp: fromPercent(apprenticeship.ratePercent), employeeCents: 0, employerCents: apprenticeship.taxCents, collector: 'urssaf', chargeAccount: '6333', version: apprenticeship.version, sources: apprenticeship.sources })
  if (contract.kind === 'fixed_term') {
    const cpf = need(law.fixedTermTrainingContribution({ asOf, fixedTermPayCents: gross }), 'de la contribution CPF-CDD (C. trav., art. L6331-6)')
    add({ key: 'cpf-cdd', label: 'Contribution CPF des CDD', baseCents: cpf.baseCents, employeeRateBp: null, employerRateBp: fromPercent(cpf.ratePercent), employeeCents: 0, employerCents: cpf.contributionCents, collector: 'urssaf', chargeAccount: '6333', version: cpf.version, sources: cpf.sources })
  }
  if (employer.mobilityRateBp > 0) {
    const liability = need(law.mobilityPaymentLiability({ asOf, headcount: employer.headcount }), 'du versement mobilité (CGCT, art. L2333-64)')
    if (liability.liable && !liability.exempt) {
      if (employer.mobilityPopulation === null) throw new ValidationError('Indiquez la population de l’autorité organisatrice de la mobilité : elle fixe le taux maximal du versement mobilité.')
      const mobility = need(law.mobilityPayment({ asOf, baseCents: gross, rateBp: employer.mobilityRateBp, dueShareBp: liability.dueShareBp, population: employer.mobilityPopulation }), 'du versement mobilité (CGCT, art. L2333-67)')
      if (!mobility.rateWithinLimit) notes.push(`Le taux de versement mobilité saisi dépasse le maximum légal (${(mobility.maxRateBp / 100).toLocaleString('fr-FR')} %) : vérifiez-le.`)
      add({ key: 'versement-mobilite', label: 'Versement mobilité', baseCents: gross, employeeRateBp: null, employerRateBp: employer.mobilityRateBp, employeeCents: 0, employerCents: mobility.paymentCents, collector: 'urssaf', chargeAccount: '6331', version: mobility.version, sources: mobility.sources })
    }
  }

  // CSG and CRDS: on the pay less 1,75 % up to four ceilings, plus the employer's provident contributions without it.
  const csgBase = need(law.csgBase({ asOf, payCents: gross, otherIncomeCents: employerProvidentCents, ceilingCents: ceiling }), 'de l’assiette de la CSG (CSS, art. L136-2)')
  const csg = need(law.csgContribution({ asOf, income: 'activity', baseCents: csgBase.baseCents }), 'de la CSG (CSS, art. L136-8)')
  const split = need(law.csgDeductibleSplit({ asOf, rateBp: csg.rateBp, baseCents: csgBase.baseCents }), 'de la CSG déductible (CGI, art. 154 quinquies)')
  add({ key: 'csg-deductible', label: 'CSG déductible de l’impôt sur le revenu', baseCents: csgBase.baseCents, employeeRateBp: split.deductibleBp, employerRateBp: null, employeeCents: split.deductibleCents, employerCents: 0, collector: 'urssaf', chargeAccount: '6451', version: split.version, sources: [...csg.sources, ...split.sources] })
  add({ key: 'csg-non-deductible', label: 'CSG non déductible de l’impôt sur le revenu', baseCents: csgBase.baseCents, employeeRateBp: split.nonDeductibleBp, employerRateBp: null, employeeCents: split.nonDeductibleCents, employerCents: 0, collector: 'urssaf', chargeAccount: '6451', nonDeductible: true, version: split.version, sources: [...csg.sources, ...split.sources] })
  const crds = need(law.crdsContribution({ asOf, baseCents: csgBase.baseCents }), 'de la CRDS')
  add({ key: 'crds', label: 'CRDS', baseCents: csgBase.baseCents, employeeRateBp: crds.rateBp, employerRateBp: null, employeeCents: crds.contributionCents, employerCents: 0, collector: 'urssaf', chargeAccount: '6451', nonDeductible: true, version: crds.version, sources: crds.sources })

  // Réduction générale (CSS art. L241-13, D241-7, D241-8), by anticipation on the month, split between the
  // URSSAF and AGIRC-ARRCO in proportion of their rates in its scope.
  const fnalRate = fnal.capped ? 'reduced' : 'full'
  const minimumWage = need(law.generalReductionMinimumWage({ asOf, period: 'month', hourlySmicCents: employer.hourlySmicCents, workingTimeShare: contract.workingTimeShare }), 'du SMIC de référence de la réduction générale (CSS, art. D241-7)')
  const reduction = need(law.generalReductionMonthly({ asOf, fnal: fnalRate, minimumWageCents: minimumWage.minimumWageCents, remunerationCents: gross }), 'de la réduction générale (CSS, art. D241-8)')
  if (reduction.amountCents > 0) {
    const maximum = need(law.generalReductionMaximum({ asOf, fnal: fnalRate }), 'du coefficient maximal de la réduction générale (CSS, art. D241-7)')
    // The AGIRC-ARRCO rate in the scope of the reduction: the employer's tranche 1 pension and CEG, read from
    // the amounts @kledg/law gave for this pay (it does not expose the rates themselves).
    const t1 = pension.tranche1BaseCents
    const pensionRate = t1 > 0 ? Math.round(((pension.employer.tranche1Cents + pension.employer.cegTranche1Cents) / t1) * 10_000) / 10_000 : 0
    const allocation = need(
      law.generalReductionAllocation({ asOf, reductionCents: reduction.amountCents, urssafRatesSum: Math.max(maximum.maximum - pensionRate, 0), maximum: maximum.maximum }),
      'de la répartition de la réduction générale (CSS, art. D241-7)',
    )
    const sources = [...reduction.sources, ...allocation.sources]
    add({ key: 'reduction-generale-urssaf', label: `Réduction générale des cotisations patronales (coefficient ${reduction.coefficient.toLocaleString('fr-FR')})`, baseCents: gross, employeeRateBp: null, employerRateBp: null, employeeCents: 0, employerCents: -allocation.urssafCents, collector: 'urssaf', chargeAccount: '6451', version: reduction.version, sources })
    if (allocation.supplementaryPensionCents > 0) {
      add({ key: 'reduction-generale-retraite', label: 'Réduction générale imputée sur la retraite complémentaire', baseCents: gross, employeeRateBp: null, employerRateBp: null, employeeCents: 0, employerCents: -allocation.supplementaryPensionCents, collector: 'retraite', chargeAccount: '6453', version: allocation.version, sources })
    }
    notes.push('Réduction générale calculée par anticipation sur le mois (CSS, art. D241-8), sans la régularisation annuelle ni le plafond de l’article D241-11.')
  }

  const employeeContributionsCents = lines.reduce((s, l) => s + l.employeeCents, 0)
  const employerContributionsCents = lines.reduce((s, l) => s + l.employerCents, 0)
  const nonDeductibleCents = lines.filter((l) => l.nonDeductible).reduce((s, l) => s + l.employeeCents, 0)
  const netBeforeTaxCents = gross - employeeContributionsCents
  const taxableCents = netBeforeTaxCents + nonDeductibleCents

  // Prélèvement à la source (CGI art. 204 A, 204 H): the rate sent by the administration, else the default grid.
  let withholdingCents: number
  let withholdingRateBp: number
  if (contract.withholdingRateBp !== null) {
    withholdingRateBp = contract.withholdingRateBp
    withholdingCents = ofRate(taxableCents, withholdingRateBp)
  } else {
    const neutral = need(law.defaultWithholding({ asOf, baseCents: taxableCents }), 'du taux neutre du prélèvement à la source (CGI, art. 204 H, III)')
    withholdingRateBp = fromPercent(neutral.ratePercent)
    withholdingCents = neutral.withholdingCents
    notes.push(`Prélèvement à la source au taux neutre (${neutral.grid}) faute de taux transmis par l’administration.`)
  }

  return {
    month,
    grossCents: gross,
    ceilingCents: ceiling,
    employeeContributionsCents,
    employerContributionsCents,
    taxableCents,
    withholdingCents,
    withholdingRateBp,
    netBeforeTaxCents,
    netPayCents: netBeforeTaxCents - withholdingCents,
    employerCostCents: gross + employerContributionsCents,
    lines,
    notes,
  }
}
