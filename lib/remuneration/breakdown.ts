/**
 * The comparison table of the scenarios, one row per figure, in the order
 * the page, the PDF and the CSV show it (docs/remuneration-dividendes.md).
 * Pure: built from the simulation, so every output shows the same figures.
 */

import * as Cgi_158 from '@kledg/law/Cgi_158'
import * as Cgi_200_a from '@kledg/law/Cgi_200_a'
import { date, money, percentOf } from '@kledg/law/valeurs'
import { heldScope } from '@/lib/law/held'
import { selfEmployedDividendThresholdPercent } from './dividend-share'
import { householdOf, taxDay } from './income-tax'
import { dividendLevies, RULES_YEAR } from './rules'
import type { RemunerationInputs } from './schemas'
import type { ScenarioId, ScenarioResult, Simulation } from './simulate'

export const SCENARIO_ORDER: readonly ScenarioId[] = ['allPay', 'allDividends', 'mix', 'optimum']

export interface BreakdownRow {
  id: string
  label: string
  /** Rows of a total or the headline figure. */
  strong?: boolean
  /** Section heading of the row. */
  section: 'company' | 'pay' | 'dividends' | 'tax' | 'result'
  values: Record<ScenarioId, number>
}

const row = (id: string, label: string, section: BreakdownRow['section'], value: (s: ScenarioResult) => number, strong = false) => ({ id, label, section, value, strong })

const ROWS = [
  row('result', 'Résultat avant rémunération', 'company', (s) => s.company.resultBeforePayCents),
  row('cost', 'Coût de la rémunération pour la société', 'company', (s) => s.company.remunerationCostCents),
  row('profit', 'Bénéfice avant impôt', 'company', (s) => s.company.profitBeforeTaxCents),
  row('is', 'Impôt sur les sociétés', 'company', (s) => s.company.corporateTaxCents),
  row('reserve', 'Réserve légale', 'company', (s) => s.company.legalReserveCents),
  row('dividends', 'Dividendes distribués (tous les associés)', 'company', (s) => s.company.dividendsCents),
  row('retained', 'Reste dans la société', 'company', (s) => s.company.retainedCents),
  row('gross', 'Rémunération brute', 'pay', (s) => s.pay.grossCents ?? s.company.remunerationCostCents),
  row('employer', 'Cotisations payées par la société', 'pay', (s) => s.pay.employerContributionsCents),
  row('employee', 'Cotisations retenues sur la paie', 'pay', (s) => s.pay.employeeContributionsCents),
  row('net-pay', 'Rémunération nette', 'pay', (s) => s.pay.netCents),
  row('received', 'Dividendes reçus', 'dividends', (s) => s.dividends.receivedCents),
  row('family-received', 'Dividendes du conjoint et des enfants mineurs', 'dividends', (s) => s.dividends.familyReceivedCents),
  row('levies', 'Prélèvements sociaux', 'dividends', (s) => s.dividends.socialLeviesCents + s.dividends.familySocialLeviesCents),
  row('tns-dividends', 'Cotisations sur la part des dividendes au-delà du seuil', 'dividends', (s) => s.dividends.tnsContributionsCents),
  row('ir', 'Impôt sur le revenu dû à ces revenus', 'tax', (s) => s.person.incomeTaxCents),
  row('withholding-182a', 'Dont retenue à la source sur la rémunération (CGI, art. 182 A), payée par la société', 'tax', (s) => s.incomeTax.nonResident?.withholdingCents ?? 0),
  row('net', 'Net pour vous, après impôt', 'result', (s) => s.person.netIncomeCents, true),
  row('total-levies', 'Total des impôts et cotisations', 'result', (s) => s.leviesCents, true),
]

/** Rows shown only when a scenario has a figure for them. */
const OPTIONAL_ROWS = new Set(['family-received', 'withholding-182a'])

/** The largest dividends one scenario of the simulation gives the director: the base the rates of the labels are read on. */
export function simulatedDividendsCents(simulation: Simulation): number {
  return Math.max(...SCENARIO_ORDER.map((id) => simulation.scenarios[id].dividends.receivedCents))
}

