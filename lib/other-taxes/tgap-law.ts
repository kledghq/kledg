/**
 * The TGAP and the taxes on waste from the compiled modules of @kledg/law,
 * as Kledg reads them (tgap.ts, tgap-kinds.ts, the deadline summaries). Pure,
 * client-safe. The day (asOf) is the day of the taxable event; amounts in
 * cents. Each function gives null when no text is held that day.
 *
 * LAW-IN-KLEDG: the TGAP moved from the customs code (C. douanes art. 266
 * sexies, 266 nonies, 266 undecies) to the CGI (art. 299, 299 quater, 299
 * septies) on 31 March 2026; the indexed 2026 rates the arrêté du 13
 * décembre 2022 states (art. 10-13, 10-14, 10-16) stand in for the base of
 * the code; the taxes on waste combine CIBS art. L433-45 to L433-103 with
 * the return of D161-27 and A161-28.
 */

import * as A1013 from '@kledg/law/Arrete_2022_12_13_820130_10_13'
import * as A1014 from '@kledg/law/Arrete_2022_12_13_820130_10_14'
import * as A1016 from '@kledg/law/Arrete_2022_12_13_820130_10_16'
import * as Cgi299 from '@kledg/law/Cgi_299'
import * as Cgi299Quater from '@kledg/law/Cgi_299_quater'
import * as Cgi299Septies from '@kledg/law/Cgi_299_septies'
import * as CibsA16128 from '@kledg/law/Cibs_a161_28'
import * as CibsD16127 from '@kledg/law/Cibs_d161_27'
import * as L45 from '@kledg/law/Cibs_l433_45'
import * as L57 from '@kledg/law/Cibs_l433_57'
import * as L58 from '@kledg/law/Cibs_l433_58'
import * as L70 from '@kledg/law/Cibs_l433_70'
import * as L74 from '@kledg/law/Cibs_l433_74'
import * as L86 from '@kledg/law/Cibs_l433_86'
import * as L88 from '@kledg/law/Cibs_l433_88'
import * as L90 from '@kledg/law/Cibs_l433_90'
import * as L103 from '@kledg/law/Cibs_l433_103'
import * as D5 from '@kledg/law/Decret_2020_442_5'
import * as D6 from '@kledg/law/Decret_2020_442_6'
import * as D7 from '@kledg/law/Decret_2020_442_7'
import * as Sexies from '@kledg/law/Douanes_266_sexies'
import * as Nonies from '@kledg/law/Douanes_266_nonies'
import * as Undecies from '@kledg/law/Douanes_266_undecies'
import { UNIT, cents, date, decimal, integer, isoDate, money, optional, textInForce, type CDate, type Decimal, type Option } from '@kledg/law/valeurs'
import { textSource, textSources, versionSource, type TextSource } from '@/lib/law/text-source'
import { CIBS_L172_3 } from '@/lib/vat-returns/law-missing'

export type TgapComponent = 'waste-reception' | 'waste-transfer' | 'radioactive-metallic-waste' | 'emissions' | 'lubricants' | 'washing-products' | 'extraction-materials'

export type TgapOperation =
  | 'storage-iso14001' | 'storage-biogas' | 'storage-bioreactor' | 'storage-biogas-bioreactor' | 'storage-other'
  | 'incineration-iso50001' | 'incineration-nox' | 'incineration-efficiency' | 'incineration-iso50001-nox' | 'incineration-iso50001-efficiency'
  | 'incineration-nox-efficiency' | 'incineration-iso50001-nox-efficiency' | 'incineration-sorting-residues' | 'incineration-other'
  | 'hazardous-thermal' | 'hazardous-storage'
  | 'sulphur-oxides' | 'hydrochloric-acid' | 'nitrous-oxide' | 'nitrogen-oxides' | 'volatile-organic-compounds' | 'dust'
  | 'arsenic' | 'selenium' | 'mercury' | 'benzene' | 'polycyclic-aromatic-hydrocarbons' | 'lead' | 'zinc' | 'chromium' | 'copper' | 'nickel' | 'cadmium' | 'vanadium'
  | 'lubricants' | 'washing-phosphate-under-5' | 'washing-phosphate-5-to-30' | 'washing-phosphate-over-30' | 'extraction-materials'

