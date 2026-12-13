/**
 * Social contributions on the director's pay, approximated for the
 * remuneration simulator (docs/remuneration-dividendes.md). Pure.
 *
 * Assimilé salarié: each contribution of RULES.employee on its base (the
 * whole gross pay, T1 up to 1 PASS, T2 from 1 to 8 PASS, CSG and CRDS on
 * 98,25 % of the gross pay up to 4 PASS plus the employer's prévoyance
 * contribution, CSS art. L136-2, I). The lines that depend on the employer
 * follow the contribution context (rules.ts): FNAL by headcount, AT/MP at
 * the notified rate, training contribution, forfait social and versement
 * mobilité from eleven employees. The company spends the gross pay
 * plus the employer contributions; the director receives the gross pay
 * minus the employee contributions. A budget is turned into a gross pay by
 * searching the gross pay whose cost fits it (the cost grows with the pay).
 *
 * Travailleur non salarié: the assiette unique (LFSS 2024 art. 18; décret
 * n° 2024-688): the base is the income before social contributions, here
 * the whole budget the company spends on the gérant (pay plus the
 * contributions it pays for him), less 26 % within 1,76 % and 130 % of the
 * PASS. The contributions of RULES.tns apply to that base, with their
 * minimum bases; the pay is the budget less the contributions. Below the
 * minimum contributions the pay is negative: the gérant owes them anyway.
 *
 * Approximations, stated on the page: no réduction générale, AT/MP at an
 * indicative rate unless the notified one is entered, prévoyance of the
 * cadres included, no mutuelle, no provisional instalments of the TNS (only
 * the regularised year).
 *
 * Ceiling of an assimilé salarié (CSS art. R242-2, LEGIARTI000039222466):
 * the monthly value for each month paid, reduced for the periods the
 * director is not in office (I), and regularised each month over the pay
 * since 1 January (II), so that over a calendar year the capped base is the
 * pay within the sum of the ceilings of the months paid. The simulator takes
 * the months of pay of the fiscal year (payMonths) times the monthly ceiling
 * of the ceiling year: the yearly result of the regularisation for pay spread
 * over these months. Left out: a month begun or ended in the month (days),
 * pay concentrated in some months of a year that straddles two calendar
 * years (each calendar year is regularised on its own), and a fiscal year
 * across two years whose ceilings differ (one monthly value is used).
 *
 * Every function takes the contribution context (ceiling and SMIC of the
 * year, employer's figures); without it, the 2026 defaults.
 */

import { mulDiv, rate } from './income-tax'
import { contributionContext, ELEVEN_EMPLOYEES, FNAL_HEADCOUNT, RULES, type ContributionBase, type ContributionContext } from './rules'

const DEFAULT_CONTEXT = contributionContext()
const FORFAIT_SOCIAL_PREVOYANCE_BP = 800
const TRAINING_FROM_ELEVEN_BP = 100
const FNAL_FROM_FIFTY_BP = 50

export interface ContributionLine {
  id: string
  label: string
  baseCents: number
  cents: number
}

function baseOf(kind: ContributionBase, gross: number, pass: number): number {
  const t1 = Math.min(gross, pass)
  switch (kind) {
    case 'total':
      return gross
    case 't1':
      return t1
    case 't2':
      return Math.max(Math.min(gross, 8 * pass) - pass, 0)
    case 'cet':
      // CET: on the whole pay up to 8 PASS, only when it exceeds 1 PASS.
      return gross > pass ? Math.min(gross, 8 * pass) : 0
    case 'apec':
      return Math.min(gross, 4 * pass)
    case 'csg': {
      const ceiling = RULES.employee.csgAbatementCeilingPass * pass
      const abated = Math.min(gross, ceiling)
      return abated - rate(abated, RULES.employee.csgAbatementBp) + Math.max(gross - ceiling, 0)
    }
  }
}

export interface EmployeePay {
  grossCents: number
  employer: ContributionLine[]
  employee: ContributionLine[]
  employerCents: number
  employeeCents: number
  /** What the company spends: gross pay and employer contributions. */
  costCents: number
  /** Net pay before income tax. */
  netCents: number
  /** Net taxable pay: net pay plus the CSG and CRDS that are not deductible. */
  taxableCents: number
}

type ContributionRule = { id: string; label: string; base: ContributionBase; rateBp: number; ratePpm?: number }

