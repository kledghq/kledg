/**
 * Rules of the premises on plain values. Pure and client-safe; amounts in
 * cents.
 *
 * - The declaration of rents DECLOYER (CGI art. 1498 bis; ann. IV art. 121
 *   quinquies-0 DC; docs/locaux-decloyer.md): which premises the company
 *   rents on 1 January of the year of filing, whether the declaration is
 *   due, whether anything changed since the year before, and the rent of
 *   each local.
 * - The real-estate taxes of a year (realEstateYear), each from its
 *   @kledg/law module: the taxe foncière of owned premises
 *   (Cgi_1400.redevable and Cgi_1415.faitsAuPremierJanvier), the taxe
 *   d'habitation on a furnished dwelling nobody has as main residence
 *   (Cgi_1407.assujettissement), the tax on vacant dwellings
 *   (Cgi_232.taxe, 2023 to 2026), the last day to pay each avis and the
 *   10 % surcharge (Cgi_1730.majoration), the declaration of the occupation
 *   of dwellings (Cgi_1418.declaration and Cgi_1770_terdecies.amende), the
 *   declaration of works within ninety days (Cgi_1406.declaration and
 *   Cgi_1729_c.amende), the tax on offices in Île-de-France
 *   (Cgi_231_ter.taxe) and the taxe de 3 % with its 2746 (Cgi_990_d to
 *   Cgi_990_g), the
 *   TASCOM of retail premises above 400 m² (tascomOf, loi n° 72-657 art. 3
 *   and 4), the tax on commercial wasteland (wastelandTaxOf, CGI
 *   art. 1530) and the taxe d'aménagement of works under a permit
 *   (developmentTaxOf, CGI art. 1635 quater A to P: its base, the
 *   archaeology tax and the declaration deadline; developmentTaxAmountOf, art.
 *   1635 quater L to N: each part, the total and the bounds of the rates).
 */

import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import * as Cgi_1400 from '@kledg/law/Cgi_1400'
import * as Cgi_1406 from '@kledg/law/Cgi_1406'
import * as Cgi_1407 from '@kledg/law/Cgi_1407'
import * as Cgi_1415 from '@kledg/law/Cgi_1415'
import * as Cgi_1418 from '@kledg/law/Cgi_1418'
import * as Cgi_1729_c from '@kledg/law/Cgi_1729_c'
import * as Cgi_1730 from '@kledg/law/Cgi_1730'
import * as Cgi_1770_terdecies from '@kledg/law/Cgi_1770_terdecies'
import * as Cgi_231_ter from '@kledg/law/Cgi_231_ter'
import * as Cgi_1498_bis from '@kledg/law/Cgi_1498_bis'
import * as Cgi_232 from '@kledg/law/Cgi_232'
import * as Cgi_990_d from '@kledg/law/Cgi_990_d'
import * as Cgi_990_e from '@kledg/law/Cgi_990_e'
import * as Cgi_990_f from '@kledg/law/Cgi_990_f'
import * as Cgi_990_g from '@kledg/law/Cgi_990_g'
import { UNIT, cents, date, decimal, decimalOf, integer, isoDate, money, percentOf, textInForce } from '@kledg/law/valeurs'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { listed, pcgCitation, type AccountRef } from '@/lib/accounting/pcg-labels'
import { developmentTaxAmountOf, developmentTaxOf, tascomOf, wastelandTaxOf } from './law'
import { addIsoDays, formatIsoDateFr } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import { declaredOccupancy, provisionalRollDate, type Occupancy } from './law-missing'
import { IDF_CATEGORIES, type IdfPremisesCategory, type PropertyRight, type RollNoticeTax } from './real-estate-kinds'
import type { PropertyChange, RealEstate, RollNotice } from './schemas'

export interface PremisesFacts {
  id: string
  occupancy: Occupancy
  startOn: string
  endOn: string | null
  /** Annual rent entered (charges and taxes excluded); null: read from the books. */
  annualRentCents: number | null
  rentAccountCode: string | null
}

/** Occupied on `day`: entered on or before it, not left before it. */
export const occupiedOn = (p: Pick<PremisesFacts, 'startOn' | 'endOn'>, day: string) => p.startOn <= day && (p.endOn === null || p.endOn >= day)

export type DecloyerStatus = 'required' | 'to-check' | 'not-required'

export interface DecloyerResult {
  status: DecloyerStatus
  /** Premises declared: rented on 1 January of the year of filing. */
  declared: string[]
  /** Premises to check (a domiciliation on 1 January). */
  toCheck: string[]
  /** The premises declared are the ones of the year before: nothing changed, the declaration is still due. */
  unchanged: boolean
  /** Filed on the return of results (CGI art. 1498 bis). */
  onResultsReturn: boolean
}

/**
 * The DECLOYER of the year of filing `year` (CGI art. 1498 bis,
 * `Cgi_1498_bis.declarationDesLoyers`): due every year, on the return of
 * results, for the premises rented on 1 January of that year. To check when none is recorded
 * as rented but a domiciliation is, or when the books show rents of
 * premises the year before (`booksRentCents`) and no premises is recorded.
 */
export function decloyerStatus(year: number, premises: PremisesFacts[], booksRentCents: number): DecloyerResult {
  const rentedOn = (day: string, count: number) => Cgi_1498_bis.declarationDesLoyers({ dateAppreciationIn: date(day), declarationDeResultatsIn: true, locauxLouesAu1erJanvierIn: integer(count) })
  const jan1 = isoDate(rentedOn(`${year}-06-30`, 0).jourDeLaLocation)
  const previous = isoDate(rentedOn(`${year - 1}-06-30`, 0).jourDeLaLocation)
  const atJan1 = premises.filter((p) => occupiedOn(p, jan1))
  const declared = atJan1.filter((p) => declaredOccupancy(p.occupancy) === 'declared').map((p) => p.id)
  const law = rentedOn(jan1, declared.length)
  const toCheck = atJan1.filter((p) => declaredOccupancy(p.occupancy) === 'to-check').map((p) => p.id)
  const before = premises.filter((p) => occupiedOn(p, previous) && declaredOccupancy(p.occupancy) === 'declared').map((p) => p.id)
  const unchanged = declared.length > 0 && declared.length === before.length && declared.every((id) => before.includes(id))
  const status: DecloyerStatus = law.aDeclarer ? 'required' : toCheck.length > 0 || (premises.length === 0 && booksRentCents > 0) ? 'to-check' : 'not-required'
  return { status, declared, toCheck, unchanged, onResultsReturn: law.surLaDeclarationDeResultats }
}

/**
 * The annual rent of each premises declared (ann. IV art. 121 quinquies-0
 * DC: the rent of the year of filing, charges and taxes excluded): the
 * amount entered, else the rent booked the year before on its account when
 * it is the only premises on that account (an estimate the user confirms),
 * else null.
 */
export function rentOf(p: PremisesFacts, declared: PremisesFacts[], booksByAccount: Map<string, number>, defaultAccount: string): { cents: number | null; origin: 'entered' | 'books' | 'missing' } {
  if (p.annualRentCents !== null) return { cents: p.annualRentCents, origin: 'entered' }
  const account = p.rentAccountCode ?? defaultAccount
  const sharing = declared.filter((d) => (d.rentAccountCode ?? defaultAccount) === account && d.annualRentCents === null)
  const books = [...booksByAccount.entries()].filter(([code]) => code.startsWith(account)).reduce((s, [, c]) => s + c, 0)
  if (sharing.length === 1 && books > 0) return { cents: books, origin: 'books' }
  return { cents: null, origin: 'missing' }
}