/** Where the TGAP of a year is declared (C. douanes art. 266 undecies, CGI art. 299 septies). */
export type TgapReturn = 'annual-tgap-return' | 'vat-return-april' | 'vat-return-q1-or-april' | 'vat-annual-return' | 'collection-office'

/** The regime of declaration of the taxes on goods and services (CIBS art. D161-27). */
export type CibsWasteRegime = 'monthly' | 'quarterly' | 'agricultural' | 'simplified' | 'annual'

/** The TGAP moved from the customs code to the CGI on 31 March 2026. */
const CGI_FROM = '2026-03-31'

const NONIES: Record<TgapOperation, keyof typeof Nonies.Operation> = {
  'storage-iso14001': 'StockageIso14001', 'storage-biogas': 'StockageBiogaz', 'storage-bioreactor': 'StockageBioreacteur', 'storage-biogas-bioreactor': 'StockageBiogazBioreacteur', 'storage-other': 'StockageAutre',
  'incineration-iso50001': 'IncinerationIso50001', 'incineration-nox': 'IncinerationNox', 'incineration-efficiency': 'IncinerationRendement', 'incineration-iso50001-nox': 'IncinerationIso50001Nox',
  'incineration-iso50001-efficiency': 'IncinerationIso50001Rendement', 'incineration-nox-efficiency': 'IncinerationNoxRendement', 'incineration-iso50001-nox-efficiency': 'IncinerationIso50001NoxRendement',
  'incineration-sorting-residues': 'IncinerationTriPerformant', 'incineration-other': 'IncinerationAutre', 'hazardous-thermal': 'DangereuxTraitementThermique', 'hazardous-storage': 'DangereuxStockage',
  'sulphur-oxides': 'OxydesDeSoufre', 'hydrochloric-acid': 'AcideChlorhydrique', 'nitrous-oxide': 'ProtoxydeDAzote', 'nitrogen-oxides': 'OxydesDAzote', 'volatile-organic-compounds': 'ComposesOrganiquesVolatils', dust: 'Poussieres',
  arsenic: 'Arsenic', selenium: 'Selenium', mercury: 'Mercure', benzene: 'Benzene', 'polycyclic-aromatic-hydrocarbons': 'HydrocarburesAromatiquesPolycycliques', lead: 'Plomb', zinc: 'Zinc', chromium: 'Chrome',
  copper: 'Cuivre', nickel: 'Nickel', cadmium: 'Cadmium', vanadium: 'Vanadium', lubricants: 'Lubrifiants', 'washing-phosphate-under-5': 'LessivesMoinsDe5', 'washing-phosphate-5-to-30': 'LessivesDe5A30',
  'washing-phosphate-over-30': 'LessivesPlusDe30', 'extraction-materials': 'MateriauxExtraction',
}
/** The operations of CGI art. 299 quater (from 31 March 2026), named as in 266 nonies. */
const QUATER = new Set<string>(Object.keys(Cgi299Quater.Operation))
const quaterOf = (op: TgapOperation) => (QUATER.has(NONIES[op]) ? Cgi299Quater.Operation[NONIES[op] as keyof typeof Cgi299Quater.Operation](UNIT) : null)
const noniesOf = (op: TgapOperation) => Nonies.Operation[NONIES[op]](UNIT)

