/**
 * Loads what the deadline engine needs for one company (regimes, legal form,
 * fiscal years, settings, recorded approvals) in four bounded queries, then runs the pure
 * engine (lib/deadlines/engine.ts). Used by GET /api/deadlines (the
 * Échéances page) and by the "deadlines" source of the dashboard.
 *
 * Every query is scoped by the company the route resolved.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { addIsoDays, calendarDayOf, lastDayOfMonth } from '@/lib/utils/date'
import { todayParis } from '@/lib/accounting/entry-date'
import { loadBusinessTransfers } from '@/lib/fixed-assets/business-transfers.service'
import { parseCents } from '@/lib/utils/money'
import { parsePayrollTaxData } from '@/lib/payroll-tax/schemas'
import { loadRegisterData, ownerPeriods } from '@/lib/registers/register-data'
import { CHANGE_LABELS, type ChangeKind } from '@/lib/company-changes/kinds'
import { loadSubscriptionStates, MAX_CHANGES } from '@/lib/company-changes/load-company-changes.service'
import { loadYearBalances } from '@/lib/accounting/fiscal-year-closure/ledger'
import { CLOSING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { approvalFormOf, equityBelowHalfCapital, equityFromBalances, type EquityAlert } from '@/lib/approval/equity'
import { computeDeadlines, missingVatRegime, type DeadlineApproval, type DeadlineCompany, type DeadlineDividends, type DeadlineEInvoicing, type DeadlineFiscalYear, type DeadlineNonResidentWithholding } from './engine'
import { eInvoicingCalendar } from '@/lib/e-invoicing/law-missing'
import { reportingRegime } from '@/lib/e-invoicing/e-reporting'
import { parseEInvoicingSettings } from '@/lib/e-invoicing/settings'
import { form2777Months } from '@/lib/dividends/rules'
import { MAX_DISTRIBUTIONS, MAX_PAYMENTS, PAYMENT_SELECT, paymentOf } from '@/lib/dividends/rows'
import { beneficiariesByKey } from '@/lib/dividends/schemas'
import { loadFeesReturnYears, loadGeneralExpensesStatuses } from '@/lib/general-expenses/deadline-facts.service'
import { loadLoanReturnYears } from '@/lib/loans/load-loans.service'
import { loadDecloyerYears, loadRealEstateDeadlines } from '@/lib/premises/load-premises.service'
import { loadRegistrationDeadlines } from '@/lib/registration-duties/load-registration-deadlines.service'
import type { RegistrationDeadline } from '@/lib/registration-duties/rules'
import { equityDeadlines, type EquityDeadline } from '@/lib/payroll/equity-gains'
import { loadEquityGainFacts } from '@/lib/payroll/equity-gains.service'
import { loadInternationalDeadlines } from '@/lib/corporate-tax/international-deadlines.service'
import type { InternationalDeadline } from '@/lib/corporate-tax/international'
import { loadNonProfessionalAssetsDeadlines } from '@/lib/corporate-tax/non-professional-assets-deadlines.service'
import type { NonProfessionalAssetsDeadline } from '@/lib/corporate-tax/non-professional-assets'
import { loadAnnualPayrollDeadlines } from '@/lib/payroll/annual/annual.service'
import type { AnnualPayrollDeadline } from '@/lib/payroll/annual/obligations'
import { loadProvisionalDocumentDeadlines, type ProvisionalDocumentDeadline } from '@/lib/approval/provisional-documents.service'
import type { RealEstateDeadline } from '@/lib/premises/rules'
import { loadOtherTaxDeadlines } from '@/lib/other-taxes/load-other-taxes.service'
import { loadTgapDeadlines } from '@/lib/other-taxes/tgap.service'
import type { TgapDeadline } from '@/lib/other-taxes/tgap'
import { loadIferDeadlines } from '@/lib/local-taxes/ifer.service'
import type { IferDeadline } from '@/lib/local-taxes/ifer'
import type { OtherTaxDeadline } from '@/lib/other-taxes/rules'
import { cfeDeadlineFacts, loadCfePremises, type CfeDeadlineFacts } from '@/lib/local-taxes/load-cfe-facts.service'
import { loadCvaeDeadlineFacts, type CvaeYearFacts } from '@/lib/local-taxes/cvae-deadline-facts.service'
import { loadVehicleTaxYears } from '@/lib/corporate-tax/vehicle-register.service'
import { loadVigilanceDeadlines } from '@/lib/vigilance/load-vigilance.service'
import { loadDsnEventDeadlines, loadDsnMonths, type DsnEventFact, type DsnMonthFact } from '@/lib/payroll/dsn/deadline-facts.service'
import type { StatementStatus } from '@/lib/general-expenses/rules'
import { OVERDUE_DAYS } from './relative'
import { RULE_LIST } from './rules'
import { parseDeadlineSettings, type DeadlineSettings } from './settings'
import type { DeadlineRule } from './types'
import { Prisma } from '@prisma/client'
import { trackDeadlines } from '@/lib/declarations/load-declaration-statuses.service'
import { SELF_ASSESSED_DUE_ACCOUNTS } from '@/lib/invoices/self-assessed-accounts'
import { NON_RESIDENT_WITHHOLDING_ACCOUNT } from '@/lib/invoices/non-resident-withholding'
import type { TrackedDeadline } from '@/lib/declarations/status'
import { loadFranchiseCheck } from '@/lib/vat-returns/franchise-check.service'
import { loadVatInstalmentFacts } from '@/lib/vat-returns/instalments.service'
import { loadEuStatementMonths, loadForeignVatByYear } from '@/lib/vat-returns/eu-statements.service'
import { loadOssDeadlineQuarters } from '@/lib/vat-returns/oss-return.service'
import type { VatInstalmentFacts } from '@/lib/vat-returns/instalments'
import { lateFactsOf, lateObligationsFrom } from '@/lib/late-obligations/assess'

/** Fiscal years and regime rows read at most (a company has a few dozen in a lifetime). */
const MAX_FISCAL_YEARS = 100
const MAX_LOCAL_TAX_YEARS = 100
const MAX_REGIME_ROWS = 200

