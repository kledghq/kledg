/**
 * The e-invoicing reform: what @kledg/law gives is called here, what it
 * does not give yet is isolated here, behind a function shaped like the law
 * function expected from kledghq/law, with a LAW-MISSING note naming what is
 * missing and its source: swapping a provisional value for the law is a
 * change of this file only. Pure and client-safe.
 *
 * From @kledg/law (0.19.0): the issuance and e-reporting days
 * (eInvoicingCalendar, décret n° 2022-1299, art. 3), the mentions of the
 * reform (reformMentions, CGI ann. II art. 242 nonies A, I), the categories
 * and data of the transactions (eReportingTransactionData, 242 nonies M)
 * and the periodicity of the transmissions (eReportingSchedule, 242 nonies O
 * and P). Still provisional: the day of reception, the size category, the
 * business terms and codes, the formats, the statuses and the due days.
 *
 * Texts read (local LEGI extract of DILA, consolidated on 2026-12-13):
 * - CGI art. 289 bis (LEGIARTI000053546660), 290 (LEGIARTI000053546668), 290 A
 *   (LEGIARTI000053546674), 290 B (LEGIARTI000053546682), as amended by loi
 *   n° 2023-1322, art. 91 and loi n° 2025-127;
 * - CGI ann. II art. 242 nonies A (LEGIARTI000050811276), 242 nonies E, J, M,
 *   O and P (décret n° 2022-1299 as modified by décret n° 2026-677);
 * - décret n° 2022-1299, art. 3 (LEGIARTI000049330329, version of décret
 *   n° 2024-266): the dates.
 * Not held locally (titles only): loi n° 2022-1157, art. 26 (the size
 * categories and the duty to receive), décret n° 2008-1354, art. 3 (their
 * thresholds), the arrêtés of 7 October 2022 and 27 July 2026 (formats,
 * statuses, due days of the transmissions). Their values below are
 * provisional and say so.
 */

import {
  eInvoicingCalendar as lawEInvoicingCalendar,
  eReportingSchedule as lawEReportingSchedule,
  eReportingTransactionData,
  reformMentions as lawReformMentions,
  type EInvoicingCategory,
  type EReportingRegime,
  type EReportingTransactionCategory,
  type EReportingTransactionField,
  type LawSource,
  type ReformMentionId,
  type ReportingFrequency,
} from '@kledg/law'

export type { EInvoicingCategory, EReportingTransactionCategory, LawSource, ReformMentionId, ReportingFrequency }

const ARTICLE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const JORF = 'https://www.legifrance.gouv.fr/jorf/id/'
const article = (label: string, id: string): LawSource => ({ label, url: `${ARTICLE}${id}` })
const jorf = (label: string, id: string): LawSource => ({ label, url: `${JORF}${id}` })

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
  order2022: jorf('Arrêté du 7 octobre 2022 relatif à la généralisation de la facturation électronique', 'JORFTEXT000046383471'),
  order2026: jorf('Arrêté du 27 juillet 2026 relatif à la généralisation de la facturation électronique', 'JORFTEXT000054499535'),
} as const satisfies Record<string, LawSource>

// ------------------------------------------------------------ size category

/**
 * The categories of companies of loi n° 2008-776, art. 51, that the reform
 * uses: microentreprise, petite et moyenne entreprise (PME), entreprise de
 * taille intermédiaire (ETI), grande entreprise (GE). Not the accounting
 * categories of C. com. L123-16 (companySize of @kledg/law): other
 * thresholds, other figures.
 */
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
 * Category of a company for the dates of the reform (décret n° 2022-1299,
 * art. 3, which refers to loi n° 2022-1157, art. 26, III, A, which refers to
 * loi n° 2008-776, art. 51 and its décret n° 2008-1354, art. 3):
 * - micro: fewer than 10 persons, and a turnover or a balance sheet total of
 *   2 M€ at most;
 * - PME: not micro, fewer than 250 persons, and a turnover of 50 M€ at most
 *   or a balance sheet total of 43 M€ at most;
 * - ETI: not PME, fewer than 5 000 persons, and a turnover of 1 500 M€ at
 *   most or a balance sheet total of 2 000 M€ at most;
 * - GE: the others.
 * The category is assessed on the last fiscal year closed before
 * 1 January 2025 or, failing one, on the first fiscal year closed from that
 * day (referenceFiscalYearRule). A company member of an assujetti unique
 * (CGI art. 256 C) issues from the first date whatever its category.
 * Kledg does not see a group: the figures are the company's alone, the
 * décret 2008-1354 adds those of linked companies (art. 3 and 6), so a
 * subsidiary of a group should choose its category itself.
 */
