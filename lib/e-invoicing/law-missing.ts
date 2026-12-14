/**
 * The e-invoicing reform: what @kledg/law gives is called here, what no
 * text gives is isolated here with a note naming where it comes from.
 * Pure and client-safe.
 *
 * From @kledg/law (0.24.0): the size category (eInvoicingCategory, décret
 * n° 2008-1354, art. 3) and its reference fiscal year
 * (eInvoicingReferenceFiscalYear, loi n° 2022-1157, art. 26, III, A), the
 * days of reception, issuance and e-reporting (eInvoicingCalendar, loi
 * n° 2022-1157, art. 26, III and décret n° 2022-1299, art. 3), the mentions
 * of the reform (reformMentions, CGI ann. II art. 242 nonies A, I), the
 * operation category and the data of an e-invoice (eInvoiceOperationCategory
 * and eInvoiceData, CGI ann. IV art. 41 septies D), its formats
 * (eInvoiceFormats, 41 septies C) and its statuses (eInvoiceStatuses, 41
 * septies G), the categories and data of the transactions
 * (eReportingTransactionData, 242 nonies M), the periodicity of the
 * transmissions (eReportingSchedule, 242 nonies O and P) and their due days
 * (eReportingDueDates, CGI ann. IV art. 41 septies M and P).
 *
 * Local, because no text holds them (CGI ann. IV art. 41 septies C, H and J
 * send to the EN 16931 standard and the DGFiP's external specifications):
 * the business terms of the mentions (BT-47, BG-15, BT-23, BT-8), the BT-23
 * codes B1 / S1 / M1 and B4 / S4 / M4, the specification identifier
 * urn:cen.eu:en16931:2017, the optional statuses and the codes 200 to 213,
 * the transaction category codes TLB1, TPS1, TNT1, TMA1. Still LAW-MISSING:
 * the wordings of the late payment rate and of the early payment discount,
 * and the exemption mentions of the intra-Community supply, the export and
 * the service located abroad.
 */

import {
  eInvoiceData as lawEInvoiceData,
  eInvoiceFormats as lawEInvoiceFormats,
  eInvoiceOperationCategory,
  eInvoiceStatuses,
  eInvoicingCalendar as lawEInvoicingCalendar,
  eInvoicingCategory as lawEInvoicingCategory,
  eInvoicingReferenceFiscalYear,
  eReportingDueDates,
  eReportingSchedule as lawEReportingSchedule,
  eReportingTransactionData,
  reformMentions as lawReformMentions,
  type EInvoiceFormat,
  type EInvoiceOperationCode,
  type EInvoicingCategory,
  type EReportingRegime,
  type EReportingTransactionCategory,
  type EReportingTransactionField,
  type LawSource,
  type ReformMentionId,
  type ReportingFrequency,
} from '@kledg/law'

export type { EInvoiceFormat, EInvoiceOperationCode, EInvoicingCategory, EReportingTransactionCategory, LawSource, ReformMentionId, ReportingFrequency }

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
 * Category of a company for the dates of the reform, from eInvoicingCategory
 * of @kledg/law (décret n° 2008-1354, art. 3, for loi n° 2008-776, art. 51,
 * referred to by loi n° 2022-1157, art. 26, III, A), on the figures of the
 * reference fiscal year closed on `asOf`. Kledg does not see a group: the
 * figures are the company's alone, the décret adds those of linked
 * companies (art. 3 and 6), so a subsidiary of a group chooses its category
 * itself. An unknown headcount is Kledg's own prudent reading, not the
 * text's: the company is counted as a GE (the nearest dates), and the page
 * asks for the headcount.
 */
export function eInvoicingCategory(figures: CategoryFigures, asOf: string): { category: EInvoicingCategory; sources: LawSource[] } {
  if (figures.employees === null) return { category: 'ge', sources: [SOURCES.decree2008Thresholds] }
  const law = lawEInvoicingCategory({ asOf, employees: figures.employees, revenueCents: figures.revenueCents, totalAssetsCents: figures.totalAssetsCents })
  if (!law.applicable) throw new RangeError(`No version of décret n° 2008-1354, art. 3 on ${asOf}`)
  return { category: law.category, sources: law.sources }
}

/**
 * The reference fiscal year of the category, from
 * eInvoicingReferenceFiscalYear of @kledg/law (loi n° 2022-1157, art. 26,
 * III, A): assessed on 1 January 2025, on the last fiscal year closed before
 * that day, else the first one closed from it. `closingDates` are the last
 * days of the fiscal years ended on `asOf`; `referenceClosing` is null while
 * none qualifies.
 */