/** The widget looks this far ahead... */
export const WIDGET_HORIZON_DAYS = 60
/** ...and keeps deadlines missed this recently, shown as late. */
export const WIDGET_OVERDUE_DAYS = OVERDUE_DAYS

const day = (value: Date) => calendarDayOf(value) as string

/** The "filed online" answer of an approval (lib/approval/schemas.ts), null when not given. */
function filedOnlineOf(details: unknown): boolean | null {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return null
  const value = (details as Record<string, unknown>).filedOnline
  return typeof value === 'boolean' ? value : null
}

/** The "sauvegarde or redressement judiciaire" answer of the approval pack (details JSON), false when absent. */
function safeguardOf(details: unknown): boolean {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return false
  return (details as Record<string, unknown>).safeguardProceedings === true
}

export interface CompanyContext {
  company: DeadlineCompany
  fiscalYears: Array<DeadlineFiscalYear & { year: number; isClosed: boolean }>
  settings: DeadlineSettings
  /** Approval and filing days recorded in the approval pack (lib/approval), by fiscal year id. */
  approvals: Record<string, DeadlineApproval>
  /** CFE avis entered on the local taxes page (lib/local-taxes), by calendar year. */
  localTaxes: Array<{ year: number; cfeTotalCents: number | null; cfeAcompteCents: number | null }>
  /** Total CFE by year, for the acompte rule of the engine (CGI art. 1679 quinquies). */
  cfeAmounts: Record<number, number>
  /** VAT instalments of the réel simplifié by calendar year: line 57 known, credit of line 52, reductions (lib/vat-returns/instalments.service.ts). */
  vatInstalmentFacts: Record<number, VatInstalmentFacts>
  /** Declarations 1447-C and 1447-M the premises call for (lib/local-taxes/establishments.ts). */
  cfeDeclarations: CfeDeadlineFacts['cfeDeclarations']
  /** Years whose CFE acompte cannot be due on the minimum base alone (lib/local-taxes/cfe-check.ts). */
  cfeInstalmentNotDueYears: number[]
  /** What the books say of the CVAE of each year: 1330 due, CVAE due, instalments due (lib/local-taxes/cvae-deadline-facts.service.ts). */
  cvaeFacts: Record<number, CvaeYearFacts>
  /** An establishment is an organisme de formation (bilan pédagogique et financier). */
  trainingOrganisation: boolean
  /** Taxe sur les salaires as last saved, by calendar year (lib/payroll-tax). */
  payrollTax: Record<number, { liable: boolean; frequency: 'monthly' | 'quarterly' | 'annual'; dueCents: number; known: boolean; annualTaxCents: number | null; association: boolean; event: { kind: 'transfer_or_end' | 'death'; date: string } | null }>
  /** Distributions and payments of dividends (lib/dividends): payment within nine months, 2777, IFU. */
  dividends: DeadlineDividends
  /** Withholdings at source booked on purchases from suppliers with no establishment in France (2494-SD, CGI art. 1671 A). */
  nonResidentWithholdings: DeadlineNonResidentWithholding[]
  /** Status of the relevé des frais généraux (2067) of each exercice, by fiscal year id (lib/general-expenses). */
  generalExpenses: Record<string, StatementStatus>
  /** Calendar years with a supplier billed above the DAS2 threshold (lib/general-expenses/deadline-facts.service.ts). */
  feesReturnYears: number[]
  /** Calendar years whose 2062 is due or to check (lib/loans). */
  loanReturnYears: Record<number, 'required' | 'to-check'>
  /** Years of filing whose DECLOYER is due or to check (lib/premises). */
  decloyerYears: Record<number, 'required' | 'to-check'>
  /** Deadlines of the real-estate taxes (lib/premises/rules.ts realEstateYear). */
  realEstate: RealEstateDeadline[]
  /** Deadlines of the other taxes (lib/other-taxes/rules.ts otherTaxesYear). */
  otherTaxes: OtherTaxDeadline[]
  /** Registrations of the transfers of shares, acts and purchases of a business (lib/registration-duties). */
  registrations: RegistrationDeadline[]
  /** Statements and withholdings of equity gains (lib/payroll/equity-gains.ts), 2257-SD and 2083-SD (lib/corporate-tax/international.ts). */
  lawDated: Array<EquityDeadline | InternationalDeadline | NonProfessionalAssetsDeadline | AnnualPayrollDeadline | ProvisionalDocumentDeadline | IferDeadline | TgapDeadline>
  /** Calendar years whose vehicle taxes are due (lib/corporate-tax/vehicle-register.service.ts). */
  vehicleTaxYears: number[]
  /** Open fiscal years and the day their periods are closed through (PCG art. 1031-4, lib/accounting/period-lock). */
  periodLocks: Array<{ fiscalYearId: string; startDate: string; endDate: string; lockedThrough: string | null }>
  /** Suppliers whose next document of vigilance is due (lib/vigilance). */
  vigilance: Array<{ tiersId: string; name: string; dueOn: string; missing: string[] }>
  /** Months of pay whose DSN is still to send (lib/payroll/dsn/deadline-facts.service.ts). */
  dsnMonths: DsnMonthFact[]
  /** Signalements d'évènement of the DSN still to send (lib/payroll/dsn/deadline-facts.service.ts). */
  dsnEvents: DsnEventFact[]
  /** The e-invoicing reform (lib/e-invoicing): its dates and the e-reporting the company owes. */
  eInvoicing: DeadlineEInvoicing
  beneficialOwnerChanges: Array<{ effectiveOn: string; owners: string }>
  companyChanges: Array<{ id: string; title: string; decidedOn: string }>
  unpaidCapital: Array<{ id: string; origin: 'incorporation' | 'increase'; startsOn: string; unpaidCents: number }>
  /** First taxable operation (else the creation date) and the VAT number recorded: the déclaration d'existence (CGI art. 286, I, 1°). */
  vatExistence: { startedOn: string; vatNumberRecorded: boolean } | null
  /** Requests of CGI art. 117 not answered yet (lib/tax-audit). */
  distributionInquiries: Array<{ id: string; receivedOn: string; reference: string | null }>
  /** Cash subscriptions of natural persons in the share register: the état individuel IR-PME (CGI ann. III art. 46 AI bis). */
  smeStatements: Array<{ id: string; subscriber: string; paidOn: string }>
  /** États récapitulatifs of the months whose sales hold intra-EU supplies or services taxed at the customer's (lib/vat-returns/eu-statements.service.ts). */
  euStatements: Array<{ statement: 'goods' | 'services'; month: string; dueDate: string; customers: number }>
  /** VAT of another member state on the purchase invoices, by calendar year (CGI art. 289 D). */
  foreignVatByYear: Array<{ year: number; vatCents: number }>
  /** Quarters of the one-stop shop returns, from the first sale booked with another member state's VAT (lib/vat-returns/oss-return.service.ts). */
  ossQuarters: Array<{ quarter: string; vatCents: number }>
  /** Transfers of a universality recorded with a sale of fixed asset, the last first (lib/fixed-assets/business-transfers.service.ts). */
  businessTransfers: Array<{ day: string; beneficiaryContinues: boolean }>
}