const SEXIES_COMPONENT: Record<string, TgapComponent> = {
  ReceptionDechets: 'waste-reception', TransfertDechets: 'waste-transfer', DechetsRadioactifsMetalliques: 'radioactive-metallic-waste',
  Emissions: 'emissions', Lubrifiants: 'lubricants', Lessives: 'washing-products', MateriauxExtraction: 'extraction-materials',
}
const SEXIES: Record<TgapComponent, keyof typeof Sexies.Composante> = {
  'waste-reception': 'ReceptionDechets', 'waste-transfer': 'TransfertDechets', 'radioactive-metallic-waste': 'DechetsRadioactifsMetalliques',
  emissions: 'Emissions', lubricants: 'Lubrifiants', 'washing-products': 'Lessives', 'extraction-materials': 'MateriauxExtraction',
}
const C299: Partial<Record<TgapComponent, keyof typeof Cgi299.Composante>> = { emissions: 'Emissions', 'washing-products': 'Lessives', 'extraction-materials': 'MateriauxExtraction' }

const quantityOf = (x: number, name: string): number => {
  if (!Number.isFinite(x) || x < 0) throw new RangeError(`${name} must be a number at least 0, got ${x}`)
  return x
}
const rateCentsOf = (d: Decimal): number => Math.round((Number(d.num) / Number(d.den)) * 100)
const amountOf = (quantity: number, rateCents: number): number => {
  const a = Math.round(quantity * rateCents)
  if (!Number.isSafeInteger(a)) throw new RangeError('Amount out of the safe integer range')
  return a
}
const isoOrNull = (d: Option<CDate>): string | null => {
  const v = optional(d)
  return v === null ? null : isoDate(v)
}

/** Whether a person owes the TGAP for a component on `asOf` (C. douanes art. 266 sexies, then CGI art. 299). */
export function tgapLiabilityOf(input: { asOf: string; component: TgapComponent; active: boolean; aboveThresholds?: boolean; ownWasteOnly?: boolean }): { componentProvided: boolean; liable: boolean; sources: TextSource[] } | null {
  const { asOf } = input
  const d = date(asOf)
  if (asOf >= CGI_FROM) {
    if (!textInForce(Cgi299, asOf)) return null
    const sources = textSources(asOf, [['CGI, art. 299', Cgi299]])
    const comp = C299[input.component]
    if (!comp) return { componentProvided: false, liable: false, sources }
    const r = Cgi299.redevable({ dateAppreciationIn: d, composanteIn: Cgi299.Composante[comp](UNIT), activiteIn: input.active, auDelaDesSeuilsIn: input.aboveThresholds ?? false })
    return { componentProvided: true, liable: r.redevable, sources }
  }
  if (!textInForce(Sexies, asOf)) return null
  const r = Sexies.redevable({ dateAppreciationIn: d, composanteIn: Sexies.Composante[SEXIES[input.component]](UNIT), activiteIn: input.active, auDelaDesSeuilsIn: input.aboveThresholds ?? false, dechetsPropresIn: input.ownWasteOnly ?? false })
  return { componentProvided: r.composantePrevue, liable: r.redevable, sources: textSources(asOf, [['C. douanes, art. 266 sexies', Sexies]]) }
}

/** The 2026 rate the arrêté du 13 décembre 2022 states for an operation (art. 10-13, 10-14, 10-16), read for any taxable event of 2026; null when it states none. */
function statedRate(d: CDate, op: TgapOperation): { rateCents: number; source: TextSource | null } | null {
  const label = 'Arrêté du 13 décembre 2022 constatant divers tarifs, art.'
  for (const [m, n] of [[A1013, '10-13'], [A1014, '10-14'], [A1016, '10-16']] as const) {
    const r = m.tarifDeLAnnee({ dateAppreciationIn: d, operationIn: noniesOf(op) })
    if (r.constate) return { rateCents: rateCentsOf(r.tarif), source: versionSource(`${label} ${n}`, m.versions, r.texte.tag) }
  }
  return null
}

