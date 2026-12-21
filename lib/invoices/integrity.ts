/**
 * Integrity seal of an invoice (LPF art. L102 B bis, from 1 January 2027:
 * the invoices are kept so as to guarantee "l'authenticité de leur origine,
 * l'intégrité de leur contenu et leur lisibilité" until the end of the
 * retention period).
 *
 * When Kledg posts an invoice it computes the SHA-256 of its legal content
 * (number, type, dates, parties, references, addresses, lines, VAT
 * breakdown, totals; not the link of a credit note to the invoice it
 * corrects, which a Stripe import may add later) written in a canonical form, and stores it with the
 * day (Invoice.contentSha256, sealedAt). verifyInvoicesIntegrity recomputes
 * it: a posted invoice whose content no longer gives its seal was changed
 * outside Kledg's paths. Unposting an invoice (its entry still a draft)
 * removes the seal, and posting again seals the new content; both are in
 * the audit log. The file of an invoice received as an e-invoice keeps the
 * SHA-256 of its bytes (ReceiptFile.sha256), checked again the same way.
 *
 * Server only (node:crypto); the canonical form is a pure function, tested.
 */

import { createHash } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { calendarDayOf } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'

/** The columns the seal covers. */
export const INVOICE_SEAL_SELECT = {
  id: true,
  direction: true,
  number: true,
  typeCode: true,
  issueDate: true,
  dueDate: true,
  deliveryDate: true,
  currency: true,
  tiersId: true,
  sellerSiren: true,
  sellerVatNumber: true,
  buyerSiren: true,
  buyerVatNumber: true,
  purchaseOrderReference: true,
  deliveryNoteReference: true,
  deliveryAddress: true,
  billingAddress: true,
  reverseCharge: true,
  reverseChargeRateBp: true,
  documentFileId: true,
  totalExclTax: true,
  totalVat: true,
  totalInclTax: true,
  lines: { orderBy: { position: 'asc' }, select: { position: true, label: true, quantity: true, unitPrice: true, vatRateBp: true, totalExclTax: true, nature: true, vatExemption: true } },
  vatBreakdown: { orderBy: { vatRateBp: 'asc' }, select: { vatRateBp: true, baseAmount: true, vatAmount: true } },
} satisfies Prisma.InvoiceSelect

export type SealedInvoiceRow = Prisma.InvoiceGetPayload<{ select: typeof INVOICE_SEAL_SELECT }>

/** JSON with the keys of every object sorted: the same content always gives the same text. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(',')}}`
}

const cents = (value: { toString(): string }) => parseCents(value) ?? 0

/** The legal content of an invoice in canonical form (amounts in cents, days as yyyy-mm-dd), version 1. */
export function invoiceSealContent(row: SealedInvoiceRow): string {
  return canonicalJson({
    v: 1,
    direction: row.direction,
    number: row.number,
    typeCode: row.typeCode,
    issueDate: calendarDayOf(row.issueDate),
    dueDate: calendarDayOf(row.dueDate),
    deliveryDate: calendarDayOf(row.deliveryDate),
    currency: row.currency,
    tiersId: row.tiersId,
    seller: { siren: row.sellerSiren, vatNumber: row.sellerVatNumber },
    buyer: { siren: row.buyerSiren, vatNumber: row.buyerVatNumber },
    purchaseOrderReference: row.purchaseOrderReference,
    deliveryNoteReference: row.deliveryNoteReference,
    deliveryAddress: row.deliveryAddress ?? null,
    billingAddress: row.billingAddress ?? null,
    reverseCharge: row.reverseCharge ? { kind: row.reverseCharge, rateBp: row.reverseChargeRateBp } : null,
    documentFileId: row.documentFileId,
    lines: row.lines.map((l) => ({
      position: l.position,
      label: l.label,
      quantity: l.quantity.toString(),
      unitPriceCents: cents(l.unitPrice),
      vatRateBp: l.vatRateBp,
      totalExclTaxCents: cents(l.totalExclTax),
      nature: l.nature,
      vatExemption: l.vatExemption,
    })),
    vatBreakdown: row.vatBreakdown.map((b) => ({ vatRateBp: b.vatRateBp, baseCents: cents(b.baseAmount), vatCents: cents(b.vatAmount) })),
    totals: { exclTaxCents: cents(row.totalExclTax), vatCents: cents(row.totalVat), inclTaxCents: cents(row.totalInclTax) },
  })
}

/** SHA-256 (hex) of the canonical content: the seal stored at posting. */
export function invoiceSeal(row: SealedInvoiceRow): string {
  return createHash('sha256').update(invoiceSealContent(row), 'utf8').digest('hex')
}

/** The seal of an invoice read in `tx`, to store with the posting. */
export async function sealInvoiceInTx(tx: Prisma.TransactionClient, invoiceId: string, now = new Date()): Promise<{ contentSha256: string; sealedAt: Date }> {
  const row = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: INVOICE_SEAL_SELECT })
  return { contentSha256: invoiceSeal(row), sealedAt: now }
}