/**
 * The e-invoicing facts of the calendar: the dates of the category the user
 * chose, or of a PME (the later dates) until the user chooses it on the
 * page Facturation électronique, which computes it from the books; whether
 * the company sells to customers without a SIREN (consumers, abroad: data to
 * report) and services with VAT on receipts (payment data).
 */
async function loadEInvoicingFacts(companyId: string, company: { vatRegime: string | null; servicesVatOnDebits: boolean; eInvoicingSettings: unknown; deadlineSettings: unknown }): Promise<DeadlineEInvoicing> {
  const settings = parseEInvoicingSettings(company.eInvoicingSettings)
  const calendar = eInvoicingCalendar({ asOf: todayParis(), category: settings.category ?? 'pme', singleTaxableMember: settings.singleTaxableMember })
  const franchise = company.vatRegime === 'franchise'
  const [reportable, services] = await Promise.all([
    prisma.invoice.findFirst({ where: { companyId, direction: 'SALE', buyerSiren: null, tiers: { siren: null } }, select: { id: true } }),
    franchise || company.servicesVatOnDebits ? null : prisma.invoice.findFirst({ where: { companyId, direction: 'SALE', lines: { some: { nature: 'SERVICES', vatRateBp: { gt: 0 } } } }, select: { id: true } }),
  ])
  return {
    receptionFrom: calendar.receptionFrom,
    issuanceFrom: calendar.issuanceFrom,
    eReportingFrom: calendar.eReportingFrom,
    regime: reportingRegime({ vatRegime: company.vatRegime, quarterlyCa3: parseDeadlineSettings(company.deadlineSettings).vatCa3Frequency === 'quarterly' }),
    transactions: reportable !== null,
    payments: services !== null,
  }
}

/** The dividend facts of the calendar: what each distribution voted and paid, the months of a 2777, the years of an IFU. */
async function loadDividendFacts(companyId: string): Promise<DeadlineDividends> {
  const [distributions, payments] = await Promise.all([
    prisma.dividendDistribution.findMany({
      where: { companyId },
      orderBy: { decidedOn: 'asc' },
      take: MAX_DISTRIBUTIONS,
      select: { id: true, decidedOn: true, totalAmount: true, beneficiaries: true, fiscalYear: { select: { endDate: true } } },
    }),
    prisma.dividendPayment.findMany({ where: { companyId }, orderBy: { paidOn: 'asc' }, take: MAX_PAYMENTS, select: PAYMENT_SELECT }),
  ])
  const recorded = payments.map(paymentOf)
  const paid = new Map<string, number>()
  const last = new Map<string, string>()
  for (const p of recorded) {
    paid.set(p.distributionId, (paid.get(p.distributionId) ?? 0) + p.grossCents)
    if ((last.get(p.distributionId) ?? '') < p.paidOn) last.set(p.distributionId, p.paidOn)
  }
  return {
    distributions: distributions.map((d) => ({
      id: d.id,
      closing: day(d.fiscalYear.endDate),
      decidedOn: day(d.decidedOn),
      totalCents: parseCents(d.totalAmount.toString()) ?? 0,
      paidCents: paid.get(d.id) ?? 0,
      lastPaidOn: last.get(d.id) ?? null,
    })),
    forms2777: form2777Months(recorded, beneficiariesByKey(distributions)).map((f) => ({ month: f.month, totalCents: f.totalCents })),
    ifuYears: [...new Set(recorded.map((p) => Number(p.paidOn.slice(0, 4))))].sort(),
  }
}

/** "2026-03-31": the last day of the month of a day. */
const monthEndOf = (day: string) => `${day.slice(0, 7)}-${String(lastDayOfMonth(Number(day.slice(0, 4)), Number(day.slice(5, 7)))).padStart(2, '0')}`

/** Purchase invoices with a withholding at source read for the 2494-SD, latest first. */
const MAX_WITHHOLDING_INVOICES = 2_000

/**
 * The withholdings at source booked on purchases from suppliers with no
 * establishment in France (post-invoice.service.ts: credited to 4425 in the
 * invoice's entry), each with its supplier and the day of the invoice, and
 * those of CGI art. 182 A on the payslips of employees domiciled abroad,
 * each with its employee and the day the pay is paid, for the 2494-SD of
 * each quarter (CGI art. 1671 A).
 */