/** The employer lines that depend on the employer: FNAL, AT/MP and training contribution by headcount and notified rate. */
function employerRule(c: ContributionRule, context: ContributionContext): ContributionRule {
  if (c.id === 'fnal' && context.headcount >= FNAL_HEADCOUNT) return { ...c, label: 'FNAL (50 salariés et plus)', base: 'total', rateBp: FNAL_FROM_FIFTY_BP }
  if (c.id === 'at-mp') return context.accidentRateIndicative ? c : { ...c, label: 'Accidents du travail (taux notifié saisi)', rateBp: context.accidentRateBp }
  if (c.id === 'formation' && context.headcount >= ELEVEN_EMPLOYEES) return { ...c, label: 'Formation professionnelle (11 salariés et plus)', rateBp: TRAINING_FROM_ELEVEN_BP }
  return c
}

/** Contributions of an assimilé salarié on a gross pay. */
export function employeePay(grossCents: number, context: ContributionContext = DEFAULT_CONTEXT): EmployeePay {
  const gross = Math.max(grossCents, 0)
  // The ceiling of the months paid (CSS art. R242-2): T1, T2, the 4 and 8 ceilings follow it.
  const pass = context.periodCeilingCents
  const line = (c: ContributionRule, base: number): ContributionLine => ({
    id: c.id,
    label: c.label,
    baseCents: base,
    cents: c.ratePpm === undefined ? rate(base, c.rateBp) : mulDiv(base, c.ratePpm, 1_000_000),
  })
  const employer = RULES.employee.employer.map((c) => {
    const rule = employerRule(c, context)
    return line(rule, baseOf(rule.base, gross, pass))
  })
  const prevoyance = employer.find((l) => l.id === 'prevoyance')?.cents ?? 0
  if (context.headcount >= ELEVEN_EMPLOYEES) {
    // Forfait social of 8 % on the employer's prévoyance contribution, from eleven employees (CSS art. L137-15, L137-16).
    employer.push({ id: 'forfait-social', label: 'Forfait social sur la prévoyance (8 %, 11 salariés et plus)', baseCents: prevoyance, cents: rate(prevoyance, FORFAIT_SOCIAL_PREVOYANCE_BP) })
    // Versement mobilité at the rate voted where the company is set up, from eleven employees (CGCT art. L2333-64, L2333-67).
    if (context.mobilityRateBp > 0) employer.push({ id: 'versement-mobilite', label: 'Versement mobilité (taux local saisi)', baseCents: gross, cents: rate(gross, context.mobilityRateBp) })
  }
  // CSG and CRDS: the gross pay after the 1,75 % reduction, plus the employer's prévoyance contribution without it (CSS art. L136-2, I).
  const employee = RULES.employee.employee.map((c: ContributionRule) => line(c, baseOf(c.base, gross, pass) + (c.base === 'csg' ? prevoyance : 0)))
  const employerCents = employer.reduce((s, l) => s + l.cents, 0)
  const employeeCents = employee.reduce((s, l) => s + l.cents, 0)
  const netCents = gross - employeeCents
  const nonDeductible = employee.find((l) => l.id === 'csg-crds')?.cents ?? 0
  return { grossCents: gross, employer, employee, employerCents, employeeCents, costCents: gross + employerCents, netCents, taxableCents: netCents + nonDeductible }
}

/** The largest gross pay whose cost for the company does not exceed `costCents` (binary search, the cost grows with the pay). */
export function employeePayForCost(costCents: number, context: ContributionContext = DEFAULT_CONTEXT): EmployeePay {
  if (costCents <= 0) return employeePay(0, context)
  let low = 0
  let high = costCents
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (employeePay(mid, context).costCents <= costCents) low = mid
    else high = mid - 1
  }
  return employeePay(low, context)
}

const TRAINING_LABELS = {
  trade: 'Contribution à la formation professionnelle (0,25 % du plafond)',
  trade_with_spouse: 'Contribution à la formation professionnelle (0,34 % du plafond, avec conjoint collaborateur)',
  craft: 'Contribution à la formation professionnelle (0,29 % du plafond, artisan)',
} as const

export interface TnsContributions {
  /** Income before social contributions (the budget, plus dividends taxed as activity income). */
  incomeCents: number
  abatementCents: number
  /** Assiette unique: income less the abatement. */
  baseCents: number
  lines: ContributionLine[]
  totalCents: number
  /** CSG and CRDS not deductible from the taxable income. */
  nonDeductibleCents: number
}

