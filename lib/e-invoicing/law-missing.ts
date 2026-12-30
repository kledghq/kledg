/**
 * The e-invoicing reform: what @kledg/law gives is called here, what no
 * text gives is isolated here with a note naming where it comes from.
 * Pure and client-safe.
 *
 * From the compiled modules of @kledg/law: the size category
 * (Decret_2008_1354_3) and its reference fiscal year (Loi_2022_1157_26,
 * art. 26, III, A), the days of reception, issuance and e-reporting
 * (Loi_2022_1157_26 and Decret_2022_1299_3), the mentions of the reform
 * (Cgian2_242_nonies_a, I), the operation category and the data of an
 * e-invoice (Cgian4_41_septies_d), its formats (Cgian4_41_septies_c) and
 * its statuses (Cgian4_41_septies_g), the categories and data of the
 * transactions (Cgian2_242_nonies_m), the periodicity of the transmissions
 * (Cgian2_242_nonies_o and p) and their due days (Cgian4_41_septies_m and
 * p). The wordings of the texts the modules name by enumeration cases (the
 * mentions, formats, data, statuses and categories) are held here, word for
 * word (LABELS).
 *
 * Local, because no text holds them (CGI ann. IV art. 41 septies C, H and J
 * send to the EN 16931 standard and the DGFiP's external specifications):
 * the business terms of the mentions (BT-47, BG-15, BT-23, BT-8), the BT-23
 * codes B1 / S1 / M1 and B4 / S4 / M4, the specification identifier
 * urn:cen.eu:en16931:2017, the optional statuses and the codes 200 to 213,
 * the transaction category codes TLB1, TPS1, TNT1, TMA1. The wordings of the
 * late payment rate and of the early payment discount are Kledg's (LABELS
 * below); the exemption references of the intra-Community supply and the
 * export come from `Cgian2_242_nonies_a.referenceDeLExoneration`
 * (lib/invoices/zero-rated.ts).
 */

import * as Cgian2242noniesA from '@kledg/law/Cgian2_242_nonies_a'
import * as Cgian2242noniesM from '@kledg/law/Cgian2_242_nonies_m'
import * as Cgian2242noniesO from '@kledg/law/Cgian2_242_nonies_o'
import * as Cgian2242noniesP from '@kledg/law/Cgian2_242_nonies_p'
import * as Cgian441septiesC from '@kledg/law/Cgian4_41_septies_c'
import * as Cgian441septiesD from '@kledg/law/Cgian4_41_septies_d'
import * as Cgian441septiesG from '@kledg/law/Cgian4_41_septies_g'
import * as Cgian441septiesM from '@kledg/law/Cgian4_41_septies_m'
import * as Cgian441septiesP from '@kledg/law/Cgian4_41_septies_p'
import * as Decret200813543 from '@kledg/law/Decret_2008_1354_3'
import * as Decret202212993 from '@kledg/law/Decret_2022_1299_3'
import * as Loi2022115726 from '@kledg/law/Loi_2022_1157_26'
import { UNIT, date, decimal, isoDate, money, optional, textInForce, type CDate, type Option, type Versioned } from '@kledg/law/valeurs'
import type { TextSource } from '@/lib/law/text-source'

/** Categories of loi n° 2008-776, art. 51, referred to by loi n° 2022-1157, art. 26, III, A. */
export type EInvoicingCategory = 'micro' | 'pme' | 'eti' | 'ge'
/** Per ten days (three a month), per month, per two calendar months. */
export type ReportingFrequency = 'decade' | 'month' | 'bimester'
/** VAT regimes of CGI ann. II art. 242 nonies O and P. */
export type EReportingRegime = 'normal-monthly' | 'normal-quarterly' | 'simplified' | 'franchise' | 'flat-rate-refund'
/** "Mention catégorie de l'opération" of an e-invoice (CGI ann. IV art. 41 septies D): LB goods, PS services, LBPS both. */
export type EInvoiceOperationCode = 'LB' | 'PS' | 'LBPS'
export type ReformMentionId = 'customerSiren' | 'deliveryAddress' | 'operationCategory' | 'debitsOption'
/** The categories of transaction of CGI ann. II art. 242 nonies M, I, 4°, a to d. */
export type EReportingTransactionCategory = 'goods' | 'services' | 'notLocatedInFrance' | 'margin'
export type EReportingTransactionField = 'identification' | 'period' | 'debitsOption' | 'category' | 'baseAndTaxByRate' | 'taxDueInFrance' | 'currency' | 'date'
export type EInvoiceFormat = 'cii' | 'ubl' | 'mixed-cii16b-pdfa3' | 'cii-en16931' | 'cii-extended-ctc-fr' | 'ubl-en16931' | 'ubl-extended-ctc-fr' | 'mixed-cii-pdfa3'

/** The article a module applies on `day`, with its Légifrance page from the module's versions; none before its first version. */
function sourceOn<Tag extends string>(label: string, module: Versioned<Tag>, day: string): TextSource[] {
  const url = textInForce(module, day)?.text?.url
  return url ? [{ label, url }] : []
}

const ARTICLE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const JORF = 'https://www.legifrance.gouv.fr/jorf/id/'
const article = (label: string, id: string): TextSource => ({ label, url: `${ARTICLE}${id}` })
const jorf = (label: string, id: string): TextSource => ({ label, url: `${JORF}${id}` })

