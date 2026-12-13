/**
 * GAPS 34, 36 and 37 against PostgreSQL (skipped without the server):
 * - a deposit invoice (386) posts to 4191 or 4091, its VAT of goods waits
 *   on 44574 and moves to 44571 with the payment (CGI art. 269, 2, a);
 * - the delivery date of a reverse charged purchase dates its
 *   self-assessed VAT: an entry of its own on the day it was due when that
 *   day is in an earlier month and an open year holds it (CGI art. 269, 2,
 *   b bis and d), else the VAT stays with the invoice and the page says so;
 *   unposting deletes both entries;
 * - the mention of the delivery date on a sale (CGI ann. II art. 242 nonies
 *   A, I, 10°);
 * - the write-off of an unpaid sale: loss on 6541, collected VAT taken back
 *   on 44571 (CGI art. 272, 1) only once the invoice was corrected, pending
 *   VAT of services cancelled on 44574, status "passée en perte", no
 *   payment while written off, undone while a draft.
 * Fictitious data.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('invoices_delivery_write_off')
  return { user: { id: 'u-admin', email: 'admin@test.local', name: 'Admin', role: 'admin' } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))

import { NextRequest } from 'next/server'

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from './helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let invoices: typeof import('../manage-invoices.service')
let posting: typeof import('../post-invoice.service')
let payments: typeof import('../invoice-payments.service')
let writeOff: typeof import('../write-off-invoice.service')
let errors: typeof import('@/lib/accounting/errors')
type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
let route: { GET: Handler; POST: Handler; DELETE: Handler }

const line = (label: string, quantity: string, unitPriceCents: number, vatRateBp: number, extra: Record<string, unknown> = {}) => ({
  label,
  quantity,
  unitPriceCents,
  vatRateBp,
  accountCode: null,
  nature: 'SERVICES' as const,
  fixedAsset: false,
  ...extra,
})

async function entryLines(entryId: string) {
  const rows = await prisma.entryLine.findMany({
    where: { accountingEntryId: entryId },
    select: { debit: true, credit: true, auxiliaryAccountNumber: true, account: { select: { code: true } } },
    orderBy: { id: 'asc' },
  })
  return rows.map((r) => ({ code: r.account.code, debit: r.debit.toString(), credit: r.credit.toString(), aux: r.auxiliaryAccountNumber }))
}

const sorted = <T extends { code: string; debit: string; credit: string }>(lines: T[]) =>
  lines.map((l) => [l.code, l.debit, l.credit]).sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))

describe.skipIf(!available)('delivery date, deposit invoices and write-off (PostgreSQL)', () => {
  let books: Books

  beforeAll(async () => {
    await prepareTestDatabase('invoices_delivery_write_off')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    invoices = await import('../manage-invoices.service')
    posting = await import('../post-invoice.service')
    payments = await import('../invoice-payments.service')
    writeOff = await import('../write-off-invoice.service')
    errors = await import('@/lib/accounting/errors')
    route = (await import('@/app/api/invoices/[id]/write-off/route')) as unknown as typeof route
  })
  beforeEach(async () => {
    await prepareTestDatabase('invoices_delivery_write_off')
    await prisma.user.create({ data: { id: 'u-admin', email: 'admin@test.local', name: 'Admin', role: 'admin' } })
    books = await seedBooks(prisma, svc, { siren: '900000101', slug: 'livraisons-acomptes' })
    await prisma.company.update({ where: { id: books.companyId }, data: { invoiceNumbering: { mode: 'MANUAL' } } })
    for (const [code, label] of [
      ['4191', 'Clients - Avances et acomptes reçus sur commandes'],
      ['4091', 'Fournisseurs - Avances et acomptes versés sur commandes'],
      ['607', 'Achats de marchandises'],
    ]) {
      await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code, label } })
    }
  })
  afterAll(async () => {
    await prisma?.$disconnect()
  })

  describe('deposit invoice (386)', () => {
    it('a sale of goods: 4191 instead of revenue, its VAT waits on 44574 and moves to 44571 with the payment', async () => {
      const invoice = await invoices.createInvoice(books.companyId, {
        direction: 'SALE',
        tiersId: books.customerId,
        number: 'AC1',
        issueDate: '2026-03-01',
        typeCode: '386',
        lines: [line('Acompte 30 % sur commande', '1', 30_000, 2000, { nature: 'GOODS', accountCode: '707000' })],
      })
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      expect(sorted(await entryLines(posted.entryId))).toEqual([
        ['411000', '360', '0'],
        ['4191', '0', '300'],
        ['445740', '0', '60'],
      ])
      const detail = await invoices.getInvoice(books.companyId, invoice.id)
      expect(detail.depositNote).toContain('4191')
      expect(detail.depositNote).toContain('CGI art. 269, 2, a')

      await svc.validateEntries(books.companyId, [posted.entryId])
      const paid = await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-03-10', '360.00'))
      const transfer = await prisma.invoicePayment.findFirstOrThrow({ where: { id: paid.paymentId } })
      expect(sorted(await entryLines(transfer.vatTransferEntryId!))).toEqual([
        ['445710', '0', '60'],
        ['445740', '60', '0'],
      ])
      // A deposit invoice is not written off
      await expect(writeOff.previewInvoiceWriteOff(books.companyId, invoice.id, { date: '2026-11-30', event: 'irrecoverable', invoiceCorrected: true })).rejects.toBeInstanceOf(errors.ValidationError)
    })

    it('a purchase: 4091, its VAT deductible once paid (44588); never an intra-Community reverse charge', async () => {
      const invoice = await invoices.createInvoice(books.companyId, {
        direction: 'PURCHASE',
        tiersId: books.supplierId,
        number: 'FA-9',
        issueDate: '2026-03-01',
        typeCode: '386',
        lines: [line('Acompte commande', '1', 50_000, 2000, { nature: 'GOODS' })],
      })
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      expect(sorted(await entryLines(posted.entryId))).toEqual([
        ['401000', '0', '600'],
        ['4091', '500', '0'],
        ['44588', '100', '0'],
      ])
      await expect(
        invoices.createInvoice(books.companyId, {
          direction: 'PURCHASE',
          tiersId: books.supplierId,
          number: 'FA-10',
          issueDate: '2026-03-01',
          typeCode: '386',
          reverseCharge: 'INTRA_EU_ACQUISITION',
          lines: [line('Acompte', '1', 50_000, 0, { nature: 'GOODS' })],
        }),
      ).rejects.toThrow(/CGI art\. 269, 2, d/)
    })

    it('a deposit on an order of a fixed asset: 4091 during the year, not 238 (PCG art. 1214-40; GAPS 122)', async () => {
      const invoice = await invoices.createInvoice(books.companyId, {
        direction: 'PURCHASE',
        tiersId: books.supplierId,
        number: 'FA-11',
        issueDate: '2026-03-02',
        typeCode: '386',
        lines: [line('Acompte machine', '1', 100_000, 2000, { nature: 'GOODS', fixedAsset: true, accountCode: '2154' })],
      })
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      const lines = sorted(await entryLines(posted.entryId))
      expect(lines.filter(([code]) => code.startsWith('23'))).toEqual([])
      expect(lines).toContainEqual(['4091', '1000', '0'])
      expect(invoices.depositInvoiceNote('PURCHASE', '2026-03-02')).toContain('virez l’acompte au compte 238 (immobilisation corporelle) ou 237 (incorporelle)')
    })
  })

  describe('delivery date', () => {
    const acquisition = (number: string, issueDate: string, deliveryDate: string | null, kind: 'INTRA_EU_ACQUISITION' | 'FOREIGN_SERVICES' = 'INTRA_EU_ACQUISITION') =>
      invoices.createInvoice(books.companyId, {
        direction: 'PURCHASE',
        tiersId: books.supplierId,
        number,
        issueDate,
        deliveryDate,
        typeCode: '380',
        reverseCharge: kind,
        lines: [line(kind === 'INTRA_EU_ACQUISITION' ? 'Machines' : 'Conseil', '1', 100_000, 0, { nature: kind === 'INTRA_EU_ACQUISITION' ? 'GOODS' : 'SERVICES', accountCode: kind === 'INTRA_EU_ACQUISITION' ? '607' : '6241' })],
      })

    it('books the VAT of an intra-Community acquisition on the 15th of the month after the delivery, in an entry of its own', async () => {
      const invoice = await acquisition('DE-1', '2026-05-20', '2026-03-10')
      expect(invoice.deliveryDate).toBe('2026-03-10')
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      expect(sorted(await entryLines(posted.entryId))).toEqual([
        ['401000', '0', '1000'],
        ['607', '1000', '0'],
      ])
      const row = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id }, select: { vatDueEntry: { select: { id: true, date: true, status: true, journal: { select: { code: true } } } } } })
      expect(row.vatDueEntry).toMatchObject({ status: 'draft', journal: { code: 'OD' } })
      expect(row.vatDueEntry!.date.toISOString().slice(0, 10)).toBe('2026-04-15')
      expect(sorted(await entryLines(row.vatDueEntry!.id))).toEqual([
        ['4452', '0', '200'],
        ['445660', '200', '0'],
      ])
      const detail = await invoices.getInvoice(books.companyId, invoice.id)
      expect(detail.vatDueEntry).toMatchObject({ id: row.vatDueEntry!.id, date: '2026-04-15' })
      expect(detail.reverseCharge?.note).toContain('exigible le 15/04/2026')
      expect(detail.reverseCharge?.note).toContain('écriture distincte')

      // Unposting deletes both drafts; refused once the VAT entry is validated
      await posting.unpostInvoice(books.companyId, invoice.id)
      expect(await prisma.accountingEntry.count({ where: { id: { in: [posted.entryId, row.vatDueEntry!.id] } } })).toBe(0)
      const again = await posting.postInvoice(books.companyId, invoice.id)
      const due = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id }, select: { vatDueEntryId: true } })
      await svc.validateEntries(books.companyId, [due.vatDueEntryId!])
      await expect(posting.unpostInvoice(books.companyId, invoice.id)).rejects.toBeInstanceOf(errors.ConflictError)
      expect(await prisma.accountingEntry.count({ where: { id: again.entryId } })).toBe(1)
    })

    it('keeps the VAT with the invoice when the delivery is in its month, or when no open year holds the due day', async () => {
      const sameMonth = await acquisition('DE-2', '2026-05-20', '2026-04-25')
      const posted = await posting.postInvoice(books.companyId, sameMonth.id)
      expect((await entryLines(posted.entryId)).some((l) => l.code === '4452')).toBe(true)
      expect((await prisma.invoice.findUniqueOrThrow({ where: { id: sameMonth.id } })).vatDueEntryId).toBeNull()

      // A service performed in 2025, a closed year: the VAT stays in the entry of the invoice, the note says to correct the return
      const old = await acquisition('US-1', '2026-01-10', '2025-12-15', 'FOREIGN_SERVICES')
      const oldPosted = await posting.postInvoice(books.companyId, old.id)
      expect(sorted(await entryLines(oldPosted.entryId))).toEqual([
        ['401000', '0', '1000'],
        ['445660', '200', '0'],
        // A supplier established outside the Union: due on a sub-account of 4457, not 4452 (PCG art. 1214-44)
        ['44572', '0', '200'],
        ['6241', '1000', '0'],
      ])
      const detail = await invoices.getInvoice(books.companyId, old.id)
      expect(detail.vatDueEntry).toBeNull()
      expect(detail.reverseCharge?.note).toContain('n’a pas pu la comptabiliser')
    })

    it('gives the mention of a sale whose delivery date differs, and refuses an implausible date', async () => {
      const sale = await invoices.createInvoice(books.companyId, {
        direction: 'SALE',
        tiersId: books.customerId,
        number: 'V1',
        issueDate: '2026-03-05',
        deliveryDate: '2026-02-26',
        typeCode: '380',
        lines: [line('Livraison', '1', 10_000, 2000, { nature: 'GOODS' })],
      })
      expect((await invoices.getInvoice(books.companyId, sale.id)).deliveryMention).toMatch(/^Date de livraison ou de fin d’exécution de la prestation\s?: 26\/02\/2026$/)
      expect(invoices.deliveryMention({ typeCode: '380', issueDay: '2026-03-05', deliveryDay: '2026-03-05' })).toBeNull()
      expect(invoices.deliveryMention({ typeCode: '386', issueDay: '2026-03-05', deliveryDay: '2026-03-01' })).toMatch(/^Date de versement de l’acompte/)
      await expect(
        invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number: 'V2', issueDate: '2026-03-05', deliveryDate: '2028-01-01', typeCode: '380', lines: [line('A', '1', 100, 2000)] }),
      ).rejects.toBeInstanceOf(errors.ValidationError)
    })
  })

  describe('write-off of an unpaid sale', () => {
    async function validatedSale(number: string, nature: 'GOODS' | 'SERVICES') {
      const invoice = await invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number, issueDate: '2026-03-01', typeCode: '380', lines: [line('Vente', '1', 100_000, 2000, { nature })] })
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      await svc.validateEntries(books.companyId, [posted.entryId])
      return invoice
    }

    it('refuses before the invoice is corrected (until 2026), then books the loss and takes the collected VAT back', async () => {
      const invoice = await validatedSale('V20', 'GOODS')
      const preview = await writeOff.previewInvoiceWriteOff(books.companyId, invoice.id, { date: '2026-11-30', event: 'irrecoverable', invoiceCorrected: false })
      expect(preview).toMatchObject({ receivableCents: 120_000, lossCents: 100_000, collectedVatCents: 20_000, lossAccountCode: '6541', correctionRequired: true, source: 'CGI art. 272, 1' })
      expect(preview.refusal).not.toBeNull()
      await expect(writeOff.writeOffInvoice(books.companyId, invoice.id, { date: '2026-11-30', event: 'irrecoverable', invoiceCorrected: false })).rejects.toThrow(/Facture demeurée impayée/)
      // Never before the invoice
      await expect(writeOff.writeOffInvoice(books.companyId, invoice.id, { date: '2026-02-01', event: 'irrecoverable', invoiceCorrected: true })).rejects.toBeInstanceOf(errors.ValidationError)

      const done = await writeOff.writeOffInvoice(books.companyId, invoice.id, { date: '2026-11-30', event: 'irrecoverable', invoiceCorrected: true })
      const lines = await entryLines(done.entryId)
      expect(sorted(lines)).toEqual([
        ['411000', '0', '1200'],
        ['445710', '200', '0'],
        ['6541', '1000', '0'],
      ])
      expect(lines.find((l) => l.code === '411000')?.aux).toBe('C00001')
      const detail = await invoices.getInvoice(books.companyId, invoice.id)
      expect(detail).toMatchObject({ status: 'written_off', remainingCents: 0, writtenOffCents: 120_000, writeOff: { amountCents: 120_000, entry: { id: done.entryId, status: 'draft', date: '2026-11-30' } } })

      // No payment, no second write-off while it holds
      const paymentLine = await books.payment('customer', '2026-12-02', '1200.00')
      expect((await payments.listPaymentCandidates(books.companyId, invoice.id)).candidates).toEqual([])
      await expect(payments.recordInvoicePayment(books.companyId, invoice.id, paymentLine)).rejects.toBeInstanceOf(errors.ConflictError)
      await expect(writeOff.writeOffInvoice(books.companyId, invoice.id, { date: '2026-12-01', event: 'irrecoverable', invoiceCorrected: true })).rejects.toBeInstanceOf(errors.ConflictError)

      // Undone while a draft
      await writeOff.cancelInvoiceWriteOff(books.companyId, invoice.id)
      expect(await prisma.accountingEntry.count({ where: { id: done.entryId } })).toBe(0)
      expect((await invoices.getInvoice(books.companyId, invoice.id)).status).toBe('posted')
    })

    it('writes off what a part payment left, cancelling the VAT of services still waiting on 44574', async () => {
      const invoice = await validatedSale('V21', 'SERVICES')
      await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-04-02', '600.00'))
      const done = await writeOff.writeOffInvoice(books.companyId, invoice.id, { date: '2027-02-01', event: 'irrecoverable', invoiceCorrected: false }).catch((e) => e)
      // 2027 is not open in these books: refused with the reason
      expect(done).toBeInstanceOf(errors.ValidationError)
      const result = await writeOff.writeOffInvoice(books.companyId, invoice.id, { date: '2026-10-01', event: 'irrecoverable', invoiceCorrected: false })
      expect(result).toMatchObject({ receivableCents: 60_000, collectedVatCents: 0, pendingVatCents: 10_000, lossCents: 50_000 })
      expect(sorted(await entryLines(result.entryId))).toEqual([
        ['411000', '0', '600'],
        ['445740', '100', '0'],
        ['6541', '500', '0'],
      ])
      // The payments of a written-off invoice stay as they are
      const detail = await invoices.getInvoice(books.companyId, invoice.id)
      await expect(payments.removeInvoicePayment(books.companyId, invoice.id, detail.payments[0].id)).rejects.toBeInstanceOf(errors.ConflictError)
    })

    it('serves the preview, the write-off and its cancellation through GET, POST and DELETE /api/invoices/[id]/write-off', async () => {
      const invoice = await validatedSale('V23', 'GOODS')
      const params = { params: Promise.resolve({ id: invoice.id }) }
      const url = `http://localhost/api/invoices/${invoice.id}/write-off`
      const preview = await route.GET(new NextRequest(`${url}?date=2026-11-30&event=irrecoverable&invoiceCorrected=false`), params)
      expect(preview.status).toBe(200)
      expect(await preview.json()).toMatchObject({ receivableCents: 120_000, collectedVatCents: 20_000, lossAccountCode: '6541', correctionRequired: true })
      const refused = await route.POST(new NextRequest(url, { method: 'POST', body: JSON.stringify({ date: '2026-11-30', event: 'irrecoverable' }), headers: { 'content-type': 'application/json' } }), params)
      expect(refused.status).toBe(400)
      const created = await route.POST(new NextRequest(url, { method: 'POST', body: JSON.stringify({ date: '2026-11-30', event: 'irrecoverable', invoiceCorrected: true }), headers: { 'content-type': 'application/json' } }), params)
      expect(created.status).toBe(201)
      const { entryId } = await created.json()
      expect((await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).writeOffEntryId).toBe(entryId)
      const cancelled = await route.DELETE(new NextRequest(url, { method: 'DELETE' }), params)
      expect(cancelled.status).toBe(200)
      expect((await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).writeOffEntryId).toBeNull()
    })

    it('refuses a purchase and an invoice whose entry is not validated', async () => {
      const draft = await invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number: 'V22', issueDate: '2026-03-01', typeCode: '380', lines: [line('Vente', '1', 1000, 2000)] })
      await posting.postInvoice(books.companyId, draft.id)
      await expect(writeOff.writeOffInvoice(books.companyId, draft.id, { date: '2026-10-01', event: 'irrecoverable', invoiceCorrected: true })).rejects.toBeInstanceOf(errors.ConflictError)
      const purchase = await invoices.createInvoice(books.companyId, { direction: 'PURCHASE', tiersId: books.supplierId, number: 'A1', issueDate: '2026-03-01', typeCode: '380', lines: [line('Achat', '1', 1000, 2000)] })
      await expect(writeOff.writeOffInvoice(books.companyId, purchase.id, { date: '2026-10-01', event: 'irrecoverable', invoiceCorrected: true })).rejects.toBeInstanceOf(errors.ValidationError)
    })
  })
})