// ------------------------------------------------------------ real-estate taxes

export interface RealEstatePremises {
  id: string
  label: string
  occupancy: Occupancy
  startOn: string
  endOn: string | null
  realEstate: RealEstate | null
}

export interface RealEstateCompany {
  /** The day of the view: a deadline passed before it with nothing filed or paid bears its fine. */
  today: string
  /** Total of the balance sheet of the last exercice closed before 1 January (the French assets of CGI art. 990 E, 2°); null: no exercice closed yet. */
  totalAssetsCents: number | null
  /** Associés holding more than 1 % of the capital (named on the 2746, CGI art. 990 E, 3°). */
  associatesAbove1Percent: number
  /** Sales of goods (707) booked in the year before, the estimate of the retail turnover of the TASCOM when none is entered; null: not read. */
  salesOfGoodsPreviousYearCents?: number | null
}

/** The payment of an avis by roll (CGI art. 1730): the last day without the surcharge, from the avis when entered (else estimated), and the surcharge. */
export interface RollPayment {
  tax: RollNoticeTax
  amountCents: number | null
  assessedOn: string
  /** No avis entered: the roll date is the usual one (law-missing.ts provisionalRollDate). */
  estimated: boolean
  lastDayWithoutSurcharge: string
  paidOn: string | null
  ratePercent: number
  /** The 10 % surcharge: of a payment after the last day, or of an avis still unpaid after it (counted on the day of the view). */
  surchargeCents: number
}

export interface PropertyTaxLine {
  premisesId: string
  label: string
  forItsShare: boolean
  chargeAccount: AccountRef
  creditAccount: AccountRef
  payment: RollPayment | null
}

export interface HousingTaxLine {
  premisesId: string
  label: string
  payment: RollPayment | null
}

export interface VacancyTaxLine {
  premisesId: string
  label: string
  ratePercent: number
  /** From the rental value entered; null without it (the avis gives it). */
  taxCents: number | null
  payment: RollPayment | null
}

export interface OccupancyDeclaration {
  dueDate: string
  /** Dwellings whose occupation is to declare this year, with the day it was declared when it was. */
  premises: Array<{ premisesId: string; label: string; declaredOn: string | null }>
  finePerPremisesCents: number
  /** The fine of CGI art. 1770 terdecies once the day passed with dwellings undeclared. */
  fineCents: number
}

export interface PropertyChangeLine {
  premisesId: string
  premisesLabel: string
  index: number
  change: PropertyChange
  dueDate: string
  late: boolean
  /** A temporary exemption of taxe foncière motivated by the change applies again from this day (late filing). */
  exemptionResumesOn: string | null
  fineCents: number
}

export interface IdfOfficeTaxLine {
  premisesId: string
  label: string
  category: 'offices' | 'shops' | 'storage' | 'parking'
  surfaceSquareMeters: number
  exempt: boolean
  exemptBelowSquareMeters: number
  tariffDistrict: number
  rateCents: number | null
  taxCents: number | null
  returnDueDate: string
}

/** The TASCOM of retail premises for the year (`tascomOf`, lib/premises/law.ts): shown only when due. */
export interface TascomLine {
  premisesId: string
  label: string
  salesAreaM2: number
  turnoverCents: number
  /** The turnover is the sales of goods (707) booked the year before, not one entered: an estimate. */
  turnoverFromBooks: boolean
  ratePerM2: number
  taxCents: number
  additionalCents: number
  instalmentCents: number
  deadline: string
}

/** The tax on commercial wasteland of owned premises for the year (`wastelandTaxOf`, lib/premises/law.ts): shown only when due. */
export interface WastelandTaxLine {
  premisesId: string
  label: string
  yearsWithoutActivity: number
  taxYearRank: number
  ratePercent: number
  /** From the rental value entered; null without it (the avis gives it). */
  taxCents: number | null
  payment: RollPayment | null
}

/**
 * The taxe d'aménagement of works under a permit: the parts
 * `developmentTaxOf` gives (value per m², base, taxe d'archéologie préventive,
 * exigibility and the declaration deadline), and the tax of each part with
 * the bounds of the rates (`developmentTaxAmountOf`, CGI art. 1635 quater L to
 * N): the base by the rate voted, 1 % for the commune where the tax applies
 * by right without a deliberation.
 */
export interface DevelopmentTaxLine {
  premisesId: string
  premisesLabel: string
  index: number
  label: string
  areaM2: number
  valuePerM2Cents: number
  reducedValuePerM2Cents: number
  baseCents: number
  ratesWithinBounds: boolean
  /** The communal rate applied, basis points: the one voted, else 1 % where the tax applies by right (0 otherwise). */
  communalRateBp: number
  /** No deliberation fixed the communal rate: the rate of the law applies. */
  communalRateByDefault: boolean
  /** The base by the rate of each part (commune or EPCI, department, Île-de-France region), and their sum. */
  communalTaxCents: number
  departmentalTaxCents: number
  regionTaxCents: number
  taxCents: number
  /** Bounds of the rates, basis points (art. 1635 quater M; up to 20 % for the commune in a raised sector, art. 1635 quater N). */
  communalMinRateBp: number
  communalMaxRateBp: number
  departmentalMaxRateBp: number
  regionalMaxRateBp: number
  archaeologyTaxCents: number
  exigibleOn: string
  declarationDeadline: string
  instalmentDeclarationDeadline: string | null
  declaredOn: string | null
}

/** A rate typed in percent (4,5) in basis points (450), as developmentTaxAmountOf takes it. */
const bp = (percent: number) => Math.round(percent * 100)

/** The ground of exemption of CGI art. 990 E, in the order of the text, or `none` (the cases of `Cgi_990_e.Motif`). `prorata` (3°, e) exempts only the share of the declared associés. */
export type RealEstateTaxExemption = 'none' | 'sovereign' | 'minorRealEstateAssets' | 'listed' | 'smallShare' | 'pensionOrPublicInterest' | 'realEstateFund' | 'annualReturn' | 'commitment' | 'prorata'
const EXEMPTIONS: Record<Cgi_990_e.Motif['tag'], RealEstateTaxExemption> = {
  AucuneExoneration: 'none',
  EtatOuOrganisationInternationale: 'sovereign',
  ActifsImmobiliersMinoritaires: 'minorRealEstateAssets',
  EntiteCotee: 'listed',
  QuotePartFaible: 'smallShare',
  RetraiteOuInteretGeneral: 'pensionOrPublicInterest',
  PlacementImmobilier: 'realEstateFund',
  DeclarationAnnuelle: 'annualReturn',
  EngagementDeCommuniquer: 'commitment',
  DeclarationAuProrata: 'prorata',
}

/** A tax assessed by roll (CGI art. 1730, 1; the cases of `Cgi_1730.Impot` Kledg uses): the taxe foncière, the taxe d'habitation, a tax recovered as them. */
export type RollTax = 'housingTax' | 'propertyTax' | 'assimilated'
const ROLL_TAXES: Record<RollTax, Cgi_1730.Impot> = {
  housingTax: Cgi_1730.Impot.TaxeHabitation(UNIT),
  propertyTax: Cgi_1730.Impot.TaxesFoncieres(UNIT),
  assimilated: Cgi_1730.Impot.ImpositionRecouvreeCommeLesPrecedentes(UNIT),
}