export interface TgapLine {
  operation: TgapOperation
  quantity: number
  /** The version applied has a rate for the operation. */
  provided: boolean
  /** The rate is the year's: given by the code, or stated by the arrêté for 2026. */
  rateGiven: boolean
  /** Euros per unit, in cents (0 when not provided). */
  rateCents: number
  unit: 'tonne' | 'kilogram'
  /** quantity × rate; null when the rate is not given. */
  amountCents: number | null
  /** quantity × the figure of the code, given or base. */
  baseAmountCents: number
}

/** The TGAP of the operations on `asOf` (C. douanes art. 266 nonies, then CGI art. 299 quater), line by line, and the annual minimum per waste installation. */
export function tgapOf(input: { asOf: string; components: { operation: TgapOperation; quantity: number }[] }): { lines: TgapLine[]; totalCents: number; complete: boolean; minimumPerInstallationCents: number; sources: TextSource[] } | null {
  const { asOf } = input
  const d = date(asOf)
  const recent = asOf >= CGI_FROM
  const main = recent ? textSource('CGI, art. 299 quater', Cgi299Quater, asOf) : textSource('C. douanes, art. 266 nonies', Nonies, asOf)
  if (!textInForce(recent ? Cgi299Quater : Nonies, asOf)) return null
  const sources: TextSource[] = main ? [main] : []
  const lines: TgapLine[] = []
  let minimumPerInstallationCents = 0
  for (const c of input.components) {
    const quantity = quantityOf(c.quantity, 'quantity')
    const op = recent ? quaterOf(c.operation) : null
    if (recent && !op) {
      lines.push({ operation: c.operation, quantity, provided: false, rateGiven: false, rateCents: 0, unit: 'tonne', amountCents: null, baseAmountCents: 0 })
      continue
    }
    const r = recent ? Cgi299Quater.tarifTgap({ dateAppreciationIn: d, operationIn: op! }) : Nonies.tarifTgap({ dateAppreciationIn: d, operationIn: noniesOf(c.operation) })
    if (!recent && 'montantMinimal' in r) minimumPerInstallationCents = cents((r as Nonies.TarifTgap).montantMinimal)
    const baseCents = rateCentsOf(r.quotite)
    const stated = r.prevu && !r.tarifDonne ? statedRate(d, c.operation) : null
    if (stated?.source) sources.push(stated.source)
    const given = r.tarifDonne || stated !== null
    const rateCents = stated ? stated.rateCents : baseCents
    lines.push({ operation: c.operation, quantity, provided: r.prevu, rateGiven: given, rateCents, unit: r.unite.tag === 'Kilogramme' ? 'kilogram' : 'tonne', amountCents: given ? amountOf(quantity, rateCents) : null, baseAmountCents: amountOf(quantity, baseCents) })
  }
  if (!recent && input.components.length === 0) minimumPerInstallationCents = cents(Nonies.tarifTgap({ dateAppreciationIn: d, operationIn: Nonies.Operation.StockageAutre(UNIT) }).montantMinimal)
  const totalCents = lines.reduce((s, l) => s + (l.amountCents ?? 0), 0)
  if (!Number.isSafeInteger(totalCents)) throw new RangeError('TGAP total out of the safe integer range')
  return { lines, totalCents, complete: lines.every((l) => l.provided && l.rateGiven), minimumPerInstallationCents, sources }
}

/** The components of the TGAP an operation belongs to on `asOf` and whether the table has a rate for it (C. douanes art. 266 nonies, then CGI art. 299 quater). */
export function tgapOperationComponentsOf(asOf: string, operation: TgapOperation): { components: TgapComponent[]; provided: boolean } | null {
  const d = date(asOf)
  if (asOf >= CGI_FROM) {
    if (!textInForce(Cgi299Quater, asOf)) return null
    const op = quaterOf(operation)
    if (!op) return { components: [], provided: false }
    const r = Cgi299Quater.composanteDeLOperation({ dateAppreciationIn: d, operationIn: op })
    return { components: r.prevue ? [SEXIES_COMPONENT[r.composante.tag]!] : [], provided: Cgi299Quater.tarifTgap({ dateAppreciationIn: d, operationIn: op }).prevu }
  }
  if (!textInForce(Nonies, asOf)) return null
  const op = noniesOf(operation)
  return { components: Nonies.composantesDeLOperation({ dateAppreciationIn: d, operationIn: op }).composantes.map((c) => SEXIES_COMPONENT[c.tag]!), provided: Nonies.tarifTgap({ dateAppreciationIn: d, operationIn: op }).prevu }
}