export const SOURCES = {
  cgi289bis: article('CGI, art. 289 bis', 'LEGIARTI000053546660'),
  cgi290: article('CGI, art. 290', 'LEGIARTI000053546668'),
  cgi290A: article('CGI, art. 290 A', 'LEGIARTI000053546674'),
  cgi290B: article('CGI, art. 290 B', 'LEGIARTI000053546682'),
  mentions: article('CGI, annexe II, art. 242 nonies A', 'LEGIARTI000050811276'),
  platformServices: article('CGI, annexe II, art. 242 nonies E', 'LEGIARTI000054552509'),
  invoiceData: article('CGI, annexe II, art. 242 nonies J', 'LEGIARTI000046385773'),
  transactionData: article('CGI, annexe II, art. 242 nonies M', 'LEGIARTI000054552557'),
  transactionPeriods: article('CGI, annexe II, art. 242 nonies O', 'LEGIARTI000054552567'),
  paymentData: article('CGI, annexe II, art. 242 nonies P', 'LEGIARTI000054552572'),
  decree2022Dates: article('Décret n° 2022-1299 du 7 octobre 2022, art. 3', 'LEGIARTI000049330329'),
  law2022Categories: jorf('Loi n° 2022-1157 du 16 août 2022, art. 26', 'JORFTEXT000046186661'),
  decree2008Thresholds: jorf('Décret n° 2008-1354 du 18 décembre 2008, art. 3', 'JORFTEXT000019961059'),
  law2008Categories: article('Loi n° 2008-776 du 4 août 2008, art. 51', 'LEGIARTI000019285059'),
} as const satisfies Record<string, TextSource>

// ------------------------------------------------------------ size category

/**
 * The categories of companies of loi n° 2008-776, art. 51, that the reform
 * uses: microentreprise, petite et moyenne entreprise (PME), entreprise de
 * taille intermédiaire (ETI), grande entreprise (GE). Not the accounting
 * categories of C. com. L123-16 (Ccom_l123_16.categorieEntreprise, Ccom_d123_200.seuils, Ccom_l123_16_1.dansLesSeuils of @kledg/law): other
 * thresholds, other figures.
 */
const CATEGORY_OF: Record<Decret200813543.Categorie['tag'], EInvoicingCategory> = {
  Microentreprise: 'micro',
  PetiteEtMoyenneEntreprise: 'pme',
  EntrepriseDeTailleIntermediaire: 'eti',
  GrandeEntreprise: 'ge',
}

export const E_INVOICING_CATEGORIES = ['micro', 'pme', 'eti', 'ge'] as const satisfies readonly EInvoicingCategory[]

export interface CategoryFigures {
  /** Average headcount of the reference fiscal year; null when not given (counted as exceeding, the prudent reading). */
  employees: number | null
  /** Chiffre d'affaires annuel of the reference fiscal year (brought to twelve months by the caller). */
  revenueCents: number
  /** Total du bilan at the closing of the reference fiscal year. */
  totalAssetsCents: number
}

/**
 * Category of a company for the dates of the reform, from Decret_2008_1354_3
 * categorieDEntreprise (décret n° 2008-1354, art. 3, for loi n° 2008-776, art. 51,
 * referred to by loi n° 2022-1157, art. 26, III, A), on the figures of the
 * reference fiscal year closed on `asOf`. Kledg does not see a group: the
 * figures are the company's alone, the décret adds those of linked
 * companies (art. 3 and 6), so a subsidiary of a group chooses its category
 * itself. An unknown headcount is Kledg's own prudent reading, not the
 * text's: the company is counted as a GE (the nearest dates), and the page
 * asks for the headcount.
 */
export function eInvoicingCategory(figures: CategoryFigures, asOf: string): { category: EInvoicingCategory; sources: TextSource[] } {
  if (figures.employees === null) return { category: 'ge', sources: [SOURCES.decree2008Thresholds] }
  if (!Number.isFinite(figures.employees) || figures.employees < 0) throw new RangeError(`employees must be a non-negative number, got ${figures.employees}`)
  const law = Decret200813543.categorieDEntreprise({
    dateAppreciationIn: date(asOf),
    effectifIn: decimal(String(figures.employees)),
    chiffreDAffairesIn: money(figures.revenueCents, 'revenueCents'),
    totalDeBilanIn: money(figures.totalAssetsCents, 'totalAssetsCents'),
  })
  if (!law.applicable) throw new RangeError(`No version of décret n° 2008-1354, art. 3 on ${asOf}`)
  return { category: CATEGORY_OF[law.categorie.tag], sources: [...sourceOn('Décret n° 2008-1354 du 18 décembre 2008, art. 3', Decret200813543, asOf), SOURCES.law2008Categories] }
}

/**
 * The reference fiscal year of the category, from
 * Loi_2022_1157_26.exerciceDeReference (loi n° 2022-1157, art. 26,
 * III, A): assessed on 1 January 2025, on the last fiscal year closed before
 * that day, else the first one closed from it. `closingDates` are the last
 * days of the fiscal years ended on `asOf`; `referenceClosing` is null while
 * none qualifies.
 */
export function referenceFiscalYear(input: { asOf: string; closingDates: string[] }): { assessedOn: string; referenceClosing: string | null; sources: TextSource[] } {
  const law = Loi2022115726.exerciceDeReference({ dateAppreciationIn: date(input.asOf), datesDeClotureIn: input.closingDates.map(date) })
  if (!law.applicable) throw new RangeError(`No version of loi n° 2022-1157, art. 26, III on ${input.asOf}`)
  const closing = optional(law.clotureDeLExerciceDeReference)
  return { assessedOn: isoDate(law.dateDAppreciationDeLaCategorie), referenceClosing: closing === null ? null : isoDate(closing), sources: sourceOn(LAW_2022_ARTICLE_26, Loi2022115726, input.asOf) }
}

// ------------------------------------------------------------ calendar

