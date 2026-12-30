/**
 * TGAP and the taxes on waste that replace its waste components
 * (docs/taxes-diverses.md): for a calendar year, the components the company
 * carries on and the quantities it recorded (companies.tgapFacts), computed
 * by @kledg/law:
 *
 * - Cgi_299.redevable, Douanes_266_sexies.redevable: whether the company owes each component (C. douanes art.
 *   266 sexies until 30 March 2026, CGI art. 299 from 31 March 2026);
 * - tgap: the rate and the amount of each operation (C. douanes art. 266
 *   nonies, CGI art. 299 quater). An indexed rate the text does not give
 *   (rateGiven false) is shown as such; the user types the indexed rate he
 *   read and Kledg multiplies the quantity by it;
 * - wasteTax: the taxes on the storage and the thermal treatment of waste
 *   from 1 March 2026 (CIBS art. L433-45 to L433-90);
 * - tgapCalendar: where and by when the year is declared, by the VAT regime
 *   of the company (C. douanes art. 266 undecies, CGI art. 299 septies), and
 *   the instalments the text dates;
 * - tgapInstalmentOf: from 2020 the single instalment of the year, the amount
 *   of each component of the year before raised by the indexation rate the
 *   user types (décret n° 2020-442, art. 5 to 7), and its day; the
 *   reduction of a component the user declares (art. 6, III), checked
 *   against the amount of the year recorded, with the late interest
 *   (CGI art. 1727, Cgi_1727.interetDeRetard) and the surcharge (CGI
 *   art. 1731, Cgi_1731.majoration) on the gap when it is not admitted; no instalment on a
 *   cessation before its day (art. 5), the tax of the year then declared
 *   with the VAT return of the cessation (vatCessationLaw, CGI art. 287, 4) or,
 *   without VAT, within the days the decree gives;
 * - tgapOperationComponents: which component of the year before each
 *   operation counts in;
 * - wasteTaxCalendar: by when the taxes on waste of each period are declared
 *   with the common return of the taxes on goods and services (CIBS art.
 *   D161-27, A161-28).
 *
 * Nothing when the company records no activity. Pure: the page, the API, the
 * MCP tools and the deadline calendar share it.
 */

import { z } from 'zod'
import { tgapCalendarOf, tgapInstalmentOf, tgapLiabilityOf, tgapOf, tgapOperationComponentsOf, wasteTaxCalendarOf, wasteTaxOf, type CibsWasteRegime, type TgapComponent, type TgapReturn } from './tgap-law'
import { vatCessationLaw } from '@/lib/registration-duties/law'
import * as Cgi_1727 from '@kledg/law/Cgi_1727'
import * as Cgi_1731 from '@kledg/law/Cgi_1731'
import { UNIT, cents, date, money, percentOf, textInForce } from '@kledg/law/valeurs'
import { calendarDay, centsField } from '@/lib/api/zod-fields'
import { formatCentsFr } from '@/lib/utils/money'
import { addIsoDays } from '@/lib/utils/date'
import { TGAP_COMPONENTS, TGAP_OPERATIONS } from './tgap-kinds'
import type { TextSource } from '@/lib/law/text-source'
import { bpRound } from '@/lib/law/numbers'

export { TGAP_COMPONENTS, TGAP_OPERATIONS }

const MAX_QUANTITY = 1_000_000_000

export const TgapComponentFactSchema = z.object({
  component: z.enum(TGAP_COMPONENTS, { error: 'Composante invalide' }),
  /** Emissions: an installation emits above the thresholds of the decree. */
  aboveThresholds: z.boolean().optional(),
  /** Waste: the installation is used only for the operator's own waste. */
  ownWasteOnly: z.boolean().optional(),
})

const lineDay = calendarDay('Date du fait générateur invalide').optional()
const indexedRate = centsField({ min: 0, max: 100_000_000, negative: 'Le taux indexé ne peut pas être négatif' }).nullable().optional()

export const TgapLineSchema = z.object({
  id: z.string().trim().min(1).max(40),
  operation: z.enum(TGAP_OPERATIONS, { error: 'Opération invalide' }),
  /** Tonnes, or kilograms for metals, benzene and PAH (the unit tgap gives). */
  quantity: z.number({ error: 'Quantité invalide' }).min(0, 'Quantité invalide').max(MAX_QUANTITY, 'Quantité invalide'),
  /** Day of the taxable event (reception, emission, delivery); the last day of the year when left out. */
  on: lineDay,
  /** The indexed rate the user read, in cents per unit, when the text does not give it. */
  indexedRateCents: indexedRate,
})

export const WasteLineSchema = z.object({
  id: z.string().trim().min(1).max(40),
  kind: z.enum(['storage', 'thermal'], { error: 'Nature de l’opération invalide' }),
  tonnes: z.number({ error: 'Tonnage invalide' }).min(0, 'Tonnage invalide').max(MAX_QUANTITY, 'Tonnage invalide'),
  on: lineDay,
  transfer: z.boolean().optional(),
  hazardous: z.boolean().optional(),
  irregular: z.boolean().optional(),
  exempt: z.boolean().optional(),
  performancePercent: z.number().min(0).max(100).optional(),
  sortingResidue: z.boolean().optional(),
  /** The indexed rate per tonne (surcharge included) the user read, when the text does not give it. */
  indexedRateCents: indexedRate,
})