// LAW-MISSING: categories of loi 2008-776 art. 51 and their thresholds (décret 2008-1354 art. 3, referred to by loi 2022-1157 art. 26, III, A and décret 2022-1299 art. 3; expected from kledghq/law as "e-invoicing size category"): provisional 10 / 250 / 5 000 persons, 2 M€ / 50 M€ or 43 M€ / 1 500 M€ or 2 000 M€
export function eInvoicingCategory(figures: CategoryFigures): { category: EInvoicingCategory; thresholds: Record<'micro' | 'pme' | 'eti', { employeesBelow: number; revenueCents: number; totalAssetsCents: number }>; sources: LawSource[] } {
  const thresholds = {
    micro: { employeesBelow: 10, revenueCents: 200_000_000, totalAssetsCents: 200_000_000 },
    pme: { employeesBelow: 250, revenueCents: 5_000_000_000, totalAssetsCents: 4_300_000_000 },
    eti: { employeesBelow: 5_000, revenueCents: 150_000_000_000, totalAssetsCents: 200_000_000_000 },
  }
  // Unknown headcount: counted as exceeding every threshold (the prudent reading, as companySize does)
  const below = (limit: number) => figures.employees !== null && figures.employees < limit
  const within = (t: { employeesBelow: number; revenueCents: number; totalAssetsCents: number }) =>
    below(t.employeesBelow) && (figures.revenueCents <= t.revenueCents || figures.totalAssetsCents <= t.totalAssetsCents)
  const category: EInvoicingCategory = within(thresholds.micro) ? 'micro' : within(thresholds.pme) ? 'pme' : within(thresholds.eti) ? 'eti' : 'ge'
  return { category, thresholds, sources: [SOURCES.decree2022Dates, SOURCES.law2022Categories, SOURCES.decree2008Thresholds] }
}

/**
 * The fiscal year the category is assessed on (loi n° 2022-1157, art. 26,
 * III, A): the last one closed before `before`, else the first one closed
 * on or after it.
 */
// LAW-MISSING: reference fiscal year of the category (loi 2022-1157 art. 26, III, A, as amended by loi 2023-1322 art. 91): provisional, the last fiscal year closed before 2025-01-01, else the first closed from that day
export function referenceFiscalYearRule(): { closedBefore: string; sources: LawSource[] } {
  return { closedBefore: '2025-01-01', sources: [SOURCES.law2022Categories] }
}

// ------------------------------------------------------------ calendar

export interface EInvoicingCalendar {
  /** Every company subject to VAT established in France receives its e-invoices through a plateforme agréée from this day. */
  receptionFrom: string
  /** The company issues its e-invoices (CGI art. 289 bis) from this day. */
  issuanceFrom: string
  /** The company transmits its transaction data (CGI art. 290) and payment data (art. 290 A) from this day. */
  eReportingFrom: string
  sources: LawSource[]
}

/**
 * The day every company subject to VAT established in France must be able
 * to receive e-invoices: the law package leaves it out, its text (loi
 * n° 2022-1157, art. 26) is not held.
 */
// LAW-MISSING: day of the duty to receive e-invoices (loi 2022-1157 art. 26, as amended by loi 2023-1322 art. 91; expected from kledghq/law in eInvoicingCalendar): provisional 2026-09-01
export const RECEPTION_FROM = '2026-09-01'

/**
 * The dates of the reform for a company: issuance and e-reporting from
 * eInvoicingCalendar of @kledg/law (décret n° 2022-1299, art. 3, in its
 * version of décret n° 2024-266: 1 September 2026 for a GE, an ETI or a
 * member of an assujetti unique, 1 September 2027 for a micro company or a
 * PME), reception from RECEPTION_FROM.
 */
export function eInvoicingCalendar(input: { asOf: string; category: EInvoicingCategory; singleTaxableMember?: boolean }): EInvoicingCalendar {
  const law = lawEInvoicingCalendar({ asOf: input.asOf, category: input.category, singleTaxableMember: input.singleTaxableMember ?? false })
  if (!law.applicable) throw new RangeError(`No version of décret n° 2022-1299, art. 3 on ${input.asOf}`)
  return {
    receptionFrom: RECEPTION_FROM,
    issuanceFrom: law.issuanceFrom,
    eReportingFrom: law.eReportingFrom,
    sources: [...law.sources, SOURCES.cgi290, SOURCES.cgi290A, SOURCES.law2022Categories],
  }
}

