/**
 * The VAT return worksheet of a period (docs/declarations-tva.md): Kledg
 * computes the CA3 or the CA12 from the validated entries, the user checks
 * it and files it on impots.gouv.fr. Kledg never files a return.
 *
 * Loads, in bounded queries scoped by the company:
 * - the regimes, settings and fiscal years of the deadline calendar
 *   (lib/deadlines), which decide the form and the periods;
 * - the validated entries dated in the period, their lines and, for sales
 *   invoices posted by Kledg, the invoice lines and VAT breakdown;
 * - the VAT balances before the period (credit carried on 44567, 4455 and
 *   the other VAT accounts for the checks);
 * - the drafts and bank lines of the period, the settlement entry already
 *   prepared, the filings recorded and what the user typed for the period
 *   (adjustments.ts: excise, taxes assimilées, payment group, typed lines);
 * then runs the pure modules: classify.ts, compute.ts, checks.ts.
 */

import { isOtherMillesime, millesimeLabel, millesimeWarning } from '@/lib/forms/millesime'
import type { Prisma } from '@prisma/client'
import { POSTABLE_TRANSACTION_WHERE } from '@/lib/banking/postable'
import { pendingVatOf, pendingVatRoot } from '@/lib/invoices/vat-transfer'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { deductionModeOn, provisionalCoefficientOf } from '@/lib/vat-deduction/coefficient'
import { loadFranchiseCheck } from './franchise-check.service'
import type { FranchiseCheck } from './franchise'
import { COEFFICIENT_LINE } from '@/lib/vat-deduction/rules'
import { ConflictError, ValidationError } from '@/lib/accounting/errors'
import { transactionOfCompany } from '@/lib/api/resources'
import { computeDeadlines, simplifiedThresholdNote, simplifiedThresholdWarnings, vatFilingAt } from '@/lib/deadlines/engine'
import { loadDeadlineContext } from '@/lib/deadlines/load-deadlines.service'
import { addIsoDays, calendarDayOf, todayUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { vatTerritoryOf } from '@/lib/invoices/vat-rates'
import { parseBaseLines, toComputeAdjustments, type StoredVatAdjustments } from './adjustments'
import {
  classifyEntries,
  declaredRates,
  importInferableRates,
  inferableRates,
  isAcompteCode,
  isAutoliquidationCode,
  isBalanceEntry,
  isCollectedCode,
  isCreditCarriedCode,
  isDeductibleFixedAssetsCode,
  isDeductibleOtherCode,
  isSettlementEntry,
  SETTLEMENT_REFERENCE_PREFIX,
  isToPayCode,
  type VatEntry,
  type VatInvoiceSource,
  type VatMovements,
} from './classify'
import { computeVatReturn, importsWithoutBaseBuckets, type VatReturnComputation } from './compute'
import { loadPrintedAdvertisingOfYear } from '@/lib/other-taxes/load-other-taxes.service'
import { printedAdvertisingYearOf, vehicleTaxYearOf } from './annexes'
import { loadVehicleTaxesOfYear } from '@/lib/corporate-tax/vehicle-register.service'
import { isReliable, vatChecks, type BalanceRow, type VatCheck } from './checks'
import { stockRegularisationEvents } from './stock-regularisations.service'
import { stockRegularisationChecks } from './stock-regularisation-checks'
import { ca12ImportsCheck, importsWithoutBaseCheck, importVatCheck } from './imports'
import { loadEuPeriodFacts } from './eu-statements.service'
import { FORM_TITLES, NOT_FROM_THE_BOOKS, VAT_FORMS_MILLESIME, VAT_SOURCES, type VatSource } from './forms'
import { citeAll } from '@/lib/law/text-source'
import { isRangePeriodKey } from './period-keys'
import { deadlineIdOfPeriod, listPeriods, periodOfKey, periodOfMonth, PERIOD_KEY_PATTERN, previousPeriodKey, rangePeriodsOf, type VatPeriod } from './periods'
import { settlementReference } from './settlement'
import { instalmentAdjustmentsOf } from './instalments.service'

/** Entries of one period read at most: a small company books a few hundred a month. */
const MAX_PERIOD_ENTRIES = 20_000
/** Periods offered in the selector, most recent first (five years of monthly returns). */
const MAX_PERIODS = 60
const DRAFT_NUMBERS_SHOWN = 10

export const VatReturnQuerySchema = z.object({
  period: z.string().regex(PERIOD_KEY_PATTERN, 'Période invalide : aaaa-mm, aaaa-Tn ou aaaa.').optional(),
})
export type VatReturnQuery = z.infer<typeof VatReturnQuerySchema>

export interface VatReturnPeriodOption {
  id: string
  label: string
  form: VatPeriod['form']
  start: string
  end: string
  filed: boolean
}

export interface VatFilingRecord {
  filedOn: string
  amountDueCents: number
  creditCents: number
  /** Refund of the credit requested with the return: CA3 line 26 (form 3519), CA12 line 50 (cadre VII); 0 when none. */
  refundCents: number
}

export interface VatReturnView {
  today: string
  /**
   * ready: a return computed; exempt: franchise en base or exemption, no
   * return; missing-regime: the VAT regime is not set; no-period: no
   * period to show yet (no fiscal year).
   */
  status: 'ready' | 'exempt' | 'missing-regime' | 'no-period' | 'not-covered'
  periods: VatReturnPeriodOption[]
  period: VatPeriod | null
  formTitle: string | null
  /** The deadline of the return in the calendar, when the calendar has it. */
  deadline: { date: string; legalDate: string; estimated: boolean; label: string } | null
  computation: VatReturnComputation | null
  checks: VatCheck[]
  /** No blocking check: the figures can be declared as computed. */
  reliable: boolean
  movements: Pick<VatMovements, 'entries' | 'pendingCollectedCents' | 'unidentified' | 'unhandled'> | null
  settlement: { reference: string; status: 'none' | 'draft' | 'validated'; entryId: string | null; entryNumber: string | null }
  filing: VatFilingRecord | null
  /** What the user typed for the period and the books do not hold (adjustments.ts); null when nothing is typed. */
  adjustments: StoredVatAdjustments | null
  notFromTheBooks: string[]
  sources: VatSource[]
  /** Franchise en base today: the check of the ceilings (franchise.ts), with the date the franchise ends when one is exceeded. */
  franchiseCheck: FranchiseCheck | null
  /**
   * A partly exempt company (lib/vat-deduction): its provisional coefficient
   * de taxation of the year, written on line 22A of the CA3 (25A of the
   * CA12) when it is not 100 %, and its coefficient de déduction.
   */
  deductionCoefficient: { year: number; line: string; taxationPercent: number; deductionPercent: number; source: 'previous-year' | 'estimate' | 'books-to-date' } | null
}

/** What the settlement service needs besides the view. */
export interface SettlementBasis {
  period: VatPeriod
  fiscalYear: { id: string; year: number; isClosed: boolean } | null
  periodNetByCode: Map<string, number>
  creditCarried: { cents: number; code: string }
  acomptes: { cents: number; code: string } | null
}

const day = (value: Date) => calendarDayOf(value) as string
const cents = (value: { toString(): string } | null | undefined) => parseCents(value ?? 0) ?? 0
const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

type InvoiceRow = {
  direction: string
  lines: Array<{ vatRateBp: number; totalExclTax: { toString(): string }; nature: 'GOODS' | 'SERVICES' }>
  vatBreakdown: Array<{ vatRateBp: number; baseAmount: { toString(): string }; vatAmount: { toString(): string } }>
}

const INVOICE_SELECT = {
  direction: true,
  lines: { select: { vatRateBp: true, totalExclTax: true, nature: true } },
  vatBreakdown: { select: { vatRateBp: true, baseAmount: true, vatAmount: true } },
} as const

function invoiceSource(invoice: InvoiceRow | null | undefined): VatInvoiceSource | null {
  if (!invoice || invoice.direction !== 'SALE') return null
  return {
    lines: invoice.lines.map((l) => ({ rateBp: l.vatRateBp, baseCents: cents(l.totalExclTax), nature: l.nature })),
    breakdown: invoice.vatBreakdown.map((b) => ({ rateBp: b.vatRateBp, baseCents: cents(b.baseAmount), vatCents: cents(b.vatAmount) })),
  }
}

async function loadPeriodEntries(companyId: string, period: VatPeriod): Promise<VatEntry[]> {
  const rows = await prisma.accountingEntry.findMany({
    where: { companyId, status: 'validated', date: { gte: utc(period.start), lte: utc(period.end) } },
    orderBy: [{ date: 'asc' }, { entryNumber: 'asc' }],
    take: MAX_PERIOD_ENTRIES + 1,
    select: {
      id: true,
      entryNumber: true,
      date: true,
      reference: true,
      journal: { select: { code: true } },
      lines: { select: { debit: true, credit: true, account: { select: { code: true } } } },
      invoice: { select: INVOICE_SELECT },
      vatTransfers: { select: { invoice: { select: INVOICE_SELECT } } },
    },
  })
  if (rows.length > MAX_PERIOD_ENTRIES) {
    throw new ConflictError(`La période compte plus de ${MAX_PERIOD_ENTRIES} écritures : Kledg ne prépare pas la déclaration d’un tel volume.`)
  }
  return rows.map((row) => ({
    id: row.id,
    number: row.entryNumber,
    date: day(row.date),
    journalCode: row.journal.code,
    reference: row.reference,
    lines: row.lines.map((l) => ({ code: l.account.code, debitCents: cents(l.debit), creditCents: cents(l.credit) })),
    invoice: invoiceSource(row.invoice),
    vatTransferOf: row.vatTransfers.map((t) => invoiceSource(t.invoice)).filter((s): s is VatInvoiceSource => s !== null),
  }))
}

/** Paid invoices shown at most by the check. */
const PAID_PENDING_SHOWN = 20

/**
 * Invoices whose tiers line is lettered (paid) while part of their VAT
 * waiting for the payment never moved (#121, #120): 44574 to 44571 for a
 * sale, 44588 to 44566 for a purchase. Lettered with a payment Kledg could
 * not record (one payment for several invoices).
 */
async function paidInvoicesWithPendingVat(companyId: string): Promise<string[]> {
  const paidWith = (tiersRoot: string, pendingRoot: string) => ({
    AND: [
      { entry: { lines: { some: { account: { code: { startsWith: tiersRoot } }, letteringCode: { not: null } } } } },
      { entry: { lines: { some: { account: { code: { startsWith: pendingRoot } } } } } },
    ],
  })
  const invoices = await prisma.invoice.findMany({
    where: {
      companyId,
      OR: [
        { direction: 'SALE', ...paidWith('41', pendingVatRoot('SALE')) },
        { direction: 'PURCHASE', ...paidWith('40', pendingVatRoot('PURCHASE')) },
      ],
    },
    select: {
      number: true,
      direction: true,
      entry: { select: { lines: { select: { debit: true, credit: true, account: { select: { code: true } } } } } },
      payments: { select: { vatTransferEntry: { select: { lines: { select: { debit: true, credit: true, account: { select: { code: true } } } } } } } },
    },
    orderBy: { issueDate: 'asc' },
    take: 500,
  })
  return invoices
    .filter((i) => {
      const root = pendingVatRoot(i.direction)
      const onRoot = (lines: Array<{ debit: Prisma.Decimal; credit: Prisma.Decimal; account: { code: string } }>) => lines.filter((l) => l.account.code.startsWith(root))
      const waiting = pendingVatOf(i.direction, onRoot(i.entry?.lines ?? []))
      const moved = i.payments.reduce((sum, p) => sum - pendingVatOf(i.direction, onRoot(p.vatTransferEntry?.lines ?? [])), 0)
      return waiting - moved !== 0
    })
    .slice(0, PAID_PENDING_SHOWN)
    .map((i) => i.number ?? 'sans numéro')
}

/** Fiscal years whose entries give the VAT balances before a period, as the context lists them. */
interface OpeningFiscalYear {
  id: string
  startDate: string
  isClosed: boolean
}

/**
 * Debit minus credit of the VAT accounts (445) before the period, by code.
 *
 * - The fiscal year of the period's first day: its validated entries dated
 *   before that day, and its opening entries (journal AN, whatever their
 *   day: they may be dated on the first open day, PCG art. 1031-4).
 * - The earlier fiscal years not closed yet, while the year has no opening
 *   entry: their balances are not carried forward yet (#122). The credit of
 *   a December CA3 is declared on line 22 of the January return, filed
 *   weeks before the closing. The walk stops at a closed year or at a year
 *   with its own opening entries, which already carry what came before.
 * - The settlements of earlier periods dated after the period's start
 *   (moved to the first open day of a closed period, their natural day in
 *   the date of document, BOI-BIC-DECLA-30-10-20-40 § 140): returned apart,
 *   since the period's own entries already contain them.
 */
async function openingVatBalances(
  companyId: string,
  fiscalYears: readonly OpeningFiscalYear[],
  fiscalYearId: string | null,
  start: string,
  reference: string,
): Promise<{ opening: Map<string, number>; movedSettlements: Map<string, number> }> {
  if (!fiscalYearId) return { opening: new Map(), movedSettlements: new Map() }
  const ordered = [...fiscalYears].sort((a, b) => a.startDate.localeCompare(b.startDate))
  const hasOpeningEntry = async (id: string) =>
    (await prisma.accountingEntry.count({ where: { companyId, fiscalYearId: id, status: 'validated', journal: { code: 'AN' } } })) > 0
  const earlier: string[] = []
  if (!(await hasOpeningEntry(fiscalYearId))) {
    for (let i = ordered.findIndex((fy) => fy.id === fiscalYearId) - 1; i >= 0; i--) {
      const fy = ordered[i]
      if (fy.isClosed) break
      earlier.push(fy.id)
      if (await hasOpeningEntry(fy.id)) break
    }
  }
  const [opening, moved] = await Promise.all([
    vatBalancesWhere(companyId, {
      OR: [
        { fiscalYearId, OR: [{ date: { lt: utc(start) } }, { journal: { code: 'AN' } }] },
        ...(earlier.length > 0 ? [{ fiscalYearId: { in: earlier } }] : []),
      ],
    }),
    vatBalancesWhere(companyId, {
      reference: { startsWith: SETTLEMENT_REFERENCE_PREFIX, not: reference },
      date: { gte: utc(start) },
      pieceDate: { lt: utc(start) },
    }),
  ])
  return { opening, movedSettlements: moved }
}

/** Debit minus credit of the 445 accounts on the validated entries matching `where`, by code. */
async function vatBalancesWhere(companyId: string, where: Prisma.AccountingEntryWhereInput): Promise<Map<string, number>> {
  const groups = await prisma.entryLine.groupBy({
    by: ['accountId'],
    where: {
      account: { companyId, code: { startsWith: '445' } },
      accountingEntry: { companyId, status: 'validated', ...where },
    },
    _sum: { debit: true, credit: true },
  })
  if (groups.length === 0) return new Map()
  const accounts = await prisma.account.findMany({ where: { companyId, id: { in: groups.map((g) => g.accountId) } }, select: { id: true, code: true } })
  const codeOf = new Map(accounts.map((a) => [a.id, a.code]))
  const out = new Map<string, number>()
  for (const g of groups) {
    const code = codeOf.get(g.accountId)
    if (!code) continue
    out.set(code, (out.get(code) ?? 0) + cents(g._sum.debit) - cents(g._sum.credit))
  }
  return out
}

const sumWhere = (map: Map<string, number>, test: (code: string) => boolean) => [...map.entries()].filter(([code]) => test(code)).reduce((s, [, v]) => s + v, 0)

/**
 * Net debit minus credit by code of the period's entries that are operations
 * (no opening, closing or settlement entry). The settlement Kledg prepared
 * for an earlier period and dated in this one, because that period was
 * closed (lib/accounting/period-lock/booking-day.ts), counts: the opening
 * balances do not hold it, and it clears what that period left.
 */
function periodNets(entries: VatEntry[], reference: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const entry of entries) {
    const earlierSettlement = !!entry.reference?.startsWith(SETTLEMENT_REFERENCE_PREFIX) && entry.reference !== reference
    if (isBalanceEntry(entry) || (isSettlementEntry(entry) && !earlierSettlement)) continue
    for (const l of entry.lines) out.set(l.code, (out.get(l.code) ?? 0) + l.debitCents - l.creditCents)
  }
  return out
}