export const TgapReductionSchema = z.object({
  component: z.enum(TGAP_COMPONENTS, { error: 'Composante invalide' }),
  /** The value the company reduces the component to, in cents. */
  reducedToCents: centsField({ min: 0, negative: 'La valeur minorée ne peut pas être négative' }),
})

export const TgapYearFactsSchema = z.object({
  year: z.number({ error: 'Année invalide' }).int('Année invalide').min(2010, 'Année invalide').max(2100, 'Année invalide'),
  components: z.array(TgapComponentFactSchema).max(TGAP_COMPONENTS.length),
  lines: z.array(TgapLineSchema).max(200, '200 lignes au maximum'),
  waste: z.array(WasteLineSchema).max(200, '200 lignes au maximum'),
  /** The indexation rate of the instalment, in percent (rate of the 1 bis of C. douanes art. 266 nonies, then CGI art. 299 quater: the inflation, not in the text), as the user read it. */
  instalmentIndexationPercent: z.number({ error: 'Taux d’indexation invalide' }).min(-50, 'Taux d’indexation invalide').max(100, 'Taux d’indexation invalide').nullable().optional(),
  /** The components whose value in the instalment the company reduces (décret n° 2020-442, art. 6, III), to the amount it expects to owe. */
  instalmentReductions: z.array(TgapReductionSchema).max(TGAP_COMPONENTS.length).optional(),
  /** Day the company ceased the activity in the year (décret n° 2020-442, art. 5): before the day of the instalment, none is due and the tax of the year is declared at once. */
  cessationOn: calendarDay('Date de cessation invalide').nullable().optional(),
})
export type TgapYearFacts = z.infer<typeof TgapYearFactsSchema>
export type TgapLineFact = z.infer<typeof TgapLineSchema>
export type WasteLineFact = z.infer<typeof WasteLineSchema>

export const TgapFactsSchema = z.object({ years: z.array(TgapYearFactsSchema).max(30).optional() })

export const TgapQuerySchema = z.object({ year: z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2010, 'Année invalide').max(2100, 'Année invalide').optional() })

/** PUT /api/companies/[id]/other-taxes/tgap: the facts of one year replace those stored for it (empty lists: no activity). */
export const TgapBodySchema = TgapYearFactsSchema
export type TgapBody = z.infer<typeof TgapBodySchema>

/** The facts stored with a company, by year; none when the JSON is not valid. */
export function tgapFactsOf(json: unknown): TgapYearFacts[] {
  const parsed = TgapFactsSchema.safeParse(json)
  return parsed.success ? (parsed.data.years ?? []) : []
}

export type TgapVatRegime = 'normal' | 'simplified' | 'none'

/** The day a return Kledg dates itself is due (the VAT return the TGAP goes with); null when Kledg cannot date it. */
export type TgapReturnDue = (ret: TgapReturn, year: number) => { legalDate: string; estimated: boolean; note?: string } | null

/** The day of the VAT return filed in October of `year` (CA3 of September or of the third quarter), with which the instalment is paid at the normal regime. */
export type TgapInstalmentDue = (year: number) => { legalDate: string; estimated: boolean; note?: string } | null

/** How the company declares the taxes on goods and services (CIBS art. D161-27): its regime, the day of its CA3, the end of the exercice that holds a day. */
export interface WasteTaxRegime {
  regime: CibsWasteRegime
  filingDay?: number
  estimated?: boolean
  exerciceEndOf?: (day: string) => string | null
}

export interface TgapLineView extends TgapLineFact {
  on: string
  provided: boolean
  rateGiven: boolean
  rateCents: number
  unit: 'tonne' | 'kilogram'
  /** The amount: of the law when the rate is given, of the indexed rate typed otherwise; null when neither. */
  amountCents: number | null
  amountFrom: 'law' | 'indexed' | 'missing'
  /** quantity × the rate of the text (the base when indexed). */
  baseAmountCents: number
}

export interface WasteLineView extends WasteLineFact {
  on: string
  /** False when no tax on waste applies that day (before 1 March 2026). */
  provided: boolean
  taxed: boolean
  rateGiven: boolean
  rateCents: number
  surchargeCents: number
  amountCents: number | null
  amountFrom: 'law' | 'indexed' | 'missing'
}

export interface TgapComponentView {
  component: TgapComponent
  aboveThresholds?: boolean
  ownWasteOnly?: boolean
  /** Liable on 1 January or on 31 December of the year. */
  liable: boolean
  /** The component exists on 31 December of the year. */
  providedAtYearEnd: boolean
}

export interface TgapYear {
  year: number
  /** The company recorded an activity for the year. */
  active: boolean
  facts: TgapYearFacts
  components: TgapComponentView[]
  lines: TgapLineView[]
  waste: WasteLineView[]
  /** Sum of the amounts known. */
  totalCents: number
  /** Every line has an amount (of the law or of an indexed rate typed). */
  complete: boolean
  /** The annual minimum per waste installation (C. douanes art. 266 nonies); 0 when none. */
  minimumPerInstallationCents: number
  calendar: {
    return: TgapReturn
    returnLabel: string
    dueOn: string | null
    estimated: boolean
    dueNote?: string
    instalmentsDueOn: string[]
    maxInstalments: number
    instalmentsByRegulation: boolean
  } | null
  /** The single instalment of the year from 2020 (tgapInstalmentOf); null when the law gives none for the year. */
  instalment: TgapInstalmentView | null
  /** The cessation of the activity in the year and what it changes (décret n° 2020-442, art. 5); null when none is recorded. */
  cessation: TgapCessationView | null
  /** By when the taxes on waste of each period are declared and paid (wasteTaxCalendar), by kind and period. */
  wasteCalendar: WasteDeclarationView[]
  notices: string[]
  sources: TextSource[]
}