async function loadNonResidentWithholdings(companyId: string): Promise<DeadlineNonResidentWithholding[]> {
  const root = NON_RESIDENT_WITHHOLDING_ACCOUNT.root
  const rows = await prisma.invoice.findMany({
    where: { companyId, direction: 'PURCHASE', entry: { lines: { some: { account: { code: { startsWith: root } } } } } },
    orderBy: { issueDate: 'desc' },
    take: MAX_WITHHOLDING_INVOICES,
    select: { tiersId: true, issueDate: true, entry: { select: { lines: { where: { account: { code: { startsWith: root } } }, select: { debit: true, credit: true } } } } },
  })
  const invoices = rows.flatMap((row) => {
    const cents = (row.entry?.lines ?? []).reduce((sum, l) => sum + (parseCents(l.credit.toString()) ?? 0) - (parseCents(l.debit.toString()) ?? 0), 0)
    return cents > 0 ? [{ day: calendarDayOf(row.issueDate) as string, beneficiaryId: row.tiersId, cents }] : []
  })
  // The withholding of CGI art. 182 A on the pay of employees domiciled abroad (lib/payroll/compute-payslip.ts), on the day the pay is paid
  const payslips = await prisma.payslip.findMany({
    where: { companyId, withholding: { gt: 0 }, detail: { path: ['withholdingKind'], equals: 'non-resident' } },
    orderBy: { payrollPeriod: { month: 'desc' } },
    take: MAX_WITHHOLDING_INVOICES,
    select: { employeeId: true, withholding: true, payrollPeriod: { select: { month: true, paymentDate: true } } },
  })
  const pay = payslips.map((p) => ({
    day: calendarDayOf(p.payrollPeriod.paymentDate) ?? monthEndOf(calendarDayOf(p.payrollPeriod.month) as string),
    beneficiaryId: `employee:${p.employeeId}`,
    cents: parseCents(p.withholding.toString()) ?? 0,
  }))
  return [...invoices, ...pay]
}

/**
 * The approved fiscal years whose accounts show capitaux propres below half
 * the share capital (C. com. L223-42, L225-248). Only years still within a
 * year of their restoration deadline are read: one balance query each.
 */
async function equityBelowHalfYears(
  companyId: string,
  company: { legalType: string | null; shareCapital: { toString(): string } | null },
  fiscalYears: Array<{ id: string; startDate: Date; endDate: Date }>,
  approvals: Array<{ fiscalYearId: string; approvedOn: Date | null; details?: unknown }>,
): Promise<Map<string, EquityAlert>> {
  const form = approvalFormOf(company.legalType)
  if (!form || form === 'SCI') return new Map()
  const horizon = addIsoDays(todayParis(), -366 * 4)
  const candidates = approvals.flatMap((a) => {
    const fy = fiscalYears.find((y) => y.id === a.fiscalYearId)
    // The articles do not apply to a company in sauvegarde or redressement judiciaire (answer of the approval pack)
    return fy && a.approvedOn && day(fy.endDate) >= horizon ? [{ fy, approvedOn: day(a.approvedOn), safeguard: safeguardOf(a.details) }] : []
  })
  const spans = fiscalYears.map((y) => ({ startDate: day(y.startDate), endDate: day(y.endDate) }))
  const recorded = company.shareCapital === null ? null : parseCents(company.shareCapital.toString())
  const below = await Promise.all(
    candidates.map(async ({ fy, approvedOn, safeguard }) => {
      const rows = await loadYearBalances(prisma, companyId, fy.id, { excludeJournalCodes: [CLOSING_JOURNAL.code] })
      const { equityCents, capitalCents } = equityFromBalances(rows, day(fy.endDate))
      const alert = equityBelowHalfCapital({
        form,
        capitalCents: recorded ?? (capitalCents > 0 ? capitalCents : null),
        equityCents,
        fiscalYear: { startDate: day(fy.startDate), endDate: day(fy.endDate) },
        approvedOn,
        followingYears: spans,
        inSafeguardOrReceivership: safeguard,
      })
      return alert ? ([fy.id, alert] as const) : null
    }),
  )
  return new Map(below.filter((entry): entry is readonly [string, EquityAlert] => entry !== null))
}

/** The changes of the beneficial owners (lib/registers): every period after the first one Kledg knows. */
async function loadBeneficialOwnerChanges(companyId: string): Promise<Array<{ effectiveOn: string; owners: string }>> {
  const today = todayParis()
  const data = await loadRegisterData(prisma, companyId, today)
  if (data.movements.length === 0 && data.controls.length === 0) return []
  return ownerPeriods(data, today)
    .slice(1)
    .map((p) => ({ effectiveOn: p.effectiveOn, owners: p.owners.map((o) => o.name).join(', ') || 'aucun' }))
}

/** The changes of the company and its cash capital not fully paid up (lib/company-changes). */
async function loadCompanyChangeFacts(companyId: string): Promise<Pick<CompanyContext, 'companyChanges' | 'unpaidCapital'>> {
  const [changes, subscriptions] = await Promise.all([
    prisma.companyChange.findMany({ where: { companyId }, orderBy: { decidedOn: 'asc' }, take: MAX_CHANGES, select: { id: true, kind: true, decidedOn: true } }),
    loadSubscriptionStates(prisma, companyId),
  ])
  return {
    companyChanges: changes.map((c) => ({ id: c.id, title: CHANGE_LABELS[c.kind as ChangeKind] ?? 'Modification', decidedOn: c.decidedOn.toISOString().slice(0, 10) })),
    unpaidCapital: subscriptions.map((s) => ({ id: s.id, origin: s.origin, startsOn: s.startsOn, unpaidCents: s.unpaidCents })),
  }
}

/**
 * The facts of the déclaration d'existence, of the requests of CGI art. 117
 * still to answer and of the états individuels IR-PME: the cash
 * subscriptions of natural persons inscribed in the share register
 * (subscriptions, and the opening of the register on the creation date).
 */
