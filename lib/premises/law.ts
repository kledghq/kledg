/**
 * The taxes of premises that are not local direct taxes, from the compiled
 * modules of @kledg/law: the TASCOM (loi n° 72-657 art. 3 and 4, décret n°
 * 95-85 art. 1 and 3), the tax on commercial wasteland (CGI art. 1530) and
 * the taxe d'aménagement with the taxe d'archéologie préventive (CGI art.
 * 1635 quater G to P, 235 ter ZG). Pure, client-safe; amounts in cents;
 * null when a text the result needs holds no version that day.
 */

import * as Cgi_1530 from '@kledg/law/Cgi_1530'
import * as Cgi_1635_quater_g from '@kledg/law/Cgi_1635_quater_g'
import * as Cgi_1635_quater_h from '@kledg/law/Cgi_1635_quater_h'
import * as Cgi_1635_quater_i from '@kledg/law/Cgi_1635_quater_i'
import * as Cgi_1635_quater_l from '@kledg/law/Cgi_1635_quater_l'
import * as Cgi_1635_quater_m from '@kledg/law/Cgi_1635_quater_m'
import * as Cgi_1635_quater_n from '@kledg/law/Cgi_1635_quater_n'
import * as Cgi_1635_quater_p from '@kledg/law/Cgi_1635_quater_p'
import * as Cgi_235_ter_zg from '@kledg/law/Cgi_235_ter_zg'
import * as Decret_95_85_1 from '@kledg/law/Decret_95_85_1'
import * as Decret_95_85_3 from '@kledg/law/Decret_95_85_3'
import * as Loi_72_657_3 from '@kledg/law/Loi_72_657_3'
import * as Loi_72_657_4 from '@kledg/law/Loi_72_657_4'
import { UNIT, absent, cents, date, decimal, decimalOf, integer, isoDate, money, percentOf, present, textInForce, type Decimal } from '@kledg/law/valeurs'
import { bpRate } from '@/lib/law/numbers'
import { textSource, textSources, type TextSource } from '@/lib/law/text-source'

const nonNegative = (x: number, name: string): Decimal => {
  if (!Number.isFinite(x) || x < 0) throw new RangeError(`${name} must be a number at least 0, got ${x}`)
  return decimal(String(x))
}
const bpOfRate = (d: Decimal): number => Math.round(decimalOf(d) * 10_000)

// ---------------------------------------------------------------- TASCOM

export interface TascomInput {
  /** Year of imposition (1 January). */
  year: number
  /** Retail sales area, closed and covered, at 31 December of the year before, in m². */
  salesAreaM2: number
  openedFrom1960: boolean
  /** Part of a network under one sign of more than 4 000 m² in all. */
  networkOver4000M2?: boolean
  /** Annual retail turnover excluding VAT, in cents. */
  turnoverCents: number
  carDealer?: boolean
  fuelSales?: boolean
  fuelPositions?: number
  /** Main trade in furniture, motor vehicles, farm machinery or building materials (décret, art. 3, A). */
  largeSurfaceTrade?: boolean
  priorityDistrict?: boolean
  /** Modulation coefficient voted by the commune or EPCI (default 1). */
  modulationCoefficient?: number
}

export interface Tascom {
  liable: boolean
  taxableAreaM2: number
  turnoverPerM2: number
  /** Rate per m², in euros, before the reductions. */
  ratePerM2: number
  reductionPercent: number
  baseCents: number
  modulatedCents: number
  /** 50 % increase above 2 500 m² (affected to the State). */
  additionalCents: number
  franchiseCents: number
  taxCents: number
  /** Declared (form 3350-SD) and paid before 15 June: last day. */
  deadline: string
  instalmentCents: number
  form: '3350-SD'
  sources: TextSource[]
}