export function referenceFiscalYear(input: { asOf: string; closingDates: string[] }): { assessedOn: string; referenceClosing: string | null; sources: LawSource[] } {
  const law = eInvoicingReferenceFiscalYear(input)
  if (!law.applicable) throw new RangeError(`No version of loi n° 2022-1157, art. 26, III on ${input.asOf}`)
  return { assessedOn: law.assessedOn, referenceClosing: law.referenceClosing, sources: law.sources }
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
  sources: LawSource[]
}

/**
 * The dates of the reform for a company, from eInvoicingCalendar of
 * @kledg/law: reception on 1 September 2026 for every company (loi
 * n° 2022-1157, art. 26, III, A), issuance and e-reporting on 1 September
 * 2026 for a GE, an ETI or a member of an assujetti unique, 1 September
 * 2027 for a micro company or a PME (décret n° 2022-1299, art. 3, in its
 * version of décret n° 2024-266).
 */
export function eInvoicingCalendar(input: { asOf: string; category: EInvoicingCategory; singleTaxableMember?: boolean }): EInvoicingCalendar {
  const law = lawEInvoicingCalendar({ asOf: input.asOf, category: input.category, singleTaxableMember: input.singleTaxableMember ?? false })
  if (!law.applicable) throw new RangeError(`No version of décret n° 2022-1299, art. 3 on ${input.asOf}`)
  return {
    receptionFrom: law.receptionFrom,
    issuanceFrom: law.issuanceFrom,
    eReportingFrom: law.eReportingFrom,
    receptionApplies: law.receptionApplies,
    issuanceApplies: law.issuanceApplies,
    eReportingApplies: law.eReportingApplies,
    sources: [...law.sources, SOURCES.cgi290, SOURCES.cgi290A],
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
    sources: law.sources,
  }
}

/** The letter of BT-23 for each operation category of CGI ann. IV art. 41 septies D. */
const FRAMEWORK_LETTER: Record<EInvoiceOperationCode, 'B' | 'S' | 'M'> = { LB: 'B', PS: 'S', LBPS: 'M' }

/**
 * The operation category an invoice issued on `issueDate` carries (8° bis),
 * from eInvoiceOperationCategory of @kledg/law (CGI ann. IV art. 41 septies
 * D, I: LB goods, PS services, LBPS both; an invoice without goods counts as
 * services), written as the "cadre de facturation" BT-23 of the DGFiP's
 * external specifications: B1, S1 or M1, and B4, S4 or M4 for a deposit
 * invoice. The letters and digits are in no text. Before the first version
 * of 41 septies D (10 October 2022), no text gives the category: Kledg
 * writes the code of the same reading.
 */
export function billingFrameworkCode(input: { issueDate: string; goods: boolean; services: boolean; deposit: boolean }): string {
  const law = eInvoiceOperationCategory({ issueDate: input.issueDate, goods: input.goods, services: input.services })
  const code: EInvoiceOperationCode = law.applicable ? law.code : input.goods && input.services ? 'LBPS' : input.goods ? 'LB' : 'PS'
  return `${FRAMEWORK_LETTER[code]}${input.deposit ? '4' : '1'}`
}

/**
 * The data an e-invoice carries (CGI ann. IV art. 41 septies D, I and II),
 * from eInvoiceData of @kledg/law, and from when each part is due, from
 * eInvoiceOperationCategory: the data of I from 1 September 2026, the
 * structured data of II from 1 September 2027 (version of 29 July 2026).
 * Null before the first version of the article.
 */