export interface EInvoicingCalendar {
  /** Every company subject to VAT established in France receives its e-invoices through a plateforme agréée from this day. */
  receptionFrom: string
  /** The company issues its e-invoices (CGI art. 289 bis) from this day. */
  issuanceFrom: string
  /** The company transmits its transaction data (CGI art. 290) and payment data (art. 290 A) from this day. */
  eReportingFrom: string
  /** On `asOf`, each obligation is in force for the company. */
  receptionApplies: boolean
  issuanceApplies: boolean
  eReportingApplies: boolean
  sources: TextSource[]
}

/**
 * The dates of the reform for a company, from Loi_2022_1157_26 and
 * Decret_2022_1299_3: reception on 1 September 2026 for every company (loi
 * n° 2022-1157, art. 26, III, A), issuance and e-reporting on 1 September
 * 2026 for a GE, an ETI or a member of an assujetti unique, 1 September
 * 2027 for a micro company or a PME (décret n° 2022-1299, art. 3, in its
 * version of décret n° 2024-266).
 */
export function eInvoicingCalendar(input: { asOf: string; category: EInvoicingCategory; singleTaxableMember?: boolean }): EInvoicingCalendar {
  const calendar = calendarOn(input)
  if (!calendar) throw new RangeError(`No version of décret n° 2022-1299, art. 3 on ${input.asOf}`)
  return { ...calendar, sources: [...calendar.sources, SOURCES.cgi290, SOURCES.cgi290A] }
}

const LAW_2022_ARTICLE_26 = 'Loi n° 2022-1157 du 16 août 2022, art. 26, III'

/**
 * The days of the reform for the company: décret n° 2022-1299, art. 3 for
 * issuance and e-reporting, loi n° 2022-1157, art. 26, III for reception;
 * null when either holds no version on `asOf`.
 */
function calendarOn(input: { asOf: string; category: EInvoicingCategory; singleTaxableMember?: boolean }): EInvoicingCalendar | null {
  const day = date(input.asOf)
  const member = input.singleTaxableMember ?? false
  const D = Decret202212993.CategorieDEntreprise
  const L = Decret200813543.Categorie
  const r = Decret202212993.datesDApplication({ dateAppreciationIn: day, categorieIn: { micro: D.Microentreprise, pme: D.PetiteEtMoyenneEntreprise, eti: D.EntrepriseDeTailleIntermediaire, ge: D.GrandeEntreprise }[input.category](UNIT), membreDUnAssujettiUniqueIn: member })
  const l = Loi2022115726.calendrierDeLaReforme({ dateAppreciationIn: day, categorieIn: { micro: L.Microentreprise, pme: L.PetiteEtMoyenneEntreprise, eti: L.EntrepriseDeTailleIntermediaire, ge: L.GrandeEntreprise }[input.category](UNIT), membreDUnAssujettiUniqueIn: member })
  if (!r.applicable || !l.applicable) return null
  return {
    receptionFrom: isoDate(l.facturesRecuesACompterDu),
    issuanceFrom: isoDate(r.facturesACompterDu),
    eReportingFrom: isoDate(r.donneesACompterDu),
    receptionApplies: l.receptionElectroniqueApplicable,
    issuanceApplies: r.facturesElectroniquesApplicables,
    eReportingApplies: r.transmissionDesDonneesApplicable,
    sources: [...sourceOn('Décret n° 2022-1299 du 7 octobre 2022, art. 3', Decret202212993, input.asOf), ...sourceOn(LAW_2022_ARTICLE_26, Loi2022115726, input.asOf), SOURCES.cgi289bis],
  }
}

// ------------------------------------------------------------ mentions

/** A mention the reform adds to an invoice (Cgian2_242_nonies_a.mentionsAjoutees), with where EN 16931 (and the French CIUS) carries it. */
export interface ReformMention {
  id: ReformMentionId
  /** The paragraph of CGI ann. II art. 242 nonies A, I. */
  paragraph: string
  /** The words of the article. */
  label: string
  /** Business terms of EN 16931-1 carrying it (provisional, see MENTION_BUSINESS_TERMS). */
  businessTerms: string
}

/**
 * Where the mentions go in the e-invoice: the business terms of EN 16931
 * and the DGFiP's external specifications (BT-47 scheme 0002, BG-15, BT-23
 * "cadre de facturation", BT-8 and a note). No text holds them: CGI ann. IV
 * art. 41 septies C and H send to the standard and the specifications.
 */
export const MENTION_BUSINESS_TERMS: Record<ReformMentionId, string> = {
  customerSiren: 'BT-47 (schéma 0002)',
  deliveryAddress: 'BG-15 (BT-75 à BT-80)',
  operationCategory: 'BT-23 (cadre de facturation B1, S1 ou M1)',
  debitsOption: 'BT-8 et note BT-22',
}

// LABELS: the words of CGI ann. II art. 242 nonies A, I, 1°, 7° bis, 8° bis and 11° bis for each mention the module names.
const REFORM_MENTIONS: Record<Cgian2242noniesA.MentionAjoutee['tag'], { id: ReformMentionId; paragraph: string; label: string }> = {
  NumeroDIdentificationDuClient: {
    id: 'customerSiren',
    paragraph: '1°',
    label: "Le numéro d'identification mentionné au premier alinéa de l'article R. 123-221 du code de commerce de l'assujetti et de son client",
  },
  AdresseDeLivraison: { id: 'deliveryAddress', paragraph: '7° bis', label: "L'adresse de livraison des biens si elle est différente de l'adresse du client" },
  NatureDesOperationsMentionnee: {
    id: 'operationCategory',
    paragraph: '8° bis',
    label: "L'information selon laquelle les opérations donnant lieu à facture sont constituées exclusivement de livraisons de biens ou exclusivement de prestations de services ou sont constituées de ces deux catégories d'opérations",
  },
  OptionPourLesDebits: { id: 'debitsOption', paragraph: '11° bis', label: "Option pour le paiement de la taxe d'après les débits" },
}

