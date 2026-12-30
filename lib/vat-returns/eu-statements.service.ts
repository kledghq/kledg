/**
 * Loads what the trade with other member states calls for from the
 * invoices (eu-statements.ts): the états récapitulatifs of a month (goods
 * and services, per customer and VAT number), the months the deadline
 * calendar shows, and the facts of a VAT period its checks read (checks.ts):
 * purchases from a supplier of another member state received without VAT
 * and not self-assessed, purchases bearing another member state's VAT, and
 * whether goods were traded with other member states.
 */

import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ValidationError } from '@/lib/accounting/errors'
import { natureOfLines } from '@/lib/invoices/oss'
import { supplierInOtherMemberState } from '@/lib/invoices/self-assessed-accounts'
import { addIsoDays, calendarDayOf, isoDateToUtc, todayUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import type { EuTradeFacts } from './checks'
import { countEuGoodsMovements } from './eu-goods-register.service'
import { euStatementDeadlineFacts, euStatementFines, euStatementsOf, type EuMonthStatement, type EuStatementCompany, type EuStatementFines, type EuStatementInvoice, type EuStatementIssue, type EuStatementKind } from './eu-statements'

export const EuStatementsQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois invalide : aaaa-mm').optional(),
})
export type EuStatementsQuery = z.infer<typeof EuStatementsQuerySchema>

/** Invoices read at most per load: the statements of a month, or the months of the calendar. */
const MAX_INVOICES = 5000

const cents = (value: { toString(): string } | null) => (value ? (parseCents(value.toString()) ?? 0) : 0)
const day = (value: Date) => calendarDayOf(value) as string

/** A tiers that may be in another member state: a VAT number, or an address outside France (checked by supplierInOtherMemberState). */
const MAYBE_OTHER_MEMBER_STATE: Prisma.TiersWhereInput = { OR: [{ vatNumber: { not: null } }, { address: { country: { not: 'FR' } } }] }

const INVOICE_SELECT = {
  id: true,
  number: true,
  issueDate: true,
  deliveryDate: true,
  typeCode: true,
  vatCountry: true,
  buyerVatNumber: true,
  entry: { select: { status: true } },
  tiers: { select: { name: true, vatNumber: true, address: { select: { country: true } } } },
  lines: { select: { nature: true, vatRateBp: true, vatExemption: true, totalExclTax: true } },
} satisfies Prisma.InvoiceSelect

type LoadedSale = Prisma.InvoiceGetPayload<{ select: typeof INVOICE_SELECT }>

function toStatementInvoice(invoice: LoadedSale): EuStatementInvoice {
  return {
    id: invoice.id,
    number: invoice.number,
    issueDate: day(invoice.issueDate),
    deliveryDate: invoice.deliveryDate ? day(invoice.deliveryDate) : null,
    typeCode: invoice.typeCode,
    customer: { name: invoice.tiers.name, vatNumber: invoice.buyerVatNumber ?? invoice.tiers.vatNumber, country: invoice.tiers.address?.country ?? null },
    vatCountry: invoice.vatCountry,
    lines: invoice.lines.map((l) => ({ nature: l.nature, vatRateBp: l.vatRateBp, vatExemption: l.vatExemption, baseCents: cents(l.totalExclTax) })),
  }
}

// A line at 0 % to a customer of another member state for its nature (Northern Ireland, XI, for goods only); operationOf reads each line again
const isEuSale = (invoice: EuStatementInvoice) => invoice.vatCountry === null && invoice.lines.some((l) => l.vatRateBp === 0 && supplierInOtherMemberState(invoice.customer, invoice.issueDate, l.nature))

async function companyFacts(companyId: string): Promise<EuStatementCompany> {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { vatNumber: true, vatRegime: true } })
  return { vatIdentified: Boolean(company?.vatNumber?.trim()), franchise293B: company?.vatRegime === 'franchise' }
}

/**
 * Posted sales to a customer that may be in another member state, whose
 * statement month may fall from `from` to `to`: issued in the range, or
 * delivered from the month before it (goods are declared at the latest for
 * the month after the delivery).
 */
