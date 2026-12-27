/**
 * The TGAP and the taxes on waste from the compiled modules of @kledg/law,
 * as Kledg reads them (tgap.ts, tgap-kinds.ts, the deadline summaries). Pure,
 * client-safe. The day (asOf) is the day of the taxable event; amounts in
 * cents. Each function gives null when no text is held that day.
 *
 * The TGAP is read on the day by Cgi_299, Cgi_299_quater and Cgi_299_septies
 * (the customs code before 31 March 2026, the CGI after, the 2026 rates of the
 * arrêté du 13 décembre 2022 when the code gives none); the tax on waste by
 * Cibs_l433_56 and Cibs_l433_85, its return and due date by the `calendrier`
 * of Cibs_l433_70 and Cibs_l433_103 (wasteTaxCalendarOf).
 */

import * as Arrete_2022_12_13_820130_10_13 from '@kledg/law/Arrete_2022_12_13_820130_10_13'
import * as Arrete_2022_12_13_820130_10_14 from '@kledg/law/Arrete_2022_12_13_820130_10_14'
import * as Arrete_2022_12_13_820130_10_16 from '@kledg/law/Arrete_2022_12_13_820130_10_16'
import * as Cgi_299 from '@kledg/law/Cgi_299'
import * as Cgi_299_quater from '@kledg/law/Cgi_299_quater'
import * as Cgi_299_septies from '@kledg/law/Cgi_299_septies'
import * as Cibs_a161_28 from '@kledg/law/Cibs_a161_28'
import * as Cibs_l172_3 from '@kledg/law/Cibs_l172_3'
import * as Cibs_d161_27 from '@kledg/law/Cibs_d161_27'
import * as Cibs_l433_45 from '@kledg/law/Cibs_l433_45'
import * as Cibs_l433_56 from '@kledg/law/Cibs_l433_56'
import * as Cibs_l433_57 from '@kledg/law/Cibs_l433_57'
import * as Cibs_l433_58 from '@kledg/law/Cibs_l433_58'
import * as Cibs_l433_70 from '@kledg/law/Cibs_l433_70'
import * as Cibs_l433_74 from '@kledg/law/Cibs_l433_74'
import * as Cibs_l433_85 from '@kledg/law/Cibs_l433_85'
import * as Cibs_l433_86 from '@kledg/law/Cibs_l433_86'
import * as Cibs_l433_88 from '@kledg/law/Cibs_l433_88'
import * as Cibs_l433_89 from '@kledg/law/Cibs_l433_89'
import * as Cibs_l433_90 from '@kledg/law/Cibs_l433_90'
import * as Cibs_l433_103 from '@kledg/law/Cibs_l433_103'
import * as Decret_2020_442_5 from '@kledg/law/Decret_2020_442_5'
import * as Decret_2020_442_6 from '@kledg/law/Decret_2020_442_6'
import * as Decret_2020_442_7 from '@kledg/law/Decret_2020_442_7'
import * as Douanes_266_sexies from '@kledg/law/Douanes_266_sexies'
import * as Douanes_266_nonies from '@kledg/law/Douanes_266_nonies'
import * as Douanes_266_undecies from '@kledg/law/Douanes_266_undecies'
import { UNIT, cents, date, decimal, integer, isoDate, money, optional, textInForce, type CDate, type Decimal, type Option, decimalOf } from '@kledg/law/valeurs'
import { textSource, textSources, versionSource, type TextSource } from '@/lib/law/text-source'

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