/**
 * The last day to pay an avis of `year` assessed by roll on `assessedOn` without the surcharge, and the surcharge on
 * `unpaidCents` paid on `paidOn` (CGI art. 1730, 2, a, @kledg/law `Cgi_1730.majoration`, version of `assessedOn`); null
 * without a version that day.
 */
export function rollPaymentLaw(tax: RollTax, year: number, assessedOn: string, unpaidCents = 0, paidOn: string | null = null): { lastDayWithoutSurcharge: string; ratePercent: number; surchargeCents: number; sources: TextSource[] } | null {
  if (!textInForce(Cgi_1730, assessedOn)) return null
  const r = Cgi_1730.majoration({
    dateAppreciationIn: date(assessedOn),
    impotIn: ROLL_TAXES[tax],
    anneeImpositionIn: integer(year, 'year'),
    sommeImpayeeIn: money(unpaidCents, 'unpaidCents'),
    datePaiementIn: date(paidOn ?? assessedOn),
    dejaMajoree1729GIn: false,
  })
  return { lastDayWithoutSurcharge: isoDate(r.dernierJourSansMajoration), ratePercent: percentOf(r.taux), surchargeCents: cents(r.majoration), sources: textSources(assessedOn, [['CGI, art. 1730', Cgi_1730]]) }
}

const SITUATIONS: Record<PropertyRight, Cgi_1400.Situation> = {
  owner: Cgi_1400.Situation.Proprietaire(UNIT),
  bareOwner: Cgi_1400.Situation.NuProprietaire(UNIT),
  usufructuary: Cgi_1400.Situation.Usufruitier(UNIT),
  lessorUnderRealRightLease: Cgi_1400.Situation.ProprietaireBailleurDroitReel(UNIT),
  lesseeUnderRealRightLease: Cgi_1400.Situation.PreneurOuTitulaireDroitReel(UNIT),
  coownershipCompanyMember: Cgi_1400.Situation.MembreSocieteCopropriete(UNIT),
  coownershipCompany: Cgi_1400.Situation.SocieteCopropriete(UNIT),
  trustSettlor: Cgi_1400.Situation.ConstituantFiducie(UNIT),
  trustee: Cgi_1400.Situation.Fiduciaire(UNIT),
}
const IDF_CATEGORY_CASES: Record<IdfPremisesCategory, Cgi_231_ter.Categorie> = {
  offices: Cgi_231_ter.Categorie.Bureaux(UNIT),
  shops: Cgi_231_ter.Categorie.LocauxCommerciaux(UNIT),
  storage: Cgi_231_ter.Categorie.LocauxDeStockage(UNIT),
  parking: Cgi_231_ter.Categorie.SurfacesDeStationnement(UNIT),
}
const IDF_DISTRICTS = [Cgi_231_ter.Circonscription.Premiere(UNIT), Cgi_231_ter.Circonscription.Deuxieme(UNIT), Cgi_231_ter.Circonscription.Troisieme(UNIT), Cgi_231_ter.Circonscription.Quatrieme(UNIT)] as const
const IDF_DISTRICT_NUMBER: Record<Cgi_231_ter.Circonscription['tag'], 1 | 2 | 3 | 4> = { Premiere: 1, Deuxieme: 2, Troisieme: 3, Quatrieme: 4 }

/** The tax on vacant dwellings of `year` (CGI art. 232, @kledg/law `Cgi_232.taxe`, version of 1 January); null without one (held for 2023 to 2026). */
export function vacantDwellingLaw(year: number, facts: { instituted: boolean; vacantSince: string; heldSinceVacancyStart: boolean; firstYearOfImposition: boolean; rentalValueCents: number; involuntary?: boolean }) {
  const jan1 = `${year}-01-01`
  if (!textInForce(Cgi_232, jan1)) return null
  const r = Cgi_232.taxe({
    dateAppreciationIn: date(jan1),
    communeOuLaTaxeEstInstitueeIn: facts.instituted,
    debutVacanceIn: date(facts.vacantSince),
    occupePlusDe90JoursConsecutifsIn: false,
    logementSocialIn: false,
    disposeDepuisLeDebutDeLaVacanceIn: facts.heldSinceVacancyStart,
    vacanceInvolontaireIn: facts.involuntary ?? false,
    premiereAnneeDImpositionIn: facts.firstYearOfImposition,
    valeurLocativeIn: money(facts.rentalValueCents, 'rentalValueCents'),
  })
  return { due: r.taxeDue, ratePercent: percentOf(r.taux), taxCents: cents(r.montant), sources: textSources(jan1, [['CGI, art. 232', Cgi_232]]) }
}

/** The tax on the offices of one category in Île-de-France (CGI art. 231 ter, @kledg/law `Cgi_231_ter.taxe`): rules of 1 January, tariffs of the version of 31 December that sets them; null without a version on 1 January. */
export function idfOfficeLaw(year: number, category: IdfPremisesCategory, facts: { district: 1 | 2 | 3 | 4; surfaceSquareMeters: number; dsuAndFsrif?: boolean; reducedOfficeRate?: boolean }) {
  const jan1 = `${year}-01-01`
  if (!textInForce(Cgi_231_ter, jan1)) return null
  const r = Cgi_231_ter.taxe({
    dateAppreciationIn: date(jan1),
    categorieIn: IDF_CATEGORY_CASES[category],
    circonscriptionIn: IDF_DISTRICTS[facts.district - 1],
    communeDsuEtFsrifIn: facts.dsuAndFsrif ?? false,
    tarifReduitBureauxIn: facts.reducedOfficeRate ?? false,
    superficieIn: decimal(facts.surfaceSquareMeters),
    autreExonerationIn: false,
  })
  const sources = [...textSources(jan1, [['CGI, art. 231 ter', Cgi_231_ter]]), ...textSources(`${year}-12-31`, [['CGI, art. 231 ter', Cgi_231_ter]])]
  return {
    exemptBelowSquareMeters: decimalOf(r.seuilSuperficie),
    exempt: r.exonere,
    tariffDistrict: IDF_DISTRICT_NUMBER[r.circonscriptionTarifaire.tag],
    tariffsSet: r.tarifsFixes,
    rateCents: r.tarifsFixes ? cents(r.tarif) : null,
    taxCents: r.tarifsFixes ? cents(r.montant) : null,
    returnDueDate: isoDate(r.dateLimiteDeclaration),
    sources: [...new Map(sources.map((x) => [x.url, x])).values()],
  }
}

/**
 * The taxe de 3 % of `year` on the buildings in France of a company with its seat in France (CGI art. 990 D to 990 G,
 * version of 1 January, `Cgi_990_d.taxeDeTroisPourCent`); null when one of the articles has no version that day.
 */