/** The TASCOM of an establishment for a year. */
export function tascomOf(input: TascomInput): Tascom | null {
  const asOf = `${String(input.year).padStart(4, '0')}-01-01`
  if (!textInForce(Loi_72_657_3, asOf) || !textInForce(Loi_72_657_4, asOf)) return null
  const d = date(asOf)
  const r = Loi_72_657_3.taxe({
    dateAppreciationIn: d,
    surfaceDeVenteIn: nonNegative(input.salesAreaM2, 'salesAreaM2'),
    ouvertAPartirDe1960In: input.openedFrom1960,
    reseauDePlusDe4000MetresCarresIn: input.networkOver4000M2 ?? false,
    chiffreAffairesIn: money(input.turnoverCents, 'turnoverCents'),
    venteReparationAutomobileIn: input.carDealer ?? false,
    activiteCarburantsIn: input.fuelSales ?? false,
    positionsDeRavitaillementIn: integer(input.fuelPositions ?? 0, 'fuelPositions'),
    professionAGrandeSurfaceIn: input.largeSurfaceTrade ?? false,
    quartierPrioritaireIn: input.priorityDistrict ?? false,
    coefficientModulationIn: nonNegative(input.modulationCoefficient ?? 1, 'modulationCoefficient'),
  })
  const due = Loi_72_657_4.echeance({ dateAppreciationIn: d, taxeMajoreeIn: r.majorationAdditionnelle > BigInt(0), montantDeLaTaxeIn: r.taxe })
  return {
    liable: r.assujetti,
    taxableAreaM2: decimalOf(r.surfaceTaxable),
    turnoverPerM2: decimalOf(r.chiffreAffairesParMetreCarre),
    ratePerM2: decimalOf(r.taux),
    reductionPercent: percentOf(r.reduction),
    baseCents: cents(r.montantDeBase),
    modulatedCents: cents(r.montantModule),
    additionalCents: cents(r.majorationAdditionnelle),
    franchiseCents: cents(r.franchise),
    taxCents: cents(r.taxe),
    deadline: isoDate(due.dernierJour),
    instalmentCents: cents(due.acompte),
    form: '3350-SD',
    sources: textSources(asOf, [
      ['Loi n° 72-657 du 13 juillet 1972, art. 3', Loi_72_657_3],
      ['Loi n° 72-657 du 13 juillet 1972, art. 4', Loi_72_657_4],
      ['Décret n° 95-85 du 26 janvier 1995, art. 1', Decret_95_85_1],
      ['Décret n° 95-85 du 26 janvier 1995, art. 3', Decret_95_85_3],
    ]),
  }
}

// ---------------------------------------------------------------- commercial wasteland

export interface WastelandTaxInput {
  /** 1 January of the year of imposition. */
  asOf: string
  instituted: boolean
  valuedUnder1498: boolean
  yearsWithoutActivity: number
  unoccupied: boolean
  vacancyBeyondControl: boolean
  /** Rank of the year of imposition: 1, 2, 3 or more. */
  taxYearRank: number
  /** Increase coefficient voted, from 1 to 2 (default 1). */
  increaseCoefficient?: number
  /** The rental value of the property tax, in cents. */
  baseCents: number
}

/** The annual tax on commercial wasteland (CGI 1530): 10 %, 15 %, then 20 % of the rental value (times the voted coefficient). */
export function wastelandTaxOf(input: WastelandTaxInput): { due: boolean; ratePercent: number; taxCents: number; sources: TextSource[] } | null {
  const source = textSource('CGI, art. 1530', Cgi_1530, input.asOf)
  if (!source) return null
  const r = Cgi_1530.taxeFriches({
    dateAppreciationIn: date(input.asOf),
    institueeIn: input.instituted,
    evalueArticle1498In: input.valuedUnder1498,
    anneesSansActiviteIn: integer(input.yearsWithoutActivity, 'yearsWithoutActivity'),
    resteInoccupeIn: input.unoccupied,
    absenceIndependanteDeLaVolonteIn: input.vacancyBeyondControl,
    rangAnneeImpositionIn: integer(input.taxYearRank, 'taxYearRank'),
    coefficientMajorationIn: nonNegative(input.increaseCoefficient ?? 1, 'increaseCoefficient'),
    baseIn: money(input.baseCents, 'baseCents'),
  })
  return { due: r.due, ratePercent: r.due ? percentOf(r.taux) : 0, taxCents: r.due ? cents(r.taxe) : 0, sources: [source] }
}

// ---------------------------------------------------------------- taxe d'aménagement

