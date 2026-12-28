/**
 * Loads the OSS return of a quarter (oss-return.ts, #190,
 * docs/declarations-tva.md): the validated sales invoices taxed in another
 * member state, the Stripe payments without invoice booked with another
 * member state's tax (stripe-tax-payments.service.ts: goods when their sale
 * is on 701 to 703 or 707, else services), what still waits (a draft entry,
 * an invoice not posted) and the movements of 44579 in the quarter, to
 * check the books say the same. A credit note or a refund of a supply of an
 * earlier quarter is a correction of that quarter (oss-return.ts): the
 * supply is the credited invoice (Invoice.creditedInvoiceId), or the Stripe
 * payment refunded (its own line or the payout line holding it). The day
 * a return was filed comes from the deadline tracker (DeclarationStatus of
 * `tva-oss:<quarter>`): a credit note of an invoice of this quarter issued
 * after it ended but before the day its return was filed is taken here
 * (Reg. 282/2011 art. 61: a return not filed yet takes the modification in
 * its figures). Stripe refunds are not looked for that way: one issued
 * later stays a correction in its own quarter (compliance/GAPS.md).
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { OSS_VAT_ACCOUNT } from '@/lib/invoices/oss'
import type { StoredBankTax } from '@/lib/invoices/stripe-tax-mapping'
import { calendarDayOf, isoDateToUtc, todayUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { ValidationError } from '@/lib/accounting/errors'
import { ossQuarterDue, ossQuarterKeyOf, ossQuarterOf, ossRowsOf, type OssCorrection, type OssCountryTotal, type OssInvoice, type OssQuarter, type OssRow } from './oss-return'

export const OssReturnQuerySchema = z.object({
  quarter: z.string().regex(/^\d{4}-T[1-4]$/, 'Trimestre invalide : aaaa-Tn').optional(),
})
export type OssReturnQuery = z.infer<typeof OssReturnQuerySchema>

export interface OssReturn extends OssQuarter {
  /** Supplies of the quarter, never negative. */
  rows: OssRow[]
  /** Corrections of earlier quarters' returns, made in this one. */
  corrections: OssCorrection[]
  countries: OssCountryTotal[]
  totalBaseCents: number
  totalVatCents: number
  totalCorrectionVatCents: number
  /** To pay: the positive balances of the member states (a negative one is refunded by that state, never set off). */
  amountDueCents: number
  /** To be refunded by member states whose balance is negative. */
  refundedCents: number
  /** Invoices of the quarter counted (validated entries). */
  invoices: number
  /** Stripe payments without invoice counted (validated entries). */
  payments: number
  /** Invoices of the quarter with another member state's VAT not counted yet: not posted, or their entry still a draft. */
  waiting: Array<{ id: string; number: string | null; issueDate: string; country: string; reason: 'not_posted' | 'draft' }>
  /** Net credit of 44579 in the quarter's validated entries: equals totalVatCents + totalCorrectionVatCents + elsewhereVatCents when every OSS sale is counted. */
  ledgerVatCents: number
  /** VAT of the quarter's documents another return declares, less that of other quarters' documents this one takes (ossRowsOf). */
  elsewhereVatCents: number
  /** The company has ever had a sale with another member state's VAT: the page shows the OSS card only then. */
  hasOssSales: boolean
}

/** The deadline id prefix of the OSS return in the calendar (lib/deadlines). */
const OSS_DEADLINE = 'tva-oss:'

const cents = (value: { toString(): string } | null) => (value ? (parseCents(value.toString()) ?? 0) : 0)