async function loadTaxStateFacts(companyId: string, company: { foundationDate: Date | null; vatActivityStartedOn: Date | null; vatNumber: string | null }): Promise<Pick<CompanyContext, 'vatExistence' | 'distributionInquiries' | 'smeStatements'>> {
  const foundation = company.foundationDate ? day(company.foundationDate) : null
  const [inquiries, movements] = await Promise.all([
    prisma.distributionInquiry.findMany({ where: { companyId, answeredOn: null }, orderBy: { receivedOn: 'asc' }, take: MAX_CHANGES, select: { id: true, receivedOn: true, reference: true } }),
    prisma.shareMovement.findMany({
      where: { companyId, kind: { in: ['subscription', 'opening'] }, to: { type: 'PHYSICAL' } },
      orderBy: { number: 'asc' },
      take: MAX_CHANGES,
      select: { id: true, kind: true, date: true, to: { select: { name: true, person: { select: { firstName: true, name: true } } } } },
    }),
  ])
  const startedOn = company.vatActivityStartedOn ? day(company.vatActivityStartedOn) : foundation
  return {
    vatExistence: startedOn ? { startedOn, vatNumberRecorded: Boolean(company.vatNumber?.trim()) } : null,
    distributionInquiries: inquiries.map((r) => ({ id: r.id, receivedOn: day(r.receivedOn), reference: r.reference })),
    smeStatements: movements
      .filter((m) => m.kind === 'subscription' || (foundation !== null && day(m.date) === foundation))
      .map((m) => ({ id: m.id, subscriber: m.to?.person ? `${m.to.person.firstName} ${m.to.person.name}`.trim() : (m.to?.name ?? 'Associé'), paidOn: day(m.date) })),
  }
}