export interface ReformMentionsInput {
  issueDate: string
  category: EInvoicingCategory
  singleTaxableMember?: boolean
  goods: boolean
  services: boolean
  deliveryAddressDiffers?: boolean
  debitsOption?: boolean
}

/**
 * The mentions décret n° 2022-1299 (art. 1) added to CGI ann. II art. 242
 * nonies A, I (1°, 7° bis, 8° bis, 11° bis) that an invoice issued on
 * `issueDate` carries, from Cgian2_242_nonies_a.mentionsAjoutees: `required` once
 * the reform applies to the issuer, the wording of 11° bis word for word.
 * Null before the first version the law package holds.
 */
export function reformMentions(input: ReformMentionsInput): { required: boolean; issuanceFrom: string; operationCategory: 'goods' | 'services' | 'both'; mentions: ReformMention[]; sources: TextSource[] } | null {
  const calendar = calendarOn({ asOf: input.issueDate, category: input.category, singleTaxableMember: input.singleTaxableMember })
  const law = Cgian2242noniesA.mentionsAjoutees({
    dateAppreciationIn: date(input.issueDate),
    livraisonsDeBiensIn: input.goods,
    prestationsDeServicesIn: input.services,
    adresseDeLivraisonDifferenteIn: input.deliveryAddressDiffers ?? false,
    optionPourLesDebitsIn: input.debitsOption ?? false,
  })
  if (!calendar || !law.applicable) return null
  const nature = law.nature.tag
  return {
    required: calendar.issuanceApplies,
    issuanceFrom: calendar.issuanceFrom,
    operationCategory: nature === 'LesDeuxCategories' ? 'both' : nature === 'ExclusivementDesLivraisonsDeBiens' ? 'goods' : 'services',
    mentions: law.mentions.map((m) => ({ ...REFORM_MENTIONS[m.tag], businessTerms: MENTION_BUSINESS_TERMS[REFORM_MENTIONS[m.tag].id] })),
    sources: [...sourceOn('CGI, annexe II, art. 242 nonies A, I', Cgian2242noniesA, input.issueDate), ...calendar.sources],
  }
}

const OPERATION_CODES: Record<Cgian441septiesD.CategorieDeLOperation['tag'], EInvoiceOperationCode> = { LivraisonDeBiens: 'LB', PrestationDeServices: 'PS', Double: 'LBPS' }

/** The letter of BT-23 for each operation category of CGI ann. IV art. 41 septies D. */
const FRAMEWORK_LETTER: Record<EInvoiceOperationCode, 'B' | 'S' | 'M'> = { LB: 'B', PS: 'S', LBPS: 'M' }

/**
 * The operation category an invoice issued on `issueDate` carries (8° bis),
 * from Cgian4_41_septies_d.donneesDeLaFacture (CGI ann. IV art. 41 septies
 * D, I: LB goods, PS services, LBPS both; an invoice without goods counts as
 * services), written as the "cadre de facturation" BT-23 of the DGFiP's
 * external specifications: B1, S1 or M1, and B4, S4 or M4 for a deposit
 * invoice. The letters and digits are in no text. Before the first version
 * of 41 septies D (10 October 2022), no text gives the category: Kledg
 * writes the code of the same reading.
 */
export function billingFrameworkCode(input: { issueDate: string; goods: boolean; services: boolean; deposit: boolean }): string {
  const law = Cgian441septiesD.donneesDeLaFacture({ dateAppreciationIn: date(input.issueDate), livraisonsDeBiensIn: input.goods, prestationsDeServicesIn: input.services })
  const code: EInvoiceOperationCode = law.applicable ? OPERATION_CODES[law.categorie.tag] : input.goods && input.services ? 'LBPS' : input.goods ? 'LB' : 'PS'
  return `${FRAMEWORK_LETTER[code]}${input.deposit ? '4' : '1'}`
}