/** Rate on the whole base by linear interpolation between points (share of PASS in bp, rate in bp). */
function interpolatedRate(base: number, points: ReadonlyArray<readonly [number, number]>, pass: number): number {
  const share = mulDiv(base, 10_000, pass)
  if (share <= points[0][0]) return points[0][1]
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]
    const [x1, y1] = points[i]
    if (share <= x1) return y0 + ((y1 - y0) * (share - x0)) / (x1 - x0)
  }
  return points[points.length - 1][1]
}

/** Contributions of a travailleur non salarié on an income before social contributions. */
export function tnsContributions(incomeCents: number, context: ContributionContext = DEFAULT_CONTEXT): TnsContributions {
  const t = RULES.tns
  const pass = context.passCents
  const passShare = (bp: number) => mulDiv(pass, bp, 10_000)
  const income = Math.max(incomeCents, 0)
  const abatement = income === 0 ? 0 : Math.min(Math.max(rate(income, t.abatementBp), passShare(t.abatementMinPassBp)), passShare(t.abatementMaxPassBp))
  const base = Math.max(income - abatement, 0)
  const lines: ContributionLine[] = []
  const add = (id: string, label: string, baseCents: number, cents: number) => lines.push({ id, label, baseCents, cents })

  const sicknessCeiling = t.sicknessCeilingPass * pass
  const sicknessBelow = Math.min(base, sicknessCeiling)
  const sicknessRate = base >= sicknessCeiling ? t.sicknessPoints[t.sicknessPoints.length - 1][1] : interpolatedRate(base, t.sicknessPoints, pass)
  add('maladie', 'Maladie-maternité', base, Math.round((sicknessBelow * sicknessRate) / 10_000) + rate(Math.max(base - sicknessCeiling, 0), t.sicknessAboveRateBp))
  const daily = Math.min(Math.max(base, passShare(t.dailyAllowanceMinPassBp)), t.dailyAllowanceCeilingPass * pass)
  add('indemnites-journalieres', 'Indemnités journalières', daily, rate(daily, t.dailyAllowanceBp))
  // Minimum base: 450 times the hourly SMIC of 1 January (CSS art. D633-2), 11,5 % of the PASS until 2023.
  const pensionBase = Math.max(base, context.basicPensionMinBaseCents)
  add('retraite-base', 'Retraite de base', pensionBase, rate(Math.min(pensionBase, pass), t.basicPensionT1Bp) + rate(pensionBase, t.basicPensionTotalBp))
  const complementary = Math.min(base, t.complementaryCeilingPass * pass)
  add('retraite-complementaire', 'Retraite complémentaire', complementary, rate(Math.min(complementary, pass), t.complementaryT1Bp) + rate(Math.max(complementary - pass, 0), t.complementaryT2Bp))
  const disability = Math.min(Math.max(base, passShare(t.disabilityMinPassBp)), pass)
  add('invalidite-deces', 'Invalidité-décès', disability, rate(disability, t.disabilityBp))
  const low = passShare(t.familyLowPassBp)
  const high = passShare(t.familyHighPassBp)
  const familyRate = base <= low ? 0 : base >= high ? t.familyRateBp : (t.familyRateBp * (base - low)) / (high - low)
  add('allocations-familiales', 'Allocations familiales', base, Math.round((base * familyRate) / 10_000))
  add('csg-crds', 'CSG et CRDS', base, rate(base, t.csgCrdsBp))
  add('formation', TRAINING_LABELS[context.tnsTraining], pass, passShare(context.tnsTrainingPassBp))

  return {
    incomeCents: income,
    abatementCents: abatement,
    baseCents: base,
    lines,
    totalCents: lines.reduce((s, l) => s + l.cents, 0),
    nonDeductibleCents: rate(base, t.nonDeductibleCsgCrdsBp),
  }
}

export interface TnsPay {
  /** What the company spends on the gérant: pay and the contributions it pays for him. */
  costCents: number
  contributions: TnsContributions
  /** Pay after contributions (negative when the minimum contributions exceed the budget). */
  netCents: number
  /** Taxable pay (CGI art. 62): the pay plus the CSG and CRDS that are not deductible. */
  taxableCents: number
}

/** Pay of a TNS gérant for a budget of the company. */
export function tnsPayForCost(costCents: number, context: ContributionContext = DEFAULT_CONTEXT): TnsPay {
  const cost = Math.max(costCents, 0)
  const contributions = tnsContributions(cost, context)
  const net = cost - contributions.totalCents
  return { costCents: cost, contributions, netCents: net, taxableCents: Math.max(net + contributions.nonDeductibleCents, 0) }
}
