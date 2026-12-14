/**
 * E-reporting (CGI art. 290 and 290 A; ann. II art. 242 nonies M to P):
 * the data of the operations that are not e-invoiced, and the payment data
 * of the services. Pure: the service loads the invoices, this splits them by
 * period and aggregates them.
 *
 * - transactions with non-taxable persons (290, I, 2°; 242 nonies M): a
 *   daily total by category (TLB1, TPS1, TNT1, TMA1) and by rate, with the
 *   base, the VAT and the number of operations;
 * - international operations with taxable persons (290, I, 1°; 242 nonies
 *   L): invoice by invoice, the data of the e-invoice;
 * - payment data (290 A; 242 nonies P): for the services whose VAT is due on
 *   receipt, the amount received by day and rate, for e-invoices and
 *   reported operations alike.
 *
 * The periods come from eReportingSchedule of @kledg/law (through
 * law-missing.ts, which adds the provisional due days): decades for the
 * réel normal monthly, months for the réel normal quarterly and the
 * simplified regime, bimesters for the franchise. The categories of the
 * transactions come from eReportingTransactionData (242 nonies M), their
 * codes are provisional (TRANSACTION_CATEGORY_CODES).
 */

import { addUtcDays, isoDateToUtc } from '@/lib/utils/date'
import { eReportingSchedule, transactionCategories, TRANSACTION_CATEGORY_CODES, type EReportingTransactionCategory, type ReportingFrequency, type ReportingRegime, type TransactionCategory } from './law-missing'
import { customerKind, type CustomerFacts } from './scope'
import { derivedReceipts, type ReceiptInput } from './lifecycle'

export interface ReportingPeriod {
  start: string
  end: string
  /** Day the data is due at the platform (the schedule's delay after the end). */
  dueOn: string
}

const pad = (n: number) => String(n).padStart(2, '0')
const lastDayOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()
const dayAfter = (day: string, days: number) => addUtcDays(isoDateToUtc(day), days).toISOString().slice(0, 10)

/** The period of `frequency` holding `day`. */
export function periodOf(day: string, frequency: ReportingFrequency, dueDaysAfterPeriod: number): ReportingPeriod {
  const year = Number(day.slice(0, 4))
  const month = Number(day.slice(5, 7))
  const date = Number(day.slice(8, 10))
  let start: string
  let end: string
  if (frequency === 'decade') {
    const from = date <= 10 ? 1 : date <= 20 ? 11 : 21
    const to = from === 21 ? lastDayOfMonth(year, month) : from + 9
    start = `${year}-${pad(month)}-${pad(from)}`
    end = `${year}-${pad(month)}-${pad(to)}`
  } else if (frequency === 'month') {
    start = `${year}-${pad(month)}-01`
    end = `${year}-${pad(month)}-${pad(lastDayOfMonth(year, month))}`
  } else {
    const first = month % 2 === 1 ? month : month - 1
    start = `${year}-${pad(first)}-01`
    end = `${year}-${pad(first + 1)}-${pad(lastDayOfMonth(year, first + 1))}`
  }
  return { start, end, dueOn: dayAfter(end, dueDaysAfterPeriod) }
}

/** The periods of `frequency` that overlap [from, to], in order. */
export function periodsBetween(from: string, to: string, frequency: ReportingFrequency, dueDaysAfterPeriod: number): ReportingPeriod[] {
  const out: ReportingPeriod[] = []
  let day = from
  while (day <= to) {
    const p = periodOf(day, frequency, dueDaysAfterPeriod)
    out.push(p)
    day = dayAfter(p.end, 1)
  }
  return out
}

/** Why a range ending before the texts of the e-reporting has no data. */
export const E_REPORTING_TEXTS_MESSAGE = 'L’e-reporting n’existe pas avant le 29 juillet 2026 (CGI, annexe II, art. 242 nonies M à P)\u00a0: choisissez une période postérieure.'

/** Whether the texts of the e-reporting are in force on `day` (eReportingSchedule of @kledg/law). */
export const eReportingInForce = (day: string) => eReportingSchedule({ asOf: day, regime: 'simplified' }) !== null