// LABELS: the words of CGI ann. IV art. 41 septies D, I and II for each datum the module names.
const INVOICE_DATA: Record<Cgian441septiesD.Donnee['tag'], { id: string; label: string }> = {
  SirenAssujetti: { id: 'sellerSiren', label: "Numéro d'identification mentionné au premier alinéa de l'article R. 123-221 du code de commerce (SIREN)-assujetti" },
  TvaAssujettiOuAssujettiUnique: { id: 'sellerVatNumber', label: "Numéro individuel d'identification prévu à l'article 286 ter du code général des impôts (n° TVA intracommunautaire)-assujetti ou assujetti unique" },
  TvaMembreDeLAssujettiUnique: { id: 'sellerMemberVatNumber', label: "Numéro individuel d'identification prévu à l'article 286 ter du code général des impôts (n° TVA intracommunautaire)-attribué au membre de l'assujetti unique" },
  TvaRepresentantFiscal: { id: 'taxRepresentativeVatNumber', label: "Numéro individuel d'identification prévu à l'article 286 ter du code général des impôts (n° TVA intracommunautaire)-représentant fiscal de l'assujetti" },
  PaysAssujetti: { id: 'sellerCountry', label: 'Pays-assujetti' },
  SirenClient: { id: 'buyerSiren', label: "Numéro d'identification mentionné au premier alinéa de l'article R. 123-221 du code de commerce (SIREN)-client" },
  TvaClient: { id: 'buyerVatNumber', label: "Numéro individuel d'identification prévu à l'article 286 ter du code général des impôts (n° TVA intracommunautaire)-client" },
  PaysClient: { id: 'buyerCountry', label: 'Pays-client' },
  CategorieDeLOperation: { id: 'operationCategory', label: "Mention catégorie de l'opération : livraison de biens (LB)/ prestation de services (PS)/ double (LBPS)" },
  DateDEmission: { id: 'issueDate', label: "Date d'émission de la facture" },
  NumeroUnique: { id: 'invoiceNumber', label: 'Numéro unique de la facture' },
  NumeroDeLaFactureRectifiee: { id: 'correctedInvoiceNumber', label: "Numéro de la facture rectifiée en cas d'émission d'une facture rectificative" },
  OptionPourLesDebits: { id: 'debitsOption', label: "Option pour le paiement de la taxe d'après les débits" },
  TotalHorsTaxeParTaux: { id: 'netTotalByRate', label: "Total hors taxe par taux d'imposition de la taxe" },
  MontantDeTaxeParTaux: { id: 'taxByRate', label: "Montant de la taxe correspondante par taux d'imposition" },
  TauxApplicable: { id: 'vatRate', label: 'Taux de TVA applicable (à différencier si multiples)' },
  SommeTotaleHorsTaxe: { id: 'netTotal', label: 'Somme totale à payer HT' },
  MontantDeLaTaxeAPayer: { id: 'taxTotal', label: 'Montant de la taxe à payer' },
  ReferenceDeLExoneration: { id: 'exemptionReference', label: "En cas d'exonération, la référence à la disposition légale" },
  Devise: { id: 'currency', label: 'Code/ désignation devise de la facture' },
  MentionAutofacturation: { id: 'selfBilling', label: 'Mention " autofacturation "' },
  RegimeParticulier: { id: 'specialScheme', label: 'Référence à un régime particulier visé au 15° et 16° du I de l\'article 242 nonies A' },
  MentionAutoliquidation: { id: 'reverseCharge', label: 'Mention " autoliquidation "' },
  MentionMembreDUnAssujettiUnique: { id: 'singleTaxableMember', label: 'Mention " Membre d\'un assujetti unique "' },
  DateDeLivraisonOuDeFinDExecution: { id: 'deliveryDate', label: 'Date de la livraison du bien ou de la fin d\'exécution de la prestation' },
  DateDeLAcompte: { id: 'depositDate', label: "Date de l'acompte versé si elle est différente de la date d'émission de la facture" },
  MinorationDePrix: { id: 'priceReductions', label: 'Minoration de prix (rabais, remises, ristournes)' },
  MajorationDePrix: { id: 'priceIncreases', label: 'Majoration de prix (frais et charges)' },
  DenominationPrecise: { id: 'itemName', label: 'Dénomination précise du bien livré ou du service rendu' },
  Quantite: { id: 'quantity', label: 'Quantité de biens livrés ou de services rendus' },
  PrixHorsTaxeUnitaire: { id: 'unitNetPrice', label: 'Prix hors taxe de chaque bien livré ou service rendu' },
  AdresseDeLivraison: { id: 'deliveryAddress', label: 'Adresse de livraison des biens, si différente de l\'adresse du client' },
  DateDEmissionDeLaFactureRectifiee: { id: 'correctedInvoiceDate', label: "Date d'émission de la facture rectifiée en cas d'émission de facture rectificative" },
  MentionDEscompte: { id: 'discountMention', label: "Mention d'escompte" },
  EcoParticipation: { id: 'ecoContribution', label: 'Eco-participation (art. L. 541-10 du code de l\'environnement)' },
}

/**
 * The data an e-invoice carries (CGI ann. IV art. 41 septies D, I and II),
 * from Cgian4_41_septies_d.listeDesDonnees, and from when each part is due, from
 * donneesDeLaFacture: the data of I from 1 September 2026, the
 * structured data of II from 1 September 2027 (version of 29 July 2026).
 * Null before the first version of the article.
 */
export function eInvoiceDataOn(asOf: string): {
  base: Array<{ id: string; label: string }>
  additional: Array<{ id: string; label: string }>
  baseDataFrom: string | null
  additionalDataFrom: string | null
  sources: TextSource[]
} | null {
  const day = date(asOf)
  const data = Cgian441septiesD.listeDesDonnees({ dateAppreciationIn: day })
  const due = Cgian441septiesD.donneesDeLaFacture({ dateAppreciationIn: day, livraisonsDeBiensIn: true, prestationsDeServicesIn: true })
  if (!data.applicable || !due.applicable) return null
  const from = (o: Option<CDate>) => {
    const d = optional(o)
    return d === null ? null : isoDate(d)
  }
  return {
    base: data.donneesDuI.map((d) => INVOICE_DATA[d.tag]),
    additional: data.donneesDuIi.map((d) => INVOICE_DATA[d.tag]),
    baseDataFrom: from(due.donneesDuIACompterDu),
    additionalDataFrom: from(due.donneesDuIiACompterDu),
    sources: sourceOn('CGI, annexe IV, art. 41 septies D', Cgian441septiesD, asOf),
  }
}

/**
 * The mention of the late payment penalties an invoice to a professional
 * carries (C. com. L441-10, II; L441-9, I): the default rate, the refinancing
 * rate of the ECB plus `marginPoints` points (defaultPenaltyMargin of
 * lib/late-payments/rules.ts, from Ccom_l441_10.tauxPenalitesRetard of @kledg/law),
 * when the conditions of sale set no other (at least three times the legal
 * interest rate). The amount of the fixed indemnity comes from
 * Ccom_l441_9.mentionsDeReglement, Ccom_d441_5.indemniteForfaitaire of @kledg/law.
 */