export interface TgapInstalmentView {
  /** The amount of each component of the year before, raised by the indexation rate; with a reduction, the value declared and its check. */
  lines: TgapInstalmentLineView[]
  /** Number of instalments: 1, or 0 on a cessation before its day. */
  count: number
  /** The instalment to pay, reductions applied. */
  amountCents: number
  /** The instalment without the reductions. */
  withoutReductionCents: number
  /** A component is reduced, and what it risks. */
  reduction: TgapReductionView | null
  /** The user typed the indexation rate; else the amount is the one of the year before, not indexed. */
  indexed: boolean
  /** An amount of the year before is missing (an indexed rate not typed). */
  partial: boolean
  dueOn: string
  estimated: boolean
  note?: string
}

export interface TgapInstalmentLineView {
  component: TgapComponent
  previousYearCents: number
  valueCents: number
  counted: boolean
  /** The value the company reduced the component to; null without reduction. */
  reducedToCents: number | null
  paidCents: number
  /** The amount of the component in the year as recorded, when every amount of the year is known; null otherwise. */
  finalCents: number | null
  /** The reduction is admitted (the final amount not above it by more than the decree allows); null without reduction or before the final amount is known. */
  reductionAdmitted: boolean | null
  /** Base of the late interest and the surcharge when the reduction is not admitted. */
  penaltyBaseCents: number
}

export interface TgapReductionView {
  /** The instalment without reduction less the one paid: the base of the penalties if no reduction is admitted. */
  gapCents: number
  /** The amounts of the year are known for every reduced component. */
  finalKnown: boolean
  /** Every reduction is admitted (null before the amounts of the year are known). */
  admitted: boolean | null
  /** The base the penalties apply to: the law's, once known, else the whole gap (the risk). */
  penaltyBaseCents: number
  /** The day the balance is paid, the penalties counted to it; null when Kledg cannot date the return. */
  balanceDueOn: string | null
  /** Late interest (CGI art. 1727) and surcharge (CGI art. 1731) on that base to that day; null when the law gives none. */
  interestCents: number | null
  monthlyInterestRateBp: number | null
  surchargeCents: number | null
  surchargeRatePercent: number | null
}

export interface TgapCessationView {
  on: string
  /** The cessation comes before the day of the instalment: no instalment, the tax of the year is established at once. */
  beforeInstalment: boolean
  /** How the tax of the year is then declared: with the VAT return of the cessation, or within `days` of it without VAT. */
  how: 'vat-cessation-return' | 'within-days' | null
  days: number | null
  /** The day the tax of the year is declared and paid; null when it is not changed or the law gives none. */
  dueOn: string | null
}

export interface WasteDeclarationView {
  kind: 'storage' | 'thermal'
  period: 'calendar_month' | 'calendar_quarter' | 'calendar_year' | 'exercice'
  periodEnd: string
  dueOn: string | null
  estimated: boolean
}

const RETURN_LABELS: Record<TgapReturn, (year: number) => string> = {
  'annual-tgap-return': () => 'Déclaration annuelle de TGAP',
  'vat-return-april': (y) => `Avec la déclaration de TVA déposée en avril ${y + 1}`,
  'vat-return-q1-or-april': (y) => `Avec la déclaration de TVA du premier trimestre ${y + 1} ou du mois d’avril ${y + 1}`,
  'vat-annual-return': () => 'Avec la déclaration annuelle de TVA (CA12) de l’exercice',
  'collection-office': () => 'Au service de recouvrement du siège',
}

const addSources = (into: TextSource[], list: TextSource[]) => {
  for (const s of list) if (!into.some((o) => o.url === s.url && o.label === s.label)) into.push(s)
}