async function euSales(companyId: string, from: string, to: string): Promise<LoadedSale[]> {
  const monthBefore = `${addIsoDays(`${from.slice(0, 7)}-01`, -1).slice(0, 7)}-01`
  return prisma.invoice.findMany({
    where: {
      companyId,
      direction: 'SALE',
      vatCountry: null,
      tiers: MAYBE_OTHER_MEMBER_STATE,
      lines: { some: { vatRateBp: 0 } },
      OR: [{ issueDate: { gte: isoDateToUtc(from), lte: isoDateToUtc(to) } }, { deliveryDate: { gte: isoDateToUtc(monthBefore), lte: isoDateToUtc(to) } }],
    },
    select: INVOICE_SELECT,
    orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
    take: MAX_INVOICES,
  })
}

const lastDayOfMonth = (month: string) => addIsoDays(`${addIsoDays(`${month}-28`, 4).slice(0, 7)}-01`, -1)

export interface EuStatementsView {
  /** "2026-03". */
  month: string
  /** The statements of the month: goods, services, each when the month has some. */
  statements: EuMonthStatement[]
  issues: EuStatementIssue[]
  /** Invoices of the month to an EU customer not counted yet: not posted, or their entry still a draft. */
  waiting: Array<{ id: string; number: string | null; reason: 'not_posted' | 'draft' }>
  /** The fines of a statement filed late or with omissions (CGI art. 1788 A), null when none is provided on that day. */
  fines: EuStatementFines | null
  /** The company has ever sold at 0 % to a customer of another member state: the page shows the card only then. */
  hasEuSales: boolean
}

/** The month whose statements are due next on `today`: the month before. */
function previousMonth(today: string): string {
  return addIsoDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7)
}

/** GET /api/companies/[id]/vat-returns/eu-statements: the états récapitulatifs of a month, the month before today by default. */
export async function loadEuStatements(companyId: string, query: EuStatementsQuery = {}): Promise<EuStatementsView> {
  const month = query.month ?? previousMonth(day(todayUtc()))
  const start = `${month}-01`
  const end = lastDayOfMonth(month)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) throw new ValidationError('Mois invalide : aaaa-mm')
  const [company, sales, anySale] = await Promise.all([
    companyFacts(companyId),
    euSales(companyId, start, end),
    prisma.invoice.findMany({ where: { companyId, direction: 'SALE', vatCountry: null, tiers: MAYBE_OTHER_MEMBER_STATE, lines: { some: { vatRateBp: 0 } } }, select: INVOICE_SELECT, take: 50 }),
  ])
  const counted: EuStatementInvoice[] = []
  const waiting: EuStatementsView['waiting'] = []
  for (const sale of sales) {
    const invoice = toStatementInvoice(sale)
    if (!isEuSale(invoice)) continue
    if (sale.entry?.status !== 'validated') {
      if (invoice.issueDate >= start && invoice.issueDate <= end) waiting.push({ id: invoice.id, number: invoice.number, reason: sale.entry ? 'draft' : 'not_posted' })
      continue
    }
    counted.push(invoice)
  }
  const { statements, issues } = euStatementsOf(counted, company)
  return {
    month,
    statements: statements.filter((s) => s.month === month),
    issues,
    waiting,
    fines: euStatementFines(end),
    hasEuSales: anySale.some((s) => isEuSale(toStatementInvoice(s))),
  }
}

/**
 * The statements of the validated sales since `from` the deadline calendar
 * shows (one deadline per kind and month), bounded by MAX_INVOICES.
 */
export async function loadEuStatementMonths(companyId: string, from: string, to: string): Promise<Array<{ statement: EuStatementKind; month: string; dueDate: string; customers: number }>> {
  const [company, sales] = await Promise.all([companyFacts(companyId), euSales(companyId, from, to)])
  const invoices = sales.filter((s) => s.entry?.status === 'validated').map(toStatementInvoice).filter(isEuSale)
  if (invoices.length === 0) return []
  return euStatementDeadlineFacts(euStatementsOf(invoices, company).statements)
}

/**
 * Calendar years whose purchases bear the VAT of another member state
 * (invoices of a supplier of another member state with VAT, not reverse
 * charged): that VAT is claimed back through the French portal (CGI art.
 * 289 D), by year, from `from`.
 */