export async function loadOssReturn(companyId: string, query: OssReturnQuery = {}): Promise<OssReturn> {
  const key = query.quarter ?? ossQuarterDue(calendarDayOf(todayUtc()) as string)
  const quarter = ossQuarterOf(key)
  if (!quarter) throw new ValidationError('Trimestre invalide : aaaa-Tn')
  const range = { gte: isoDateToUtc(quarter.start), lte: isoDateToUtc(quarter.end) }
  // The days the OSS returns were filed, as the user recorded them in the deadline tracker
  const filings = await prisma.declarationStatus.findMany({ where: { companyId, deadlineId: { startsWith: OSS_DEADLINE }, filedOn: { not: null } }, select: { deadlineId: true, filedOn: true } })
  const filedOn = new Map(filings.map((f) => [f.deadlineId.slice(OSS_DEADLINE.length), calendarDayOf(f.filedOn) as string]))
  const thisFiledOn = filedOn.get(key) ?? null

  // The credit notes of this quarter's invoices issued after it, before its return was filed: this return takes them
  const later = thisFiledOn !== null && thisFiledOn > quarter.end ? { typeCode: '381', issueDate: { gt: isoDateToUtc(quarter.end), lt: isoDateToUtc(thisFiledOn) }, creditedInvoice: { issueDate: range } } : null
  const [invoices, hasOssSales, ledger, payments] = await Promise.all([
    prisma.invoice.findMany({
      where: { companyId, direction: 'SALE', vatCountry: { not: null }, OR: [{ issueDate: range }, ...(later ? [later] : [])] },
      select: {
        id: true,
        number: true,
        issueDate: true,
        typeCode: true,
        vatCountry: true,
        creditedInvoice: { select: { issueDate: true } },
        entry: { select: { status: true } },
        lines: { select: { vatRateBp: true, totalExclTax: true, nature: true } },
        vatBreakdown: { select: { vatRateBp: true, baseAmount: true, vatAmount: true } },
      },
      orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
    }),
    Promise.all([
      prisma.invoice.count({ where: { companyId, direction: 'SALE', vatCountry: { not: null } } }),
      prisma.bankTransaction.count({
        where: {
          bankAccount: { bankConnection: { companyId } },
          OR: [{ stripeTax: { path: ['country'], string_starts_with: '' } }, { stripeTax: { path: ['oss'], equals: true } }],
        },
      }),
    ]).then(([invoices, payments]) => invoices + payments > 0),
    prisma.entryLine.aggregate({
      where: {
        account: { code: { startsWith: OSS_VAT_ACCOUNT } },
        accountingEntry: { companyId, status: 'validated', date: range },
      },
      _sum: { debit: true, credit: true },
    }),
    prisma.accountingEntry.findMany({
      where: {
        companyId,
        date: range,
        sourceBankTransaction: { OR: [{ stripeTax: { path: ['kind'], equals: 'ok' } }, { stripeTax: { path: ['oss'], equals: true } }] },
        lines: { some: { account: { code: { startsWith: OSS_VAT_ACCOUNT } } } },
      },
      select: {
        id: true,
        date: true,
        status: true,
        reference: true,
        sourceBankTransaction: { select: { stripeTax: true } },
        lines: { select: { credit: true, debit: true, account: { select: { code: true } } } },
      },
      orderBy: { date: 'asc' },
    }),
  ])

  const counted: OssInvoice[] = []
  const waiting: OssReturn['waiting'] = []
  for (const invoice of invoices) {
    const issueDate = calendarDayOf(invoice.issueDate) as string
    const country = invoice.vatCountry as string
    if (invoice.entry?.status !== 'validated') {
      waiting.push({ id: invoice.id, number: invoice.number, issueDate, country, reason: invoice.entry ? 'draft' : 'not_posted' })
      continue
    }
    counted.push({
      id: invoice.id,
      number: invoice.number,
      issueDate,
      typeCode: invoice.typeCode,
      correctedIssueDate: invoice.creditedInvoice ? (calendarDayOf(invoice.creditedInvoice.issueDate) as string) : null,
      correctedReturnFiledOn: invoice.creditedInvoice ? (filedOn.get(ossQuarterKeyOf(calendarDayOf(invoice.creditedInvoice.issueDate) as string)) ?? null) : null,
      vatCountry: country,
      lines: invoice.lines.map((l) => ({ vatRateBp: l.vatRateBp, baseCents: cents(l.totalExclTax), nature: l.nature })),
      breakdown: invoice.vatBreakdown.map((b) => ({ vatRateBp: b.vatRateBp, baseCents: cents(b.baseAmount), vatCents: cents(b.vatAmount) })),
    })
  }
  const chargeDays = await chargeDaysOf(
    companyId,
    payments.flatMap((entry) => {
      const stored = entry.sourceBankTransaction?.stripeTax as StoredBankTax | null
      const taxes = stored?.kind === 'payout' ? Object.values(stored.items) : stored ? [stored] : []
      return taxes.flatMap((tax) => (tax.kind === 'ok' && tax.refundOf ? [tax.refundOf] : []))
    }),
  )
  let paymentsCounted = 0
  for (const entry of payments) {
    const stored = entry.sourceBankTransaction?.stripeTax as StoredBankTax | null
    // A payout line holds the tax of each payment it sums (StoredPayoutTax)
    const taxes = stored?.kind === 'payout' ? Object.entries(stored.items) : stored ? [[entry.reference ?? '', stored] as const] : []
    const issueDate = calendarDayOf(entry.date) as string
    // Goods when the sale is on a goods account (PCG art. 1222-70), as classify.ts reads it
    const goodsSale = entry.lines.some((l) => /^(70[1-3]|707)/.test(l.account.code) && (cents(l.credit) > 0 || cents(l.debit) > 0))
    const nature = goodsSale ? 'GOODS' : 'SERVICES'
    for (const [id, tax] of taxes) {
      if (tax.kind !== 'ok' || !tax.country) continue
      if (entry.status !== 'validated') {
        waiting.push({ id: entry.id, number: id, issueDate, country: tax.country, reason: 'draft' })
        continue
      }
      counted.push({
        id: `${entry.id}:${id}`,
        number: id,
        issueDate,
        // A refund of such a payment comes off, as a credit note does
        typeCode: tax.refundOf ? '381' : '380',
        correctedIssueDate: tax.refundOf ? (chargeDays.get(tax.refundOf) ?? null) : null,
        vatCountry: tax.country,
        lines: tax.rates.map((r) => ({ vatRateBp: r.rateBp, baseCents: r.baseCents, nature })),
        breakdown: tax.rates.map((r) => ({ vatRateBp: r.rateBp, baseCents: r.baseCents, vatCents: r.vatCents })),
      })
      paymentsCounted += 1
    }
  }
  const { rows, corrections, countries, elsewhereVatCents } = ossRowsOf(counted, quarter.start)
  return {
    ...quarter,
    rows,
    corrections,
    countries,
    totalBaseCents: countries.reduce((t, c) => t + c.baseCents, 0),
    totalVatCents: countries.reduce((t, c) => t + c.vatCents, 0),
    totalCorrectionVatCents: countries.reduce((t, c) => t + c.correctionVatCents, 0),
    amountDueCents: countries.reduce((t, c) => t + Math.max(c.balanceVatCents, 0), 0),
    refundedCents: countries.reduce((t, c) => t + Math.max(-c.balanceVatCents, 0), 0),
    invoices: counted.length - paymentsCounted,
    payments: paymentsCounted,
    waiting,
    ledgerVatCents: cents(ledger._sum.credit) - cents(ledger._sum.debit),
    elsewhereVatCents,
    hasOssSales,
  }
}

