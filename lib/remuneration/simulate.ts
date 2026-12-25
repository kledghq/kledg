/**
 * "Rémunération et dividendes": what the director-shareholder of a company
 * at the IS keeps from the year's result, paid as remuneration, as
 * dividends, or a mix (docs/remuneration-dividendes.md). An indicative
 * simulation on plain values, never advice. Pure: the page, the simple
 * home card, the routes, the exports and the MCP tool all call this
 * function, so they show the same figures.
 *
 * For a budget R (the result before the director's pay and before the IS)
 * and a part C of it spent on the remuneration (pay and contributions):
 * 1. the pay and its contributions (social-contributions.ts): assimilé
 *    salarié or travailleur non salarié;
 * 2. the company's profit R - C, its IS at 15 % up to the ceiling when
 *    eligible and 25 % above (CGI art. 219, I; lib/corporate-tax/rules.ts);
 * 3. the legal reserve on the profit after tax (C. com. L232-10;
 *    lib/accounting/result-allocation/compute.ts), the distributable profit
 *    of the year (L232-11, here without the report à nouveau of earlier
 *    years) and the share distributed;
 * 4. the director's dividends (his share of the capital) and, for a TNS,
 *    those of the spouse or PACS partner and the minor children (their
 *    share, familyShareBp), their prélèvements sociaux (CSG, CRDS and
 *    prélèvement de solidarité of the year), or the
 *    social contributions on the part of these dividends above 10 % of the
 *    capital and premiums they hold and of their current accounts, owed by
 *    the director (CSS art. L136-3, II, 2°);
 * 5. the household's income tax with and without this pay and these
 *    dividends (the director's and the family's, taxed in the same
 *    household; income-tax.ts): the difference is due to them; dividends at
 *    the PFU of 12,8 % or at the scale after the 40 % abatement (CGI art.
 *    158, 3, 2°) with the 6,8 % CSG deductible, the better of the two when
 *    asked; the contribution exceptionnelle sur les hauts revenus (CGI art.
 *    223 sexies) on the revenu fiscal de référence, with the smoothing of II
 *    when the two previous years are given; and the contribution
 *    différentielle sur les hauts revenus (CGI art. 224) from the incomes of
 *    2025. The revenu fiscal de référence is that of CGI art. 1417, IV, 1°,
 *    for the parts the simulator holds: the net taxable income (the scale),
 *    plus the dividends at the PFU, plus the 40 % abatement (a bis), plus the
 *    other amounts of a to e entered as one figure.
 * The optimiser searches the part C that gives the household the highest
 * net income, from 0 to R, on a grid refined around the best point.
 */

import * as Ccom_l232_11 from '@kledg/law/Ccom_l232_11'
import * as Cgi_158 from '@kledg/law/Cgi_158'
import * as Cgi_200_a from '@kledg/law/Cgi_200_a'
import * as Cgi_223_sexies from '@kledg/law/Cgi_223_sexies'
import * as Cgi_224 from '@kledg/law/Cgi_224'
import { cents, date, integer, money, percentOf, UNIT } from '@kledg/law/valeurs'
import * as Cgi_154_quinquies from '@kledg/law/Cgi_154_quinquies'
import { heldScope } from '@/lib/law/held'
import { selfEmployedDividendShare, selfEmployedDividendThresholdPercent } from './dividend-share'
import { formatEuros, formatPercent } from '@/lib/utils/law-format'
import { held, taxAtRates } from '@/lib/corporate-tax/rules'
import { legalReserveFor } from '@/lib/accounting/result-allocation/compute'
import { differentialContribution, highIncomeContribution, householdOf, incomeTax, mulDiv, nonResidentIncomeTax, nonResidentPayWithholding, salaryAfterDeduction, scaleIncomeYear, taxDay, type Household, type IncomeTaxResult, type NonResidentTaxResult } from './income-tax'
import { contributionContext, dividendSocialLeviesOn, RULES_YEAR, type ContributionContext } from './rules'
import { employeePayForCost, tnsContributions, tnsPayForCost, type ContributionLine } from './social-contributions'
import type { DividendTaxation, RemunerationInputs } from './schemas'

export type ScenarioId = 'allPay' | 'allDividends' | 'mix' | 'optimum'

const SCENARIO_LABELS: Record<ScenarioId, string> = {
  allPay: 'Tout en rémunération',
  allDividends: 'Tout en dividendes',
  mix: 'Mixte',
  optimum: 'Optimum calculé',
}