export function breakdownRows(simulation: Simulation): BreakdownRow[] {
  // TNS with a spouse, PACS partner or minor children holding shares: their dividends are in the household's net.
  const family = SCENARIO_ORDER.some((id) => simulation.scenarios[id].dividends.familyReceivedCents > 0)
  const year = simulation.inputs.ceilingYear ?? RULES_YEAR
  const asOf = `${year}-12-31`
  // The rates of the year on the dividends of the simulation (CSG, CRDS, prélèvement de solidarité of CGI art. 235 ter)
  const levies = `Prélèvements sociaux (${percentText(dividendLevies(year, simulatedDividendsCents(simulation)).totalBp)})`
  const tnsDividends = `Cotisations sur la part des dividendes au-delà de ${percentText(selfEmployedDividendThresholdPercent(asOf) * 100)}`
  return ROWS.filter((r) => !OPTIONAL_ROWS.has(r.id) || SCENARIO_ORDER.some((id) => r.value(simulation.scenarios[id]) !== 0)).map((r) => ({
    id: r.id,
    label: r.id === 'net' && family ? 'Net pour votre foyer, après impôt' : r.id === 'levies' ? levies : r.id === 'tns-dividends' ? tnsDividends : r.label,
    section: r.section,
    strong: r.strong || undefined,
    values: Object.fromEntries(SCENARIO_ORDER.map((id) => [id, r.value(simulation.scenarios[id])])) as Record<ScenarioId, number>,
  }))
}

/** A rate in basis points in French: "31,4 %". */
const percentText = (bp: number) => `${(bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}\u00a0%`

/**
 * The two ways to tax `dividendsCents` received in `year` (the dividends of the simulation), with the rates of
 * @kledg/law: the PFU (CGI art. 200 A plus the prélèvements sociaux, prélèvement de solidarité of CGI art. 235 ter
 * included) and the scale after the abatement of CGI art. 158, 3, 2°.
 */
export function taxationLabels(year: number, dividendsCents = 0): { pfu: string; bareme: string } {
  const asOf = `${year}-12-31`
  const day = date(asOf)
  const flatBp = Math.round(heldScope(Cgi_200_a, 'le prélèvement forfaitaire unique (CGI, art. 200 A)', asOf, () => percentOf(Cgi_200_a.impositionForfaitaire({ dateAppreciationIn: day, revenusBrutsIn: money(0) }).taux)) * 100)
  const abatementPercent = heldScope(Cgi_158, 'l’abattement sur les dividendes (CGI, art. 158, 3, 2°)', asOf, () => percentOf(Cgi_158.abattementDividendes({ dateAppreciationIn: day, dividendesIn: money(0) }).tauxAbattement))
  return {
    pfu: `Prélèvement forfaitaire unique (${percentText(flatBp + dividendLevies(year, dividendsCents).totalBp)})`,
    bareme: `Barème progressif après abattement de ${percentText(abatementPercent * 100)}`,
  }
}

/** The household of a simulation in French, with its parts of quotient familial (CGI art. 194, @kledg/law): "Marié ou pacsé, 2 enfants : 3 parts". */
export function householdText(inputs: RemunerationInputs): string {
  const h = householdOf(inputs, taxDay(inputs.ceilingYear ?? RULES_YEAR))
  const situation = { single: 'Personne seule', married: 'Marié ou pacsé', widowed: 'Veuf' }[h.situation]
  const children = h.mainChildren + h.alternatingChildren
  const childText = children === 0 ? 'sans enfant à charge' : `${children}\u00a0enfant${children > 1 ? 's' : ''}${h.alternatingChildren > 0 ? ` dont ${h.alternatingChildren} en résidence alternée` : ''}`
  return `${situation}, ${childText}\u00a0: ${h.parts.toLocaleString('fr-FR')}\u00a0part${h.parts >= 2 ? 's' : ''}`
}

export const STATUS_LABELS = { assimile: 'Assimilé salarié', tns: 'Travailleur non salarié (gérant majoritaire)' } as const

/** The warning every output carries: a simulation, not advice. */
export const DISCLAIMER =
  'Simulation indicative, pas un conseil : taux et barèmes connus au 5 octobre 2026, cotisations approchées, situation du foyer simplifiée. Faites valider votre choix par votre expert-comptable avant de décider.'
