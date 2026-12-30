/**
 * Deadline engine: the tax and legal deadlines of a company between two
 * days, from its regimes, legal form, fiscal years and calendar settings.
 * Pure (no database, no clock): the API, the dashboard widget and the tests
 * call it with plain values. Dates only, never amounts.
 *
 * Every deadline names the rule it comes from (lib/deadlines/rules.ts, with
 * the official sources). Days that depend on information Kledg does not
 * hold are marked `estimated` and default to the earliest possible day, so
 * the calendar is never later than the company's real deadline:
 * - the CA3 day (15 to 24 by legal form, location and SIREN): the earliest
 *   day of the legal form, unless the company set its own;
 * - acomptes that depend on last year's amounts (IS, CFE, CA12): shown with
 *   their condition unless the company says they are not due.
 *
 * Weekends and public holidays: postponed to the next business day where the
 * administration does it (VAT, IS, CFE; see rules.ts). The liasse of a
 * closing other than 31 December is brought back to the previous business
 * day when its last day is a weekend, as the 2026 calendar shows it.
 * Legal deadlines of the Code de commerce are kept as written.
 *
 * Not covered (documented, never guessed): companies at the impôt sur le
 * revenu (2031), the first tax period of a first exercice longer than the
 * calendar year (CGI art. 209, I), and Alsace-Moselle holidays. The
 * annual return of a shifted exercice and the start and end periods of the
 * simplified return (CIBS art. D162-2) carry the days they cover (`period`):
 * the VAT returns page prepares their worksheet from them
 * (lib/vat-returns/periods.ts).
 */

import * as Cgi_117 from '@kledg/law/Cgi_117'
import * as Cgi_1668 from '@kledg/law/Cgi_1668'
import * as Cgi_201 from '@kledg/law/Cgi_201'
import * as Cgi_221 from '@kledg/law/Cgi_221'
import * as Cgi_223 from '@kledg/law/Cgi_223'
import * as Cgi_286 from '@kledg/law/Cgi_286'
import * as Cgi_240 from '@kledg/law/Cgi_240'
import * as Cgi_1671_a from '@kledg/law/Cgi_1671_a'
import * as Cgian3_359 from '@kledg/law/Cgian3_359'
import * as Cgian3_360_bis from '@kledg/law/Cgian3_360_bis'
import { cents as lawCents, date as lawDate, isoDate as lawIso, money as lawMoney, textInForce, UNIT, date, integer, isoDate, optional, absent, cents, money, present, type CDate, type Option } from '@kledg/law/valeurs'
import * as Procedure_civile_641 from '@kledg/law/Procedure_civile_641'
import * as Pcg_1031_4 from '@kledg/law/Pcg_1031_4'
import * as Securite_sociale_r133_14 from '@kledg/law/Securite_sociale_r133_14'
import * as Cgi_287 from '@kledg/law/Cgi_287'
import * as Ordonnance_2025_1247_49 from '@kledg/law/Ordonnance_2025_1247_49'
import * as Cgi_289_d from '@kledg/law/Cgi_289_d'
import * as Cgian2_242_0_r from '@kledg/law/Cgian2_242_0_r'
import * as Cgian2_242_0_u from '@kledg/law/Cgian2_242_0_u'
import * as Cgian2_242_sexies from '@kledg/law/Cgian2_242_sexies'
import * as Cgian2_242_septies_a from '@kledg/law/Cgian2_242_septies_a'
import * as Cibs_a161_28 from '@kledg/law/Cibs_a161_28'
import * as Cibs_d162_2 from '@kledg/law/Cibs_d162_2'
import * as Cibs_l162_4 from '@kledg/law/Cibs_l162_4'
import * as Cibs_l162_5 from '@kledg/law/Cibs_l162_5'
import * as Loi_2025_127_38 from '@kledg/law/Loi_2025_127_38'
import * as Ccom_l232_21 from '@kledg/law/Ccom_l232_21'
import * as Ccom_l232_22 from '@kledg/law/Ccom_l232_22'
import * as Ccom_l232_23 from '@kledg/law/Ccom_l232_23'
import * as Monetaire_et_financier_r561_55 from '@kledg/law/Monetaire_et_financier_r561_55'
import * as Cgi_1477 from '@kledg/law/Cgi_1477'
import * as Cgi_1586_octies from '@kledg/law/Cgi_1586_octies'
import * as Cgi_1586_quater from '@kledg/law/Cgi_1586_quater'
import * as Cgi_1586_ter from '@kledg/law/Cgi_1586_ter'
import * as Cgi_1679_quinquies from '@kledg/law/Cgi_1679_quinquies'
import * as Cgi_1679_septies from '@kledg/law/Cgi_1679_septies'
import * as Cgian4_199_0 from '@kledg/law/Cgian4_199_0'
import { APPROVAL_FORME, approvalDeadlineLaw, type ApprovalDeadlineForm } from '@/lib/approval/approval-deadline'
import { filingDeadlineOf as changeFilingDeadlineOf, payUpLaw } from '@/lib/company-changes/rules'
import { textSource, type TextSource } from '@/lib/law/text-source'

import { nthBusinessDayAfter, isBusinessDay } from './french-holidays'
import { addIsoDays, formatIsoDateFr, lastDayOfMonth } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import { RULES, type RuleId } from './rules'
import { defaultVatFilingDay, type DeadlineSettings } from './settings'
import { importVatFilingDay, legalVatFilingDay } from './vat-filing-day'
import type { Deadline } from './types'
import { bpfDeadlineOf } from '@/lib/training-report/deadline'
import { annualDeclarationDate, nothingToFile, releveDates } from '@/lib/payroll-tax/rules'
import { form2777DueDateOf, ifuDueDateOf, paymentDeadlineOf } from '@/lib/dividends/rules'
import type { StatementStatus } from '@/lib/general-expenses/rules'
import { loanContractThreshold, loanReturnFiling } from '@/lib/loans/rules'
import type { ReportingRegime } from '@/lib/e-invoicing/law-missing'
import { eReportingInForce, periodsBetween } from '@/lib/e-invoicing/e-reporting'
import { vehicleTaxDueMonth } from '@/lib/vat-returns/law-missing'
import { ossQuarterOf } from '@/lib/vat-returns/oss-return'
import { becameLiableDuring, regularisationDeadline } from '@/lib/vat-deduction/rules'
import { smeStatementProposedDay } from '@/lib/registers/sme-statement'
import { vatInstalmentsOfYear, type VatInstalmentFacts, type VatInstalmentsOfYear } from '@/lib/vat-returns/instalments'
import type { Instalment3514Worksheet } from '@/lib/vat-returns/annexes'
import { cfePaymentDeadlines } from '@/lib/local-taxes/law-missing'
import type { CfeDeclarationEvent } from '@/lib/local-taxes/establishments'
import type { RealEstateDeadline } from '@/lib/premises/rules'
import type { OtherTaxDeadline } from '@/lib/other-taxes/rules'
import type { TgapDeadline } from '@/lib/other-taxes/tgap'
import type { IferDeadline } from '@/lib/local-taxes/ifer'
import { vatCessationOf, type RegistrationDeadline } from '@/lib/registration-duties/rules'
import type { EquityDeadline } from '@/lib/payroll/equity-gains'
import type { InternationalDeadline } from '@/lib/corporate-tax/international'
import type { NonProfessionalAssetsDeadline } from '@/lib/corporate-tax/non-professional-assets'
import type { AnnualPayrollDeadline } from '@/lib/payroll/annual/obligations'
import type { ProvisionalDocumentDeadline } from '@/lib/approval/provisional-documents.service'
import { percentCut, percentRate } from '@/lib/law/numbers'
import { LawNotHeldError, heldScope } from '@/lib/law/held'

export interface RegimePeriod {
  regimeType: string
  regime: string
  startDate: string
  endDate: string | null
  isVatExempt?: boolean
  /** An exemption of one establishment does not change the company's returns. */
  establishmentId?: string | null
}

export interface DeadlineCompany {
  legalType: string | null
  /** SIREN and postal code of the registered office: with the legal form, they give the CA3 day (vat-filing-day.ts). */
  siren?: string | null
  postalCode?: string | null
  /**
   * Months (YYYY-MM) in which import VAT was self-assessed (44527): the
   * return of a period holding one is due on the 24th (CIBS art. A161-30).
   */
  importVatMonths?: string[]
  /** Company.vatRegime: normal, real, mini_real, simplified, franchise; null when unknown. */
  vatRegime: string | null
  isVatExempt: boolean
  /** Company.corporateTaxRegime: normal or simplified; null, micro or income_tax (lib/companies/profit-taxation.ts): not subject to IS. */
  corporateTaxRegime: string | null
  foundationDate: string | null
  /** Day the company entered liquidation (decision of dissolution, or judgment opening a judicial liquidation): the IS is then established as on a cessation (CGI art. 221, 2). Absent or null: none. */
  liquidationStartedOn?: string | null
  /** Day the company ceased its taxable activity (sale of the business, cessation: Company.vatActivityEndedOn): the last VAT return of CGI art. 287, 4. Absent or null: the day of the liquidation stands for it. */
  vatActivityEndedOn?: string | null
  /** How the activity ended on vatActivityEndedOn (Company.cessationKind, CGI art. 201, 1); absent or null: a closure. */
  cessationKind?: 'business-sale' | 'other-sale' | 'closure' | null
  /** Day the sale of the fonds de commerce was published (Company.cessationPublishedOn); absent or null: vatActivityEndedOn stands for it. */
  cessationPublishedOn?: string | null
  /** TaxRegimeHistory rows: they win over the company fields for the periods they cover. */
  regimeHistory: RegimePeriod[]
  /**
   * Chiffre d'affaires majoré des acquisitions taxables per calendar year,
   * in cents (accounts 70 of the validated entries plus the services and
   * the intra-Community acquisitions of goods self-assessed under CGI
   * art. 283, 2 and 2 bis, load-deadlines.service.ts): the
   * threshold of the quarterly CA3 from 2027. Unknown years count as under it.
   */
  turnoverCentsByYear?: Record<number, number>
  /**
   * Chiffre d'affaires per calendar year, in cents (accounts 70 of the
   * validated entries, without the acquisitions): the thresholds of the
   * régime simplifié (CIBS art. L162-4 and L162-5). Unknown years count as
   * under them.
   */
  salesCentsByYear?: Record<number, number>
  /**
   * Partly exempt (Company.partialVatDeduction): the company makes taxed
   * and exempt operations, so an exempt company with it files VAT returns.
   */
  partialVatDeduction?: boolean
  /**
   * VAT collected on sales (4457 except OSS and taxes assimilées) per
   * calendar year, in cents: an exempt company that collected some made
   * taxable operations and files returns (load-deadlines.service.ts).
   */
  collectedVatCentsByYear?: Record<number, number>
  /**
   * VAT due per calendar year (collected and self-assessed less deducted,
   * settlements left out), in cents: the 15 000 € test of CGI art. 287,
   * 3 bis (2026 text) for the réel simplifié.
   */
  vatDueCentsByYear?: Record<number, number>
  /**
   * First day of each calendar year with an intra-Community acquisition of
   * goods or an import self-assessed on 4452 (not 44528): the monthly CA3 of
   * CGI art. 287, 3 ter (2026 text) for the réel simplifié.
   */
  goodsAcquisitionFirstDayByYear?: Record<number, string>
  /**
   * The company's exercices, extrapolated by twelve months outside them:
   * the réel simplifié follows the exercice (CGI art. 287, 3, 2026 text:
   * "au titre de chaque exercice") and ends in 2027 with the exercice that
   * includes 31 December 2026 (art. 287, NOTA). Absent: computeDeadlines
   * fills it from the fiscal years; none known: calendar years.
   */
  exercices?: Array<{ startDate: string; endDate: string }>
}

/**
 * CA3 frequency from 1 January 2027, for every redevable whatever its former
 * regime (CGI art. 287, 2, 3 and 3 bis, version in force from 2027-01-01,
 * LEGIARTI000051190827, loi n° 2025-127, art. 38): quarterly under the
 * turnover thresholds of the previous and current years, monthly above them
 * or on option. The 4 000 € condition of the 2026 text is gone. Applies to
 * the operations whose VAT is exigible from 2027-01-01 (NOTA). The rule and
 * its thresholds are the Catala rule of @kledg/law (`periodiciteCA3` of
 * module Cgi_287, written under the article in kledghq/law): the 2027 text
 * applies to a period when the law reads turnover thresholds for it.
 */
export function newCa3RuleOn(monthStart: string): boolean {
  return ca3TurnoverThresholds(ca3PeriodicityOn(monthStart, 0, 0, false)) !== null
}

/** The CA3 periodicity of CGI art. 287, 2 to 3 bis (Cgi_287.periodiciteCA3) for a period starting on `monthStart`; null before the first version held. */
function ca3PeriodicityOn(monthStart: string, previousYearCents: number, currentYearCents: number, monthlyOption: boolean): Cgi_287.PeriodiciteCA3 | null {
  if (!textInForce(Cgi_287, monthStart)) return null
  return Cgi_287.periodiciteCA3({
    dateAppreciationIn: date(monthStart),
    chiffreAffairesAnneePrecedenteIn: money(previousYearCents, 'previousYearCents'),
    chiffreAffairesAnneeEnCoursIn: money(currentYearCents, 'currentYearCents'),
    taxeExigibleAnnuelleIn: money(0),
    optionMensuelleIn: monthlyOption,
  })
}

/** The turnover thresholds of 287, 3, a and b (2027 version), cents; null under an earlier version. */
function ca3TurnoverThresholds(law: Cgi_287.PeriodiciteCA3 | null): { previousYearCents: number; currentYearCents: number } | null {
  const previous = law ? optional(law.seuilAnneePrecedente) : null
  const current = law ? optional(law.seuilAnneeEnCours) : null
  return previous !== null && current !== null ? { previousYearCents: cents(previous), currentYearCents: cents(current) } : null
}

/**
 * The CA3 frequency of the 2027 text for the period starting on
 * `monthStart`, from the turnover of the year and of the year before.
 * `previous`: the previous year's threshold is exceeded, monthly by law.
 * `current`: the current year's is, monthly from the month it is crossed;
 * the books tell it only afterwards (the whole year's turnover is read), so
 * it is a warning.
 */
function ca3Rule2027(company: DeadlineCompany, monthlyOption: boolean, monthStart: string) {
  const year = yearOf(monthStart)
  const turnover = company.turnoverCentsByYear ?? {}
  const previousYearCents = turnover[year - 1] ?? 0
  const law = ca3PeriodicityOn(monthStart, previousYearCents, turnover[year] ?? 0, monthlyOption)
  const thresholds = ca3TurnoverThresholds(law)
  if (!law || thresholds === null) throw new Error(`No CA3 rule of the 2027 text on ${monthStart}`)
  return { previous: previousYearCents > thresholds.previousYearCents, current: law.depassementEnCoursDAnnee, thresholds }
}

/** Whole euros for a note: "1 000 000 €". */
function wholeEuros(cents: number): string {
  return formatCentsFr(cents).replace(/,00 €$/, ' €')
}

/** A tax of the previous exercice above any exemption threshold (a product probe, not a legal value): asks @kledg/law for the months and shares of the acomptes only. */
const SCHEDULE_PROBE_TAX_DUE = 100_000_000_000

/** Whole euros with no-break spaces, as the notes print them: "15 000 €". */
const nbspEuros = (cents: number) => wholeEuros(cents).replace(/ /g, '\u00a0')

/** What a known instalment asks (lib/vat-returns/instalments.ts): its amount, the credit set against it, a reduction typed. */
function instalmentNote(year: number, notice: Instalment3514Worksheet, known: VatInstalmentsOfYear): string {
  const base = `${notice.percent}\u00a0% de ${nbspEuros(notice.previousYearVatEuros * 100)}, ligne 57 de la CA12 ${year - 1}${known.source === 'entered' ? ' saisie' : ' enregistrée dans Kledg'}`
  const declared = notice.reducedEuros === null ? `Acompte de ${nbspEuros(notice.dueEuros * 100)} (${base}).` : `Acompte réduit à ${nbspEuros(notice.reducedEuros * 100)} au lieu de ${nbspEuros(notice.dueEuros * 100)} (${base}).`
  // The part of line 02 this instalment absorbs; the rest goes to the next one
  const credit = notice.line02 > 0 ? ` Crédit imputé (ligne 02 de l'avis 3514) : ${nbspEuros((notice.line01 - notice.line03) * 100)}, reste à payer ${nbspEuros(notice.line03 * 100)}.` : ''
  return declared + credit
}

export interface DeadlineFiscalYear {
  id: string
  startDate: string
  endDate: string
}

/**
 * What the approval pack recorded for a fiscal year (lib/approval): the day
 * the accounts were approved, and the day they were filed with the greffe.
 */
export interface DeadlineApproval {
  approvedOn: string | null
  filedOn: string | null
  /** Filed online for this fiscal year (two months); null: the company setting. */
  filedOnline?: boolean | null
  /**
   * The approved accounts show capitaux propres below half the share capital
   * (lib/approval/equity.ts): the decision on an early dissolution and the
   * restoration of the equity follow (C. com. L223-42, L225-248).
   */
  equityBelowHalfCapital?: boolean
  /** Last day to decide on an early dissolution, four months after the approval (lib/approval/equity.ts, @kledg/law `equityBelowHalfCapital`). */
  equityDecisionBy?: string | null
  /**
   * Close of the second exercice after the one the approval falls in, from
   * the fiscal years Kledg holds (lib/approval/equity.ts, @kledg/law
   * `equityBelowHalfCapital`). Absent: no restoration deadline is shown.
   */
  equityRestoreBy?: string
  /** `equityRestoreBy` rests on exercices Kledg does not hold yet (twelve months assumed); default true. */
  equityRestoreAssumed?: boolean
  /**
   * Approval from 11 March 2023: last day to bring the capital down to the
   * threshold when the equity is still not restored at `equityRestoreBy`
   * (C. com. L223-42 and L225-248, al. 4); null or absent: no such duty.
   */
  capitalReductionBy?: string | null
}

export interface DeadlineDividends {
  distributions: Array<{ id: string; closing: string; decidedOn: string; totalCents: number; paidCents: number; lastPaidOn: string | null }>
  /** Months (yyyy-mm) with a 2777 to file, and the amount withheld. */
  forms2777: Array<{ month: string; totalCents: number }>
  /** Calendar years with dividends paid. */
  ifuYears: number[]
}

/** A withholding at source booked on a purchase from a supplier with no establishment in France (CGI art. 182 B, 182 A bis; 4425). */
export interface DeadlineNonResidentWithholding {
  /** Day of the payment (Kledg takes the day of the invoice). */
  day: string
  /** The supplier: the threshold of CGI art. 1671 A is on the month's withholding for one beneficiary. */
  beneficiaryId: string
  cents: number
}

export interface DeadlineEInvoicing {
  /** Dates of the reform for the company (eInvoicingCalendar of lib/e-invoicing). */
  receptionFrom: string
  issuanceFrom: string
  eReportingFrom: string
  regime: ReportingRegime
  /** The company has sales to report (consumers, abroad): transaction data each period. */
  transactions: boolean
  /** VAT on receipts on services sold: payment data each period. */
  payments: boolean
}

