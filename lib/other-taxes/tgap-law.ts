/**
 * The TGAP and the taxes on waste from the compiled modules of @kledg/law,
 * as Kledg reads them (tgap.ts, tgap-kinds.ts, the deadline summaries). Pure,
 * client-safe. The day (asOf) is the day of the taxable event; amounts in
 * cents. Each function gives null when no text is held that day.
 *
 * The TGAP is read on the day by Cgi_299, Cgi_299_quater and Cgi_299_septies
 * (the customs code before 31 March 2026, the CGI after, the 2026 rates of the
 * arrêté du 13 décembre 2022 when the code gives none); the tax on waste by
 * Cibs_l433_56 and Cibs_l433_85.
 *
 * LAW-IN-KLEDG: the return of the tax on waste, CIBS art. L433-70 and
 * L433-103 with the period of D161-27 and the due date of A161-28
 * (wasteTaxCalendarOf).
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
import * as L56 from '@kledg/law/Cibs_l433_56'
import * as L57 from '@kledg/law/Cibs_l433_57'
import * as L58 from '@kledg/law/Cibs_l433_58'
import * as L70 from '@kledg/law/Cibs_l433_70'
import * as L74 from '@kledg/law/Cibs_l433_74'
import * as L85 from '@kledg/law/Cibs_l433_85'
import * as L86 from '@kledg/law/Cibs_l433_86'
import * as L88 from '@kledg/law/Cibs_l433_88'
import * as L89 from '@kledg/law/Cibs_l433_89'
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
const noniesOf = (op: TgapOperation) => Nonies.Operation[NONIES[op]](UNIT)

const SEXIES_COMPONENT: Record<string, TgapComponent> = {
  ReceptionDechets: 'waste-reception', TransfertDechets: 'waste-transfer', DechetsRadioactifsMetalliques: 'radioactive-metallic-waste',
  Emissions: 'emissions', Lubrifiants: 'lubricants', Lessives: 'washing-products', MateriauxExtraction: 'extraction-materials',
}
const SEXIES: Record<TgapComponent, keyof typeof Sexies.Composante> = {
  'waste-reception': 'ReceptionDechets', 'waste-transfer': 'TransfertDechets', 'radioactive-metallic-waste': 'DechetsRadioactifsMetalliques',
  emissions: 'Emissions', lubricants: 'Lubrifiants', 'washing-products': 'Lessives', 'extraction-materials': 'MateriauxExtraction',
}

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
  const r = Cgi299.redevableALaDate({ dateAppreciationIn: date(asOf), composanteIn: Sexies.Composante[SEXIES[input.component]](UNIT), activiteIn: input.active, auDelaDesSeuilsIn: input.aboveThresholds ?? false, dechetsPropresIn: input.ownWasteOnly ?? false })
  if (r.code.tag === 'AucunCodeTgap') return null
  const sources = r.code.tag === 'CodeGeneralDesImpots' ? textSources(asOf, [['CGI, art. 299', Cgi299]]) : textSources(asOf, [['C. douanes, art. 266 sexies', Sexies]])
  return { componentProvided: r.composantePrevue, liable: r.redevable, sources }
}

/** The article of the arrêté du 13 décembre 2022 that states the 2026 rate of an operation (art. 10-13, 10-14, 10-16), for its citation. */
function statedRateSource(d: CDate, op: TgapOperation): TextSource | null {
  const label = 'Arrêté du 13 décembre 2022 constatant divers tarifs, art.'
  for (const [m, n] of [[A1013, '10-13'], [A1014, '10-14'], [A1016, '10-16']] as const) {
    const r = m.tarifDeLAnnee({ dateAppreciationIn: d, operationIn: noniesOf(op) })
    if (r.constate) return versionSource(`${label} ${n}`, m.versions, r.texte.tag)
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
  const tarif = (op: TgapOperation) => Cgi299Quater.tarifALaDate({ dateAppreciationIn: d, operationIn: noniesOf(op) })
  const code = tarif('storage-other')
  if (code.code.tag === 'AucunCodeDuTarif') return null
  const sources: TextSource[] = code.code.tag === 'Article299Quater' ? textSources(asOf, [['CGI, art. 299 quater', Cgi299Quater]]) : textSources(asOf, [['C. douanes, art. 266 nonies', Nonies]])
  const lines: TgapLine[] = []
  // The annual minimum per waste installation (266 nonies only; 0 under the CGI)
  const minimumPerInstallationCents = cents(code.montantMinimal)
  for (const c of input.components) {
    const quantity = quantityOf(c.quantity, 'quantity')
    const r = tarif(c.operation)
    if (r.tarifConstateParLArrete) {
      const source = statedRateSource(d, c.operation)
      if (source) sources.push(source)
    }
    const rateCents = rateCentsOf(r.quotite)
    lines.push({ operation: c.operation, quantity, provided: r.prevu, rateGiven: r.tarifDonne, rateCents, unit: r.unite.tag === 'Kilogramme' ? 'kilogram' : 'tonne', amountCents: r.tarifDonne ? amountOf(quantity, rateCents) : null, baseAmountCents: amountOf(quantity, rateCentsOf(r.quotiteDuCode)) })
  }
  const totalCents = lines.reduce((s, l) => s + (l.amountCents ?? 0), 0)
  if (!Number.isSafeInteger(totalCents)) throw new RangeError('TGAP total out of the safe integer range')
  return { lines, totalCents, complete: lines.every((l) => l.provided && l.rateGiven), minimumPerInstallationCents, sources }
}

/** The components of the TGAP an operation belongs to on `asOf` and whether the table has a rate for it (C. douanes art. 266 nonies, then CGI art. 299 quater). */
export function tgapOperationComponentsOf(asOf: string, operation: TgapOperation): { components: TgapComponent[]; provided: boolean } | null {
  const r = Cgi299Quater.tarifALaDate({ dateAppreciationIn: date(asOf), operationIn: noniesOf(operation) })
  if (r.code.tag === 'AucunCodeDuTarif') return null
  return { components: r.composantes.map((c) => SEXIES_COMPONENT[c.tag]!), provided: r.prevu }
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
  const regime = { normal: Undecies.RegimeTva.ReelNormal, simplified: Undecies.RegimeTva.ReelSimplifie, none: Undecies.RegimeTva.AutreCas }[input.vatRegime]
  const r = Cgi299Septies.declarationALaDate({ dateAppreciationIn: date(asOf), regimeTvaIn: regime(UNIT), dechetsIn: input.waste ?? false })
  if (r.code.tag === 'AucunCodeDeLaDeclaration') return null
  const ret = ({ DeclarationAnnuelle: 'annual-tgap-return', TvaAvril: 'vat-return-april', TvaPremierTrimestreOuAvril: 'vat-return-q1-or-april', TvaAnnuelle: 'vat-annual-return', ServiceDeRecouvrement: 'collection-office' } as const)[r.support.tag]
  const sources = r.code.tag === 'Article299Septies' ? textSources(asOf, [['CGI, art. 299 septies', Cgi299Septies]]) : textSources(asOf, [['C. douanes, art. 266 undecies', Undecies]])
  return { return: ret, dueOn: isoOrNull(r.dateLimite), instalmentsDueOn: r.acomptes.map(isoDate), maxInstalments: Number(r.nombreMaximalAcomptes), instalmentsByRegulation: r.acomptesReglementaires, sources }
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
    const common = { dateAppreciationIn: d, transfertTransfrontalierIn: o.transfer ?? false, dangereuxIn: o.hazardous ?? false, irreguliereIn: irregular, exempteeIn: o.exempt ?? false, masseIn: decimal(tonnes) }
    let r: L56.TaxeDUneOperation
    if (storage) {
      r = L56.taxeDUneOperation(common)
      cite('L433-57', L57)
      cite('L433-58', L58)
    } else {
      const performance = quantityOf(o.performancePercent ?? 0, 'performancePercent')
      // `sortingResidue` says the waste is the residue of an efficient sorting burnt in an installation authorised for non-hazardous waste
      const residue = { installationDeDechetsNonDangereuxIn: true, residuDeTriPerformantIn: o.sortingResidue ?? false }
      r = L85.taxeDUneOperation({ ...common, performanceIn: decimal(performance), ...residue })
      const l90 = L89.residuDeTriPerformant({ dateAppreciationIn: d, ...residue, dechetNonDangereuxIn: !(o.hazardous ?? false), performanceIn: decimal(irregular ? 0 : performance), irreguliereIn: irregular }).tarifDeLArticleL433_90
      if (l90) cite('L433-90', L90)
      else cite('L433-86', L86)
      cite('L433-88', L88)
    }
    lines.push({ tonnes, taxed: r.taxee, rateGiven: r.montantDonne, rateCents: rateCentsOf(r.tarif), surchargeCents: rateCentsOf(r.majoration), amountCents: r.montantDonne ? cents(r.montant) : null })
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