/** The TGAP and the taxes on waste of `year` from the facts recorded; inactive (nothing computed) when none. */
export function tgapYear(input: {
  year: number
  facts: TgapYearFacts | null
  vatRegime: TgapVatRegime
  returnDue: TgapReturnDue
  /** The year before, whose amounts the instalment takes. */
  previous?: TgapYear | null
  instalmentDue?: TgapInstalmentDue
  wasteRegime?: WasteTaxRegime
}): TgapYear {
  const { year } = input
  const facts: TgapYearFacts = input.facts ?? { year, components: [], lines: [], waste: [] }
  const empty: TgapYear = { year, active: false, facts, components: [], lines: [], waste: [], totalCents: 0, complete: true, minimumPerInstallationCents: 0, calendar: null, instalment: null, cessation: null, wasteCalendar: [], notices: [], sources: [] }
  if (facts.components.length === 0 && facts.lines.length === 0 && facts.waste.length === 0) {
    // No activity recorded for the year: the instalment of the year is still due on the amounts of the year before, unless the activity ceased that year
    if (!input.previous?.active || input.previous.facts.cessationOn) return empty
    const cal = tgapCalendarOf({ asOf: `${year}-12-31`, vatRegime: input.vatRegime, waste: false })
    if (!cal || !cal.instalmentsByRegulation) return empty
    const sources: TextSource[] = []
    const settled = instalmentOf(year, facts, input.vatRegime, input.previous, null, input.instalmentDue, sources)
    if (!settled) return empty
    const { instalment, cessation } = settled
    if (cessation) {
      if (instalment.reduction) withPenalties(instalment, cessation.dueOn, sources)
      return { ...empty, instalment, cessation, sources, notices: cessationNotices(year, cessation) }
    }
    if (instalment.amountCents <= 0) return empty
    if (instalment.reduction) withPenalties(instalment, null, sources)
    return { ...empty, instalment, sources, notices: [`Aucune activité enregistrée pour ${year}\u00a0: l’acompte de ${year} reste dû sur les montants de ${year - 1}.`] }
  }
  const first = `${year}-01-01`
  const last = `${year}-12-31`
  const notices: string[] = []
  const sources: TextSource[] = []

  const components = facts.components.map((c): TgapComponentView => {
    const at = (asOf: string) => tgapLiabilityOf({ asOf, component: c.component, active: true, aboveThresholds: c.aboveThresholds, ownWasteOnly: c.ownWasteOnly })
    const start = at(first)
    const end = at(last)
    if (start) addSources(sources, start.sources)
    if (end) addSources(sources, end.sources)
    return { ...c, liable: (start?.liable ?? false) || (end?.liable ?? false), providedAtYearEnd: end?.componentProvided ?? false }
  })

  // The operations of the TGAP, by day of taxable event
  const lines: TgapLineView[] = []
  let minimumPerInstallationCents = 0
  let unprovided = false
  const byDay = new Map<string, TgapLineFact[]>()
  for (const l of facts.lines) byDay.set(l.on ?? last, [...(byDay.get(l.on ?? last) ?? []), l])
  const lineViews = new Map<string, TgapLineView>()
  for (const [on, group] of byDay) {
    const law = tgapOf({ asOf: on, components: group.map((l) => ({ operation: l.operation, quantity: l.quantity })) })
    if (!law) {
      notices.push(`Aucune règle de la TGAP n’est fournie par la loi pour le ${on.split('-').reverse().join('/')} : les lignes de ce jour ne sont pas calculées.`)
      for (const l of group) lineViews.set(l.id, { ...l, on, provided: false, rateGiven: false, rateCents: 0, unit: 'tonne', amountCents: null, amountFrom: 'missing', baseAmountCents: 0 })
      continue
    }
    addSources(sources, law.sources)
    minimumPerInstallationCents = Math.max(minimumPerInstallationCents, law.minimumPerInstallationCents)
    group.forEach((l, i) => {
      const r = law.lines[i]
      if (!r.provided) unprovided = true
      const indexed = !r.rateGiven && r.provided && l.indexedRateCents !== null && l.indexedRateCents !== undefined ? Math.round(l.quantity * l.indexedRateCents) : null
      const amountCents = r.amountCents ?? indexed
      lineViews.set(l.id, { ...l, on, provided: r.provided, rateGiven: r.rateGiven, rateCents: r.rateCents, unit: r.unit, amountCents, amountFrom: r.amountCents !== null ? 'law' : indexed !== null ? 'indexed' : 'missing', baseAmountCents: r.baseAmountCents })
    })
  }
  for (const l of facts.lines) lines.push(lineViews.get(l.id)!)
  if (unprovided) notices.push('Une opération n’a pas de taux de TGAP ce jour-là d’après la loi : une opération sur des déchets après la fin de la composante déchets relève des taxes sur les déchets, à enregistrer plus bas.')

  // The taxes on waste, by kind and day
  const waste: WasteLineView[] = []
  const wasteGroups = new Map<string, WasteLineFact[]>()
  for (const w of facts.waste) {
    const key = `${w.kind}|${w.on ?? last}`
    wasteGroups.set(key, [...(wasteGroups.get(key) ?? []), w])
  }
  const wasteViews = new Map<string, WasteLineView>()
  for (const [key, group] of wasteGroups) {
    const [kind, on] = key.split('|') as ['storage' | 'thermal', string]
    const law = wasteTaxOf({
      asOf: on,
      kind,
      operations: group.map((w) => ({ tonnes: w.tonnes, transfer: w.transfer, hazardous: w.hazardous, irregular: w.irregular, exempt: w.exempt, performancePercent: w.performancePercent, sortingResidue: w.sortingResidue })),
    })
    if (!law) {
      notices.push(`Aucune taxe sur les déchets n’est fournie par la loi pour le ${on.split('-').reverse().join('/')} : avant leur entrée en vigueur, ces opérations relèvent de la TGAP (composante déchets).`)
      for (const w of group) wasteViews.set(w.id, { ...w, on, provided: false, taxed: false, rateGiven: false, rateCents: 0, surchargeCents: 0, amountCents: null, amountFrom: 'missing' })
      continue
    }
    addSources(sources, law.sources)
    group.forEach((w, i) => {
      const r = law.lines[i]
      const indexed = r.taxed && !r.rateGiven && w.indexedRateCents !== null && w.indexedRateCents !== undefined ? Math.round(w.tonnes * w.indexedRateCents) : null
      const amountCents = r.taxed ? (r.amountCents ?? indexed) : 0
      wasteViews.set(w.id, { ...w, on, provided: true, taxed: r.taxed, rateGiven: r.rateGiven, rateCents: r.rateCents, surchargeCents: r.surchargeCents, amountCents, amountFrom: !r.taxed || r.amountCents !== null ? 'law' : indexed !== null ? 'indexed' : 'missing' })
    })
  }
  for (const w of facts.waste) waste.push(wasteViews.get(w.id)!)

  const amounts = [...lines.map((l) => l.amountCents), ...waste.map((w) => w.amountCents)]
  const totalCents = amounts.reduce<number>((s, a) => s + (a ?? 0), 0)
  const complete = amounts.every((a) => a !== null)
  if ([...lines, ...waste].some((l) => l.provided && !l.rateGiven && l.amountFrom === 'missing')) notices.push('Taux indexé non fourni par la loi pour une partie des lignes : saisissez le taux indexé de l’année publié par l’administration pour en calculer le montant.')
  if (minimumPerInstallationCents > 0 && components.some((c) => c.component === 'waste-reception' && c.liable)) notices.push(`Minimum annuel de ${formatCentsFr(minimumPerInstallationCents)} par installation de réception de déchets.`)

  // The return and its day, by the VAT regime of the company
  const hasWaste = facts.waste.length > 0 || facts.components.some((c) => c.component === 'waste-reception' || c.component === 'waste-transfer')
  const cal = tgapCalendarOf({ asOf: last, vatRegime: input.vatRegime, waste: hasWaste })
  let calendar: TgapYear['calendar'] = null
  let instalment: TgapInstalmentView | null = null
  let cessation: TgapCessationView | null = null
  if (!cal) notices.push(`La loi ne fournit pas le calendrier de déclaration de la TGAP de ${year}.`)
  else {
    addSources(sources, cal.sources)
    const own = cal.dueOn === null ? input.returnDue(cal.return, year) : null
    calendar = {
      return: cal.return,
      returnLabel: RETURN_LABELS[cal.return](year),
      dueOn: cal.dueOn ?? own?.legalDate ?? null,
      estimated: own?.estimated ?? false,
      dueNote: own?.note,
      instalmentsDueOn: cal.instalmentsDueOn,
      maxInstalments: cal.maxInstalments,
      instalmentsByRegulation: cal.instalmentsByRegulation,
    }
    if (cal.instalmentsByRegulation) {
      const settled = instalmentOf(year, facts, input.vatRegime, input.previous ?? null, { lines, components, complete }, input.instalmentDue, sources)
      instalment = settled?.instalment ?? null
      cessation = settled?.cessation ?? null
      if (cessation) notices.push(...cessationNotices(year, cessation))
      if (instalment?.reduction) withPenalties(instalment, cessation?.beforeInstalment ? cessation.dueOn : calendar.dueOn, sources)
      if (instalment === null) notices.push(`Acomptes : au plus ${cal.maxInstalments}, dont le nombre, les dates et les montants sont fixés par un texte réglementaire que la loi ne fournit pas pour ${year}. Le solde se régularise avec la déclaration.`)
      else {
        if (!instalment.indexed && instalment.count > 0) notices.push('Acompte : saisissez le taux d’indexation de l’année (taux du 1 bis de l’article 299 quater du CGI, l’inflation) pour l’augmenter ; sans lui, il reprend les montants de l’année précédente.')
        if (instalment.partial) notices.push(`Acompte partiel : des taux indexés de ${year - 1} restent à saisir.`)
        if (input.previous === undefined || input.previous === null || !input.previous.active) notices.push(`Aucune activité enregistrée pour ${year - 1} : l’acompte de ${year} se calcule sur les montants de ${year - 1}.`)
      }
    }
  }

  // The taxes on waste: declared with the common return of the taxes on goods and services of each period (CIBS art. D161-27, A161-28)
  const wasteCalendar: WasteDeclarationView[] = []
  if (facts.waste.length > 0 && input.wasteRegime) {
    const regime = input.wasteRegime
    for (const w of waste) {
      if (!w.provided) continue
      const periodEnd = wastePeriodEnd(w.on, regime)
      if (wasteCalendar.some((d) => d.kind === w.kind && d.periodEnd === periodEnd)) continue
      const law = wasteTaxCalendarOf({ asOf: w.on, kind: w.kind, regime: regime.regime, periodEnd, exerciceEnd: regime.regime === 'simplified' ? periodEnd : undefined, filingDay: regime.filingDay })
      if (!law) {
        notices.push(`La loi ne fournit pas le calendrier de la taxe sur les déchets du ${w.on.split('-').reverse().join('/')}.`)
        continue
      }
      addSources(sources, law.sources)
      wasteCalendar.push({ kind: w.kind, period: law.period, periodEnd, dueOn: law.dueOn, estimated: regime.estimated ?? false })
      if (law.instalmentsByRegulation && !notices.some((n) => n.startsWith('Taxes sur les déchets : payées par acomptes'))) {
        notices.push(`Taxes sur les déchets : payées par acomptes${law.maxInstalments !== null ? `, ${law.maxInstalments} au plus` : ''}, dont les dates et les montants sont fixés par décret (CIBS, art. L172-3), que la loi ne fournit pas.`)
      }
    }
    wasteCalendar.sort((a, b) => a.periodEnd.localeCompare(b.periodEnd) || a.kind.localeCompare(b.kind))
  }
  if (facts.cessationOn && cal && !cal.instalmentsByRegulation) notices.push(`Cessation le ${frDay(facts.cessationOn)}\u00a0: la loi ne fournit pas d’acompte unique de la TGAP pour ${year}, la cessation ne change pas le calendrier calculé.`)
  return { year, active: true, facts, components, lines, waste, totalCents, complete, minimumPerInstallationCents, calendar, instalment, cessation, wasteCalendar, notices, sources }
}