export interface DeadlineInput {
  company: DeadlineCompany
  fiscalYears: DeadlineFiscalYear[]
  settings: DeadlineSettings
  /** By fiscal year id: the approval and filing recorded in the approval pack. */
  approvals?: Record<string, DeadlineApproval>
  /**
   * CFE of each year from its avis d'imposition (lib/local-taxes), total in
   * cents by calendar year. A known amount for the year before decides the
   * acompte of 15 June (CGI art. 1679 quinquies: 3 000 € or more), whatever
   * the cfeAcompte setting.
   */
  cfeAmounts?: Record<number, number>
  /**
   * The VAT instalments of the réel simplifié by calendar year
   * (lib/vat-returns/instalments.ts): line 57 of the previous CA12 when Kledg
   * holds it (CA12 recorded as filed) or the user typed it, the credit of line
   * 52 and the reduced instalments. A known line 57 decides the July and
   * December instalments of a calendar exercice (CGI art. 287, 3: none under
   * 1 000 €), whatever the vatSimplifiedAcomptes setting.
   */
  vatInstalmentFacts?: Record<number, VatInstalmentFacts>
  /**
   * Declarations of CFE the premises call for (lib/local-taxes/establishments.ts):
   * the 1447-C of a new establishment in another commune, the 1447-M of a
   * premises taken or left within a commune.
   */
  cfeDeclarations?: CfeDeclarationEvent[]
  /**
   * Years whose CFE acompte Kledg knows is not due without last year's avis:
   * taxed on the minimum base alone, whose band cannot reach 3 000 €
   * (lib/local-taxes/cfe-check.ts, cfeInstalmentNotDueYears).
   */
  cfeInstalmentNotDueYears?: number[]
  /**
   * What the books say of the CVAE of each calendar year
   * (lib/local-taxes/cvae-deadline-facts.service.ts): the 1330-CVAE due
   * (CGI art. 1586 ter), a CVAE due and so the 1329-DEF, the instalments due
   * (art. 1679 septies). A known fact decides the deadline whatever the
   * settings cvae, cvaeDue and cvaeAcomptes; null leaves it to them.
   */
  cvaeFacts?: Record<number, { declaration: boolean | null; liquidation: boolean | null; instalments: boolean | null }>
  /** An establishment is an organisme de formation: the bilan pédagogique et financier of each fiscal year. */
  trainingOrganisation?: boolean
  /**
   * Taxe sur les salaires of each calendar year as last saved
   * (lib/payroll-tax): liability and frequency of the relevés 2501.
   */
  payrollTax?: Record<number, { liable: boolean; frequency: 'monthly' | 'quarterly' | 'annual'; dueCents?: number; known?: boolean; annualTaxCents?: number | null; association?: boolean; event?: { kind: 'transfer_or_end' | 'death'; date: string } | null }>
  /**
   * Dividends recorded on the dividends page (lib/dividends): each
   * distribution with the closing of its exercice (nine months to pay it,
   * C. com. L232-13), the months whose payments bore a withholding (a
   * 2777-SD each) and the years with payments (an IFU each).
   */
  dividends?: DeadlineDividends
  /**
   * Withholdings at source booked on purchases from suppliers with no
   * establishment in France (lib/invoices/non-resident-withholding.ts): one
   * 2494-SD per calendar quarter, by the day Cgi_1671_a.versement
   * of @kledg/law gives (CGI art. 1671 A).
   */
  nonResidentWithholdings?: DeadlineNonResidentWithholding[]
  /**
   * Status of the relevé des frais généraux (2067-SD) of each exercice, by
   * fiscal year id (lib/general-expenses/deadline-facts.service.ts): the
   * relevé is shown when required or to check.
   */
  generalExpenses?: Record<string, StatementStatus>
  /**
   * Calendar years in which a supplier was billed more than the DAS2
   * threshold on the fee accounts: the DAS2 is shown for them even when the
   * das2 setting is off.
   */
  feesReturnYears?: number[]
  /**
   * Calendar years whose loan contracts make the 2062 due, or to check
   * (lib/loans): filed with the return of results that covers the year.
   */
  loanReturnYears?: Record<number, 'required' | 'to-check'>
  /**
   * Years of filing whose DECLOYER is due, or to check (lib/premises):
   * premises rented on 1 January, filed with the first return of results
   * of the year.
   */
  decloyerYears?: Record<number, 'required' | 'to-check'>
  /**
   * Calendar years in which a vehicle of the register was used for the
   * business (lib/corporate-tax/vehicle-register.service.ts): the annual
   * vehicle taxes of the year are declared with the return filed in
   * January of the next year, or the CA12 of the exercice.
   */
  vehicleTaxYears?: number[]
  /**
   * Open fiscal years and the last day their periods are closed through
   * (lib/accounting/period-lock; null: none closed yet): each month not
   * closed yet is to close before the end of the next one (PCG art. 1031-4).
   */
  periodLocks?: Array<{ fiscalYearId: string; startDate: string; endDate: string; lockedThrough: string | null }>
  /** Suppliers whose next document of vigilance is due (lib/vigilance), with its day. */
  vigilance?: Array<{ tiersId: string; name: string; dueOn: string; missing: string[] }>
  /**
   * Months of pay whose DSN Kledg tracks (lib/payroll): computed in Kledg
   * (with the day its DSN was exported, if it was), or not computed yet while
   * a contract runs; with the headcount and the payment date that set the
   * deadline. An export is not a filing: the deadline is settled by the
   * filing recorded in the declarations tracker.
   */
  dsnMonths?: Array<{ month: string; headcount: number; paymentDate: string | null; computed: boolean; exportedOn?: string | null }>
  /**
   * Signalements d'évènement of the DSN (lib/payroll): a work stoppage, an early return or the end of a contract,
   * with the last day to send it that @kledg/law gives (CSS art. R133-14, II) and the day it was exported, if it
   * was. An export is not a filing: the deadline is settled by the filing recorded in the declarations tracker.
   */
  dsnEvents?: Array<{ key: string; label: string; deadline: string; shortDeadline: boolean; exportedOn?: string | null }>
  /**
   * The e-invoicing reform (lib/e-invoicing): the days reception and
   * issuance become mandatory, and the e-reporting periods once in force.
   */
  eInvoicing?: DeadlineEInvoicing
  /**
   * Changes of the beneficial owners derived from the registers
   * (lib/registers): each period after the first is a change to declare
   * within the delay of CMF R561-55 (Monetaire_et_financier_r561_55).
   */
  beneficialOwnerChanges?: Array<{ effectiveOn: string; owners: string }>
  /** Changes of the company (lib/company-changes): each one is filed on the guichet unique within the delay of C. com. R123-66 and R123-105 (filingDeadlineOf of lib/company-changes). */
  companyChanges?: Array<{ id: string; title: string; decidedOn: string }>
  /** Cash capital not fully paid up (lib/company-changes): paid up within the five years of C. com. L225-3, L225-144 (payUpLaw of lib/company-changes). */
  unpaidCapital?: Array<{ id: string; origin: 'incorporation' | 'increase'; startsOn: string; unpaidCents: number }>
  /** Start of the taxable operations (Company.vatActivityStartedOn, else the creation date) and whether the VAT number is recorded: the déclaration d'existence (CGI art. 286, I, 1°). */
  vatExistence?: { startedOn: string; vatNumberRecorded: boolean } | null
  /** Requests to name the beneficiaries of an excess of distribution not answered yet (lib/tax-audit, CGI art. 117). */
  distributionInquiries?: Array<{ id: string; receivedOn: string; reference: string | null }>
  /**
   * The deadlines of the real-estate taxes (lib/premises/rules.ts
   * realEstateYear, each dated by its @kledg/law function): taxe foncière,
   * taxe d'habitation on a secondary residence and tax on vacant dwellings
   * (CGI art. 1730), occupation of the dwellings (CGI art. 1418), works
   * (CGI art. 1406), tax on offices in Île-de-France (CGI art. 231 ter) and
   * the 2746 (CGI art. 990 F), TASCOM (loi n° 72-657), tax on commercial
   * wastelands (CGI art. 1530) and development tax (CGI art. 1635 quater P).
   */
  realEstate?: RealEstateDeadline[]
  /**
   * The deadlines of the other taxes (lib/other-taxes/rules.ts
   * otherTaxesYear, each dated by its @kledg/law function): C3S (CSS art.
   * L137-30), insurance premium tax paid by the insured (CGI art. 1000) and
   * the 3916-bis (CGI art. 1649 bis C).
   */
  otherTaxes?: OtherTaxDeadline[]
  /**
   * Registrations of the events of the company (lib/registration-duties,
   * each dated by @kledg/law): a transfer of shares of the register (CGI
   * art. 639, 635), an act of the company to register (art. 635, 638 A),
   * the purchase of a fonds de commerce (art. 635, 638).
   */
  registrations?: RegistrationDeadline[]
  /**
   * Returns dated by @kledg/law outside the calendar's own rules: the individual statements of equity gains and the
   * 2494-BIS-SD (lib/payroll/equity-gains.ts equityDeadlines), the 2257-SD and the 2083-SD (lib/corporate-tax/international.ts),
   * the yearly payroll obligations (lib/payroll/annual/obligations.ts).
   */
  lawDated?: Array<EquityDeadline | InternationalDeadline | NonProfessionalAssetsDeadline | AnnualPayrollDeadline | ProvisionalDocumentDeadline | IferDeadline | TgapDeadline>
  /** Cash subscriptions of natural persons whose état individuel IR-PME is to deliver (lib/registers, CGI ann. III art. 46 AI bis). */
  smeStatements?: Array<{ id: string; subscriber: string; paidOn: string }>
  /**
   * États récapitulatifs of the months whose sales invoices hold intra-EU
   * supplies of goods or services taxed at the customer's in another member
   * state (lib/vat-returns/eu-statements.ts, `euRecapitulativeStatement` of
   * @kledg/law: the due date is its tenth working day of the next month).
   */
  euStatements?: Array<{ statement: 'goods' | 'services'; month: string; dueDate: string; customers: number }>
  /** VAT of another member state on the purchase invoices, by calendar year (lib/vat-returns/eu-statements.service.ts): claimed back through the French portal (CGI art. 289 D). */
  foreignVatByYear?: Array<{ year: number; vatCents: number }>
  /**
   * Sales of fixed assets recorded as part of the transfer of a universality
   * (FixedAsset.disposalUniversalityTransfer), the last day first: whether
   * the buyer continues the company (`vatBusinessTransfer` of @kledg/law,
   * read by the loader). Without a cessation date, the last one gives the
   * cessation deadline on the condition that it covers the whole activity.
   */
  businessTransfers?: Array<{ day: string; beneficiaryContinues: boolean }>
  /**
   * Quarters of the one-stop shop returns (lib/vat-returns/oss-return.service.ts,
   * loadOssDeadlineQuarters): from the first sale booked with another member
   * state's VAT, each quarter, with the VAT of the quarter on 44579 (0: a nil
   * return). Due on the day `ossReturnDueDate` of @kledg/law gives.
   */
  ossQuarters?: Array<{ quarter: string; vatCents: number }>
  /** First and last day of the range, both included (yyyy-mm-dd). */
  from: string
  to: string
}

/**
 * Whether the CVAE is due for `year`: @kledg/law holds its liability rule
 * (CGI art. 1586 ter, `Cgi_1586_ter.assujettissement`) until its abolition from 2030 (loi
 * n° 2025-127 du 14 février 2025, art. 62): 2029 is the last year taxed,
 * its 1330-CVAE and 1329-DEF are filed in May 2030.
 */
function cvaeInForce(year: number): boolean {
  return textInForce(Cgi_1586_ter, `${year}-01-01`) !== null
}

/** The declarations of CFE of `year` (CGI art. 1477, @kledg/law `Cgi_1477.declarationsCfe`, version of 1 January): the 1447-M of the changes and the 1447-C of a creation. */
function cfeDeclarationDays(year: number): { changesDueOn: string; creationDueOn: string } {
  const asOf = `${year}-01-01`
  if (!textInForce(Cgi_1477, asOf)) throw new Error(`No rule of CGI art. 1477 held for ${year}`)
  const r = Cgi_1477.declarationsCfe({ dateAppreciationIn: date(asOf) })
  return { changesDueOn: isoDate(r.dateLimiteDeclaration), creationDueOn: isoDate(r.dateLimiteDeclarationProvisoire) }
}

/** The acompte of CFE of `year` on the CFE of the year before (CGI art. 1679 quinquies, @kledg/law `Cgi_1679_quinquies.acompteCfe`); null without a version for the year. */
function cfeInstalmentLaw(year: number, previousYearCfeCents: number) {
  const asOf = `${year}-01-01`
  if (!textInForce(Cgi_1679_quinquies, asOf)) return null
  const r = Cgi_1679_quinquies.acompteCfe({ dateAppreciationIn: date(asOf), cotisationAnneePrecedenteIn: money(previousYearCfeCents, 'previousYearCfeCents') })
  return { due: r.acompteDu, thresholdCents: cents(r.seuil), instalmentCents: cents(r.acompte), dueOn: r.dateLimiteConnue ? isoDate(r.dateLimiteAcompte) : null }
}


/**
 * The form of the approval deadline (`approvalDeadlineLaw`, lib/approval/approval-deadline):
 * SELARL reads as SARL, SCA as SA (L226-1), SELAS as SAS, SCS as SNC
 * (L222-2 applies L221-7). An unknown legal form is taken as a SARL, the
 * most common one. Null: no approval deadline of the Code de commerce
 * (société civile, entrepreneur individuel).
 */