/** The reporting regime of the company from its VAT regime and CA3 frequency. */
export function reportingRegime(input: { vatRegime: string | null; quarterlyCa3: boolean }): ReportingRegime {
  if (input.vatRegime === 'franchise') return 'franchise'
  if (input.vatRegime === 'simplified' || input.vatRegime === 'mini_real') return 'simplified'
  return input.quarterlyCa3 ? 'normal-quarterly' : 'normal-monthly'
}

export interface ReportableInvoice {
  id: string
  number: string | null
  typeCode: string
  issueDate: string
  customer: CustomerFacts & { name: string }
  lines: Array<{ nature: 'GOODS' | 'SERVICES'; vatRateBp: number; totalExclTaxCents: number; vatExemption: string | null }>
  breakdown: Array<{ vatRateBp: number; baseCents: number; vatCents: number }>
  totalExclTaxCents: number
  totalVatCents: number
  totalInclTaxCents: number
  payments: ReceiptInput['payments']
}

export interface TransactionRow {
  day: string
  category: TransactionCategory
  vatRateBp: number
  baseCents: number
  vatCents: number
  count: number
}

export interface InternationalRow {
  invoiceId: string
  number: string | null
  typeCode: string
  issueDate: string
  customerName: string
  customerVatNumber: string | null
  customerCountry: string | null
  baseCents: number
  vatCents: number
  totalCents: number
}

export interface PaymentRow {
  day: string
  invoiceId: string
  number: string | null
  vatRateBp: number
  amountCents: number
}

export interface TransactionPeriodData {
  period: ReportingPeriod
  transactions: TransactionRow[]
  international: InternationalRow[]
}

export interface PaymentPeriodData {
  period: ReportingPeriod
  payments: PaymentRow[]
}

export interface EReport {
  regime: ReportingRegime
  frequencies: { transactions: ReportingFrequency; payments: ReportingFrequency }
  /** The company opted for the debits: the transaction data says so (242 nonies M, I). */
  debitsOption: boolean
  /** The categories of 242 nonies M, I, 4° with their codes, for the labels of the export. */
  categories: Array<{ code: TransactionCategory; label: string }>
  transactionPeriods: TransactionPeriodData[]
  /** Empty with the option for debits. */
  paymentPeriods: PaymentPeriodData[]
  /** Invoices left out of the report, with why (no SIREN of a French business, a 0 % line of unknown kind...). */
  warnings: Array<{ invoiceId: string; number: string | null; message: string }>
}

const sign = (typeCode: string) => (typeCode === '381' ? -1 : 1)

/** Category of 242 nonies M, I, 4° of a line of a consumer sale: not located in France for an operation located abroad, else goods or services. Margin regimes are not modelled in Kledg. */
function transactionCategory(line: ReportableInvoice['lines'][number], foreign: boolean): EReportingTransactionCategory {
  if (foreign && line.vatRateBp === 0) return 'notLocatedInFrance'
  return line.nature === 'GOODS' ? 'goods' : 'services'
}

/**
 * The e-reporting data of [from, to]. `invoices` are all the sales issued
 * or paid in it: the transactions are the ones issued in it and not
 * e-invoiced; the payment data covers every sale, e-invoiced or not. Exempt sales of art. 261 to 261 E to consumers are left out
 * (their data is not transmitted, 290, I). `debitsOption` drops the
 * payment data (the VAT of the services is due on debits).
 */