const frDay = (d: string) => d.split('-').reverse().join('/')

/** What a cessation in the year changes, as notices. */
function cessationNotices(year: number, c: TgapCessationView): string[] {
  if (!c.beforeInstalment) return [`Cessation le ${frDay(c.on)}, après la date de l’acompte\u00a0: l’acompte de ${year} reste dû et la déclaration suit le calendrier habituel.`]
  const how = c.how === 'vat-cessation-return' ? 'avec la déclaration de TVA de la cessation' : c.how === 'within-days' ? `dans les ${c.days} jours de la cessation` : 'selon les modalités de la cessation'
  return [`Cessation le ${frDay(c.on)}, avant la date de l’acompte\u00a0: pas d’acompte en ${year}. La TGAP de ${year} est établie immédiatement et déclarée ${how}${c.dueOn ? `, au plus tard le ${frDay(c.dueOn)}` : ''} (décret n° 2020-442, art. 5).`]
}

/**
 * The late interest (CGI art. 1727, `Cgi_1727.interetDeRetard`) and the
 * surcharge (CGI art. 1731, `Cgi_1731.majoration`) on the base of the penalties of a
 * reduced instalment (décret n° 2020-442, art. 6, III), counted from its day
 * to the day the balance of the year is paid.
 */
function withPenalties(instalment: TgapInstalmentView, balanceDueOn: string | null, sources: TextSource[]): void {
  const r = instalment.reduction
  if (!r) return
  r.balanceDueOn = balanceDueOn
  if (!balanceDueOn || r.penaltyBaseCents <= 0) return
  const day = date(balanceDueOn)
  const base = money(r.penaltyBaseCents)
  const law1727 = textInForce(Cgi_1727, balanceDueOn)
  if (law1727) {
    const interest = Cgi_1727.interetDeRetard({
      dateAppreciationIn: day,
      dateExigibiliteIn: date(instalment.dueOn),
      dateArretIn: day,
      montantIn: base,
      indicationExpresseIn: false,
      impotSurLeRevenuOuLesSocietesIn: true,
      manquementDelibereIn: false,
      insuffisanceIn: money(0),
      baseImpositionIn: money(0),
      declarationRectificativeSpontaneeIn: false,
      avantExpirationDuDroitDeRepriseIn: true,
      droitsPayesOuPlanAccepteIn: true,
    })
    if (!interest.horsVersions) {
      r.interestCents = cents(interest.interet)
      r.monthlyInterestRateBp = bpRound(interest.tauxMensuel)
      if (law1727.text?.url) addSources(sources, [{ label: 'CGI, art. 1727', url: law1727.text.url }])
    }
  }
  const law1731 = textInForce(Cgi_1731, balanceDueOn)
  if (law1731) {
    const surcharge = Cgi_1731.majoration({
      dateAppreciationIn: day,
      versementIn: Cgi_1731.Versement.ImpositionAutreQueLArticle1730(UNIT),
      dateLimiteIn: date(instalment.dueOn),
      datePaiementIn: day,
      montantIn: base,
      depotTardifAvecPaiementIntegralIn: false,
      inexactsDePlusDuDixiemeIn: false,
    })
    r.surchargeCents = cents(surcharge.majoration)
    r.surchargeRatePercent = percentOf(surcharge.taux)
    if (law1731.text?.url) addSources(sources, [{ label: 'CGI, art. 1731', url: law1731.text.url }])
  }
}

