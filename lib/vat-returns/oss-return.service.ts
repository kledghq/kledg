/**
 * Loads the OSS return of a quarter (oss-return.ts, #190,
 * docs/declarations-tva.md): the validated sales invoices taxed in another
 * member state, the Stripe payments without invoice booked with another
 * member state's tax (stripe-tax-payments.service.ts: goods when their sale
 * is on 701 to 703 or 707, else services), what still waits (a draft entry,
 * an invoice not posted) and the movements of 44579 in the quarter, to
 * check the books say the same.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { OSS_VAT_ACCOUNT } from '@/lib/invoices/oss'
import type { StoredBankTax } from '@/lib/invoices/stripe-tax-mapping'
import { calendarDayOf, isoDateToUtc, todayUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { ValidationError } from '@/lib/accounting/errors'
import { ossQuarterDue, ossQuarterOf, ossRowsOf, type OssCountryTotal, type OssInvoice, type OssQuarter, type OssRow } from './oss-return'

export const OssReturnQuerySchema = z.object({
  quarter: z.string().regex(/^\d{4}-T[1-4]$/, 'Trimestre invalide : aaaa-Tn').optional(),
})
export type OssReturnQuery = z.infer<typeof OssReturnQuerySchema>

export interface OssReturn extends OssQuarter {
  rows: OssRow[]
  countries: OssCountryTotal[]
  totalBaseCents: number
  totalVatCents: number
  /** Invoices of the quarter counted (validated entries). */
  invoices: number
  /** Stripe payments without invoice counted (validated entries). */
  payments: number
  /** Invoices of the quarter with another member state's VAT not counted yet: not posted, or their entry still a draft. */
  waiting: Array<{ id: string; number: string | null; issueDate: string; country: string; reason: 'not_posted' | 'draft' }>
  /** Net credit of 44579 in the quarter's validated entries: equals totalVatCents when every OSS sale comes from an invoice. */
  ledgerVatCents: number
  /** The company has ever had a sale with another member state's VAT: the page shows the OSS card only then. */
  hasOssSales: boolean
}

const cents = (value: { toString(): string } | null) => (value ? (parseCents(value.toString()) ?? 0) : 0)

export async function loadOssReturn(companyId: string, query: OssReturnQuery = {}): Promise<OssReturn> {
  const key = query.quarter ?? ossQuarterDue(calendarDayOf(todayUtc()) as string)
  const quarter = ossQuarterOf(key)
  if (!quarter) throw new ValidationError('Trimestre invalide : aaaa-Tn')
  const range = { gte: isoDateToUtc(quarter.start), lte: isoDateToUtc(quarter.end) }

  const [invoices, hasOssSales, ledger, payments] = await Promise.all([
    prisma.invoice.findMany({
      where: { companyId, direction: 'SALE', vatCountry: { not: null }, issueDate: range },
      select: {
        id: true,
        number: true,
        issueDate: true,
        typeCode: true,
        vatCountry: true,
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
      vatCountry: country,
      lines: invoice.lines.map((l) => ({ vatRateBp: l.vatRateBp, baseCents: cents(l.totalExclTax), nature: l.nature })),
      breakdown: invoice.vatBreakdown.map((b) => ({ vatRateBp: b.vatRateBp, baseCents: cents(b.baseAmount), vatCents: cents(b.vatAmount) })),
    })
  }
  let paymentsCounted = 0
  for (const entry of payments) {
    const stored = entry.sourceBankTransaction?.stripeTax as StoredBankTax | null
    // A payout line holds the tax of each payment it sums (StoredPayoutTax)
    const taxes = stored?.kind === 'payout' ? Object.entries(stored.items) : stored ? [[entry.reference ?? '', stored] as const] : []
    const issueDate = calendarDayOf(entry.date) as string
    // Goods when the sale is on a goods account (PCG art. 947-70), as classify.ts reads it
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
        vatCountry: tax.country,
        lines: tax.rates.map((r) => ({ vatRateBp: r.rateBp, baseCents: r.baseCents, nature })),
        breakdown: tax.rates.map((r) => ({ vatRateBp: r.rateBp, baseCents: r.baseCents, vatCents: r.vatCents })),
      })
      paymentsCounted += 1
    }
  }
  const { rows, countries } = ossRowsOf(counted)
  return {
    ...quarter,
    rows,
    countries,
    totalBaseCents: countries.reduce((t, c) => t + c.baseCents, 0),
    totalVatCents: countries.reduce((t, c) => t + c.vatCents, 0),
    invoices: counted.length - paymentsCounted,
    payments: paymentsCounted,
    waiting,
    ledgerVatCents: cents(ledger._sum.credit) - cents(ledger._sum.debit),
    hasOssSales,
  }
}