export type DevelopmentTaxPremises = 'other' | 'assistedHousing' | 'mainResidence' | 'industrialWarehouseOrParking' | 'convertedHousing'

const PREMISES: Record<DevelopmentTaxPremises, keyof typeof Cgi_1635_quater_i.Locaux> = {
  other: 'AutresLocaux',
  assistedHousing: 'HabitationAidee',
  mainResidence: 'HabitationPrincipale',
  industrialWarehouseOrParking: 'IndustrielArtisanalEntrepotOuParc',
  convertedHousing: 'HabitationTransformee',
}

export interface DevelopmentTaxInput {
  /** Day the building permit was granted: the fait générateur, whose rules apply. */
  permitDate: string
  completionDate: string
  /** Completion recorded by a procès-verbal instead, and its day. */
  reportDate?: string
  ileDeFrance: boolean
  areaM2: number
  premises: DevelopmentTaxPremises
  communalRatePercent: number
  departmentalRatePercent: number
  regionRatePercent?: number
  affectsSubsoil: boolean
  archaeologyExempt?: boolean
  archaeologyFeeDeductedCents?: number
  /** Liable for the instalments (art. 1679 octies). */
  instalments?: boolean
}

export interface DevelopmentTax {
  valuePerM2Cents: number
  /** After the 50 % allowance of art. 1635 quater I. */
  reducedValuePerM2Cents: number
  baseCents: number
  ratesWithinBounds: boolean
  archaeologyTaxCents: number
  exigibleOn: string
  declarationDeadline: string
  instalmentDeclarationDeadline: string | null
  sources: TextSource[]
}

/** The base of the taxe d'aménagement, its taxe d'archéologie préventive, the rate bounds and the declaration deadline (90 days from completion). */
export function developmentTaxOf(input: DevelopmentTaxInput): DevelopmentTax | null {
  const exigibility = input.reportDate ?? input.completionDate
  const onPermit = [Cgi_1635_quater_h, Cgi_1635_quater_i, Cgi_1635_quater_m, Cgi_235_ter_zg] as const
  if (onPermit.some((m) => !textInForce(m, input.permitDate)) || !textInForce(Cgi_1635_quater_g, exigibility) || !textInForce(Cgi_1635_quater_p, exigibility)) return null
  const permit = date(input.permitDate)
  const completion = date(input.completionDate)
  const due = date(exigibility)
  const area = nonNegative(input.areaM2, 'areaM2')
  const value = Cgi_1635_quater_h.valeurForfaitaire({ dateAppreciationIn: permit, ileDeFranceIn: input.ileDeFrance, surfaceIn: area })
  const base = Cgi_1635_quater_i.assietteConstruction({ dateAppreciationIn: permit, ileDeFranceIn: input.ileDeFrance, surfaceIn: area, locauxIn: Cgi_1635_quater_i.Locaux[PREMISES[input.premises]](UNIT) })
  const rates = Cgi_1635_quater_m.limitesDesTaux({
    dateAppreciationIn: permit,
    tauxCommuneIn: nonNegative(input.communalRatePercent / 100, 'communalRatePercent'),
    tauxDepartementIn: nonNegative(input.departmentalRatePercent / 100, 'departmentalRatePercent'),
    tauxRegionIn: nonNegative((input.regionRatePercent ?? 0) / 100, 'regionRatePercent'),
  })
  const archaeology = Cgi_235_ter_zg.taxe({ dateAppreciationIn: permit, affecteLeSousSolIn: input.affectsSubsoil, exonereeIn: input.archaeologyExempt ?? false, assietteIn: base.assiette, redevanceDeduiteIn: money(input.archaeologyFeeDeductedCents ?? 0, 'archaeologyFeeDeductedCents') })
  const exigible = Cgi_1635_quater_g.exigibilite({ dateAppreciationIn: due, dateAchevementIn: completion, constateParProcesVerbalIn: input.reportDate !== undefined, dateProcesVerbalIn: due })
  const filing = Cgi_1635_quater_p.declaration({ dateAppreciationIn: due, dateExigibiliteIn: exigible.exigibleLe, redevableDesAcomptesIn: input.instalments ?? false, dateAutorisationIn: permit })
  return {
    valuePerM2Cents: cents(value.valeurParMetreCarre),
    reducedValuePerM2Cents: cents(base.valeurAbattue),
    baseCents: cents(base.assiette),
    ratesWithinBounds: rates.dansLesBornes,
    archaeologyTaxCents: cents(archaeology.taxe),
    exigibleOn: isoDate(exigible.exigibleLe),
    declarationDeadline: isoDate(filing.dateLimite),
    instalmentDeclarationDeadline: input.instalments ? isoDate(filing.dateLimiteAcomptes) : null,
    sources: [
      ...textSources(exigibility, [['CGI, art. 1635 quater G', Cgi_1635_quater_g]]),
      ...textSources(input.permitDate, [['CGI, art. 1635 quater H', Cgi_1635_quater_h], ['CGI, art. 1635 quater I', Cgi_1635_quater_i], ['CGI, art. 1635 quater M', Cgi_1635_quater_m]]),
      ...textSources(exigibility, [['CGI, art. 1635 quater P', Cgi_1635_quater_p]]),
      ...textSources(input.permitDate, [['CGI, art. 235 ter ZG', Cgi_235_ter_zg]]),
    ],
  }
}