/** The account a balance sits on: the code with the largest balance, else the root. */
function mainCode(map: Map<string, number>, test: (code: string) => boolean, fallback: string): string {
  const candidates = [...map.entries()].filter(([code]) => test(code)).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
  return candidates[0]?.[0] ?? fallback
}

/**
 * The period shown by default: the latest period over whose return is still
 * due (deadline today or later), else the period in progress, else the
 * latest one.
 */
function defaultPeriod(periods: VatPeriod[], deadlines: Map<string, string>, today: string): VatPeriod | undefined {
  const pending = periods.filter((p) => p.end < today && (deadlines.get(deadlineIdOfPeriod(p)) ?? '') >= today)
  if (pending.length > 0) return pending[pending.length - 1]
  return periods.find((p) => p.start <= today && p.end >= today) ?? periods[0]
}

function emptyView(today: string, status: VatReturnView['status'], periods: VatReturnPeriodOption[] = []): VatReturnView {
  return {
    today,
    status,
    periods,
    period: null,
    formTitle: null,
    deadline: null,
    computation: null,
    checks: [],
    reliable: false,
    movements: null,
    settlement: { reference: '', status: 'none', entryId: null, entryNumber: null },
    filing: null,
    adjustments: null,
    notFromTheBooks: [],
    sources: status === 'exempt' ? citeAll(today, [VAT_SOURCES.cgi293B, VAT_SOURCES.bofipFranchise]) : [],
    franchiseCheck: null,
    deductionCoefficient: null,
  }
}