// LABELS: wording of the default late payment penalty rate on an invoice (C. com. L441-10, II; Ccom_l441_10.tauxPenalitesRetard gives the rate, Ccom_l441_9.mentionsDeReglement, Ccom_d441_5.indemniteForfaitaire the indemnity, neither the sentence): provisional "taux de la BCE majoré de N points"
export function latePaymentPenaltyMention(marginPoints: number): string {
  return `Pénalités de retard : taux d’intérêt appliqué par la Banque centrale européenne à son opération de refinancement la plus récente, majoré de ${String(marginPoints).replace('.', ',')} points (C. com. art. L. 441-10).`
}

/** The mention of the early payment discount (C. com. L441-9, I): none is granted unless the company says otherwise. */
// LABELS: wording of the early payment discount terms (C. com. L441-9, I): provisional "Pas d’escompte pour paiement anticipé"
export const NO_DISCOUNT_MENTION = 'Pas d’escompte pour paiement anticipé.'

// ------------------------------------------------------------ formats

/** The specification identifier (BT-24) of an invoice at the EN 16931 profile: the standard's, not a text's. */
export const EN16931_SPECIFICATION_ID = 'urn:cen.eu:en16931:2017'

// LABELS: the names of the formats of CGI ann. IV art. 41 septies C for each case the module names.
const FORMATS: Record<Cgian441septiesC.FormatDeFacture['tag'], { id: EInvoiceFormat; label: string }> = {
  Cii: { id: 'cii', label: '« Cross Industry Invoice » CII (UN/CEFACT)' },
  Ubl: { id: 'ubl', label: '« Universal Business Language » (UBL)' },
  MixteCii16bEtPdfA3: { id: 'mixed-cii16b-pdfa3', label: 'Format mixte : XML CII16b et PDF/A3' },
  CiiProfilEn16931: { id: 'cii-en16931', label: 'Profil EN16931 en CII (norme XP Z12-012)' },
  CiiProfilExtendedCtcFr: { id: 'cii-extended-ctc-fr', label: 'Profil EXTENDED-CTC-FR en CII (norme XP Z12-012)' },
  UblProfilEn16931: { id: 'ubl-en16931', label: 'Profil EN16931 en UBL (norme XP Z12-012)' },
  UblProfilExtendedCtcFr: { id: 'ubl-extended-ctc-fr', label: 'Profil EXTENDED-CTC-FR en UBL (norme XP Z12-012)' },
  MixteCiiEtPdfA3: { id: 'mixed-cii-pdfa3', label: 'Format mixte : XML CII au profil EN16931 ou EXTENDED-CTC-FR, et PDF/A3' },
}

/** The formats of CGI ann. IV art. 41 septies C Kledg writes: CII and UBL at the EN 16931 profile, and Factur-X (the mixed format, a PDF/A-3 carrying the CII). */
const WRITTEN_BY_KLEDG: ReadonlySet<EInvoiceFormat> = new Set(['cii', 'ubl', 'mixed-cii16b-pdfa3', 'cii-en16931', 'ubl-en16931', 'mixed-cii-pdfa3'])

/**
 * The formats every platform transmits and receives e-invoices in on
 * `asOf`, from Cgian4_41_septies_c.formatsDeFacture (CGI ann. IV art. 41 septies C:
 * CII, UBL and the mixed format until 28 July 2026; from 29 July 2026 the
 * EN16931 and EXTENDED-CTC-FR profiles in CII and in UBL, and the mixed
 * format), each with whether Kledg writes it. Kledg writes the EN 16931
 * profile, not EXTENDED-CTC-FR. Empty before the first version of the
 * article.
 */
export function eInvoiceFormats(input: { asOf: string }): { formats: Array<{ id: EInvoiceFormat; label: string; writtenByKledg: boolean }>; sources: TextSource[] } {
  const law = Cgian441septiesC.formatsDeFacture({ dateAppreciationIn: date(input.asOf) })
  if (!law.applicable) return { formats: [], sources: [] }
  return { formats: law.formats.map((f) => ({ ...FORMATS[f.tag], writtenByKledg: WRITTEN_BY_KLEDG.has(FORMATS[f.tag].id) })), sources: sourceOn('CGI, annexe IV, art. 41 septies C', Cgian441septiesC, input.asOf) }
}

// ------------------------------------------------------------ statuses

/** The life cycle statuses of an e-invoice, shared by the plateformes agréées (242 nonies E, 6°). */
export const LIFECYCLE_STATUSES = [
  'deposee',
  'emise',
  'recue',
  'mise_a_disposition',
  'prise_en_charge',
  'approuvee',
  'approuvee_partiellement',
  'en_litige',
  'suspendue',
  'completee',
  'refusee',
  'paiement_transmis',
  'encaissee',
  'rejetee',
] as const
export type LifecycleStatus = (typeof LIFECYCLE_STATUSES)[number]

export interface LifecycleStatusSpec {
  status: LifecycleStatus
  /** Code of the status in the flows between platforms (DGFiP's external specifications). */
  code: number
  label: string
  /** Who sets it: the platform of the issuer or of the recipient, the recipient (buyer), the issuer (seller). */
  setBy: 'platform' | 'buyer' | 'seller'
}

const spec = (status: LifecycleStatus, code: number, label: string, setBy: LifecycleStatusSpec['setBy']): LifecycleStatusSpec => ({ status, code, label, setBy })

/**
 * Every status the platforms exchange, with its code: the DGFiP's external
 * specifications (codes 200 to 213), in no text. The statuses of the text,
 * and who sets them, are Cgian4_41_septies_g.statutsDeTraitement (lifecycleStatuses).
 */