export function realEstateTax3PercentLaw(year: number, facts: { marketValueCents: number; frenchRealEstateAssetsCents: number; frenchAssetsCents: number; filesAnnualReturn: boolean }) {
  const jan1 = `${year}-01-01`
  const value = money(facts.marketValueCents, 'marketValueCents')
  const t = Cgi_990_d.taxeDeTroisPourCent({
    dateAppreciationIn: date(jan1),
    valeurVenaleIn: value,
    possedeAuPremierJanvierIn: true,
    stockDeMarchandDeBiensIn: false,
    etatOuOrganisationInternationaleIn: false,
    actifsImmobiliersEnFranceIn: money(facts.frenchRealEstateAssetsCents, 'frenchRealEstateAssetsCents'),
    actifsFrancaisIn: money(facts.frenchAssetsCents, 'frenchAssetsCents'),
    coteeIn: false,
    siegeQualifieIn: true,
    quotePartDesImmeublesIn: value,
    valeurVenaleDesImmeublesIn: value,
    retraiteOuInteretGeneralIn: false,
    placementImmobilierIn: false,
    declareChaqueAnneeIn: facts.filesAnnualReturn,
    engagementPrisEtRespecteIn: false,
    declareAuProrataIn: false,
    partDesDroitsDeclaresIn: decimal(0),
  })
  if (!t.applicable) return null
  return {
    exemption: EXEMPTIONS[t.motif.tag],
    exempt: t.exoneree,
    liable: t.redevable,
    ratePercent: percentOf(t.taux),
    taxCents: cents(t.montant),
    returnDue: t.declarationDue,
    returnDueDate: isoDate(t.dateLimite),
    deductible: t.deductible,
    sources: textSources(jan1, [['CGI, art. 990 D', Cgi_990_d], ['CGI, art. 990 E', Cgi_990_e], ['CGI, art. 990 F', Cgi_990_f], ['CGI, art. 990 G', Cgi_990_g]]),
  }
}

export interface RealEstateTax {
  marketValueCents: number
  /** Market value of the buildings the company does not use for its own business (CGI art. 990 E, 2°). */
  realEstateAssetsCents: number
  totalAssetsCents: number | null
  exemption: RealEstateTaxExemption
  liable: boolean
  /** The tax when the company files no 2746 with its associés (3 % of the market value). */
  taxCents: number
  /** Exempt when it files the 2746 every year with its associés above 1 % (CGI art. 990 E, 3°, d). */
  exemptWithAnnualReturn: boolean
  returnDue: boolean
  returnDueDate: string
}

/** A deadline of the real-estate taxes, in the shape of the deadline calendar (lib/deadlines/engine.ts). */
export interface RealEstateDeadline {
  key: string
  ruleId: 'taxe-fonciere' | 'taxe-habitation-rs' | 'taxe-logements-vacants' | 'occupation-logements' | 'declaration-1406' | 'taxe-bureaux-idf' | '2746' | 'tascom' | 'taxe-friches' | 'taxe-amenagement'
  legalDate: string
  label: string
  postpone?: boolean
  estimated?: boolean
  condition?: string
  note?: string
}

/** A fine or a surcharge that applies: shown to the président on the dashboard. */
export interface RealEstatePenalty {
  title: string
  message: string
  cents: number
  sources: TextSource[]
}

export interface RealEstateYear {
  year: number
  propertyTax: PropertyTaxLine[]
  housingTax: HousingTaxLine[]
  vacancyTax: VacancyTaxLine[]
  occupancy: OccupancyDeclaration | null
  changes: PropertyChangeLine[]
  idfOfficeTax: IdfOfficeTaxLine[]
  tax3Percent: RealEstateTax | null
  tascom: TascomLine[]
  wastelandTax: WastelandTaxLine[]
  developmentTax: DevelopmentTaxLine[]
  deadlines: RealEstateDeadline[]
  penalties: RealEstatePenalty[]
  /** What Kledg cannot compute for the year (no rule of the law, tariffs not set, a fact missing), in French. */
  notices: string[]
  sources: TextSource[]
}

const ROLL: Record<RollNoticeTax, RollTax> = { propertyTax: 'propertyTax', housingTax: 'housingTax', vacancyTax: 'assimilated', wastelandTax: 'assimilated' }
const TAX_LABELS: Record<RollNoticeTax, string> = { propertyTax: 'Taxe foncière', housingTax: 'Taxe d’habitation (résidence secondaire)', vacancyTax: 'Taxe sur les logements vacants', wastelandTax: 'Taxe sur les friches commerciales' }
const ROLL_RULES: Record<RollNoticeTax, RealEstateDeadline['ruleId']> = { propertyTax: 'taxe-fonciere', housingTax: 'taxe-habitation-rs', vacancyTax: 'taxe-logements-vacants', wastelandTax: 'taxe-friches' }

/** Whole years from `since` to `day` (both yyyy-mm-dd): 2 on 1 January 2027 for an activity stopped on 1 January 2025. */
function fullYearsBetween(since: string, day: string): number {
  if (since > day) return 0
  const years = Number(day.slice(0, 4)) - Number(since.slice(0, 4))
  return day.slice(5) >= since.slice(5) ? years : years - 1
}
const IDF_LABELS: Record<IdfOfficeTaxLine['category'], string> = { offices: 'bureaux', shops: 'locaux commerciaux', storage: 'locaux de stockage', parking: 'surfaces de stationnement' }
const euros = (cents: number) => formatCentsFr(cents)

/** The day after the last one: the first day the company no longer holds the premises (`finDetentionIn` of Cgi_1415.faitsAuPremierJanvier). */
const heldUntilOf = (p: RealEstatePremises) => (p.endOn ? addIsoDays(p.endOn, 1) : null)

/**
 * The real-estate taxes of `year` for the premises recorded (see the module
 * comment). Owned premises (occupancy `owned`) carry the taxe foncière, the
 * occupation of dwellings, the works, the vacancy, Île-de-France and the
 * 3 % tax; any premises at the company's disposal on 1 January can carry
 * the taxe d'habitation of a secondary residence. Where @kledg/law holds no
 * rule for the year, a notice says so and nothing is computed.
 */