export interface TgapCalendar {
  return: TgapReturn
  dueOn: string | null
  instalmentsDueOn: string[]
  maxInstalments: number
  instalmentsByRegulation: boolean
  sources: TextSource[]
}

/** Where and by when the TGAP due on `asOf` is declared, and its instalments (C. douanes art. 266 undecies, then CGI art. 299 septies). */
export function tgapCalendarOf(input: { asOf: string; vatRegime: 'normal' | 'simplified' | 'none'; waste?: boolean }): TgapCalendar | null {
  const { asOf } = input
  const d = date(asOf)
  if (asOf >= CGI_FROM) {
    if (!textInForce(Cgi299Septies, asOf)) return null
    const regime = { normal: Cgi299Septies.RegimeTva.ReelNormal, simplified: Cgi299Septies.RegimeTva.ReelSimplifie, none: Cgi299Septies.RegimeTva.AutreCas }[input.vatRegime]
    const r = Cgi299Septies.declaration({ dateAppreciationIn: d, regimeTvaIn: regime(UNIT) })
    const ret = ({ TvaPremierTrimestreOuAvril: 'vat-return-q1-or-april', TvaAnnuelle: 'vat-annual-return', ServiceDeRecouvrement: 'collection-office' } as const)[r.support.tag]
    return { return: ret, dueOn: isoOrNull(r.dateLimite), instalmentsDueOn: [], maxInstalments: Number(r.nombreMaximalAcomptes), instalmentsByRegulation: r.acomptesReglementaires, sources: textSources(asOf, [['CGI, art. 299 septies', Cgi299Septies]]) }
  }
  if (!textInForce(Undecies, asOf)) return null
  const regime = { normal: Undecies.RegimeTva.ReelNormal, simplified: Undecies.RegimeTva.ReelSimplifie, none: Undecies.RegimeTva.AutreCas }[input.vatRegime]
  const r = Undecies.declaration({ dateAppreciationIn: d, regimeTvaIn: regime(UNIT), dechetsIn: input.waste ?? false })
  const ret = ({ DeclarationAnnuelle: 'annual-tgap-return', TvaAvril: 'vat-return-april', TvaPremierTrimestreOuAvril: 'vat-return-q1-or-april', TvaAnnuelle: 'vat-annual-return', ServiceDeRecouvrement: 'collection-office' } as const)[r.support.tag]
  return { return: ret, dueOn: isoOrNull(r.dateLimite), instalmentsDueOn: r.acomptes.map(isoDate), maxInstalments: Number(r.nombreMaximalAcomptes), instalmentsByRegulation: r.acomptesReglementaires, sources: textSources(asOf, [['C. douanes, art. 266 undecies', Undecies]]) }
}

export interface WasteTaxOperation {
  tonnes: number
  /** Cross-border transfer (2°) rather than a reception in France (1°). */
  transfer?: boolean
  hazardous?: boolean
  irregular?: boolean
  /** Exempted under L433-46 / L433-75 (not when irregular). */
  exempt?: boolean
  /** Thermal treatment: the energy performance of the installation, in % (deemed nil when irregular). */
  performancePercent?: number
  /** Thermal treatment: residues of an efficient sorting (L433-89), taxed under L433-90. */
  sortingResidue?: boolean
}