export const STATUS_SPECS: readonly LifecycleStatusSpec[] = [
  spec('deposee', 200, 'Déposée', 'platform'),
  spec('emise', 201, 'Émise par la plateforme', 'platform'),
  spec('recue', 202, 'Reçue par la plateforme', 'platform'),
  spec('mise_a_disposition', 203, 'Mise à disposition', 'platform'),
  spec('prise_en_charge', 204, 'Prise en charge', 'buyer'),
  spec('approuvee', 205, 'Approuvée', 'buyer'),
  spec('approuvee_partiellement', 206, 'Approuvée partiellement', 'buyer'),
  spec('en_litige', 207, 'En litige', 'buyer'),
  spec('suspendue', 208, 'Suspendue', 'buyer'),
  spec('completee', 209, 'Complétée', 'seller'),
  spec('refusee', 210, 'Refusée', 'buyer'),
  spec('paiement_transmis', 211, 'Paiement transmis', 'buyer'),
  spec('encaissee', 212, 'Encaissée', 'seller'),
  spec('rejetee', 213, 'Rejetée', 'platform'),
]

const STATUS_OF: Record<Cgian441septiesG.Statut['tag'], LifecycleStatus> = { Depot: 'deposee', Rejet: 'rejetee', Refus: 'refusee', Encaissee: 'encaissee' }
const SET_BY: Record<Cgian441septiesG.Auteur['tag'], LifecycleStatusSpec['setBy']> = { Plateforme: 'platform', Destinataire: 'buyer', Emetteur: 'seller' }

/**
 * The statuses of an e-invoice on `asOf` (CGI ann. II art. 242 nonies E,
 * 6°): `mandatory`, those the platforms make available and transmit to the
 * administration, with who sets them, from Cgian4_41_septies_g.statutsDeTraitement
 * (CGI ann. IV art. 41 septies G: dépôt and rejet by the platform, refus by
 * the recipient, and encaissée by the issuer of services whose VAT is due on
 * receipt, CGI art. 290 A, so only when `cashBasisServices`); the others
 * are optional. None is mandatory before the first version of the article.
 */
export function lifecycleStatuses(input: { asOf: string; cashBasisServices: boolean }): { statuses: Array<LifecycleStatusSpec & { mandatory: boolean }>; sources: TextSource[] } {
  const day = date(input.asOf)
  const law = Cgian441septiesG.statutsDeTraitement({ dateAppreciationIn: day, operationDeLArticle290AIn: input.cashBasisServices })
  const mandatory = new Map(law.applicable ? law.statuts.map((x) => [STATUS_OF[x.tag], SET_BY[Cgian441septiesG.auteurDuStatut({ dateAppreciationIn: day, statutIn: x }).auteur.tag]] as const) : [])
  return {
    statuses: STATUS_SPECS.map((s) => ({ ...s, setBy: mandatory.get(s.status) ?? s.setBy, mandatory: mandatory.has(s.status) })),
    sources: law.applicable ? [...sourceOn('CGI, annexe IV, art. 41 septies G', Cgian441septiesG, input.asOf), SOURCES.cgi290A, SOURCES.platformServices] : [SOURCES.platformServices],
  }
}

// ------------------------------------------------------------ e-reporting

/** VAT regimes the periodicity of the transmissions depends on (CGI art. 287, 298 bis, 302 septies A, 293 B); Kledg has no flat-rate refund regime. */
export type ReportingRegime = Exclude<EReportingRegime, 'flat-rate-refund'>

const regimeO = (regime: EReportingRegime): Cgian2242noniesO.RegimeDImposition => {
  const R = Cgian2242noniesO.RegimeDImposition
  return { 'normal-monthly': R.ReelNormalMensuel, 'normal-quarterly': R.ReelNormalTrimestriel, simplified: R.RegimeSimplifie, franchise: R.FranchiseEnBase, 'flat-rate-refund': R.RemboursementForfaitaire }[regime](UNIT)
}
const regimeP = (regime: EReportingRegime): Cgian2242noniesP.RegimeDImposition => {
  const R = Cgian2242noniesP.RegimeDImposition
  return { 'normal-monthly': R.ReelNormalMensuel, 'normal-quarterly': R.ReelNormalTrimestriel, simplified: R.RegimeSimplifie, franchise: R.FranchiseEnBase, 'flat-rate-refund': R.RemboursementForfaitaire }[regime](UNIT)
}

export interface ReportingSchedule {
  transactions: ReportingFrequency
  payments: ReportingFrequency
  sources: TextSource[]
}

/**
 * Periodicity of the transmissions from Cgian2_242_nonies_o and p.periodicite
 * (CGI ann. II art. 242 nonies O for the transaction data, 242 nonies P, III
 * for the payment data): per ten days and per month for the réel normal
 * mensuel, per month for the réel normal trimestriel and the régime
 * simplifié, per two calendar months for the franchise. The due days of
 * each period: eReportingPeriod. Null before the first version the law
 * package holds (2026-07-29).
 */
export function eReportingSchedule(input: { asOf: string; regime: ReportingRegime }): ReportingSchedule | null {
  const day = date(input.asOf)
  const o = Cgian2242noniesO.periodicite({ dateAppreciationIn: day, regimeIn: regimeO(input.regime), transactionsDansLaPeriodeIn: true })
  const p = Cgian2242noniesP.periodicite({ dateAppreciationIn: day, regimeIn: regimeP(input.regime) })
  if (!o.applicable || !p.applicable) return null
  const freq = (tag: string): ReportingFrequency => (tag === 'TroisParMois' ? 'decade' : tag === 'UneParMois' ? 'month' : 'bimester')
  return {
    transactions: freq(o.frequence.tag),
    payments: freq(p.frequence.tag),
    sources: [...sourceOn('CGI, annexe II, art. 242 nonies O', Cgian2242noniesO, input.asOf), ...sourceOn('CGI, annexe II, art. 242 nonies P', Cgian2242noniesP, input.asOf)],
  }
}

