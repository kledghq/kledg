/**
 * Checks the integrity of the invoices a company keeps in Kledg (LPF art.
 * L102 B bis, lib/invoices/integrity.ts): every posted invoice is compared
 * with the seal computed when it was posted, and every e-invoice file
 * received is compared with the SHA-256 of its bytes. Reads only, by pages
 * (no list grows unbounded in memory). sealPostedInvoices seals the posted
 * invoices that have no seal (posted before the seal existed): the seal then
 * proves their content from that day on, which the result and the audit log
 * say.
 */

import { prisma } from '@/lib/prisma'
import { writeAuditLog } from '@/lib/audit'
import { readReceiptFileBytes, RECEIPT_FILE_SELECT } from '@/lib/receipts/receipt-file-store'
import { calendarDayOf } from '@/lib/utils/date'
import { INVOICE_SEAL_SELECT, invoiceSeal } from './integrity'

const PAGE = 500
/** Received files read again at most per check: each is read from storage. */
const MAX_FILES = 2000

export interface AlteredInvoice {
  id: string
  number: string | null
  direction: 'SALE' | 'PURCHASE'
  issueDate: string
}

export interface InvoicesIntegrityReport {
  /** Posted invoices whose content still gives their seal. */
  verified: number
  /** Posted invoices whose content no longer gives their seal: changed outside Kledg. */
  altered: AlteredInvoice[]
  /** Posted invoices without a seal (posted before Kledg sealed invoices). */
  unsealed: number
  /** Received e-invoice files whose bytes still give their SHA-256, and those that do not (or are unreadable). */
  files: { verified: number; altered: Array<{ invoiceId: string; number: string | null }>; skipped: number }
  ok: boolean
}

export async function verifyInvoicesIntegrity(companyId: string): Promise<InvoicesIntegrityReport> {
  let verified = 0
  let unsealed = 0
  const altered: AlteredInvoice[] = []
  let cursor: string | undefined
  for (;;) {
    const rows = await prisma.invoice.findMany({
      where: { companyId, entryId: { not: null } },
      select: { ...INVOICE_SEAL_SELECT, contentSha256: true },
      orderBy: { id: 'asc' },
      take: PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    })
    for (const row of rows) {
      if (!row.contentSha256) unsealed++
      else if (invoiceSeal(row) === row.contentSha256) verified++
      else altered.push({ id: row.id, number: row.number, direction: row.direction, issueDate: calendarDayOf(row.issueDate) as string })
    }
    if (rows.length < PAGE) break
    cursor = rows[rows.length - 1].id
  }

  const documents = await prisma.invoice.findMany({
    where: { companyId, documentFileId: { not: null } },
    select: { id: true, number: true, documentFileId: true },
    orderBy: { issueDate: 'desc' },
    take: MAX_FILES,
  })
  const total = await prisma.invoice.count({ where: { companyId, documentFileId: { not: null } } })
  const files: InvoicesIntegrityReport['files'] = { verified: 0, altered: [], skipped: Math.max(0, total - MAX_FILES) }
  for (const document of documents.slice(0, MAX_FILES)) {
    // One row at a time (a row stored in the database carries its bytes); the read checks size and SHA-256
    const row = await prisma.receiptFile.findFirst({ where: { id: document.documentFileId as string, companyId }, select: RECEIPT_FILE_SELECT })
    const intact = row ? await readReceiptFileBytes(row).then(() => true, () => false) : false
    if (intact) files.verified++
    else files.altered.push({ invoiceId: document.id, number: document.number })
  }

  return { verified, altered, unsealed, files, ok: altered.length === 0 && files.altered.length === 0 }
}

/** Seals the posted invoices of the company that have no seal yet; returns how many. */
export async function sealPostedInvoices(companyId: string, options: { now?: Date } = {}): Promise<{ sealed: number }> {
  const now = options.now ?? new Date()
  let sealed = 0
  for (;;) {
    const rows = await prisma.invoice.findMany({ where: { companyId, entryId: { not: null }, contentSha256: null }, select: INVOICE_SEAL_SELECT, take: PAGE })
    if (rows.length === 0) break
    for (const row of rows) {
      // Only a row still posted and unsealed: a concurrent unposting or sealing wins
      const done = await prisma.invoice.updateMany({ where: { id: row.id, companyId, entryId: { not: null }, contentSha256: null }, data: { contentSha256: invoiceSeal(row), sealedAt: now } })
      sealed += done.count
    }
    if (rows.length < PAGE) break
  }
  await writeAuditLog('info', `Posted invoices sealed: ${sealed}`, { action: 'SEAL_INVOICES', companyId, metadata: { sealed } })
  return { sealed }
}