export async function loadForeignVatByYear(companyId: string, from: string): Promise<Array<{ year: number; vatCents: number }>> {
  // The purchases flagged with the member state of their VAT (foreign-vat.ts), and those of a supplier of another member state bearing VAT
  const purchases = await prisma.invoice.findMany({
    where: { companyId, direction: 'PURCHASE', reverseCharge: null, totalVat: { gt: 0 }, issueDate: { gte: isoDateToUtc(from) }, OR: [{ vatCountry: { not: null } }, { tiers: MAYBE_OTHER_MEMBER_STATE }] },
    select: { issueDate: true, totalVat: true, typeCode: true, vatCountry: true, tiers: { select: { vatNumber: true, address: { select: { country: true } } } }, lines: { select: { nature: true } } },
    take: MAX_INVOICES,
  })
  const byYear = new Map<number, number>()
  for (const p of purchases) {
    // By the nature of the lines: Directive 2008/9/CE applies to Northern Ireland (XI) for goods (natureOfLines)
    if (p.vatCountry === null && !supplierInOtherMemberState({ vatNumber: p.tiers.vatNumber, country: p.tiers.address?.country }, day(p.issueDate), natureOfLines(p.lines))) continue
    const year = p.issueDate.getUTCFullYear()
    byYear.set(year, (byYear.get(year) ?? 0) + (p.typeCode === '381' ? -1 : 1) * cents(p.totalVat))
  }
  return [...byYear.entries()].filter(([, vat]) => vat > 0).map(([year, vatCents]) => ({ year, vatCents })).sort((a, b) => a.year - b.year)
}

/** The facts of a VAT period from `start` to `end` (checks.ts). */
export async function loadEuPeriodFacts(companyId: string, start: string, end: string): Promise<EuTradeFacts> {
  const range = { gte: isoDateToUtc(start), lte: isoDateToUtc(end) }
  const [company, sales, purchases] = await Promise.all([
    companyFacts(companyId),
    euSales(companyId, start, end),
    prisma.invoice.findMany({
      where: { companyId, direction: 'PURCHASE', issueDate: range, OR: [{ vatCountry: { not: null } }, { tiers: MAYBE_OTHER_MEMBER_STATE }] },
      select: {
        number: true,
        issueDate: true,
        typeCode: true,
        reverseCharge: true,
        vatCountry: true,
        totalExclTax: true,
        totalVat: true,
        entryId: true,
        tiers: { select: { name: true, vatNumber: true, address: { select: { country: true } } } },
        lines: { select: { nature: true, vatExemption: true } },
      },
      orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
      take: MAX_INVOICES,
    }),
  ])
  const invoices = sales.filter((s) => s.entry?.status === 'validated').map(toStatementInvoice).filter(isEuSale)
  const statements = euStatementsOf(invoices, company).statements.filter((s) => s.month >= start.slice(0, 7) && s.month <= end.slice(0, 7))
  // By the nature of the lines (natureOfLines): an acquisition of goods from Northern Ireland (XI) is intra-Community, a service from it is not
  const euPurchases = purchases.filter((p) => p.entryId !== null && (p.vatCountry !== null || supplierInOtherMemberState({ vatNumber: p.tiers.vatNumber, country: p.tiers.address?.country }, day(p.issueDate), natureOfLines(p.lines))))
  const notSelfAssessed = euPurchases
    .filter((p) => p.reverseCharge === null && cents(p.totalVat) === 0 && p.typeCode !== '381' && cents(p.totalExclTax) > 0 && p.lines.every((l) => l.vatExemption === null))
    .map((p) => ({ number: p.number ?? 'sans numéro', supplier: p.tiers.name, day: day(p.issueDate), baseCents: cents(p.totalExclTax) }))
  const foreignVat = euPurchases
    .filter((p) => p.reverseCharge === null && cents(p.totalVat) > 0)
    .map((p) => ({ number: p.number ?? 'sans numéro', supplier: p.tiers.name, vatCents: (p.typeCode === '381' ? -1 : 1) * cents(p.totalVat), country: p.vatCountry }))
  const goodsTrade = statements.some((s) => s.statement === 'goods') || euPurchases.some((p) => p.reverseCharge === 'INTRA_EU_ACQUISITION')
  return { notSelfAssessed, foreignVat, statements, goodsTrade, registerMovements: await countEuGoodsMovements(companyId, start, end) }
}