export interface ReportingPeriod {
  start: string
  end: string
  /** First day the data may reach the administration. */
  earliest: string
  /** Last day: the transmission is due on it. */
  dueOn: string
  /** The transmission opens later than the day after the period (the 25th of the next month: simplified regime, franchise). */
  opensLater: boolean
}

/**
 * The transmission period of the data of an operation made (or a payment
 * received) on `date`, and the days it is transmitted, from
 * Cgian4_41_septies_m and p.echeanceDeTransmission (CGI ann. IV art. 41 septies M for the
 * transaction data, 41 septies P for the payment data): réel normal
 * mensuel, transactions per ten days and payments per month, within the ten
 * days after the period; réel normal trimestriel, per month within ten
 * days; régime simplifié, per month, and franchise, per two calendar
 * months, between the 25th and the 30th of the next month (the last day of
 * February for that month).
 */
export function eReportingPeriod(input: { date: string; regime: ReportingRegime; data: 'transactions' | 'payments' }): ReportingPeriod {
  const day = date(input.date)
  const law = input.data === 'transactions'
    ? Cgian441septiesM.echeanceDeTransmission({ dateAppreciationIn: day, regimeIn: regimeO(input.regime) })
    : Cgian441septiesP.echeanceDeTransmission({ dateAppreciationIn: day, regimeIn: regimeP(input.regime) })
  if (!law.applicable) throw new RangeError(`No version of CGI ann. IV art. 41 septies M and P on ${input.date}`)
  const end = isoDate(law.finDeLaPeriode)
  const earliest = isoDate(law.auPlusTot)
  const next = new Date(Date.parse(`${end}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  return { start: isoDate(law.debutDeLaPeriode), end, earliest, dueOn: isoDate(law.auPlusTard), opensLater: earliest > next }
}

/** The codes of the transaction categories in the flows. */
export const TRANSACTION_CATEGORIES = ['TLB1', 'TPS1', 'TNT1', 'TMA1'] as const
export type TransactionCategory = (typeof TRANSACTION_CATEGORIES)[number]

/**
 * The code in the flow of each category of 242 nonies M, I, 4° (a goods,
 * b services, c not located in France, d margin regimes): the DGFiP's
 * external specifications, in no text (CGI ann. IV art. 41 septies J sends
 * to them).
 */
export const TRANSACTION_CATEGORY_CODES: Record<EReportingTransactionCategory, TransactionCategory> = { goods: 'TLB1', services: 'TPS1', notLocatedInFrance: 'TNT1', margin: 'TMA1' }

// LABELS: the words of CGI ann. II art. 242 nonies M, I, 4°, a to d for each category the module names.
const CATEGORIES: Record<Cgian2242noniesM.CategorieDeTransaction['tag'], { id: EReportingTransactionCategory; label: string }> = {
  LivraisonsDeBiensSoumises: { id: 'goods', label: 'Livraisons de biens soumises à la taxe sur la valeur ajoutée' },
  PrestationsDeServicesSoumises: { id: 'services', label: 'Prestations de services soumises à la taxe sur la valeur ajoutée' },
  OperationsNonSitueesEnFrance: {
    id: 'notLocatedInFrance',
    label: "Livraisons de biens et prestations de services réalisées par des assujettis établis en France et qui ne sont pas situées en France en application du 1° du I de l'article 258 A et de l'article 259 B du code général des impôts",
  },
  RegimesDeLaMarge: { id: 'margin', label: "Opérations donnant lieu à l'application des régimes prévus au e du 1 de l'article 266 et aux articles 268 et 297 A du même code" },
}

const FIELDS: Record<Cgian2242noniesM.Donnee['tag'], EReportingTransactionField> = {
  NumeroDIdentification: 'identification',
  Periode: 'period',
  OptionPourLesDebits: 'debitsOption',
  CategorieDeTransaction: 'category',
  BaseEtTaxeParTaux: 'baseAndTaxByRate',
  TaxeDueEnFranceEnEuros: 'taxDueInFrance',
  Devise: 'currency',
  DateDesTransactions: 'date',
}

/**
 * The categories of the transactions with non-taxable persons and the data
 * transmitted for them, from Cgian2_242_nonies_m (CGI
 * ann. II art. 242 nonies M, I), with the codes of the specifications. With the
 * option for debits, the data names it. Null before 2026-07-29.
 */
export function transactionCategories(input: { asOf: string; debitsOption?: boolean }): {
  categories: Array<{ id: EReportingTransactionCategory; code: TransactionCategory; label: string }>
  fields: EReportingTransactionField[]
  sources: TextSource[]
} | null {
  const day = date(input.asOf)
  const c = Cgian2242noniesM.categoriesDeTransaction({ dateAppreciationIn: day })
  const d = Cgian2242noniesM.donneesAttendues({ dateAppreciationIn: day, optionPourLesDebitsIn: input.debitsOption ?? false })
  if (!c.applicable) return null
  return {
    categories: c.categories.map((x) => ({ ...CATEGORIES[x.tag], code: TRANSACTION_CATEGORY_CODES[CATEGORIES[x.tag].id] })),
    fields: d.donnees.map((x) => FIELDS[x.tag]),
    sources: sourceOn('CGI, annexe II, art. 242 nonies M', Cgian2242noniesM, input.asOf),
  }
}
