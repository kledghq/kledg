/**
 * The impôt sur les sociétés worksheet of a fiscal year
 * (docs/impot-societes.md): Kledg computes the tax result, the IS, the
 * acomptes of the next year and the balance from the validated entries and
 * what the user recorded; the user checks it and files the 2065-SD, the
 * relevés 2571-SD and 2572-SD on impots.gouv.fr. Kledg never files.
 *
 * Loads, in bounded queries scoped by the company:
 * - the regimes, settings and fiscal years of the deadline calendar
 *   (lib/deadlines), which say whether the company is subject to IS and
 *   when its acomptes and balance fall;
 * - the balances of the year's accounts, closing entry excluded
 *   (lib/reports/statements/load.ts), the result and the chiffre
 *   d'affaires of the income statement (lib/reports/financial-indicators);
 * - the rows of corporate_tax_returns (answers, deficits, manual lines,
 *   acomptes paid, filings) of every fiscal year, for the deficits history
 *   and the acomptes;
 * - the fonds commerciaux of the register (207) with their amortisation of
 *   the year and what the year booked on 2807, the movements of the
 *   provisions marked not deductible (lib/provisions);
 * - the vehicles of the register (vehicle-register.service.ts) with the
 *   depreciation of the year of the assets they are linked to, for the cap
 *   of CGI art. 39, 4;
 * - the shareholders (75 % natural persons), the dividends from
 *   subsidiaries when a group access is given (lib/group), the drafts and
 *   bank lines of the year, the 444 payments, the draft entries prepared;
 * then runs the pure modules: adjustments.ts, compute.ts, acomptes.ts,
 * checks.ts.
 */