export function buildEReport(input: { regime: ReportingRegime; from: string; to: string; invoices: ReportableInvoice[]; debitsOption: boolean }): EReport {
  // The texts in force at the end of the range (242 nonies M, O and P, from 2026-07-29)
  const schedule = eReportingSchedule({ asOf: input.to, regime: input.regime })
  const data = transactionCategories({ asOf: input.to, debitsOption: input.debitsOption })
  // The service refuses such a range first (E_REPORTING_TEXTS_MESSAGE)
  if (!schedule || !data) throw new RangeError(`No version of CGI ann. II art. 242 nonies M to P on ${input.to}`)
  const periods = periodsBetween(input.from, input.to, schedule.transactions, schedule.dueDaysAfterPeriod.transactions)
  const byStart = new Map(periods.map((p) => [p.start, { period: p, transactions: [] as TransactionRow[], international: [] as InternationalRow[] }]))
  const warnings: EReport['warnings'] = []
  const find = (day: string) => byStart.get(periodOf(day, schedule.transactions, schedule.dueDaysAfterPeriod.transactions).start)

  for (const invoice of input.invoices) {
    if (invoice.issueDate < input.from || invoice.issueDate > input.to) continue
    const kind = customerKind(invoice.customer)
    const bucket = find(invoice.issueDate)
    if (!bucket) continue
    const s = sign(invoice.typeCode)
    if (kind === 'domestic-business') continue
    if (kind === 'foreign-business') {
      bucket.international.push({
        invoiceId: invoice.id,
        number: invoice.number,
        typeCode: invoice.typeCode,
        issueDate: invoice.issueDate,
        customerName: invoice.customer.name,
        customerVatNumber: invoice.customer.vatNumber,
        customerCountry: invoice.customer.country,
        baseCents: s * invoice.totalExclTaxCents,
        vatCents: s * invoice.totalVatCents,
        totalCents: s * invoice.totalInclTaxCents,
      })
      continue
    }
    const foreign = kind === 'foreign-consumer'
    const reportable = invoice.lines.filter((l) => !(l.vatExemption && l.vatRateBp === 0))
    if (reportable.length === 0) continue
    const groups = new Map<string, TransactionRow>()
    for (const line of reportable) {
      const category = TRANSACTION_CATEGORY_CODES[transactionCategory(line, foreign)]
      const key = `${category}:${line.vatRateBp}`
      const row = groups.get(key) ?? { day: invoice.issueDate, category, vatRateBp: line.vatRateBp, baseCents: 0, vatCents: 0, count: 1 }
      row.baseCents += s * line.totalExclTaxCents
      groups.set(key, row)
    }
    // The VAT of each rate is the invoice's, split over its categories by base
    for (const row of groups.values()) {
      const rate = invoice.breakdown.find((b) => b.vatRateBp === row.vatRateBp)
      if (rate && rate.baseCents !== 0) row.vatCents = Math.round((rate.vatCents * Math.abs(row.baseCents)) / rate.baseCents) * s
    }
    for (const row of groups.values()) {
      const same = bucket.transactions.find((t) => t.day === row.day && t.category === row.category && t.vatRateBp === row.vatRateBp)
      if (same) {
        same.baseCents += row.baseCents
        same.vatCents += row.vatCents
        same.count += 1
      } else bucket.transactions.push(row)
    }
  }

  // Payment data: services, VAT on receipt, for every sale of the company
  const paymentPeriods: PaymentPeriodData[] = input.debitsOption ? [] : periodsBetween(input.from, input.to, schedule.payments, schedule.dueDaysAfterPeriod.payments).map((period) => ({ period, payments: [] }))
  if (!input.debitsOption) {
    for (const invoice of input.invoices) {
      if (invoice.typeCode === '381') continue
      for (const receipt of derivedReceipts({ payments: invoice.payments, lines: invoice.lines, breakdown: invoice.breakdown, totalInclTaxCents: invoice.totalInclTaxCents, debitsOption: false })) {
        const bucket = paymentPeriods.find((p) => p.period.start <= receipt.paidOn && receipt.paidOn <= p.period.end)
        if (!bucket) continue
        for (const r of receipt.byRate) bucket.payments.push({ day: receipt.paidOn, invoiceId: invoice.id, number: invoice.number, vatRateBp: r.vatRateBp, amountCents: r.amountCents })
      }
    }
  }

  for (const bucket of byStart.values()) bucket.transactions.sort((a, b) => a.day.localeCompare(b.day) || a.category.localeCompare(b.category) || b.vatRateBp - a.vatRateBp)
  for (const bucket of paymentPeriods) bucket.payments.sort((a, b) => a.day.localeCompare(b.day) || (a.number ?? '').localeCompare(b.number ?? ''))
  return {
    regime: input.regime,
    frequencies: { transactions: schedule.transactions, payments: schedule.payments },
    debitsOption: data.fields.includes('debitsOption'),
    categories: data.categories.map((c) => ({ code: c.code, label: c.label })),
    transactionPeriods: [...byStart.values()], paymentPeriods,
    warnings,
  }
}

