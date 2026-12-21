/**
 * Social contributions on the director's pay, approximated for the
 * remuneration simulator (docs/remuneration-dividendes.md). Pure.
 *
 * Assimilé salarié: each contribution of RULES.employee on its base (the
 * whole gross pay, T1 up to 1 PASS, T2 from 1 to 8 PASS, CSG and CRDS on the
 * base of @kledg/law's employeeCsgBase, CSS art. L136-2, I), at the rates of
 * the context; the AGIRC-ARRCO, CEG, CET and APEC amounts are those of
 * complementaryPension. The lines that depend on the employer
 * follow the contribution context (rules.ts, rates of @kledg/law): FNAL,
 * training contribution, forfait social and versement mobilité by the
 * headcount thresholds (CSS art. L130-1, II), AT/MP at the notified rate,
 * AGIRC-ARRCO rates of the year. The company spends the gross pay
 * plus the employer contributions; the director receives the gross pay
 * minus the employee contributions. A budget is turned into a gross pay by
 * searching the gross pay whose cost fits it (the cost grows with the pay).
 *
 * Travailleur non salarié: the assiette unique (LFSS 2024 art. 18; décret
 * n° 2024-688): the base is the income before social contributions, here
 * the whole budget the company spends on the gérant (pay plus the
 * contributions it pays for him), less 26 % within 1,76 % and 130 % of the
 * PASS. The contributions of @kledg/law (CSS art. D613-1, D621-1, D621-3,
 * D632-1, D633-2, D635-7, L136-8) apply to that base, with their minimum
 * bases; the pay is the budget less the contributions. Below the
 * minimum contributions the pay is negative: the gérant owes them anyway.
 *
 * Approximations, stated on the page: no réduction générale (a corporate
 * officer without employment contract has none, so generalReductionSplit of
 * @kledg/law has no use here), AT/MP at Kledg's default rate unless the
 * notified one is entered, prévoyance of the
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

import { rate } from './income-tax'
import {
  complementaryPension,
  crdsContribution,
  csgRate,
  deductibleCsg,
  employeeCsgBase,
  selfEmployedBasicPension,
  selfEmployedContributionBase,
  cappedBase,
  selfEmployedCsgBase,
  selfEmployedDailyAllowanceContribution,
  selfEmployedDisabilityDeath,
  selfEmployedFamilyAllowance,
  selfEmployedHealthContribution,
  selfEmployedSupplementaryPension,
  type ComplementaryPensionShare,
} from '@kledg/law'
import { held } from '@/lib/corporate-tax/rules'
import { contributionContext, RULES, type ComplementaryLine, type ContributionBase, type ContributionContext } from './rules'

let defaultContext: ContributionContext | null = null
/** The context of the rules year for a small company, read once from @kledg/law when first needed. */
const DEFAULT_CONTEXT = () => (defaultContext ??= contributionContext())

export interface ContributionLine {
  id: string
  label: string
  baseCents: number
  cents: number
}

/** The bases of a pay: T1 and T2 as complementaryPension takes them, the CSG base of employeeCsgBase. */
interface PayBases {
  gross: number
  /** The pay within the ceilings of the months paid (CSS art. R242-2, II, cappedBase). */
  capped: number
  t1: number
  t2: number
  csg: number
  /** The pay exceeds the ceiling (the CET is due). */
  aboveCeiling: boolean
  pass: number
}

/**
 * The base shown on a line. The CET and APEC bases are shown only: their amounts are those of complementaryPension
 * (CET on tranches 1 and 2 once the pay exceeds the ceiling, APEC up to four ceilings, as it describes them).
 */
function baseOf(kind: ContributionBase, bases: PayBases): number {
  switch (kind) {
    case 'total':
      return bases.gross
    case 'capped':
      return bases.capped
    case 't1':
      return bases.t1
    case 't2':
      return bases.t2
    case 'cet':
      return bases.aboveCeiling ? bases.t1 + bases.t2 : 0
    case 'apec':
      return Math.min(bases.gross, 4 * bases.pass)
    case 'csg':
      return bases.csg
  }
}