export interface WasteTaxLine {
  tonnes: number
  taxed: boolean
  rateGiven: boolean
  rateCents: number
  surchargeCents: number
  /** tonnes × (rate + surcharge); null when the rate or the surcharge is indexed (not in the text). */
  amountCents: number | null
}

/** The tax on the storage (CIBS art. L433-45, L433-57, L433-58) or the thermal treatment (L433-74, L433-86, L433-88, L433-90) of waste on `asOf`, operation by operation. */
export function wasteTaxOf(input: { asOf: string; kind: 'storage' | 'thermal'; operations: WasteTaxOperation[] }): { lines: WasteTaxLine[]; totalCents: number; complete: boolean; sources: TextSource[] } | null {
  const { asOf } = input
  const d = date(asOf)
  const storage = input.kind === 'storage'
  if (!textInForce(storage ? L45 : L74, asOf)) return null
  const used = new Map<string, TextSource | null>([[storage ? 'L433-45' : 'L433-74', textSource(storage ? 'CIBS, art. L433-45' : 'CIBS, art. L433-74', storage ? L45 : L74, asOf)]])
  const cite = (n: string, m: Parameters<typeof textSource>[1]) => {
    if (!used.has(n)) used.set(n, textSource(`CIBS, art. ${n}`, m, asOf))
  }
  const lines: WasteTaxLine[] = []
  for (const o of input.operations) {
    const tonnes = quantityOf(o.tonnes, 'tonnes')
    const irregular = o.irregular ?? false
    const op = o.transfer ? 'TransfertTransfrontalier' : 'Reception'
    const exempteeIn = (o.exempt ?? false) && !irregular
    const taxed = storage ? L45.operationTaxee({ dateAppreciationIn: d, operationIn: L45.Operation[op](UNIT), exempteeIn }).taxee : L74.operationTaxee({ dateAppreciationIn: d, operationIn: L74.Operation[op](UNIT), exempteeIn }).taxee
    let rate: { quotite: Decimal; tarifDonne: boolean }
    let surcharge: { majoration: Decimal; majorationDonnee: boolean }
    if (storage) {
      rate = L57.tarifStockage({ dateAppreciationIn: d, dangereuxIn: o.hazardous ?? false })
      cite('L433-57', L57)
      surcharge = L58.majoration({ dateAppreciationIn: d, irreguliereIn: irregular })
      cite('L433-58', L58)
    } else {
      if ((o.sortingResidue ?? false) && !irregular && !(o.hazardous ?? false) && (o.performancePercent ?? 0) >= 70) {
        rate = L90.tarifResidusDeTri({ dateAppreciationIn: d })
        cite('L433-90', L90)
      } else {
        const performance = irregular ? 0 : quantityOf(o.performancePercent ?? 0, 'performancePercent')
        rate = L86.tarifTraitementThermique({ dateAppreciationIn: d, dangereuxIn: o.hazardous ?? false, performanceIn: decimal(performance) })
        cite('L433-86', L86)
      }
      surcharge = L88.majoration({ dateAppreciationIn: d, irreguliereIn: irregular })
      cite('L433-88', L88)
    }
    const rateCents = rateCentsOf(rate.quotite)
    const surchargeCents = rateCentsOf(surcharge.majoration)
    const given = rate.tarifDonne && surcharge.majorationDonnee
    lines.push({ tonnes, taxed, rateGiven: given, rateCents: taxed ? rateCents : 0, surchargeCents: taxed ? surchargeCents : 0, amountCents: !taxed ? 0 : given ? amountOf(tonnes, rateCents + surchargeCents) : null })
  }
  const totalCents = lines.reduce((s, l) => s + (l.amountCents ?? 0), 0)
  if (!Number.isSafeInteger(totalCents)) throw new RangeError('Waste tax total out of the safe integer range')
  return { lines, totalCents, complete: lines.every((l) => l.amountCents !== null), sources: [...used.values()].filter((s): s is TextSource => s !== null) }
}

