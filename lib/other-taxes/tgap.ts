/**
 * TGAP and the taxes on waste that replace its waste components
 * (docs/taxes-diverses.md): for a calendar year, the components the company
 * carries on and the quantities it recorded (companies.tgapFacts), computed
 * by @kledg/law:
 *
 * - tgapLiability: whether the company owes each component (C. douanes art.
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
 * - tgapInstalment: from 2020 the single instalment of the year, the amount
 *   of each component of the year before raised by the indexation rate the
 *   user types (décret n° 2020-442, art. 5 to 7), and its day;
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
import { tgap, tgapCalendar, tgapInstalment, tgapLiability, tgapOperationComponents, wasteTax, wasteTaxCalendar, type CibsWasteRegime, type LawSource, type TgapComponent, type TgapReturn } from '@kledg/law'
import { calendarDay, centsField } from '@/lib/api/zod-fields'
import { formatCentsFr } from '@/lib/utils/money'
import { TGAP_COMPONENTS, TGAP_OPERATIONS } from './tgap-kinds'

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

export const TgapYearFactsSchema = z.object({
  year: z.number({ error: 'Année invalide' }).int('Année invalide').min(2010, 'Année invalide').max(2100, 'Année invalide'),
  components: z.array(TgapComponentFactSchema).max(TGAP_COMPONENTS.length),
  lines: z.array(TgapLineSchema).max(200, '200 lignes au maximum'),
  waste: z.array(WasteLineSchema).max(200, '200 lignes au maximum'),
  /** The indexation rate of the instalment, in percent (rate of the 1 bis of C. douanes art. 266 nonies, then CGI art. 299 quater: the inflation, not in the text), as the user read it. */
  instalmentIndexationPercent: z.number({ error: 'Taux d’indexation invalide' }).min(-50, 'Taux d’indexation invalide').max(100, 'Taux d’indexation invalide').nullable().optional(),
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
  /** The single instalment of the year from 2020 (tgapInstalment); null when the law gives none for the year. */
  instalment: TgapInstalmentView | null
  /** By when the taxes on waste of each period are declared and paid (wasteTaxCalendar), by kind and period. */
  wasteCalendar: WasteDeclarationView[]
  notices: string[]
  sources: LawSource[]
}