// ------------------------------------------------------------ mentions

/** A mention the reform adds to an invoice (reformMentions of @kledg/law), with where EN 16931 (and the French CIUS) carries it. */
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
 * Where the mentions go in the e-invoice: set by the arrêté of the formats
 * (not held locally); provisionally the external specifications of the
 * DGFiP (BT-47 scheme 0002, BG-15, BT-23 "cadre de facturation" B1 / S1 /
 * M1, BT-8 and a note).
 */
// LAW-MISSING: business terms of the mentions of the reform (arrêté of 7 October 2022 for the formats; not in reformMentions of @kledg/law): provisional BT-47, BG-15, BT-23, BT-8 and note BT-22
export const MENTION_BUSINESS_TERMS: Record<ReformMentionId, string> = {
  customerSiren: 'BT-47 (schéma 0002)',
  deliveryAddress: 'BG-15 (BT-75 à BT-80)',
  operationCategory: 'BT-23 (cadre de facturation B1, S1 ou M1)',
  debitsOption: 'BT-8 et note BT-22',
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
 * `issueDate` carries, from reformMentions of @kledg/law: `required` once
 * the reform applies to the issuer, the wording of 11° bis word for word.
 * Null before the first version the law package holds.
 */
export function reformMentions(input: ReformMentionsInput): { required: boolean; issuanceFrom: string; operationCategory: 'goods' | 'services' | 'both'; mentions: ReformMention[]; sources: LawSource[] } | null {
  const law = lawReformMentions({ ...input, singleTaxableMember: input.singleTaxableMember ?? false })
  if (!law.applicable) return null
  return {
    required: law.required,
    issuanceFrom: law.issuanceFrom,
    operationCategory: law.operationCategory,
    mentions: law.mentions.map((m) => ({ ...m, businessTerms: MENTION_BUSINESS_TERMS[m.id] })),
    sources: [...law.sources, SOURCES.order2022],
  }
}

/**
 * The "cadre de facturation" (BT-23) of an invoice by the nature of its
 * operations (8° bis): B1 goods only, S1 services only, M1 both; deposit
 * invoices are S4 / B4 / M4. External specifications of the DGFiP (version
 * 3), not a text in force held locally.
 */
// LAW-MISSING: codes of the "cadre de facturation" BT-23 (arrêté of 7 October 2022 and external specifications of the DGFiP; expected from kledghq/law): provisional B1, S1, M1 and B4, S4, M4 for a deposit invoice
export function billingFrameworkCode(input: { goods: boolean; services: boolean; deposit: boolean }): string {
  const letter = input.goods && input.services ? 'M' : input.goods ? 'B' : 'S'
  return `${letter}${input.deposit ? '4' : '1'}`
}

/**
 * The mention of the late payment penalties an invoice to a professional
 * carries (C. com. L441-10, II; L441-9, I): the default rate, the refinancing
 * rate of the ECB plus `marginPoints` points (defaultPenaltyMargin of
 * lib/late-payments/rules.ts, from latePaymentPenaltyRate of @kledg/law),
 * when the conditions of sale set no other (at least three times the legal
 * interest rate). The amount of the fixed indemnity comes from
 * latePaymentMentions of @kledg/law.
 */
// LAW-MISSING: wording of the default late payment penalty rate on an invoice (C. com. L441-10, II; latePaymentPenaltyRate gives the rate, latePaymentMentions the indemnity, neither the sentence): provisional "taux de la BCE majoré de N points"
export function latePaymentPenaltyMention(marginPoints: number): string {
  return `Pénalités de retard : taux d’intérêt appliqué par la Banque centrale européenne à son opération de refinancement la plus récente, majoré de ${String(marginPoints).replace('.', ',')} points (C. com. art. L. 441-10).`
}

/** The mention of the early payment discount (C. com. L441-9, I): none is granted unless the company says otherwise. */
// LAW-MISSING: wording of the early payment discount terms (C. com. L441-9, I): provisional "Pas d’escompte pour paiement anticipé"
export const NO_DISCOUNT_MENTION = 'Pas d’escompte pour paiement anticipé.'

/**
 * The mention of a sale at 0 % that is not one of the exemptions of
 * vatExemption (@kledg/law) nor the franchise (CGI ann. II art. 242 nonies
 * A, I, 12°: the reference of the provision): an exempt intra-Community
 * supply of goods (category K, CGI art. 262 ter, I), an exempt export of
 * goods (G, art. 262, I), a service located outside France under the
 * general rule of art. 259, 1° (O). From 2027 the CIBS renumbers them; until
 * the law gives the mentions, Kledg writes the CGI ones.
 */
// LAW-MISSING: invoice mentions of the exempt intra-Community supply, the exempt export and the service located abroad (CGI ann. II art. 242 nonies A, I, 12°; CGI art. 262 ter, I, 262, I and 259; CIBS from 2027): provisional CGI wordings
export function zeroRateMention(category: 'K' | 'G' | 'O'): string {
  switch (category) {
    case 'K':
      return 'Exonération de TVA, article 262 ter, I du CGI (livraison intracommunautaire)'
    case 'G':
      return 'Exonération de TVA, article 262, I du CGI (exportation)'
    case 'O':
      return 'TVA non applicable, article 259 du CGI (prestation située hors de France)'
  }
}

// ------------------------------------------------------------ formats

/**
 * The formats of an e-invoice (the "socle" of the arrêté of the formats):
 * UBL 2.1, UN/CEFACT CII D16B and Factur-X (a PDF/A-3 carrying the CII),
 * each at least at the level of EN 16931. Kledg writes the EN 16931 profile.
 */
// LAW-MISSING: the base formats and their minimal profile (arrêté of 7 October 2022, as amended on 27 July 2026; not held locally): provisional UBL, CII, Factur-X at the EN 16931 profile
export function eInvoiceFormats(): { formats: Array<{ id: 'factur-x' | 'cii' | 'ubl'; label: string }>; specificationId: string; sources: LawSource[] } {
  return {
    formats: [
      { id: 'factur-x', label: 'Factur-X (PDF/A-3 et XML CII), profil EN 16931' },
      { id: 'cii', label: 'UN/CEFACT CII D16B' },
      { id: 'ubl', label: 'UBL 2.1' },
    ],
    specificationId: 'urn:cen.eu:en16931:2017',
    sources: [SOURCES.order2022, SOURCES.order2026],
  }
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
  /** Code of the status in the flows between platforms. */
  code: number
  label: string
  /** Transmitted to the administration: the statuses the arrêté makes mandatory. */
  mandatory: boolean
  /** Who sets it: the platform of the issuer or of the recipient, the recipient (buyer), the issuer (seller). */
  setBy: 'platform' | 'buyer' | 'seller'
}

/**
 * The statuses of an e-invoice (CGI ann. II art. 242 nonies E, 6°, "statuts
 * de traitement"): their list, codes and which ones are mandatory are set by
 * arrêté (not held locally). Provisionally the external specifications of
 * the DGFiP: déposée, rejetée, refusée and encaissée are mandatory; the
 * others are optional. "Encaissée" is set by the seller of services whose
 * VAT is due on receipt (CGI art. 290 A).
 */
// LAW-MISSING: list, codes and mandatory statuses of the life cycle (arrêté of 7 October 2022 as amended; CGI ann. II art. 242 nonies E, 6°; expected from kledghq/law as "e-invoice statuses"): provisional codes 200 to 213, mandatory 200, 210, 212, 213
export function lifecycleStatuses(): { statuses: LifecycleStatusSpec[]; sources: LawSource[] } {
  const s = (status: LifecycleStatus, code: number, label: string, setBy: LifecycleStatusSpec['setBy'], mandatory = false): LifecycleStatusSpec => ({ status, code, label, mandatory, setBy })
  return {
    statuses: [
      s('deposee', 200, 'Déposée', 'platform', true),
      s('emise', 201, 'Émise par la plateforme', 'platform'),
      s('recue', 202, 'Reçue par la plateforme', 'platform'),
      s('mise_a_disposition', 203, 'Mise à disposition', 'platform'),
      s('prise_en_charge', 204, 'Prise en charge', 'buyer'),
      s('approuvee', 205, 'Approuvée', 'buyer'),
      s('approuvee_partiellement', 206, 'Approuvée partiellement', 'buyer'),
      s('en_litige', 207, 'En litige', 'buyer'),
      s('suspendue', 208, 'Suspendue', 'buyer'),
      s('completee', 209, 'Complétée', 'seller'),
      s('refusee', 210, 'Refusée', 'buyer', true),
      s('paiement_transmis', 211, 'Paiement transmis', 'buyer'),
      s('encaissee', 212, 'Encaissée', 'seller', true),
      s('rejetee', 213, 'Rejetée', 'platform', true),
    ],
    sources: [SOURCES.platformServices, SOURCES.cgi290A, SOURCES.order2022],
  }
}

// ------------------------------------------------------------ e-reporting

/** VAT regimes the periodicity of the transmissions depends on (CGI art. 287, 298 bis, 302 septies A, 293 B); Kledg has no flat-rate refund regime. */
export type ReportingRegime = Exclude<EReportingRegime, 'flat-rate-refund'>

export interface ReportingSchedule {
  transactions: ReportingFrequency
  payments: ReportingFrequency
  /** Days after the end of a period the transmission is due: provisional, the arrêté sets the due days. */
  dueDaysAfterPeriod: { transactions: number; payments: number }
  sources: LawSource[]
}

/**
 * The due days of the transmissions, set by arrêté (not held locally):
 * provisionally ten days after the end of the period for a regime with a
 * monthly or ten-day periodicity of the transactions, and the last day of
 * the month after the period for the simplified regime and the franchise
 * (the calendar of the external specifications of the DGFiP, version 3,
 * rounded to whole days).
 */
// LAW-MISSING: due days of the e-reporting transmissions (arrêté of 27 July 2026, not held; eReportingSchedule of @kledg/law gives the periodicity only): provisional 10 days after the period, 30 for the simplified regime and the franchise
export function eReportingDueDays(regime: ReportingRegime): { transactions: number; payments: number } {
  return regime === 'simplified' || regime === 'franchise' ? { transactions: 30, payments: 30 } : { transactions: 10, payments: 10 }
}

/**
 * Periodicity of the transmissions from eReportingSchedule of @kledg/law
 * (CGI ann. II art. 242 nonies O for the transaction data, 242 nonies P, III
 * for the payment data): per ten days and per month for the réel normal
 * mensuel, per month for the réel normal trimestriel and the régime
 * simplifié, per two calendar months for the franchise; with the
 * provisional due days of eReportingDueDays. Null before the first version
 * the law package holds (2026-07-29).
 */
export function eReportingSchedule(input: { asOf: string; regime: ReportingRegime }): ReportingSchedule | null {
  const law = lawEReportingSchedule(input)
  if (!law.applicable) return null
  return { transactions: law.transactions, payments: law.payments, dueDaysAfterPeriod: eReportingDueDays(input.regime), sources: [...law.sources, SOURCES.order2026] }
}

/** The codes of the transaction categories in the flows. */
export const TRANSACTION_CATEGORIES = ['TLB1', 'TPS1', 'TNT1', 'TMA1'] as const
export type TransactionCategory = (typeof TRANSACTION_CATEGORIES)[number]

/**
 * The code in the flow of each category of 242 nonies M, I, 4° (a goods,
 * b services, c not located in France, d margin regimes), set by the arrêté
 * of the formats (III), not held: provisionally those of the external
 * specifications of the DGFiP.
 */
// LAW-MISSING: codes of the transaction categories (CGI ann. II art. 242 nonies M, III: arrêté of the formats, not held; eReportingTransactionData of @kledg/law gives the categories): provisional TLB1, TPS1, TNT1, TMA1
export const TRANSACTION_CATEGORY_CODES: Record<EReportingTransactionCategory, TransactionCategory> = { goods: 'TLB1', services: 'TPS1', notLocatedInFrance: 'TNT1', margin: 'TMA1' }

/**
 * The categories of the transactions with non-taxable persons and the data
 * transmitted for them, from eReportingTransactionData of @kledg/law (CGI
 * ann. II art. 242 nonies M, I), with the provisional codes. With the
 * option for debits, the data names it. Null before 2026-07-29.
 */
export function transactionCategories(input: { asOf: string; debitsOption?: boolean }): {
  categories: Array<{ id: EReportingTransactionCategory; code: TransactionCategory; label: string }>
  fields: EReportingTransactionField[]
  sources: LawSource[]
} | null {
  const law = eReportingTransactionData({ asOf: input.asOf, debitsOption: input.debitsOption ?? false })
  if (!law.applicable) return null
  return { categories: law.categories.map((c) => ({ ...c, code: TRANSACTION_CATEGORY_CODES[c.id] })), fields: law.fields, sources: law.sources }
}
