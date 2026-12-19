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
 *   the instalments the text dates.
 *
 * Nothing when the company records no activity. Pure: the page, the API, the
 * MCP tools and the deadline calendar share it.
 */

import { z } from 'zod'
import { tgap, tgapCalendar, tgapLiability, wasteTax, type LawSource, type TgapComponent, type TgapReturn } from '@kledg/law'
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
  notices: string[]
  sources: LawSource[]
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
export function tgapYear(input: { year: number; facts: TgapYearFacts | null; vatRegime: TgapVatRegime; returnDue: TgapReturnDue }): TgapYear {
  const { year } = input
  const facts: TgapYearFacts = input.facts ?? { year, components: [], lines: [], waste: [] }
  const empty: TgapYear = { year, active: false, facts, components: [], lines: [], waste: [], totalCents: 0, complete: true, minimumPerInstallationCents: 0, calendar: null, notices: [], sources: [] }
  if (facts.components.length === 0 && facts.lines.length === 0 && facts.waste.length === 0) return empty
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
    // LAW-MISSING: the number, days and amounts of the instalments of the TGAP from 2020 (décret, C. douanes art. 266 undecies, CGI art. 299 septies, II): not held, shown as a notice
    if (cal.instalmentsByRegulation) notices.push(`Acomptes : au plus ${cal.maxInstalments}, dont le nombre, les dates et les montants sont fixés par un texte réglementaire que Kledg ne détient pas. Le solde se régularise avec la déclaration.`)
    // LAW-MISSING: the declaration calendar of the taxes on waste of the CIBS (L433-1 and following, from 1 March 2026): not held, the TGAP calendar of the waste components is shown
    if (facts.waste.length > 0) notices.push('Le calendrier propre aux taxes sur les déchets du CIBS n’est pas fourni par la loi : Kledg affiche celui de la TGAP.')
  }
  return { year, active: true, facts, components, lines, waste, totalCents, complete, minimumPerInstallationCents, calendar, notices, sources }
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
  if (!view.active || !view.calendar) return []
  const { calendar, year } = view
  const out: TgapDeadline[] = []
  const amount = view.complete ? `Montant calculé : ${formatCentsFr(view.totalCents)}.` : `Montant partiel : ${formatCentsFr(view.totalCents)}, des taux indexés restent à saisir.`
  if (calendar.dueOn) {
    out.push({ key: `tgap-${year}`, ruleId: 'tgap', legalDate: calendar.dueOn, label: `TGAP ${year} : déclaration et solde`, form: 'TGAP', note: [`${calendar.returnLabel}.`, amount, calendar.dueNote].filter(Boolean).join(' '), estimated: calendar.estimated || undefined })
  }
  calendar.instalmentsDueOn.forEach((day, i) => out.push({ key: `tgap-${year}-acompte-${i + 1}`, ruleId: 'tgap-acompte', legalDate: day, label: `TGAP ${year} : acompte ${i + 1}`, form: 'TGAP', note: amount }))
  return out
}