/** The last day of the period of the common return that holds `day`, for the regime of the company. */
function wastePeriodEnd(day: string, regime: WasteTaxRegime): string {
  const y = Number(day.slice(0, 4))
  const m = Number(day.slice(5, 7))
  const lastOf = (month: number) => `${y}-${String(month).padStart(2, '0')}-${String(new Date(Date.UTC(y, month, 0)).getUTCDate()).padStart(2, '0')}`
  if (regime.regime === 'monthly') return lastOf(m)
  if (regime.regime === 'quarterly') return lastOf(Math.ceil(m / 3) * 3)
  if (regime.regime === 'simplified') return regime.exerciceEndOf?.(day) ?? `${y}-12-31`
  return `${y}-12-31`
}

/**
 * The amount of each component of `previous` (the year before): each line of
 * the TGAP in the component its operation belongs to on its day
 * (tgapOperationComponents), the one the company declared when the
 * operation belongs to two (reception or transfer of waste).
 */
function componentAmounts(previous: Pick<TgapYear, 'lines' | 'components'>): { amounts: Map<TgapComponent, number>; partial: boolean } {
  const amounts = new Map<TgapComponent, number>()
  let partial = false
  const declared = new Set(previous.components.map((c) => c.component))
  for (const l of previous.lines) {
    if (!l.provided) continue
    if (l.amountCents === null) {
      partial = true
      continue
    }
    const of = tgapOperationComponentsOf(l.on, l.operation)
    if (!of || of.components.length === 0) continue
    const component = of.components.find((c) => declared.has(c)) ?? of.components[0]
    amounts.set(component, (amounts.get(component) ?? 0) + l.amountCents)
  }
  return { amounts, partial }
}