import { POSTABLE_TRANSACTION_WHERE } from '@/lib/banking/postable'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { transactionOfCompany } from '@/lib/api/resources'
import { controlledForeignAdjustments, grossAssetsCents, overseasCredits, parseInternationalFacts, type InternationalFacts, type OverseasCredit } from './international'
import { parseCorporateTaxFacts, type CorporateTaxFacts } from './facts'
import { foreignExpensesOf, type ForeignExpensesResult } from './foreign-expenses'
import { form2069A, type Form2069AView } from './form-2069a'
import { form2069Rci, type Form2069RciView } from './form-2069-rci'
import { addMonthsEom, computeDeadlines, corporateTaxCessation, corporateTaxRegimeAt, corporateTaxRegimeValueAt, firstExerciceOfCompany, liasseLegalDate, newlySubjectToCorporateTax } from '@/lib/deadlines/engine'
import { buildDepreciationPlan, closingMonthOf } from '@/lib/fixed-assets/depreciation-plan'
import { cumulativeDepreciationCents } from '@/lib/fixed-assets/cumulative-depreciation'
import { INCOME_TAX_REGIME } from '@/lib/companies/profit-taxation'
import { loadDeadlineContext, type CompanyContext } from '@/lib/deadlines/load-deadlines.service'
import type { GroupAccess } from '@/lib/management-fees/access'
import { resolveGroup } from '@/lib/group/perimeter'
import { readDividendObservations } from '@/lib/group/read-member'
import { percentToBp } from '@/lib/group/periods'
import { computeSig } from '@/lib/reports/financial-indicators/sig'
import { loadStatementAccounts } from '@/lib/reports/statements/load'
import type { AccountTotals } from '@/lib/reports/statements/allocation'
import { addIsoDays, addUtcDays, calendarDayOf, todayUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { formatPercent } from '@/lib/utils/law-format'
import * as Cgi_1655_sexies from '@kledg/law/Cgi_1655_sexies'
import * as Cgi_206 from '@kledg/law/Cgi_206'
import * as Cgi_209 from '@kledg/law/Cgi_209'
import * as Cgi_219 from '@kledg/law/Cgi_219'
import * as Pcg2019_932_1 from '@kledg/law/Pcg2019_932_1'
import * as Pcg_1121_1 from '@kledg/law/Pcg_1121_1'
import * as Pcg_1212_28 from '@kledg/law/Pcg_1212_28'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import * as Pcg_1214_45 from '@kledg/law/Pcg_1214_45'
import * as Pcg_1221_68 from '@kledg/law/Pcg_1221_68'
import * as Pcg_1221_69 from '@kledg/law/Pcg_1221_69'
import * as Pcg_1222_78 from '@kledg/law/Pcg_1222_78'
import { roleAccount } from '@/lib/accounting/pcg-labels'
import { cents as lawCents, date, decimal, money, optional, textInForce, UNIT } from '@kledg/law/valeurs'
import { contributionsPaid, exceptionalContributionSchedule, firstAcompteOnPrevious, mayStopAcomptes, scheduleAcomptes, type AcomptePaid, type ContributionsPaid, type AcompteReference, type AcompteSchedule, paidOnline } from './acomptes'
import { averageHeadcount } from '@/lib/annexe/headcount'
import { CONTRIBUTION_GAIN_ROWS, answered, centsAt, parseStoredLiasseAnswers } from '@/lib/liasse/answers'
import { balance2572, type Balance2572 } from './form-2572'
import { rentalIncomeOfPremises, type LetPremises, type RentalIncome } from './rental-income'
import { realEstateOf } from '@/lib/premises/schemas'
import {
  bookAdjustments,
  goodwillAdjustments,
  goodwillWindow,
  manualAdjustments,
  MANUAL_KINDS,
  parentSubsidiaryAdjustments,
  provisionAdjustments,
  type GoodwillAsset,
  type ManualLine,
  type ManualResult,
  type SubsidiaryDividend,
  FOREIGN_TAX_ACCOUNT,
} from './adjustments'
import { nonProfessionalAssetsTaxOf, nonProfessionalAssetsTest, parseNonProfessionalAssetsFacts, type NonProfessionalAssetsFacts, type NonProfessionalAssetsTaxResult } from './non-professional-assets'
import { corporateTaxChecks, isReliable, type CorporateTaxCheck } from './checks'
import { computeCorporateTax, exceptionalEarlierClosings, type Adjustment, type CorporateTaxComputation, type CorporateTaxRegime, type CreditLine } from './compute'
import { corporateTaxDeadlineTarget, CORPORATE_TAX_DEADLINE_PATTERN } from './deadline-links'
import { carryBackForm2039, FORM_TITLES, notFromTheBooks, sourcesFor, type CarryBackForm } from './forms'
import { computeBalanceIndicators } from '@/lib/reports/financial-indicators/balance-indicators'
import type { LenderLink, LoanKind, Repayment } from '@/lib/loans/law-missing'
import { registerLoanSums, withinBookedInterest, type RegisterLoan, type RegisterLoanSums } from './related-loans'
import { averageSumsLeftCents, financialChargeBalances, interestLimitsAdjustment, interestLimitsOf, partnerInterest, type EbitdaInputs, type PartnerInterest } from './partner-interest'
import { refundClaims, type RefundClaim } from './form-2573'
import { vehicleDepreciationAdjustments, type DepreciatedVehicle, type VehicleDepreciationResult } from './vehicle-depreciation'
import { loadVehicles, type VehicleRow } from './vehicle-register.service'
import { provisionTaxOfYear, type ProvisionTaxRecord, type ProvisionTaxYear } from '@/lib/provisions/tax'
import { carriedBackOf, durationOf, reducedRateNaturalPersonsShare, type FiscalYearDuration } from './rules'
import { LawInputError, LawNotHeldError } from '@/lib/law/held'
import { millesimeWarning } from '@/lib/forms/millesime'
import type { CorporateTaxSource } from './sources'

export const CorporateTaxQuerySchema = z.object({
  fiscalYearId: z.string().min(1).max(100).optional(),
  /** A deadline of the calendar (is-acompte, is-solde, liasse): opens the worksheet that computes it. */
  deadline: z.string().regex(CORPORATE_TAX_DEADLINE_PATTERN, 'Échéance inconnue').optional(),
})
export type CorporateTaxQuery = z.infer<typeof CorporateTaxQuerySchema>

/**
 * The form of CGI art. 206 of each legal type (Cgi_206.Forme): EURL and
 * SELARL are SARL, SASU and SELAS are SAS, an SCI a société civile. Null for
 * an EI: an entrepreneur, not a company, outside art. 206.
 */
const F = Cgi_206.Forme
const TAX_FORM: Record<string, Cgi_206.Forme | null> = {
  SASU: F.SocieteParActionsSimplifiee(UNIT),
  SAS: F.SocieteParActionsSimplifiee(UNIT),
  SELAS: F.SocieteParActionsSimplifiee(UNIT),
  SARL: F.SocieteAResponsabiliteLimitee(UNIT),
  EURL: F.SocieteAResponsabiliteLimitee(UNIT),
  SELARL: F.SocieteAResponsabiliteLimitee(UNIT),
  SA: F.SocieteAnonyme(UNIT),
  SCA: F.SocieteEnCommanditeParActions(UNIT),
  SNC: F.SocieteEnNomCollectif(UNIT),
  SCS: F.SocieteEnCommanditeSimple(UNIT),
  SCI: F.SocieteCivile(UNIT),
  EI: null,
}

/**
 * Whether the legal form is taxed at the impôt sur le revenu unless it
 * opted for the IS (then its IS regime is set): `Cgi_206.assujettissementImpotSocietes` on
 * the closing day says NonPassible (an SNC, a société civile). Not the SCS: the
 * commanditaires' share of its profit is at IS by law (CGI art. 206, 4), so
 * its regime is asked. An EURL is read as by law: Kledg does not know here
 * whether its associé unique is a natural person (art. 8, 4°).
 */
function incomeTaxForm(legalType: string | null | undefined, closing: string): boolean {
  if (!legalType) return false
  const form = TAX_FORM[legalType]
  if (!form) return false
  if (textInForce(Cgi_206, closing) === null) return false
  const law = Cgi_206.assujettissementImpotSocietes({
    dateAppreciationIn: date(closing),
    formeIn: form,
    optionImpotSurLesSocietesIn: false,
    optionSocietesDePersonnesIn: false,
    associeUniquePersonnePhysiqueIn: false,
    activiteDesArticles34Et35In: false,
  })
  return law.assujettissement.tag === 'NonPassible'
}
const MAX_RETURNS = 100
const MAX_SHAREHOLDERS = 200
const DRAFT_NUMBERS_SHOWN = 10
const MAX_GOODWILL_ASSETS = 200
const MAX_PROVISIONS = 500
/** Employment contracts read for the average headcount (lib/annexe/headcount.ts). */
const MAX_CONTRACTS = 500
/** Lines of the partners' current accounts read for their average balance (a SASU books a few a month). */
const MAX_CURRENT_ACCOUNT_LINES = 5_000
/** Premises read for the contribution sur les revenus locatifs. */
const MAX_PREMISES = 200
/** Loans of the register read for art. 212, I (a small company has a handful). */
const MAX_LOANS = 500
/** "IS-2026": the reference of the IS charge draft of a fiscal year. */
export const chargeReference = (year: number) => `IS-${year}`
/** "IS-AC-2027-1": the reference of an acompte payment draft, by the year of the exercice paying it. */
export const acompteReference = (year: number, number: number) => `IS-AC-${year}-${number}`

export const ManualLineSchema = z.object({
  id: z.string().min(1).max(40),
  kind: z.enum(MANUAL_KINDS),
  label: z.string().trim().min(1).max(200),
  amountCents: z.number().int().min(0).max(100_000_000_000_000),
})
export const AcomptePaidSchema = z.object({
  number: z.number().int().min(1).max(8),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amountCents: z.number().int().min(0).max(100_000_000_000_000),
  /** Part of the payment that is the versement of the contribution sociale (2571-SD line B05); absent: inferred. */
  socialContributionCents: z.number().int().min(0).max(100_000_000_000_000).optional(),
  /** Part of the payment that is the contribution sur les revenus locatifs (2571-SD line B01); absent: inferred. */
  rentalContributionCents: z.number().int().min(0).max(100_000_000_000_000).optional(),
})

export interface FiscalYearOption {
  id: string
  year: number
  startDate: string
  endDate: string
  isClosed: boolean
  filed: boolean
}

export interface DeficitHistoryRow {
  fiscalYearId: string
  year: number
  /** Null when not known (no deficits recorded and no earlier history). */
  openingCents: number | null
  imputedCents: number | null
  createdCents: number | null
  closingCents: number | null
  /** filed: from the recorded return; worksheet: this worksheet; unknown: neither. */
  basis: 'filed' | 'worksheet' | 'unknown'
  /** The opening was typed by the user (else carried from the year before). */
  openingTyped: boolean
}

export interface CorporateTaxFiling {
  filedOn: string
  resultBeforeDeficitsCents: number
  deficitsImputedCents: number
  corporateTaxCents: number
  reducedRate: boolean
}

export interface DraftEntryState {
  reference: string
  status: 'none' | 'draft' | 'validated'
  entryId: string | null
  entryNumber: string | null
}

export interface CorporateTaxView {
  today: string
  /**
   * ready: a worksheet computed; not-subject: the company is not subject to
   * IS (impôt sur le revenu: EI, SCI, SNC...), nothing to compute;
   * missing-regime: the IS regime is not set; no-fiscal-year: no exercice.
   */
  status: 'ready' | 'not-subject' | 'missing-regime' | 'no-fiscal-year'
  fiscalYears: FiscalYearOption[]
  fiscalYear: FiscalYearOption | null
  regime: CorporateTaxRegime | null
  formTitle: string | null
  duration: FiscalYearDuration | null
  computation: CorporateTaxComputation | null
  /** Where each answer of the reduced rate comes from. */
  answers: {
    capitalPaidUp: { value: boolean | null; from: 'answer' | 'books' | null }
    naturalPersons75: { value: boolean | null; from: 'answer' | 'shareholders' | null }
    /** Natural persons' share of the capital as recorded, in basis points of a percent, and whether the shareholders add up to 100 %. */
    shareholders: { naturalBp: number; totalBp: number; complete: boolean }
  }
  deficits: { openingTypedCents: number | null; history: DeficitHistoryRow[] }
  manualLines: ManualLine[]
  /** What the user says of the exercice that the books cannot tell (facts.ts): EU size, activity added or given up, expenses paid abroad, estimate of the contribution exceptionnelle. */
  facts: CorporateTaxFacts
  /** The expenses paid abroad typed, as CGI art. 238 A and 54 quater read them (foreign-expenses.ts). */
  foreignExpenses: ForeignExpensesResult
  /** International facts typed for the exercice (international.ts): links of 223 quinquies B, transactions, foreign entities of 209 B, overseas investments. */
  international: InternationalFacts
  /** Gross assets read from the books and turnover of the SIG: the bases of the 50 M€ test of the 2257-SD. */
  grossAssetsCents: number
  turnoverCents: number
  /** Gains and losses on titres de participation typed by the user, with the 12 % quote-part (CGI art. 219, I, a quinquies). */
  participation: ManualResult['participation']
  /** Mécénat gifts typed by the user and their reduction (CGI art. 238 bis). */
  patronage: ManualResult['patronage']
  /** Form 2069-RCI-SD of the reductions and credits held (mécénat, research, family, overseas); null when none. */
  form2069Rci: Form2069RciView | null
  /** Form 2069-A-SD of the research and innovation expenses typed (form-2069a.ts, @kledg/law Cir2069a_2026_credits.creditsRecherche); null when none. */
  form2069A: Form2069AView | null
  /** The crédit d'impôt famille computed from the expenses typed (CGI art. 244 quater F, `familyTaxCredit`); null when none. */
  familyCredit: ManualResult['family']
  /** Credits of the overseas productive investments typed (CGI art. 244 quater W). */
  overseasCredits: OverseasCredit[]
  /** Taxe sur les actifs non professionnels (CGI art. 235 ter C): the facts typed, and the tax on them (null when the exercice is not one it concerns). */
  nonProfessionalAssets: { facts: NonProfessionalAssetsFacts; tax: NonProfessionalAssetsTaxResult | null }
  /** Dividends of subsidiaries deducted under the parent-subsidiary regime. */
  parentSubsidiary: SubsidiaryDividend[]
  /** Figures of form 2039-SD when a carry-back is asked and the previous profit is known. */
  carryBackForm: CarryBackForm | null
  /** Debt waivers of CGI art. 39, 1, 9° typed, and whether the text in force at the closing counts them. */
  article39Waivers: ManualResult['article39Waivers']
  /** Vehicles of the register: how many, and the depreciation above the cap of CGI art. 39, 4. */
  vehicles: { count: number; depreciation: VehicleDepreciationResult } | null
  /** Interest of the partners' current accounts (6615) and its limit (CGI art. 39, 1, 3°); the average sums left come from 455 unless typed, the limit rate from @kledg/law (typed only before 2019). */
  partnerInterest: PartnerInterest | null
  /**
   * The global amount of the expenses of CGI art. 39, 4 of the exercice the
   * associés approve with the accounts (art. 223 quater): the vehicle
   * depreciation above the cap and the sumptuary lines typed.
   */
  sumptuaryCents: number
  /** What the company may ask back: the excess of the acomptes (2572-SD, box 14), the carry-back claim (2573-SD). */
  refundClaims: RefundClaim[]
  checks: CorporateTaxCheck[]
  reliable: boolean
  /** Relevé de solde (2572-SD) of this year. */
  balance: {
    deadline: { date: string; legalDate: string; id: string } | null
    acomptesPaid: AcomptePaid[]
    paidCents: number
    /** recorded: the acomptes typed on the worksheet; books: none typed, the payments the books show on 444. */
    paidFrom: 'recorded' | 'books'
    /** Positive: to pay with the relevé de solde; negative: an excess to claim back. */
    balanceCents: number
    /** Debits of 444 during the year (payments booked). */
    acomptesBookedCents: number
    /** The relevé de solde line by line, credits set off in the order of the form; null when no form is held. */
    form: Balance2572 | null
    /** What the payments of the acomptes paid of the contribution sociale (III-A04) and of the contribution sur les revenus locatifs (IV-A03). */
    contributionsPaid: ContributionsPaid
    /** The solde is paid by télérèglement (CGI art. 1681 septies, 4, `paidOnline`); null when the law holds no rule for its day. */
    paidOnline: boolean | null
  } | null
  /**
   * Rents subject to the contribution sur les revenus locatifs of this year (CGI art. 234 nonies): typed on the worksheet
   * (manual line rental-income), else read from the premises let and the books (rental-income.ts, `rentalIncomeScope`); null
   * when neither gives any.
   */
  rentalIncome: { from: 'typed' | 'premises'; cents: number; premises: RentalIncome | null } | null
  /** Acomptes (2571-SD) of the next fiscal year. */
  acomptes: (AcompteSchedule & { exercice: { year: number; startDate: string; endDate: string; exists: boolean; id: string | null }; drafts: DraftEntryState[] }) | null
  /** Declaration of results (2065-SD and liasse) of this year. */
  liasse: { date: string; legalDate: string } | null
  charge: DraftEntryState
  filing: CorporateTaxFiling | null
  notFromTheBooks: readonly string[]
  sources: CorporateTaxSource[]
}

const day = (value: Date) => calendarDayOf(value) as string
const cents = (value: { toString(): string } | null | undefined) => parseCents(value ?? 0) ?? 0
const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

function parseList<T>(schema: z.ZodType<T>, json: unknown): T[] {
  if (!Array.isArray(json)) return []
  return json.flatMap((item) => {
    const parsed = schema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
}

type ReturnRow = {
  fiscalYearId: string
  capitalPaidUp: boolean | null
  naturalPersons75: boolean | null
  deficitsOpening: { toString(): string } | null
  manualLines: unknown
  acomptesPaid: unknown
  filedOn: Date | null
  resultBeforeDeficits: { toString(): string } | null
  deficitsImputed: { toString(): string } | null
  corporateTax: { toString(): string } | null
  reducedRate: boolean | null
  partnerLoansAverage?: { toString(): string } | null
  partnerRateBp?: number | null
  international?: unknown
  nonProfessionalAssets?: unknown
  facts?: unknown
}

/**
 * Gross fixed assets at the closing: the debit balances of class 2 without
 * the depreciation (28) and impairment (29) accounts. The
 * accounts of the year carry the opening entries.
 */
function grossFixedAssetsCents(accounts: readonly AccountTotals[]): number {
  return accounts.filter((a) => a.code.startsWith('2') && !a.code.startsWith('28') && !a.code.startsWith('29')).reduce((sum, a) => sum + Math.max(a.debitCents - a.creditCents, 0), 0)
}

/**
 * The acomptes of the exercice `fy` itself (2571-SD), on its own reference: the exercice before as filed, the first acompte
 * on the one before that when it falls before that return is due (CGI ann. III art. 359, 1), and the contribution sur les
 * revenus locatifs on the rents of the exercice before (line B01 of the last relevé). Null when the exercice before is not
 * filed (no reference known).
 */
function ownAcompteSchedule(input: {
  context: CompanyContext
  fy: Fy
  previousFy: Fy | null
  previousFiling: CorporateTaxFiling | null
  beforePreviousFiling: AcompteReference | 'none' | null
  dues: Parameters<typeof scheduleAcomptes>[0]['dues']
  socialContributionExempt: boolean
  previousRentalIncomeCents: number | null
}): AcompteSchedule | null {
  const { previousFy, previousFiling } = input
  if (!previousFy || !previousFiling || input.dues.length === 0) return null
  return scheduleAcomptes({
    dues: input.dues,
    asOf: previousFy.endDate,
    current: {
      label: `exercice ${previousFy.year}`,
      profitCents: Math.max(previousFiling.resultBeforeDeficitsCents - previousFiling.deficitsImputedCents, 0),
      duration: durationOf(previousFy.startDate, previousFy.endDate),
      reducedRate: previousFiling.reducedRate,
      filed: true,
    },
    previous: input.beforePreviousFiling,
    firstOnPrevious: firstAcompteOnPrevious(input.dues[0]?.legalDate ?? null, previousFy.endDate, liasseLegalDate(previousFy.endDate)),
    socialContributionExempt: input.socialContributionExempt,
    rentalIncomeCents: input.previousRentalIncomeCents,
  })
}

function filingOf(row: ReturnRow | undefined): CorporateTaxFiling | null {
  if (!row?.filedOn || row.resultBeforeDeficits === null || row.deficitsImputed === null || row.corporateTax === null || row.reducedRate === null) return null
  return {
    filedOn: day(row.filedOn),
    resultBeforeDeficitsCents: cents(row.resultBeforeDeficits),
    deficitsImputedCents: cents(row.deficitsImputed),
    corporateTaxCents: cents(row.corporateTax),
    reducedRate: row.reducedRate,
  }
}

type Fy = CompanyContext['fiscalYears'][number]

/** Whether the company is subject to IS for a fiscal year, and at which regime. */
export function corporateTaxStatusOf(company: CompanyContext['company'], fy: Pick<Fy, 'endDate'>): { status: 'ready'; regime: CorporateTaxRegime } | { status: 'not-subject' | 'missing-regime' } {
  const regime = corporateTaxRegimeAt(company, fy.endDate)
  const value = corporateTaxRegimeValueAt(company, fy.endDate)
  // An entrepreneur individuel is at the IS only by the option for the assimilation to an EURL, open outside the micro regimes (CGI art. 1655 sexies): the IS regime recorded is that option
  if (company.legalType === 'EI') {
    const atIs =
      textInForce(Cgi_1655_sexies, fy.endDate) !== null &&
      Cgi_1655_sexies.impositionDeLEntrepreneur({ dateAppreciationIn: date(fy.endDate), entrepriseIn: Cgi_1655_sexies.Entreprise.EntrepreneurIndividuel(UNIT), microIn: value === 'micro', optionExerceeIn: regime !== null, renonciationIn: false }).impotSurLesSocietes
    return atIs && regime ? { status: 'ready', regime } : { status: 'not-subject' }
  }
  if (regime) return { status: 'ready', regime }
  // Micro regime, or the impôt sur le revenu recorded (lib/companies/profit-taxation.ts), or a form at IR by default
  if (value === 'micro' || value === INCOME_TAX_REGIME || incomeTaxForm(company.legalType, fy.endDate)) return { status: 'not-subject' }
  return { status: 'missing-regime' }
}

/** The first exercice of the company (no acompte, CGI art. 1668), by the engine's rule. */
function isFirstExercice(context: CompanyContext, fy: Fy): boolean {
  return context.fiscalYears[0]?.id === fy.id && firstExerciceOfCompany(context.company.foundationDate, fy)
}

function chooseFiscalYear(context: CompanyContext, query: CorporateTaxQuery, today: string): Fy {
  const years = context.fiscalYears
  if (query.fiscalYearId) {
    const found = years.find((fy) => fy.id === query.fiscalYearId)
    if (!found) throw new NotFoundError('Exercice introuvable')
    return found
  }
  if (query.deadline) {
    const target = corporateTaxDeadlineTarget(query.deadline)
    const exercice = target ? years.find((fy) => fy.endDate === target.exerciceEnd) : undefined
    // The acomptes of an exercice are computed on the worksheet of the one before it.
    const found = target?.kind === 'acompte' ? (exercice ? years.find((fy) => addIsoDays(fy.endDate, 1) === exercice.startDate) : years.find((fy) => addMonthsEom(fy.endDate, 12) === target.exerciceEnd)) : exercice
    if (!found) throw new NotFoundError('Aucun exercice ne correspond à cette échéance : créez l’exercice pour préparer l’impôt.')
    return found
  }
  // By default: the latest closed exercice whose balance is not due yet, else the exercice in progress, else the latest.
  const pending = years.filter((fy) => fy.endDate < today && addMonthsEom(fy.endDate, 4) >= today)
  if (pending.length > 0) return pending[pending.length - 1]
  return years.find((fy) => fy.startDate <= today && fy.endDate >= today) ?? years[years.length - 1]
}

/**
 * Capital subscribed and not called, called and not paid, as the books show
 * them at the closing: 109 or 4562 in debit, or their counterparts 1011 and
 * 1012 in credit (the larger of the two readings).
 */
function unpaidCapitalInBooks(accounts: readonly AccountTotals[]): { uncalledCents: number; calledUnpaidCents: number } {
  const debit = (prefix: string) => Math.max(sumWhere(accounts, (code) => code.startsWith(prefix)), 0)
  const credit = (prefix: string) => Math.max(-sumWhere(accounts, (code) => code.startsWith(prefix)), 0)
  return { uncalledCents: Math.max(debit('109'), credit('1011')), calledUnpaidCents: Math.max(debit('4562'), credit('1012')) }
}

const sumWhere = (accounts: readonly AccountTotals[], test: (code: string) => boolean) =>
  accounts.filter((a) => test(a.code)).reduce((s, a) => s + a.debitCents - a.creditCents, 0)

/**
 * The inputs of the tax EBITDA of CGI art. 212 bis, II from the books: the
 * depreciation booked (6811, 6871: Pcg_1221_68.dotation of
 * @kledg/law) less the depreciation the worksheet adds back (vehicles,
 * goodwill) plus what it deducts, and its reversals
 * (7811: Pcg_1222_78.reprise); the impairment allowances booked (6816, 6817,
 * 6866, 6876: Pcg_1121_1.compteDuRole) less the non-deductible provisions added
 * back, and their reversals less those already taxed. `firstDay` of the
 * exercice, for the list of accounts.
 */
function ebitdaInputs(accounts: readonly AccountTotals[], taxResultCents: number, adjustments: { depreciation: readonly Adjustment[]; provisions: readonly Adjustment[] }, firstDay: string): EbitdaInputs {
  const debitOf = (roots: readonly string[]) => Math.max(sumWhere(accounts, (code) => roots.some((r) => code.startsWith(r))), 0)
  const creditOf = (roots: readonly string[]) => Math.max(-sumWhere(accounts, (code) => roots.some((r) => code.startsWith(r))), 0)
  const subdivision = (rubriqueIn: Pcg_1212_28.Rubrique) => {
    const s = optional(Pcg_1221_68.dotation({ elementIn: Pcg_1221_68.Element.Amortissement(UNIT), rubriqueIn }).subdivisionDebitee)
    return s === null ? [] : [String(s)]
  }
  const depreciation = [...subdivision(Pcg_1212_28.Rubrique.Exploitation(UNIT)), ...subdivision(Pcg_1212_28.Rubrique.Exceptionnelle(UNIT))]
  const reversalSubdivision = optional(Pcg_1222_78.reprise({ elementIn: Pcg_1221_68.Element.Amortissement(UNIT), rubriqueIn: Pcg_1212_28.Rubrique.Exploitation(UNIT) }).subdivisionCreditee)
  const reversal = reversalSubdivision === null ? null : { number: String(reversalSubdivision) }
  const listed = (roles: readonly Pcg_1121_1.Role['tag'][]) => roles.flatMap((role) => {
    const account = roleAccount(Pcg_1121_1.compteDuRole({ dateAppreciationIn: date(firstDay), roleIn: Pcg_1121_1.Role[role](UNIT) }), () => Pcg2019_932_1.compteDuRole({ dateAppreciationIn: date(firstDay), roleIn: Pcg2019_932_1.Role[role](UNIT) }))
    return account ? [account.number] : []
  })
  const impairments = listed(['DotationsPourDepreciationsDesImmobilisations', 'DotationsPourDepreciationsDesActifsCirculants', 'DotationsPourDepreciationDesElementsFinanciers', 'DotationsPourDepreciationsExceptionnelles'])
  const impairmentReversals = listed(['ReprisesSurDepreciationsDesImmobilisations', 'ReprisesSurDepreciationsDesActifsCirculants', 'ReprisesSurDepreciationsDesElementsFinanciers', 'ReprisesSurDepreciationsExceptionnelles'])
  const total = (list: readonly Adjustment[], kind: Adjustment['kind']) => list.filter((a) => a.kind === kind).reduce((s, a) => s + a.amountCents, 0)
  return {
    taxResultCents,
    depreciationDeductedCents: Math.max(debitOf(depreciation) - total(adjustments.depreciation, 'reintegration') + total(adjustments.depreciation, 'deduction'), 0),
    depreciationReversalsCents: reversal ? creditOf([reversal.number]) : 0,
    impairmentProvisionsDeductedCents: Math.max(debitOf(impairments) - total(adjustments.provisions, 'reintegration'), 0),
    impairmentProvisionReversalsCents: Math.max(creditOf(impairmentReversals) - total(adjustments.provisions, 'deduction'), 0),
  }
}

async function draftState(companyId: string, reference: string): Promise<DraftEntryState> {
  const entry = await prisma.accountingEntry.findFirst({ where: { companyId, reference }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, entryNumber: true } })
  return { reference, status: entry ? (entry.status === 'validated' ? 'validated' : 'draft') : 'none', entryId: entry?.id ?? null, entryNumber: entry?.entryNumber ?? null }
}

const JOURNALS_WITHOUT_OPERATIONS = ['AN', 'CL']

/**
 * The fonds commerciaux of the register (asset account 207) with their
 * amortisation of the fiscal year (recorded for the year, else the plan's),
 * and the amortisation the year booked on 2807 (credits, opening and
 * closing entries left out).
 */
async function goodwillOf(companyId: string, fy: Fy): Promise<{ assets: GoodwillAsset[]; bookedCents: number }> {
  const start = utc(fy.startDate)
  const end = utc(fy.endDate)
  const [assets, years, booked] = await Promise.all([
    prisma.fixedAsset.findMany({
      where: { companyId, assetAccount: { code: { startsWith: '207' } } },
      take: MAX_GOODWILL_ASSETS,
      select: {
        label: true,
        acquisitionDate: true,
        acquisitionValue: true,
        amortizableAmount: true,
        disposalDate: true,
        depreciationMethod: true,
        depreciationRate: true,
        depreciationDuration: true,
        decliningCoefficient: true,
        depreciationStartDate: true,
        openingDepreciation: true,
        openingDepreciationDate: true,
        depreciations: { select: { fiscalYearId: true, amount: true } },
      },
    }),
    prisma.fiscalYear.findMany({ where: { companyId }, select: { id: true, startDate: true, endDate: true } }),
    prisma.entryLine.aggregate({
      where: {
        account: { companyId, fiscalYearId: fy.id, code: { startsWith: '2807' } },
        accountingEntry: { companyId, fiscalYearId: fy.id, status: 'validated', journal: { code: { notIn: JOURNALS_WITHOUT_OPERATIONS } } },
      },
      _sum: { credit: true },
    }),
  ])
  const dayBefore = addUtcDays(start, -1)
  return {
    bookedCents: cents(booked._sum.credit),
    assets: assets.map((asset) => {
      const plan = buildDepreciationPlan({ ...asset, fiscalYearClosingMonth: closingMonthOf(end), fiscalYears: years })
      const recorded = new Map<string, number>()
      for (const r of asset.depreciations) recorded.set(r.fiscalYearId, (recorded.get(r.fiscalYearId) ?? 0) + cents(r.amount))
      const input = { plan, fiscalYears: years, recordedByFiscalYear: recorded, disposalDate: asset.disposalDate }
      return {
        label: asset.label,
        acquisitionDate: day(asset.acquisitionDate),
        yearCents: cumulativeDepreciationCents({ ...input, until: end }) - cumulativeDepreciationCents({ ...input, until: dayBefore }),
      }
    }),
  }
}

/**
 * The provisions with their validated movements up to the closing, for the
 * deductibility of their dotations and the taxation of their reprises
 * (provisionTaxOfYear of lib/provisions/tax.ts replays the earlier closings).
 */
async function provisionTaxOf(companyId: string, fy: Fy): Promise<ProvisionTaxYear> {
  const rows = await prisma.provision.findMany({
    where: { companyId, assessments: { some: { fiscalYear: { endDate: { lte: utc(fy.endDate) } }, entry: { status: 'validated' } } } },
    take: MAX_PROVISIONS,
    orderBy: { id: 'asc' },
    select: {
      id: true,
      label: true,
      taxNature: true,
      taxDeductible: true,
      carriedAmount: true,
      fixedAsset: { select: { acquisitionValue: true } },
      assessments: {
        where: { fiscalYear: { endDate: { lte: utc(fy.endDate) } }, entry: { status: 'validated' } },
        select: {
          currentValue: true,
          fiscalYear: { select: { endDate: true } },
          entry: { select: { lines: { select: { debit: true, credit: true, account: { select: { code: true } } } } } },
        },
      },
    },
  })
  const records: ProvisionTaxRecord[] = rows.map((p) => ({
    id: p.id,
    label: p.label,
    nature: p.taxNature,
    conditionsMet: p.taxDeductible,
    carriedCents: cents(p.carriedAmount),
    assetCostCents: p.fixedAsset ? cents(p.fixedAsset.acquisitionValue) : null,
    movements: p.assessments.map((a) => {
      const lines = a.entry?.lines ?? []
      const on = (root: string) => lines.filter((l) => l.account.code.startsWith(root))
      return {
        closing: day(a.fiscalYear.endDate),
        dotationCents: on('68').reduce((sum, l) => sum + cents(l.debit) - cents(l.credit), 0),
        repriseCents: on('78').reduce((sum, l) => sum + cents(l.credit) - cents(l.debit), 0),
        currentValueCents: a.currentValue === null ? null : cents(a.currentValue),
      }
    }),
  }))
  return provisionTaxOfYear(records, fy.endDate)
}

/**
 * The vehicles of the register as the depreciation cap reads them: for an
 * owned vehicle linked to an asset, the depreciation of the fiscal year
 * (recorded for the year, else the plan's), like the fonds commerciaux.
 */
export async function depreciatedVehiclesOf(companyId: string, fy: Pick<Fy, 'startDate' | 'endDate'>, vehicles: readonly VehicleRow[]): Promise<DepreciatedVehicle[]> {
  const ids = [...new Set(vehicles.flatMap((v) => (v.holding === 'owned' && v.fixedAssetId ? [v.fixedAssetId] : [])))]
  const start = utc(fy.startDate)
  const end = utc(fy.endDate)
  const [assets, years] =
    ids.length === 0
      ? [[], []]
      : await Promise.all([
          prisma.fixedAsset.findMany({
            where: { companyId, id: { in: ids } },
            take: MAX_GOODWILL_ASSETS,
            select: {
              id: true,
              acquisitionDate: true,
              acquisitionValue: true,
              amortizableAmount: true,
              disposalDate: true,
              depreciationMethod: true,
              depreciationRate: true,
              depreciationDuration: true,
              decliningCoefficient: true,
              depreciationStartDate: true,
              openingDepreciation: true,
              openingDepreciationDate: true,
              depreciations: { select: { fiscalYearId: true, amount: true } },
            },
          }),
          prisma.fiscalYear.findMany({ where: { companyId }, select: { id: true, startDate: true, endDate: true } }),
        ])
  const dayBefore = addUtcDays(start, -1)
  const byId = new Map(
    assets.map((asset) => {
      const plan = buildDepreciationPlan({ ...asset, fiscalYearClosingMonth: closingMonthOf(end), fiscalYears: years })
      const recorded = new Map<string, number>()
      for (const r of asset.depreciations) recorded.set(r.fiscalYearId, (recorded.get(r.fiscalYearId) ?? 0) + cents(r.amount))
      const input = { plan, fiscalYears: years, recordedByFiscalYear: recorded, disposalDate: asset.disposalDate }
      return [
        asset.id,
        {
          acquisitionDate: day(asset.acquisitionDate),
          acquisitionValueCents: cents(asset.acquisitionValue),
          yearDepreciationCents: cumulativeDepreciationCents({ ...input, until: end }) - cumulativeDepreciationCents({ ...input, until: dayBefore }),
        },
      ] as const
    }),
  )
  // A reimbursed vehicle (mileage allowances) is neither owned nor leased by the company: no depreciation or rent to cap
  return vehicles.flatMap((v) => (v.holding === 'reimbursed' ? [] : [{ ...v, holding: v.holding }])).map((v) => ({
    vehicleId: v.id,
    registration: v.registration,
    label: v.label,
    holding: v.holding,
    scale: v.co2Scale,
    co2GramsPerKm: v.co2GramsPerKm,
    purchasePriceCents: v.purchasePriceCents,
    usedInYear: v.usedFrom <= fy.endDate && (v.usedTo === null || v.usedTo >= fy.startDate),
    asset: v.holding === 'owned' && v.fixedAssetId ? (byId.get(v.fixedAssetId) ?? null) : null,
  }))
}

/**
 * The average sums the partners left with the company over the exercice:
 * the credit balance of their current accounts (455, `Pcg_1214_45.comptesCourants`
 * of @kledg/law, PCG art. 1214-45) day by day from the validated entries,
 * opening included, closing entry left out (`averageSumsLeftCents`).
 */
async function averagePartnerSumsOf(companyId: string, fy: Fy): Promise<number> {
  const lines = await prisma.entryLine.findMany({
    where: {
      account: { companyId, fiscalYearId: fy.id, code: { startsWith: String(Pcg_1214_45.comptesCourants({}).compteDesAssocies) } },
      accountingEntry: { companyId, fiscalYearId: fy.id, status: 'validated', journal: { code: { not: 'CL' } } },
    },
    take: MAX_CURRENT_ACCOUNT_LINES,
    select: { debit: true, credit: true, accountingEntry: { select: { date: true } } },
  })
  const movements = lines.map((l) => ({ date: day(l.accountingEntry.date), netCreditCents: cents(l.credit) - cents(l.debit) }))
  return averageSumsLeftCents({ startDate: fy.startDate, endDate: fy.endDate, openingCents: 0, movements })
}

/**
 * The loans of the register (lib/loans) over the exercice for CGI art. 212,
 * I and 212 bis, VII (related-loans.ts): a current account of a related or
 * associée enterprise repayable on demand takes the credit balance of its
 * account day by day when the register names one.
 */
async function registerLoansOf(companyId: string, fy: Fy, duration: FiscalYearDuration): Promise<RegisterLoanSums> {
  const rows = await prisma.loan.findMany({
    where: { companyId, concludedOn: { lte: utc(fy.endDate) } },
    orderBy: { concludedOn: 'asc' },
    take: MAX_LOANS,
    select: { id: true, kind: true, lenderName: true, lenderLink: true, marketRateBp: true, accountCode: true, concludedOn: true, principal: true, rateBp: true, durationMonths: true, repayment: true, firstRepaymentOn: true },
  })
  const loans: RegisterLoan[] = rows.map((r) => ({
    id: r.id,
    kind: r.kind as LoanKind,
    lenderName: r.lenderName,
    lenderLink: (r.lenderLink as LenderLink | null) ?? null,
    marketRateBp: r.marketRateBp,
    accountCode: r.accountCode,
    concludedOn: day(r.concludedOn),
    principalCents: cents(r.principal),
    rateBp: r.rateBp,
    durationMonths: r.durationMonths,
    repayment: r.repayment as Repayment,
    firstRepaymentOn: r.firstRepaymentOn ? day(r.firstRepaymentOn) : null,
  }))
  const booksAverageCents = new Map<string, number>()
  for (const loan of loans) {
    const enterprise = loan.lenderLink === 'related' || loan.lenderLink === 'associate'
    if (!enterprise || !loan.accountCode || (loan.repayment !== 'on-demand' && loan.durationMonths)) continue
    const from = loan.concludedOn > fy.startDate ? loan.concludedOn : fy.startDate
    booksAverageCents.set(loan.id, await averageAccountSumsOf(companyId, fy, loan.accountCode, from))
  }
  return registerLoanSums({ loans, opening: fy.startDate, closing: fy.endDate, duration, currentAccountRoot: String(Pcg_1214_45.comptesCourants({}).compteDesAssocies), booksAverageCents })
}

/** The average credit balance of one account (and its subdivisions) from `from` to the closing, day by day. */
async function averageAccountSumsOf(companyId: string, fy: Fy, accountCode: string, from: string): Promise<number> {
  const lines = await prisma.entryLine.findMany({
    where: {
      account: { companyId, fiscalYearId: fy.id, code: { startsWith: accountCode } },
      accountingEntry: { companyId, fiscalYearId: fy.id, status: 'validated', journal: { code: { not: 'CL' } } },
    },
    take: MAX_CURRENT_ACCOUNT_LINES,
    select: { debit: true, credit: true, accountingEntry: { select: { date: true } } },
  })
  const all = lines.map((l) => ({ date: day(l.accountingEntry.date), netCreditCents: cents(l.credit) - cents(l.debit) }))
  const openingCents = all.filter((m) => m.date < from).reduce((s, m) => s + m.netCreditCents, 0)
  return averageSumsLeftCents({ startDate: from, endDate: fy.endDate, openingCents, movements: all.filter((m) => m.date >= from) })
}

async function groupDividends(companyId: string, fiscalYearId: string, access: GroupAccess): Promise<{ dividends: SubsidiaryDividend[]; unreachable: number }> {
  const perimeter = await resolveGroup(companyId, access)
  if (perimeter.subsidiaries.length === 0) return { dividends: [], unreachable: perimeter.unreachable.length }
  const observations = await readDividendObservations(companyId, fiscalYearId, [perimeter.holding, ...perimeter.subsidiaries])
  const dividends = perimeter.subsidiaries.map((sub) => ({
    subsidiaryId: sub.id,
    name: sub.name,
    stakeBp: sub.stake?.percentBp ?? 0,
    dividendsCents: observations.filter((o) => o.counterpartyId === sub.id).reduce((s, o) => s + o.cents, 0),
  }))
  return { dividends: dividends.filter((d) => d.dividendsCents !== 0), unreachable: perimeter.unreachable.length }
}

export interface BuildOptions {
  now?: Date
  /** Reads the subsidiaries for the parent-subsidiary regime; null: the dividends stay taxable (an estimate). */
  access?: GroupAccess | null
}

function emptyView(today: string, status: CorporateTaxView['status'], years: FiscalYearOption[] = [], fiscalYear: FiscalYearOption | null = null): CorporateTaxView {
  return {
    today,
    status,
    fiscalYears: years,
    fiscalYear,
    regime: null,
    formTitle: null,
    duration: null,
    computation: null,
    answers: { capitalPaidUp: { value: null, from: null }, naturalPersons75: { value: null, from: null }, shareholders: { naturalBp: 0, totalBp: 0, complete: false } },
    deficits: { openingTypedCents: null, history: [] },
    manualLines: [],
    facts: {},
    foreignExpenses: { rows: [], adjustments: [], statement: null },
    international: {},
    grossAssetsCents: 0,
    turnoverCents: 0,
    participation: null,
    patronage: null,
    form2069Rci: null,
    form2069A: null,
    familyCredit: null,
    overseasCredits: [],
    nonProfessionalAssets: { facts: {}, tax: null },
    parentSubsidiary: [],
    carryBackForm: null,
    article39Waivers: null,
    vehicles: null,
    partnerInterest: null,
    sumptuaryCents: 0,
    refundClaims: [],
    checks: [],
    reliable: false,
    balance: null,
    rentalIncome: null,
    acomptes: null,
    liasse: null,
    charge: { reference: '', status: 'none', entryId: null, entryNumber: null },
    filing: null,
    notFromTheBooks: [],
    sources: [],
  }
}

export interface BuiltCorporateTax {
  view: CorporateTaxView
  /** The fiscal year of the worksheet with its open state, for the entry service. */
  fiscalYear: Fy | null
  /** The next fiscal year when it exists in Kledg. */
  nextFiscalYear: Fy | null
}

export async function buildCorporateTax(companyId: string, query: CorporateTaxQuery, options: BuildOptions = {}): Promise<BuiltCorporateTax> {
  try {
    return await buildWorksheet(companyId, query, options)
  } catch (error) {
    // A fiscal year @kledg/law holds no rule for: said, never computed with other years' rules
    if (error instanceof LawNotHeldError || error instanceof LawInputError) throw new ValidationError(error.message)
    throw error
  }
}

async function buildWorksheet(companyId: string, query: CorporateTaxQuery, options: BuildOptions): Promise<BuiltCorporateTax> {
  const context = await loadDeadlineContext(companyId)
  const today = day(todayUtc(options.now))
  if (context.fiscalYears.length === 0) return { view: emptyView(today, 'no-fiscal-year'), fiscalYear: null, nextFiscalYear: null }

  const fy = chooseFiscalYear(context, query, today)
  const rows = await prisma.corporateTaxReturn.findMany({
    where: { companyId },
    take: MAX_RETURNS,
    select: {
      fiscalYearId: true,
      capitalPaidUp: true,
      naturalPersons75: true,
      deficitsOpening: true,
      manualLines: true,
      acomptesPaid: true,
      filedOn: true,
      resultBeforeDeficits: true,
      deficitsImputed: true,
      corporateTax: true,
      reducedRate: true,
      partnerLoansAverage: true,
      partnerRateBp: true,
      international: true,
      nonProfessionalAssets: true,
      facts: true,
    },
  })
  const rowOf = new Map<string, ReturnRow>(rows.map((r) => [r.fiscalYearId, r]))
  const years: FiscalYearOption[] = context.fiscalYears
    .map((y) => ({ id: y.id, year: y.year, startDate: y.startDate, endDate: y.endDate, isClosed: y.isClosed, filed: filingOf(rowOf.get(y.id)) !== null }))
    .reverse()
  const option = years.find((y) => y.id === fy.id) as FiscalYearOption
  const subject = corporateTaxStatusOf(context.company, fy)
  if (subject.status !== 'ready') return { view: emptyView(today, subject.status, years, option), fiscalYear: fy, nextFiscalYear: null }
  const regime = subject.regime
  const duration = durationOf(fy.startDate, fy.endDate)
  const row = rowOf.get(fy.id)
  const range = { gte: utc(fy.startDate), lte: utc(fy.endDate) }
  const chargeRef = chargeReference(fy.year)

  // The next exercice: in Kledg, or the twelve months the calendar projects.
  const nextFy = context.fiscalYears.find((y) => y.startDate === addIsoDays(fy.endDate, 1)) ?? null
  const next = nextFy
    ? { year: nextFy.year, startDate: nextFy.startDate, endDate: nextFy.endDate, exists: true, id: nextFy.id }
    : { year: Number(addMonthsEom(fy.endDate, 12).slice(0, 4)), startDate: addIsoDays(fy.endDate, 1), endDate: addMonthsEom(fy.endDate, 12), exists: false, id: null }

  const [accounts, shareholders, draftCount, drafts, unreconciled, booked444, opening444, charge, group, goodwill, provisions, registered] = await Promise.all([
    loadStatementAccounts(companyId, { id: fy.id, startDate: utc(fy.startDate), endDate: utc(fy.endDate) }),
    prisma.shareholder.findMany({ where: { companyId }, select: { type: true, sharePercentage: true }, take: MAX_SHAREHOLDERS }),
    // NOT on a nullable column would leave out the drafts without a reference.
    prisma.accountingEntry.count({ where: { companyId, status: 'draft', date: range, OR: [{ reference: null }, { NOT: { reference: { startsWith: 'IS-' } } }] } }),
    prisma.accountingEntry.findMany({
      where: { companyId, status: 'draft', date: range, OR: [{ reference: null }, { NOT: { reference: { startsWith: 'IS-' } } }] },
      orderBy: [{ date: 'asc' }, { entryNumber: 'asc' }],
      take: DRAFT_NUMBERS_SHOWN,
      select: { entryNumber: true },
    }),
    prisma.bankTransaction.aggregate({
      where: { ...transactionOfCompany(companyId), reconciled: false, date: range, ...POSTABLE_TRANSACTION_WHERE },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.entryLine.aggregate({
      where: {
        account: { companyId, fiscalYearId: fy.id, code: { startsWith: '444' } },
        accountingEntry: { companyId, fiscalYearId: fy.id, status: 'validated', OR: [{ reference: null }, { reference: { not: chargeRef } }], journal: { code: { notIn: ['AN', 'CL'] } } },
      },
      _sum: { debit: true },
    }),
    // The opening of 444: a credit is the balance of the year before, paid with its relevé de solde during this year
    prisma.entryLine.aggregate({
      where: {
        account: { companyId, fiscalYearId: fy.id, code: { startsWith: '444' } },
        accountingEntry: { companyId, fiscalYearId: fy.id, status: 'validated', journal: { code: 'AN' } },
      },
      _sum: { debit: true, credit: true },
    }),
    draftState(companyId, chargeRef),
    options.access ? groupDividends(companyId, fy.id, options.access) : Promise.resolve({ dividends: [] as SubsidiaryDividend[], unreachable: 0 }),
    goodwillOf(companyId, fy),
    provisionTaxOf(companyId, fy),
    loadVehicles(companyId),
  ])
  // The exercice before: its accounts (turnover and fixed assets, for the contribution exceptionnelle and the change of real
  // activity of CGI art. 221, 5, b), the payroll contracts (the average headcount of both) and the liasse answers of the year
  // (the gains of mergers and contributions of the 2059-B-SD, CGI art. 54 septies)
  const previousFy = context.fiscalYears.find((y) => addIsoDays(y.endDate, 1) === fy.startDate) ?? null
  const [previousAccounts, contracts, liasseNote, premisesRows] = await Promise.all([
    previousFy ? loadStatementAccounts(companyId, { id: previousFy.id, startDate: utc(previousFy.startDate), endDate: utc(previousFy.endDate) }) : Promise.resolve(null),
    prisma.employmentContract.findMany({ where: { companyId }, select: { kind: true, startDate: true, endDate: true, workingTimeShare: true }, take: MAX_CONTRACTS }),
    prisma.annexeNote.findUnique({ where: { fiscalYearId_companyId: { fiscalYearId: fy.id, companyId } }, select: { liasseAnswers: true } }),
    // The premises the company owns: those it lets carry the facts of the contribution sur les revenus locatifs
    prisma.premises.findMany({ where: { companyId, occupancy: 'owned' }, select: { id: true, label: true, startOn: true, endOn: true, realEstate: true }, orderBy: { startOn: 'asc' }, take: MAX_PREMISES }),
  ])
  const letPremises: LetPremises[] = premisesRows.flatMap((p) => {
    const letting = realEstateOf(p.realEstate)?.letting
    return letting ? [{ id: p.id, label: p.label, startOn: day(p.startOn), endOn: p.endOn ? day(p.endOn) : null, letting }] : []
  })
  const contractSpans = contracts.map((c) => ({ kind: c.kind, startDate: day(c.startDate), endDate: c.endDate ? day(c.endDate) : null, workingTimeShare: Number(c.workingTimeShare.toString()) }))
  const headcountOf = (year: { startDate: string; endDate: string }, yearAccounts: readonly AccountTotals[]) =>
    averageHeadcount(year, contractSpans, yearAccounts.some((a) => a.code.startsWith('641') && a.debitCents - a.creditCents !== 0))
  const vehicleDepreciation = vehicleDepreciationAdjustments(await depreciatedVehiclesOf(companyId, fy, registered), fy.endDate)

  const sig = computeSig(accounts)

  // Answers of the reduced rate: the user's, else what the books or the shareholders say for sure (capital conditions
  // of CGI art. 219, I, b, Cgi_219.detentionCapital). The books prove an unpaid capital, never a paid one;
  // Kledg holds the shares of today, not their lowest over the exercice, and nothing on the companies among the
  // shareholders (their turnover, capital and holders): their part counts as not held by natural persons, so a
  // shortfall stays a question.
  let naturalBp = 0
  let totalBp = 0
  for (const s of shareholders) {
    const bp = percentToBp(s.sharePercentage.toString())
    totalBp += bp
    if (s.type === 'PHYSICAL') naturalBp += bp
  }
  const complete = totalBp === 10_000
  const unpaid = unpaidCapitalInBooks(accounts)
  const capitalLaw =
    textInForce(Cgi_219, fy.endDate) === null
      ? null
      : Cgi_219.detentionCapital({
          dateAppreciationIn: date(fy.endDate),
          capitalSouscritNonAppeleIn: money(unpaid.uncalledCents),
          capitalAppeleNonVerseIn: money(unpaid.calledUnpaidCents),
          partPersonnesPhysiquesIn: decimal(complete ? `${naturalBp}/10000` : 0),
          societesIn: [],
          partCapitalRisqueSansDependanceIn: decimal(0),
        })
  const capitalFromBooks = capitalLaw && !capitalLaw.capitalEntierementLibere ? false : null
  const capitalPaidUp = row?.capitalPaidUp ?? capitalFromBooks
  const fromShareholders = complete && capitalLaw?.detentionPersonnesPhysiques ? true : null
  const naturalPersons75 = row?.naturalPersons75 ?? fromShareholders

  // Deficits: the years before, from their filings, then this year's opening.
  const ordered = context.fiscalYears.filter((y) => y.startDate < fy.startDate)
  const history: DeficitHistoryRow[] = []
  let carried: number | null = null
  ordered.forEach((y, index) => {
    const r = rowOf.get(y.id)
    const typed = r?.deficitsOpening ? cents(r.deficitsOpening) : null
    const opening = typed ?? (index === 0 ? (isFirstExercice(context, y) ? 0 : null) : carried)
    const filing = filingOf(r)
    if (!filing) {
      history.push({ fiscalYearId: y.id, year: y.year, openingCents: opening, imputedCents: null, createdCents: null, closingCents: null, basis: 'unknown', openingTyped: typed !== null })
      carried = null
      return
    }
    // What the user typed for that year: deficits transferred to the company (K4 bis, 982 bis) and the part of its loss carried back (ZL, 356).
    const typedLines = manualAdjustments(parseList(ManualLineSchema, r?.manualLines))
    const loss = Math.max(-filing.resultBeforeDeficitsCents, 0)
    // The part carried back within the limit of art. 220 quinquies of that year (@kledg/law); unknown on a year it holds no rule for
    const carriedBack = typedLines.carryBackRequestedCents === null || loss === 0 ? 0 : carriedBackOf(y.endDate, loss, typedLines.carryBackRequestedCents)
    if (carriedBack === null) {
      history.push({ fiscalYearId: y.id, year: y.year, openingCents: opening, imputedCents: filing.deficitsImputedCents, createdCents: null, closingCents: null, basis: 'unknown', openingTyped: typed !== null })
      carried = null
      return
    }
    // The roll-forward of art. 209, I and II (Cgi_209.suiviDesDeficits) on the imputation as filed: the deficits left after
    // it (opening plus transferred less imputed, never below zero), plus the loss of the year less the part carried back; unknown
    // on a year @kledg/law holds no rule for. The deficit of the year does not depend on the opening, known or not.
    const rolled =
      textInForce(Cgi_209, y.endDate) === null
        ? null
        : Cgi_209.suiviDesDeficits({
            dateAppreciationIn: date(y.endDate),
            deficitsALOuvertureIn: money(opening ?? 0),
            deficitsTransferesIn: money(typedLines.transferredDeficitsCents),
            deficitsImputesIn: money(filing.deficitsImputedCents),
            resultatFiscalIn: money(filing.resultBeforeDeficitsCents),
            deficitReporteEnArriereIn: money(carriedBack),
          })
    if (!rolled) {
      history.push({ fiscalYearId: y.id, year: y.year, openingCents: opening, imputedCents: filing.deficitsImputedCents, createdCents: null, closingCents: null, basis: 'unknown', openingTyped: typed !== null })
      carried = null
      return
    }
    const created = lawCents(rolled.deficitDeLExercice)
    const closing = opening === null ? null : lawCents(rolled.deficitsALaCloture)
    history.push({ fiscalYearId: y.id, year: y.year, openingCents: opening, imputedCents: filing.deficitsImputedCents, createdCents: created, closingCents: closing, basis: 'filed', openingTyped: typed !== null })
    carried = closing
  })
  const typedOpening = row?.deficitsOpening ? cents(row.deficitsOpening) : null
  const derivedOpening = ordered.length === 0 ? (isFirstExercice(context, fy) ? 0 : null) : carried
  const deficitsOpeningCents = typedOpening ?? derivedOpening

  const facts = parseCorporateTaxFacts(row?.facts)
  const international = parseInternationalFacts(row?.international)
  // The profits of art. 209 B on their line of the table (`liasseAdjustmentLine` controlledForeignCompanyProfit); a manual line Kledg proposed
  // for them before carries the same id and is dropped, so the profit is counted once
  const cfc = controlledForeignAdjustments(international, fy.endDate)
  const manualLines = parseList(ManualLineSchema, row?.manualLines).filter((l) => !cfc.some((a) => a.id === l.id))
  // Expenses paid abroad (CGI art. 238 A): the non-deductible ones added back, the relevé of art. 54 quater
  const foreignExpenses = foreignExpensesOf(facts.foreignExpenses ?? [], fy.endDate)
  const books = bookAdjustments(accounts, fy.endDate)
  const goodwillLines = goodwillAdjustments(goodwill.assets, goodwill.bookedCents, fy.endDate)
  const provisionLines = provisionAdjustments(provisions, fy.endDate)
  const parent = parentSubsidiaryAdjustments(fy.endDate, group.dividends, regime)
  const manual = manualAdjustments(manualLines, { closing: fy.endDate, turnoverCents: sig.chiffreAffairesCents, researchSize: facts.researchSize ?? null })
  // The taxe sur les actifs non professionnels (CGI art. 235 ter C) on the facts typed and the books; the largest natural person shareholder recorded
  const assetsFacts = parseNonProfessionalAssetsFacts(row?.nonProfessionalAssets)
  const naturalShares = shareholders.filter((s) => s.type === 'PHYSICAL').map((s) => percentToBp(s.sharePercentage.toString()) / 100)
  const assetsTax = nonProfessionalAssetsTaxOf({ endDate: fy.endDate, accounts, rentsIn706: context.company.legalType === 'SCI', facts: assetsFacts, largestNaturalPersonPercent: naturalShares.length > 0 ? Math.max(...naturalShares) : null })
  // The credits of the exercice: the manual ones, and those of the overseas investments of CGI art. 244 quater W (refundable)
  const overseas = overseasCredits(international, fy.startDate, fy.endDate)
  const credits: CreditLine[] = [...manual.credits, ...overseas.map((c, i) => ({ id: `overseas-credit-${i + 1}`, label: `Crédit d’impôt outre-mer (CGI, art. 244 quater W)\u00a0: ${c.label}`, amountCents: c.creditCents, overseas: true }))]
  // Form 2069-RCI-SD of the credits held (@kledg/law Rci2069_2026_credits.recapitulatif, Rci2069_2026_mecenat.listeDesBeneficiaires, Rci2069_2026_credits.classeDeLaLigne)
  const rci = form2069Rci(fy.endDate, {
    giftsCents: manual.patronage?.giftsCents ?? 0,
    turnoverCents: sig.chiffreAffairesCents,
    researchCreditCents: manual.research?.creditCents ?? 0,
    familyCreditCents: manual.familyCreditCents,
    overseasCreditCents: overseas.reduce((sum, c) => sum + c.creditCents, 0),
  })
  // A cessation or a dissolution in the exercice (CGI art. 201 and 221, 2): the last exercice, closed on that day, no carry-back
  const ceased = corporateTaxCessation(context.company)
  const cessation = ceased && ceased.ceasedOn >= fy.startDate && ceased.ceasedOn <= fy.endDate ? { ...ceased, closesExercice: ceased.ceasedOn === fy.endDate } : null
  // The rents subject to the contribution sur les revenus locatifs: typed, else those of the premises let (CGI art. 234 nonies)
  const premisesRental = rentalIncomeOfPremises(letPremises, accounts, fy.startDate, fy.endDate)
  const rentalIncome: CorporateTaxView['rentalIncome'] = manual.rentalIncomeCents !== null
    ? { from: 'typed', cents: manual.rentalIncomeCents, premises: premisesRental }
    : premisesRental
      ? { from: 'premises', cents: premisesRental.baseCents, premises: premisesRental }
      : null
  const interestBookedCents = Math.max(sumWhere(accounts, (code) => code.startsWith('6615')), 0)
  const typedLoans = row?.partnerLoansAverage == null ? null : cents(row.partnerLoansAverage)
  const booksLoans = typedLoans === null && interestBookedCents > 0 ? await averagePartnerSumsOf(companyId, fy) : null
  const financial = financialChargeBalances(fy.endDate, accounts.map((a) => ({ code: a.code, balanceCents: a.debitCents - a.creditCents })))
  // Art. 212, I and 212 bis, VII: the loans of related and associée enterprises of the register, and the equity at both ends
  const registerSums = await registerLoansOf(companyId, fy, duration)
  const registerLoans = { ...registerSums, related: withinBookedInterest(registerSums.related, interestBookedCents) }
  const thinCapitalisation = {
    relatedSumsCents: registerLoans.relatedSumsCents,
    totalSumsCents: registerLoans.totalSumsCents,
    openingEquityCents: previousAccounts && previousFy ? computeBalanceIndicators(previousAccounts, previousFy.startDate).capitauxPropresCents : 0,
    closingEquityCents: computeBalanceIndicators(accounts, fy.startDate).capitauxPropresCents,
  }
  const firstInterest = partnerInterest({
    opening: fy.startDate,
    closing: fy.endDate,
    duration,
    interestPaidCents: interestBookedCents,
    averageLoansCents: typedLoans ?? booksLoans,
    averageFrom: typedLoans !== null ? 'typed' : 'books',
    rateBp: row?.partnerRateBp ?? null,
    capitalPaidUp,
    // Art. 212 and 212 bis: the financial charges and income of art. 212 bis, III (financialChargeAccounts), the conditional accounts apart
    financialChargesCents: financial?.chargesCents ?? 0,
    financialIncomeCents: financial?.incomeCents ?? 0,
    ...(financial ? { conditionalFinancial: financial.conditional } : {}),
    legalPersonAssociate: shareholders.some((s) => s.type !== 'PHYSICAL'),
    relatedLoans: registerLoans.related,
    thinCapitalisation,
    unansweredLenders: registerLoans.unanswered,
  })
  // The exercice before, as filed: the profit a deficit can be carried back to, and the reference of the first acompte.
  const previousFiling = previousFy ? filingOf(rowOf.get(previousFy.id)) : null
  const previousSig = previousAccounts ? computeSig(previousAccounts) : null
  const baseAdjustments = [...books, ...goodwillLines.adjustments, ...vehicleDepreciation.adjustments, ...provisionLines, ...firstInterest.adjustments, ...parent.adjustments, ...manual.adjustments, ...cfc, ...foreignExpenses.adjustments]
  // The global amount of the expenses of CGI art. 39, 4 submitted to the associés (art. 223 quater)
  const sumptuaryCents = baseAdjustments.filter((a) => a.sumptuary).reduce((s, a) => s + a.amountCents, 0)
  const taxInput = (adjustments: Adjustment[]): Parameters<typeof computeCorporateTax>[0] => ({
    regime,
    closingDate: fy.endDate,
    duration,
    accountingResultCents: sig.resultatExerciceCents,
    adjustments,
    credits,
    deficitsOpeningCents,
    turnoverCents: sig.chiffreAffairesCents,
    capitalPaidUp,
    naturalPersons75,
    debtWaiversCents: manual.debtWaiversCents,
    transferredDeficitsCents: manual.transferredDeficitsCents,
    // The contribution exceptionnelle (loi n° 2025-127, art. 48): the turnover of the exercice before from its books, its IS as filed
    exceptional: {
      earlierClosings: exceptionalEarlierClosings(context.fiscalYears.map((y) => y.endDate), fy.endDate),
      previous: previousFy && previousSig ? { turnoverCents: previousSig.chiffreAffairesCents, duration: durationOf(previousFy.startDate, previousFy.endDate), closingDate: previousFy.endDate } : null,
      previousTaxCents: previousFiling ? previousFiling.corporateTaxCents : null,
    },
    foundationDate: context.company.foundationDate,
    carryBack:
      manual.carryBackRequestedCents === null
        ? null
        : {
            requestedCents: manual.carryBackRequestedCents,
            distributedCents: manual.carryBackDistributedCents,
            excludedCents: manual.carryBackExcludedCents,
            optionExcluded: cessation !== null,
            previous:
              previousFy && previousFiling
                ? {
                    profitCents: Math.max(previousFiling.resultBeforeDeficitsCents - previousFiling.deficitsImputedCents, 0),
                    reducedRate: previousFiling.reducedRate,
                    duration: durationOf(previousFy.startDate, previousFy.endDate),
                    closingDate: previousFy.endDate,
                  }
                : null,
          },
  })
  // Art. 212 bis above 3 M€ of net financial charges: the cap of 30 % of the tax EBITDA, read on the result before the article, and the add-back of the excess
  const firstComputation = computeCorporateTax(taxInput(baseAdjustments))
  const interest = firstInterest.limits && !firstInterest.limits.nothingDisallowed
    ? {
        ...firstInterest,
        limits: interestLimitsOf(
          { closing: fy.endDate, duration, financialChargesCents: financial?.chargesCents ?? 0, financialIncomeCents: financial?.incomeCents ?? 0, legalPersonAssociate: firstInterest.limits.legalPersonAssociate, conditionalFinancial: firstInterest.limits.conditional, relatedLoans: registerLoans.related, thinCapitalisation, unansweredLenders: registerLoans.unanswered },
          firstInterest.result?.nonDeductibleCents ?? 0,
          firstInterest.rateBp === null ? null : firstInterest.rateBp / 10_000,
          ebitdaInputs(accounts, firstComputation.resultBeforeDeficitsCents, { depreciation: [...goodwillLines.adjustments, ...vehicleDepreciation.adjustments], provisions: provisionLines }, fy.startDate),
        ),
      }
    : firstInterest
  const limitsLine = interestLimitsAdjustment(interest.limits, fy.endDate)
  const adjustments = limitsLine ? [...baseAdjustments, limitsLine] : baseAdjustments
  const computation = limitsLine ? computeCorporateTax(taxInput(adjustments)) : firstComputation
  const d = computation.deficits
  history.push({
    fiscalYearId: fy.id,
    year: fy.year,
    openingCents: d.known ? d.openingCents : null,
    imputedCents: d.imputedCents,
    createdCents: d.createdCents,
    closingCents: d.known ? d.closingCents : null,
    basis: 'worksheet',
    openingTyped: typedOpening !== null,
  })

  // Calendar: balance and liasse of this exercice, acomptes of the next one.
  const deadlines = computeDeadlines({ ...context, settings: { ...context.settings, isAcomptes: true }, from: fy.startDate, to: addIsoDays(next.endDate, 160) })
  const solde = deadlines.find((x) => x.id === `is-solde:${fy.endDate}`) ?? null
  const liasse = deadlines.find((x) => x.id === `liasse:${fy.endDate}`) ?? null
  const dues = deadlines
    .filter((x) => x.ruleId === 'is-acompte' && x.id.startsWith(`is-acompte:${next.endDate}:`))
    .map((x) => ({ number: Number(x.id.split(':')[2]), date: x.date, legalDate: x.legalDate, deadlineId: x.id }))
    .sort((a, b) => a.number - b.number)

  const filing = filingOf(row)
  const current: AcompteReference = filing
    ? { label: `exercice ${fy.year}`, profitCents: Math.max(filing.resultBeforeDeficitsCents - filing.deficitsImputedCents, 0), duration, reducedRate: filing.reducedRate, filed: true }
    : { label: `exercice ${fy.year}`, profitCents: computation.taxableProfitCents, duration, reducedRate: computation.reducedRate.applied, filed: false }
  // The exercice before was not at IS (impôt sur le revenu, micro): no IS to rest the first acompte on (CGI art. 1668, 1).
  const previous: AcompteReference | 'none' | null = previousFy && newlySubjectToCorporateTax(context.company, fy.startDate)
    ? 'none'
    : previousFy
    ? previousFiling
      ? {
          label: `exercice ${previousFy.year}`,
          profitCents: Math.max(previousFiling.resultBeforeDeficitsCents - previousFiling.deficitsImputedCents, 0),
          duration: durationOf(previousFy.startDate, previousFy.endDate),
          reducedRate: previousFiling.reducedRate,
          filed: true,
        }
      : null
    : isFirstExercice(context, fy)
      ? 'none'
      : null
  // The first acompte rests on the exercice before when this one's return is not yet due on its due day, and is then
  // regularised with the second (CGI ann. III art. 359, 1, acomptes.ts firstAcompteOnPrevious)
  const firstOnPrevious = firstAcompteOnPrevious(dues[0]?.legalDate ?? null, fy.endDate, liasseLegalDate(fy.endDate))
  const schedule = scheduleAcomptes({
    dues,
    asOf: fy.endDate,
    current,
    previous,
    firstOnPrevious,
    socialContributionExempt: computation.socialContribution.exempt,
    turnoverTwelveMonthsCents: computation.eligibility.turnoverAnnualCents,
    rentalIncomeCents: rentalIncome?.cents ?? null,
    credits: manual.acompteCredits.map((credit) => ({ line: credit.line, cents: credit.cents })),
  })
  const acompteDrafts = await Promise.all(dues.map((due) => draftState(companyId, acompteReference(next.year, due.number))))

  const acomptesPaid = parseList(AcomptePaidSchema, row?.acomptesPaid)
  // The acomptes the books show: the debits of 444 of the year, less the balance of the year before paid during it (the
  // credit opening of 444) and the carry-back claim booked to 444 (debit 444, credit 699, PCG art. 1214-44)
  const carryBackBookedCents = Math.max(-sumWhere(accounts, (code) => code.startsWith(String(Pcg_1214_44.impotSurLesBenefices({}).compteDuReportEnArriere))), 0)
  const openingCreditCents = Math.max(cents(opening444._sum.credit) - cents(opening444._sum.debit), 0)
  const acomptesBookedCents = Math.max(cents(booked444._sum.debit) - openingCreditCents - carryBackBookedCents, 0)
  const paidFrom: 'recorded' | 'books' = acomptesPaid.length > 0 ? 'recorded' : 'books'
  const paidCents = paidFrom === 'recorded' ? acomptesPaid.reduce((s, p) => s + p.amountCents, 0) : acomptesBookedCents

  const dividends761 = -sumWhere(accounts, (code) => code.startsWith('761'))
  const qualifyingCents = parent.qualifying.reduce((s, q) => s + q.dividendsCents, 0)
  const unanswered: string[] = []
  if (computation.eligibility.turnoverOk) {
    if (capitalPaidUp === null) unanswered.push('Le capital est-il entièrement libéré ?')
    // The share natural persons must hold (CGI art. 219, I, b), from `corporateTaxRates` of @kledg/law
    if (naturalPersons75 === null) unanswered.push(`Le capital est-il détenu à ${formatPercent(reducedRateNaturalPersonsShare(fy.endDate))} au moins par des personnes physiques, directement ou par des sociétés qui remplissent les mêmes conditions ?`)
  }
  // What the payments of this exercice's own acomptes paid of the contribution sociale (CGI art. 1668 D; 2571-SD B05) and of the
  // contribution sur les revenus locatifs (B01, on the rents of the exercice before): recorded with each payment, else the
  // relevés due on the exercice's own reference (the exercice before as filed, its first acompte on the one before that)
  const ownSchedule = ownAcompteSchedule({
    context,
    fy,
    previousFy,
    previousFiling,
    beforePreviousFiling: (() => {
      const before = previousFy ? context.fiscalYears.find((y) => addIsoDays(y.endDate, 1) === previousFy.startDate) ?? null : null
      if (!previousFy) return null
      if (newlySubjectToCorporateTax(context.company, previousFy.startDate)) return 'none'
      if (!before) return isFirstExercice(context, previousFy) ? 'none' : null
      const f = filingOf(rowOf.get(before.id))
      return f ? { label: `exercice ${before.year}`, profitCents: Math.max(f.resultBeforeDeficitsCents - f.deficitsImputedCents, 0), duration: durationOf(before.startDate, before.endDate), reducedRate: f.reducedRate, filed: true } : null
    })(),
    dues: deadlines
      .filter((x) => x.ruleId === 'is-acompte' && x.id.startsWith(`is-acompte:${fy.endDate}:`))
      .map((x) => ({ number: Number(x.id.split(':')[2]), date: x.date, legalDate: x.legalDate, deadlineId: x.id }))
      .sort((a, b) => a.number - b.number),
    socialContributionExempt: computation.socialContribution.exempt,
    previousRentalIncomeCents: previousFy
      ? manualAdjustments(parseList(ManualLineSchema, rowOf.get(previousFy.id)?.manualLines)).rentalIncomeCents
        ?? (previousAccounts ? rentalIncomeOfPremises(letPremises, previousAccounts, previousFy.startDate, previousFy.endDate)?.baseCents ?? null : null)
      : null,
  })
  const contributions = contributionsPaid({ schedule: ownSchedule, paid: acomptesPaid, paidFrom, paidCents, asOf: today })
  // The contribution sur les revenus locatifs typed as paid replaces the part inferred from the acomptes
  const rentalTyped = manual.rentalContributionPaidCents !== null
  const form2572 = balance2572({
    filingYear: Number((solde?.legalDate ?? addMonthsEom(fy.endDate, 4)).slice(0, 4)),
    closingDate: fy.endDate,
    normalRateBaseCents: computation.normalRate.baseCents,
    reducedRateBaseCents: computation.reducedRate.baseCents,
    carriedCreditsCents: credits.filter((credit) => credit.nonRefundable).map((credit) => credit.amountCents),
    refundableCreditsCents: credits.filter((credit) => !credit.nonRefundable).map((credit) => credit.amountCents),
    acomptesPaidCents: paidCents,
    socialContributionBaseCents: computation.socialContribution.baseCents,
    rentalIncomeCents: rentalIncome?.cents,
    rentalContributionPaidCents: manual.rentalContributionPaidCents ?? undefined,
    rentalContributionInstalmentPaidCents: rentalTyped ? 0 : contributions.rentalCents,
    socialContributionForeignCreditsCents: manual.socialContributionForeignCreditsCents,
    excludedFromInstalmentsCents: manual.longTermGainTaxCents,
    socialContributionCents: computation.socialContribution.cents,
    socialContributionInstalmentsPaidCents: contributions.socialCents,
    exceptional: computation.exceptionalContribution?.liable
      ? { turnoverCents: computation.exceptionalContribution.turnoverCents, baseCents: computation.exceptionalContribution.baseCents, ratePercent: computation.exceptionalContribution.ratePercent, ...(manual.exceptionalAdvancePaidCents !== null ? { paidCents: manual.exceptionalAdvancePaidCents } : {}) }
      : null,
  })
  // The solde of the relevé 2572-SD (`isBalance2572`): box 11 to pay, box 12 an excess (a refundable credit above the tax is claimed on the 2573-SD)
  if (!form2572) throw new LawNotHeldError('le relevé de solde 2572-SD', fy.endDate)
  const balanceCents = (form2572.toPayEuros - form2572.excessEuros) * 100
  // The claims to ask back: the excess of the acomptes (CGI art. 1668, 2; box 14 of the 2572-SD), the carry-back claim (art. 220 quinquies; 2573-SD)
  const filedOn = filing?.filedOn ?? [solde?.legalDate ?? addMonthsEom(fy.endDate, 4), liasse?.legalDate ?? liasseLegalDate(fy.endDate)].sort()[1]
  const claims = refundClaims({
    closing: fy.endDate,
    taxDueCents: form2572.taxAfterCreditsEuros * 100,
    instalmentsPaidCents: paidCents,
    filedOn,
    carryBackClaimCents: computation.carryBack?.receivableCents ?? 0,
    asOf: today,
  })

  // The forms filled on another millésime than their year's (lib/forms/millesime.ts): one check lists them on the page, the PDF, the CSV and the MCP output
  const carryBackForm = carryBackForm2039(computation.carryBack, fy.endDate, { distributedCents: manual.carryBackDistributedReducedCents, excludedCents: manual.carryBackExcludedReducedCents })
  const otherMillesimes = [
    millesimeWarning(regime === 'simplified' ? '2033-B-SD' : '2058-A-SD', computation.tableMillesime),
    millesimeWarning('2572-SD', form2572),
    ...claims.map((claim) => (claim.form ? millesimeWarning('2573-SD', claim.form) : null)),
    rci ? millesimeWarning('2069-RCI-SD', rci) : manual.patronage?.form ? millesimeWarning('2069-RCI-SD', manual.patronage.form) : null,
    ...schedule.items.map((item) => (item.releve ? millesimeWarning('2571-SD', item.releve) : null)),
    carryBackForm?.millesime ? millesimeWarning('2039-SD', carryBackForm.millesime) : null,
  ].filter((w, i, all): w is string => w !== null && all.indexOf(w) === i)
  // Gains of mergers, contributions and splits on depreciable assets typed on the 2059-B-SD (cadre B): the part still deferred
  const answers = parseStoredLiasseAnswers(liasseNote?.liasseAnswers)
  const contributionGains = {
    typed: answered(answers, 'contributionGains2059B'),
    cents: CONTRIBUTION_GAIN_ROWS.reduce((sum, r) => sum + Math.max(centsAt(answers, 'contributionGains2059B', r.id, 'netGain') - centsAt(answers, 'contributionGains2059B', r.id, 'previously') - centsAt(answers, 'contributionGains2059B', r.id, 'reintegrated'), 0), 0),
  }
  const grossAssets = grossAssetsCents(accounts)
  const checks = corporateTaxChecks({
    closingDate: fy.endDate,
    drafts: { count: draftCount, numbers: drafts.map((x) => x.entryNumber) },
    unreconciled: { count: unreconciled._count._all, totalCents: Math.abs(cents(unreconciled._sum.amount)) },
    yearInProgress: today <= fy.endDate,
    unanswered,
    deficitsKnown: deficitsOpeningCents !== null,
    otherDividendsCents: Math.max(dividends761 - qualifyingCents, 0),
    unreachableSubsidiaries: group.unreachable,
    receptionsCents: Math.max(sumWhere(accounts, (code) => code.startsWith('6257')), 0),
    // 6954 « Impôts dus à l'étranger » (PCG art. 1121-1, `pcgAccount` through `listedAccount`)
    foreignTaxCents: sumWhere(accounts, (code) => code.startsWith(FOREIGN_TAX_ACCOUNT)),
    // 698 « Intégration fiscale » (PCG art. 1221-69, `Pcg_1221_69.integrationFiscale`)
    taxGroupCents: sumWhere(accounts, (code) => code.startsWith(String(Pcg_1221_69.integrationFiscale({ natureIn: Pcg_1221_69.Nature.Charge(UNIT) }).compte))),
    acomptes: { recordedCents: paidCents, bookedCents: acomptesBookedCents },
    nonProfessionalAssets: nonProfessionalAssetsTest({ endDate: fy.endDate, accounts, rentsIn706: context.company.legalType === 'SCI' }),
    nonProfessionalAssetsTax: assetsTax,
    provisionNotices: provisions.notices,
    goodwill: {
      deductibleLabels: goodwillLines.deductible.map((a) => a.label),
      unmatchedBookedCents: goodwill.assets.length === 0 ? goodwill.bookedCents : 0,
      window: goodwillWindow(fy.endDate),
    },
    scs: context.company.legalType === 'SCS',
    acomptesCoverTax: today <= fy.endDate && mayStopAcomptes(paidCents, computation.corporateTaxCents, today),
    carryBack: computation.carryBack ? { ...computation.carryBack, bookedCents: carryBackBookedCents, deficitCents: Math.max(-computation.resultBeforeDeficitsCents, 0) } : null,
    creditsLostCents: computation.creditsLostCents,
    patronage: manual.patronage,
    vehicles: {
      assetsCents: Math.max(sumWhere(accounts, (code) => code.startsWith('2182')), 0),
      taxBookedCents: Math.max(sumWhere(accounts, (code) => code.startsWith('63514')), 0),
      registered: registered.length,
      leased: vehicleDepreciation.leased,
      notComputed: vehicleDepreciation.notComputed,
    },
    partnerInterestCents: interestBookedCents,
    partnerInterestComputed: interest.result !== null,
    interestLimits: interest.limits,
    partnerLimitRateKnown: interest.rateBp !== null,
    article39Waivers: manual.article39Waivers,
    acompteCreditsLeftCents: schedule.creditsLeftCents,
    largeCompanyFloorPercent: schedule.lastAcompteFloorPercent,
    otherMillesimes,
    exceptional: computation.exceptionalContribution
      ? { result: computation.exceptionalContribution, schedule: computation.exceptionalContribution.liable ? exceptionalContributionSchedule(fy.endDate, computation.exceptionalContribution.contributionCents, { estimate: facts.exceptionalEstimate ?? null, paidCents: manual.exceptionalAdvancePaidCents }) : null, advancePaidCents: manual.exceptionalAdvancePaidCents }
      : null,
    research: manual.research ? { credit: manual.research, use: computation.research } : null,
    familyCreditTypedCents: manual.familyCreditTypedCents,
    foreignExpenses,
    cessation,
    activity: previousFy && previousAccounts && previousSig
      ? (() => {
          const before = headcountOf(previousFy, previousAccounts)
          const after = headcountOf(fy, accounts)
          const known = before !== null && after !== null
          return {
            before: { turnoverCents: Math.max(previousSig.chiffreAffairesCents, 0), headcount: known ? before : 0, grossFixedAssetsCents: grossFixedAssetsCents(previousAccounts) },
            after: { turnoverCents: Math.max(sig.chiffreAffairesCents, 0), headcount: known ? after : 0, grossFixedAssetsCents: grossFixedAssetsCents(accounts) },
            headcountKnown: known,
            operation: facts.activityOperation ?? null,
          }
        })()
      : null,
    deferredGains: contributionGains.typed || manual.transferredDeficitsCents > 0
      ? { contributionGainsCents: contributionGains.cents, transferredDeficits: manual.transferredDeficitsCents > 0, returnDueOn: liasse?.legalDate ?? liasseLegalDate(fy.endDate) }
      : null,
    international: { facts: international, context: { startDate: fy.startDate, closingDate: fy.endDate, turnoverCents: sig.chiffreAffairesCents, grossAssetsCents: grossAssets } },
  })

  const view: CorporateTaxView = {
    today,
    status: 'ready',
    fiscalYears: years,
    fiscalYear: option,
    regime,
    formTitle: FORM_TITLES[regime],
    duration,
    computation,
    answers: {
      capitalPaidUp: { value: capitalPaidUp, from: row?.capitalPaidUp != null ? 'answer' : capitalFromBooks !== null ? 'books' : null },
      naturalPersons75: { value: naturalPersons75, from: row?.naturalPersons75 != null ? 'answer' : fromShareholders !== null ? 'shareholders' : null },
      shareholders: { naturalBp, totalBp, complete },
    },
    deficits: { openingTypedCents: typedOpening, history },
    manualLines,
    facts,
    foreignExpenses,
    international,
    grossAssetsCents: grossAssets,
    turnoverCents: sig.chiffreAffairesCents,
    participation: manual.participation,
    patronage: manual.patronage,
    form2069Rci: rci,
    form2069A: form2069A(fy.endDate, manualLines),
    familyCredit: manual.family,
    overseasCredits: overseas,
    nonProfessionalAssets: { facts: assetsFacts, tax: assetsTax },
    parentSubsidiary: parent.qualifying,
    carryBackForm,
    article39Waivers: manual.article39Waivers,
    vehicles: { count: registered.length, depreciation: vehicleDepreciation },
    partnerInterest: interest,
    sumptuaryCents,
    refundClaims: claims,
    checks,
    reliable: isReliable(checks),
    balance: {
      deadline: solde ? { date: solde.date, legalDate: solde.legalDate, id: solde.id } : null,
      acomptesPaid,
      paidCents,
      paidFrom,
      balanceCents,
      acomptesBookedCents,
      form: form2572,
      contributionsPaid: { ...contributions, rentalCents: rentalTyped ? 0 : contributions.rentalCents },
      paidOnline: paidOnline(solde?.legalDate ?? addMonthsEom(fy.endDate, 4)),
    },
    rentalIncome,
    acomptes: { ...schedule, exercice: next, drafts: acompteDrafts },
    liasse: liasse ? { date: liasse.date, legalDate: liasse.legalDate } : null,
    charge,
    filing,
    notFromTheBooks: notFromTheBooks(fy.endDate),
    sources: sourcesFor(regime, fy.endDate),
  }
  return { view, fiscalYear: fy, nextFiscalYear: nextFy }
}

/** GET /api/companies/[id]/corporate-tax: the worksheet of a fiscal year (the one due next by default). */
export async function loadCorporateTax(companyId: string, query: CorporateTaxQuery, options: BuildOptions = {}): Promise<CorporateTaxView> {
  return (await buildCorporateTax(companyId, query, options)).view
}

/**
 * The estimate the simple home shows ("Impôt sur les sociétés estimé"):
 * the tax of the fiscal year from its entries so far, as the worksheet
 * computes it, without the subsidiaries' dividends (no group access there).
 * Null when the company is not subject to IS or nothing can be computed.
 */
export async function estimateCorporateTax(companyId: string, fiscalYearId: string, now?: Date): Promise<{ totalCents: number; reducedRate: boolean } | null> {
  let built: BuiltCorporateTax
  try {
    built = await buildWorksheet(companyId, { fiscalYearId }, { now, access: null })
  } catch (error) {
    if (error instanceof LawNotHeldError) return null
    throw error
  }
  const { view } = built
  if (view.status !== 'ready' || !view.computation) return null
  return { totalCents: Math.max(view.computation.totalCents, 0), reducedRate: view.computation.reducedRate.applied }
}

/**
 * The global amount of the expenses of CGI art. 39, 4 of a fiscal year, as
 * its worksheet computes it (`sumptuaryCents`), for the approval of the
 * accounts (art. 223 quater). Null when the company is not subject to IS
 * or the worksheet cannot be computed.
 */
export async function sumptuaryExpensesOf(companyId: string, fiscalYearId: string, now?: Date): Promise<number | null> {
  try {
    const { view } = await buildWorksheet(companyId, { fiscalYearId }, { now, access: null })
    return view.status === 'ready' ? view.sumptuaryCents : null
  } catch (error) {
    if (error instanceof LawNotHeldError) return null
    throw error
  }
}

/**
 * The taxable result of a fiscal year as the relevé 2067-SD asks it (notice
 * 9: the result declared, the deficits of earlier exercices it set off): the
 * recorded return when there is one, else the worksheet. Null when the
 * company is not subject to IS or the worksheet cannot be computed.
 */
export async function taxResultOf(companyId: string, fiscalYearId: string, now?: Date): Promise<{ resultCents: number; priorDeficitsSetOffCents: number } | null> {
  try {
    const { view } = await buildWorksheet(companyId, { fiscalYearId }, { now, access: null })
    if (view.filing) return { resultCents: view.filing.resultBeforeDeficitsCents - view.filing.deficitsImputedCents, priorDeficitsSetOffCents: view.filing.deficitsImputedCents }
    if (view.status !== 'ready' || !view.computation) return null
    const c = view.computation
    return { resultCents: c.resultBeforeDeficitsCents - c.deficits.imputedCents, priorDeficitsSetOffCents: c.deficits.imputedCents }
  } catch (error) {
    if (error instanceof LawNotHeldError) return null
    throw error
  }
}