const NONIES: Record<TgapOperation, keyof typeof Douanes_266_nonies.Operation> = {
  'storage-iso14001': 'StockageIso14001', 'storage-biogas': 'StockageBiogaz', 'storage-bioreactor': 'StockageBioreacteur', 'storage-biogas-bioreactor': 'StockageBiogazBioreacteur', 'storage-other': 'StockageAutre',
  'incineration-iso50001': 'IncinerationIso50001', 'incineration-nox': 'IncinerationNox', 'incineration-efficiency': 'IncinerationRendement', 'incineration-iso50001-nox': 'IncinerationIso50001Nox',
  'incineration-iso50001-efficiency': 'IncinerationIso50001Rendement', 'incineration-nox-efficiency': 'IncinerationNoxRendement', 'incineration-iso50001-nox-efficiency': 'IncinerationIso50001NoxRendement',
  'incineration-sorting-residues': 'IncinerationTriPerformant', 'incineration-other': 'IncinerationAutre', 'hazardous-thermal': 'DangereuxTraitementThermique', 'hazardous-storage': 'DangereuxStockage',
  'sulphur-oxides': 'OxydesDeSoufre', 'hydrochloric-acid': 'AcideChlorhydrique', 'nitrous-oxide': 'ProtoxydeDAzote', 'nitrogen-oxides': 'OxydesDAzote', 'volatile-organic-compounds': 'ComposesOrganiquesVolatils', dust: 'Poussieres',
  arsenic: 'Arsenic', selenium: 'Selenium', mercury: 'Mercure', benzene: 'Benzene', 'polycyclic-aromatic-hydrocarbons': 'HydrocarburesAromatiquesPolycycliques', lead: 'Plomb', zinc: 'Zinc', chromium: 'Chrome',
  copper: 'Cuivre', nickel: 'Nickel', cadmium: 'Cadmium', vanadium: 'Vanadium', lubricants: 'Lubrifiants', 'washing-phosphate-under-5': 'LessivesMoinsDe5', 'washing-phosphate-5-to-30': 'LessivesDe5A30',
  'washing-phosphate-over-30': 'LessivesPlusDe30', 'extraction-materials': 'MateriauxExtraction',
}
const noniesOf = (op: TgapOperation) => Douanes_266_nonies.Operation[NONIES[op]](UNIT)

const SEXIES_COMPONENT: Record<string, TgapComponent> = {
  ReceptionDechets: 'waste-reception', TransfertDechets: 'waste-transfer', DechetsRadioactifsMetalliques: 'radioactive-metallic-waste',
  Emissions: 'emissions', Lubrifiants: 'lubricants', Lessives: 'washing-products', MateriauxExtraction: 'extraction-materials',
}
const SEXIES: Record<TgapComponent, keyof typeof Douanes_266_sexies.Composante> = {
  'waste-reception': 'ReceptionDechets', 'waste-transfer': 'TransfertDechets', 'radioactive-metallic-waste': 'DechetsRadioactifsMetalliques',
  emissions: 'Emissions', lubricants: 'Lubrifiants', 'washing-products': 'Lessives', 'extraction-materials': 'MateriauxExtraction',
}

const rateCentsOf = (d: Decimal): number => Math.round(decimalOf(d) * 100)
const isoOrNull = (d: Option<CDate>): string | null => {
  const v = optional(d)
  return v === null ? null : isoDate(v)
}

/** Whether a person owes the TGAP for a component on `asOf` (C. douanes art. 266 sexies, then CGI art. 299). */
export function tgapLiabilityOf(input: { asOf: string; component: TgapComponent; active: boolean; aboveThresholds?: boolean; ownWasteOnly?: boolean }): { componentProvided: boolean; liable: boolean; sources: TextSource[] } | null {
  const { asOf } = input
  const r = Cgi_299.redevableALaDate({ dateAppreciationIn: date(asOf), composanteIn: Douanes_266_sexies.Composante[SEXIES[input.component]](UNIT), activiteIn: input.active, auDelaDesSeuilsIn: input.aboveThresholds ?? false, dechetsPropresIn: input.ownWasteOnly ?? false })
  if (r.code.tag === 'AucunCodeTgap') return null
  const sources = r.code.tag === 'CodeGeneralDesImpots' ? textSources(asOf, [['CGI, art. 299', Cgi_299]]) : textSources(asOf, [['C. douanes, art. 266 sexies', Douanes_266_sexies]])
  return { componentProvided: r.composantePrevue, liable: r.redevable, sources }
}