/**
 * The export of a report: a JSON document modeled on the e-reporting flow
 * of the external specifications of the DGFiP (flux 10: 10.1 transactions
 * invoice by invoice, 10.2 payments invoice by invoice, 10.3 aggregated
 * transactions, 10.4 aggregated payments). The exact schema each plateforme
 * agréée accepts is its own (it converts into the flux 10 XML): Kledg gives
 * the data in this neutral form, and a CSV per block, for the user to pass
 * to the platform it chose. Assumption documented in
 * docs/facturation-electronique.md.
 */
export function eReportJson(report: EReport, company: { siren: string | null; name: string }, generatedOn: string) {
  return {
    format: 'kledg-e-reporting/1',
    note: 'Données préparées par Kledg, non transmises. À déposer auprès de votre plateforme agréée.',
    declarant: { siren: company.siren, name: company.name },
    regime: report.regime,
    generatedOn,
    // 242 nonies M, I: the transaction data names the option for the debits
    debitsOption: report.debitsOption,
    categories: report.categories,
    transactionPeriods: report.transactionPeriods.map((p) => ({
      start: p.period.start,
      end: p.period.end,
      dueOn: p.period.dueOn,
      '10.1_transactions': p.international.map((r) => ({ invoiceNumber: r.number, typeCode: r.typeCode, issueDate: r.issueDate, customer: r.customerName, customerVatNumber: r.customerVatNumber, customerCountry: r.customerCountry, base: r.baseCents / 100, vat: r.vatCents / 100, total: r.totalCents / 100 })),
      '10.3_aggregated_transactions': p.transactions.map((r) => ({ date: r.day, category: r.category, vatRate: r.vatRateBp / 100, base: r.baseCents / 100, vat: r.vatCents / 100, count: r.count })),
    })),
    paymentPeriods: report.paymentPeriods.map((p) => ({
      start: p.period.start,
      end: p.period.end,
      dueOn: p.period.dueOn,
      '10.2_payments': p.payments.map((r) => ({ invoiceNumber: r.number, date: r.day, vatRate: r.vatRateBp / 100, amount: r.amountCents / 100 })),
      '10.4_aggregated_payments': aggregatePayments(p.payments).map((r) => ({ date: r.day, vatRate: r.vatRateBp / 100, amount: r.amountCents / 100 })),
    })),
  }
}

export function aggregatePayments(rows: PaymentRow[]): Array<{ day: string; vatRateBp: number; amountCents: number }> {
  const map = new Map<string, { day: string; vatRateBp: number; amountCents: number }>()
  for (const r of rows) {
    const key = `${r.day}:${r.vatRateBp}`
    const row = map.get(key) ?? { day: r.day, vatRateBp: r.vatRateBp, amountCents: 0 }
    row.amountCents += r.amountCents
    map.set(key, row)
  }
  return [...map.values()]
}

const csvCell = (v: string | number | null) => {
  const s = v === null ? '' : String(v)
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const euros = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')

/** One CSV (semicolon, French decimals) with a section per block and period. */
export function eReportCsv(report: EReport): string {
  const rows: Array<Array<string | number | null>> = [['bloc', 'debut_periode', 'fin_periode', 'date', 'numero_facture', 'client', 'categorie', 'taux_tva', 'base_ht', 'tva', 'montant', 'nombre']]
  for (const p of report.transactionPeriods) {
    for (const r of p.international) rows.push(['10.1', p.period.start, p.period.end, r.issueDate, r.number, r.customerName, null, null, euros(r.baseCents), euros(r.vatCents), euros(r.totalCents), 1])
    for (const r of p.transactions) rows.push(['10.3', p.period.start, p.period.end, r.day, null, null, r.category, (r.vatRateBp / 100).toFixed(2).replace('.', ','), euros(r.baseCents), euros(r.vatCents), null, r.count])
  }
  for (const p of report.paymentPeriods) {
    for (const r of p.payments) rows.push(['10.2', p.period.start, p.period.end, r.day, r.number, null, null, (r.vatRateBp / 100).toFixed(2).replace('.', ','), null, null, euros(r.amountCents), null])
  }
  return rows.map((r) => r.map(csvCell).join(';')).join('\n') + '\n'
}