/** What the engine needs for one company; also read by the VAT return worksheet (lib/vat-returns). */
export async function loadDeadlineContext(companyId: string): Promise<CompanyContext> {
  const [company, fiscalYears, history, approvals, localTaxes, trainingEstablishments, payrollRows] = await Promise.all([
    prisma.company.findUnique({
      where: { id: companyId },
      select: { legalType: true, siren: true, address: { select: { postalCode: true } }, vatRegime: true, isVatExempt: true, partialVatDeduction: true, corporateTaxRegime: true, foundationDate: true, liquidationStartedOn: true, vatActivityStartedOn: true, vatActivityEndedOn: true, cessationKind: true, cessationPublishedOn: true, vatNumber: true, deadlineSettings: true, shareCapital: true, servicesVatOnDebits: true, eInvoicingSettings: true },
    }),
    prisma.fiscalYear.findMany({
      where: { companyId },
      orderBy: { startDate: 'asc' },
      take: MAX_FISCAL_YEARS,
      select: { id: true, year: true, startDate: true, endDate: true, isClosed: true, periodLockedThrough: true },
    }),
    prisma.taxRegimeHistory.findMany({
      where: { companyId },
      orderBy: { startDate: 'asc' },
      take: MAX_REGIME_ROWS,
      select: { regimeType: true, regime: true, startDate: true, endDate: true, isVatExempt: true, establishmentId: true },
    }),
    prisma.accountsApproval.findMany({
      where: { companyId },
      take: MAX_FISCAL_YEARS,
      select: { fiscalYearId: true, approvedOn: true, filedOn: true, details: true },
    }),
    prisma.localTaxYear.findMany({
      where: { companyId },
      orderBy: { year: 'asc' },
      take: MAX_LOCAL_TAX_YEARS,
      select: { year: true, cfeTotal: true, cfeAcompte: true },
    }),
    prisma.establishment.count({ where: { companyId, isTrainingOrganization: true } }),
    prisma.payrollTaxYear.findMany({ where: { companyId }, orderBy: { year: 'asc' }, take: MAX_LOCAL_TAX_YEARS, select: { year: true, data: true } }),
  ])
  if (!company) throw new NotFoundError('Société non trouvée')
  const [dividends, eInvoicing, beneficialOwnerChanges, generalExpenses, feesReturnYears, changeFacts, loanReturnYears, decloyerYears, vigilance, vehicleTaxYears, cfePremises, vatInstalmentFacts, dsnMonths, taxStateFacts, dsnEvents, euStatements, foreignVatByYear, ossQuarters] = await Promise.all([
    loadDividendFacts(companyId),
    loadEInvoicingFacts(companyId, company),
    loadBeneficialOwnerChanges(companyId),
    loadGeneralExpensesStatuses(companyId, fiscalYears, todayParis()),
    loadFeesReturnYears(companyId, todayParis()),
    loadCompanyChangeFacts(companyId),
    loadLoanReturnYears(companyId, todayParis()),
    loadDecloyerYears(companyId, todayParis()),
    loadVigilanceDeadlines(companyId),
    loadVehicleTaxYears(companyId, todayParis()),
    loadCfePremises(companyId),
    loadVatInstalmentFacts(companyId),
    loadDsnMonths(companyId, todayParis()),
    loadTaxStateFacts(companyId, company),
    loadDsnEventDeadlines(companyId),
    // Trade with other member states: the états récapitulatifs of the last fifteen months, the VAT of other member states of the last three years
    loadEuStatementMonths(companyId, addIsoDays(todayParis(), -460), todayParis()),
    loadForeignVatByYear(companyId, `${Number(todayParis().slice(0, 4)) - 2}-01-01`),
    // One-stop shop returns of the last fifteen months
    loadOssDeadlineQuarters(companyId, addIsoDays(todayParis(), -460), todayParis()),
  ])
  const nonResidentWithholdings = await loadNonResidentWithholdings(companyId)
  // Transfers of a universality recorded with a sale of fixed asset: the cessation when none is recorded (CGI art. 257 bis, 287, 4)
  const businessTransfers = await loadBusinessTransfers(companyId)
  const realEstate = await loadRealEstateDeadlines(companyId, todayParis())
  const registrations = await loadRegistrationDeadlines(companyId)
  const lawDated = [
    ...equityDeadlines(await loadEquityGainFacts(companyId)),
    ...(await loadInternationalDeadlines(companyId)),
    ...(await loadNonProfessionalAssetsDeadlines(companyId)),
    ...(await loadAnnualPayrollDeadlines(companyId)),
    ...(await loadProvisionalDocumentDeadlines(companyId, todayParis())),
    ...(await loadIferDeadlines(companyId)),
    ...(await loadTgapDeadlines(companyId)),
  ]
  // Equity below half the capital (lib/approval/equity.ts), for the approved years whose restoration deadline is not long past
  const belowHalf = await equityBelowHalfYears(companyId, company, fiscalYears, approvals)
  const turnover = await prisma.$queryRaw<Array<{ year: number; cents: bigint }>>`
    SELECT extract(year FROM e."date")::int AS year, round(sum(l."credit" - l."debit") * 100)::bigint AS cents
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated' AND a."code" LIKE '70%'
    GROUP BY 1
  `
  // Loi n° 2025-127, art. 38, 5° a (CGI art. 287, 3 from 2027): the thresholds compare "le chiffre d'affaires
  // majoré des acquisitions taxables", the turnover (art. 293 D) plus the amount HT of the operations for which
  // the company is liable under "les 2 à 2 decies de l'article 283" (and art. 293 A, 2; 277 A, II, 2; 298, 1, 4°).
  // Both kinds self-assessed on 4452 are in that range, as the VAT return reads them (classify.ts):
  // - the services of a supplier not established in France (art. 283, 2);
  // - the intra-Community acquisitions of goods (purchases 60 except 604, and fixed assets 2): CGI art. 283, 2 bis,
  //   "Pour les acquisitions intracommunautaires de biens imposables mentionnées à l'article 258 C, la taxe doit
  //   être acquittée par l'acquéreur" (Légifrance, version of 14 March 2026); BOI-TVA-DECLA-10-20 § 1.
  // Not the purchases of art. 283, 1, second paragraph (44528, 44576 since PCG art. 1214-44 is followed): outside
  // "2 à 2 decies". The other self-assessments are on 4452 or on sub-accounts of 4457 (self-assessed-accounts.ts).
  const foreignServices = `${SELF_ASSESSED_DUE_ACCOUNTS.foreignServices.code}%`
  const domestic = `${SELF_ASSESSED_DUE_ACCOUNTS.domestic.code}%`
  const imports = `${SELF_ASSESSED_DUE_ACCOUNTS.imports.code}%`
  const selfAssessed4457 = Prisma.sql`a."code" LIKE ${foreignServices} OR a."code" LIKE ${domestic} OR a."code" LIKE ${imports} OR a."code" LIKE ${`${SELF_ASSESSED_DUE_ACCOUNTS.art2831.code}%`}`
  const selfAssessed = await prisma.$queryRaw<Array<{ year: number; cents: bigint }>>`
    SELECT extract(year FROM e."date")::int AS year, round(sum(l."debit" - l."credit") * 100)::bigint AS cents
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated'
      AND (a."code" LIKE '6%' OR a."code" LIKE '2%')
      AND EXISTS (
        SELECT 1 FROM "entry_lines" v JOIN "accounts" va ON va."id" = v."accountId"
        WHERE v."accountingEntryId" = e."id" AND v."credit" > 0
          AND ((va."code" LIKE '4452%' AND va."code" NOT LIKE '44528%') OR va."code" LIKE ${foreignServices} OR va."code" LIKE ${domestic} OR va."code" LIKE ${imports})
      )
    GROUP BY 1
  `
  // LAW-MISSING: which accounts make the annual VAT of the Cgi_287.periodiciteCA3 / 15 000 € tests, CGI art. 287, 3 bis and PCG art. 1214-44 (collected 4457, self-assessed 4452, deducted 4456)
  // VAT of each calendar year, settlements left out (an entry touching 4455, 44567, 44581 or 44583 settles or pays a
  // return): what was collected (4457 except 44578 taxes assimilées, 44579 OSS and the self-assessed sub-accounts),
  // self-assessed (4452 and the sub-accounts of 4457 of self-assessed-accounts.ts) and deducted
  // (4456). Collected VAT tells an exempt company that made taxable operations (engine.ts, normalizeVat); the VAT
  // due, the 15 000 € test of CGI art. 287, 3 bis (2026 text).
  const vatByYear = await prisma.$queryRaw<Array<{ year: number; collected: bigint | null; selfAssessed: bigint | null; deducted: bigint | null }>>`
    SELECT extract(year FROM e."date")::int AS year,
      round(sum(l."credit" - l."debit") FILTER (WHERE a."code" LIKE '4457%' AND a."code" NOT LIKE '44578%' AND a."code" NOT LIKE '44579%' AND NOT (${selfAssessed4457})) * 100)::bigint AS collected,
      round(sum(l."credit" - l."debit") FILTER (WHERE a."code" LIKE '4452%' OR (${selfAssessed4457})) * 100)::bigint AS "selfAssessed",
      round(sum(l."debit" - l."credit") FILTER (WHERE a."code" LIKE '4456%') * 100)::bigint AS deducted
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated' AND (a."code" LIKE '4457%' OR a."code" LIKE '4452%' OR a."code" LIKE '4456%')
      AND NOT EXISTS (
        SELECT 1 FROM "entry_lines" s JOIN "accounts" sa ON sa."id" = s."accountId"
        WHERE s."accountingEntryId" = e."id" AND (sa."code" LIKE '4455%' OR sa."code" LIKE '44567%' OR sa."code" LIKE '44581%' OR sa."code" LIKE '44583%')
      )
    GROUP BY 1
  `
  // First intra-Community acquisition of goods (purchases 60 except 604, fixed assets 2) or import (44527) self-assessed
  // in each year: the monthly CA3 of CGI art. 287, 3 ter (2026 text), not the services of art. 283, 2.
  const acquisitions = await prisma.$queryRaw<Array<{ year: number; first: Date }>>`
    SELECT extract(year FROM e."date")::int AS year, min(e."date") AS first
    FROM "accounting_entries" e
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated'
      AND EXISTS (
        SELECT 1 FROM "entry_lines" v JOIN "accounts" va ON va."id" = v."accountId"
        WHERE v."accountingEntryId" = e."id" AND v."credit" > 0
          AND (va."code" LIKE '44527%' OR va."code" LIKE ${imports} OR (va."code" LIKE '4452%' AND va."code" NOT LIKE '44528%' AND EXISTS (
            SELECT 1 FROM "entry_lines" g JOIN "accounts" ga ON ga."id" = g."accountId"
            WHERE g."accountingEntryId" = e."id" AND g."debit" > 0 AND ((ga."code" LIKE '60%' AND ga."code" NOT LIKE '604%') OR ga."code" LIKE '2%')
          )))
      )
    GROUP BY 1
  `
  // Months in which import VAT (44527) was self-assessed: their return is due on the 24th (CIBS art. A161-30).
  // Bounded by the months of the company's books.
  const importMonths = await prisma.$queryRaw<Array<{ month: string }>>`
    SELECT DISTINCT to_char(e."date", 'YYYY-MM') AS month
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    WHERE e."companyId" = ${companyId} AND e."status" = 'validated' AND (a."code" LIKE '44527%' OR a."code" LIKE ${imports}) AND l."credit" > 0
  `
  const thresholdCents = new Map<number, number>()
  for (const row of [...turnover, ...selfAssessed]) thresholdCents.set(row.year, (thresholdCents.get(row.year) ?? 0) + Number(row.cents))
  const cfeFacts = cfeDeadlineFacts({
    premises: cfePremises,
    foundationYear: company.foundationDate ? company.foundationDate.getUTCFullYear() : null,
    salesCentsByYear: Object.fromEntries(turnover.map((row) => [row.year, Number(row.cents)])),
    exercices: fiscalYears.map((fy) => ({ startDate: day(fy.startDate), endDate: day(fy.endDate) })),
    today: todayParis(),
  })
  const cvaeFacts = await loadCvaeDeadlineFacts(
    companyId,
    fiscalYears.map((fy) => ({ id: fy.id, year: fy.year, startDate: day(fy.startDate), endDate: day(fy.endDate), isClosed: fy.isClosed })),
    todayParis(),
  )
  const local = localTaxes.map((row) => ({ year: row.year, cfeTotalCents: row.cfeTotal === null ? null : parseCents(row.cfeTotal), cfeAcompteCents: row.cfeAcompte === null ? null : parseCents(row.cfeAcompte) }))
  const deadlineCompany: DeadlineCompany = {
    legalType: company.legalType,
    siren: company.siren,
    postalCode: company.address?.postalCode ?? null,
    importVatMonths: importMonths.map((r) => r.month),
    vatRegime: company.vatRegime,
    isVatExempt: company.isVatExempt,
    corporateTaxRegime: company.corporateTaxRegime,
    foundationDate: company.foundationDate ? day(company.foundationDate) : null,
    liquidationStartedOn: company.liquidationStartedOn ? day(company.liquidationStartedOn) : null,
    vatActivityEndedOn: company.vatActivityEndedOn ? day(company.vatActivityEndedOn) : null,
    cessationKind: company.cessationKind === 'business-sale' || company.cessationKind === 'other-sale' || company.cessationKind === 'closure' ? company.cessationKind : null,
    cessationPublishedOn: company.cessationPublishedOn ? day(company.cessationPublishedOn) : null,
    regimeHistory: history.map((r) => ({
      regimeType: r.regimeType,
      regime: r.regime,
      startDate: day(r.startDate),
      endDate: r.endDate ? day(r.endDate) : null,
      isVatExempt: r.isVatExempt,
      establishmentId: r.establishmentId,
    })),
    // Chiffre d'affaires majoré des acquisitions taxables per calendar year: the threshold of the quarterly CA3 from 2027
    turnoverCentsByYear: Object.fromEntries(thresholdCents),
    // Chiffre d'affaires alone: the thresholds of the régime simplifié (CIBS art. L162-4 and L162-5)
    salesCentsByYear: Object.fromEntries(turnover.map((row) => [row.year, Number(row.cents)])),
    partialVatDeduction: company.partialVatDeduction,
    collectedVatCentsByYear: Object.fromEntries(vatByYear.map((r) => [r.year, Number(r.collected ?? 0)])),
    vatDueCentsByYear: Object.fromEntries(vatByYear.map((r) => [r.year, Number(r.collected ?? 0) + Number(r.selfAssessed ?? 0) - Number(r.deducted ?? 0)])),
    goodsAcquisitionFirstDayByYear: Object.fromEntries(acquisitions.map((r) => [r.year, day(r.first)])),
    exercices: fiscalYears.map((fy) => ({ startDate: day(fy.startDate), endDate: day(fy.endDate) })),
  }
  const settings = parseDeadlineSettings(company.deadlineSettings)
  // The other taxes date the return of the tax on printed advertising with the VAT regime of the calendar (vatFilingAt)
  const otherTaxes = await loadOtherTaxDeadlines(companyId, todayParis(), { company: deadlineCompany, settings })
  return {
    company: deadlineCompany,
    fiscalYears: fiscalYears.map((fy) => ({ id: fy.id, year: fy.year, startDate: day(fy.startDate), endDate: day(fy.endDate), isClosed: fy.isClosed })),
    settings,
    approvals: Object.fromEntries(
      approvals.map((a) => [
        a.fiscalYearId,
        {
          approvedOn: a.approvedOn ? day(a.approvedOn) : null,
          filedOn: a.filedOn ? day(a.filedOn) : null,
          filedOnline: filedOnlineOf(a.details),
          equityBelowHalfCapital: belowHalf.has(a.fiscalYearId),
          equityDecisionBy: belowHalf.get(a.fiscalYearId)?.decisionDeadline ?? null,
          equityRestoreBy: belowHalf.get(a.fiscalYearId)?.restoreBy,
          equityRestoreAssumed: belowHalf.get(a.fiscalYearId)?.restoreByAssumed,
          capitalReductionBy: belowHalf.get(a.fiscalYearId)?.capitalReduction?.reduceBy ?? null,
        },
      ]),
    ),
    localTaxes: local,
    cfeAmounts: Object.fromEntries(local.filter((row) => row.cfeTotalCents !== null).map((row) => [row.year, row.cfeTotalCents as number])),
    vatInstalmentFacts,
    ...cfeFacts,
    cvaeFacts,
    trainingOrganisation: trainingEstablishments > 0,
    payrollTax: Object.fromEntries(
      payrollRows.flatMap((row) => {
        const computed = parsePayrollTaxData(row.data).computed
        return computed ? [[row.year, { liable: computed.liable, frequency: computed.frequency, dueCents: computed.dueCents, known: computed.known, annualTaxCents: computed.annualTaxCents, association: computed.association, event: computed.event }]] : []
      }),
    ),
    dividends,
    nonResidentWithholdings,
    generalExpenses,
    feesReturnYears,
    loanReturnYears,
    decloyerYears,
    realEstate,
    otherTaxes,
    registrations,
    lawDated,
    vehicleTaxYears,
    vigilance,
    dsnMonths,
    dsnEvents,
    periodLocks: fiscalYears
      .filter((fy) => !fy.isClosed)
      .map((fy) => ({ fiscalYearId: fy.id, startDate: day(fy.startDate), endDate: day(fy.endDate), lockedThrough: fy.periodLockedThrough ? day(fy.periodLockedThrough) : null })),
    eInvoicing,
    beneficialOwnerChanges,
    ...changeFacts,
    ...taxStateFacts,
    euStatements,
    foreignVatByYear,
    ossQuarters,
    businessTransfers,
  }
}

