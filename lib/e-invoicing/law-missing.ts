/**
 * The figures of the e-invoicing reform that @kledg/law does not give yet
 * (0.14.0 holds invoiceNumbering, invoiceVatTotals, latePaymentMentions,
 * simplifiedInvoiceMentions, vatDueRule and companySize, nothing of CGI art.
 * 289 bis, 290, 290 A or of their décrets). Each one is isolated here, behind
 * a function shaped like the law function expected from kledghq/law, with a
 * LAW-MISSING note naming what is missing and its source: swapping a
 * provisional value for the law is a change of this file only. Pure and
 * client-safe.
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
 * categories), décret n° 2008-1354, art. 3 (their thresholds), the arrêtés
 * of 7 October 2022 and 27 July 2026 (formats, statuses, due days of the
 * transmissions). Their values below are provisional and say so.
 */

import type { LawSource } from '@kledg/law'

export type { LawSource }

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
export const E_INVOICING_CATEGORIES = ['micro', 'pme', 'eti', 'ge'] as const
export type EInvoicingCategory = (typeof E_INVOICING_CATEGORIES)[number]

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
 * The dates of the reform for a company (décret n° 2022-1299, art. 3, in its
 * version of décret n° 2024-266): every company receives from 1 September
 * 2026 (III); a GE or an ETI, or a member of an assujetti unique, issues
 * and transmits from 1 September 2026 (I and II, first paragraphs); a micro
 * company or a PME from 1 September 2027 (second paragraphs).
 */
// LAW-MISSING: dates of décret 2022-1299 art. 3 (version of décret 2024-266; expected from kledghq/law as "e-invoicing calendar"): provisional 2026-09-01 for reception and for GE and ETI, 2027-09-01 for micro and PME
export function eInvoicingCalendar(input: { category: EInvoicingCategory; singleTaxableMember?: boolean }): EInvoicingCalendar {
  const early = '2026-09-01'
  const late = '2027-09-01'
  const issuer = input.singleTaxableMember || input.category === 'ge' || input.category === 'eti' ? early : late
  return { receptionFrom: early, issuanceFrom: issuer, eReportingFrom: issuer, sources: [SOURCES.decree2022Dates, SOURCES.cgi289bis, SOURCES.cgi290, SOURCES.cgi290A] }
}

// ------------------------------------------------------------ mentions

/** A mention the reform adds to an invoice, with where EN 16931 (and the French CIUS) carries it. */
export interface ReformMention {
  id: 'customerSiren' | 'deliveryAddress' | 'operationCategory' | 'debitsOption'
  /** The paragraph of CGI ann. II art. 242 nonies A, I. */
  paragraph: string
  label: string
  /** Business terms of EN 16931-1 carrying it. */
  businessTerms: string
  /** When it is required. */
  when: string
}

/**
 * The four mentions décret n° 2022-1299 (art. 1) added to CGI ann. II art.
 * 242 nonies A, I, for the invoices issued from the dates of its art. 3:
 * the SIREN of the customer (1°), the delivery address when it differs from
 * the customer's (7° bis), whether the invoice bills goods, services or both
 * (8° bis), the option for debits (11° bis). Where they go in the document
 * is set by the arrêté of the formats (not held locally): provisionally the
 * external specifications of the DGFiP (BT-47 scheme 0002, BG-15, BT-23
 * "cadre de facturation" B1 / S1 / M1, BT-8 and a note).
 */
// LAW-MISSING: the mentions of the reform and their business terms (CGI ann. II art. 242 nonies A, I, 1°, 7° bis, 8° bis, 11° bis; arrêté of 7 October 2022 for the formats; expected from kledghq/law as "e-invoice mentions"): provisional list below
export function reformMentions(): { mentions: ReformMention[]; sources: LawSource[] } {
  return {
    mentions: [
      { id: 'customerSiren', paragraph: '1°', label: 'Numéro SIREN du client', businessTerms: 'BT-47 (schéma 0002)', when: 'Client assujetti identifié en France.' },
      { id: 'deliveryAddress', paragraph: '7° bis', label: 'Adresse de livraison des biens si elle diffère de celle du client', businessTerms: 'BG-15 (BT-75 à BT-80)', when: 'Livraison de biens à une autre adresse que celle du client.' },
      { id: 'operationCategory', paragraph: '8° bis', label: 'Nature des opérations : livraisons de biens, prestations de services, ou les deux', businessTerms: 'BT-23 (cadre de facturation B1, S1 ou M1)', when: 'Toujours.' },
      { id: 'debitsOption', paragraph: '11° bis', label: 'Option pour le paiement de la taxe d’après les débits', businessTerms: 'BT-8 et note BT-22', when: 'Prestataire ayant opté pour les débits.' },
    ],
    sources: [SOURCES.mentions, SOURCES.decree2022Dates, SOURCES.order2022],
  }
}