/**
 * The single instalment of `year` (décret n° 2020-442, art. 5 to 7, @kledg/law
 * `tgapInstalmentOf`): the components of the year before, the reductions the
 * company declares checked against the amounts of the year (`current`, when
 * it records quantities and every amount is known), and a cessation before
 * its day. Null when the law gives none.
 */
function instalmentOf(
  year: number,
  facts: TgapYearFacts,
  vatRegime: TgapVatRegime,
  previous: TgapYear | null,
  current: { lines: TgapLineView[]; components: TgapComponentView[]; complete: boolean } | null,
  instalmentDue: TgapInstalmentDue | undefined,
  sources: TextSource[],
): { instalment: TgapInstalmentView; cessation: TgapCessationView | null } | null {
  const { amounts, partial } = previous?.active ? componentAmounts(previous) : { amounts: new Map<TgapComponent, number>(), partial: false }
  const indexation = facts.instalmentIndexationPercent ?? null
  const reduced = new Map((facts.instalmentReductions ?? []).map((r) => [r.component, r.reducedToCents]))
  const finals = current && current.lines.length > 0 && current.complete ? componentAmounts(current).amounts : null
  const componentsIn = [...new Set([...amounts.keys(), ...reduced.keys()])].map((component) => ({
    component,
    previousYearCents: amounts.get(component) ?? 0,
    ...(reduced.has(component) ? { reducedToCents: reduced.get(component)! } : {}),
    ...(finals ? { finalCents: finals.get(component) ?? 0 } : {}),
  }))
  const ask = (cessationBeforeInstalment: boolean) =>
    tgapInstalmentOf({ asOf: `${year}-10-01`, year, vatRegime, inflationRate: (indexation ?? 0) / 100, components: componentsIn, cessationBeforeInstalment })
  let law = ask(false)
  if (!law) return null
  // The normal regime pays it with the VAT return filed in October: its day is the company's
  const own = law.dayFixed ? null : (instalmentDue?.(year) ?? null)
  const dueOn = own?.legalDate ?? law.dueBy

  // A cessation before that day: no instalment, the tax of the year established at once (art. 5)
  let cessation: TgapCessationView | null = null
  if (facts.cessationOn) {
    const beforeInstalment = facts.cessationOn < dueOn
    cessation = { on: facts.cessationOn, beforeInstalment, how: null, days: null, dueOn: null }
    if (beforeInstalment) {
      const ceased = ask(true)
      if (ceased && ceased.establishedAtOnce) {
        law = ceased
        if (vatRegime === 'none') cessation = { ...cessation, how: 'within-days', days: ceased.fallbackDays, dueOn: addIsoDays(facts.cessationOn, ceased.fallbackDays) }
        else {
          const vat = vatCessationLaw(facts.cessationOn, vatRegime === 'simplified')
          cessation = { ...cessation, how: 'vat-cessation-return', days: vat ? vat.returnDays : null, dueOn: vat ? vat.returnDeadline : null }
          if (vat) addSources(sources, vat.sources)
        }
      }
    }
  }
  addSources(sources, law.sources)

  const lines: TgapInstalmentLineView[] = law.lines.map((l) => {
    const reducedToCents = reduced.get(l.component) ?? null
    return {
      component: l.component,
      previousYearCents: amounts.get(l.component) ?? 0,
      valueCents: l.valueCents,
      counted: l.counted,
      reducedToCents,
      paidCents: l.paidCents,
      finalCents: finals ? (finals.get(l.component) ?? 0) : null,
      reductionAdmitted: reducedToCents === null || !finals ? null : l.reductionAdmitted,
      penaltyBaseCents: l.penaltyBaseCents,
    }
  })
  const reducedLines = lines.filter((l) => l.reducedToCents !== null)
  // The base of the penalties is the instalment without reduction less the one paid (art. 6, III): the whole gap until the amounts of the year say which reduction holds
  const gapCents = law.withoutReductionCents - law.instalmentCents
  const reduction: TgapReductionView | null =
    reducedLines.length === 0 || law.count === 0
      ? null
      : {
          gapCents,
          finalKnown: finals !== null,
          admitted: finals ? reducedLines.every((l) => l.reductionAdmitted) : null,
          penaltyBaseCents: finals ? reducedLines.reduce((s, l) => s + l.penaltyBaseCents, 0) : gapCents,
          balanceDueOn: null,
          interestCents: null,
          monthlyInterestRateBp: null,
          surchargeCents: null,
          surchargeRatePercent: null,
        }
  return {
    instalment: {
      lines,
      count: law.count,
      amountCents: law.instalmentCents,
      withoutReductionCents: law.withoutReductionCents,
      reduction,
      indexed: indexation !== null,
      partial,
      dueOn,
      estimated: law.dayFixed ? false : (own?.estimated ?? true),
      note: own?.note ?? (law.dayFixed ? undefined : 'Avec la déclaration de TVA déposée en octobre.'),
    },
    cessation,
  }
}