// ---------------------------------------------------------------- widget

export interface DeadlinesWidgetData {
  today: string
  horizonDays: number
  overdueDays: number
  /** From WIDGET_OVERDUE_DAYS ago to WIDGET_HORIZON_DAYS ahead, in date order, with their status (docs/echeances.md). */
  deadlines: TrackedDeadline[]
  /** No VAT regime is known: the VAT deadlines cannot be listed. */
  missingRegimes: boolean
  /** Franchise en base with a ceiling exceeded (lib/vat-returns/franchise.ts): the warning, with the day VAT is due. */
  franchiseAlert?: string | null
}

export async function loadDeadlinesWidget(companyId: string, now?: Date): Promise<DeadlinesWidgetData> {
  const context = await loadDeadlineContext(companyId)
  const today = todayParis(now)
  const computed = computeDeadlines({
    ...context,
    from: addIsoDays(today, -WIDGET_OVERDUE_DAYS),
    to: addIsoDays(today, WIDGET_HORIZON_DAYS),
  })
  const deadlines = await trackDeadlines(companyId, context, computed, today)
  return {
    today,
    horizonDays: WIDGET_HORIZON_DAYS,
    overdueDays: WIDGET_OVERDUE_DAYS,
    deadlines,
    missingRegimes: missingVatRegime(context.company),
    franchiseAlert: (await loadFranchiseCheck(companyId, now))?.message ?? null,
  }
}