/** The wording of the mention of 11° bis, as the article writes it. */
// LAW-MISSING: wording of the mention of the option for debits (CGI ann. II art. 242 nonies A, I, 11° bis): provisional, the words of the article
export const DEBITS_OPTION_MENTION = 'Option pour le paiement de la taxe d’après les débits'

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
 * rate of the ECB plus 10 points, when the conditions of sale set no other
 * (at least three times the legal interest rate). The amount of the fixed
 * indemnity comes from latePaymentMentions of @kledg/law.
 */
// LAW-MISSING: default late payment penalty rate wording (C. com. L441-10, II; latePaymentMentions of @kledg/law gives the indemnity, not the rate): provisional "taux de la BCE majoré de 10 points"
export const LATE_PAYMENT_PENALTY_MENTION =
  'Pénalités de retard : taux d’intérêt appliqué par la Banque centrale européenne à son opération de refinancement la plus récente, majoré de 10 points (C. com. art. L. 441-10).'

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

/** VAT regimes the periodicity of the transmissions depends on (CGI art. 287, 298 bis, 302 septies A, 293 B). */
export type ReportingRegime = 'normal-monthly' | 'normal-quarterly' | 'simplified' | 'franchise'

/** How often data is transmitted: per ten days, per month, per two calendar months. */
export type ReportingFrequency = 'decade' | 'month' | 'bimester'

export interface ReportingSchedule {
  transactions: ReportingFrequency
  payments: ReportingFrequency
  /** Days after the end of a period the transmission is due: provisional, the arrêté sets the due days. */
  dueDaysAfterPeriod: { transactions: number; payments: number }
  sources: LawSource[]
}

/**
 * Periodicity of the transmissions (CGI ann. II art. 242 nonies O for the
 * transaction data, 242 nonies P, III for the payment data):
 * - régime réel normal mensuel: transactions three times a month (per ten
 *   days), payments once a month;
 * - réel normal trimestriel and régime simplifié: transactions and payments
 *   once a month;
 * - franchise en base: transactions and payments every two calendar months.
 * Nothing is transmitted for a period without transaction (242 nonies O).
 * The due days are set by arrêté (not held locally): provisionally ten days
 * after the end of the period for a regime with a monthly or ten-day
 * periodicity of the transactions, and the last day of the month after the
 * period for the simplified regime and the franchise (the calendar of the
 * external specifications of the DGFiP, version 3, rounded to whole days).
 */
// LAW-MISSING: periodicity of e-reporting by VAT regime (CGI ann. II art. 242 nonies O and P, III; expected from kledghq/law as "e-reporting schedule") and the due days of the transmissions (arrêté not held): provisional 10 days after the period, 30 for the simplified regime and the franchise
export function eReportingSchedule(regime: ReportingRegime): ReportingSchedule {
  const sources = [SOURCES.transactionPeriods, SOURCES.paymentData, SOURCES.order2026]
  switch (regime) {
    case 'normal-monthly':
      return { transactions: 'decade', payments: 'month', dueDaysAfterPeriod: { transactions: 10, payments: 10 }, sources }
    case 'normal-quarterly':
      return { transactions: 'month', payments: 'month', dueDaysAfterPeriod: { transactions: 10, payments: 10 }, sources }
    case 'simplified':
      return { transactions: 'month', payments: 'month', dueDaysAfterPeriod: { transactions: 30, payments: 30 }, sources }
    case 'franchise':
      return { transactions: 'bimester', payments: 'bimester', dueDaysAfterPeriod: { transactions: 30, payments: 30 }, sources }
  }
}

/** The categories of the transactions with non-taxable persons (242 nonies M, I, 4°). */
export const TRANSACTION_CATEGORIES = ['TLB1', 'TPS1', 'TNT1', 'TMA1'] as const
export type TransactionCategory = (typeof TRANSACTION_CATEGORIES)[number]

/**
 * The categories of 242 nonies M, I, 4°, with their codes in the flow of
 * the external specifications of the DGFiP: a) goods subject to VAT (TLB1),
 * b) services subject to VAT (TPS1), c) supplies not located in France
 * under 258 A, I, 1° and 259 B (TNT1), d) margin regimes of 266, 1, e,
 * 268 and 297 A (TMA1).
 */
// LAW-MISSING: codes of the transaction categories (CGI ann. II art. 242 nonies M, I, 4°, a to d; codes of the arrêté of the formats): provisional TLB1, TPS1, TNT1, TMA1
export function transactionCategories(): { categories: Array<{ code: TransactionCategory; label: string }>; sources: LawSource[] } {
  return {
    categories: [
      { code: 'TLB1', label: 'Livraisons de biens soumises à la TVA' },
      { code: 'TPS1', label: 'Prestations de services soumises à la TVA' },
      { code: 'TNT1', label: 'Opérations non situées en France (ventes à distance, prestations de l’art. 259 B)' },
      { code: 'TMA1', label: 'Régimes de la marge (art. 266, 1, e, 268 et 297 A)' },
    ],
    sources: [SOURCES.transactionData],
  }
}