export interface ScenarioResult {
  id: ScenarioId
  label: string
  /** Part of the budget spent on the remuneration, in basis points. */
  remunerationShareBp: number
  company: {
    resultBeforePayCents: number
    remunerationCostCents: number
    profitBeforeTaxCents: number
    corporateTaxCents: number
    profitAfterTaxCents: number
    legalReserveCents: number
    distributableCents: number
    dividendsCents: number
    /** What stays in the company: legal reserve and profit not distributed. */
    retainedCents: number
  }
  pay: {
    grossCents: number | null
    /** Contributions paid by the company (employer part, or all the TNS contributions). */
    employerContributionsCents: number
    /** Contributions withheld from the pay (employee part); 0 for a TNS. */
    employeeContributionsCents: number
    netCents: number
    taxableCents: number
    lines: Array<ContributionLine & { side: 'employer' | 'employee' | 'tns' }>
  }
  dividends: {
    receivedCents: number
    /** TNS: 10 % of the capital and premiums held by the director, the spouse or PACS partner and the minor children and of their current accounts (CSS art. L136-3, II, 2°); null for an assimilé salarié. */
    thresholdCents: number | null
    /** TNS: part of the director's own dividends above the threshold, subject to the TNS contributions instead of the prélèvements sociaux. */
    activityPartCents: number
    /** TNS: part of the dividends of the director, the spouse or PACS partner and the minor children above the threshold: the base of the contributions on dividends, owed by the director. */
    householdActivityPartCents: number
    socialLeviesCents: number
    /** TNS: dividends of the spouse or PACS partner and the minor children (their share of the capital), in the household's income. */
    familyReceivedCents: number
    /** Prélèvements sociaux on the family's dividends under the threshold. */
    familySocialLeviesCents: number
    tnsContributionsCents: number
    taxation: 'pfu' | 'bareme'
    /** IR part of the PFU (12,8 %); 0 with the scale (the dividends are in the scale). */
    pfuCents: number
  }
  incomeTax: {
    householdWithoutCents: number
    householdWithCents: number
    /** Income tax due to this pay and these dividends (scale difference plus PFU plus the contribution on high incomes). */
    directorCents: number
    /** Part of it that is the contribution exceptionnelle sur les hauts revenus due to these incomes (CGI art. 223 sexies). */
    highIncomeContributionCents: number
    /** The smoothing of an exceptional income (CGI art. 223 sexies, II, 1) applies with these incomes. */
    highIncomeSmoothed: boolean
    /** Part of it that is the contribution différentielle sur les hauts revenus due to these incomes (CGI art. 224). */
    differentialContributionCents: number
    /** Revenu fiscal de référence of the household with these incomes (CGI art. 1417, IV, 1°, for the parts held). */
    referenceIncomeCents: number
    marginalRateBp: number
    /** The other way to tax the dividends, for comparison. */
    other: { taxation: 'pfu' | 'bareme'; directorCents: number } | null
    /** A director domiciled abroad (inputs.nonResident): the withholding of CGI art. 182 A on the pay and the minimum tax of art. 197 A of the household's income with these incomes; null otherwise. */
    nonResident: NonResidentTaxResult | null
  }
  person: {
    netIncomeCents: number
    socialCents: number
    incomeTaxCents: number
  }
  /** IS, social contributions (company and director) and income tax of the scenario. */
  leviesCents: number
}

export interface CurvePoint {
  remunerationShareBp: number
  remunerationCostCents: number
  netIncomeCents: number
}

export interface Simulation {
  inputs: RemunerationInputs
  scenarios: Record<ScenarioId, ScenarioResult>
  curve: CurvePoint[]
  notes: string[]
}

interface HighIncomeLevies {
  referenceIncomeCents: number
  highIncomeCents: number
  smoothed: boolean
  differentialCents: number
}

/**
 * The contributions on high incomes of a household from its income tax by the scale, its dividends at the
 * PFU (and the PFU on them) and the 40 % abatement of its dividends at the scale.
 * - Revenu fiscal de référence (CGI art. 1417, IV, 1°): the net taxable income (rounded to the euro as the
 *   scale is applied), plus the dividends at the PFU, plus the abatement (a bis), plus the other amounts entered.
 * - CGI art. 223 sexies on it, smoothed (II, 1) when the two previous years are given.
 * - CGI art. 224 from the incomes of 2025 (the year of the ceiling, the year the fiscal year ends): its
 *   revenu de référence is the revenu fiscal de référence less the abatement (II, 1°); @kledg/law takes the
 *   contribution of 223 sexies without the smoothing and, as the version of the year says, less its part of
 *   the abatement.
 */