async function filingsOf(companyId: string, keys: string[]): Promise<Map<string, VatFilingRecord>> {
  const rows = await prisma.vatReturnFiling.findMany({
    where: { companyId, periodKey: { in: keys } },
    select: { periodKey: true, filedOn: true, amountDue: true, creditAmount: true, refundAmount: true },
    take: keys.length,
  })
  return new Map(
    rows.map((r) => [r.periodKey, { filedOn: day(r.filedOn), amountDueCents: cents(r.amountDue), creditCents: cents(r.creditAmount), refundCents: cents(r.refundAmount) }]),
  )
}

/** What the user typed for the period (vat_return_adjustments), null when nothing. */
async function adjustmentsOf(companyId: string, period: VatPeriod): Promise<StoredVatAdjustments | null> {
  const row = await prisma.vatReturnAdjustment.findUnique({
    where: { companyId_periodKey: { companyId, periodKey: period.id } },
    select: { exciseCredit: true, exciseDue: true, assimilatedTaxes: true, groupMember: true, baseLines: true },
  })
  if (!row) return null
  const amount = (value: { toString(): string } | null) => (value === null ? null : cents(value))
  return {
    exciseCreditCents: amount(row.exciseCredit),
    exciseDueCents: amount(row.exciseDue),
    assimilatedTaxesCents: amount(row.assimilatedTaxes),
    groupMember: period.form === 'CA3' && row.groupMember,
    baseLines: parseBaseLines(period.form, row.baseLines),
  }
}

