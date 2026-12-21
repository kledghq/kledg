/**
 * The 2494-SD of a quarter (form-2494.ts) from the books: the purchase
 * invoices dated in the quarter whose supplier is established abroad or
 * whose entry credits 4425, each with its withholding (invoiceWithholding,
 * the month's other invoices of the supplier for the threshold of CGI art.
 * 1671 A), and the payslips paid in the quarter with the withholding of
 * CGI art. 182 A (detail.withholdingKind 'non-resident', lib/payroll). Kledg
 * takes the day of the invoice for the day of the payment, as the
 * deadlines do (lib/deadlines/load-deadlines.service.ts). GET
 * /api/companies/[id]/non-resident-withholding, its export, the MCP tool
 * get_form_2494 and the page Retenues à la source des non-résidents.
 */

import { prisma } from '@/lib/prisma'
import { ValidationError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { form2494Quarter, parseQuarterKey, QUARTER_KEY_PATTERN, quarterDays, quarterKeyOf, type Form2494Payslip, type Form2494Purchase, type Form2494Quarter } from './form-2494'
import { NON_RESIDENT_WITHHOLDING_ACCOUNT } from './non-resident-withholding'
import { invoiceWithholding, WITHHOLDING_INVOICE_SELECT } from './non-resident-withholding.service'

/** Invoices and payslips read in a quarter, at most. */
const MAX_ROWS = 2000
/** Countries taxed as France (non-resident-withholding.ts). */
const FRANCE = ['FR', 'GP', 'MQ', 'GF', 'RE', 'YT']

export interface Form2494View extends Form2494Quarter {
  /** The quarters with a withholding booked, newest first, for the selector; the current quarter always. */
  quarters: string[]
}

/** The quarter shown by default: the last one ended (its return is due next), else the current one. */
export function defaultQuarter(today: string = todayParis()): string {
  const { year, quarter } = parseQuarterKey(quarterKeyOf(today))
  return quarter === 1 ? `${year - 1}-T4` : `${year}-T${quarter - 1}`
}

async function purchasesOf(companyId: string, start: string, end: string): Promise<Form2494Purchase[]> {
  const root = NON_RESIDENT_WITHHOLDING_ACCOUNT.root
  const invoices = await prisma.invoice.findMany({
    where: {
      companyId,
      direction: 'PURCHASE',
      issueDate: { gte: isoDateToUtc(start), lte: isoDateToUtc(end) },
      OR: [{ entry: { lines: { some: { account: { code: { startsWith: root } } } } } }, { tiers: { address: { country: { notIn: FRANCE } } } }, { tiers: { nonResidentWithholding: { not: null } } }],
    },
    orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
    take: MAX_ROWS,
    select: { ...WITHHOLDING_INVOICE_SELECT, number: true, tiers: { select: { ...WITHHOLDING_INVOICE_SELECT.tiers.select, name: true } }, entry: { select: { lines: { where: { account: { code: { startsWith: root } } }, select: { debit: true, credit: true } } } } },
  })
  const out: Form2494Purchase[] = []
  for (const invoice of invoices) {
    const withholding = await invoiceWithholding(prisma, companyId, invoice)
    if (withholding?.status !== 'due') continue
    const bookedCents = (invoice.entry?.lines ?? []).reduce((t, l) => t + (parseCents(l.credit.toString()) ?? 0) - (parseCents(l.debit.toString()) ?? 0), 0)
    out.push({ invoiceId: invoice.id, number: invoice.number, day: calendarDayOf(invoice.issueDate) as string, supplier: invoice.tiers.name, bookedCents, withholding })
  }
  return out
}

async function payslipsOf(companyId: string, start: string, end: string): Promise<Form2494Payslip[]> {
  // The pay of the month before the quarter may be paid in it
  const from = new Date(isoDateToUtc(start).getTime())
  from.setUTCMonth(from.getUTCMonth() - 1)
  const rows = await prisma.payslip.findMany({
    where: { companyId, detail: { path: ['withholdingKind'], equals: 'non-resident' }, payrollPeriod: { month: { gte: from, lte: isoDateToUtc(end) } } },
    orderBy: [{ payrollPeriod: { month: 'asc' } }, { employee: { lastName: 'asc' } }],
    take: MAX_ROWS,
    select: { id: true, taxable: true, netPay: true, withholding: true, employee: { select: { firstName: true, lastName: true, usageName: true } }, payrollPeriod: { select: { month: true, paymentDate: true } } },
  })
  return rows.flatMap((r) => {
    const month = calendarDayOf(r.payrollPeriod.month) as string
    const [y, m] = month.split('-').map(Number)
    const paidOn = calendarDayOf(r.payrollPeriod.paymentDate) ?? `${month.slice(0, 8)}${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
    if (paidOn < start || paidOn > end) return []
    return [
      {
        payslipId: r.id,
        employee: `${r.employee.firstName} ${r.employee.usageName ?? r.employee.lastName}`,
        month,
        paidOn,
        taxableCents: parseCents(r.taxable.toString()) ?? 0,
        netPayCents: parseCents(r.netPay.toString()) ?? 0,
        withholdingCents: parseCents(r.withholding.toString()) ?? 0,
      },
    ]
  })
}

/** The quarters with a withholding booked on 4425 or on a payslip, newest first. */
async function quartersOf(companyId: string): Promise<string[]> {
  const root = NON_RESIDENT_WITHHOLDING_ACCOUNT.root
  const rows = await prisma.$queryRaw<Array<{ day: Date }>>`
    SELECT DISTINCT date_trunc('quarter', e."date")::date AS day
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    JOIN "accounts" a ON a."id" = l."accountId"
    WHERE e."companyId" = ${companyId} AND a."code" LIKE ${`${root}%`} AND l."credit" > 0
    ORDER BY 1 DESC
    LIMIT 40
  `
  return rows.map((r) => quarterKeyOf(calendarDayOf(r.day) as string))
}

export async function loadForm2494(companyId: string, options: { quarter?: string; today?: string } = {}): Promise<Form2494View> {
  const key = options.quarter ?? defaultQuarter(options.today)
  if (!QUARTER_KEY_PATTERN.test(key)) throw new ValidationError('Trimestre invalide\u00a0: aaaa-Tn attendu.')
  const { year, quarter } = parseQuarterKey(key)
  const { start, end } = quarterDays(year, quarter)
  const [purchases, payslips, booked] = await Promise.all([purchasesOf(companyId, start, end), payslipsOf(companyId, start, end), quartersOf(companyId)])
  const quarters = [...new Set([defaultQuarter(options.today), key, ...booked])].sort().reverse()
  return { ...form2494Quarter({ year, quarter, purchases, payslips }), quarters }
}