function highIncomeLevies(inputs: RemunerationInputs, tax: TaxSetting, scale: IncomeTaxResult, flatDividendsCents: number, flatTaxCents: number, abatementCents: number): HighIncomeLevies {
  const joint = tax.household.joint
  const reference = scale.taxableIncomeCents + flatDividendsCents + abatementCents + (inputs.otherReferenceIncomeCents ?? 0)
  const high = highIncomeContribution(reference, joint, tax.asOf, inputs.highIncomeSmoothing)
  const differentialCents = differentialContribution({
    incomeYear: tax.incomeYear,
    referenceIncomeCents: reference,
    excludedCents: abatementCents,
    joint,
    incomeTaxCents: scale.taxCents + flatTaxCents,
    dependents: tax.household.dependents,
  })
  return { referenceIncomeCents: reference, highIncomeCents: high.contributionCents, smoothed: high.smoothed, differentialCents }
}

/** The year of the incomes, the day their tax is computed (taxDay) and the household, for the income tax of a simulation. */
interface TaxSetting {
  incomeYear: number
  asOf: string
  /** The last day of the year of the incomes: the dividends are read as received that year (CGI art. 158 and 200 A, 154 quinquies). */
  incomeAsOf: string
  household: Household
}

const taxSettings = new WeakMap<RemunerationInputs, TaxSetting>()

function taxSetting(inputs: RemunerationInputs): TaxSetting {
  const known = taxSettings.get(inputs)
  if (known) return known
  const incomeYear = inputs.ceilingYear ?? RULES_YEAR
  const asOf = taxDay(incomeYear)
  const setting = { incomeYear, asOf, incomeAsOf: `${incomeYear}-12-31`, household: householdOf(inputs, asOf) }
  taxSettings.set(inputs, setting)
  return setting
}

/**
 * Income tax of the household for a given remuneration and dividends, the
 * dividends at the PFU or at the scale, and its contributions on high
 * incomes.
 */
function householdTax(inputs: RemunerationInputs, tax: TaxSetting, payTaxableCents: number, dividendCents: number, leviedCents: number, taxation: 'pfu' | 'bareme') {
  const pay = salaryAfterDeduction(payTaxableCents, tax.asOf)
  if (taxation === 'pfu') {
    const scale = scaleTaxOf(inputs, tax, inputs.otherIncomeCents + pay, pay)
    const pfuCents = heldScope(Cgi_200_a, 'le prélèvement forfaitaire unique (CGI, art. 200 A)', tax.incomeAsOf, () => cents(Cgi_200_a.impositionForfaitaire({ dateAppreciationIn: date(tax.incomeAsOf), revenusBrutsIn: money(dividendCents, 'grossCents') }).impot))
    return { scaleCents: scale.taxCents, pfuCents, marginalRateBp: scale.marginalRateBp, nonResident: scale.nonResident, ...highIncomeLevies(inputs, tax, scale, dividendCents, pfuCents, 0) }
  }
  const abatement = heldScope(Cgi_158, 'l’abattement sur les dividendes (CGI, art. 158, 3, 2°)', tax.incomeAsOf, () => cents(Cgi_158.abattementDividendes({ dateAppreciationIn: date(tax.incomeAsOf), dividendesIn: money(dividendCents, 'dividendsCents') }).abattement))
  const dividends = dividendCents - abatement
  const csgDeductible = heldScope(Cgi_154_quinquies, 'la CSG déductible (CGI, art. 154 quinquies, II)', tax.incomeAsOf, () => cents(Cgi_154_quinquies.csgDeductibleParRevenu({ dateAppreciationIn: date(tax.incomeAsOf), revenuIn: Cgi_154_quinquies.RevenuSoumisACsg.PatrimoineAuBareme(UNIT), assietteIn: money(leviedCents, 'leviedCents') }).montantDeductible))
  const scale = scaleTaxOf(inputs, tax, Math.max(inputs.otherIncomeCents + pay + dividends - csgDeductible, 0), pay)
  return { scaleCents: scale.taxCents, pfuCents: 0, marginalRateBp: scale.marginalRateBp, nonResident: scale.nonResident, ...highIncomeLevies(inputs, tax, scale, 0, 0, abatement) }
}