export function eInvoiceDataOn(asOf: string): {
  base: Array<{ id: string; label: string }>
  additional: Array<{ id: string; label: string }>
  baseDataFrom: string | null
  additionalDataFrom: string | null
  sources: LawSource[]
} | null {
  const data = lawEInvoiceData({ asOf })
  const due = eInvoiceOperationCategory({ issueDate: asOf, goods: true, services: true })
  if (!data.applicable || !due.applicable) return null
  return { base: data.base, additional: data.additional, baseDataFrom: due.baseDataFrom, additionalDataFrom: due.additionalDataFrom, sources: data.sources }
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

/** The specification identifier (BT-24) of an invoice at the EN 16931 profile: the standard's, not a text's. */
export const EN16931_SPECIFICATION_ID = 'urn:cen.eu:en16931:2017'

/** The formats of eInvoiceFormats Kledg writes: CII and UBL at the EN 16931 profile, and Factur-X (the mixed format, a PDF/A-3 carrying the CII). */
const WRITTEN_BY_KLEDG: ReadonlySet<EInvoiceFormat> = new Set(['cii', 'ubl', 'mixed-cii16b-pdfa3', 'cii-en16931', 'ubl-en16931', 'mixed-cii-pdfa3'])

/**
 * The formats every platform transmits and receives e-invoices in on
 * `asOf`, from eInvoiceFormats of @kledg/law (CGI ann. IV art. 41 septies C:
 * CII, UBL and the mixed format until 28 July 2026; from 29 July 2026 the
 * EN16931 and EXTENDED-CTC-FR profiles in CII and in UBL, and the mixed
 * format), each with whether Kledg writes it. Kledg writes the EN 16931
 * profile, not EXTENDED-CTC-FR. Empty before the first version of the
 * article.
 */
export function eInvoiceFormats(input: { asOf: string }): { formats: Array<{ id: EInvoiceFormat; label: string; writtenByKledg: boolean }>; sources: LawSource[] } {
  const law = lawEInvoiceFormats(input)
  if (!law.applicable) return { formats: [], sources: [] }
  return { formats: law.formats.map((f) => ({ ...f, writtenByKledg: WRITTEN_BY_KLEDG.has(f.id) })), sources: law.sources }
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
 * and who sets them, are eInvoiceStatuses of @kledg/law (lifecycleStatuses).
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

/**
 * The statuses of an e-invoice on `asOf` (CGI ann. II art. 242 nonies E,
 * 6°): `mandatory`, those the platforms make available and transmit to the
 * administration, with who sets them, from eInvoiceStatuses of @kledg/law
 * (CGI ann. IV art. 41 septies G: dépôt and rejet by the platform, refus by
 * the recipient, and encaissée by the issuer of services whose VAT is due on
 * receipt, CGI art. 290 A, so only when `cashBasisServices`); the others
 * are optional. None is mandatory before the first version of the article.
 */
export function lifecycleStatuses(input: { asOf: string; cashBasisServices: boolean }): { statuses: Array<LifecycleStatusSpec & { mandatory: boolean }>; sources: LawSource[] } {
  const law = eInvoiceStatuses(input)
  const mandatory = new Map(law.applicable ? law.statuses.map((s) => [s.status as LifecycleStatus, s.setBy] as const) : [])
  return {
    statuses: STATUS_SPECS.map((s) => ({ ...s, setBy: mandatory.get(s.status) ?? s.setBy, mandatory: mandatory.has(s.status) })),
    sources: law.applicable ? [...law.sources, SOURCES.platformServices] : [SOURCES.platformServices],
  }
}

// ------------------------------------------------------------ e-reporting

/** VAT regimes the periodicity of the transmissions depends on (CGI art. 287, 298 bis, 302 septies A, 293 B); Kledg has no flat-rate refund regime. */
export type ReportingRegime = Exclude<EReportingRegime, 'flat-rate-refund'>

export interface ReportingSchedule {
  transactions: ReportingFrequency
  payments: ReportingFrequency
  sources: LawSource[]
}

/**
 * Periodicity of the transmissions from eReportingSchedule of @kledg/law
 * (CGI ann. II art. 242 nonies O for the transaction data, 242 nonies P, III
 * for the payment data): per ten days and per month for the réel normal
 * mensuel, per month for the réel normal trimestriel and the régime
 * simplifié, per two calendar months for the franchise. The due days of
 * each period: eReportingPeriod. Null before the first version the law
 * package holds (2026-07-29).
 */
export function eReportingSchedule(input: { asOf: string; regime: ReportingRegime }): ReportingSchedule | null {
  const law = lawEReportingSchedule(input)
  if (!law.applicable) return null
  return { transactions: law.transactions, payments: law.payments, sources: law.sources }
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
 * eReportingDueDates of @kledg/law (CGI ann. IV art. 41 septies M for the
 * transaction data, 41 septies P for the payment data): réel normal
 * mensuel, transactions per ten days and payments per month, within the ten
 * days after the period; réel normal trimestriel, per month within ten
 * days; régime simplifié, per month, and franchise, per two calendar
 * months, between the 25th and the 30th of the next month (the last day of
 * February for that month).
 */
export function eReportingPeriod(input: { date: string; regime: ReportingRegime; data: 'transactions' | 'payments' }): ReportingPeriod {
  const law = eReportingDueDates(input)
  if (!law.applicable) throw new RangeError(`No version of CGI ann. IV art. 41 septies M and P on ${input.date}`)
  const next = new Date(Date.parse(`${law.periodEnd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  return { start: law.periodStart, end: law.periodEnd, earliest: law.earliest, dueOn: law.latest, opensLater: law.earliest > next }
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

/**
 * The categories of the transactions with non-taxable persons and the data
 * transmitted for them, from eReportingTransactionData of @kledg/law (CGI
 * ann. II art. 242 nonies M, I), with the codes of the specifications. With the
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
