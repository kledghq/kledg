/**
 * The refund claim of the VAT paid in other member states (CGI art. 289 D):
 * the posted purchases flagged with the member state of their VAT
 * (Invoice.vatCountry of a purchase, lib/invoices/foreign-vat.ts), by
 * calendar year and state of refund, with the rules of `euVatRefundClaim`
 * of @kledg/law (last day, least VAT, copy of the invoice). Kledg lists the
 * claim; the user files it on the portal of impots.gouv.fr.
 */

import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { euVatRefundYear, FOREIGN_VAT_ACCOUNT, type EuVatRefundYear, type ForeignVatInvoice } from '@/lib/invoices/foreign-vat'
import { todayParis } from '@/lib/accounting/entry-date'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'

export const EuVatRefundQuerySchema = z.object({
  year: z.coerce.number({ error: 'Année invalide' }).int().min(2018).max(2100).optional(),
})
export type EuVatRefundQuery = z.infer<typeof EuVatRefundQuerySchema>

export interface EuVatRefundView {
  /** The company has at least one purchase flagged with another member state's VAT. */
  hasForeignVat: boolean
  year: number
  /** Null: a year the law holds no rules for (before 2018-10-10). */
  claim: EuVatRefundYear | null
  account: { number: string; label: string }
}

const MAX_INVOICES = 5000
const cents = (value: { toString(): string } | null) => (value ? (parseCents(value.toString()) ?? 0) : 0)

/** The claim of `year`, the previous calendar year by default (the one whose claim is due by 30 September). */
export async function loadEuVatRefund(companyId: string, query: EuVatRefundQuery = {}): Promise<EuVatRefundView> {
  const year = query.year ?? Number(todayParis().slice(0, 4)) - 1
  const [any, rows] = await Promise.all([
    prisma.invoice.findFirst({ where: { companyId, direction: 'PURCHASE', vatCountry: { not: null } }, select: { id: true } }),
    prisma.invoice.findMany({
      where: { companyId, direction: 'PURCHASE', vatCountry: { not: null }, entryId: { not: null }, issueDate: { gte: isoDateToUtc(`${year}-01-01`), lte: isoDateToUtc(`${year}-12-31`) } },
      select: { id: true, number: true, issueDate: true, typeCode: true, vatCountry: true, totalExclTax: true, totalVat: true, tiers: { select: { name: true } } },
      orderBy: [{ issueDate: 'asc' }, { number: 'asc' }],
      take: MAX_INVOICES,
    }),
  ])
  const invoices: ForeignVatInvoice[] = rows.map((r) => ({
    id: r.id,
    number: r.number ?? 'sans numéro',
    supplier: r.tiers.name,
    day: calendarDayOf(r.issueDate) as string,
    country: r.vatCountry as string,
    baseCents: cents(r.totalExclTax),
    vatCents: cents(r.totalVat),
    creditNote: r.typeCode === '381',
  }))
  return { hasForeignVat: any !== null, year, claim: euVatRefundYear(year, invoices), account: { number: FOREIGN_VAT_ACCOUNT.root, label: FOREIGN_VAT_ACCOUNT.label } }
}