/**
 * The household's tax by the scale on `incomeCents`; for a director not domiciled in France (inputs.nonResident) the
 * higher of it and the minimum tax of CGI art. 197 A, with the withholding of art. 182 A on the pay after deduction
 * `payCents` set off (nonResidentIncomeTax, nonResidentPayWithholding of income-tax.ts).
 */
function scaleTaxOf(inputs: RemunerationInputs, tax: TaxSetting, incomeCents: number, payCents: number): IncomeTaxResult & { nonResident: NonResidentTaxResult | null } {
  const scale = incomeTax(incomeCents, tax.household, tax.asOf)
  if (!inputs.nonResident) return { ...scale, nonResident: null }
  const nonResident = nonResidentIncomeTax(scale, nonResidentPayWithholding(payCents, tax.incomeYear), tax.asOf)
  return { ...scale, taxCents: nonResident.taxCents, nonResident }
}

/** One scenario: `costCents` of the budget spent on the remuneration. */
/**
 * Prélèvements sociaux on `baseCents` of dividends received in the year of `context` (CSS art. L136-7): CSG and
 * CRDS at the rates of the year, and the prélèvement de solidarité of @kledg/law on this base (CGI art. 235 ter).
 */
function dividendSocialLevies(baseCents: number, context: ContributionContext): number {
  if (baseCents <= 0) return 0
  return dividendSocialLeviesOn(context.asOf, baseCents).totalCents
}