/** A deadline of the TGAP or of the taxes on waste, as the calendar engine takes it (lib/deadlines, rules tgap, tgap-acompte and taxes-dechets). */
export interface TgapDeadline {
  key: string
  ruleId: 'tgap' | 'tgap-acompte' | 'taxes-dechets'
  legalDate: string
  label: string
  form: string
  note: string
  estimated?: boolean
}

/** The return and the dated instalments of a year with an activity. */
export function tgapDeadlines(view: TgapYear): TgapDeadline[] {
  const out: TgapDeadline[] = []
  const { calendar, year } = view
  const ceased = view.cessation?.beforeInstalment ? view.cessation : null
  if (!view.active || !calendar) {
    const inst = view.instalment
    if (inst && inst.amountCents > 0) out.push(instalmentDeadline(year, inst))
    if (ceased?.dueOn) out.push(cessationDeadline(year, ceased, 'Aucune activité enregistrée pour l’année.'))
    out.push(...wasteDeadlines(view.wasteCalendar))
    return out
  }
  const amount = view.complete ? `Montant calculé\u00a0: ${formatCentsFr(view.totalCents)}.` : `Montant partiel\u00a0: ${formatCentsFr(view.totalCents)}, des taux indexés restent à saisir.`
  // A cessation before the day of the instalment: the tax of the year is declared at once (décret n° 2020-442, art. 5)
  if (ceased) {
    if (ceased.dueOn) out.push(cessationDeadline(year, ceased, amount))
  } else if (calendar.dueOn) {
    out.push({ key: `tgap-${year}`, ruleId: 'tgap', legalDate: calendar.dueOn, label: `TGAP ${year} : déclaration et solde`, form: 'TGAP', note: [`${calendar.returnLabel}.`, amount, calendar.dueNote].filter(Boolean).join(' '), estimated: calendar.estimated || undefined })
  }
  calendar.instalmentsDueOn.forEach((day, i) => out.push({ key: `tgap-${year}-acompte-${i + 1}`, ruleId: 'tgap-acompte', legalDate: day, label: `TGAP ${year} : acompte ${i + 1}`, form: 'TGAP', note: amount }))
  // From 2020 the single instalment (décret n° 2020-442, art. 5), when the year before leaves one to pay
  const inst = view.instalment
  if (inst && inst.amountCents > 0) out.push(instalmentDeadline(year, inst))
  out.push(...wasteDeadlines(view.wasteCalendar))
  return out
}

const WASTE_KINDS = { storage: 'stockage', thermal: 'traitement thermique' } as const
const WASTE_PERIODS = { calendar_month: 'du mois', calendar_quarter: 'du trimestre', calendar_year: 'de l’année', exercice: 'de l’exercice' } as const

/** The returns of the taxes on waste (CIBS art. L433-70, L433-103), one per kind and period with a due date. */
function wasteDeadlines(calendar: readonly WasteDeclarationView[]): TgapDeadline[] {
  return calendar.flatMap((d) =>
    d.dueOn === null
      ? []
      : [{ key: `taxes-dechets-${d.kind}-${d.periodEnd}`, ruleId: 'taxes-dechets' as const, legalDate: d.dueOn, label: `Taxe sur le ${WASTE_KINDS[d.kind]} des déchets\u00a0: période close le ${frDay(d.periodEnd)}`, form: 'CIBS', note: `Avec la déclaration commune des taxes sur les biens et services ${WASTE_PERIODS[d.period]} (CIBS, art. L433-70, L433-103, D161-27 et A161-28).`, estimated: d.estimated || undefined }],
  )
}

function cessationDeadline(year: number, c: TgapCessationView, amount: string): TgapDeadline {
  const how = c.how === 'vat-cessation-return' ? 'Avec la déclaration de TVA de la cessation' : `Dans les ${c.days ?? ''} jours de la cessation`
  return { key: `tgap-${year}`, ruleId: 'tgap', legalDate: c.dueOn!, label: `TGAP ${year}\u00a0: déclaration de cessation`, form: 'TGAP', note: `${how} du ${frDay(c.on)}, sans acompte (décret n° 2020-442, art. 5). ${amount}` }
}

function instalmentDeadline(year: number, inst: TgapInstalmentView): TgapDeadline {
  const reducedText = inst.reduction ? `, minoré (${formatCentsFr(inst.withoutReductionCents)} sans minoration)` : ''
  const note = [`Acompte\u00a0: ${formatCentsFr(inst.amountCents)}${reducedText}${inst.indexed ? '' : ', avant indexation'}${inst.partial ? ', partiel' : ''}.`, inst.note].filter(Boolean).join(' ')
  return { key: `tgap-${year}-acompte`, ruleId: 'tgap-acompte', legalDate: inst.dueOn, label: `TGAP ${year}\u00a0: acompte`, form: 'TGAP', note, estimated: inst.estimated || undefined }
}