/** Days ahead the calendar is read: the return of an exercice in progress is due three months after its closing. */
const DEADLINE_HORIZON_DAYS = 500

export interface BuiltVatReturn {
  view: VatReturnView
  basis: SettlementBasis | null
}

export async function buildVatReturn(companyId: string, periodKey: string | undefined, now?: Date): Promise<BuiltVatReturn> {
  const context = await loadDeadlineContext(companyId)
  const today = day(todayUtc(now))
  const thisMonth = `${today.slice(0, 7)}-01`
  const current = periodOfMonth(context.company, context.settings, thisMonth)

  // From the first fiscal year (at most five years back) to today.
  const firstStart = context.fiscalYears[0]?.startDate ?? null
  const earliest = `${Number(today.slice(0, 4)) - 5}-01-01`
  const from = firstStart && firstStart > earliest ? firstStart : earliest
  // The CA12 of an exercice that does not end on 31 December and the start and end periods of the régime simplifié
  // (CIBS art. D162-2) are dated by the calendar, which gives their days (periods.ts, rangePeriodsOf)
  const calendar = firstStart ? computeDeadlines({ ...context, from, to: addIsoDays(today, DEADLINE_HORIZON_DAYS) }) : []
  const ranges = rangePeriodsOf(calendar).filter((p) => p.start <= today && p.end >= from)
  const periods = firstStart
    ? [...listPeriods(context.company, context.settings, from, today), ...ranges].sort((a, b) => b.start.localeCompare(a.start)).slice(0, MAX_PERIODS)
    : []

  const requested = periodKey ? periodOfKey(periodKey) : null
  if (periodKey && !periods.some((p) => p.id === periodKey)) {
    if (current === 'none' && periods.length === 0) return { view: { ...emptyView(today, 'exempt'), franchiseCheck: await loadFranchiseCheck(companyId, now) }, basis: null }
    throw new ValidationError(`Aucune déclaration de TVA pour la période ${requested?.label ?? periodKey} : choisissez une période de la liste.`)
  }
  // Réel simplifié with an exercice that does not end on 31 December and no return the calendar dates (no fiscal
  // year covers it): say so rather than show another period.
  if (!periodKey && current === 'not-covered' && ranges.length === 0) return { view: emptyView(today, 'not-covered'), basis: null }
  if (periods.length === 0) {
    const status = current === 'none' ? 'exempt' : current === 'unknown' ? 'missing-regime' : 'no-period'
    return { view: { ...emptyView(today, status), franchiseCheck: status === 'exempt' ? await loadFranchiseCheck(companyId, now) : null }, basis: null }
  }

  const deadlines = calendar.filter((d) => d.date >= periods[periods.length - 1].end)
  const dueDates = new Map(deadlines.map((d) => [d.id, d.date]))
  const period = (periodKey ? periods.find((p) => p.id === periodKey) : defaultPeriod(periods, dueDates, today)) as VatPeriod
  const index = periods.indexOf(period)
  const previousKey = periods[index + 1]?.id ?? previousPeriodKey(period)

  const fiscalYear = context.fiscalYears.find((fy) => fy.startDate <= period.start && fy.endDate >= period.start) ?? null
  const endYear = context.fiscalYears.find((fy) => fy.startDate <= period.end && fy.endDate >= period.end) ?? null
  const reference = settlementReference(period)
  const range = { gte: utc(period.start), lte: utc(period.end) }
  // NOT on a nullable column would leave out the drafts without a reference.
  const notSettlement = { OR: [{ reference: null }, { reference: { not: reference } }] }

  const [entries, openingBalances, drafts, draftCount, unreconciled, settlementEntry, filings, rejectedPosted, adjustments] = await Promise.all([
    loadPeriodEntries(companyId, period),
    openingVatBalances(companyId, context.fiscalYears, fiscalYear?.id ?? null, period.start, reference),
    prisma.accountingEntry.findMany({
      where: { companyId, status: 'draft', date: range, ...notSettlement },
      orderBy: [{ date: 'asc' }, { entryNumber: 'asc' }],
      take: DRAFT_NUMBERS_SHOWN,
      select: { entryNumber: true },
    }),
    prisma.accountingEntry.count({ where: { companyId, status: 'draft', date: range, ...notSettlement } }),
    prisma.bankTransaction.aggregate({
      // Pending, declined or reversed operations are never posted (lib/banking/postable.ts)
      where: { ...transactionOfCompany(companyId), reconciled: false, date: range, ...POSTABLE_TRANSACTION_WHERE },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.accountingEntry.findFirst({ where: { companyId, reference }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, entryNumber: true } }),
    filingsOf(companyId, [...periods.map((p) => p.id), previousKey]),
    prisma.bankTransaction.aggregate({
      where: { ...transactionOfCompany(companyId), reconciled: true, reconciledWith: { not: null }, date: range, status: { in: ['declined', 'reversed'] } },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    adjustmentsOf(companyId, period),
  ])
  // The CA12 of a calendar exercice: the credit of line 52 and the reductions typed with the instalments of the next year
  const instalments = period.form === 'CA12' && /^\d{4}$/.test(period.id) ? await instalmentAdjustmentsOf(companyId, Number(period.id) + 1) : null
  const computeAdjustments = toComputeAdjustments(period.form, adjustments)

  // A company seated in Guadeloupe, Martinique or La Réunion also sells and buys press at 1,05 % (classify.ts)
  // The rates in force at the end of the period (@kledg/law)
  const rates = declaredRates(period.end)
  const territory = vatTerritoryOf(context.company.postalCode, undefined, period.end)
  const movements = classifyEntries(entries, { rates: inferableRates(territory, rates), importRates: importInferableRates(territory, rates, period.end) })
  const { opening, movedSettlements } = openingBalances
  // The credit of the previous return, with its settlement moved into this period (#122)
  const carriedCode = mainCode(opening, isCreditCarriedCode, '44567')
  const creditCarriedCents = Math.max(sumWhere(opening, isCreditCarriedCode) + sumWhere(movedSettlements, isCreditCarriedCode), 0)
  // The refund requested with the filing (CA3 line 26, CA12 line 50) splits the credit between 44583 and 44567 (#173)
  const refundRequestedCents = filings.get(period.id)?.refundCents ?? 0
  // A CA12 keyed by its days is the last one when the month after it is no longer under the régime simplifié
  const lastReturn = isRangePeriodKey(period.id) ? vatFilingAt(context.company, context.settings, `${addIsoDays(period.end, 1).slice(0, 7)}-01`)?.form !== 'CA12' : undefined
  // The vehicle taxes of the register on the return that carries them (annexes.ts): the CA3 of December or of the
  // fourth quarter, filed in January (CIBS art. A. 421-49), the CA12 of a calendar exercice
  const vehicleYear = vehicleTaxYearOf(period)
  const vehicleTaxes = vehicleYear === null ? null : await loadVehicleTaxesOfYear(companyId, 'year' in vehicleYear ? vehicleYear.year : Number(period.end.slice(0, 4)))
  // The tax on printed advertising of the expenses of the year before on the CA3 of March or of the first quarter,
  // filed in April, or on the CA12 of the exercice holding 31 December (annexes.ts): line 47 of the annex 3310-A
  const printedYear = printedAdvertisingYearOf(period)
  const printedAdvertising = printedYear === null ? null : await loadPrintedAdvertisingOfYear(companyId, printedYear)
  const computation = computeVatReturn({
    form: period.form,
    movements,
    rates,
    creditCarriedCents,
    periodEnd: period.end,
    refundRequestedCents,
    adjustments: instalments ? { ...computeAdjustments, instalments } : computeAdjustments,
    lastReturn,
    vehicleTaxes: vehicleYear !== null && 'year' in vehicleYear ? vehicleTaxes : null,
    printedAdvertising,
    // The events on stock and services of the period the user recorded (Cibs_l211_45.consommationFinale, Cibs_l221_17.disparition, Cibs_l224_8.complementOuMinoration through compute.ts)
    stockRegularisations: await stockRegularisationEvents(companyId, { start: period.start, end: period.end }),
  })

  // Balances at the end of the period, without this period's settlement (classify left settlements out).
  const nets = periodNets(entries, reference)
  const end = (test: (code: string) => boolean) => sumWhere(opening, test) + sumWhere(nets, test)
  const declaredCollected = movements.groups.collected
  const balances: BalanceRow[] = [
    { group: 'collected', label: 'TVA collectée (4457)', balanceCents: -end(isCollectedCode), declaredCents: declaredCollected },
    { group: 'autoliquidation', label: 'TVA autoliquidée (4452 et sous-comptes de 4457)', balanceCents: -end(isAutoliquidationCode), declaredCents: movements.groups.autoliquidation },
    { group: 'deductibleFixedAssets', label: 'TVA sur immobilisations (44562)', balanceCents: end(isDeductibleFixedAssetsCode), declaredCents: movements.groups.deductibleFixedAssets },
    { group: 'deductibleOther', label: 'TVA sur autres biens et services (44566)', balanceCents: end(isDeductibleOtherCode), declaredCents: movements.groups.deductibleOther },
  ]

  // 4455: credit balance at the start, payments (debits) of the period outside this period's settlement.
  const toPayPaid = entries
    .filter((e) => e.reference !== reference && !isBalanceEntry(e))
    .flatMap((e) => e.lines)
    .filter((l) => isToPayCode(l.code))
    .reduce((s, l) => s + l.debitCents, 0)
  const previous = periods[index + 1] ?? null
  const previousDeadline = previous ? (dueDates.get(deadlineIdOfPeriod(previous)) ?? null) : null
  const previousFiling = filings.get(previousKey) ?? null

  const checks = vatChecks({
    drafts: { count: draftCount, numbers: drafts.map((d) => d.entryNumber) },
    unreconciled: { count: unreconciled._count._all, totalCents: Math.abs(cents(unreconciled._sum.amount)) },
    rejectedPosted: { count: rejectedPosted._count._all, totalCents: Math.abs(cents(rejectedPosted._sum.amount)) },
    unidentified: movements.unidentified,
    unhandled: movements.unhandled,
    balances,
    toPay: {
      openingCents: -sumWhere(opening, isToPayCode),
      paidCents: toPayPaid,
      previousDueCents: previousFiling?.amountDueCents ?? null,
      previousDeadlinePassed: previousDeadline !== null && previousDeadline < today && previousDeadline <= period.end,
    },
    credit: { carriedCents: creditCarriedCents, previousCreditCents: previousFiling?.creditCents ?? null },
    pendingCollectedCents: movements.pendingCollectedCents,
    pendingDeductibleCents: movements.pendingDeductibleCents,
    paidPendingInvoices: await paidInvoicesWithPendingVat(companyId),
    refund: { form: period.form, refundEuros: computation.result.refundEuros, minimumEuros: computation.result.refundMinimumEuros, underMinimum: computation.result.refundUnderMinimum },
    // Thresholds of the régime simplifié (CIBS art. L162-4 and L162-5), on the CA12 only: the regime stays the company's
    regimeWarnings: period.form === 'CA12' ? [simplifiedThresholdNote(simplifiedThresholdWarnings(context.company, Number(period.end.slice(0, 4))))].filter((note): note is string => note !== undefined) : [],
    // Trade with other member states: reverse charge left off, VAT of another member state, états récapitulatifs, registers
    euTrade: { ...(await loadEuPeriodFacts(companyId, period.start, period.end)), periodEnd: period.end },
  })

  // Import VAT self-assessed in a period the law has it paid at customs (CGI art. 1695: before 2022 without option or authorisation)
  const importCheck = importVatCheck({
    start: period.start,
    end: period.end,
    authorisationOn: context.settings.importVatAuthorisationOn,
    conditions: context.settings.importVatAuthorisationConditions,
    importVatCents: [...movements.autoliquidationImports, ...movements.importsWithoutBase].reduce((t, b) => t + b.vatCents, 0),
  })
  if (importCheck) checks.push(importCheck)
  // Imports on a CA12: no line of Ca12_<millésime>_cadre_ii holds them, an importer files CA3 returns (CGI art. 287, 3 ter)
  const ca12Imports = ca12ImportsCheck({ form: period.form, importVatCents: [...movements.autoliquidationImports, ...movements.importsWithoutBase].reduce((t, b) => t + b.vatCents, 0) })
  if (ca12Imports) checks.push(ca12Imports)
  // Regularisations on stock and services left to book, and goods held on cessation to declare as a supply
  checks.push(...stockRegularisationChecks(period.form, computation.stockRegularisations))
  // Import VAT booked without its base (the customs declaration alone): declared at the normal rate on a base reconstituted
  const withoutBase = importsWithoutBaseBuckets(movements, rates)
  const baseCheck = importsWithoutBaseCheck(
    movements.importsWithoutBase.map((e, i) => ({ number: e.number, date: e.date, vatCents: e.vatCents, baseCents: withoutBase[i].baseCents })),
    `${String(rates.normal / 100).replace('.', ',')}\u00a0%`,
  )
  if (baseCheck) checks.push(baseCheck)

  if (vehicleTaxes && vehicleYear !== null && 'shifted' in vehicleYear) {
    checks.push({
      id: 'vehicle-taxes',
      severity: 'warning',
      title: 'Taxes sur les véhicules de l’exercice à calculer',
      detail: 'Au régime simplifié, les taxes sur les véhicules de tourisme se déclarent sur la CA12 de l’exercice (lignes 70B et 70C, CIBS, art. D. 161-27). Kledg les calcule par année civile : pour un exercice qui ne finit pas le 31 décembre, calculez-les sur les jours de l’exercice et saisissez leur total dans les taxes assimilées.',
      link: { label: 'Véhicules de tourisme', page: 'impot-societes/vehicules' },
    })
  } else if (vehicleTaxes && vehicleTaxes.notComputed.length > 0) {
    checks.push({
      id: 'vehicle-taxes',
      severity: 'warning',
      title: 'Taxes sur les véhicules incomplètes',
      detail: `Des véhicules utilisés en ${vehicleTaxes.year} n’ont pas les caractéristiques qui fixent leur tarif : leurs taxes manquent à la ligne ${period.form === 'CA3' ? '29' : '55'}. Complétez le registre des véhicules.`,
      link: { label: 'Véhicules de tourisme', page: 'impot-societes/vehicules' },
      items: vehicleTaxes.notComputed,
    })
  }

  // The forms of the year the return is filed in (the day after the period); Kledg fills the millésime it reads the lines and totals of
  // (VAT_FORMS_MILLESIME): a later year's form not held yet is said in the title and a check, as for the other forms (lib/forms/millesime.ts)
  const formChoice = { millesime: VAT_FORMS_MILLESIME, requestedMillesime: Math.max(Number(addIsoDays(period.end, 1).slice(0, 4)), VAT_FORMS_MILLESIME) }
  const formNotice = millesimeWarning(period.form === 'CA3' ? '3310-CA3-SD' : '3517-S-SD', formChoice)
  if (formNotice) checks.push({ id: 'form-millesime', severity: 'warning', title: 'Formulaire d’un autre millésime', detail: formNotice })
  const deadline = deadlines.find((d) => d.id === deadlineIdOfPeriod(period)) ?? null
  const coefficientYear = Number(period.start.slice(0, 4))
  const { mode } = await deductionModeOn(companyId, period.start)
  const coefficient = mode === 'coefficient' ? await provisionalCoefficientOf(companyId, coefficientYear, period.end < today ? period.end : today) : null
  const view: VatReturnView = {
    today,
    status: 'ready',
    periods: periods.map((p) => ({ id: p.id, label: p.label, form: p.form, start: p.start, end: p.end, filed: filings.has(p.id) })),
    period,
    formTitle: isOtherMillesime(formChoice) ? `${FORM_TITLES[period.form]}, millésime ${millesimeLabel(formChoice)}` : FORM_TITLES[period.form],
    deadline: deadline ? { date: deadline.date, legalDate: deadline.legalDate, estimated: deadline.estimated, label: deadline.label } : null,
    computation,
    checks,
    reliable: isReliable(checks),
    movements: { entries: movements.entries, pendingCollectedCents: movements.pendingCollectedCents, unidentified: movements.unidentified, unhandled: movements.unhandled },
    settlement: {
      reference,
      status: settlementEntry ? (settlementEntry.status === 'validated' ? 'validated' : 'draft') : 'none',
      entryId: settlementEntry?.id ?? null,
      entryNumber: settlementEntry?.entryNumber ?? null,
    },
    filing: filings.get(period.id) ?? null,
    adjustments,
    notFromTheBooks: NOT_FROM_THE_BOOKS[period.form],
    sources:
      period.form === 'CA3'
        ? citeAll(period.end, [VAT_SOURCES.ca3Form, VAT_SOURCES.ca3Notice, VAT_SOURCES.bofipDecla, VAT_SOURCES.bofipContent, VAT_SOURCES.cgi287, VAT_SOURCES.cgiAnn2Art2420C, VAT_SOURCES.pcg944])
        : citeAll(period.end, [VAT_SOURCES.ca12Form, VAT_SOURCES.ca12Notice, VAT_SOURCES.bofipSimplified, VAT_SOURCES.bofipDecla, VAT_SOURCES.cgi287, VAT_SOURCES.cgiAnn2Art2420C, VAT_SOURCES.pcg944]),
    franchiseCheck: null,
    deductionCoefficient: coefficient
      ? { year: coefficientYear, line: COEFFICIENT_LINE[period.form], taxationPercent: coefficient.taxationPercent, deductionPercent: coefficient.deductionPercent, source: coefficient.source }
      : null,
  }

  const basis: SettlementBasis = {
    period,
    fiscalYear: endYear ? { id: endYear.id, year: endYear.year, isClosed: endYear.isClosed } : null,
    periodNetByCode: nets,
    creditCarried: { cents: creditCarriedCents, code: carriedCode },
    acomptes: period.form === 'CA12' ? { cents: Math.max(movements.acomptesPaidCents, 0), code: mainCode(nets, isAcompteCode, '44581') } : null,
  }
  return { view, basis }
}

/** GET /api/companies/[id]/vat-returns: the worksheet of a period (the period due next by default). */
export async function loadVatReturn(companyId: string, query: VatReturnQuery, now?: Date): Promise<VatReturnView> {
  return (await buildVatReturn(companyId, query.period, now)).view
}