export function simulateScenario(inputs: RemunerationInputs, costCents: number, id: ScenarioId = 'mix'): ScenarioResult {
  const budget = inputs.resultBeforePayCents
  const cost = Math.min(Math.max(costCents, 0), Math.max(budget, 0))

  // 1. Pay
  const tns = inputs.status === 'tns'
  const context = contributionContext(inputs)
  const employee = tns ? null : employeePayForCost(cost, context)
  const tnsPay = tns ? tnsPayForCost(cost, context) : null
  const pay: ScenarioResult['pay'] = employee
    ? {
        grossCents: employee.grossCents,
        employerContributionsCents: employee.employerCents,
        employeeContributionsCents: employee.employeeCents,
        netCents: employee.netCents,
        taxableCents: employee.grossCents > 0 ? employee.taxableCents : 0,
        lines: [...employee.employer.map((l) => ({ ...l, side: 'employer' as const })), ...employee.employee.map((l) => ({ ...l, side: 'employee' as const }))],
      }
    : {
        grossCents: null,
        employerContributionsCents: (tnsPay as NonNullable<typeof tnsPay>).contributions.totalCents,
        employeeContributionsCents: 0,
        netCents: (tnsPay as NonNullable<typeof tnsPay>).netCents,
        taxableCents: (tnsPay as NonNullable<typeof tnsPay>).taxableCents,
        lines: (tnsPay as NonNullable<typeof tnsPay>).contributions.lines.map((l) => ({ ...l, side: 'tns' as const })),
      }
  // The company spends the budget part; a TNS whose minimum contributions exceed it pays the rest himself.
  const remunerationCost = cost

  // 2. Company and IS
  const profitBeforeTax = budget - remunerationCost
  // The rates of art. 219, I of the year the fiscal year ends (@kledg/law)
  const corporateTax = taxAtRates(`${context.year}-12-31`, profitBeforeTax, inputs.reducedRate, inputs.reducedRateCeilingCents).taxCents
  const profitAfterTax = profitBeforeTax - corporateTax

  // 3. Legal reserve and dividends
  const legalReserve =
    inputs.legalReserveRequired && profitAfterTax > 0
      ? legalReserveFor(
          { resultCents: profitAfterTax, legalReserveCents: inputs.legalReserveCents, capitalCents: inputs.capitalCents, retainedEarningsCents: 0, priorLossesCents: inputs.priorLossesCents },
          // Decided at the latest six months after the closing of the year simulated (calendar year assumed)
          `${context.year + 1}-06-30`,
        )
      : 0
  // Bénéfice distribuable of the year (C. com. art. L232-11), without the report à nouveau of earlier years.
  const decisionDay = `${context.year + 1}-06-30`
  const distributable = Math.max(
    cents(heldScope(Ccom_l232_11, 'le bénéfice distribuable (C. com., art. L232-11)', decisionDay, () => Ccom_l232_11.beneficeDistribuable({ dateAppreciationIn: date(decisionDay), beneficeIn: money(profitAfterTax), pertesAnterieuresIn: money(inputs.priorLossesCents), dotationsAuxReservesIn: money(legalReserve), reportBeneficiaireIn: money(0) })).beneficeDistribuable),
    0,
  )
  const dividends = Math.floor((distributable * inputs.distributionBp) / 10_000)
  const received = Math.floor((dividends * inputs.shareBp) / 10_000)

  // 4. Social levies on the dividends
  let threshold: number | null = null
  let activityPart = 0
  let householdActivityPart = 0
  let familyReceived = 0
  let tnsOnDividends = 0
  if (tns) {
    // CSS art. L136-3, II, 2°: the dividends "perçus par les travailleurs indépendants, leurs conjoints ou les
    // partenaires auxquels ils sont liés par un pacte civil de solidarité ou leurs enfants mineurs non émancipés",
    // above 10 % of the capital, premiums included, "détenu [...] par ces mêmes personnes" and of the sums on
    // their current accounts. The director owes the contributions on the whole part above the threshold; his own
    // dividends bear the prélèvements sociaux for their share of the part under it.
    const householdShareBp = Math.min(inputs.shareBp + (inputs.familyShareBp ?? 0), 10_000)
    const householdReceived = Math.max(Math.floor((dividends * householdShareBp) / 10_000), received)
    const capitalHeld = mulDiv(inputs.capitalCents, householdShareBp, 10_000)
    const share = selfEmployedDividendShare({ asOf: context.asOf, dividendsCents: householdReceived, capitalAndPremiumsCents: capitalHeld + inputs.premiumsCents, currentAccountsCents: inputs.currentAccountCents })
    threshold = share.thresholdCents
    // The family's dividends: their share of the distribution, in the household's income (CGI art. 6, 1 and 3).
    familyReceived = householdReceived - received
    householdActivityPart = share.subjectCents
    activityPart = householdReceived > 0 ? mulDiv(householdActivityPart, received, householdReceived) : 0
    if (householdActivityPart > 0) tnsOnDividends = tnsContributions(cost + householdActivityPart, context).totalCents - tnsContributions(cost, context).totalCents
  }
  const levied = received - activityPart
  // CSG, CRDS and prélèvement de solidarité of the year, on these dividends.
  const socialLevies = dividendSocialLevies(levied, context)
  const familyLevied = familyReceived - (householdActivityPart - activityPart)
  const familySocialLevies = dividendSocialLevies(familyLevied, context)

  // 5. Income tax
  const tax = taxSetting(inputs)
  const before = scaleTaxOf(inputs, tax, inputs.otherIncomeCents, 0)
  const leviesBefore = highIncomeLevies(inputs, tax, before, 0, 0, 0)
  const without = before.taxCents + leviesBefore.highIncomeCents + leviesBefore.differentialCents
  const options = (['pfu', 'bareme'] as const).map((taxation) => {
    const t = householdTax(inputs, tax, pay.taxableCents, received + familyReceived, levied + familyLevied, taxation)
    return { taxation, withCents: t.scaleCents + t.pfuCents + t.highIncomeCents + t.differentialCents, ...t }
  })
  const choice: DividendTaxation = inputs.dividendTaxation
  const chosen =
    choice === 'best' ? (options[1].withCents < options[0].withCents ? options[1] : options[0]) : options.find((o) => o.taxation === choice) ?? options[0]
  const other = received + familyReceived > 0 ? options.find((o) => o.taxation !== chosen.taxation) ?? null : null
  const directorTax = chosen.withCents - without

  const social = pay.employerContributionsCents + pay.employeeContributionsCents + socialLevies + familySocialLevies + tnsOnDividends
  const net = pay.netCents + received + familyReceived - socialLevies - familySocialLevies - tnsOnDividends - directorTax
  return {
    id,
    label: SCENARIO_LABELS[id],
    remunerationShareBp: budget > 0 ? mulDiv(cost, 10_000, budget) : 0,
    company: {
      resultBeforePayCents: budget,
      remunerationCostCents: remunerationCost,
      profitBeforeTaxCents: profitBeforeTax,
      corporateTaxCents: corporateTax,
      profitAfterTaxCents: profitAfterTax,
      legalReserveCents: legalReserve,
      distributableCents: distributable,
      dividendsCents: dividends,
      retainedCents: profitAfterTax - dividends,
    },
    pay,
    dividends: {
      receivedCents: received,
      thresholdCents: threshold,
      activityPartCents: activityPart,
      householdActivityPartCents: householdActivityPart,
      socialLeviesCents: socialLevies,
      familyReceivedCents: familyReceived,
      familySocialLeviesCents: familySocialLevies,
      tnsContributionsCents: tnsOnDividends,
      taxation: chosen.taxation,
      pfuCents: chosen.pfuCents,
    },
    incomeTax: {
      householdWithoutCents: without,
      householdWithCents: chosen.withCents,
      directorCents: directorTax,
      highIncomeContributionCents: chosen.highIncomeCents - leviesBefore.highIncomeCents,
      highIncomeSmoothed: chosen.smoothed,
      differentialContributionCents: chosen.differentialCents - leviesBefore.differentialCents,
      referenceIncomeCents: chosen.referenceIncomeCents,
      marginalRateBp: chosen.marginalRateBp,
      other: other ? { taxation: other.taxation, directorCents: other.withCents - without } : null,
      nonResident: chosen.nonResident,
    },
    person: { netIncomeCents: net, socialCents: social, incomeTaxCents: directorTax },
    leviesCents: corporateTax + social + directorTax,
  }
}