const APPROVAL_FORM_OF: Record<string, ApprovalDeadlineForm> = {
  SARL: 'SARL',
  SELARL: 'SARL',
  EURL: 'EURL',
  SA: 'SA',
  SCA: 'SA',
  SAS: 'SAS',
  SELAS: 'SAS',
  SASU: 'SASU',
  SNC: 'SNC',
  SCS: 'SNC',
}
export function approvalDeadlineFormOf(legalType: string | null): ApprovalDeadlineForm | null {
  return legalType === null ? 'SARL' : (APPROVAL_FORM_OF[legalType] ?? null)
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const QUARTERS = ['1er', '2e', '3e', '4e']
const ORDINALS = ['1er', '2e', '3e', '4e', '5e', '6e', '7e', '8e']

// ------------------------------------------------------------ day helpers
// (dates: lib/utils/date.ts, addIsoDays, lastDayOfMonth, formatIsoDateFr)

const pad = (n: number) => String(n).padStart(2, '0')
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
const yearOf = (day: string) => Number(day.slice(0, 4))
const monthOf = (day: string) => Number(day.slice(5, 7))
const dayOf = (day: string) => Number(day.slice(8, 10))

/** Year and month `months` after (y, m). */
function shiftMonth(y: number, m: number, months: number): [number, number] {
  const index = y * 12 + (m - 1) + months
  return [Math.floor(index / 12), (index % 12) + 1]
}

/**
 * The day `months` months after `day`. Another day than the last of its
 * month ends on the same day of the target month, else on its last day
 * (Code de procédure civile art. 641, @kledg/law `Procedure_civile_641.expirationDuDelai`). The last
 * day of a month gives the last day of the target month (28/02 + 3 months:
 * 31/05, 30/06 + 6: 31/12): how "dans les trois mois" and "dans les six
 * mois" of a month-end closing are read, as the rules of @kledg/law that
 * count from a closing do (accountsApprovalDeadline), and how Kledg counts
 * twelve-month exercices; art. 641 would end 30/06 + 6 on 30/12. Counting
 * backwards (negative months) mirrors the same reading.
 */
export function addMonthsEom(day: string, months: number): string {
  const endOfMonth = dayOf(day) === lastDayOfMonth(yearOf(day), monthOf(day))
  if (!endOfMonth && months >= 0) {
    const law = Procedure_civile_641.expirationDuDelai({ dateAppreciationIn: date(day), nombreAnneesIn: integer(0), nombreMoisIn: integer(months, 'months'), nombreJoursIn: integer(0) })
    if (law.applicable) return isoDate(law.dateExpiration)
  }
  const [y, m] = shiftMonth(yearOf(day), monthOf(day), months)
  const last = lastDayOfMonth(y, m)
  return isoOf(y, m, endOfMonth ? last : Math.min(dayOf(day), last))
}

function previousBusinessDay(day: string): string {
  let current = day
  while (!isBusinessDay(current)) current = addIsoDays(current, -1)
  return current
}

/** Day the 1447-M of `year` is due (CGI art. 1477, @kledg/law `Cgi_1477.declarationsCfe`). */
function cfeChangesDueOn(year: number): string {
  return cfeDeclarationDays(year).changesDueOn
}

/** "le deuxième jour ouvré suivant le 1er mai" of a year: the results return at the impôt sur le revenu (CGI art. 175) and the DAS2 filed with it. */
export function secondBusinessDayAfterMayFirst(year: number): string {
  return nthBusinessDayAfter(isoOf(year, 5, 1), 2)
}

/**
 * Day the CA12 of a period ending on 31 December of `year` is due: the
 * working day after 1 May of the next year of the rank CIBS art. A161-28
 * gives (@kledg/law Cibs_a161_28.echeanceDeclarative, rangJourOuvreDeMai);
 * before 2025, the day of CGI ann. II art. 242 sexies (Cgian2_242_sexies).
 */
export function ca12MayDueDate(year: number): string {
  const asOf = `${year + 1}-01-01`
  if (textInForce(Cibs_a161_28, asOf)) return nthBusinessDayAfter(isoOf(year + 1, 5, 1), Number(simplifiedReturnDueOf(asOf, 'calendar_year', asOf).rangJourOuvreDeMai))
  // Before: the second working day after 1 May of CGI ann. II art. 242 sexies (Cgian2_242_sexies.declarationAnnuelle)
  const before = optional(Cgian2_242_sexies.declarationAnnuelle({ dateAppreciationIn: date(`${year}-12-31`) }).dateLimite)
  if (!before) throw new LawNotHeldError("l'article 242 sexies de l'annexe II au CGI", `${year}-12-31`)
  return isoDate(before)
}

/** The échéance déclarative of the annual return of the simplified regime (CIBS art. A161-28) of a period ending on `periodEnd` at the closing `exerciceEnd`. */
function simplifiedReturnDueOf(periodEnd: string, period: 'calendar_year' | 'other', exerciceEnd: string) {
  return Cibs_a161_28.echeanceDeclarative({
    dateAppreciationIn: date(periodEnd),
    regimeIn: Cibs_a161_28.Regime.Simplifie(UNIT),
    periodeIn: (period === 'calendar_year' ? Cibs_a161_28.Periode.AnneeCivile : Cibs_a161_28.Periode.AutrePeriode)(UNIT),
    finPeriodeIn: date(periodEnd),
    clotureExerciceIn: date(exerciceEnd),
    jourA161_29In: integer(15),
  })
}

/**
 * Day the annual return of the simplified regime of an exercice closed on
 * `exerciceEnd` is due, for the period ending at that closing; null when no
 * text sets one.
 */
function simplifiedAnnualReturnDueDate(exerciceEnd: string, period: 'calendar_year' | 'other'): string | null {
  // CGI ann. II art. 242 sexies for a calendar year, 242 septies A, 1 for another closing, CIBS art. A161-28 from 2025
  const due = optional(Cgian2_242_septies_a.echeanceDeLaDeclarationAnnuelle({ clotureExerciceIn: date(exerciceEnd), anneeCivileIn: period === 'calendar_year' }).dateLimite)
  return due === null ? null : isoDate(due)
}

/**
 * Day the declaration of results (2065-SD and liasse) of an exercice is
 * due, before any online extension, by the wording of CGI art. 223, 1 in
 * force on the closing day (@kledg/law `Cgi_223.delaiDeclaration`): from 2009
 * the second business day after 1 May for a calendar year, three months
 * after the closing otherwise; before 2009, three months after the closing
 * whatever the day. Throws for a closing before the first wording held.
 */
export function liasseLegalDate(endDate: string): string {
  return heldScope(Cgi_223, 'le délai de la déclaration de résultat (CGI, art. 223, 1)', endDate, () => lawIso(Cgi_223.delaiDeclaration({ dateAppreciationIn: lawDate(endDate) }).dateLimite))
}

/**
 * Day the CA12 of a calendar year is due (CIBS art. A161-28 from 2025, CGI
 * ann. II art. 242 sexies before: the second business day after 1 May),
 * from @kledg/law (simplifiedAnnualReturnDueDate).
 */
function ca12CalendarDueDate(year: number): string {
  const yearEnd = `${year}-12-31`
  const dueDate = simplifiedAnnualReturnDueDate(yearEnd, 'calendar_year')
  if (dueDate === null) throw new Error(`No rule of CGI ann. II art. 242 sexies or CIBS art. A161-28 held for the CA12 of ${year}`)
  return dueDate
}

/**
 * Day the annual return of an exercice closed on another day than 31
 * December is due (CGI ann. II art. 242 septies A, 1, from the end of 2011;
 * CIBS art. A161-28 from 2025: three months after the closing), from
 * @kledg/law (simplifiedAnnualReturnDueDate). A day the law sets no date for (a
 * closing within a month before 2025, an exercice closed before the end of
 * 2011) keeps three months after the closing, shown as indicative.
 */
export function shiftedCa12DueDate(exerciceEnd: string): { legalDate: string; estimated: boolean; note?: string } {
  const dueDate = simplifiedAnnualReturnDueDate(exerciceEnd, 'other')
  if (dueDate !== null) return { legalDate: dueDate, estimated: false }
  return {
    legalDate: addMonthsEom(exerciceEnd, 3),
    estimated: true,
    note: 'Date indicative\u00a0: Kledg ne connaît pas de texte qui date la déclaration de cet exercice (CGI, annexe II, art. 242 septies A\u00a0; CIBS, art. A161-28), elle est placée trois mois après la clôture.',
  }
}

/**
 * The first day the company existed, as far as Kledg knows: its creation day
 * (Company.foundationDate), else the start of its first fiscal year in Kledg;
 * null when Kledg knows neither. No deadline is due for a period that ended
 * before it (computeDeadlines), whatever range is asked: a company founded
 * in July 2026 owes no CA3 of June 2026, nor the DAS2 of 2025.
 */
export function existenceStartOf(input: { company: { foundationDate?: string | null }; fiscalYears: ReadonlyArray<Pick<DeadlineFiscalYear, 'startDate'>> }): string | null {
  if (input.company.foundationDate) return input.company.foundationDate
  const starts = input.fiscalYears.map((fy) => fy.startDate).sort()
  return starts[0] ?? null
}

/** The company's first exercice: it starts with the company (a month of leeway for the registration). */
export function firstExerciceOfCompany(foundationDate: string | null, fy: Pick<DeadlineFiscalYear, 'startDate' | 'endDate'>): boolean {
  return foundationDate !== null && foundationDate >= addIsoDays(fy.startDate, -31) && foundationDate <= fy.endDate
}

// ------------------------------------------------------------ regimes

export type VatRegime = 'normal' | 'simplified' | 'none'

/**
 * Whether a VAT return is due on `day` (@kledg/law Cgi_287.declarationDue, CGI art.
 * 287, 1 and 6, c, from 2002-03-31): none when every operation is under the
 * franchise en base (Company.vatRegime 'franchise', CGI art. 293 B), none
 * for a company that is not an identified redevable, which an exempt one
 * (isVatExempt) without taxable operations is not; with taxable operations
 * (partly exempt, or VAT collected in the year or the year before) the
 * regime decides like for any company: exemptions are per operation (CGI
 * art. 261), the taxable ones are declared.
 */
function normalizeVat(regime: string | null, exempt: boolean, taxable: boolean, day: string): VatRegime | null {
  const law = Cgi_287.declarationDue({ dateAppreciationIn: date(day), redevableIdentifieIn: !exempt || taxable, operationsToutesEnFranchiseIn: regime === 'franchise' })
  if (law.applicable && textInForce(Cgi_287, day)) {
    if (!law.declarationDue) return 'none'
  } else {
    // LAW-MISSING: CGI art. 287, 1 and 6, c before 2002-03-31: the versions in francs are not written (LEGI has none from 2002-01-01 to 2002-03-30); same reading, no return under the franchise nor for an exempt company without taxable operations
    if (regime === 'franchise') return 'none'
    if (exempt && !taxable) return 'none'
  }
  return knownVatRegime(regime)
}

/** The return regime a Company.vatRegime value names (franchise aside); null when unknown. */
function knownVatRegime(regime: string | null): VatRegime | null {
  if (regime === 'normal' || regime === 'real' || regime === 'mini_real') return 'normal'
  if (regime === 'simplified') return 'simplified'
  return null
}

/** The company makes taxable operations in the year of `day` (partly exempt, or VAT collected that year or the year before). */
function hasTaxableOperations(company: DeadlineCompany, day: string): boolean {
  if (company.partialVatDeduction) return true
  const collected = company.collectedVatCentsByYear ?? {}
  const year = yearOf(day)
  return (collected[year] ?? 0) > 0 || (collected[year - 1] ?? 0) > 0
}

function historyAt(company: DeadlineCompany, regimeType: 'vat' | 'corporateTax', day: string): RegimePeriod | undefined {
  return company.regimeHistory
    .filter((r) => r.regimeType === regimeType && !r.establishmentId && r.startDate <= day && (r.endDate === null || r.endDate >= day))
    .sort((a, b) => b.startDate.localeCompare(a.startDate))[0]
}

/** The VAT regime on a day: the history row covering it, else the company fields; null when unknown. */
function vatRegimeAt(company: DeadlineCompany, day: string): VatRegime | null {
  const period = historyAt(company, 'vat', day)
  const taxable = hasTaxableOperations(company, day)
  if (period) return normalizeVat(period.regime, Boolean(period.isVatExempt), taxable, day)
  return normalizeVat(company.vatRegime, company.isVatExempt, taxable, day)
}

/**
 * The last day of the exercice containing `day`: the first known closing on
 * or after it, the known closings extrapolated by twelve months on either
 * side, 31 December when no closing is known.
 */
export function exerciceEndOf(company: Pick<DeadlineCompany, 'exercices'>, day: string): string {
  const years = [...(company.exercices ?? [])].sort((x, y) => x.startDate.localeCompare(y.startDate))
  if (years.length === 0) return `${yearOf(day)}-12-31`
  const containing = years.find((fy) => fy.startDate <= day && fy.endDate >= day)
  if (containing) return containing.endDate
  const first = years[0]
  if (day < first.startDate) {
    let end = addIsoDays(first.startDate, -1)
    while (addMonthsEom(end, -12) >= day) end = addMonthsEom(end, -12)
    return end
  }
  // After the last exercice, or in a gap: the next known closing, else twelve months at a time
  const next = years.find((fy) => fy.endDate >= day)
  if (next) return next.endDate
  let end = years[years.length - 1].endDate
  while (end < day) end = addMonthsEom(end, 12)
  return end
}

/**
 * The exercice that includes 31 December 2026 when it does not end that
 * day: the réel simplifié lasts until its closing (loi n° 2025-127, art.
 * 38, VI); undefined for a calendar exercice.
 */
function transitionalExerciceEnd(company: Pick<DeadlineCompany, 'exercices'>): string | undefined {
  const end = exerciceEndOf(company, '2026-12-31')
  return end === '2026-12-31' ? undefined : end
}

/**
 * The last day of the réel simplifié: 31 December 2026, or for an exercice
 * that does not coincide with the calendar year the end of the exercice
 * that includes 31 December 2026 (CGI art. 287, NOTA, version from
 * 2027-01-01: "il s'applique aux opérations réalisées après l'achèvement de
 * l'exercice comptable qui comprend le 31 décembre 2026"), from @kledg/law
 * (Loi_2025_127_38.entreeEnVigueur, loi n° 2025-127, art. 38, VI).
 */
export function simplifiedVatEnd(company: Pick<DeadlineCompany, 'exercices'>): string {
  if (!textInForce(Loi_2025_127_38, '2026-12-31')) throw new Error('No rule of loi n° 2025-127, art. 38, VI held on 2026-12-31')
  const shifted = transitionalExerciceEnd(company)
  const law = Loi_2025_127_38.entreeEnVigueur({ dateAppreciationIn: date('2026-12-31'), exerciceDecaleAuRegimeSimplifieIn: shifted !== undefined, finExerciceComprenant31Decembre2026In: date(shifted ?? '2026-12-31') })
  return isoDate(law.dernierJourRegimeSimplifie)
}

/** The closing of the exercice including 31 December 2026 (loi n° 2025-127, art. 38, VI) as a Catala option. */
const transitionalOption = (end: string | undefined): Option<CDate> => (end === undefined ? absent : present(date(end)))

/** The returns of the simplified regime (CGI art. 287, 3 to 3 ter, Cgi_287.declarationRegimeSimplifie); null when no version governs it on `asOf`. */
function simplifiedRegimeFilingOn(asOf: string, transitional: string | undefined, previousYearVatCents: number, acquisitionsOrImports: boolean): Cgi_287.DeclarationRegimeSimplifie | null {
  const end = transitionalOption(transitional)
  if (Cgi_287.texteApplicableRegimeSimplifie({ dateAppreciationIn: date(asOf), finExerciceTransitoireIn: end }).texte.tag === 'AucunTexte') return null
  return Cgi_287.declarationRegimeSimplifie({
    dateAppreciationIn: date(asOf),
    finExerciceTransitoireIn: end,
    chiffreAffairesSousSeuilsIn: true,
    taxeExigibleAnneePrecedenteIn: money(previousYearVatCents, 'previousYearVatCents'),
    acquisitionsOuImportationsIn: acquisitionsOrImports,
    taxeExigibleAnnuelleIn: money(0),
  })
}

/** Why a company placed at the réel simplifié files CA3 instead of the CA12 (CGI art. 287, 3 bis and 3 ter, until 2026), with the threshold of the law. */
export type SimplifiedMonthlyReason = { reason: 'vat-over-15000'; year: number; thresholdCents: number } | { reason: 'acquisitions'; since: string; quarterlyThresholdCents: number | null }

/**
 * The cases where a réel simplifié company files CA3 instead of the CA12,
 * from @kledg/law (Cgi_287.declarationRegimeSimplifie, CGI art. 287, 3 bis and 3
 * ter): from 2015, VAT of the year before above 15 000 € (3 bis;
 * BOI-TVA-DECLA-20-20-30-10 § 250); from 2022, intra-Community
 * acquisitions, imports or exits from a suspensive regime (3 ter,
 * quarterly when the annual VAT is under 4 000 €; § 425). None once the
 * regime has ended. Read from the books, shown as a warning: the regime
 * itself is the company's (regime history).
 */
function simplifiedMonthlyReasons(company: DeadlineCompany, monthStart: string): SimplifiedMonthlyReason[] {
  const year = yearOf(monthStart)
  const transitional = transitionalExerciceEnd(company)
  const previousYearVatCents = Math.max(company.vatDueCentsByYear?.[year - 1] ?? 0, 0)
  const out: SimplifiedMonthlyReason[] = []
  const vat = simplifiedRegimeFilingOn(monthStart, transitional, previousYearVatCents, false)
  const monthlyThreshold = vat ? optional(vat.seuilDepotMensuel) : null
  if (vat && vat.depot.tag === 'DepotMensuel' && monthlyThreshold !== null) out.push({ reason: 'vat-over-15000', year: year - 1, thresholdCents: cents(monthlyThreshold) })
  const since = company.goodsAcquisitionFirstDayByYear?.[year]
  if (since) {
    // The VAT of the whole year is known only afterwards: the note names the monthly and the quarterly returns
    const goods = simplifiedRegimeFilingOn(monthStart, transitional, 0, true)
    if (goods && (goods.depot.tag === 'DepotMensuel' || goods.depot.tag === 'DepotTrimestriel')) {
      const quarterly = optional(goods.seuilDepotTrimestriel)
      out.push({ reason: 'acquisitions', since, quarterlyThresholdCents: quarterly === null ? null : cents(quarterly) })
    }
  }
  return out
}

/**
 * A threshold of the régime simplifié passed, from the books (CIBS art.
 * L162-4: turnover of the previous calendar year; L162-5: turnover since the
 * start of the current one; revised values of art. A162-7 when `indexed`). Kledg does not hold the
 * main activity: above the limit of the sales, restauration and lodging
 * activities the regime is lost whatever the activity (`certain`), between
 * the two limits it is lost unless the main activity is one of those.
 */
export interface SimplifiedThresholdWarning {
  /** The year whose turnover is compared, and the year the regime is questioned for. */
  turnoverYear: number
  regimeYear: number
  which: 'previous' | 'current'
  turnoverCents: number
  thresholdCents: number
  /** The limit of the sales, restauration and lodging activities, when `certain` is false. */
  salesThresholdCents: number
  certain: boolean
  /** The thresholds are revised values of art. A162-7, not the amounts of the article itself (Cibs_l162_4 / Cibs_l162_5 `indexe`). */
  indexed: boolean
}

/**
 * Thresholds of the régime simplifié for the calendar year `year`, read from
 * @kledg/law (Cibs_l162_4.conditionAnneePrecedente and Cibs_l162_5.conditionAnneeEnCours, the Catala rules of CIBS art.
 * L162-4, L162-5 and A162-7): 2026, 945 000 € and 286 000 € the year before,
 * 1 040 000 € and 323 000 € in the year. The indexed values of 2023 to 2025
 * entered the code on 1 January 2025 and those of 2026 on 29 January 2026:
 * they are read as the code states them at the end of 2025, or of 2026.
 * Empty when the law holds no value for the year (the regime ends in 2027).
 */
export function simplifiedThresholdWarnings(company: Pick<DeadlineCompany, 'salesCentsByYear'>, year: number): SimplifiedThresholdWarning[] {
  const previous = company.salesCentsByYear?.[year - 1] ?? 0
  const current = company.salesCentsByYear?.[year] ?? 0
  if (previous <= 0 && current <= 0) return []
  const asOf = year <= 2025 ? '2025-12-31' : `${year}-12-31`
  if (!textInForce(Cibs_l162_4, asOf) || !textInForce(Cibs_l162_5, asOf)) return []
  const conditions = (sales: boolean) => {
    const p = Cibs_l162_4.conditionAnneePrecedente({ dateAppreciationIn: date(asOf), anneeIn: integer(year, 'year'), activiteIn: (sales ? Cibs_l162_4.Activite.VenteRestaurationLogement : Cibs_l162_4.Activite.Autres)(UNIT), montantOperationsAnneePrecedenteIn: money(previous, 'previous') })
    const c = Cibs_l162_5.conditionAnneeEnCours({ dateAppreciationIn: date(asOf), anneeIn: integer(year, 'year'), activiteIn: (sales ? Cibs_l162_5.Activite.VenteRestaurationLogement : Cibs_l162_5.Activite.Autres)(UNIT), montantOperationsAnneeEnCoursIn: money(current, 'current') })
    return p.seuilConnu && c.seuilConnu ? { previousYearCents: cents(p.seuil), currentYearCents: cents(c.seuil), previousYearConditionMet: p.conditionRemplie, currentYearConditionMet: c.conditionRemplie, previousIndexed: p.indexe, currentIndexed: c.indexe } : null
  }
  const sales = conditions(true)
  const other = conditions(false)
  if (!sales || !other) return []
  const out: SimplifiedThresholdWarning[] = []
  if (!other.previousYearConditionMet) {
    const certain = !sales.previousYearConditionMet
    out.push({ turnoverYear: year - 1, regimeYear: year, which: 'previous', turnoverCents: previous, thresholdCents: certain ? sales.previousYearCents : other.previousYearCents, salesThresholdCents: sales.previousYearCents, certain, indexed: (certain ? sales : other).previousIndexed })
  }
  if (!other.currentYearConditionMet) {
    const certain = !sales.currentYearConditionMet
    out.push({ turnoverYear: year, regimeYear: year, which: 'current', turnoverCents: current, thresholdCents: certain ? sales.currentYearCents : other.currentYearCents, salesThresholdCents: sales.currentYearCents, certain, indexed: (certain ? sales : other).currentIndexed })
  }
  return out
}

/** The French sentence of a threshold warning, for the calendar and the VAT return worksheet. */
export function simplifiedThresholdNote(warnings: SimplifiedThresholdWarning[]): string | undefined {
  const parts = warnings.map((w) => {
    const subject = `Chiffre d'affaires ${w.turnoverYear} (${wholeEuros(w.turnoverCents)}) supérieur à ${wholeEuros(w.thresholdCents)} d'après les comptes`
    const own = w.which === 'previous' ? 'L162-4' : 'L162-5'
    const article = w.indexed ? `CIBS, art. ${own} et A162-7` : `CIBS, art. ${own}`
    const effect =
      w.which === 'previous'
        ? `le régime simplifié de TVA ne s'applique pas en ${w.regimeYear}`
        : `le régime simplifié de TVA cesse de s'appliquer en ${w.regimeYear}`
    return w.certain
      ? `${subject} : ${effect}, la TVA se déclare sur CA3 (${article}).`
      : `${subject} : ${effect}, sauf si l'activité principale est la vente de biens, la restauration ou l'hébergement (limite de ${wholeEuros(w.salesThresholdCents)}) (${article}).`
  })
  return parts.length > 0 ? `${parts.join(' ')} Vérifiez le régime de TVA de la société.` : undefined
}

/**
 * The VAT return a month belongs to, the one rule shared by the calendar and
 * the VAT return worksheet (lib/vat-returns):
 * - réel normal until 2026: CA3, monthly, quarterly when the company says
 *   so (annual VAT under 4 000 €, CGI art. 287, 2, 2026 text);
 * - every CA3 filer from 2027 (CGI art. 287, 2 to 3 bis, 2027 text):
 *   quarterly unless the turnover exceeds the thresholds or the company
 *   opted for monthly returns;
 * - réel simplifié until the end of the regime (simplifiedVatEnd): the
 *   annual return of the exercice (CA12, the calendar year for a closing on
 *   31 December), then CA3 as above;
 * - franchise, or exemption without taxable operations: no return ('none');
 *   unknown regime: null.
 */
export type VatFiling =
  | { form: 'CA3'; quarterly: boolean; afterSimplified: boolean; overThreshold?: { year: 'previous' | 'current'; thresholdCents: number }; rule2027: boolean }
  | { form: 'CA12'; exerciceEnd: string; last: boolean; monthly: SimplifiedMonthlyReason[]; thresholds: SimplifiedThresholdWarning[] }
  | { form: 'none' }

export function vatFilingAt(company: DeadlineCompany, settings: Pick<DeadlineSettings, 'vatCa3Frequency'>, monthStart: string): VatFiling | null {
  const regime = vatRegimeAt(company, monthStart)
  if (regime === null) return null
  if (regime === 'none') return { form: 'none' }
  if (regime === 'simplified') {
    const end = simplifiedVatEnd(company)
    if (monthStart <= end) {
      const exerciceEnd = exerciceEndOf(company, monthStart)
      return {
        form: 'CA12',
        exerciceEnd,
        last: exerciceEnd >= end,
        monthly: simplifiedMonthlyReasons(company, monthStart),
        thresholds: simplifiedThresholdWarnings(company, yearOf(monthStart)),
      }
    }
  }
  const afterSimplified = regime === 'simplified'
  if (afterSimplified || newCa3RuleOn(monthStart)) {
    // Monthly when the previous year's turnover exceeded the threshold; the
    // current year's is a warning (the switch applies from the month it is
    // crossed, the books tell it only afterwards).
    const monthlyOption = settings.vatCa3Frequency === 'monthly'
    const over = ca3Rule2027(company, monthlyOption, monthStart)
    if (over.previous) return { form: 'CA3', quarterly: false, afterSimplified, overThreshold: { year: 'previous', thresholdCents: over.thresholds.previousYearCents }, rule2027: true }
    const quarterly = !monthlyOption
    return { form: 'CA3', quarterly, afterSimplified, rule2027: true, ...(quarterly && over.current ? { overThreshold: { year: 'current' as const, thresholdCents: over.thresholds.currentYearCents } } : {}) }
  }
  return { form: 'CA3', quarterly: settings.vatCa3Frequency === 'quarterly', afterSimplified, rule2027: false }
}

export type CorporateTaxRegime = 'normal' | 'simplified'

/** The corporate tax regime value on a day (history row covering it, else the company field): normal, simplified, micro, income_tax or null. */
export function corporateTaxRegimeValueAt(company: DeadlineCompany, day: string): string | null {
  return historyAt(company, 'corporateTax', day)?.regime ?? company.corporateTaxRegime
}

/** The IS regime on a day (history row covering it, else the company field); null: not subject to IS, or not set. */
export function corporateTaxRegimeAt(company: DeadlineCompany, day: string): CorporateTaxRegime | null {
  const regime = corporateTaxRegimeValueAt(company, day)
  return regime === 'normal' || regime === 'simplified' ? regime : null
}

/**
 * The company becomes subject to IS on `startDate` (first day of an
 * exercice): the regime recorded for the day before is the impôt sur le
 * revenu or the micro regime. A company "nouvellement soumise, de plein
 * droit ou sur option, à l'impôt sur les sociétés" pays no acompte during
 * that first exercice (CGI art. 1668, 1, first paragraph). A day without a
 * recorded regime proves nothing (null is also "not set").
 */
export function newlySubjectToCorporateTax(company: DeadlineCompany, startDate: string): boolean {
  const before = corporateTaxRegimeValueAt(company, addIsoDays(startDate, -1))
  return before === 'income_tax' || before === 'micro'
}

/** Whether the calendar lacks the VAT regime: no company field and no history row. */
export function missingVatRegime(company: DeadlineCompany): boolean {
  const known = company.vatRegime === 'franchise' || company.isVatExempt || knownVatRegime(company.vatRegime) !== null
  return !known && !company.regimeHistory.some((r) => r.regimeType === 'vat')
}

// ------------------------------------------------------------ building

interface Candidate {
  key: string
  ruleId: RuleId
  legalDate: string
  /** A payment day of the CGI, moved past a weekend or public holiday (CGI ann. IV art. 199-0, @kledg/law `Cgian4_199_0.prorogation`): VAT, IS, CFE. */
  postpone?: boolean
  /** Bring a weekend back to the previous business day (liasse of a non-December closing). */
  bringForward?: boolean
  label: string
  form?: string
  estimated?: boolean
  condition?: string
  note?: string
  extendedDate?: string
  projected?: boolean
  /** First and last day of the period a CA12 keyed by its days covers (CIBS art. D162-2). */
  period?: { start: string; end: string }
  /** The day the law already moved past weekends and public holidays (the DSN): used as given. */
  date?: string
  /** Last day of the period the deadline is for (month, quarter, year): none is due for a period ended before the company existed (existenceStartOf). */
  periodEnd?: string
}

function toDeadline(c: Candidate): Deadline {
  const rule = RULES[c.ruleId]
  const date = c.date ? c.date : c.postpone ? lawIso(Cgian4_199_0.prorogation({ dateLimiteIn: lawDate(c.legalDate) }).dateLimiteProrogee) : c.bringForward ? previousBusinessDay(c.legalDate) : c.legalDate
  const deadline: Deadline = {
    id: `${c.ruleId}:${c.key}`,
    date,
    legalDate: c.legalDate,
    label: c.label,
    form: c.form ?? rule.form,
    category: rule.category,
    ruleId: rule.id,
    estimated: Boolean(c.estimated),
    projected: Boolean(c.projected),
  }
  if (c.condition) deadline.condition = c.condition
  if (c.note) deadline.note = c.note
  if (c.extendedDate) deadline.extendedDate = c.extendedDate
  if (c.period) deadline.period = c.period
  return deadline
}

/** The due day of the DAS2 of the payments of `paymentYear` with the results return due on `resultsReturnDue` (CGI art. 240, 1, Cgi_240.declarationHonoraires), on `asOf`. */
function feesReturnDueOf(asOf: string, paymentYear: number, resultsReturnDue: string): { dueWithResultsReturn: string } {
  const r = Cgi_240.declarationHonoraires({ dateAppreciationIn: date(asOf), millesimeIn: integer(paymentYear, 'paymentYear'), dateLimiteDeclarationDeResultatsIn: date(resultsReturnDue) })
  return { dueWithResultsReturn: isoDate(r.dateLimiteParDerogation) }
}

/**
 * The DAS2 condition for the payments of `year`: more than the threshold of
 * Cgi_240.seuilDoctrinal (@kledg/law: doctrine, BOI-BIC-DECLA-30-70-20, § 140,
 * 2 400 € from the 2024 income, 1 200 € before) to one beneficiary.
 */
function das2Condition(year: number): string {
  const law = Cgi_240.seuilDoctrinal({ anneeDeVersementIn: integer(year, 'year'), sommesVerseesIn: money(0) })
  return `Si plus de ${wholeEuros(cents(law.seuil))} d'honoraires, commissions ou autres rémunérations ont été versés à un même bénéficiaire dans l'année.`
}

const ONLINE_EXTENSION_NOTE =
  "15 jours de plus en cas de télédéclaration, un délai que l'administration annonce chaque année."
/** The declarations whose date follows the results return's get no online extension, the 1330-CVAE and the DECLOYER aside (BOI-BIC-DECLA-30-20-10, § 230). */
const NO_ONLINE_EXTENSION_NOTE =
  "Pas de délai supplémentaire en cas de télédéclaration\u00a0: il ne s'applique pas aux déclarations dont la date suit celle de la déclaration de résultat (BOI-BIC-DECLA-30-20-10, §\u00a0230)."

interface FiscalYearSpan extends DeadlineFiscalYear {
  projected: boolean
  /** First exercice of a new company: no IS acompte (CGI art. 1668, 1). */
  first: boolean
}

/**
 * The fiscal years, then twelve-month years extrapolated after the last one
 * until the range is covered (the next exercice is often created late).
 */
function fiscalYearSpans(input: DeadlineInput): FiscalYearSpan[] {
  const sorted = [...input.fiscalYears].sort((a, b) => a.startDate.localeCompare(b.startDate))
  const foundation = input.company.foundationDate
  const spans: FiscalYearSpan[] = sorted.map((fy, index) => ({
    ...fy,
    projected: false,
    // The company's first exercice when it is the earliest known and starts with the company.
    first: index === 0 && firstExerciceOfCompany(foundation, fy),
  }))
  let last = spans[spans.length - 1]
  while (last && last.endDate < input.to && spans.length < sorted.length + 4) {
    const endDate = addMonthsEom(last.endDate, 12)
    last = { id: `projected-${endDate}`, startDate: addIsoDays(last.endDate, 1), endDate, projected: true, first: false }
    spans.push(last)
  }
  return spans
}

const exerciceLabel = (fy: FiscalYearSpan) => `l'exercice clos le ${formatIsoDateFr(fy.endDate)}`

// ------------------------------------------------------------ VAT

/**
 * The condition of a quarterly CA3 until 2026 (CGI art. 287, 2: annual VAT
 * under 4 000 €), from @kledg/law (Cgi_287.periodiciteCA3, from 2002-03-31); a period
 * the law holds no version for says so.
 */
function quarterlyCa3Condition(quarterStart: string): string {
  const law = ca3PeriodicityOn(quarterStart, 0, 0, false)
  const annualVatThreshold = law ? optional(law.seuilTaxeAnnuelle) : null
  if (annualVatThreshold === null) return 'Option trimestrielle\u00a0: Kledg ne connaît pas le seuil de TVA annuelle de cette période (CGI, art. 287, 2), vérifiez-le.'
  return `Option trimestrielle\u00a0: TVA annuelle inférieure à ${nbspEuros(cents(annualVatThreshold))}.`
}

/** The warning of a réel simplifié company that should file CA3 (CGI art. 287, 3 bis and 3 ter, until 2026). */
function simplifiedMonthlyNote(reasons: SimplifiedMonthlyReason[]): string | undefined {
  const parts = reasons.map((r) =>
    r.reason === 'vat-over-15000'
      ? `La TVA due en ${r.year} dépasse ${nbspEuros(r.thresholdCents)} d'après les comptes : au-delà, la TVA de l'année suivante se déclare sur CA3 mensuelle et non sur CA12 (CGI, art. 287, 3 bis).`
      : `Acquisition intracommunautaire de biens ou importation enregistrée le ${formatIsoDateFr(r.since)} : la TVA se déclare alors sur CA3 mensuelle${r.quarterlyThresholdCents === null ? '' : `, trimestrielle si la TVA annuelle est inférieure à ${nbspEuros(r.quarterlyThresholdCents)}`} (CGI, art. 287, 3 ter).`,
  )
  return parts.length > 0 ? `${parts.join(' ')} Vérifiez le régime de TVA de la société.` : undefined
}

function vatDeadlines(input: DeadlineInput): Candidate[] {
  const { company, settings } = input
  const out: Candidate[] = []
  const importMonths = new Set(company.importVatMonths ?? [])
  type FilingDay = { day: number; estimated: boolean; estimatedNote?: string; importNote?: string }
  /**
   * The CA3 day of a return due in month (dueYear, dueMonth): the day the
   * company set, else the grid day of CIBS art. A161-29 for its legal
   * form, department and SIREN, else the earliest day of its legal form,
   * shown as indicative.
   */
  const filingDayOf = (dueYear: number, dueMonth: number): FilingDay => {
    if (settings.vatFilingDay !== null) return { day: settings.vatFilingDay, estimated: false }
    const legal = legalVatFilingDay(company, isoOf(dueYear, dueMonth, 15))
    if (legal !== null) return { day: legal, estimated: false }
    const fallbackDay = defaultVatFilingDay(company.legalType, isoOf(dueYear, dueMonth, 15))
    return { day: fallbackDay, estimated: true, estimatedNote: `Jour indicatif : le ${fallbackDay} est le plus tôt possible pour cette forme juridique. Votre jour figure dans votre espace professionnel sur impots.gouv.fr ; indiquez-le dans les paramètres des échéances.` }
  }
  /** The 24th for a return whose period (the months given) holds import VAT, whatever the grid day (CIBS art. A161-30). */
  const withImportVat = (base: FilingDay, dueYear: number, dueMonth: number, periodMonths: Array<[number, number]>): FilingDay => {
    const imported = periodMonths.some(([py, pm]) => importMonths.has(`${py}-${pad(pm)}`))
    const importDay = imported ? importVatFilingDay(isoOf(dueYear, dueMonth, 15)) : null
    if (importDay === null) return base
    return { day: importDay, estimated: false, importNote: `TVA à l\u2019importation dans la période : la déclaration est déposée le ${importDay} (CIBS, art. A161-30).` }
  }
  const startYear = yearOf(input.from) - 1
  const endYear = yearOf(input.to)
  const isCa12 = (monthStart: string) => vatFilingAt(company, settings, monthStart)?.form === 'CA12'
  const known = [...(company.exercices ?? [])].sort((a, b) => a.startDate.localeCompare(b.startDate))
  /** First day of the exercice ending on `end`: the known one, else twelve months before. */
  const exerciceStartOf = (end: string) => known.find((fy) => fy.endDate === end)?.startDate ?? addIsoDays(addMonthsEom(end, -12), 1)
  /**
   * A calendar year the regime covers without any closing in it (CIBS art.
   * D162-2, 3°: "lorsqu'aucun exercice n'est clôturé au cours d'une année
   * civile"). Years before the first known exercice are not judged.
   */
  const yearWithoutClosing = (year: number): boolean => {
    if (known.length === 0 || `${year}-12-31` < known[0].startDate) return false
    const from = known[0].startDate > `${year}-01-01` ? known[0].startDate : `${year}-01-01`
    return exerciceEndOf(company, from) > `${year}-12-31` && isCa12(`${year}-12-01`)
  }
  /**
   * Shifted exercice: the closing whose annual return sets each acompte
   * (CGI ann. II art. 242 septies A, 2, `acomptesDetermines`
   * of @kledg/law, by the month of the deadline of that return, three
   * months after the closing: January, February, April or May of n, July
   * and December n; June to October n, December n and July n+1; November
   * or December n, July and December n+1. Until 2014, four quarterly
   * acomptes). The latest return wins.
   */
  const acompteClosings = new Map<string, { closing: string; deadline: string }>()
  for (let y = startYear - 2; y <= endYear + 1; y++) {
    for (let m = 1; m <= 12; m++) {
      const filing = vatFilingAt(company, settings, isoOf(y, m, 1))
      if (filing?.form !== 'CA12' || filing.exerciceEnd.endsWith('-12-31')) continue
      if (monthOf(filing.exerciceEnd) !== m || yearOf(filing.exerciceEnd) !== y) continue
      const deadline = shiftedCa12DueDate(filing.exerciceEnd).legalDate
      if (!textInForce(Cgian2_242_septies_a, deadline)) continue
      const set = Cgian2_242_septies_a.acomptesDetermines({ dateAppreciationIn: date(deadline), moisLimiteIn: integer(monthOf(deadline)), anneeLimiteIn: integer(yearOf(deadline)) })
      for (const instalment of set.acomptes) acompteClosings.set(`${Number(instalment.anneeAcompte)}-${pad(Number(instalment.moisAcompte))}`, { closing: filing.exerciceEnd, deadline })
    }
  }
  for (let y = startYear; y <= endYear; y++) {
    for (let m = 1; m <= 12; m++) {
      const periodStart = isoOf(y, m, 1)
      const filing = vatFilingAt(company, settings, periodStart)
      if (filing === null || filing.form === 'none') continue
      const [ny, nm] = shiftMonth(y, m, 1)
      const grid = filingDayOf(ny, nm)
      if (filing.form === 'CA3') {
        const { quarterly, afterSimplified, overThreshold, rule2027 } = filing
        const transition = afterSimplified
          ? 'Le régime simplifié de TVA est supprimé au 1er janvier 2027 (à la fin de l’exercice qui comprend le 31 décembre 2026 pour un exercice décalé) : déclaration CA3 trimestrielle par défaut, mensuelle sur option.'
          : undefined
        const threshold =
          overThreshold?.year === 'previous'
            ? `Chiffre d'affaires ${y - 1} supérieur à ${wholeEuros(overThreshold.thresholdCents)} : déclaration CA3 mensuelle.`
            : overThreshold?.year === 'current'
              ? `Chiffre d'affaires ${y} supérieur à ${wholeEuros(overThreshold.thresholdCents)} : la déclaration devient mensuelle d'office dès le mois du dépassement (la première déclaration mensuelle reprend les opérations depuis le début du trimestre).`
              : undefined
        if (!quarterly) {
          const filed = withImportVat(grid, ny, nm, [[y, m]])
          const note = [transition, threshold, filed.importNote].filter(Boolean).join(' ') || undefined
          out.push({ key: `${y}-${pad(m)}`, ruleId: 'tva-ca3', legalDate: isoOf(ny, nm, filed.day), postpone: true, label: `Déclaration et paiement de la TVA de ${MONTHS[m - 1]} ${y}`, estimated: filed.estimated, note, periodEnd: addIsoDays(isoOf(ny, nm, 1), -1) })
        } else if (m % 3 === 0) {
          const filed = withImportVat(grid, ny, nm, [[y, m - 2], [y, m - 1], [y, m]])
          const note = [transition, threshold, filed.importNote].filter(Boolean).join(' ') || undefined
          out.push({
            key: `${y}-T${m / 3}`,
            ruleId: 'tva-ca3',
            legalDate: isoOf(ny, nm, filed.day),
            periodEnd: addIsoDays(isoOf(ny, nm, 1), -1),
            postpone: true,
            label: `Déclaration et paiement de la TVA du ${QUARTERS[m / 3 - 1]} trimestre ${y}`,
            estimated: filed.estimated,
            // Until 2026: an admission under 4 000 € of annual VAT; from 2027 the quarterly return is the rule (CGI art. 287, 3).
            condition: rule2027 ? undefined : quarterlyCa3Condition(isoOf(y, m - 2, 1)),
            note,
          })
        }
        continue
      }
      const calendarExercice = filing.exerciceEnd.endsWith('-12-31')
      const monthlyNote = [simplifiedMonthlyNote(filing.monthly), simplifiedThresholdNote(filing.thresholds)].filter(Boolean).join(' ') || undefined
      const setBy = calendarExercice ? undefined : acompteClosings.get(`${y}-${pad(m)}`)
      // Réel simplifié: the acomptes of CGI art. 287, 3 while the regime lasts (@kledg/law Cgi_287.acomptesRegimeSimplifie:
      // July and December from 2015, April, July, October and December before); a shifted exercice follows the table of
      // CGI ann. II art. 242 septies A, 2 (setBy above).
      const transitional = transitionalOption(transitionalExerciceEnd(company))
      const scheduled = Cgi_287.texteApplicableRegimeSimplifie({ dateAppreciationIn: date(periodStart), finExerciceTransitoireIn: transitional }).texte.tag !== 'AucunTexte'
      const schedule = scheduled ? Cgi_287.acomptesRegimeSimplifie({ dateAppreciationIn: date(periodStart), finExerciceTransitoireIn: transitional, taxeDueExercicePrecedentIn: money(SCHEDULE_PROBE_TAX_DUE) }) : null
      const lawInstalment = schedule ? schedule.acomptes.find((i) => Number(i.moisAcompte) === m) : undefined
      const scheduleThreshold = schedule ? optional(schedule.seuilDispense) : null
      const instalmentMonth = calendarExercice ? lawInstalment !== undefined : m === 7 || m === 12 || ((m === 4 || m === 10) && setBy !== undefined)
      // A calendar exercice whose line 57 Kledg knows: the instalments of the year, or none under the threshold
      const instalmentsKnown = calendarExercice && input.vatInstalmentFacts?.[y]?.previousVatCents != null ? vatInstalmentsOfYear(y, input.vatInstalmentFacts[y], { transitionalExerciceEnd: transitionalExerciceEnd(company) }) : null
      const notice = instalmentsKnown?.notices.find((n) => n.month === m)
      if (instalmentMonth && (instalmentsKnown ? !instalmentsKnown.exempt && notice !== undefined : settings.vatSimplifiedAcomptes)) {
        const { day, estimated, estimatedNote } = filingDayOf(y, m)
        out.push({
          key: `${y}-${pad(m)}`,
          ruleId: 'tva-acompte',
          legalDate: isoOf(y, m, day),
          postpone: true,
          label: calendarExercice
            ? `Acompte de TVA ${m === 4 || m === 10 ? "d'" : 'de '}${MONTHS[m - 1]} ${y} (${lawInstalment ? percentCut(lawInstalment.partTaxe) : undefined} % de la TVA de ${y - 1})`
            : `Acompte de TVA ${m === 4 || m === 10 ? "d'" : 'de '}${MONTHS[m - 1]} ${y}`,
          estimated,
          condition: instalmentsKnown ? undefined : scheduleThreshold !== null ? `Pas d'acompte si la TVA de l'exercice précédent est inférieure à ${nbspEuros(cents(scheduleThreshold))}.` : undefined,
          note:
            [
              estimatedNote,
              notice && instalmentsKnown ? instalmentNote(y, notice, instalmentsKnown) : calendarExercice && schedule ? `Saisissez la TVA de ${y - 1} (ligne 57 de la CA12) dans Déclarations de TVA, Acomptes : Kledg saura si l'acompte est dû.` : undefined,
              calendarExercice
                ? undefined
                : setBy
                  ? `Exercice qui ne finit pas le 31 décembre : cet acompte est fixé par la déclaration annuelle de l'exercice clos le ${formatIsoDateFr(setBy.closing)}, à déposer au plus tard le ${formatIsoDateFr(setBy.deadline)} (CGI, annexe II, art. 242 septies A, 2).`
                  : "Exercice qui ne finit pas le 31 décembre : les acomptes de juillet et de décembre sont fixés par la dernière déclaration annuelle déposée (CGI, annexe II, art. 242 septies A).",
            ]
              .filter(Boolean)
              .join(' ') || undefined,
        })
      }
      if (m === monthOf(filing.exerciceEnd) && y === yearOf(filing.exerciceEnd)) {
        const lastNote = filing.last
          ? calendarExercice
            ? 'Dernière CA12 : le régime simplifié de TVA est supprimé au 1er janvier 2027.'
            : `Dernière déclaration annuelle : pour un exercice qui ne finit pas le 31 décembre, le régime simplifié de TVA s'applique jusqu'à la fin de l'exercice qui comprend le 31 décembre 2026, puis la TVA se déclare sur CA3 (CGI, art. 287, NOTA ; loi n° 2025-127, art. 38, VI).`
          : undefined
        const note = [lastNote, monthlyNote].filter(Boolean).join(' ') || undefined
        if (calendarExercice) {
          out.push({ key: `${y}`, ruleId: 'tva-ca12', legalDate: ca12CalendarDueDate(y), label: `Déclaration annuelle de TVA ${y}`, note, periodEnd: `${y}-12-31` })
        } else {
          // CIBS art. A161-28: "Trois mois après la clôture" for an exercice that does not end on 31 December.
          // CIBS art. D162-2, 1°: the first return of the regime, or the one after a year without closing, runs
          // from 1 January to the closing, due like any return of a shifted exercice (BOI-TVA-DECLA-20-20-30-20 § 40).
          const firstOfYear = `${y}-01-01`
          const startsInJanuary = exerciceStartOf(filing.exerciceEnd) < firstOfYear && (!isCa12(isoOf(y - 1, 12, 1)) || yearWithoutClosing(y - 1))
          const first = startsInJanuary && textInForce(Cibs_d162_2, filing.exerciceEnd) ? Cibs_d162_2.premierePeriode({ dateAppreciationIn: date(filing.exerciceEnd), clotureExerciceIn: date(filing.exerciceEnd) }) : null
          const firstStart = first ? isoDate(first.debutPeriode) : firstOfYear
          const due = shiftedCa12DueDate(filing.exerciceEnd)
          const dueNote = [due.note, note].filter(Boolean).join(' ') || undefined
          out.push({
            key: `exercice-${filing.exerciceEnd}`,
            ruleId: 'tva-ca12',
            periodEnd: filing.exerciceEnd,
            legalDate: due.legalDate,
            estimated: due.estimated,
            postpone: true,
            // The worksheet of the return (lib/vat-returns/periods.ts, rangePeriodsOf) reads its days here
            period: { start: startsInJanuary ? firstStart : exerciceStartOf(filing.exerciceEnd), end: filing.exerciceEnd },
            label: startsInJanuary
              ? `Déclaration annuelle de TVA du ${formatIsoDateFr(firstStart)} au ${formatIsoDateFr(filing.exerciceEnd)}`
              : `Déclaration annuelle de TVA de l'exercice clos le ${formatIsoDateFr(filing.exerciceEnd)}`,
            note: startsInJanuary
              ? ["Cette déclaration couvre la période du 1er janvier à la clôture de l'exercice, et non l'exercice entier (CIBS, art. D162-2, 1°).", dueNote].filter(Boolean).join(' ')
              : dueNote,
          })
        }
      }
      // CIBS art. D162-2, 2° and 3°: a shifted exercice still open on 31 December owes a return to that day when the
      // regime stops on 1 January (from the opening of the exercice) or when the year had no closing (the calendar
      // year). No text dates it (art. A161-28 names only the closing): the administration asks for it by the working day after
      // 1 May of a calendar year's return (ca12MayDueDate; BOI-TVA-DECLA-20-20-30-20 § 50 and 60).
      if (m === 12 && !calendarExercice && filing.exerciceEnd > `${y}-12-31`) {
        const yearEnd = `${y}-12-31`
        const leaving = !isCa12(isoOf(y + 1, 1, 1))
        const opening = exerciceStartOf(filing.exerciceEnd)
        if (leaving) {
          // After a year without closing the period restarts on 1 January (3°)
          const localStart = opening < `${y}-01-01` ? `${y}-01-01` : opening
          const law = textInForce(Cibs_d162_2, yearEnd) ? Cibs_d162_2.dernierePeriode({ dateAppreciationIn: date(yearEnd), ouvertureExerciceIn: date(localStart) }) : null
          const start = law ? isoDate(law.debutPeriode) : localStart
          out.push({
            key: `periode-${start}-${yearEnd}`,
            ruleId: 'tva-ca12',
            legalDate: ca12MayDueDate(y),
            period: { start, end: yearEnd },
            periodEnd: yearEnd,
            label: `Déclaration annuelle de TVA du ${formatIsoDateFr(start)} au ${formatIsoDateFr(yearEnd)}`,
            note: [
              `Sortie du régime simplifié de TVA au 1er janvier ${y + 1} en cours d'exercice : une déclaration annuelle couvre la période de l'ouverture de l'exercice au 31 décembre (CIBS, art. D162-2, 2°).`,
              monthlyNote,
            ]
              .filter(Boolean)
              .join(' '),
          })
        } else if (yearWithoutClosing(y)) {
          const law = textInForce(Cibs_d162_2, yearEnd) ? Cibs_d162_2.periodeAdditionnelle({ dateAppreciationIn: date(yearEnd), anneeCivileIn: integer(y, 'year'), cloturesIn: known.map((fy) => date(fy.endDate)) }) : null
          const regimeStart = known[0].startDate > `${y}-01-01` ? known[0].startDate : `${y}-01-01`
          const start = law && law.additionnelle && regimeStart === `${y}-01-01` ? isoDate(law.debutPeriode) : regimeStart
          out.push({
            key: `periode-${start}-${yearEnd}`,
            ruleId: 'tva-ca12',
            legalDate: ca12MayDueDate(y),
            period: { start, end: yearEnd },
            periodEnd: yearEnd,
            label: `Déclaration annuelle de TVA du ${formatIsoDateFr(start)} au ${formatIsoDateFr(yearEnd)}`,
            note: [
              `Aucun exercice n'est clos en ${y} : une déclaration annuelle couvre l'année civile, la suivante ira du 1er janvier à la clôture (CIBS, art. D162-2, 3° et 1°).`,
              monthlyNote,
            ]
              .filter(Boolean)
              .join(' '),
          })
        }
      }
    }
  }
  return out
}

// ------------------------------------------------------------ IS and liasse

/**
 * The IS acomptes of an exercice (Cgian3_360_bis.echeancesAcomptes of @kledg/law,
 * CGI ann. III art. 360 bis, BOI-IS-DECLA-20-10 § 60): the first one follows
 * the closing of the previous exercice (closing 20/11 to 19/02: 15/03;
 * 20/02 to 19/05: 15/06...), the next ones every three months, as many as
 * the quarterly due days within the exercice. Throws for an exercice before
 * the first wording the law holds.
 */
export function isAcompteDates(fy: DeadlineFiscalYear): string[] {
  // The article read on the opening day of the exercice
  if (textInForce(Cgian3_360_bis, fy.startDate) === null) throw new RangeError(`Kledg ne connaît pas la rédaction de l'article 360 bis de l'annexe III au CGI en vigueur le ${formatIsoDateFr(fy.startDate)}.`)
  const law = Cgian3_360_bis.echeancesAcomptes({ dateAppreciationIn: lawDate(fy.startDate), clotureExercicePrecedentIn: lawDate(addIsoDays(fy.startDate, -1)), clotureExerciceIn: lawDate(fy.endDate) })
  return law.echeances.map(lawIso)
}

/** The IS of reference up to which no acompte is due (CGI ann. III art. 359, 3, Cgian3_359.parametresAcompte of @kledg/law), for an exercice opened on `asOf`. */
function isInstalmentExemptUpTo(asOf: string): string {
  if (textInForce(Cgian3_359, asOf) === null) throw new RangeError(`Kledg ne connaît pas le seuil des acomptes d'IS (CGI, art. 1668) en vigueur le ${formatIsoDateFr(asOf)}.`)
  return nbspEuros(lawCents(Cgian3_359.parametresAcompte({ dateAppreciationIn: lawDate(asOf) }).seuilDispense))
}

/** Acomptes of the earliest exercice in Kledg: their reference IS is one Kledg does not hold (CGI art. 1668, 1). */
export function acompteReferenceNotFollowedNote(asOf: string): string {
  return `Calculé sur l'impôt d'un exercice que Kledg ne suit pas\u00a0: marquez l'acompte non dû si cet impôt ne dépassait pas ${isInstalmentExemptUpTo(asOf)}, ou désactivez les acomptes d'IS dans les réglages des échéances.`
}

/** The cessation of a company at the IS and its deadlines (CGI art. 201, 1 and 3; 221, 2). */
export interface CorporateTaxCessation {
  /** Day the activity ended, or the company was dissolved: the last exercice closes on it. */
  ceasedOn: string
  kind: 'dissolution' | 'business-sale' | 'other-sale' | 'closure'
  /** Day the sixty days start: the publication of a sale of the fonds de commerce, else the day it ended. */
  startsOn: string
  /** Return of the profit of the last exercice (2065 and liasse). */
  returnBy: string
  /** Notice of the cessation to the administration (forty-five days, art. 201, 1); null after a dissolution (no such rule). */
  noticeBy: string | null
  /** The sale is not published yet: the sixty days are counted from the day it ended. */
  estimated: boolean
  /** Days from `startsOn` to `returnBy` (sixty, as @kledg/law gives them). */
  returnDays: number
}

/**
 * The cessation of a company that is at the IS that day, from the company
 * (@kledg/law): the end of its activity (Company.vatActivityEndedOn, with
 * Company.cessationKind and the publication of a sale of the fonds,
 * `Cgi_201.delaisDeCessation`, CGI art. 201, 1 and 3: notice within forty-five
 * days, return within sixty), else its dissolution (liquidationStartedOn,
 * `Cgi_221.impositionImmediate`, art. 221, 2: the IS as on a cessation, the return
 * within sixty days). Null when neither is recorded, the company is not at
 * the IS that day, or @kledg/law holds no rule for it.
 */
export function corporateTaxCessation(company: DeadlineCompany): CorporateTaxCessation | null {
  const endedOn = company.vatActivityEndedOn ?? null
  if (endedOn && corporateTaxRegimeAt(company, endedOn)) {
    const kind = company.cessationKind ?? 'closure'
    const publishedOn = company.cessationPublishedOn ?? null
    const startsOn = kind === 'business-sale' ? publishedOn ?? endedOn : endedOn
    const on = lawDate(startsOn)
    const event = kind === 'business-sale' ? Cgi_201.Evenement.VenteDeFondsDeCommerce(on) : kind === 'other-sale' ? Cgi_201.Evenement.CessionDAutreEntreprise(on) : Cgi_201.Evenement.CessationDEntreprise(on)
    const law = Cgi_201.delaisDeCessation({ dateAppreciationIn: on, evenementIn: event })
    if (textInForce(Cgi_201, startsOn) !== null && law.applicable) {
      const [from, returnBy] = [lawIso(law.pointDeDepart), lawIso(law.dateLimiteDeclaration)]
      return { ceasedOn: endedOn, kind, startsOn: from, returnBy, noticeBy: lawIso(law.dateLimiteAvis), estimated: kind === 'business-sale' && publishedOn === null, returnDays: daysBetween(from, returnBy) }
    }
  }
  const dissolvedOn = company.liquidationStartedOn ?? null
  if (!dissolvedOn || !corporateTaxRegimeAt(company, dissolvedOn)) return null
  if (textInForce(Cgi_221, dissolvedOn) === null) return null
  const taxation = Cgi_221.impositionImmediate({ dateAppreciationIn: lawDate(dissolvedOn), evenementIn: Cgi_221.Evenement.Dissolution(UNIT), impotSurLesPlusValuesIn: lawMoney(0), paiementFractionneIn: false })
  if (!taxation.cessation) return null
  const returnBy = lawIso(taxation.dateLimiteDeclaration)
  return { ceasedOn: dissolvedOn, kind: 'dissolution', startsOn: dissolvedOn, returnBy, noticeBy: null, estimated: false, returnDays: daysBetween(dissolvedOn, returnBy) }
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

const CESSATION_WORDS: Record<CorporateTaxCessation['kind'], string> = {
  dissolution: 'la dissolution',
  'business-sale': 'la cession du fonds',
  'other-sale': 'la cession',
  closure: 'la cessation',
}

/**
 * The return of the profit after a cessation or a dissolution (CGI art. 201,
 * 3 and 221, 2; `corporateTaxCessation`): due within sixty days. When an
 * exercice of Kledg closes on that day, its own liasse deadline carries the
 * date (corporateTaxDeadlines); otherwise this one stands, with the
 * reminder that the last exercice closes on that day.
 */
function cessationDeadline(company: DeadlineCompany, cessation: CorporateTaxCessation | null, spans: FiscalYearSpan[]): Candidate | null {
  if (!cessation || spans.some((fy) => !fy.projected && fy.endDate === cessation.ceasedOn)) return null
  const notice = cessation.noticeBy ? ` Avis de cessation à l'administration au plus tard le ${formatIsoDateFr(cessation.noticeBy)}.` : ''
  return {
    key: cessation.ceasedOn,
    ruleId: 'is-cessation',
    legalDate: cessation.returnBy,
    label: `Déclaration de résultat après ${CESSATION_WORDS[cessation.kind]} du ${formatIsoDateFr(cessation.ceasedOn)}`,
    form: '2065',
    note: `Le dernier exercice se clôt le ${formatIsoDateFr(cessation.ceasedOn)} : créez-le ou modifiez la date de fin de l'exercice en cours pour que Kledg en prépare l'impôt et la liasse.${notice}${cessation.estimated ? ' Délai compté depuis la cession, faute de date de publication sur la page Informations.' : ''}`,
    ...(cessation.estimated ? { estimated: true } : {}),
  }
}

function corporateTaxDeadlines(input: DeadlineInput, spans: FiscalYearSpan[]): Candidate[] {
  const { company, settings } = input
  const out: Candidate[] = []
  const cessation = corporateTaxCessation(company)
  const cessationCandidate = cessationDeadline(company, cessation, spans)
  if (cessationCandidate) out.push(cessationCandidate)
  for (const [index, fy] of spans.entries()) {
    const regime = corporateTaxRegimeAt(company, fy.endDate)
    if (!regime) continue
    const projected = fy.projected
    const closingYear = yearOf(fy.endDate)
    const december = monthOf(fy.endDate) === 12 && dayOf(fy.endDate) === 31

    // No acompte in the first exercice of a new company, nor in the first one at IS after the impôt sur le revenu
    // (CGI art. 1668, 1, @kledg/law `Cgi_1668.dispenseAcomptes`); before the first version the law holds, shown with a notice.
    const exemptionKnown = textInForce(Cgi_1668, fy.startDate) !== null
    const exempt =
      exemptionKnown &&
      Cgi_1668.dispenseAcomptes({
        dateAppreciationIn: lawDate(fy.startDate),
        premierExerciceIn: fy.first || newlySubjectToCorporateTax(company, fy.startDate),
        organismeSansButLucratifIn: false,
        chiffreAffairesDernierExerciceIn: lawMoney(0),
        tauxArticle219BisIn: false,
        acomptesCouvrentLImpotIn: false,
      }).dispense
    if (settings.isAcomptes && !exempt) {
      // The earliest exercice in Kledg: its acomptes rest on an IS Kledg never computed, the user decides.
      const note = !exemptionKnown
        ? `Kledg ne connaît pas la rédaction de l'article 1668 du CGI en vigueur le ${formatIsoDateFr(fy.startDate)}\u00a0: vérifiez si les acomptes sont dus.`
        : index === 0
          ? acompteReferenceNotFollowedNote(fy.startDate)
          : undefined
      isAcompteDates(fy).forEach((date, i) => {
        out.push({
          key: `${fy.endDate}:${i + 1}`,
          ruleId: 'is-acompte',
          legalDate: date,
          postpone: true,
          label: `${ORDINALS[i]} acompte d'IS de ${exerciceLabel(fy)}`,
          note,
          condition: `Si l'impôt de l'exercice de référence dépasse ${isInstalmentExemptUpTo(fy.startDate)}.`,
          projected,
        })
      })
    }

    // 15th of the fourth month after the closing, 15 May for a closing on 31 December (CGI art. 1668, 2, @kledg/law Cgi_1668.dateSolde)
    if (textInForce(Cgi_1668, fy.endDate) !== null) {
      const dueDate = lawIso(Cgi_1668.dateSolde({ dateAppreciationIn: lawDate(fy.endDate) }).dateLimite)
      out.push({ key: fy.endDate, ruleId: 'is-solde', legalDate: dueDate, postpone: true, label: `Solde de l'IS de ${exerciceLabel(fy)}`, projected })
    } else {
      out.push({
        key: fy.endDate,
        ruleId: 'is-solde',
        legalDate: fy.endDate,
        postpone: true,
        label: `Solde de l'IS de ${exerciceLabel(fy)}`,
        note: `Kledg ne connaît pas la rédaction de l'article 1668 du CGI en vigueur le ${formatIsoDateFr(fy.endDate)}\u00a0: vérifiez la date du solde.`,
        projected,
      })
    }

    // The last exercice, closed on the day of a cessation or a dissolution: its return within sixty days (CGI art. 201, 3)
    const last = cessation && !projected && fy.endDate === cessation.ceasedOn ? cessation : null
    const liasseDate = last ? last.returnBy : liasseLegalDate(fy.endDate)
    out.push({
      key: fy.endDate,
      ruleId: 'liasse',
      legalDate: liasseDate,
      bringForward: !december && !last,
      label: `Déclaration de résultat et liasse fiscale de ${exerciceLabel(fy)}`,
      form: regime === 'simplified' ? '2065 et 2033' : '2065 et 2050',
      ...(last
        ? { note: `Dernier exercice, arrêté à ${CESSATION_WORDS[last.kind]} du ${formatIsoDateFr(last.ceasedOn)} : la déclaration est due dans les ${last.returnDays} jours (CGI, art. 201, 3${last.kind === 'dissolution' ? ' et 221, 2' : ''}).${last.noticeBy ? ` Avis de cessation au plus tard le ${formatIsoDateFr(last.noticeBy)}.` : ''}`, ...(last.estimated ? { estimated: true } : {}) }
        : { extendedDate: addIsoDays(liasseDate, 15), note: ONLINE_EXTENSION_NOTE }),
      projected,
    })

    // The relevé des frais généraux goes with the results return (CGI art. 54 quater, ann. II art. 36), when the books
    // and the payroll exceed a threshold of ann. IV art. 4 J or do not settle it (lib/general-expenses)
    const generalExpenses = input.generalExpenses?.[fy.id]
    if (!projected && (generalExpenses === 'required' || generalExpenses === 'to-check')) {
      out.push({
        key: fy.endDate,
        ruleId: '2067',
        legalDate: liasseDate,
        bringForward: !december,
        label: `Relevé des frais généraux de ${exerciceLabel(fy)}`,
        form: '2067-SD',
        condition: generalExpenses === 'to-check' ? "Si l'une des catégories de l'article 4 J de l'annexe IV au CGI dépasse son seuil : la paie et les écritures de Kledg ne suffisent pas à conclure, vérifiez sur la page Frais généraux." : undefined,
        // Its date follows the results return's: the 15 days of online filing do not apply (BOI-BIC-DECLA-30-20-10, § 230)
        note: NO_ONLINE_EXTENSION_NOTE,
      })
    }

    // With the results return, for the calendar year that ended before it (CGI art. 240, 1, @kledg/law `Cgi_240.declarationHonoraires`)
    const coveredYear = december ? closingYear : closingYear - 1

    // The 2062 of the loan contracts of that year, by the borrower with its return of results filed the next year
    // (CGI ann. III art. 49 B, 3; @kledg/law Cgian3_49_b.declarationDuContrat): no 15 days online, the extension is not granted to it
    const loans = input.loanReturnYears?.[coveredYear]
    const loanFiling = loanReturnFiling(coveredYear)
    if (loans && loanFiling?.withResultsReturn && loanFiling.filingYear === yearOf(liasseDate)) {
      out.push({
        key: `${coveredYear}`,
        ruleId: '2062',
        legalDate: liasseDate,
        bringForward: !december,
        label: `Déclaration des contrats de prêts conclus en ${coveredYear}`,
        condition: loans === 'to-check' ? `Si la société a emprunté en ${coveredYear} à son associé ou à un autre prêteur qu'une banque plus de ${wholeEuros(loanContractThreshold(`${coveredYear}-12-31`).thresholdCents ?? 0)} : les écritures le montrent mais le registre des prêts ne le dit pas, vérifiez sur la page Emprunts.` : undefined,
        projected,
      })
    }

    // The DECLOYER of the premises rented on 1 January of the year the return is filed (CGI art. 1498 bis; lib/premises),
    // with the first return of results of that year
    const filingYear = yearOf(liasseDate)
    const rents = input.decloyerYears?.[filingYear]
    const firstOfYear = !spans.some((other) => other.endDate < fy.endDate && yearOf(liasseLegalDate(other.endDate)) === filingYear)
    if (rents && firstOfYear) {
      out.push({
        key: `${filingYear}`,
        ruleId: 'decloyer',
        legalDate: liasseDate,
        bringForward: !december,
        label: `Déclaration des loyers des locaux professionnels loués au 1er janvier ${filingYear}`,
        condition: rents === 'to-check' ? "Si la société loue des locaux au 1er janvier : une domiciliation ou des loyers comptabilisés sans local enregistré, vérifiez sur la page Locaux." : undefined,
        extendedDate: addIsoDays(liasseDate, 15),
        note: ONLINE_EXTENSION_NOTE,
        projected,
      })
    }
    const fees = (settings.das2 || input.feesReturnYears?.includes(coveredYear)) && textInForce(Cgi_240, liasseDate) ? feesReturnDueOf(liasseDate, coveredYear, liasseDate) : null
    if (fees) {
      out.push({
        key: `${coveredYear}`,
        ruleId: 'das2',
        legalDate: fees.dueWithResultsReturn,
        bringForward: !december,
        label: `Déclaration des honoraires versés en ${coveredYear}`,
        condition: das2Condition(coveredYear),
        // Filed with the results return: the 15 days of online filing do not apply (BOI-BIC-DECLA-30-20-10, § 230)
        note: NO_ONLINE_EXTENSION_NOTE,
        projected,
      })
    }
  }
  return out
}

// ------------------------------------------------------------ CVAE and CFE

/**
 * Whether the CFE of `year` has an acompte of 15 June: from the avis of the
 * year before when Kledg holds it (3 000 € or more, CGI art. 1679
 * quinquies), else the company setting. Never in the first two years: no
 * CFE the year of creation (CGI art. 1478, II), so no acompte the year after.
 */
export function cfeAcompteDue(year: number, settings: Pick<DeadlineSettings, 'cfeAcompte'>, foundationYear: number | null, cfeAmounts?: Record<number, number>, notDueYears?: number[]): { due: boolean; known: boolean } {
  if (foundationYear !== null && year < foundationYear + 2) return { due: false, known: true }
  const previous = cfeAmounts?.[year - 1]
  // 3 000 € or more (CGI art. 1679 quinquies, @kledg/law `Cgi_1679_quinquies.acompteCfe`)
  const law = previous !== undefined ? cfeInstalmentLaw(year, Math.max(previous, 0)) : null
  if (law) return { due: law.due, known: true }
  // Without the avis: a CFE on the minimum base alone whose band cannot reach the threshold
  if (notDueYears?.includes(year)) return { due: false, known: true }
  return { due: settings.cfeAcompte, known: false }
}

/** Threshold and share of the CFE acompte of `year` (`Cgi_1679_quinquies.acompteCfe` of @kledg/law, CGI art. 1679 quinquies), for the copy. */
function cfeTerms(year: number): { threshold: string; percent: number } {
  const law = cfeInstalmentLaw(year, 1_000_000)
  if (!law) return { threshold: 'le seuil légal', percent: 0 }
  return { threshold: wholeEuros(law.thresholdCents), percent: Math.round((law.instalmentCents / 1_000_000) * 100) }
}

/** Day the CFE acompte of `year` is due, 15 June (CGI art. 1679 quinquies, @kledg/law `Cgi_1679_quinquies.acompteCfe`); null when no version gives it. */
function cfeInstalmentDayOf(year: number): string | null {
  return cfeInstalmentLaw(year, 0)?.dueOn ?? null
}

function yearlyDeadlines(input: DeadlineInput): Candidate[] {
  const { company, settings } = input
  const out: Candidate[] = []
  const foundationYear = company.foundationDate ? yearOf(company.foundationDate) : null
  for (let y = yearOf(input.from) - 1; y <= yearOf(input.to); y++) {
    // DAS2 of a company not subject to IS: no results return to file it with,
    // so the second business day after 1 May (DGFiP specifications, revenus
    // 2026). A company under IS files it with its liasse (corporateTaxDeadlines).
    const fees = (settings.das2 || input.feesReturnYears?.includes(y)) && !corporateTaxRegimeAt(company, `${y}-12-31`) && textInForce(Cgi_240, `${y + 1}-01-01`) ? feesReturnDueOf(`${y + 1}-01-01`, y, secondBusinessDayAfterMayFirst(y + 1)) : null
    if (fees) {
      const date = fees.dueWithResultsReturn
      out.push({
        key: `${y}`,
        ruleId: 'das2',
        legalDate: date,
        periodEnd: `${y}-12-31`,
        label: `Déclaration des honoraires versés en ${y}`,
        condition: das2Condition(y),
        note: NO_ONLINE_EXTENSION_NOTE,
      })
    }
    // CVAE: nothing for the years after its abolition (2030 on).
    const yStart = `${y}-01-01`
    const cvaeDue = cvaeInForce(y) && textInForce(Cgi_1586_octies, yStart) ? { dueOn: isoDate(Cgi_1586_octies.declarationValeurAjoutee({ dateAppreciationIn: date(yStart) }).dateLimite) } : null
    const cvaeThreshold = cvaeInForce(y) ? { thresholdCents: cents(Cgi_1586_ter.assujettissement({ dateAppreciationIn: date(yStart), chiffreAffairesIn: money(0) }).seuil) } : null
    // The books decide when they can (turnover and CVAE of the fiscal years closed in the year), else the settings.
    // The 1330 only goes away under the threshold: above it a single establishment without employees working outside
    // files the CVAE frame of its liasse instead (BOI-CVAE-DECLA-10, § 20), which the setting says.
    const facts = input.cvaeFacts?.[y]
    if ((facts?.declaration === false ? false : settings.cvae) && cvaeDue && cvaeThreshold) {
      const date = cvaeDue.dueOn
      out.push({
        key: `${y}`,
        ruleId: 'cvae',
        legalDate: date,
        periodEnd: `${y}-12-31`,
        label: `Déclaration de valeur ajoutée et des effectifs ${y}`,
        condition: `Chiffre d'affaires supérieur à ${wholeEuros(cvaeThreshold.thresholdCents)} hors taxes.`,
        extendedDate: addIsoDays(date, 15),
        note: !cvaeInForce(y + 1) ? `Dernière déclaration\u00a0: la CVAE est supprimée à partir de ${y + 1}.` : ONLINE_EXTENSION_NOTE,
      })
    }
    const cvaeInstalmentsLaw = cvaeInForce(y) && textInForce(Cgi_1679_septies, yStart) ? Cgi_1679_septies.acomptesCvae({ dateAppreciationIn: date(yStart), cotisationAnneePrecedenteIn: money(0), cotisationDeReferenceIn: money(0) }) : null
    const cvaeSchedule = cvaeInstalmentsLaw
      ? { thresholdCents: cents(cvaeInstalmentsLaw.seuil), firstDueOn: isoDate(cvaeInstalmentsLaw.datePremierAcompte), secondDueOn: isoDate(cvaeInstalmentsLaw.dateSecondAcompte), settlementDueOn: isoDate(cvaeInstalmentsLaw.dateLiquidation) }
      : null
    if ((facts?.instalments ?? settings.cvaeAcomptes) && cvaeSchedule) {
      ;[cvaeSchedule.firstDueOn, cvaeSchedule.secondDueOn].forEach((legalDate, i) =>
        out.push({
          key: `${y}:${i + 1}`,
          ruleId: 'cvae-acompte',
          legalDate,
          periodEnd: `${y}-12-31`,
          postpone: true,
          label: `${ORDINALS[i]} acompte de CVAE ${y}`,
          condition: `Si la CVAE de l'année précédente dépassait ${wholeEuros(cvaeSchedule.thresholdCents)}.`,
        }),
      )
    }
    if ((facts?.liquidation ?? settings.cvaeDue) && cvaeSchedule) {
      // The rate is nil under 500 000 € of turnover (CGI art. 1586 quater, I, a)
      const cvaeZeroRate = textInForce(Cgi_1586_quater, yStart) ? { zeroRateBelowCents: cents(Cgi_1586_quater.tauxCvae({ dateAppreciationIn: date(yStart), chiffreAffairesIn: money(0) }).seuilTauxNul) } : null
      out.push({
        key: `${y}`,
        ruleId: 'cvae-solde',
        legalDate: cvaeSchedule.settlementDueOn,
        periodEnd: `${y}-12-31`,
        label: `Liquidation et solde de la CVAE ${y}`,
        condition: cvaeZeroRate ? `Chiffre d'affaires supérieur à ${wholeEuros(cvaeZeroRate.zeroRateBelowCents)} hors taxes.` : undefined,
        note: cvaeZeroRate ? undefined : `Kledg ne connaît pas le taux de CVAE de ${y} (CGI, art. 1586 quater)\u00a0: vérifiez si la société la doit.`,
      })
    }
    // No CFE deadline for a company that says it owes none (CGI art. 1447, I: bare premises rented out).
    if (!settings.cfe) continue
    // Initial declaration the year an establishment is created (CGI art. 1477, II).
    if (foundationYear !== null && y === foundationYear) {
      const due = cfeDeclarationDays(y)
      out.push({ key: `${y}`, ruleId: 'cfe-1447c', legalDate: due.creationDueOn, label: `Déclaration initiale de CFE de l'année de création ${y}` })
    }
    // A new establishment in another commune later on (premises of lib/premises, CGI art. 1477, II, a)
    for (const event of input.cfeDeclarations ?? []) {
      if (event.form !== 'C' || event.kind !== 'new-establishment' || event.year !== y) continue
      out.push({ key: event.key, ruleId: 'cfe-1447c', legalDate: event.dueOn, label: `Déclaration initiale de CFE du nouvel établissement${event.establishment ? ` de ${event.establishment}` : ''}`, note: event.reason })
    }
    // No CFE the year of creation (CGI art. 1478, II); no acompte without a CFE the year before.
    if (foundationYear !== null && y <= foundationYear) continue
    // The 1447-M of the changes of y - 1: the premises taken or left within a commune (lib/premises), or the setting for the
    // changes the premises do not show (activity, exemption)
    const changes = (input.cfeDeclarations ?? []).filter((event) => event.form === 'M' && event.year === y - 1)
    if (changes.length > 0 || settings.cfeChanges) {
      out.push({
        key: `${y}`,
        ruleId: 'cfe-1447m',
        legalDate: cfeChangesDueOn(y),
        periodEnd: `${y - 1}-12-31`,
        label: `Déclaration des changements de CFE survenus en ${y - 1}`,
        condition: changes.length > 0 ? undefined : 'Seulement si un élément de la CFE a changé (surface des locaux, activité, exonération).',
        note: changes.length > 0 ? changes.map((event) => event.reason).join(' ') : undefined,
      })
    }
    const acompte = cfeAcompteDue(y, settings, foundationYear, input.cfeAmounts, input.cfeInstalmentNotDueYears)
    // 15 June (CGI art. 1679 quinquies, @kledg/law `Cgi_1679_quinquies.acompteCfe`); no day before the first version it holds
    const instalmentDay = cfeInstalmentDayOf(y)
    if (acompte.due && instalmentDay !== null) {
      out.push({
        key: `${y}`,
        ruleId: 'cfe-acompte',
        legalDate: instalmentDay,
        periodEnd: `${y}-12-31`,
        postpone: true,
        label: `Acompte de CFE ${y}`,
        condition: acompte.known ? undefined : `Si la CFE de l'année précédente atteignait ${cfeTerms(y).threshold}.`,
        note: acompte.known ? `La CFE de ${y - 1} atteignait ${cfeTerms(y).threshold}\u00a0: acompte de ${cfeTerms(y).percent}\u00a0% de son montant.` : undefined,
      })
    }
    // 15 December (lib/local-taxes/law-missing.ts, cfePaymentDeadlines: BOI-IF-CFE-40-10 § 110; the law gives only the
    // payable day, 1 December), moved to the next working day (CGI ann. IV art. 199-0)
    const payment = cfePaymentDeadlines({ year: y })
    if (!payment) continue
    out.push({
      key: `${y}`,
      ruleId: 'cfe',
      legalDate: payment.balance.legalDate,
      periodEnd: `${y}-12-31`,
      postpone: true,
      label: acompte.due ? `Solde de la CFE ${y}` : `Paiement de la CFE ${y}`,
    })
  }
  return out
}

// ------------------------------------------------------------ legal

/**
 * Last day to approve the accounts of the exercice closed on `endDate`:
 * six months after the closing (C. com. L223-26 SARL, L223-31 EURL,
 * L225-100 SA, L227-9 SASU, L221-7 SNC), from @kledg/law
 * (`approvalDeadlineLaw`, lib/approval/approval-deadline). `deadline` is null for an SAS with several
 * associés (L227-9: the statuts set it). Null when Kledg holds no version
 * of the article on the closing day. Shared with the approval pack.
 */
export function approvalDeadlineOf(endDate: string, form: ApprovalDeadlineForm): { deadline: string | null; extendableByCourt: boolean } | null {
  const law = approvalDeadlineLaw(form, endDate)
  return law ? { deadline: law.deadline, extendableByCourt: law.extendableByCourt } : null
}

/**
 * Filing of the approved accounts with the greffe (C. com. L232-21 to
 * L232-23, `Ccom_l232_23.depotSelonLaForme`): whether it is due and its last
 * day, one month after the approval, two months online, counted day to day
 * (an approval on 30 June gives 30 July or 30 August). Null when Kledg
 * holds no version of the article on the approval day.
 */
export function filingDeadlineOf(approvalDay: string, form: ApprovalDeadlineForm, online: boolean, partnersAllLimitedCompanies = false, listed = false): { required: boolean; deadline: string; managementReportFiled: boolean; sources: TextSource[] } | null {
  const asOf = date(approvalDay)
  const r = Ccom_l232_23.depotSelonLaForme({
    dateAppreciationIn: asOf,
    formeIn: APPROVAL_FORME[form](),
    associesTousAResponsabiliteLimiteeIn: partnersAllLimitedCompanies,
    depotElectroniqueIn: online,
    titresAdmisAuxNegociationsIn: listed,
    soumiseAuxInformationsDeDurabiliteIn: false,
  })
  if (!r.applicable || r.article.tag === 'AucunArticle') return null
  const [label, module] = FILING_ARTICLE[r.article.tag]
  const source = textSource(label, module, approvalDay)
  if (!source) return null
  return { required: r.depotObligatoire, deadline: isoDate(r.dateLimite), managementReportFiled: r.rapportDeGestionDepose, sources: [source] }
}

/** The citation of each filing article `Ccom_l232_23.depotSelonLaForme` names. */
const FILING_ARTICLE: Record<Exclude<Ccom_l232_23.ArticleDuDepot['tag'], 'AucunArticle'>, readonly [string, Parameters<typeof textSource>[1]]> = {
  ArticleL232_21: ['Code de commerce, art. L232-21', Ccom_l232_21],
  ArticleL232_22: ['Code de commerce, art. L232-22', Ccom_l232_22],
  ArticleL232_23: ['Code de commerce, art. L232-23', Ccom_l232_23],
}

function legalDeadlines(input: DeadlineInput, spans: FiscalYearSpan[]): Candidate[] {
  const { company, settings } = input
  const form = approvalDeadlineFormOf(company.legalType)
  if (form === null) return []
  const partnership = form === 'SNC'
  const out: Candidate[] = []
  for (const fy of spans) {
    // Before the first version @kledg/law holds of the article (closings before mid-2012): no deadline shown
    const law = approvalDeadlineOf(fy.endDate, form)
    if (law === null) continue
    // L227-9 leaves the deadline of a multi-partner SAS to its statuts: six months is their usual term, shown as indicative
    const statutory = law.deadline === null
    const approval = law.deadline ?? addMonthsEom(fy.endDate, 6)
    const recorded = fy.projected ? undefined : input.approvals?.[fy.id]
    const approvedOn = recorded?.approvedOn ?? null
    out.push({
      key: fy.endDate,
      ruleId: 'approbation',
      legalDate: approval,
      label: `Approbation des comptes de ${exerciceLabel(fy)}`,
      estimated: statutory && !approvedOn,
      note: approvedOn
        ? `Comptes approuvés le ${formatIsoDateFr(approvedOn)}.`
        : partnership
          ? 'Société de personnes\u00a0: six mois après la clôture (C. com. art. L221-7 et L222-2).'
          : statutory
          ? 'Dans une SAS, le délai est celui des statuts, six mois le plus souvent.'
          : company.legalType === 'SASU'
            ? "Si l'associé unique, personne physique, est le président, le dépôt au greffe des comptes signés dans ce délai vaut approbation."
            : company.legalType === 'EURL'
              ? "Si l'associé unique est le seul gérant, le dépôt au greffe des comptes signés dans ce délai vaut approbation."
              : undefined,
      projected: fy.projected,
    })
    const online = recorded?.filedOnline ?? settings.accountsFiledOnline
    const filing = filingDeadlineOf(approvedOn ?? approval, form, online, settings.partnersAllLimitedCompanies)
    // L232-21: an SNC or SCS files only when all its partners with unlimited liability are SARL or sociétés par actions
    if (filing === null || !filing.required) continue
    const filedOn = recorded?.filedOn ?? null
    out.push({
      key: fy.endDate,
      ruleId: 'depot-comptes',
      legalDate: filing.deadline,
      label: `Dépôt des comptes de ${exerciceLabel(fy)} au greffe`,
      note: filedOn
        ? `Comptes déposés le ${formatIsoDateFr(filedOn)}.`
        : approvedOn
          ? online
            ? `Deux mois après l'approbation du ${formatIsoDateFr(approvedOn)}, pour un dépôt en ligne.`
            : `Un mois après l'approbation du ${formatIsoDateFr(approvedOn)} (deux mois en cas de dépôt en ligne).`
          : online
            ? "Deux mois après l'approbation pour un dépôt en ligne, comptés ici depuis la date limite d'approbation."
            : "Un mois après l'approbation (deux mois en cas de dépôt en ligne), compté ici depuis la date limite d'approbation.",
      projected: fy.projected,
    })
    if (approvedOn && recorded?.equityBelowHalfCapital && recorded.equityDecisionBy) {
      out.push({
        key: fy.endDate,
        ruleId: 'capitaux-propres-decision',
        legalDate: recorded.equityDecisionBy,
        label: `Décision sur la dissolution anticipée (capitaux propres de ${exerciceLabel(fy)})`,
        note: `Les comptes approuvés le ${formatIsoDateFr(approvedOn)} font apparaître des capitaux propres inférieurs à la moitié du capital social.`,
        projected: false,
      })
    }
    if (approvedOn && recorded?.equityBelowHalfCapital && recorded.equityRestoreBy) {
      out.push({
        key: fy.endDate,
        ruleId: 'capitaux-propres-reconstitution',
        legalDate: recorded.equityRestoreBy,
        label: `Reconstitution des capitaux propres (pertes de ${exerciceLabel(fy)})`,
        condition: 'Sauf dissolution décidée par les associés.',
        note:
          recorded.equityRestoreAssumed === false
            ? "Clôture du deuxième exercice suivant celui de l'approbation."
            : "Clôture du deuxième exercice suivant l'approbation, pour des exercices de douze mois.",
        projected: false,
      })
      // Al. 4 of L223-42 and L225-248 (approvals from 2023-03-11): the capital comes down to the threshold two exercices later
      if (recorded.capitalReductionBy) {
        out.push({
          key: fy.endDate,
          ruleId: 'capitaux-propres-reduction',
          legalDate: recorded.capitalReductionBy,
          label: `Réduction du capital au seuil légal (pertes de ${exerciceLabel(fy)})`,
          condition:
            "Si les capitaux propres ne sont pas reconstitués à l'échéance précédente et si le capital social dépasse 1\u00a0% du total du bilan de la dernière clôture (ou le capital minimal d'une SA).",
          note: 'Clôture du deuxième exercice suivant l’échéance de reconstitution des capitaux propres.',
          projected: false,
        })
      }
    }
  }
  return out
}

// ------------------------------------------------------------ training and payroll tax

/** The BPF of each fiscal year of a training organisation, the year after its closing (lib/training-report/deadline.ts). */
function trainingDeadlines(input: DeadlineInput, spans: FiscalYearSpan[]): Candidate[] {
  if (!input.trainingOrganisation) return []
  return spans.flatMap((fy) => {
    // No deadline before the first version of R6352-23 @kledg/law holds
    const deadline = bpfDeadlineOf(fy.endDate)
    if (deadline === null) return []
    const { date, before, extendedDate } = deadline
    const beforeText = `Avant le ${new Date(`${before}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' })} (Code du travail, art. R6352-23)`
    return {
      key: fy.endDate,
      ruleId: 'bpf' as const,
      legalDate: date,
      label: `Bilan pédagogique et financier de ${exerciceLabel(fy)}`,
      extendedDate: extendedDate ?? undefined,
      note: extendedDate
        ? `${beforeText}\u00a0; campagne prolongée jusqu'au ${formatIsoDateFr(extendedDate)}.`
        : `${beforeText}\u00a0; le ministère annonce chaque année une éventuelle prolongation.`,
      projected: fy.projected,
    }
  })
}

/** Relevés 2501 and declaration 2502 of the years whose taxe sur les salaires is due and not nil (lib/payroll-tax/rules.ts). */
function payrollTaxDeadlines(input: DeadlineInput): Candidate[] {
  const out: Candidate[] = []
  for (const [yearText, tax] of Object.entries(input.payrollTax ?? {})) {
    const year = Number(yearText)
    // Nothing to file when the tax of the year does not exceed the franchise or the abattement (CGI ann. III art. 369, 5).
    if (nothingToFile({ year, liable: tax.liable, known: tax.known ?? false, annualTaxCents: tax.annualTaxCents ?? null, association: tax.association ?? false })) continue
    for (const r of releveDates(year, tax.frequency, tax.event)) {
      const quarter = r.period.includes('T')
      out.push({
        key: r.key,
        ruleId: 'ts-releve',
        legalDate: r.date,
        label: quarter ? `Taxe sur les salaires du ${QUARTERS[Number(r.period.slice(-1)) - 1]} trimestre ${year}` : `Taxe sur les salaires de ${MONTHS[monthOf(`${r.period}-01`) - 1]} ${year}`,
      })
    }
    // After a transfer, an end of business or a death in the year: sixty days or six months, 15 January at the latest, without the admitted extension (CGI ann. III art. 369, 4).
    const declaration = annualDeclarationDate(year, tax.event)
    // The day of the return without an event in the year (369, 3): the latest day after one too.
    const latest = formatIsoDateFr(declaration.early ? annualDeclarationDate(year).date : declaration.date)
    out.push({
      key: `${year}`,
      ruleId: 'ts-2502',
      legalDate: declaration.date,
      extendedDate: declaration.extendedDate ?? undefined,
      label: `Déclaration annuelle et solde de la taxe sur les salaires ${year}`,
      note: declaration.early
        ? tax.event?.kind === 'death'
          ? `Dans les six mois du décès de l’employeur, au plus tard le ${latest} (CGI, annexe III, art. 369, 4, c).`
          : `Dans les soixante jours de la cession ou de la cessation d’activité, au plus tard le ${latest} (CGI, annexe III, art. 369, 4, b).`
        : declaration.extendedDate
          ? `Dépôt admis jusqu’au ${formatIsoDateFr(declaration.extendedDate)} (BOI-TPS-TS-40 §280).`
          : undefined,
    })
  }
  return out
}

// ------------------------------------------------------------ dividends

/**
 * The dividend deadlines (lib/dividends): the payment of each distribution
 * within nine months of the closing (Ccom_l232_13.miseEnPaiementDividendes), the 2777-SD
 * of each month with a withholding and the IFU of each year with payments
 * (their days from lib/dividends/law-missing.ts until @kledg/law gives
 * them). Kept as written, not postponed.
 */
function dividendDeadlines(input: DeadlineInput): Candidate[] {
  const dividends = input.dividends
  if (!dividends) return []
  const out: Candidate[] = []
  for (const d of dividends.distributions) {
    const law = paymentDeadlineOf(d.closing)
    if (law === null) continue
    const left = d.totalCents - d.paidCents
    out.push({
      key: d.id,
      ruleId: 'dividendes-paiement',
      legalDate: law.deadline,
      label: `Paiement des dividendes votés le ${formatIsoDateFr(d.decidedOn)} (${formatCentsFr(d.totalCents)})`,
      note:
        left <= 0
          ? 'Dividendes entièrement payés.'
          : `Reste à payer\u00a0: ${formatCentsFr(left)}, au plus tard neuf mois après la clôture du ${formatIsoDateFr(d.closing)} (sauf prolongation par décision de justice).`,
    })
  }
  for (const f of dividends.forms2777) {
    const [y, m] = f.month.split('-').map(Number)
    const due = form2777DueDateOf(f.month)
    if (!due) continue
    out.push({
      key: f.month,
      ruleId: 'dividendes-2777',
      legalDate: due.dueDate,
      label: `Déclaration 2777 et paiement des prélèvements sur les dividendes de ${MONTHS[m - 1]} ${y}`,
      note: `Montant à verser\u00a0: ${formatCentsFr(f.totalCents)}.`,
    })
  }
  for (const year of dividends.ifuYears) {
    const due = ifuDueDateOf(year)
    if (!due) continue
    out.push({
      key: String(year),
      ruleId: 'dividendes-ifu',
      legalDate: due.dueDate,
      label: `IFU (2561) des dividendes payés en ${year} et copie aux bénéficiaires`,
    })
  }
  return out
}

// ------------------------------------------------------------ withholding of non-residents

const QUARTER_NAMES = ['premier', 'deuxième', 'troisième', 'quatrième']

/**
 * The 2494-SD of each calendar quarter with withholdings at source booked
 * on payments to non-residents (CGI art. 182 B, 182 A bis): the due date and
 * the threshold from Cgi_1671_a.versement of @kledg/law (CGI art.
 * 1671 A: the 15th of the month after the quarter; nothing when the month's
 * withholding for a beneficiary does not exceed 8 €). A month on a day the
 * law holds no rule for gives no deadline. Kept as written, like the 2777.
 */
function nonResidentWithholdingDeadlines(input: DeadlineInput): Candidate[] {
  const months = new Map<string, { day: string; cents: number }>()
  for (const w of input.nonResidentWithholdings ?? []) {
    const key = `${w.beneficiaryId}:${w.day.slice(0, 7)}`
    const month = months.get(key) ?? { day: w.day, cents: 0 }
    months.set(key, { day: w.day > month.day ? w.day : month.day, cents: month.cents + w.cents })
  }
  const quarters = new Map<string, { dueDate: string; quarter: number; year: number; cents: number }>()
  for (const month of months.values()) {
    if (!textInForce(Cgi_1671_a, month.day)) continue
    const law = Cgi_1671_a.versement({ dateAppreciationIn: date(month.day), retenuesDuMoisIn: money(month.cents, 'monthWithholdingCents'), retenueDeLArticle182BIn: false })
    if (!law.applicable || !law.operee || month.cents <= 0) continue
    const year = Number(month.day.slice(0, 4))
    const quarter = Math.floor((Number(month.day.slice(5, 7)) - 1) / 3) + 1
    const key = `${year}-T${quarter}`
    const entry = quarters.get(key) ?? { dueDate: isoDate(law.dateLimite), quarter, year, cents: 0 }
    entry.cents += month.cents
    quarters.set(key, entry)
  }
  return [...quarters].map(([key, q]) => ({
    key,
    ruleId: 'retenue-2494' as const,
    legalDate: q.dueDate,
    label: `Déclaration 2494-SD et paiement des retenues à la source sur les sommes versées à des non-résidents, ${QUARTER_NAMES[q.quarter - 1]} trimestre ${q.year}`,
    note: `Montant à verser\u00a0: ${formatCentsFr(q.cents)}.`,
  }))
}

// ------------------------------------------------------------ e-invoicing

/**
 * The e-invoicing deadlines (lib/e-invoicing): the day the company must be
 * able to receive e-invoices and the day it issues them (décret n°
 * 2022-1299, art. 3), then, from that day, the transmission of each
 * e-reporting period through its plateforme agréée (CGI ann. II art. 242
 * nonies O and P; periods and due days from Cgian4_41_septies_m.echeanceDeTransmission, Cgian4_41_septies_p.echeanceDeTransmission of
 * @kledg/law, CGI ann. IV art. 41 septies M and P, through
 * lib/e-invoicing). Kept as written, not postponed.
 */
function eInvoicingDeadlines(input: DeadlineInput): Candidate[] {
  const e = input.eInvoicing
  if (!e) return []
  const out: Candidate[] = [
    { key: 'reception', ruleId: 'facturation-reception', legalDate: e.receptionFrom, label: 'Réception des factures électroniques par une plateforme agréée' },
    { key: 'emission', ruleId: 'facturation-emission', legalDate: e.issuanceFrom, label: 'Émission des factures électroniques et début de l’e-reporting' },
  ]
  // The texts of the e-reporting in force when the transmissions start (242 nonies O and P, from 2026-07-29)
  if (!eReportingInForce(e.eReportingFrom)) return out
  const from = input.from > e.eReportingFrom ? input.from : e.eReportingFrom
  // Periods ending from the start of the obligation; their transmission day falls in the range (at most a bimester, then a month)
  const kinds: Array<['transactions' | 'payments', boolean]> = [
    ['transactions', e.transactions],
    ['payments', e.payments],
  ]
  for (const [kind, applies] of kinds) {
    if (!applies) continue
    for (const p of periodsBetween(addIsoDays(from, -100), input.to, e.regime, kind)) {
      if (p.start < e.eReportingFrom) continue
      // Simplified regime and franchise: from the 25th of the next month only (41 septies M and P)
      const window = p.opensLater ? `À transmettre entre le ${formatIsoDateFr(p.earliest)} et le ${formatIsoDateFr(p.dueOn)}.` : undefined
      out.push({
        key: `${kind}:${p.start}`,
        ruleId: kind === 'transactions' ? 'facturation-e-reporting' : 'facturation-encaissements',
        legalDate: p.dueOn,
        label: `${kind === 'transactions' ? 'E-reporting des ventes aux particuliers et à l’international' : 'E-reporting des encaissements de prestations'} du ${formatIsoDateFr(p.start)} au ${formatIsoDateFr(p.end)}`,
        ...(window ? { note: window } : {}),
      })
    }
  }
  return out
}

// ------------------------------------------------------------ beneficial owners

/** One deadline per change of the beneficial owners (lib/registers), at the day of Monetaire_et_financier_r561_55.inscriptionModificative of @kledg/law (CMF R561-55); kept as written, none before the versions it holds. */
function beneficialOwnerDeadlines(input: DeadlineInput): Candidate[] {
  return (input.beneficialOwnerChanges ?? []).flatMap((c) => {
    const law = Monetaire_et_financier_r561_55.inscriptionModificative({ dateAppreciationIn: date(c.effectiveOn) })
    return law.applicable ? [{ c, dueDate: isoDate(law.dateLimite) }] : []
  }).map(({ c, dueDate }) => ({
    key: c.effectiveOn,
    ruleId: 'beneficiaires-effectifs' as const,
    legalDate: dueDate,
    label: `Déclaration modificative des bénéficiaires effectifs (changement du ${formatIsoDateFr(c.effectiveOn)})`,
    note: `Bénéficiaires effectifs depuis le ${formatIsoDateFr(c.effectiveOn)}\u00a0: ${c.owners}. Document d'information sur la page Registres légaux.`,
  }))
}

// ------------------------------------------------------------ vigilance

/**
 * One deadline per supplier whose next document of vigilance is due (C.
 * trav. L8222-1, D8222-5; lib/vigilance): at once when one is missing,
 * else when the earliest stops covering six months. Kept as written.
 */
function vigilanceDeadlines(input: DeadlineInput): Candidate[] {
  return (input.vigilance ?? []).map((v) => ({
    key: `${v.tiersId}:${v.dueOn}`,
    ruleId: 'vigilance' as const,
    legalDate: v.dueOn,
    label: `Attestations de vigilance de ${v.name}`,
    note: v.missing.length > 0 ? `À demander : ${v.missing.join(', ')}. Joignez-les sur la page Vigilance fournisseurs.` : 'À renouveler tous les six mois tant que le contrat dure.',
  }))
}

// ------------------------------------------------------------ DSN

/**
 * The DSN mensuelle of each month of pay not declared yet (lib/payroll):
 * Securite_sociale_r133_14.echeanceDsn of @kledg/law gives the 5th (50 employees or more, pay made in
 * the month) or the 15th of the next month (CSS art. R133-14, R243-6), moved
 * past weekends and public holidays. A month stays in the calendar once its
 * DSN is exported: the export is a step, the deadline is settled only when
 * its filing on net-entreprises.fr is recorded (lib/declarations, status
 * filed), so a DSN exported but filed late or never filed shows late.
 */
function dsnDeadlines(input: DeadlineInput): Candidate[] {
  return (input.dsnMonths ?? []).flatMap((m) => {
    const law = Securite_sociale_r133_14.echeanceDsn({ dateAppreciationIn: date(`${m.month}-01`), effectifIn: integer(m.headcount, 'headcount'), paieMemeMoisIn: m.paymentDate === null || m.paymentDate.startsWith(m.month) })
    const dueDate = optional(law.echeanceR243_6)
    const deadline = optional(law.dateLimite)
    if (!law.applicable || !dueDate || !deadline) return []
    const [y, month] = m.month.split('-').map(Number)
    return [
      {
        key: m.month,
        ruleId: 'dsn' as const,
        legalDate: isoDate(dueDate),
        date: isoDate(deadline),
        estimated: !m.computed,
        label: `DSN de ${MONTHS[month - 1]} ${y}`,
        note: m.exportedOn
          ? `DSN exportée le ${formatIsoDateFr(m.exportedOn)}. L’export n’est pas le dépôt : contrôlez-la avec DSN-val, déposez-la sur net-entreprises.fr, puis marquez-la déposée avec la date du dépôt.`
          : m.computed
          ? 'Paie calculée : exportez la DSN sur la page DSN, contrôlez-la avec DSN-val et déposez-la sur net-entreprises.fr, puis marquez-la déposée. Le mois se clôture une fois exportée.'
          : 'Calculez la paie du mois sur la page Paie du mois, puis exportez sa DSN.',
      },
    ]
  })
}

/**
 * Each signalement d'évènement of the DSN recorded, on the day lib/payroll computed with
 * Securite_sociale_r133_14.signalementArret, Arrete_2013_07_02_683422_1.delaiEvenements or Securite_sociale_r133_14.signalementFinContrat, Arrete_2013_07_02_683422_1.delaiEvenements of @kledg/law (already a
 * working day: 5 jours ouvrés, or the monthly DSN deadline). It stays in the calendar once exported: the export is
 * a step, the deadline is settled only when its filing on net-entreprises.fr is recorded (lib/declarations,
 * status filed), so a signalement exported but filed late or never filed shows late.
 */
function dsnEventDeadlines(input: DeadlineInput): Candidate[] {
  return (input.dsnEvents ?? []).map((e) => ({
    key: e.key,
    ruleId: 'dsn-signalement' as const,
    legalDate: e.deadline,
    date: e.deadline,
    label: e.label,
    note: e.exportedOn
      ? `Signalement exporté le ${formatIsoDateFr(e.exportedOn)}. L’export n’est pas le dépôt : contrôlez-le avec DSN-val, déposez-le sur net-entreprises.fr, puis marquez-le déposé avec la date du dépôt.`
      : e.shortDeadline
        ? 'Cinq jours ouvrés : exportez le signalement sur la page DSN, contrôlez-le avec DSN-val, déposez-le sur net-entreprises.fr, puis marquez-le déposé.'
        : 'Avec la DSN mensuelle du mois : exportez le signalement sur la page DSN au plus tard avec elle, déposez-le sur net-entreprises.fr, puis marquez-le déposé.',
  }))
}

// ------------------------------------------------------------ period closing

/**
 * One deadline per month of an open fiscal year not closed yet (lib/accounting/period-lock):
 * the closing procedure "est mise en œuvre au plus tard avant l'expiration de
 * la période suivante" (PCG art. 1031-4, Pcg_1031_4.delaiDeCloture of
 * @kledg/law), so by the last day of the next month. The last month of the
 * year closes with the year (lib/accounting/fiscal-year-closure): it has the
 * approval of the accounts instead. Kept as written.
 */
function periodClosingDeadlines(input: DeadlineInput): Candidate[] {
  const out: Candidate[] = []
  const auto = input.settings.periodAutoLock
  const note =
    auto === 'monthly'
      ? `Kledg clôture chaque mois automatiquement ${input.settings.periodAutoLockDelayDays} jours après sa fin, s'il ne reste aucune écriture en brouillon dans la période.`
      : auto === 'after_vat_filing'
        ? 'Kledg clôture la période quand vous enregistrez le dépôt de la déclaration de TVA qui la couvre.'
        : 'Clôturez la période sur la page Exercices, une fois ses écritures validées ; la clôture automatique se règle avec les échéances.'
  for (const fy of input.periodLocks ?? []) {
    let first = fy.lockedThrough ? addIsoDays(fy.lockedThrough, 1) : fy.startDate
    if (first < fy.startDate) first = fy.startDate
    for (let guard = 0; guard < 36; guard++) {
      const monthEnd = addIsoDays(addIsoMonthsStart(first, 1), -1)
      // The last month of the year closes with the year
      if (monthEnd >= fy.endDate) break
      const nextEnd = addIsoDays(addIsoMonthsStart(monthEnd, 2), -1)
      const nextPeriodEnd = nextEnd < fy.endDate ? nextEnd : fy.endDate
      const [y, m] = monthEnd.split('-').map(Number)
      out.push({
        key: `${fy.fiscalYearId}:${monthEnd.slice(0, 7)}`,
        ruleId: 'cloture-periode',
        legalDate: isoDate(Pcg_1031_4.delaiDeCloture({ finDeLaPeriodeSuivanteIn: date(nextPeriodEnd), dateDeClotureEffectiveIn: date(nextPeriodEnd) }).dernierJourPourCloturer),
        label: `Clôture de la période de ${MONTHS[m - 1]} ${y}`,
        note,
      })
      first = addIsoDays(monthEnd, 1)
    }
  }
  return out
}

/** First day of the month `months` after the month of `day`. */
function addIsoMonthsStart(day: string, months: number): string {
  const [y, m] = day.split('-').map(Number)
  const index = y * 12 + (m - 1) + months
  return isoOf(Math.floor(index / 12), (index % 12) + 1, 1)
}

// ------------------------------------------------------------ changes of the company

/** One deadline per change of the company (lib/company-changes): its filing on the guichet unique (filingDeadlineOf of lib/company-changes: Ccom_r123_66 and Ccom_r123_105 of @kledg/law, C. com. R123-66, R123-105), kept as written. */
function companyChangeDeadlines(input: DeadlineInput): Candidate[] {
  return (input.companyChanges ?? []).flatMap((c) => {
    // A change of the statuts (any kind but the président): its day does not depend on the kind
    const dueDate = changeFilingDeadlineOf({ decidedOn: c.decidedOn, kind: 'seat' })
    return dueDate !== null ? [{ c, dueDate }] : []
  }).map(({ c, dueDate }) => ({
    key: c.id,
    ruleId: 'modification-societe' as const,
    legalDate: dueDate,
    label: `Dépôt de la modification au guichet unique (${c.title.toLowerCase()}, décision du ${formatIsoDateFr(c.decidedOn)})`,
    note: 'Annonce légale à publier avant le dépôt ; décision, annonce et liste des pièces sur la page Modifications de la société.',
  }))
}

/** One deadline per cash capital not fully paid up (lib/company-changes): the end of the five years to pay it up. */
function unpaidCapitalDeadlines(input: DeadlineInput): Candidate[] {
  return (input.unpaidCapital ?? [])
    .filter((c) => c.unpaidCents > 0)
    .flatMap((c) => {
      // The five years of payUpLaw of lib/company-changes (Ccom_l225_3, Ccom_l225_144 by Ccom_l227_1); the nominal does not move the day
      const law = payUpLaw({ origin: c.origin, subscribedOn: c.startsOn, startsOn: c.startsOn, nominalCents: c.unpaidCents })
      return law ? [{ c, deadline: law.deadline }] : []
    })
    .map(({ c, deadline }) => ({
      key: c.id,
      ruleId: 'liberation-capital' as const,
      legalDate: deadline,
      label: `Libération du capital ${c.origin === 'incorporation' ? 'souscrit à la constitution' : `de l'augmentation du ${formatIsoDateFr(c.startsOn)}`}`,
      note: `${formatCentsFr(c.unpaidCents)} restent à libérer, sur appel du président. Page Modifications de la société.`,
    }))
}

// ------------------------------------------------------------ déclaration d'existence, article 117, IR-PME

/** The déclaration d'existence of the VAT, by the day Cgi_286.declarationDExistence (CGI art. 286, I, 1°) gives from the first taxable operation; none for a company outside the VAT, nor before the first version @kledg/law holds. */
function vatExistenceDeadlines(input: DeadlineInput): Candidate[] {
  const facts = input.vatExistence
  if (!facts || input.company.isVatExempt) return []
  if (textInForce(Cgi_286, facts.startedOn) === null) return []
  const deadline = lawIso(Cgi_286.declarationDExistence({ dateAppreciationIn: lawDate(facts.startedOn), commencementDesOperationsIn: lawDate(facts.startedOn) }).dateLimite)
  return [
    {
      key: facts.startedOn,
      ruleId: 'tva-existence' as const,
      legalDate: deadline,
      postpone: true,
      label: `Déclaration d'existence à la TVA (opérations commencées le ${formatIsoDateFr(facts.startedOn)})`,
      note: facts.vatNumberRecorded
        ? 'Numéro de TVA enregistré dans la fiche de la société : la déclaration a été faite.'
        : "Faite par la formalité de création au guichet unique, qui donne le numéro de TVA. Enregistrez-le dans la fiche de la société quand vous l'avez.",
    },
  ]
}

/** One deadline per request of CGI art. 117 not answered yet: the day Cgi_117.excedentDeDistribution gives from its receipt. */
function distributionInquiryDeadlines(input: DeadlineInput): Candidate[] {
  return (input.distributionInquiries ?? []).flatMap((r) => {
    if (textInForce(Cgi_117, r.receivedOn) === null) return []
    const received = lawDate(r.receivedOn)
    const law = Cgi_117.excedentDeDistribution({ dateAppreciationIn: received, receptionDeLInvitationIn: received, dateDeReponseIn: received, refusIn: false, sommesNonDesigneesIn: lawMoney(0), declareesSpontanementIn: false })
    return [
      {
        key: r.id,
        ruleId: 'reponse-117' as const,
        legalDate: lawIso(law.dateLimite),
        label: `Réponse à la demande de désignation des bénéficiaires (CGI, art. 117)${r.reference ? `, ${r.reference}` : ''}, reçue le ${formatIsoDateFr(r.receivedOn)}`,
        note: 'Projet de réponse sur la page Contrôle fiscal. Kledg n’envoie rien.',
      },
    ]
  })
}

/** One deadline per cash subscription of a natural person: the état individuel IR-PME, by the day Kledg proposes (smeStatementProposedDay: no text sets one, deliveryDaySetByLaw of smeSubscriptionConditions). */
function smeStatementDeadlines(input: DeadlineInput): Candidate[] {
  return (input.smeStatements ?? []).map((s) => ({
    key: s.id,
    ruleId: 'etat-ir-pme' as const,
    legalDate: smeStatementProposedDay(s.paidOn),
    estimated: true,
    label: `État individuel IR-PME de ${s.subscriber} (souscription du ${formatIsoDateFr(s.paidOn)})`,
    note: 'Date proposée par Kledg : les textes n’en fixent pas. État à préparer sur la page Registres légaux, registre des mouvements de titres.',
  }))
}

// ------------------------------------------------------------ real-estate taxes

/** The deadlines of the real-estate taxes, as lib/premises dated them with @kledg/law. */
function realEstateDeadlines(input: DeadlineInput): Candidate[] {
  return (input.realEstate ?? []).map((d) => ({ key: d.key, ruleId: d.ruleId, legalDate: d.legalDate, label: d.label, postpone: d.postpone, estimated: d.estimated, condition: d.condition, note: d.note }))
}

function otherTaxDeadlines(input: DeadlineInput): Candidate[] {
  return (input.otherTaxes ?? []).map((d) => ({ key: d.key, ruleId: d.ruleId, legalDate: d.legalDate, label: d.label, postpone: d.postpone, estimated: d.estimated, condition: d.condition, note: d.note }))
}

// ------------------------------------------------------------ registration duties, VAT cessation

/** The registrations of the events of the company, as lib/registration-duties dated them with @kledg/law; kept as written. */
function registrationDeadlines(input: DeadlineInput): Candidate[] {
  return (input.registrations ?? []).map((d) => ({ key: d.key, ruleId: d.ruleId, legalDate: d.legalDate, label: d.label, form: d.form, note: d.note }))
}

/** The returns of equity gains and of the international obligations, as their modules dated them with @kledg/law; kept as written. */
function lawDatedDeadlines(input: DeadlineInput): Candidate[] {
  return (input.lawDated ?? []).map((d) => ({ key: d.key, ruleId: d.ruleId, legalDate: d.legalDate, label: d.label, form: d.form, note: d.note, estimated: 'estimated' in d ? d.estimated : undefined }))
}

/** The VAT regime is unknown: the earliest day (réel normal) is shown, with the delay of the simplified regime. */
function unknownRegimeCondition(ceasedOn: string): string | undefined {
  const simplified = vatCessationOf({ ceasedOn, simplifiedRegime: true })
  return simplified.status === 'computed' ? `Régime de TVA non renseigné : au régime simplifié, le délai est de ${simplified.returnDays} jours (au plus tard le ${formatIsoDateFr(simplified.returnDeadline)}).` : undefined
}

/**
 * The last VAT return after the cessation of the activity (Cgi_287.declarationDeCessation, Cgi_286.declarationDExistence of
 * @kledg/law, CGI art. 287, 4: thirty days, sixty at the simplified regime),
 * from the day recorded on the company, else the day of its liquidation;
 * none for a company that files no VAT return that day. Kept as written.
 */
function vatCessationDeadlines(input: DeadlineInput): Candidate[] {
  const recorded = input.company.vatActivityEndedOn ?? input.company.liquidationStartedOn ?? null
  // No cessation recorded: the last transfer of a universality, if it covers the whole activity (CGI art. 257 bis and 287, 4)
  const transfer = recorded ? null : (input.businessTransfers?.[0] ?? null)
  const ceasedOn = recorded ?? transfer?.day ?? null
  if (!ceasedOn) return []
  const regime = vatRegimeAt(input.company, ceasedOn)
  if (regime === 'none') return []
  const view = vatCessationOf({ ceasedOn, simplifiedRegime: regime === 'simplified' })
  if (view.status !== 'computed') return []
  return [
    {
      key: ceasedOn,
      ruleId: 'tva-cessation' as const,
      legalDate: view.returnDeadline,
      label: `Dernière déclaration de TVA après la cessation du ${formatIsoDateFr(ceasedOn)}`,
      note: `${view.message}${transfer ? ` ${transferNote(transfer, ceasedOn)}` : input.company.vatActivityEndedOn ? '' : ' Date de l’entrée en liquidation, à défaut de date de cessation de l’activité sur la page Informations.'} Kledg ne dépose rien.`,
      ...(regime === null ? { estimated: true, condition: unknownRegimeCondition(ceasedOn) } : {}),
      ...(transfer
        ? { estimated: true, condition: `Si la transmission d’universalité enregistrée avec une cession d’immobilisation le ${formatIsoDateFr(ceasedOn)} porte sur toute l’activité de la société ; renseignez sinon la date de cessation sur la page Informations.` }
        : {}),
    },
  ]
}

/**
 * What a transfer of a universality dispenses at the cessation (CGI ann. II art. 207, III, 4), from
 * Cibs_l211_108.transmissionActivite, Cgi_257_bis.transmissionUniversalite as the loader read it; otherwise the goods
 * whose VAT was deducted and that are still held are a deemed supply taxed on their purchase value
 * (`Ordonnance_2025_1247_49.taxeDetentionALaCessation`: CGI art. 257, II, 1, 4° and 266 until 2026, CIBS art. L211-45,
 * 2° and L213-59 from 2027). The loader knows neither the goods nor their value: the law is asked whether the deemed
 * supply holds on the day, and under which code.
 */
function transferNote(transfer: { beneficiaryContinues: boolean }, ceasedOn: string): string {
  const intro = 'Date de la transmission d’universalité, à défaut de date de cessation sur la page Informations'
  if (transfer.beneficiaryContinues) return `${intro} : l’acquéreur continue la société, ni la TVA déduite sur les immobilisations ni celle des stocks transmis ne se régularisent (CGI, annexe II, art. 207, III, 4).`
  const held = Ordonnance_2025_1247_49.taxeDetentionALaCessation({ dateAppreciationIn: date(ceasedOn), taxeDeduiteIn: money(1), prixDAchatIn: present(money(0)), valeurBiensSimilairesIn: absent, prixDeRevientIn: money(0), valeurElementsNonDeductiblesIn: money(0), tauxIn: percentRate(20) })
  const fixedAssets = `${intro} : elle n’est pas dispensée de TVA, régularisez la TVA déduite sur les immobilisations (CGI, annexe II, art. 207)`
  if (held.code.tag === 'AucunCode' || !held.livraisonAssimilee) return `${fixedAssets} ; Kledg ne connaît pas la règle des stocks détenus à cette date.`
  const cited = held.code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? 'CIBS, art. L211-45, 2° et L213-59' : 'CGI, art. 257, II, 1, 4° et 266'
  return `${fixedAssets}. Les stocks et autres biens encore détenus dont la TVA a été déduite constituent une livraison à soi-même, taxée sur leur prix d’achat (${cited}) : enregistrez-les dans les régularisations sur stocks de la page Déclarations de TVA.`
}

// ------------------------------------------------------------ trade with other member states

/** One deadline per kind and month of état récapitulatif (CGI art. 289 B), on the day @kledg/law gives (already a working day). */
function euStatementDeadlines(input: DeadlineInput): Candidate[] {
  return (input.euStatements ?? []).map((s) => {
    const month = new Date(`${s.month}-01T00:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    const customers = `${s.customers} client${s.customers > 1 ? 's' : ''}`
    return s.statement === 'goods'
      ? { key: s.month, ruleId: 'tva-etat-biens' as const, legalDate: s.dueDate, date: s.dueDate, label: `État récapitulatif des livraisons intracommunautaires de ${month} (${customers})`, note: 'Liste par client sur la page Déclarations de TVA. Dépôt sur le service en ligne de la douane ; Kledg ne dépose rien.' }
      : { key: s.month, ruleId: 'tva-des' as const, legalDate: s.dueDate, date: s.dueDate, label: `Déclaration européenne de services de ${month} (${customers})`, note: 'Liste par client sur la page Déclarations de TVA. Dépôt sur le service en ligne de la douane ; Kledg ne dépose rien.' }
  })
}

/** One deadline per calendar year whose purchases bear the VAT of another member state: the refund claim (CGI art. 289 D; CGI ann. II art. 242-0 R and U). */
function euVatRefundDeadlines(input: DeadlineInput): Candidate[] {
  return (input.foreignVatByYear ?? []).flatMap(({ year, vatCents }) => {
    const asOf = `${year}-12-31`
    if (!textInForce(Cgi_289_d, asOf) || !textInForce(Cgian2_242_0_r, asOf) || !textInForce(Cgian2_242_0_u, asOf)) return []
    if (!Cgi_289_d.demande({ dateAppreciationIn: date(asOf), etabliEnFranceIn: true }).peutDemander) return []
    const claim = Cgian2_242_0_r.demande({ dateAppreciationIn: date(asOf), baseDImpositionIn: money(0), carburantIn: false })
    const minimum = Cgian2_242_0_u.montant({ dateAppreciationIn: date(asOf), taxeIn: money(vatCents, 'vatCents') })
    const law = { lastDay: isoDate(claim.dateLimite), minimumReached: minimum.atteint, minimumCents: cents(minimum.seuil) }
    return [
      {
        key: `${year}`,
        ruleId: 'tva-remboursement-ue' as const,
        legalDate: law.lastDay,
        label: `Demande de remboursement de la TVA payée dans d'autres États membres en ${year}`,
        condition: law.minimumReached ? undefined : `Si la TVA à demander atteint ${formatCentsFr(law.minimumCents)} pour l'année (les factures d'achat en portent ${formatCentsFr(vatCents)}).`,
        note: `Factures d'achat portant la TVA d'un autre État membre : ${formatCentsFr(vatCents)} en ${year}. Demande sur le portail de l'espace professionnel d'impots.gouv.fr, par État de remboursement.`,
      },
    ]
  })
}

/** One deadline per quarter of the one-stop shop (CGI art. 298 sexdecies G; CGI ann. IV art. 41 nonies): the return, due on the day of `ossQuarterOf` (oss-return.ts), and its payment, by the day Ordonnance_2025_1247_49.paiementGuichetUnique gives. */
function ossDeadlines(input: DeadlineInput): Candidate[] {
  return (input.ossQuarters ?? []).flatMap(({ quarter, vatCents }) => {
    const q = ossQuarterOf(quarter)
    if (!q) return []
    const ordinal = q.quarter === 1 ? '1er' : `${q.quarter}e`
    return [
      {
        key: quarter,
        ruleId: 'tva-oss' as const,
        legalDate: q.dueDate,
        date: q.dueDate,
        label: `Déclaration OSS (guichet unique) du ${ordinal} trimestre ${q.year}`,
        note:
          vatCents !== 0
            ? `TVA du trimestre au compte 44579 : ${formatCentsFr(vatCents)}, déclarée et payée le même jour. Détail par État membre et par taux, et export, sur la page Déclarations de TVA ; dépôt sur le guichet unique d'impots.gouv.fr, Kledg ne dépose rien.`
            : "Aucune vente taxée dans un autre État membre comptabilisée ce trimestre : la société inscrite au guichet unique dépose une déclaration néant. Dépôt sur le guichet unique d'impots.gouv.fr ; Kledg ne dépose rien.",
      },
    ]
  })
}

/**
 * The yearly regularisation of the VAT deducted by a company that deducts
 * at a coefficient (exempt or partly exempt, Company.isVatExempt or
 * partialVatDeduction, as lib/vat-deduction/coefficient.ts reads it): the
 * definitive coefficients of a year are set, and the gap with the VAT
 * deducted regularised, by the day `deductionCoefficient` of @kledg/law
 * gives (CGI ann. II art. 206, V, 2: before 25 April of the next year,
 * 31 December for a company that became liable during the year), through
 * lib/vat-deduction/rules.ts. Only for a year the company files VAT
 * returns (never under the franchise, nor exempt without taxable operations).
 */
function vatRegularisationDeadlines(input: DeadlineInput): Candidate[] {
  const company = input.company
  if (!company.isVatExempt && !company.partialVatDeduction) return []
  const first = Math.max(Number(input.from.slice(0, 4)) - 1, company.foundationDate ? Number(company.foundationDate.slice(0, 4)) : 0)
  const out: Candidate[] = []
  for (let year = first; year <= Number(input.to.slice(0, 4)); year++) {
    // Only a year the company files VAT returns (taxable operations, not under the franchise): it deducted VAT
    const regime = vatRegimeAt(company, `${year}-12-31`)
    if (regime !== 'normal' && regime !== 'simplified') continue
    const due = regularisationDeadline(year, becameLiableDuring(company, year))
    out.push({
      key: `${year}`,
      ruleId: 'tva-coefficient',
      legalDate: due,
      periodEnd: `${year}-12-31`,
      date: due,
      label: `Coefficients de déduction définitifs ${year} et régularisation de la TVA déduite`,
      note: 'Calcul et écriture de régularisation sur la page Coefficient de TVA, à reporter sur la déclaration de TVA déposée au plus tard à cette date (complément de déduction ou TVA à reverser).',
    })
  }
  return out
}

// ------------------------------------------------------------ entry point

const CATEGORY_ORDER = { tva: 0, is: 1, liasse: 2, cfe: 3, cvae: 4, paie: 5, salaires: 6, formation: 7, juridique: 8, dividendes: 9, facturation: 10, comptabilite: 11, immobilier: 12, taxes: 13 } as const

/** The deadlines dated from `from` to `to` (both included), in date order. */
/**
 * The annual taxes on the passenger vehicles of a calendar year (CIBS art.
 * L. 421-94): at the monthly or quarterly regime, on the annex 3310-A of
 * the return filed in January of the next year, the one of December or of
 * the fourth quarter (CIBS art. D. 421-48 and A. 421-49, law-missing.ts),
 * on its day; at the simplified regime, on the CA12 of a calendar exercice
 * (CIBS art. D. 161-27); without a VAT return (annual regime), during
 * January (A. 421-49: its last day). A CA12 of a shifted exercice declares
 * the taxes of its exercice, which the register does not compute: no
 * deadline then.
 */
function vehicleTaxDeadlines(input: DeadlineInput, vat: Candidate[]): Candidate[] {
  const out: Candidate[] = []
  for (const year of input.vehicleTaxYears ?? []) {
    const due = vehicleTaxDueMonth({ year })
    if (!due) continue
    const filing = vatFilingAt(input.company, input.settings, isoOf(year, 12, 1))
    const base = { key: `${year}`, ruleId: 'taxes-vehicules' as const, postpone: true }
    if (filing?.form === 'CA3') {
      const ca3 = vat.find((c) => c.ruleId === 'tva-ca3' && (c.key === `${year}-12` || c.key === `${year}-T4`))
      if (!ca3) continue
      out.push({ ...base, legalDate: ca3.legalDate, estimated: ca3.estimated, label: `Taxes ${year} sur les véhicules de tourisme (annexe 3310-A de la déclaration de TVA ${ca3.key.endsWith('T4') ? 'du 4e trimestre' : 'de décembre'} ${year})` })
    } else if (filing?.form === 'CA12') {
      const ca12 = vat.find((c) => c.ruleId === 'tva-ca12' && c.key === `${year}`)
      if (!ca12) continue
      out.push({ ...base, form: 'CA12', legalDate: ca12.legalDate, label: `Taxes ${year} sur les véhicules de tourisme (lignes 70B et 70C de la CA12 ${year})` })
    } else {
      out.push({ ...base, form: 'Taxes sur les véhicules', legalDate: isoOf(due.year, due.month, lastDayOfMonth(due.year, due.month)), label: `Taxes ${year} sur les véhicules de tourisme (régime annuel, sans déclaration de TVA)` })
    }
  }
  return out
}

export function computeDeadlines(given: DeadlineInput): Deadline[] {
  // The réel simplifié follows the exercices (vatFilingAt): the fiscal years when the company carries none.
  const input: DeadlineInput = given.company.exercices
    ? given
    : { ...given, company: { ...given.company, exercices: given.fiscalYears.map((fy) => ({ startDate: fy.startDate, endDate: fy.endDate })) } }
  const spans = fiscalYearSpans(input)
  const vat = vatDeadlines(input)
  const candidates = [
    ...vat,
    ...vehicleTaxDeadlines(input, vat),
    ...corporateTaxDeadlines(input, spans),
    ...yearlyDeadlines(input),
    ...legalDeadlines(input, spans),
    ...trainingDeadlines(input, spans),
    ...payrollTaxDeadlines(input),
    ...dsnDeadlines(input),
    ...dsnEventDeadlines(input),
    ...dividendDeadlines(input),
    ...nonResidentWithholdingDeadlines(input),
    ...eInvoicingDeadlines(input),
    ...beneficialOwnerDeadlines(input),
    ...companyChangeDeadlines(input),
    ...unpaidCapitalDeadlines(input),
    ...vatExistenceDeadlines(input),
    ...distributionInquiryDeadlines(input),
    ...smeStatementDeadlines(input),
    ...realEstateDeadlines(input),
    ...otherTaxDeadlines(input),
    ...registrationDeadlines(input),
    ...lawDatedDeadlines(input),
    ...vatCessationDeadlines(input),
    ...euStatementDeadlines(input),
    ...euVatRefundDeadlines(input),
    ...ossDeadlines(input),
    ...vatRegularisationDeadlines(input),
    ...vigilanceDeadlines(input),
    ...periodClosingDeadlines(input),
  ]
  // Nothing is due before the company existed, nor for a period that ended before (gap 207: a company
  // founded in 2026 was given the CA3 of 2024 when the range reached back).
  const existence = existenceStartOf(input)
  const byId = new Map<string, Deadline>()
  for (const candidate of candidates) {
    if (existence !== null && candidate.periodEnd !== undefined && candidate.periodEnd < existence) continue
    const deadline = toDeadline(candidate)
    if (deadline.date < input.from || deadline.date > input.to) continue
    if (existence !== null && deadline.date < existence) continue
    const existing = byId.get(deadline.id)
    // Two short exercices closing in one year file one DAS2: the earliest wins.
    if (!existing || deadline.date < existing.date) byId.set(deadline.id, deadline)
  }
  return [...byId.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category] || a.label.localeCompare(b.label),
  )
}