export interface TgapInstalmentComponent {
  component: TgapComponent
  /** Amount of the component that became due in the previous year. */
  previousYearCents: number
  /** The payer reduces the value of the component (art. 6, III) to this amount. */
  reducedToCents?: number
  /** Amount finally due for the component, once known (to check the reduction). */
  finalCents?: number
}

/**
 * The instalment of the TGAP paid in `year` (décret n° 2020-442, art. 5 to 7): the number of instalments, its
 * amount (the previous year's amounts raised by `inflationRate`, the rate of the 1 bis of 266 nonies then 299
 * quater, not in the text), the reductions and their penalty base, its day by the VAT regime. `asOf` is the day of
 * the payment.
 */
export function tgapInstalmentOf(input: { asOf: string; year: number; vatRegime: 'normal' | 'simplified' | 'none'; inflationRate: number; components: TgapInstalmentComponent[]; cessationBeforeInstalment?: boolean }) {
  const { asOf } = input
  const d = date(asOf)
  if (!textInForce(D6, asOf)) return null
  if (!Number.isInteger(input.year)) throw new RangeError(`year must be a whole year, got ${input.year}`)
  if (!Number.isFinite(input.inflationRate) || input.inflationRate < 0) throw new RangeError(`inflationRate must be a number at least 0, got ${input.inflationRate}`)
  const n = D5.nombreDAcomptes({ dateAppreciationIn: d, cessationAvantLaDateDeLAcompteIn: input.cessationBeforeInstalment ?? false })
  const r = D6.acompte({
    dateAppreciationIn: d,
    tauxDu1BisIn: decimal(input.inflationRate),
    composantesIn: input.components.map((c) => ({
      montantAnneePrecedente: money(c.previousYearCents, 'previousYearCents'),
      porteSurLesHuiles: c.component === 'lubricants',
      minoree: c.reducedToCents !== undefined,
      valeurMinoree: money(c.reducedToCents ?? 0, 'reducedToCents'),
      montantFinalementDu: money(c.finalCents ?? 0, 'finalCents'),
    })),
  })
  const v = D7.versementDeLAcompte({ dateAppreciationIn: d, anneeIn: integer(input.year), regimeIn: { normal: D7.Regime.ReelNormal, simplified: D7.Regime.ReelSimplifie, none: D7.Regime.AutresCas }[input.vatRegime](UNIT) })
  const none = n.nombreDAcomptes === BigInt(0)
  const label = 'Décret n° 2020-442 du 16 avril 2020, art.'
  const sources = [versionSource(`${label} 5`, D5.versions, n.texte.tag), versionSource(`${label} 6`, D6.versions, r.texte.tag), versionSource(`${label} 7`, D7.versions, v.texte.tag)].filter((s): s is TextSource => s !== null)
  return {
    count: Number(n.nombreDAcomptes),
    establishedAtOnce: n.etablieImmediatement,
    fallbackDays: Number(n.delaiADefautEnJours),
    lines: r.valeurs.map((x, i) => ({ component: input.components[i]!.component, valueCents: cents(x.valeur), counted: x.compteDansLAcompte, paidCents: none ? 0 : cents(x.verse), reductionAdmitted: x.minorationAdmise, penaltyBaseCents: none ? 0 : cents(x.baseDesPenalites) })),
    instalmentCents: none ? 0 : cents(r.acompte),
    withoutReductionCents: none ? 0 : cents(r.acompteSansMinoration),
    dueBy: isoDate(v.dateLimite),
    /** False for the normal regime: the day is the one of the VAT return filed in October (dueBy is then 31 October). */
    dayFixed: v.dateFixee,
    with: ({ AnnexeALaDeclarationDeSeptembre: 'september-vat-return-annex', FormulaireAvantLaDateLimiteDeLaDeclarationDOctobre: 'form-by-october-vat-return-deadline', FormulaireADate: 'form-by-date' } as const)[v.modalite.tag],
    sources,
  }
}