const GRID_STEPS = 100
const MIN_STEP_CENTS = 100

/**
 * The remuneration cost, from 0 to the budget, that gives the director the
 * highest net income: a grid over the whole range, then finer grids around
 * the best point until the step is one euro. Rounded to the euro. On equal
 * net income, the lower cost wins (more stays in the company).
 */
export function optimalCost(inputs: RemunerationInputs): number {
  const budget = Math.max(inputs.resultBeforePayCents, 0)
  if (budget === 0) return 0
  const net = (cost: number) => simulateScenario(inputs, cost).person.netIncomeCents
  let low = 0
  let high = budget
  let best = 0
  let bestNet = net(0)
  for (;;) {
    const step = Math.max(Math.floor((high - low) / GRID_STEPS), 1)
    for (let cost = low; cost <= high; cost += step) {
      const value = net(cost)
      if (value > bestNet) {
        best = cost
        bestNet = value
      }
    }
    const value = net(high)
    if (value > bestNet) {
      best = high
      bestNet = value
    }
    if (step <= MIN_STEP_CENTS) break
    low = Math.max(best - step, 0)
    high = Math.min(best + step, budget)
  }
  const rounded = Math.min(Math.round(best / 100) * 100, budget)
  return net(rounded) >= bestNet ? rounded : best
}

const CURVE_POINTS = 20

/** A rate in basis points, in French: 0,75 %. */
const percentFr = (bp: number) => `${(bp / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0%`

export function simulate(inputs: RemunerationInputs): Simulation {
  const budget = Math.max(inputs.resultBeforePayCents, 0)
  const scenarios: Record<ScenarioId, ScenarioResult> = {
    allPay: simulateScenario(inputs, budget, 'allPay'),
    allDividends: simulateScenario(inputs, 0, 'allDividends'),
    mix: simulateScenario(inputs, mulDiv(budget, inputs.mixBp, 10_000), 'mix'),
    optimum: simulateScenario(inputs, optimalCost(inputs), 'optimum'),
  }
  const curve: CurvePoint[] = []
  for (let i = 0; i <= CURVE_POINTS; i++) {
    const cost = mulDiv(budget, i, CURVE_POINTS)
    curve.push({ remunerationShareBp: (i * 10_000) / CURVE_POINTS, remunerationCostCents: cost, netIncomeCents: simulateScenario(inputs, cost).person.netIncomeCents })
  }
  return { inputs, scenarios, curve, notes: simulationNotes(inputs, scenarios) }
}