export function realEstateYear(year: number, premises: RealEstatePremises[], company: RealEstateCompany): RealEstateYear {
  const jan1 = `${year}-01-01`
  const out: RealEstateYear = { year, propertyTax: [], housingTax: [], vacancyTax: [], occupancy: null, changes: [], idfOfficeTax: [], tax3Percent: null, tascom: [], wastelandTax: [], developmentTax: [], deadlines: [], penalties: [], notices: [], sources: [] }
  const sources = new Map<string, TextSource>()
  const cite = (list: TextSource[]) => list.forEach((s) => sources.set(s.url + s.label, s))
  const notice = (text: string) => {
    if (!out.notices.includes(text)) out.notices.push(text)
  }
  const owned = premises.filter((p) => p.occupancy === 'owned')
  const ownedOnJan1 = owned.filter((p) => occupiedOn(p, jan1))

  const payment = (p: RealEstatePremises, tax: RollNoticeTax): RollPayment | null => {
    const avis: RollNotice | undefined = p.realEstate?.notices?.find((n) => n.year === year && n.tax === tax)
    const assessedOn = avis?.assessedOn ?? provisionalRollDate(tax, year)
    const law = rollPaymentLaw(ROLL[tax], year, assessedOn, avis?.amountCents ?? 0, avis?.paidOn ?? null)
    if (!law) {
      notice(`Kledg ne connaît pas la date limite de paiement de ${TAX_LABELS[tax].toLowerCase()} ${year} : @kledg/law ne tient pas de version de l’article 1730 du CGI à cette date.`)
      return null
    }
    cite(law.sources)
    let surchargeCents = law.surchargeCents
    // An avis still unpaid after its last day: the surcharge already runs (counted on the day of the view)
    if (avis && !avis.paidOn && company.today > law.lastDayWithoutSurcharge) {
      const now = rollPaymentLaw(ROLL[tax], year, assessedOn, avis.amountCents, company.today)
      if (now) surchargeCents = now.surchargeCents
    }
    const result: RollPayment = { tax, amountCents: avis?.amountCents ?? null, assessedOn, estimated: !avis, lastDayWithoutSurcharge: law.lastDayWithoutSurcharge, paidOn: avis?.paidOn ?? null, ratePercent: law.ratePercent, surchargeCents }
    const ruleId = ROLL_RULES[tax]
    out.deadlines.push({
      key: `${year}-${p.id}`,
      ruleId,
      legalDate: law.lastDayWithoutSurcharge,
      postpone: true,
      estimated: !avis,
      label: `${TAX_LABELS[tax]} ${year} de ${p.label}`,
      note: avis
        ? `Avis de ${euros(avis.amountCents)} mis en recouvrement le ${formatIsoDateFr(assessedOn)}${avis.paidOn ? `, payé le ${formatIsoDateFr(avis.paidOn)}` : ''}. Majoration de ${law.ratePercent} % après ce jour.`
        : `Date estimée : saisissez l’avis sur la page Locaux (montant et date de mise en recouvrement) pour la date exacte. Majoration de ${law.ratePercent} % après ce jour.`,
    })
    if (surchargeCents > 0 && avis) {
      out.penalties.push({
        title: `Majoration de ${law.ratePercent} % : ${TAX_LABELS[tax].toLowerCase()} ${year} de ${p.label}`,
        message: `${TAX_LABELS[tax]} ${year} de ${euros(avis.amountCents)} ${avis.paidOn ? `payée le ${formatIsoDateFr(avis.paidOn)}` : 'non payée'} après le ${formatIsoDateFr(law.lastDayWithoutSurcharge)} : majoration de ${euros(surchargeCents)} (CGI, art. 1730).${avis.paidOn ? '' : ' Payez au plus tôt : la majoration porte sur la somme restant due.'}`,
        cents: surchargeCents,
        sources: law.sources,
      })
    }
    return result
  }

  // Taxe foncière: the owner, or the usufructuary, the lessee under a real-right lease or the trustee, on 1 January (CGI art. 1400, 1415)
  for (const p of owned) {
    if (p.startOn > `${year}-12-31` || (p.endOn !== null && p.endOn < jan1)) continue
    if (!textInForce(Cgi_1400, jan1) || !textInForce(Cgi_1415, jan1)) {
      notice(`Kledg ne dit pas qui doit la taxe foncière ${year} : @kledg/law ne tient pas de version de l’article 1400 du CGI à cette date.`)
      continue
    }
    const until = heldUntilOf(p)
    const debtor = Cgi_1415.redevableDeLAnnee({ dateAppreciationIn: date(jan1), debutDetentionIn: date(p.startOn), detentionTermineeIn: until !== null, finDetentionIn: date(until ?? p.startOn), situationIn: SITUATIONS[p.realEstate?.right ?? 'owner'] })
    const taxAccounts = Pcg_1214_44.autresImpots({ impotIn: Pcg_1214_44.AutreImpot.TaxesFoncieres(UNIT) })
    const accounts = { charge: listed(taxAccounts.compteDeCharge), credit: listed(taxAccounts.compteCredite) }
    cite([...textSources(jan1, [['CGI, art. 1400', Cgi_1400], ['CGI, art. 1415', Cgi_1415]]), pcgCitation('1214-44', 167), pcgCitation('1121-1', 133)])
    if (!(debtor.imposePourLAnneeEntiere && debtor.redevable)) continue
    out.propertyTax.push({ premisesId: p.id, label: p.label, forItsShare: debtor.pourSaPart, chargeAccount: accounts.charge, creditAccount: accounts.credit, payment: payment(p, 'propertyTax') })
  }

  // Taxe d'habitation on a furnished dwelling at the company's disposal on 1 January that is nobody's main residence (CGI art. 1407)
  for (const p of premises.filter((x) => occupiedOn(x, jan1) && x.realEstate?.furnishedNotMainResidence)) {
    if (!textInForce(Cgi_1407, jan1) || !textInForce(Cgi_1415, jan1)) {
      notice(`Kledg ne dit pas si ${p.label} est dans le champ de la taxe d’habitation ${year} : @kledg/law ne tient pas de version de l’article 1407 du CGI à cette date.`)
      continue
    }
    const law = Cgi_1407.assujettissement({ dateAppreciationIn: date(jan1), meubleDHabitationNonPrincipaleIn: true, meubleOccupeATitrePrivatifIn: false, passibleCfeIn: false, usageExclusivementProfessionnelIn: false, excluOuExonereIn: false })
    cite(textSources(jan1, [['CGI, art. 1407', Cgi_1407], ['CGI, art. 1415', Cgi_1415]]))
    if (law.dansLeChamp) out.housingTax.push({ premisesId: p.id, label: p.label, payment: payment(p, 'housingTax') })
  }

  // Tax on vacant dwellings (CGI art. 232): held for 2023 to 2026
  for (const p of ownedOnJan1.filter((x) => x.realEstate?.dwelling && x.realEstate.vacantSince)) {
    const re = p.realEstate as RealEstate
    const vacantSince = re.vacantSince as string
    const ask = (y: number, first: boolean) =>
      vacantDwellingLaw(y, { instituted: re.vacancyTaxInstituted ?? false, vacantSince, heldSinceVacancyStart: p.startOn <= vacantSince, firstYearOfImposition: first, rentalValueCents: re.rentalValueCents ?? 0, involuntary: re.vacancyInvoluntary ?? false })
    const probe = ask(year, true)
    if (!probe) {
      notice(`La taxe sur les logements vacants n’est calculée que pour 2023 à 2026 (CGI, art. 232) : pour ${year}, Kledg ne dit rien de ${p.label}${year >= 2027 ? ' (la taxe sur la vacance des locaux d’habitation, CGI art. 1406 bis, n’est pas encore tenue)' : ''}. Vérifiez l’avis reçu.`)
      continue
    }
    cite(probe.sources)
    if (!probe.due) continue
    let first: boolean
    if (re.vacancyFirstTaxedYear !== null && re.vacancyFirstTaxedYear !== undefined) first = year === re.vacancyFirstTaxedYear
    else {
      const before = ask(year - 1, true)
      first = !before || !before.due
      if (!before) notice(`${p.label} : Kledg ne sait pas si la taxe sur les logements vacants était déjà due avant ${year} ; indiquez la première année d’imposition (taux de 17 % la première année, 34 % ensuite).`)
    }
    const law = first ? probe : ask(year, false)
    if (!law) continue
    if (re.rentalValueCents === null || re.rentalValueCents === undefined) notice(`${p.label} : saisissez la valeur locative (avis de taxe foncière) pour calculer la taxe sur les logements vacants ${year}.`)
    out.vacancyTax.push({ premisesId: p.id, label: p.label, ratePercent: law.ratePercent, taxCents: re.rentalValueCents === null || re.rentalValueCents === undefined ? null : law.taxCents, payment: payment(p, 'vacancyTax') })
  }

  // Declaration of the occupation of the dwellings owned, before 1 July (CGI art. 1418), and its fine (CGI art. 1770 terdecies)
  const dwellings = owned.filter((p) => p.realEstate?.dwelling && occupiedOn(p, `${year}-06-30`))
  if (dwellings.length > 0) {
    const declaredOn = (p: RealEstatePremises) => p.realEstate?.occupancyDeclaredOn ?? null
    const thisYear = (d: string | null) => d !== null && d >= jan1 && d <= `${year}-12-31`
    const pending = dwellings.filter((p) => {
      const last = declaredOn(p)
      if (last === null || thisYear(last)) return true
      if (last > `${year}-12-31`) return false
      const changed = p.realEstate?.occupancyChangedOn ?? p.startOn
      return changed > last
    })
    const declaredBefore = dwellings.every((p) => declaredOn(p) !== null && (declaredOn(p) as string) < jan1)
    const june30 = `${year}-06-30`
    if (!textInForce(Cgi_1418, june30)) notice(`Kledg ne dit pas si la déclaration d’occupation des logements ${year} est due : @kledg/law ne tient pas de version de l’article 1418 du CGI à cette date.`)
    else {
      const declaration = Cgi_1418.declaration({ dateAppreciationIn: date(june30), proprietaireDeLocauxDHabitationIn: true, declarationAnterieureIn: declaredBefore, changementDepuisDerniereDeclarationIn: pending.length > 0, miseAJourDelegueeIn: false })
      // The fine of CGI art. 1770 terdecies on the failures of `asOf`: per local not declared, and in all
      const fineOn = (asOf: string, undeclaredPremises: number) => {
        if (!textInForce(Cgi_1770_terdecies, asOf)) return null
        const r = Cgi_1770_terdecies.amende({ dateAppreciationIn: date(asOf), locauxNonDeclaresIn: integer(undeclaredPremises, 'undeclaredPremises'), locauxAvecOmissionIn: integer(0), autreSanctionPlusEleveeIn: false })
        return { finePerPremisesCents: cents(r.amendeParLocal), fineCents: cents(r.amende), sources: textSources(asOf, [['CGI, art. 1770 terdecies', Cgi_1770_terdecies]]) }
      }
      const fineRule = fineOn(june30, 1)
      const law = { due: declaration.declarationDue, dueDate: isoDate(declaration.dateLimite), managerDeclares: declaration.declarantGestionnaire, finePerPremisesCents: fineRule?.finePerPremisesCents ?? null }
      cite([...textSources(june30, [['CGI, art. 1418', Cgi_1418]]), ...(fineRule?.sources ?? [])])
      if (law.due && pending.length > 0) {
        const undeclared = pending.filter((p) => !thisYear(declaredOn(p)) || (declaredOn(p) as string) > law.dueDate)
        const fine = company.today > law.dueDate && undeclared.length > 0 ? fineOn(addIsoDays(law.dueDate, 1), undeclared.length) : null
        const fineCents = fine ? fine.fineCents : 0
        out.occupancy = { dueDate: law.dueDate, premises: pending.map((p) => ({ premisesId: p.id, label: p.label, declaredOn: thisYear(declaredOn(p)) ? declaredOn(p) : null })), finePerPremisesCents: law.finePerPremisesCents ?? 0, fineCents }
        out.deadlines.push({
          key: `${year}`,
          ruleId: 'occupation-logements',
          legalDate: law.dueDate,
          label: `Déclaration d’occupation des logements ${year} (Gérer mes biens immobiliers)`,
          note: `${pending.map((p) => p.label).join(', ')}${law.managerDeclares ? ' ; le gestionnaire à qui la mise à jour est confiée déclare' : ''}. Amende de ${euros(law.finePerPremisesCents ?? 0)} par local non déclaré.`,
        })
        if (fine && fineCents > 0) {
          cite(fine.sources)
          out.penalties.push({
            title: `Déclaration d’occupation des logements ${year} non déposée`,
            message: `${undeclared.map((p) => p.label).join(', ')} : occupation non déclarée au ${formatIsoDateFr(law.dueDate)} dans Gérer mes biens immobiliers. Amende de ${euros(fine.finePerPremisesCents)} par local, ${euros(fineCents)} en tout (CGI, art. 1770 terdecies). Déclarez au plus tôt et enregistrez la date sur la page Locaux.`,
            cents: fineCents,
            sources: fine.sources,
          })
        }
      }
    }
  }

  // Works and changes declared within ninety days (CGI art. 1406), fines of CGI art. 1729 C
  for (const p of owned) {
    ;(p.realEstate?.changes ?? []).forEach((change, index) => {
      if (!textInForce(Cgi_1406, change.completedOn)) {
        notice(`Kledg ne date pas la déclaration de ${change.label} (${p.label}) : @kledg/law ne tient pas de version de l’article 1406 du CGI au ${formatIsoDateFr(change.completedOn)}.`)
        return
      }
      const filed = change.filedOn ?? null
      const declaration = Cgi_1406.declaration({ dateAppreciationIn: date(change.completedOn), deposeeIn: filed !== null, dateDepotIn: date(filed ?? change.completedOn) })
      const law = { dueDate: isoDate(declaration.dateLimite), late: declaration.horsDelai, exemptionResumesOn: declaration.horsDelai ? isoDate(declaration.exonerationACompterDu) : null }
      // The fine of CGI art. 1729 C on the failures of `asOf`
      const fineOn = (asOf: string, notFiledInTime: boolean, omissionCount: number) =>
        textInForce(Cgi_1729_c, asOf)
          ? { fineCents: cents(Cgi_1729_c.amende({ dateAppreciationIn: date(asOf), defautDeProductionIn: notFiledInTime, omissionsIn: integer(omissionCount, 'omissions') }).amende), sources: textSources(asOf, [['CGI, art. 1729 C', Cgi_1729_c]]) }
          : null
      cite([...textSources(change.completedOn, [['CGI, art. 1406', Cgi_1406]]), ...(fineOn(law.dueDate, true, 0)?.sources ?? [])])
      const late = law.late || (!change.filedOn && company.today > law.dueDate)
      const omissions = change.omissions ?? 0
      const fine = late || omissions > 0 ? fineOn(change.filedOn ?? (late ? addIsoDays(law.dueDate, 1) : law.dueDate), late, omissions) : null
      const fineCents = fine ? fine.fineCents : 0
      out.changes.push({ premisesId: p.id, premisesLabel: p.label, index, change, dueDate: law.dueDate, late, exemptionResumesOn: law.exemptionResumesOn, fineCents })
      if (!change.filedOn) {
        out.deadlines.push({
          key: `${p.id}-${index}`,
          ruleId: 'declaration-1406',
          legalDate: law.dueDate,
          label: `Déclaration des travaux : ${change.label} (${p.label}), achevés le ${formatIsoDateFr(change.completedOn)}`,
          note: 'Formulaire H1, H2, IL ou 6660-REV selon le changement, dans Gérer mes biens immobiliers. Enregistrez la date de dépôt sur la page Locaux.',
        })
      }
      if (fine && fineCents > 0) {
        cite(fine.sources)
        out.penalties.push({
          title: `Déclaration des travaux ${late ? 'en retard' : 'incomplète'} : ${change.label} (${p.label})`,
          message: `${late ? `Déclaration due le ${formatIsoDateFr(law.dueDate)}, ${change.filedOn ? `déposée le ${formatIsoDateFr(change.filedOn)}` : 'non déposée'}` : `${omissions} omission${omissions > 1 ? 's' : ''} relevée${omissions > 1 ? 's' : ''}`} : amende de ${euros(fineCents)} (CGI, art. 1729 C).${law.exemptionResumesOn ? ` Une exonération temporaire de taxe foncière liée au changement ne s’applique qu’à partir du ${formatIsoDateFr(law.exemptionResumesOn)}.` : ''}`,
          cents: fineCents,
          sources: fine.sources,
        })
      }
    })
  }

  // Tax on offices, shops, storage and parking in Île-de-France (CGI art. 231 ter): its debtor is the owner or the holder of a
  // real right on the premises on 1 January (II, Cgi_231_ter.redevable), here the company for the premises it owns that day.
  // Before the first version held (2024-06-02) no rule: idfOfficeLaw says so below.
  const idfDebtor = Cgi_231_ter.redevable({ dateAppreciationIn: date(`${year}-01-01`), droitIn: Cgi_231_ter.DroitSurLeLocal.Proprietaire(UNIT), disposeAuPremierJanvierIn: true })
  for (const p of ownedOnJan1.filter((x) => x.realEstate?.idf && (!idfDebtor.applicable || idfDebtor.redevable))) {
    const idf = p.realEstate?.idf as NonNullable<RealEstate['idf']>
    for (const { key, category } of IDF_CATEGORIES) {
      const surface = idf[key] ?? 0
      if (surface <= 0) continue
      const law = idfOfficeLaw(year, category, { district: idf.district, surfaceSquareMeters: surface, dsuAndFsrif: idf.dsuAndFsrif ?? false, reducedOfficeRate: category === 'offices' && (idf.reducedOfficeRate ?? false) })
      if (!law) {
        notice(`Taxe sur les bureaux en Île-de-France ${year} : Kledg tient les règles de l’article 231 ter du CGI à partir de 2025 ; pour ${year}, rien n’est calculé.`)
        continue
      }
      cite(law.sources)
      if (!law.tariffsSet) notice(`Taxe sur les bureaux en Île-de-France ${year} : le texte ne fixe pas encore les tarifs de ${year} (actualisés chaque année par l’administration) ; Kledg dit si les locaux sont imposables, pas le montant.`)
      out.idfOfficeTax.push({ premisesId: p.id, label: p.label, category, surfaceSquareMeters: surface, exempt: law.exempt, exemptBelowSquareMeters: law.exemptBelowSquareMeters, tariffDistrict: law.tariffDistrict, rateCents: law.rateCents, taxCents: law.exempt ? 0 : law.taxCents, returnDueDate: law.returnDueDate })
    }
  }
  const taxedIdf = out.idfOfficeTax.filter((l) => !l.exempt)
  if (taxedIdf.length > 0) {
    const total = taxedIdf.every((l) => l.taxCents !== null) ? taxedIdf.reduce((s, l) => s + (l.taxCents ?? 0), 0) : null
    out.deadlines.push({
      key: `${year}`,
      ruleId: 'taxe-bureaux-idf',
      legalDate: taxedIdf[0].returnDueDate,
      postpone: true,
      label: `Taxe annuelle sur les bureaux en Île-de-France ${year} (déclaration 6705-B et paiement)`,
      note: `${taxedIdf.map((l) => `${l.label}, ${IDF_LABELS[l.category]} ${l.surfaceSquareMeters} m²`).join(' ; ')}.${total !== null ? ` Montant : ${euros(total)}, non déductible du résultat.` : ' Tarifs de l’année non fixés par le texte : montant à lire sur le barème publié.'}`,
    })
  }

  // Taxe de 3 % on the market value of the real estate held on 1 January and its 2746 (CGI art. 990 D to 990 G)
  if (ownedOnJan1.length > 0) {
    const marketValueCents = ownedOnJan1.reduce((s, p) => s + (p.realEstate?.marketValueCents ?? 0), 0)
    const realEstateAssetsCents = ownedOnJan1.filter((p) => p.realEstate?.ownBusinessUse === false).reduce((s, p) => s + (p.realEstate?.marketValueCents ?? 0), 0)
    if (ownedOnJan1.some((p) => p.realEstate?.marketValueCents === null || p.realEstate?.marketValueCents === undefined)) notice(`Taxe de 3 % ${year} : saisissez la valeur vénale au 1er janvier de chaque local détenu ; Kledg compte zéro pour ceux qui n’en ont pas.`)
    if (company.totalAssetsCents === null) notice(`Taxe de 3 % ${year} : aucun exercice clos avant le 1er janvier ${year}, Kledg ne connaît pas l’actif de la société et ne peut pas dire si ses immeubles en sont la part minoritaire (CGI, art. 990 E, 2°).`)
    const without = realEstateTax3PercentLaw(year, { marketValueCents, frenchRealEstateAssetsCents: realEstateAssetsCents, frenchAssetsCents: company.totalAssetsCents ?? 0, filesAnnualReturn: false })
    const withReturn = realEstateTax3PercentLaw(year, { marketValueCents, frenchRealEstateAssetsCents: realEstateAssetsCents, frenchAssetsCents: company.totalAssetsCents ?? 0, filesAnnualReturn: true })
    if (!without || !withReturn) notice(`Taxe de 3 % ${year} : @kledg/law ne tient pas de version des articles 990 D à 990 G du CGI à cette date.`)
    else {
      cite(without.sources)
      out.tax3Percent = { marketValueCents, realEstateAssetsCents, totalAssetsCents: company.totalAssetsCents, exemption: without.exemption, liable: without.liable, taxCents: without.taxCents, exemptWithAnnualReturn: withReturn.exempt, returnDue: without.returnDue, returnDueDate: without.returnDueDate }
      if (without.liable || without.returnDue) {
        out.deadlines.push({
          key: `${year}`,
          ruleId: '2746',
          legalDate: without.returnDueDate,
          postpone: true,
          label: `Déclaration 2746 des immeubles détenus au 1er janvier ${year} (taxe de 3 %)`,
          condition: company.totalAssetsCents === null ? 'Sauf si les immeubles que la société n’utilise pas pour sa propre activité font moins de la moitié de ses actifs en France : Kledg ne connaît pas encore son actif.' : undefined,
          note: withReturn.exempt
            ? `Exonérée en déposant la 2746 avec ses ${company.associatesAbove1Percent} associé${company.associatesAbove1Percent > 1 ? 's' : ''} de plus de 1 % ; sans elle, taxe de ${euros(without.taxCents)}, non déductible.`
            : `Taxe de ${euros(without.taxCents)} à payer avec la déclaration, non déductible.`,
        })
      }
    }
  }

  // TASCOM of retail premises at the company's disposal on 1 January (loi n° 72-657, art. 3 and 4): due above 400 m² (or in a network above 4 000 m²) with 460 000 € of retail turnover
  const retail = premises.filter((p) => p.realEstate?.retail && occupiedOn(p, jan1))
  for (const p of retail) {
    const r = p.realEstate?.retail as NonNullable<RealEstate['retail']>
    const entered = r.retailTurnoverCents ?? null
    const fromBooks = entered === null && retail.length === 1 && company.salesOfGoodsPreviousYearCents !== undefined && company.salesOfGoodsPreviousYearCents !== null ? company.salesOfGoodsPreviousYearCents : null
    const turnoverCents = entered ?? fromBooks
    if (turnoverCents === null) {
      notice(`TASCOM ${year} de ${p.label} : saisissez le chiffre d’affaires de vente au détail hors TVA de ${year - 1} sur la page Locaux pour savoir si elle est due.`)
      continue
    }
    const law = tascomOf({ year, salesAreaM2: r.salesAreaM2, openedFrom1960: r.openedFrom1960, networkOver4000M2: r.networkOver4000M2 ?? false, turnoverCents, carDealer: r.carDealer ?? false, fuelSales: (r.fuelPositions ?? 0) > 0, fuelPositions: r.fuelPositions ?? 0, largeSurfaceTrade: r.largeSurfaceTrade ?? false, priorityDistrict: r.priorityDistrict ?? false, modulationCoefficient: r.modulationCoefficient ?? 1 })
    if (!law) {
      notice(`TASCOM ${year} : @kledg/law ne tient pas de version de la loi n° 72-657 du 13 juillet 1972 pour cette année ; Kledg ne dit pas si ${p.label} la doit.`)
      continue
    }
    if (!law.liable) continue
    cite(law.sources)
    out.tascom.push({ premisesId: p.id, label: p.label, salesAreaM2: r.salesAreaM2, turnoverCents, turnoverFromBooks: fromBooks !== null, ratePerM2: law.ratePerM2, taxCents: law.taxCents, additionalCents: law.additionalCents, instalmentCents: law.instalmentCents, deadline: law.deadline })
    out.deadlines.push({
      key: `${year}-${p.id}`,
      ruleId: 'tascom',
      legalDate: law.deadline,
      label: `TASCOM ${year} de ${p.label} (déclaration 3350-SD et paiement)`,
      estimated: fromBooks !== null,
      note: `${r.salesAreaM2} m² de surface de vente, chiffre d’affaires de ${euros(turnoverCents)}${fromBooks !== null ? ` (ventes de marchandises 707 de ${year - 1}, à confirmer)` : ''} : taxe de ${euros(law.taxCents)}${law.instalmentCents > 0 ? `, plus un acompte de ${euros(law.instalmentCents)} sur la taxe de l’année suivante` : ''}.`,
    })
  }

  // Tax on commercial wasteland (CGI art. 1530): owned premises valued under art. 1498 (not a dwelling), without activity for two years on 1 January, in a commune that instituted it
  for (const p of ownedOnJan1.filter((x) => x.realEstate?.wasteland && !x.realEstate.dwelling)) {
    const re = p.realEstate as RealEstate
    const w = re.wasteland as NonNullable<RealEstate['wasteland']>
    const yearsWithoutActivity = fullYearsBetween(w.inactiveSince, jan1)
    const rank = w.firstTaxedYear !== null && w.firstTaxedYear !== undefined ? year - w.firstTaxedYear + 1 : yearsWithoutActivity - 1
    if (rank < 1) continue
    const law = wastelandTaxOf({ asOf: jan1, instituted: w.instituted, valuedUnder1498: true, yearsWithoutActivity, unoccupied: true, vacancyBeyondControl: w.beyondControl ?? false, taxYearRank: rank, increaseCoefficient: w.increaseCoefficient ?? 1, baseCents: re.rentalValueCents ?? 0 })
    if (!law) {
      notice(`Taxe sur les friches commerciales ${year} : @kledg/law ne tient pas de version de l’article 1530 du CGI à cette date ; Kledg ne dit rien de ${p.label}.`)
      continue
    }
    if (!law.due) continue
    cite(law.sources)
    if (re.rentalValueCents === null || re.rentalValueCents === undefined) notice(`${p.label} : saisissez la valeur locative (avis de taxe foncière) pour calculer la taxe sur les friches commerciales ${year}.`)
    out.wastelandTax.push({ premisesId: p.id, label: p.label, yearsWithoutActivity, taxYearRank: rank, ratePercent: law.ratePercent, taxCents: re.rentalValueCents === null || re.rentalValueCents === undefined ? null : law.taxCents, payment: payment(p, 'wastelandTax') })
  }

  // Taxe d'aménagement and taxe d'archéologie préventive of the works under a permit (CGI art. 1635 quater A to P, 235 ter ZG): declared within ninety days of completion
  for (const p of owned) {
    ;(p.realEstate?.changes ?? []).forEach((change, index) => {
      const permit = change.permit
      if (!permit) return
      const voted = permit.communalRatePercent ?? null
      const rates = { communalRateBp: voted === null ? null : bp(voted), instituteByRight: permit.instituteByRight ?? true, raisedSector: permit.raisedSector ?? false, departmentalRateBp: bp(permit.departmentalRatePercent), regionalRateBp: bp(permit.ileDeFrance ? (permit.regionRatePercent ?? 0) : 0) }
      // The communal rate applied (the one voted, else the rate of the law) for the base and the bounds of developmentTaxOf
      const rateOf = developmentTaxAmountOf({ permitDate: permit.permitDate, baseCents: 0, ...rates })
      const law = rateOf
        ? developmentTaxOf({ permitDate: permit.permitDate, completionDate: change.completedOn, ileDeFrance: permit.ileDeFrance, areaM2: permit.areaM2, premises: permit.premises, communalRatePercent: rateOf.communalRateBp / 100, departmentalRatePercent: permit.departmentalRatePercent, regionRatePercent: permit.regionRatePercent ?? undefined, affectsSubsoil: permit.affectsSubsoil, instalments: permit.instalments ?? false })
        : null
      if (!law) {
        notice(`Taxe d’aménagement de ${change.label} (${p.label}) : Kledg tient les règles du CGI à partir du 1er septembre 2022 ; pour un permis du ${formatIsoDateFr(permit.permitDate)}, rien n’est calculé.`)
        return
      }
      // Shown the year of completion and the year of the declaration deadline only
      if (!change.completedOn.startsWith(`${year}-`) && !law.declarationDeadline.startsWith(`${year}-`)) return
      const amount = developmentTaxAmountOf({ permitDate: permit.permitDate, baseCents: law.baseCents, ...rates })
      if (!amount) return
      cite(law.sources)
      cite(amount.sources)
      const parts = { communalTaxCents: amount.communalTaxCents, departmentalTaxCents: amount.departmentalTaxCents, regionTaxCents: amount.regionalTaxCents, taxCents: amount.taxCents }
      out.developmentTax.push({
        premisesId: p.id,
        premisesLabel: p.label,
        index,
        label: change.label,
        areaM2: permit.areaM2,
        valuePerM2Cents: law.valuePerM2Cents,
        reducedValuePerM2Cents: law.reducedValuePerM2Cents,
        baseCents: law.baseCents,
        ratesWithinBounds: amount.ratesWithinBounds,
        communalRateBp: amount.communalRateBp,
        communalRateByDefault: voted === null,
        ...parts,
        communalMinRateBp: amount.communalMinRateBp,
        communalMaxRateBp: amount.communalMaxRateBp,
        departmentalMaxRateBp: amount.departmentalMaxRateBp,
        regionalMaxRateBp: amount.regionalMaxRateBp,
        archaeologyTaxCents: law.archaeologyTaxCents,
        exigibleOn: law.exigibleOn,
        declarationDeadline: law.declarationDeadline,
        instalmentDeclarationDeadline: law.instalmentDeclarationDeadline,
        declaredOn: permit.declaredOn ?? null,
      })
      if (!amount.ratesWithinBounds) notice(`Taxe d’aménagement de ${change.label} (${p.label}) : un taux saisi sort des limites de la loi (CGI, art. 1635 quater M et N) ; vérifiez la délibération.`)
      if (!permit.declaredOn) {
        out.deadlines.push({
          key: `${p.id}-${index}`,
          ruleId: 'taxe-amenagement',
          legalDate: law.declarationDeadline,
          label: `Taxe d’aménagement : ${change.label} (${p.label}), achevés le ${formatIsoDateFr(change.completedOn)}`,
          note: `Déclarez les éléments dans Gérer mes biens immobiliers. Base de ${euros(law.baseCents)} (${permit.areaM2} m² à ${euros(law.reducedValuePerM2Cents)} le m²), taxe de ${euros(parts.taxCents)} aux taux saisis ; taxe d’archéologie préventive de ${euros(law.archaeologyTaxCents)}. Enregistrez la date de déclaration sur la page Locaux.`,
        })
      }
    })
  }

  out.sources = [...sources.values()]
  return out
}
