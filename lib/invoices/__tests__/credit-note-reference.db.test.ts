/**
 * The invoice a credit note corrects (CGI art. 289, I, 5: a document that
 * modifies the initial invoice refers to it specifically and
 * unambiguously), against PostgreSQL (skipped without the server): set on
 * a credit note at creation and on edit, refused on an invoice or toward a
 * credit note, a purchase or another company's invoice, cleared when the
 * document stops being a credit note; the e-invoice carries it (BT-25,
 * BT-26) and the warning FR-AVOIR goes. Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('credit_note_reference')
})

vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from './helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let invoices: typeof import('../manage-invoices.service')
let books: Books
let other: Books

const line = { label: 'Conseil', quantity: '1', unitPriceCents: 100_000, vatRateBp: 2000, accountCode: null, nature: 'SERVICES' as const, fixedAsset: false }

describe.skipIf(!available)('credit note reference (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('credit_note_reference')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    invoices = await import('../manage-invoices.service')
    books = await seedBooks(prisma, svc, { siren: '930000120', slug: 'cnr-seller' })
    other = await seedBooks(prisma, svc, { siren: '930000104', slug: 'cnr-other' })
    const seat = await prisma.address.create({ data: { companyId: books.companyId, street: '1 rue de la Paix', postalCode: '75002', city: 'Paris', country: 'FR' } })
    await prisma.company.update({ where: { id: books.companyId }, data: { name: 'Atelier Martin', legalType: 'SASU', shareCapital: 1000, rcsCity: 'Paris', vatNumber: 'FR42930000120', vatRegime: 'normal', headquartersAddressId: seat.id } })
    const customerAddress = await prisma.address.create({ data: { companyId: books.companyId, street: '8 quai des Chartrons', postalCode: '33000', city: 'Bordeaux', country: 'FR' } })
    await prisma.tiers.update({ where: { id: books.customerId }, data: { name: 'Papeterie Durand', siren: '930000104', vatNumber: 'FR91930000104', addressId: customerAddress.id } })
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('links a credit note to the sale it corrects, refuses the wrong targets and clears the link off a credit note', async () => {
    const sale = (number: string, extra: Record<string, unknown> = {}) =>
      invoices.createInvoice(books.companyId, { direction: 'SALE', numbering: 'recorded', tiersId: books.customerId, number, issueDate: '2026-09-15', dueDate: '2026-10-15', typeCode: '380', lines: [line], ...extra } as never)
    const invoice = await sale('F-1')
    const note = await sale('AV-1', { typeCode: '381', creditedInvoiceId: invoice.id })
    expect(note.creditedInvoice).toEqual({ id: invoice.id, number: 'F-1', issueDate: '2026-09-15' })

    await expect(sale('F-2', { creditedInvoiceId: invoice.id })).rejects.toThrow('Seul un avoir rectifie une facture')
    await expect(sale('AV-2', { typeCode: '381', creditedInvoiceId: note.id })).rejects.toThrow('pas un autre avoir')
    const purchase = await invoices.createInvoice(books.companyId, { direction: 'PURCHASE', tiersId: books.supplierId, number: 'A-1', issueDate: '2026-09-02', dueDate: '2026-10-02', typeCode: '380', lines: [line] } as never)
    await expect(sale('AV-3', { typeCode: '381', creditedInvoiceId: purchase.id })).rejects.toThrow('facture de vente')
    const foreign = await invoices.createInvoice(other.companyId, { direction: 'SALE', numbering: 'recorded', tiersId: other.customerId, number: 'X-1', issueDate: '2026-09-02', dueDate: '2026-10-02', typeCode: '380', lines: [line] } as never)
    await expect(sale('AV-4', { typeCode: '381', creditedInvoiceId: foreign.id })).rejects.toThrow('Facture rectifiée introuvable')

    // Edited: absent keeps the link, a change of type clears it
    const base = { tiersId: books.customerId, number: 'AV-1', issueDate: '2026-09-16', dueDate: '2026-10-15', lines: [line] }
    expect((await invoices.updateInvoice(books.companyId, note.id, { ...base, typeCode: '381' } as never)).creditedInvoice?.id).toBe(invoice.id)
    expect((await invoices.updateInvoice(books.companyId, note.id, { ...base, typeCode: '380' } as never)).creditedInvoice).toBeNull()
    expect((await invoices.updateInvoice(books.companyId, note.id, { ...base, typeCode: '381', creditedInvoiceId: invoice.id } as never)).creditedInvoice?.number).toBe('F-1')
  })

  it('writes the corrected invoice in the e-invoice of the credit note (BT-25, BT-26), without the FR-AVOIR warning', async () => {
    const { checkEInvoice, exportEInvoice } = await import('@/lib/e-invoicing/export-e-invoice.service')
    const note = await prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, number: 'AV-1' }, select: { id: true } })
    const checked = await checkEInvoice(books.companyId, note.id)
    expect(checked.document.precedingInvoice).toEqual({ number: 'F-1', issueDate: '2026-09-15' })
    expect(checked.issues.map((i) => i.rule)).not.toContain('FR-AVOIR')
    const { content } = await exportEInvoice(books.companyId, note.id, 'cii')
    const cii = typeof content === 'string' ? content : new TextDecoder().decode(content)
    expect(cii).toMatch(/<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>F-1<\/ram:IssuerAssignedID>/)
  })
})