/** Plain French notes on what the figures of this simulation leave out. */
function simulationNotes(inputs: RemunerationInputs, scenarios: Record<ScenarioId, ScenarioResult>): string[] {
  const notes: string[] = []
  if (inputs.resultBeforePayCents <= 0) notes.push('Le résultat avant rémunération est nul ou négatif : il n’y a rien à verser, ni rémunération ni dividendes.')
  if (inputs.status === 'assimile' && scenarios.optimum.pay.grossCents !== null && scenarios.optimum.pay.grossCents === 0) {
    notes.push('Sans rémunération, un assimilé salarié ne valide pas de trimestres de retraite et n’a pas d’indemnités journalières : les dividendes ne donnent aucun droit social.')
  }
  const context = contributionContext(inputs)
  const tax = taxSetting(inputs)
  if (inputs.status === 'tns') {
    notes.push(`Gérant non salarié\u00a0: les cotisations minimales restent dues même sans rémunération, et la part des dividendes au-delà de ${formatPercent(selfEmployedDividendThresholdPercent(context.asOf))} du capital, des primes et du compte courant supporte les cotisations sociales (CSS, art. L136-3, II, 2°). Le capital, les primes, les comptes courants et les dividendes du conjoint, du partenaire de PACS et des enfants mineurs comptent avec ceux du gérant.`)
  }
  if (inputs.shareBp < 10_000) notes.push('Les dividendes versés aux autres associés sortent aussi de la société : l’optimum ne regarde que votre revenu.')
  if (Object.values(scenarios).some((s) => s.incomeTax.highIncomeContributionCents > 0)) {
    const scale = heldScope(Cgi_223_sexies, 'le barème de la contribution exceptionnelle sur les hauts revenus (CGI, art. 223 sexies)', tax.asOf, () => Cgi_223_sexies.contributionHautsRevenus({ dateAppreciationIn: date(tax.asOf), revenuFiscalDeReferenceIn: money(0), impositionCommuneIn: false, revenuAnneePrecedenteIn: money(0), revenuPenultiemeAnneeIn: money(0), passibleDeuxAnneesPrecedentesIn: false }))
    const above = `Au-delà de ${formatEuros(cents(scale.premierSeuilPersonneSeule))} de revenu fiscal de référence (${formatEuros(cents(scale.premierSeuilImpositionCommune))} pour un couple), la contribution exceptionnelle sur les hauts revenus de ${formatPercent(percentOf(scale.premierTaux))} puis ${formatPercent(percentOf(scale.secondTaux))} est ajoutée à l’impôt (CGI, art. 223 sexies)`
    notes.push(
      inputs.highIncomeSmoothing
        ? `${above}, avec le lissage d’un revenu exceptionnel quand ses conditions sont remplies (II, 1) d’après les revenus fiscaux de référence des deux années précédentes saisis.`
        : `${above}. Saisissez les revenus fiscaux de référence des deux années précédentes pour appliquer le lissage d’un revenu exceptionnel (II, 1).`,
    )
  }
  if (Object.values(scenarios).some((s) => s.incomeTax.differentialContributionCents !== 0)) {
    const incomeDay = `${tax.incomeYear}-12-31`
    const rules = heldScope(Cgi_224, 'la contribution différentielle sur les hauts revenus (CGI, art. 224)', incomeDay, () => Cgi_224.contributionDifferentielle({ dateAppreciationIn: date(incomeDay), revenuFiscalDeReferenceIn: money(100), elementsExclusIn: money(0), impositionCommuneIn: false, personnesAChargeIn: integer(0), impotSurLeRevenuIn: money(0), avantagesReintegresIn: money(0), impositionsRetrancheesIn: money(0), prelevementsLiberatoiresIn: money(0) }))
    const abatementPercent = heldScope(Cgi_158, 'l’abattement sur les dividendes (CGI, art. 158, 3, 2°)', tax.incomeAsOf, () => percentOf(Cgi_158.abattementDividendes({ dateAppreciationIn: date(tax.incomeAsOf), dividendesIn: money(0) }).tauxAbattement))
    notes.push(
      `La contribution différentielle sur les hauts revenus (CGI, art. 224) porte l’imposition du foyer à ${formatPercent(percentOf(rules.taux))} de son revenu de référence (revenu fiscal de référence sans l’abattement de ${formatPercent(abatementPercent)}), après ${formatEuros(cents(rules.majorationParPersonneACharge))} par personne à charge${inputs.dependents === undefined ? ' (les enfants à charge, sauf nombre saisi)' : ''} et ${formatEuros(cents(rules.majorationImpositionCommune))} pour un couple. Les revenus exceptionnels retenus pour le quart, les réductions et crédits d’impôt et l’acompte de décembre ne sont pas simulés.`,
    )
  }
  if (context.ceilingProvisional) notes.push(`Le plafond de la sécurité sociale de ${context.year} n’est pas encore publié\u00a0: le dernier connu est reporté.`)
  const scaleYear = scaleIncomeYear(tax.asOf)
  if (scaleYear !== null && scaleYear < tax.incomeYear) notes.push(`Le barème de l’impôt sur les revenus de ${tax.incomeYear} n’est pas encore publié\u00a0: celui des revenus de ${scaleYear} est appliqué.`)
  if (context.year !== RULES_YEAR) {
    notes.push(`Plafond de la sécurité sociale, SMIC, seuils d’effectif, taux des cotisations, prélèvements sur les dividendes et impôt sur le revenu de ${context.year}, l’année de l’exercice.`)
  }
  if (inputs.status === 'tns' && context.tnsRulesSubstituted) {
    notes.push(`Le simulateur ne calcule les cotisations d’un non salarié que selon l’assiette unique (périodes à partir du 1er\u00a0janvier 2025, CSS, art. L131-6 et L136-3)\u00a0: les règles de 2025 sont appliquées à ${context.year}, sur le plafond de ${context.year}.`)
  }
  if (inputs.nonResident) {
    const withheld = scenarios.mix.incomeTax.nonResident
    notes.push(
      `Dirigeant domicilié fiscalement hors de France : l’impôt sur le revenu de source française est au moins égal à l’impôt minimum de l’article 197 A du CGI (taux minimum sur le revenu net imposable, sauf taux moyen plus faible justifié sur le revenu mondial), et la rémunération supporte la retenue à la source de l’article 182 A, imputée sur cet impôt${withheld && withheld.withholdingCents > 0 ? ` (${formatEuros(withheld.withholdingCents)} sur la rémunération du scénario mixte)` : ''}. Une convention fiscale peut changer ces règles, et les dividendes sont comptés comme pour un résident (retenue de l’article 119 bis et prélèvements sociaux non simulés) : vérifiez-les avec un conseil.`,
    )
  }
  if (tax.household.fromSavedParts) {
    notes.push(`Scénario enregistré avec des parts seulement\u00a0: la situation du foyer en est déduite (${tax.household.joint ? 'couple marié ou pacsé' : 'personne seule'}, ${tax.household.mainChildren}\u00a0enfant${tax.household.mainChildren > 1 ? 's' : ''} à charge). Vérifiez-la.`)
  }
  if (inputs.status === 'assimile' && context.accidentRateDefault) {
    notes.push(`Aucun texte ne fixe le taux d’accidents du travail d’un employeur\u00a0: la CARSAT notifie un taux à chaque établissement. Kledg retient ${percentFr(context.accidentRateBp)} tant que le taux notifié n’est pas saisi, un choix de Kledg et non une valeur légale.`)
  }
  if (inputs.status === 'assimile' && context.headcount > 0 && context.previousHeadcountsAssumed) {
    notes.push('Un seuil d’effectif ne s’applique qu’atteint cinq années civiles consécutives (CSS, art. L130-1, II)\u00a0: sans les effectifs des années précédentes, la simulation suppose le même effectif ces cinq années.')
  }
  if (inputs.status === 'tns' && (inputs.familyShareBp ?? 0) > 0) {
    notes.push('Les dividendes de votre conjoint, de votre partenaire de PACS et de vos enfants mineurs (leur part du capital) sont ajoutés aux revenus du foyer et au net\u00a0: ne les saisissez pas aussi dans les autres revenus. Un conjoint imposé à part (déclaration séparée) n’est pas simulé.')
  }
  if (inputs.status === 'assimile' && context.payMonths !== 12) {
    notes.push(`Rémunération sur ${context.payMonths}\u00a0mois\u00a0: le plafond de la sécurité sociale est celui de ces mois (CSS, art. R242-2), soit ${(context.periodCeilingCents / 100).toLocaleString('fr-FR')}\u00a0€, la rémunération étant supposée répartie sur ces mois. Pour un exercice sur deux années civiles, chaque année est régularisée à part avec son propre plafond\u00a0: la simulation applique celui de ${context.year} à tous les mois.`)
  }
  if (inputs.dividendTaxation !== 'pfu') notes.push('L’option pour le barème est globale : elle vaut pour tous les revenus de capitaux mobiliers et plus-values du foyer de l’année (CGI, art. 200 A, 2).')
  return notes
}