/** The article of the arrêté du 13 décembre 2022 that states the 2026 rate of an operation (art. 10-13, 10-14, 10-16), for its citation. */
function statedRateSource(d: CDate, op: TgapOperation): TextSource | null {
  const label = 'Arrêté du 13 décembre 2022 constatant divers tarifs, art.'
  for (const [m, n] of [[Arrete_2022_12_13_820130_10_13, '10-13'], [Arrete_2022_12_13_820130_10_14, '10-14'], [Arrete_2022_12_13_820130_10_16, '10-16']] as const) {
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

/** The TGAP of the operations on `asOf` (C. douanes art. 266 nonies, then CGI art. 299 quater), line by line, and the annual minimum per waste installation. Quantities are at least 0 (checked by the schema of the facts). */
export function tgapOf(input: { asOf: string; components: { operation: TgapOperation; quantity: number }[] }): { lines: TgapLine[]; totalCents: number; complete: boolean; minimumPerInstallationCents: number; sources: TextSource[] } | null {
  const { asOf } = input
  const d = date(asOf)
  const r = Cgi_299_quater.tgapALaDate({ dateAppreciationIn: d, operationsIn: input.components.map((c) => ({ operation: noniesOf(c.operation), quantite: decimal(c.quantity) })) })
  if (r.code.tag === 'AucunCodeDuTarif') return null
  const sources: TextSource[] = r.code.tag === 'Article299Quater' ? textSources(asOf, [['CGI, art. 299 quater', Cgi_299_quater]]) : textSources(asOf, [['C. douanes, art. 266 nonies', Douanes_266_nonies]])
  const lines: TgapLine[] = r.lignes.map((l, i) => {
    const { operation, quantity } = input.components[i]!
    if (l.tarifConstateParLArrete) {
      const source = statedRateSource(d, operation)
      if (source) sources.push(source)
    }
    return { operation, quantity, provided: l.prevu, rateGiven: l.tarifDonne, rateCents: rateCentsOf(l.quotite), unit: l.unite.tag === 'Kilogramme' ? 'kilogram' : 'tonne', amountCents: l.montantDonne ? cents(l.montant) : null, baseAmountCents: cents(l.montantSurLaQuotiteDuCode) }
  })
  // The annual minimum per waste installation (266 nonies only; 0 under the CGI)
  return { lines, totalCents: cents(r.total), complete: r.complet, minimumPerInstallationCents: cents(r.montantMinimal), sources }
}

/** The components of the TGAP an operation belongs to on `asOf` and whether the table has a rate for it (C. douanes art. 266 nonies, then CGI art. 299 quater). */
export function tgapOperationComponentsOf(asOf: string, operation: TgapOperation): { components: TgapComponent[]; provided: boolean } | null {
  const r = Cgi_299_quater.tarifALaDate({ dateAppreciationIn: date(asOf), operationIn: noniesOf(operation) })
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
  const regime = { normal: Douanes_266_undecies.RegimeTva.ReelNormal, simplified: Douanes_266_undecies.RegimeTva.ReelSimplifie, none: Douanes_266_undecies.RegimeTva.AutreCas }[input.vatRegime]
  const r = Cgi_299_septies.declarationALaDate({ dateAppreciationIn: date(asOf), regimeTvaIn: regime(UNIT), dechetsIn: input.waste ?? false })
  if (r.code.tag === 'AucunCodeDeLaDeclaration') return null
  const ret = ({ DeclarationAnnuelle: 'annual-tgap-return', TvaAvril: 'vat-return-april', TvaPremierTrimestreOuAvril: 'vat-return-q1-or-april', TvaAnnuelle: 'vat-annual-return', ServiceDeRecouvrement: 'collection-office' } as const)[r.support.tag]
  const sources = r.code.tag === 'Article299Septies' ? textSources(asOf, [['CGI, art. 299 septies', Cgi_299_septies]]) : textSources(asOf, [['C. douanes, art. 266 undecies', Douanes_266_undecies]])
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

/** The tax on the storage (CIBS art. L433-45, L433-56 to L433-58) or the thermal treatment (L433-74, L433-85 to L433-90) of waste on `asOf`, operation by operation. Tonnes and performances are at least 0 (checked by the schema of the facts). */
export function wasteTaxOf(input: { asOf: string; kind: 'storage' | 'thermal'; operations: WasteTaxOperation[] }): { lines: WasteTaxLine[]; totalCents: number; complete: boolean; sources: TextSource[] } | null {
  const { asOf } = input
  const d = date(asOf)
  const storage = input.kind === 'storage'
  const common = (o: WasteTaxOperation) => ({ transfertTransfrontalier: o.transfer ?? false, dangereux: o.hazardous ?? false, irreguliere: o.irregular ?? false, exemptee: o.exempt ?? false, masse: decimal(o.tonnes) })
  // `sortingResidue` says the waste is the residue of an efficient sorting burnt in an installation authorised for non-hazardous waste
  const residue = (o: WasteTaxOperation) => ({ installationDeDechetsNonDangereux: true, residuDeTriPerformant: o.sortingResidue ?? false })
  const r = storage
    ? Cibs_l433_56.taxeDesOperations({ dateAppreciationIn: d, operationsIn: input.operations.map(common) })
    : Cibs_l433_85.taxeDesOperations({ dateAppreciationIn: d, operationsIn: input.operations.map((o) => ({ ...common(o), performance: decimal(o.performancePercent ?? 0), ...residue(o) })) })
  if (!r.applicable) return null
  const used = new Map<string, TextSource | null>([[storage ? 'L433-45' : 'L433-74', textSource(storage ? 'CIBS, art. L433-45' : 'CIBS, art. L433-74', storage ? Cibs_l433_45 : Cibs_l433_74, asOf)]])
  const cite = (n: string, m: Parameters<typeof textSource>[1]) => {
    if (!used.has(n)) used.set(n, textSource(`CIBS, art. ${n}`, m, asOf))
  }
  cite(storage ? 'L433-56' : 'L433-85', storage ? Cibs_l433_56 : Cibs_l433_85)
  for (const o of input.operations) {
    if (storage) {
      cite('L433-57', Cibs_l433_57)
      cite('L433-58', Cibs_l433_58)
      continue
    }
    // The article of the rate, for its citation: L433-90 for the residues of an efficient sorting, L433-86 otherwise
    const irregular = o.irregular ?? false
    const l90 = Cibs_l433_89.residuDeTriPerformant({ dateAppreciationIn: d, installationDeDechetsNonDangereuxIn: true, residuDeTriPerformantIn: o.sortingResidue ?? false, dechetNonDangereuxIn: !(o.hazardous ?? false), performanceIn: decimal(irregular ? 0 : (o.performancePercent ?? 0)), irreguliereIn: irregular }).tarifDeLArticleL433_90
    if (l90) cite('L433-90', Cibs_l433_90)
    else cite('L433-86', Cibs_l433_86)
    cite('L433-88', Cibs_l433_88)
  }
  // A line whose rate is indexed (not in the text) has no amount: montantDonne false
  const lines: WasteTaxLine[] = r.lignes.map((l, i) => ({ tonnes: input.operations[i]!.tonnes, taxed: l.taxee, rateGiven: l.montantDonne, rateCents: rateCentsOf(l.tarif), surchargeCents: rateCentsOf(l.majoration), amountCents: l.montantDonne ? cents(l.montant) : null }))
  return { lines, totalCents: cents(r.total), complete: r.complet, sources: [...used.values()].filter((s): s is TextSource => s !== null) }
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
  if (!textInForce(Decret_2020_442_6, asOf)) return null
  if (!Number.isInteger(input.year)) throw new RangeError(`year must be a whole year, got ${input.year}`)
  if (!Number.isFinite(input.inflationRate) || input.inflationRate < 0) throw new RangeError(`inflationRate must be a number at least 0, got ${input.inflationRate}`)
  const n = Decret_2020_442_5.nombreDAcomptes({ dateAppreciationIn: d, cessationAvantLaDateDeLAcompteIn: input.cessationBeforeInstalment ?? false })
  const r = Decret_2020_442_6.acompte({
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
  const v = Decret_2020_442_7.versementDeLAcompte({ dateAppreciationIn: d, anneeIn: integer(input.year), regimeIn: { normal: Decret_2020_442_7.Regime.ReelNormal, simplified: Decret_2020_442_7.Regime.ReelSimplifie, none: Decret_2020_442_7.Regime.AutresCas }[input.vatRegime](UNIT) })
  const none = n.nombreDAcomptes === BigInt(0)
  const label = 'Décret n° 2020-442 du 16 avril 2020, art.'
  const sources = [versionSource(`${label} 5`, Decret_2020_442_5.versions, n.texte.tag), versionSource(`${label} 6`, Decret_2020_442_6.versions, r.texte.tag), versionSource(`${label} 7`, Decret_2020_442_7.versions, v.texte.tag)].filter((s): s is TextSource => s !== null)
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
 * (L433-70, L433-103), within the bounds of L172-3 (`Cibs_l172_3.bornesDesAcomptes`: twelve at most, the first from
 * 1 January of the year before the return), on the common return of the period of the payer's regime (D161-27) due
 * on the day of A161-28 (`periodEnd`, its last day; `filingDay` 15 to 24 for the monthly or quarterly regime,
 * `exerciceEnd` for the simplified one).
 */
export function wasteTaxCalendarOf(input: { asOf: string; kind: 'storage' | 'thermal'; regime: CibsWasteRegime; periodEnd: string; exerciceEnd?: string; filingDay?: number }): { paidByInstalments: boolean; instalmentsByRegulation: boolean; maxInstalments: number | null; firstInstalmentFrom: string | null; period: 'calendar_month' | 'calendar_quarter' | 'calendar_year' | 'exercice'; dueOn: string | null; sources: TextSource[] } | null {
  const { asOf } = input
  const d = date(asOf)
  const m = input.kind === 'storage' ? Cibs_l433_70 : Cibs_l433_103
  if (!textInForce(m, asOf)) return null
  const G = Cibs_d161_27.Regime
  const regimeIn = { monthly: G.Mensuel, quarterly: G.Trimestriel, agricultural: G.Agricole, simplified: G.Simplifie, annual: G.Annuel }[input.regime](UNIT)
  // The period first, to ask only the inputs the due date of A161-28 needs
  const p = optional(Cibs_d161_27.periodeDeclarative({ dateAppreciationIn: d, regimeIn, periodePropreIn: false }).periode)
  if (p === null || p.tag === 'PeriodePropre') return null
  const period = ({ MoisCivil: 'calendar_month', TrimestreCivil: 'calendar_quarter', AnneeCivile: 'calendar_year', ExerciceComptable: 'exercice' } as const)[p.tag]
  const needsDay = input.regime === 'monthly' || input.regime === 'quarterly' || (input.regime === 'agricultural' && period === 'calendar_month')
  // The day itself (15 to 24) is asserted by A161-28; the deadline settings check the day typed
  if (needsDay && input.filingDay === undefined) throw new TypeError('filingDay is required for this regime and period')
  const needsExercice = input.regime === 'simplified' || (input.regime === 'agricultural' && (period === 'calendar_year' || period === 'exercice'))
  if (needsExercice && input.exerciceEnd === undefined) throw new TypeError('exerciceEnd is required for this regime and period')
  const calendar = (input.kind === 'storage' ? Cibs_l433_70.calendrier : Cibs_l433_103.calendrier)({
    dateAppreciationIn: d,
    regimeIn,
    finPeriodeIn: date(input.periodEnd),
    clotureExerciceIn: date(needsExercice ? input.exerciceEnd! : input.periodEnd),
    jourA161_29In: integer(needsDay ? input.filingDay! : 15),
  })
  const dueOn = isoOrNull(calendar.echeance)
  // The bounds of the instalments the decree sets, from the day of the return (the constatation of the tax)
  const bounds = calendar.parAcomptes && textInForce(Cibs_l172_3, asOf) ? Cibs_l172_3.bornesDesAcomptes({ dateAppreciationIn: d, jourDeReferenceIn: date(dueOn ?? input.periodEnd) }) : null
  const sources = [...textSources(asOf, [[input.kind === 'storage' ? 'CIBS, art. L433-70' : 'CIBS, art. L433-103', m], ['CIBS, art. L172-3', Cibs_l172_3], ['CIBS, art. D161-27', Cibs_d161_27]])]
  if (textInForce(Cibs_a161_28, asOf)) sources.push(...textSources(asOf, [['CIBS, art. A161-28', Cibs_a161_28]]))
  return {
    paidByInstalments: calendar.parAcomptes,
    instalmentsByRegulation: calendar.parAcomptes,
    maxInstalments: bounds ? Number(bounds.nombreMaximalDAcomptes) : null,
    firstInstalmentFrom: bounds ? isoDate(bounds.premiereEcheancePossible) : null,
    period,
    dueOn,
    sources,
  }
}