/**
 * The day of each Stripe payment refunded (ch_...): its own line
 * (granularity per payment), else the payout line that holds its tax.
 */
async function chargeDaysOf(companyId: string, chargeIds: readonly string[]): Promise<Map<string, string>> {
  const days = new Map<string, string>()
  const ids = [...new Set(chargeIds)]
  if (ids.length === 0) return days
  const own = await prisma.bankTransaction.findMany({
    where: { bankAccount: { bankConnection: { companyId } }, reference: { in: ids }, side: 'credit' },
    select: { reference: true, date: true },
  })
  for (const line of own) if (line.reference) days.set(line.reference, calendarDayOf(line.date) as string)
  for (const id of ids.filter((id) => !days.has(id))) {
    const payout = await prisma.bankTransaction.findFirst({
      where: { bankAccount: { bankConnection: { companyId } }, side: 'credit', stripeTax: { path: ['items', id, 'kind'], string_starts_with: '' } },
      select: { date: true },
    })
    if (payout) days.set(id, calendarDayOf(payout.date) as string)
  }
  return days
}

/** A quarter whose one-stop shop return the company files: the VAT of the quarter on 44579, 0 for a nil return. */
export interface OssDeadlineQuarter {
  /** "2026-T3". */
  quarter: string
  /** Net credit of 44579 in the quarter's entries, drafts included (the return itself counts the validated ones). */
  vatCents: number
}

/**
 * The quarters of the one-stop shop returns of the deadline calendar, from
 * the quarter of `from` (or of the first movement of 44579, when later) to
 * the quarter of `today`: a company registered to the scheme files a
 * return each quarter, a nil one when it made no such sale (Directive
 * 2006/112/CE art. 369f; Kledg reads the registration from the first sale
 * booked with another member state's VAT). Empty when the company never
 * booked one.
 */
export async function loadOssDeadlineQuarters(companyId: string, from: string, today: string): Promise<OssDeadlineQuarter[]> {
  const first = await prisma.entryLine.findFirst({
    where: { account: { code: { startsWith: OSS_VAT_ACCOUNT } }, accountingEntry: { companyId } },
    orderBy: { accountingEntry: { date: 'asc' } },
    select: { accountingEntry: { select: { date: true } } },
  })
  if (!first) return []
  const firstDay = calendarDayOf(first.accountingEntry.date) as string
  const start = firstDay > from ? firstDay : from
  if (start > today) return []
  const lines = await prisma.entryLine.findMany({
    where: { account: { code: { startsWith: OSS_VAT_ACCOUNT } }, accountingEntry: { companyId, date: { gte: isoDateToUtc(start), lte: isoDateToUtc(today) } } },
    select: { credit: true, debit: true, accountingEntry: { select: { date: true } } },
    take: MAX_OSS_LINES,
  })
  const vat = new Map<string, number>()
  for (const line of lines) {
    const key = ossQuarterKeyOf(calendarDayOf(line.accountingEntry.date) as string)
    vat.set(key, (vat.get(key) ?? 0) + cents(line.credit) - cents(line.debit))
  }
  const quarters: OssDeadlineQuarter[] = []
  const last = ossQuarterKeyOf(today)
  for (let key = ossQuarterKeyOf(start); key <= last; key = nextQuarterKey(key)) quarters.push({ quarter: key, vatCents: vat.get(key) ?? 0 })
  return quarters
}

/** Lines of 44579 read at most for the calendar (a few years of sales). */
const MAX_OSS_LINES = 20_000

const nextQuarterKey = (key: string) => {
  const year = Number(key.slice(0, 4))
  const quarter = Number(key.slice(6))
  return quarter === 4 ? `${year + 1}-T1` : `${year}-T${quarter + 1}`
}