// ---------------------------------------------------------------- page

/** ?companyId=&fiscalYearId= ; a fiscal year of another company falls back to the current one. */
export const DeadlinesQuerySchema = z.object({
  fiscalYearId: z.string().max(64).optional(),
})
export type DeadlinesQuery = z.infer<typeof DeadlinesQuerySchema>

export interface DeadlinesView {
  today: string
  fiscalYear: { id: string; year: number; startDate: string; endDate: string; isClosed: boolean } | null
  /** Deadlines dated within the fiscal year, in date order, with their status (filed, paid, late...). */
  deadlines: TrackedDeadline[]
  /** The rules the deadlines come from, with their official sources. */
  rules: DeadlineRule[]
  settings: DeadlineSettings
  missingRegimes: boolean
  /** Franchise en base with a ceiling exceeded (lib/vat-returns/franchise.ts): the warning, with the day VAT is due. */
  franchiseAlert?: string | null
  /** Deadlines of any fiscal year missed or met late (lib/late-obligations), and those still to file or pay: the warning that links to the page Obligations en retard. */
  late?: { count: number; open: number }
}

/** The late deadlines of every fiscal year up to today (lib/late-obligations/assess.ts, the same rule as the page). */
async function countLate(companyId: string, context: CompanyContext, today: string): Promise<{ count: number; open: number }> {
  const tracked = await trackDeadlines(companyId, context, computeDeadlines({ ...context, from: lateObligationsFrom(context, today), to: today }), today)
  const facts = lateFactsOf(tracked, today)
  return { count: facts.length, open: facts.filter((f) => f.states.includes('not-filed') || f.states.includes('not-paid')).length }
}

export async function loadDeadlinesView(companyId: string, query: DeadlinesQuery, now?: Date): Promise<DeadlinesView> {
  const context = await loadDeadlineContext(companyId)
  const today = todayParis(now)
  const years = context.fiscalYears
  const fiscalYear =
    (query.fiscalYearId ? years.find((fy) => fy.id === query.fiscalYearId) : undefined) ??
    years.find((fy) => fy.startDate <= today && fy.endDate >= today) ??
    years[years.length - 1] ??
    null
  const deadlines = fiscalYear ? await trackDeadlines(companyId, context, computeDeadlines({ ...context, from: fiscalYear.startDate, to: fiscalYear.endDate }), today) : []
  const usedRules = new Set(deadlines.map((d) => d.ruleId))
  return {
    today,
    fiscalYear,
    deadlines,
    rules: RULE_LIST.filter((r) => usedRules.has(r.id)),
    settings: context.settings,
    missingRegimes: missingVatRegime(context.company),
    franchiseAlert: (await loadFranchiseCheck(companyId, now))?.message ?? null,
    late: await countLate(companyId, context, today),
  }
}