/**
 * How the tax on waste due on `asOf` is declared and paid (CIBS, from 1 March 2026): by instalments a decree sets
 * (L433-70, L433-103, L172-3, not held), on the common return of the period of the payer's regime (D161-27) due on
 * the day of A161-28 (`periodEnd`, its last day; `filingDay` 15 to 24 for the monthly or quarterly regime,
 * `exerciceEnd` for the simplified one).
 */
export function wasteTaxCalendarOf(input: { asOf: string; kind: 'storage' | 'thermal'; regime: CibsWasteRegime; periodEnd: string; exerciceEnd?: string; filingDay?: number }): { paidByInstalments: boolean; instalmentsByRegulation: boolean; period: 'calendar_month' | 'calendar_quarter' | 'calendar_year' | 'exercice'; dueOn: string | null; sources: TextSource[] } | null {
  const { asOf } = input
  const d = date(asOf)
  const m = input.kind === 'storage' ? L70 : L103
  if (!textInForce(m, asOf)) return null
  const pay = m.paiement({ dateAppreciationIn: d })
  const G = CibsD16127.Regime
  const p = optional(CibsD16127.periodeDeclarative({ dateAppreciationIn: d, regimeIn: { monthly: G.Mensuel, quarterly: G.Trimestriel, agricultural: G.Agricole, simplified: G.Simplifie, annual: G.Annuel }[input.regime](UNIT), periodePropreIn: false }).periode)
  if (p === null || p.tag === 'PeriodePropre') return null
  const period = ({ MoisCivil: 'calendar_month', TrimestreCivil: 'calendar_quarter', AnneeCivile: 'calendar_year', ExerciceComptable: 'exercice' } as const)[p.tag]
  const sources = [...textSources(asOf, [[input.kind === 'storage' ? 'CIBS, art. L433-70' : 'CIBS, art. L433-103', m]]), CIBS_L172_3, ...textSources(asOf, [['CIBS, art. D161-27', CibsD16127]])]
  let dueOn: string | null = null
  if (textInForce(CibsA16128, asOf)) {
    const needsDay = input.regime === 'monthly' || input.regime === 'quarterly' || (input.regime === 'agricultural' && period === 'calendar_month')
    if (needsDay && !(Number.isInteger(input.filingDay) && input.filingDay! >= 15 && input.filingDay! <= 24)) throw new TypeError('filingDay (15 to 24) is required for this regime and period')
    const needsExercice = input.regime === 'simplified' || (input.regime === 'agricultural' && (period === 'calendar_year' || period === 'exercice'))
    if (needsExercice && input.exerciceEnd === undefined) throw new TypeError('exerciceEnd is required for this regime and period')
    const R = CibsA16128.Regime
    const P = CibsA16128.Periode
    const r = CibsA16128.echeanceDeclarative({
      dateAppreciationIn: d,
      regimeIn: { monthly: R.MensuelOuTrimestriel, quarterly: R.MensuelOuTrimestriel, agricultural: R.Agricole, simplified: R.Simplifie, annual: R.Annuel }[input.regime](UNIT),
      periodeIn: { calendar_month: P.MoisCivil, calendar_quarter: P.TrimestreCivil, calendar_year: P.AnneeCivile, exercice: P.AutrePeriode }[period](UNIT),
      finPeriodeIn: date(input.periodEnd),
      clotureExerciceIn: date(needsExercice ? input.exerciceEnd! : input.periodEnd),
      jourA161_29In: integer(needsDay ? input.filingDay! : 15),
    })
    dueOn = isoOrNull(r.echeance)
    sources.push(...textSources(asOf, [['CIBS, art. A161-28', CibsA16128]]))
  }
  return { paidByInstalments: pay.parAcomptes, instalmentsByRegulation: pay.parAcomptes, period, dueOn, sources }
}