export interface TgapInstalmentView {
  /** The amount of each component of the year before, raised by the indexation rate. */
  lines: Array<{ component: TgapComponent; previousYearCents: number; valueCents: number; counted: boolean }>
  amountCents: number
  /** The user typed the indexation rate; else the amount is the one of the year before, not indexed. */
  indexed: boolean
  /** An amount of the year before is missing (an indexed rate not typed). */
  partial: boolean
  dueOn: string
  estimated: boolean
  note?: string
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

const addSources = (into: LawSource[], list: LawSource[]) => {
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
  const empty: TgapYear = { year, active: false, facts, components: [], lines: [], waste: [], totalCents: 0, complete: true, minimumPerInstallationCents: 0, calendar: null, instalment: null, wasteCalendar: [], notices: [], sources: [] }
  if (facts.components.length === 0 && facts.lines.length === 0 && facts.waste.length === 0) {
    // No activity recorded for the year: the instalment of the year is still due on the amounts of the year before
    if (!input.previous?.active) return empty
    const cal = tgapCalendar({ asOf: `${year}-12-31`, vatRegime: input.vatRegime, waste: false })
    if (!cal.applicable || !cal.instalmentsByRegulation) return empty
    const sources: LawSource[] = []
    const instalment = instalmentOf(year, facts, input.vatRegime, input.previous, input.instalmentDue, sources)
    return instalment && instalment.amountCents > 0 ? { ...empty, instalment, sources, notices: [`Aucune activité enregistrée pour ${year} : l’acompte de ${year} reste dû sur les montants de ${year - 1}.`] } : empty
  }
  const first = `${year}-01-01`
  const last = `${year}-12-31`
  const notices: string[] = []
  const sources: LawSource[] = []

  const components = facts.components.map((c): TgapComponentView => {
    const at = (asOf: string) => tgapLiability({ asOf, component: c.component, active: true, aboveThresholds: c.aboveThresholds, ownWasteOnly: c.ownWasteOnly })
    const start = at(first)
    const end = at(last)
    if (start.applicable) addSources(sources, start.sources)
    if (end.applicable) addSources(sources, end.sources)
    return { ...c, liable: (start.applicable && start.liable) || (end.applicable && end.liable), providedAtYearEnd: end.applicable && end.componentProvided }
  })

  // The operations of the TGAP, by day of taxable event
  const lines: TgapLineView[] = []
  let minimumPerInstallationCents = 0
  let unprovided = false
  const byDay = new Map<string, TgapLineFact[]>()
  for (const l of facts.lines) byDay.set(l.on ?? last, [...(byDay.get(l.on ?? last) ?? []), l])
  const lineViews = new Map<string, TgapLineView>()
  for (const [on, group] of byDay) {
    const law = tgap({ asOf: on, components: group.map((l) => ({ operation: l.operation, quantity: l.quantity })) })
    if (!law.applicable) {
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
    const law = wasteTax({
      asOf: on,
      kind,
      operations: group.map((w) => ({ tonnes: w.tonnes, transfer: w.transfer, hazardous: w.hazardous, irregular: w.irregular, exempt: w.exempt, performancePercent: w.performancePercent, sortingResidue: w.sortingResidue })),
    })
    if (!law.applicable) {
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
  const cal = tgapCalendar({ asOf: last, vatRegime: input.vatRegime, waste: hasWaste })
  let calendar: TgapYear['calendar'] = null
  let instalment: TgapInstalmentView | null = null
  if (!cal.applicable) notices.push(`La loi ne fournit pas le calendrier de déclaration de la TGAP de ${year}.`)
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
      instalment = instalmentOf(year, facts, input.vatRegime, input.previous ?? null, input.instalmentDue, sources)
      if (instalment === null) notices.push(`Acomptes : au plus ${cal.maxInstalments}, dont le nombre, les dates et les montants sont fixés par un texte réglementaire que la loi ne fournit pas pour ${year}. Le solde se régularise avec la déclaration.`)
      else {
        if (!instalment.indexed) notices.push('Acompte : saisissez le taux d’indexation de l’année (taux du 1 bis de l’article 299 quater du CGI, l’inflation) pour l’augmenter ; sans lui, il reprend les montants de l’année précédente.')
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
      const law = wasteTaxCalendar({ asOf: w.on, kind: w.kind, regime: regime.regime, periodEnd, exerciceEnd: regime.regime === 'simplified' ? periodEnd : undefined, filingDay: regime.filingDay })
      if (!law.applicable) {
        notices.push(`La loi ne fournit pas le calendrier de la taxe sur les déchets du ${w.on.split('-').reverse().join('/')}.`)
        continue
      }
      addSources(sources, law.sources)
      wasteCalendar.push({ kind: w.kind, period: law.period, periodEnd, dueOn: law.dueOn, estimated: regime.estimated ?? false })
      if (law.instalmentsByRegulation && !notices.some((n) => n.startsWith('Taxes sur les déchets : payées par acomptes'))) {
        notices.push('Taxes sur les déchets : payées par acomptes dont le nombre, les dates et les montants sont fixés par décret (CIBS, art. L172-3), que la loi ne fournit pas.')
      }
    }
    wasteCalendar.sort((a, b) => a.periodEnd.localeCompare(b.periodEnd) || a.kind.localeCompare(b.kind))
  }
  return { year, active: true, facts, components, lines, waste, totalCents, complete, minimumPerInstallationCents, calendar, instalment, wasteCalendar, notices, sources }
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
function componentAmounts(previous: TgapYear): { amounts: Map<TgapComponent, number>; partial: boolean } {
  const amounts = new Map<TgapComponent, number>()
  let partial = false
  const declared = new Set(previous.components.map((c) => c.component))
  for (const l of previous.lines) {
    if (!l.provided) continue
    if (l.amountCents === null) {
      partial = true
      continue
    }
    const of = tgapOperationComponents({ asOf: l.on, operation: l.operation })
    if (!of.applicable || of.components.length === 0) continue
    const component = of.components.find((c) => declared.has(c)) ?? of.components[0]
    amounts.set(component, (amounts.get(component) ?? 0) + l.amountCents)
  }
  return { amounts, partial }
}

/** The single instalment of `year` (décret n° 2020-442, art. 5 to 7, @kledg/law `tgapInstalment`); null when the law gives none. */
function instalmentOf(year: number, facts: TgapYearFacts, vatRegime: TgapVatRegime, previous: TgapYear | null, instalmentDue: TgapInstalmentDue | undefined, sources: LawSource[]): TgapInstalmentView | null {
  const { amounts, partial } = previous?.active ? componentAmounts(previous) : { amounts: new Map<TgapComponent, number>(), partial: false }
  const indexation = facts.instalmentIndexationPercent ?? null
  const law = tgapInstalment({
    asOf: `${year}-10-01`,
    year,
    vatRegime,
    inflationRate: (indexation ?? 0) / 100,
    components: [...amounts].map(([component, previousYearCents]) => ({ component, previousYearCents })),
  })
  if (!law.applicable) return null
  addSources(sources, law.sources)
  // The normal regime pays it with the VAT return filed in October: its day is the company's
  const own = law.dayFixed ? null : (instalmentDue?.(year) ?? null)
  return {
    lines: law.lines.map((l) => ({ component: l.component, previousYearCents: amounts.get(l.component) ?? 0, valueCents: l.valueCents, counted: l.counted })),
    amountCents: law.instalmentCents,
    indexed: indexation !== null,
    partial,
    dueOn: own?.legalDate ?? law.dueBy,
    estimated: law.dayFixed ? false : (own?.estimated ?? true),
    note: own?.note ?? (law.dayFixed ? undefined : 'Avec la déclaration de TVA déposée en octobre.'),
  }
}

/** A deadline of the TGAP, as the calendar engine takes it (lib/deadlines, rules tgap and tgap-acompte). */
export interface TgapDeadline {
  key: string
  ruleId: 'tgap' | 'tgap-acompte'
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
  if (!view.active || !calendar) {
    const inst = view.instalment
    if (inst && inst.amountCents > 0) out.push(instalmentDeadline(year, inst))
    return out
  }
  const amount = view.complete ? `Montant calculé : ${formatCentsFr(view.totalCents)}.` : `Montant partiel : ${formatCentsFr(view.totalCents)}, des taux indexés restent à saisir.`
  if (calendar.dueOn) {
    out.push({ key: `tgap-${year}`, ruleId: 'tgap', legalDate: calendar.dueOn, label: `TGAP ${year} : déclaration et solde`, form: 'TGAP', note: [`${calendar.returnLabel}.`, amount, calendar.dueNote].filter(Boolean).join(' '), estimated: calendar.estimated || undefined })
  }
  calendar.instalmentsDueOn.forEach((day, i) => out.push({ key: `tgap-${year}-acompte-${i + 1}`, ruleId: 'tgap-acompte', legalDate: day, label: `TGAP ${year} : acompte ${i + 1}`, form: 'TGAP', note: amount }))
  // From 2020 the single instalment (décret n° 2020-442, art. 5), when the year before leaves one to pay
  const inst = view.instalment
  if (inst && inst.amountCents > 0) out.push(instalmentDeadline(year, inst))
  return out
}

function instalmentDeadline(year: number, inst: TgapInstalmentView): TgapDeadline {
  const note = [`Acompte\u00a0: ${formatCentsFr(inst.amountCents)}${inst.indexed ? '' : ', avant indexation'}${inst.partial ? ', partiel' : ''}.`, inst.note].filter(Boolean).join(' ')
  return { key: `tgap-${year}-acompte`, ruleId: 'tgap-acompte', legalDate: inst.dueOn, label: `TGAP ${year}\u00a0: acompte`, form: 'TGAP', note, estimated: inst.estimated || undefined }
}