const COMPLEMENTARY_FIELDS: Record<ComplementaryLine, keyof ComplementaryPensionShare> = {
  'agirc-arrco-t1': 'tranche1Cents',
  'agirc-arrco-t2': 'tranche2Cents',
  'ceg-t1': 'cegTranche1Cents',
  'ceg-t2': 'cegTranche2Cents',
  cet: 'cetCents',
  apec: 'apecCents',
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

type ContributionRule = { id: string; label: string; base: ContributionBase; rateBp: number; complementary?: ComplementaryLine }

const COMPLEMENTARY_LINES: readonly string[] = ['agirc-arrco-t1', 'agirc-arrco-t2', 'ceg-t1', 'ceg-t2', 'cet', 'apec'] satisfies readonly ComplementaryLine[]

/** A rate in hundredths of a percent, for a label: 0,10 %. */
const percentLabel = (bp: number) => `${(bp / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0%`

/** The lines whose rate comes from the contribution context: FNAL, AT/MP and training by headcount and notified rate, AGIRC-ARRCO rates of the year. */
function contextRule(line: { id: string; label: string; base: ContributionBase }, context: ContributionContext, side: 'employer' | 'employee'): ContributionRule {
  const c: ContributionRule = { ...line, rateBp: 0 }
  if (COMPLEMENTARY_LINES.includes(c.id)) {
    const complementary = c.id as ComplementaryLine
    const ratePpm = context.complementaryPpm[side][complementary]
    return c.id === 'apec' ? { ...c, label: `APEC (${(ratePpm / 10_000).toLocaleString('fr-FR', { maximumFractionDigits: 4 })}\u00a0%)`, complementary } : { ...c, complementary }
  }
  if (side === 'employee') return { ...c, rateBp: context.employeeRatesBp[c.id as keyof ContributionContext['employeeRatesBp']] }
  if (c.id === 'prevoyance') return { ...c, label: `Prévoyance des cadres (${percentLabel(context.employerRatesBp.prevoyance)} T1)`, rateBp: context.employerRatesBp.prevoyance }
  if (c.id in context.employerRatesBp) return { ...c, rateBp: context.employerRatesBp[c.id as keyof ContributionContext['employerRatesBp']] }
  if (c.id === 'fnal') {
    return context.fnal.full
      ? { ...c, label: `FNAL (${context.fnal.threshold} salariés et plus, ${percentLabel(context.fnal.rateBp)})`, base: 'total', rateBp: context.fnal.rateBp }
      : { ...c, label: `FNAL (moins de ${context.fnal.threshold} salariés, ${percentLabel(context.fnal.rateBp)})`, rateBp: context.fnal.rateBp }
  }
  if (c.id === 'at-mp') {
    return context.accidentRateDefault
      ? { ...c, label: `Accidents du travail (${percentLabel(context.accidentRateBp)}, taux par défaut de Kledg, pas le taux notifié)`, rateBp: context.accidentRateBp }
      : { ...c, label: 'Accidents du travail (taux notifié saisi)', rateBp: context.accidentRateBp }
  }
  if (c.id === 'formation') {
    return { ...c, label: `Formation professionnelle (${context.trainingElevenOrMore ? '11 salariés et plus' : 'moins de 11 salariés'}, ${percentLabel(context.trainingRateBp)})`, rateBp: context.trainingRateBp }
  }
  throw new Error(`No rate in the contribution context for ${c.id}`)
}

const rulesOfContext = new WeakMap<ContributionContext, { employer: ContributionRule[]; employee: ContributionRule[]; forfaitLabel: string }>()

/** The lines of an assimilé salarié with the rates and labels of the context, built once per context (the pay search calls employeePay often). */
function contextRules(context: ContributionContext) {
  const known = rulesOfContext.get(context)
  if (known) return known
  const rules = {
    employer: RULES.employee.employer.map((c) => contextRule(c, context, 'employer')),
    employee: RULES.employee.employee.map((c) => contextRule(c, context, 'employee')),
    forfaitLabel: context.forfaitSocialPrevoyanceBp === null ? '' : `Forfait social sur la prévoyance (${percentLabel(context.forfaitSocialPrevoyanceBp)})`,
  }
  rulesOfContext.set(context, rules)
  return rules
}

/** Contributions of an assimilé salarié on a gross pay. */
export function employeePay(grossCents: number, context: ContributionContext = DEFAULT_CONTEXT()): EmployeePay {
  const gross = Math.max(grossCents, 0)
  // The ceiling of the months paid (CSS art. R242-2): T1, T2, the 4 and 8 ceilings follow it.
  const pass = context.periodCeilingCents
  // AGIRC-ARRCO, CEG, CET and APEC of a cadre on the ceiling of the months paid.
  const complementary = held(complementaryPension({ asOf: context.asOf, grossCents: gross, executive: true, ceilingCents: pass }), 'la retraite complémentaire AGIRC-ARRCO', context.asOf)
  // The capped base: the pay of the year within the sum of the ceilings of its months, nothing retained before (CSS art. R242-2, II).
  const capped = held(cappedBase({ asOf: context.asOf, cumulativePayCents: gross, cumulativeCeilingsCents: pass, previousCappedBaseCents: 0 }), 'l’assiette plafonnée (CSS, art. R242-2)', context.asOf).cumulativeCappedBaseCents
  const bases: PayBases = { gross, capped, t1: complementary.tranche1BaseCents, t2: complementary.tranche2BaseCents, csg: 0, aboveCeiling: gross > pass, pass }
  const line = (c: ContributionRule, base: number, side: 'employer' | 'employee'): ContributionLine => ({
    id: c.id,
    label: c.label,
    baseCents: base,
    cents: c.complementary === undefined ? rate(base, c.rateBp) : complementary[side][COMPLEMENTARY_FIELDS[c.complementary]],
  })
  const rules = contextRules(context)
  const employer = rules.employer.map((rule) => line(rule, baseOf(rule.base, bases), 'employer'))
  const prevoyance = employer.find((l) => l.id === 'prevoyance')?.cents ?? 0
  // Forfait social on the employer's prévoyance contribution once its threshold applies (CSS art. L137-15, L137-16).
  if (context.forfaitSocialPrevoyanceBp !== null) {
    employer.push({ id: 'forfait-social', label: rules.forfaitLabel, baseCents: prevoyance, cents: rate(prevoyance, context.forfaitSocialPrevoyanceBp) })
  }
  // Versement mobilité at the rate voted where the company is set up, once its threshold applies (CGCT art. L2333-64, L2333-67).
  if (context.mobilityRateBp > 0) employer.push({ id: 'versement-mobilite', label: 'Versement mobilité (taux local saisi)', baseCents: gross, cents: rate(gross, context.mobilityRateBp) })
  // CSG and CRDS: the gross pay after the reduction for professional expenses, plus the employer's prévoyance contribution without it (CSS art. L136-2, I).
  bases.csg = held(employeeCsgBase({ asOf: context.asOf, grossCents: gross, withoutReductionCents: prevoyance, ceilingCents: pass }), 'l’assiette de la CSG sur les salaires (CSS, art. L136-2)', context.asOf).baseCents
  const employee = rules.employee.map((rule) => line(rule, baseOf(rule.base, bases), 'employee'))
  const employerCents = employer.reduce((s, l) => s + l.cents, 0)
  const employeeCents = employee.reduce((s, l) => s + l.cents, 0)
  const netCents = gross - employeeCents
  const nonDeductible = employee.find((l) => l.id === 'csg-crds')?.cents ?? 0
  return { grossCents: gross, employer, employee, employerCents, employeeCents, costCents: gross + employerCents, netCents, taxableCents: netCents + nonDeductible }
}

/** The largest gross pay whose cost for the company does not exceed `costCents` (binary search, the cost grows with the pay). */
export function employeePayForCost(costCents: number, context: ContributionContext = DEFAULT_CONTEXT()): EmployeePay {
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

const TRAINING_KIND_LABELS = { trade: '', trade_with_spouse: ', avec conjoint collaborateur', craft: ', artisan' } as const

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

/** Contributions of a travailleur non salarié on an income before social contributions. */
/** Results by income for each context: the search of a scenario asks for the same incomes many times, and the law calls are not free. */
const tnsCache = new WeakMap<ContributionContext, Map<number, TnsContributions>>()
const TNS_CACHE_SIZE = 4_096

export function tnsContributions(incomeCents: number, context: ContributionContext = DEFAULT_CONTEXT()): TnsContributions {
  let cache = tnsCache.get(context)
  if (cache === undefined) tnsCache.set(context, (cache = new Map()))
  const known = cache.get(incomeCents)
  if (known !== undefined) return known
  if (cache.size >= TNS_CACHE_SIZE) cache.clear()
  const result = computeTnsContributions(incomeCents, context)
  cache.set(incomeCents, result)
  return result
}

function computeTnsContributions(incomeCents: number, context: ContributionContext): TnsContributions {
  const asOf = context.tnsAsOf
  const pass = context.passCents
  const income = Math.max(incomeCents, 0)
  const rule = <T extends { applicable: boolean }>(answer: T, what: string) => held(answer, what, asOf)
  // Assiette unique (CSS art. L136-3 and L131-6): the income less 26 %, within 1,76 % and 130 % of the ceiling.
  const csgBase = rule(selfEmployedCsgBase({ asOf, amountCents: income, ceilingCents: pass }), 'l’assiette de la CSG d’un non salarié (CSS, art. L136-3)')
  const base = rule(selfEmployedContributionBase({ asOf, amountCents: csgBase.baseCents }), 'l’assiette des cotisations d’un non salarié (CSS, art. L131-6)').baseCents
  const self = { asOf, baseCents: base, ceilingCents: pass }
  const lines: ContributionLine[] = []
  const add = (id: string, label: string, baseCents: number, cents: number) => lines.push({ id, label, baseCents, cents })

  const health = rule(selfEmployedHealthContribution(self), 'la cotisation maladie d’un non salarié (CSS, art. D621-1)')
  add('maladie', 'Maladie-maternité', health.baseKeptCents, health.contributionCents)
  const daily = rule(selfEmployedDailyAllowanceContribution({ ...self, category: 'craft_trade' }), 'la cotisation d’indemnités journalières (CSS, art. D621-3)')
  add('indemnites-journalieres', 'Indemnités journalières', daily.baseKeptCents, daily.contributionCents)
  const pension = rule(selfEmployedBasicPension({ ...self, hourlyMinimumWageCents: context.hourlyMinimumWageCents }), 'la retraite de base d’un non salarié (CSS, art. D633-2 et D633-3)')
  add('retraite-base', 'Retraite de base', pension.totalBaseCents, pension.contributionCents)
  const supplementary = rule(selfEmployedSupplementaryPension(self), 'la retraite complémentaire d’un non salarié (CSS, art. D635-7)')
  add('retraite-complementaire', 'Retraite complémentaire', supplementary.firstBracketCents + supplementary.secondBracketCents, supplementary.contributionCents)
  const disability = rule(selfEmployedDisabilityDeath(self), 'la cotisation invalidité-décès (CSS, art. D632-1 et D632-2)')
  add('invalidite-deces', 'Invalidité-décès', disability.baseKeptCents, disability.contributionCents)
  const family = rule(selfEmployedFamilyAllowance(self), 'la cotisation d’allocations familiales d’un non salarié (CSS, art. D613-1)')
  add('allocations-familiales', 'Allocations familiales', base, family.contributionCents)
  // CSG (CSS art. L136-8, I, 1°) and CRDS on the CSG base; the CSG deductible from the taxable income (CGI art. 154 quinquies, I).
  const csgRateBp = Math.round(rule(csgRate({ asOf, kind: 'activity' }), 'le taux de la CSG (CSS, art. L136-8)').rate * 10_000)
  const csg = rate(csgBase.baseCents, csgRateBp)
  const crds = rule(crdsContribution({ asOf, baseCents: csgBase.baseCents }), 'la CRDS').contributionCents
  const deductible = rule(deductibleCsg({ asOf, income: 'activity', baseCents: csgBase.baseCents }), 'la CSG déductible (CGI, art. 154 quinquies)').deductibleCents
  add('csg-crds', 'CSG et CRDS', csgBase.baseCents, csg + crds)
  add('formation', `Contribution à la formation professionnelle (${(context.tnsTrainingPassBp / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} % du plafond${TRAINING_KIND_LABELS[context.tnsTraining]})`, pass, context.tnsTrainingCents)

  return {
    incomeCents: income,
    abatementCents: csgBase.abatementCents,
    baseCents: base,
    lines,
    totalCents: lines.reduce((s, l) => s + l.cents, 0),
    nonDeductibleCents: csg + crds - deductible,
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
export function tnsPayForCost(costCents: number, context: ContributionContext = DEFAULT_CONTEXT()): TnsPay {
  const cost = Math.max(costCents, 0)
  const contributions = tnsContributions(cost, context)
  const net = cost - contributions.totalCents
  return { costCents: cost, contributions, netCents: net, taxableCents: Math.max(net + contributions.nonDeductibleCents, 0) }
}