export interface DevelopmentTaxAmountInput {
  permitDate: string
  baseCents: number
  /** Rate voted by the commune or the EPCI, in basis points; null or absent when no deliberation fixed it. */
  communalRateBp?: number | null
  /** Instituted de plein droit (CGI art. 1635 quater A, I, 1°): without a deliberation, 1 %. Default true. */
  instituteByRight?: boolean
  /** Communal rate raised by a motivated deliberation (art. 1635 quater N, up to 20 %). */
  raisedSector?: boolean
  departmentalRateBp: number
  regionalRateBp?: number
}

export interface DevelopmentTaxAmount {
  communalRateBp: number
  communalTaxCents: number
  departmentalTaxCents: number
  regionalTaxCents: number
  taxCents: number
  communalMinRateBp: number
  communalMaxRateBp: number
  departmentalMaxRateBp: number
  regionalMaxRateBp: number
  ratesWithinBounds: boolean
  sources: TextSource[]
}

/** The taxe d'aménagement of a construction: each part is the base by the rate voted (CGI 1635 quater L), with the bounds of the rates (M and N). */
export function developmentTaxAmountOf(input: DevelopmentTaxAmountInput): DevelopmentTaxAmount | null {
  const asOf = input.permitDate
  if (!textInForce(Cgi_1635_quater_l, asOf)) return null
  const communal = input.communalRateBp ?? null
  const r = Cgi_1635_quater_l.montantDeLaTaxe({
    dateAppreciationIn: date(asOf),
    assietteIn: money(input.baseCents, 'baseCents'),
    tauxCommuneVoteIn: communal === null ? absent : present(bpRate(communal, 'communalRateBp')),
    institutionDePleinDroitIn: input.instituteByRight ?? true,
    secteurMajoreIn: input.raisedSector ?? false,
    tauxDepartementIn: bpRate(input.departmentalRateBp, 'departmentalRateBp'),
    tauxRegionIn: bpRate(input.regionalRateBp ?? 0, 'regionalRateBp'),
  })
  return {
    communalRateBp: bpOfRate(r.tauxCommune),
    communalTaxCents: cents(r.partCommunale),
    departmentalTaxCents: cents(r.partDepartementale),
    regionalTaxCents: cents(r.partRegionale),
    taxCents: cents(r.taxe),
    communalMinRateBp: bpOfRate(r.tauxCommuneMinimal),
    communalMaxRateBp: bpOfRate(r.tauxCommuneMaximal),
    departmentalMaxRateBp: bpOfRate(r.tauxDepartementMaximal),
    regionalMaxRateBp: bpOfRate(r.tauxRegionMaximal),
    ratesWithinBounds: r.dansLesBornes,
    sources: textSources(asOf, [['CGI, art. 1635 quater L', Cgi_1635_quater_l], ['CGI, art. 1635 quater M', Cgi_1635_quater_m], ...(input.raisedSector ? ([['CGI, art. 1635 quater N', Cgi_1635_quater_n]] as const) : [])]),
  }
}
