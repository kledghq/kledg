/**
 * Purchase and sales ledger against PostgreSQL (skipped without the server):
 * tiers rules and the auxiliary account helper, invoices with several VAT
 * rates, posting to the fiscal year containing the invoice date (never
 * another one), accounts and tiers of another company refused, payments
 * from reconciled bank lines with lettering once paid, partial payments
 * without lettering, VAT on receipts moved from 44574 to 44571, unposting,
 * concurrent posts, the tiers names and terms in the aged balance, and the
 * lists read by a sync (changes since an instant, cursors): a payment,
 * lettering, validation or deletion of the entry is a change of the invoice
 * (triggers of migration 20261204090000_invoice_change_tracking).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('invoices')
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from './helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let invoices: typeof import('../manage-invoices.service')
let posting: typeof import('../post-invoice.service')
let payments: typeof import('../invoice-payments.service')
let tiersSvc: typeof import('@/lib/tiers/manage-tiers.service')
let attach: typeof import('@/lib/tiers/attach-auxiliary-accounts.service')
let reports: typeof import('@/lib/reports/third-parties/get-third-party-reports.service')
let vat: typeof import('@/lib/companies/vat-settings.service')
let errors: typeof import('@/lib/accounting/errors')
let lettering: typeof import('@/lib/lettering/lettering.service')

const NOW = new Date('2026-06-15T10:00:00Z')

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
    select: { debit: true, credit: true, auxiliaryAccountNumber: true, letteringCode: true, account: { select: { code: true, fiscalYearId: true } } },
  })
  return rows.map((r) => ({ code: r.account.code, debit: r.debit.toString(), credit: r.credit.toString(), aux: r.auxiliaryAccountNumber, fy: r.account.fiscalYearId, lettering: r.letteringCode }))
}

describe.skipIf(!available)('purchase and sales ledger (PostgreSQL)', () => {
  let books: Books

  beforeAll(async () => {
    await prepareTestDatabase('invoices')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    invoices = await import('../manage-invoices.service')
    posting = await import('../post-invoice.service')
    payments = await import('../invoice-payments.service')
    tiersSvc = await import('@/lib/tiers/manage-tiers.service')
    attach = await import('@/lib/tiers/attach-auxiliary-accounts.service')
    reports = await import('@/lib/reports/third-parties/get-third-party-reports.service')
    vat = await import('@/lib/companies/vat-settings.service')
    errors = await import('@/lib/accounting/errors')
    lettering = await import('@/lib/lettering/lettering.service')
  })
  beforeEach(async () => {
    await prepareTestDatabase('invoices')
    books = await seedBooks(prisma, svc, { siren: '900000101', slug: 'factures-alpha' })
    // These tests type their sales numbers: the company numbers elsewhere (automatic numbering: numbering.db.test.ts)
    await prisma.company.update({ where: { id: books.companyId }, data: { invoiceNumbering: { mode: 'MANUAL' } } })
  })
  afterAll(async () => {
    await prisma?.$disconnect()
  })

  describe('tiers', () => {
    it('creates tiers with the next auxiliary number, checked identifiers and an owned address', async () => {
      const a = await tiersSvc.createTiers(books.companyId, { kind: 'CUSTOMER', name: 'Éole', email: null, siret: '73282932000074', vatNumber: 'fr44732829320', address: { street: '1 rue A', street2: null, postalCode: '75001', city: 'Paris', country: 'FR' } })
      expect(a).toMatchObject({ auxiliaryAccountNumber: 'C00002', siren: '732829320', siret: '73282932000074', vatNumber: 'FR44732829320' })
      expect(a.address?.city).toBe('Paris')
      expect((await prisma.address.findUniqueOrThrow({ where: { id: a.address!.id } })).companyId).toBe(books.companyId)
      const b = await tiersSvc.createTiers(books.companyId, { kind: 'SUPPLIER', name: 'Brico', email: null, paymentTerms: { days: 45, endOfMonth: true } })
      expect(b.auxiliaryAccountNumber).toBe('F00002')
      expect(b).toMatchObject({ paymentTermsDays: 45, paymentTermsEndOfMonth: true })
    })

    it('refuses an invalid SIREN, terms over a year and a taken auxiliary number; accepts legal terms beyond L441-10 (L441-11 II)', async () => {
      await expect(tiersSvc.createTiers(books.companyId, { kind: 'CUSTOMER', name: 'X', email: null, siren: '123456789' })).rejects.toThrow(/SIREN/)
      await expect(tiersSvc.createTiers(books.companyId, { kind: 'CUSTOMER', name: 'X', email: null, paymentTerms: { days: 400, endOfMonth: false } })).rejects.toThrow(/365 jours/)
      // Toys: 95 days net (L441-11 II 10°); agricultural equipment: 110 days end of month (6° b)
      const toys = await tiersSvc.createTiers(books.companyId, { kind: 'SUPPLIER', name: 'Jouets', email: null, paymentTerms: { days: 95, endOfMonth: false } })
      expect(toys).toMatchObject({ paymentTermsDays: 95, paymentTermsEndOfMonth: false })
      await tiersSvc.updateTiers(books.companyId, toys.id, { paymentTerms: { days: 110, endOfMonth: true } })
      // The database bounds the terms too, whatever the code path
      await expect(prisma.tiers.update({ where: { id: toys.id }, data: { paymentTermsDays: 400 } })).rejects.toThrow()
      await expect(tiersSvc.createTiers(books.companyId, { kind: 'CUSTOMER', name: 'X', email: null, auxiliaryAccountNumber: 'c00001' })).rejects.toBeInstanceOf(errors.ConflictError)
      await expect(tiersSvc.createTiers(books.companyId, { kind: 'SUPPLIER', name: 'X', email: null, defaultAccountCode: '706' })).rejects.toThrow(/classe 6/)
    })

    it('keeps the auxiliary number of a tiers with invoices, refuses to delete it, and deletes a free one with its address', async () => {
      await invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number: 'V1', issueDate: '2026-03-01', typeCode: '380', lines: [line('A', '1', 1000, 2000)] })
      await expect(tiersSvc.updateTiers(books.companyId, books.customerId, { auxiliaryAccountNumber: 'C09999' })).rejects.toBeInstanceOf(errors.ConflictError)
      await expect(tiersSvc.deleteTiers(books.companyId, books.customerId)).rejects.toBeInstanceOf(errors.ConflictError)
      const free = await tiersSvc.createTiers(books.companyId, { kind: 'CUSTOMER', name: 'Libre', email: null, address: { street: '2 rue B', street2: null, postalCode: '69001', city: 'Lyon', country: 'FR' } })
      await tiersSvc.deleteTiers(books.companyId, free.id)
      expect(await prisma.address.count({ where: { id: free.address!.id } })).toBe(0)
    })

    it('lists tiers by name page by page, and the tiers changed since an instant with their email and address', async () => {
      const nord = await tiersSvc.createTiers(books.companyId, {
        kind: 'CUSTOMER',
        name: 'Atelier Nord',
        email: 'factures@atelier-nord.example',
        address: { street: '3 quai Est', street2: null, postalCode: '59000', city: 'Lille', country: 'FR' },
      })
      const page1 = await tiersSvc.listTiers(books.companyId, { limit: 2 })
      expect(page1).toMatchObject({ total: 3, truncated: true, nextCursor: books.customerId })
      expect(page1.tiers.map((t) => t.name)).toEqual(['Atelier Nord', 'Martin SA'])
      expect(page1.tiers[0]).toMatchObject({ email: 'factures@atelier-nord.example', address: { city: 'Lille', postalCode: '59000' } })
      const page2 = await tiersSvc.listTiers(books.companyId, { limit: 2, cursor: page1.nextCursor! })
      expect(page2).toMatchObject({ total: 3, truncated: false, nextCursor: null })
      expect(page2.tiers.map((t) => t.name)).toEqual(['Papeterie Durand'])
      const other = await seedBooks(prisma, svc, { siren: '900000102', slug: 'factures-beta' })
      await expect(tiersSvc.listTiers(books.companyId, { limit: 2, cursor: other.customerId })).rejects.toThrow('Curseur invalide')

      await prisma.tiers.updateMany({ where: { companyId: books.companyId }, data: { updatedAt: new Date('2020-01-01T00:00:00Z') } })
      const since = new Date('2021-01-01T00:00:00Z')
      expect((await tiersSvc.listTiers(books.companyId, { limit: 50, updatedSince: since })).tiers).toEqual([])
      await tiersSvc.updateTiers(books.companyId, books.supplierId, { email: 'compta@durand.example' })
      await tiersSvc.updateTiers(books.companyId, nord.id, { address: { street: '8 rue Neuve', street2: null, postalCode: '59800', city: 'Lille', country: 'FR' } })
      const first = await tiersSvc.listTiers(books.companyId, { limit: 1, updatedSince: since })
      expect(first).toMatchObject({ total: 2, truncated: true })
      expect(first.tiers).toEqual([expect.objectContaining({ id: books.supplierId, email: 'compta@durand.example' })])
      const next = await tiersSvc.listTiers(books.companyId, { limit: 1, updatedSince: since, cursor: first.nextCursor! })
      expect(next).toMatchObject({ total: 2, truncated: false, nextCursor: null })
      expect(next.tiers).toEqual([expect.objectContaining({ id: nord.id, address: expect.objectContaining({ street: '8 rue Neuve' }) })])
      expect(next.tiers[0].updatedAt.getTime()).toBeGreaterThanOrEqual(first.tiers[0].updatedAt.getTime())
    })

    it('never reads or changes the tiers of another company', async () => {
      const other = await seedBooks(prisma, svc, { siren: '900000102', slug: 'factures-beta' })
      await expect(tiersSvc.getTiers(books.companyId, other.customerId)).rejects.toBeInstanceOf(errors.NotFoundError)
      await expect(tiersSvc.updateTiers(books.companyId, other.customerId, { name: 'Pris' })).rejects.toBeInstanceOf(errors.NotFoundError)
      await expect(tiersSvc.deleteTiers(books.companyId, other.customerId)).rejects.toBeInstanceOf(errors.NotFoundError)
      const listed = await tiersSvc.listTiers(books.companyId, { limit: 50 })
      expect(listed.tiers.every((t) => t.id !== other.customerId)).toBe(true)
    })

    it('creates the tiers of the auxiliary numbers of the books without changing any line, once', async () => {
      const sale = await svc.createEntry({
        companyId: books.companyId,
        journalId: books.journals.VE,
        date: '2026-02-01',
        description: 'Facture importée',
        status: 'validated',
        lines: [
          { accountId: books.accounts['411000'], debit: '100', credit: '0', auxiliaryAccountNumber: 'DUPONT', auxiliaryAccountLabel: 'Dupont et fils' },
          { accountId: books.accounts['706000'], debit: '0', credit: '100' },
        ],
      })
      await svc.createEntry({
        companyId: books.companyId,
        journalId: books.journals.OD,
        date: '2026-02-02',
        description: 'Ambigu',
        status: 'validated',
        lines: [
          { accountId: books.accounts['411000'], debit: '5', credit: '0', auxiliaryAccountNumber: 'MIXTE' },
          { accountId: books.accounts['401000'], debit: '0', credit: '5', auxiliaryAccountNumber: 'MIXTE' },
        ],
      })
      const before = await entryLines(sale.id)
      const first = await attach.attachAuxiliaryAccounts(books.companyId)
      expect(first.created).toBe(1)
      expect(first.skipped).toEqual([expect.objectContaining({ auxiliaryAccountNumber: 'MIXTE' })])
      expect(await prisma.tiers.findFirst({ where: { companyId: books.companyId, auxiliaryAccountNumber: 'DUPONT' }, select: { name: true, kind: true } })).toEqual({ name: 'Dupont et fils', kind: 'CUSTOMER' })
      expect(await entryLines(sale.id)).toEqual(before)
      const second = await attach.attachAuxiliaryAccounts(books.companyId)
      expect(second).toMatchObject({ created: 0, alreadyAttached: 1 })
    })
  })

  describe('invoices', () => {
    it('computes totals on the server, per rate, and the due date from the tiers terms', async () => {
      await prisma.tiers.update({ where: { id: books.supplierId }, data: { paymentTermsDays: 45, paymentTermsEndOfMonth: true } })
      const invoice = await invoices.createInvoice(books.companyId, {
        direction: 'PURCHASE',
        tiersId: books.supplierId,
        number: 'D-1',
        issueDate: '2026-01-10',
        typeCode: '380',
        lines: [line('Papier', '2', 4999, 2000), line('Livres', '1', 1234, 550), line('Port', '3', 333, 1000)],
      })
      expect(invoice).toMatchObject({ totalExclTaxCents: 12231, totalVatCents: 2168, totalInclTaxCents: 14399, status: 'draft', dueDate: '2026-02-28' })
      expect(invoice.vatBreakdown).toEqual([
        { vatRateBp: 2000, baseCents: 9998, vatCents: 2000 },
        { vatRateBp: 1000, baseCents: 999, vatCents: 100 },
        { vatRateBp: 550, baseCents: 1234, vatCents: 68 },
      ])
      expect(invoice.parties).toMatchObject({ buyerSiren: '900000101' })
    })

    it('warns on a sale due beyond L441-10, refuses a foreign rate, a wrong kind of tiers and a duplicate sales number', async () => {
      const base = { direction: 'SALE' as const, tiersId: books.customerId, number: 'V1', issueDate: '2026-01-10', typeCode: '380' as const, lines: [line('A', '1', 1000, 2000)] }
      // 90 days for goods bought free of VAT for export (L441-12): recorded, with a warning on the sale
      const late = await invoices.createInvoice(books.companyId, { ...base, number: 'V0', dueDate: '2026-04-10' })
      expect(late.dueDate).toBe('2026-04-10')
      expect(late.dueDateWarning).toContain('L441-12')
      await invoices.deleteInvoice(books.companyId, late.id)
      // A purchase due late is recorded as the supplier wrote it, without a warning
      const purchase = await invoices.createInvoice(books.companyId, { ...base, direction: 'PURCHASE', tiersId: books.supplierId, number: 'A0', dueDate: '2026-04-10' })
      expect(purchase.dueDateWarning).toBeNull()
      await invoices.deleteInvoice(books.companyId, purchase.id)
      await expect(invoices.createInvoice(books.companyId, { ...base, dueDate: '2027-02-01' })).rejects.toThrow(/plus d’un an/)
      await expect(invoices.createInvoice(books.companyId, { ...base, lines: [line('A', '1', 1000, 2200)] })).rejects.toThrow(/taux de TVA français/)
      await expect(invoices.createInvoice(books.companyId, { ...base, tiersId: books.supplierId })).rejects.toThrow(/client/)
      await invoices.createInvoice(books.companyId, base)
      const otherCustomer = await tiersSvc.createTiers(books.companyId, { kind: 'CUSTOMER', name: 'Autre', email: null })
      await expect(invoices.createInvoice(books.companyId, { ...base, tiersId: otherCustomer.id })).rejects.toBeInstanceOf(errors.ConflictError)
    })

    it('warns on a due date beyond the cap of the sector recorded: the company\'s for a sale, the supplier\'s for a purchase (C. com. L441-11, II, GAPS 62)', async () => {
      const base = { direction: 'SALE' as const, tiersId: books.customerId, number: 'S1', issueDate: '2026-01-10', typeCode: '380' as const, lines: [line('A', '1', 1000, 2000)] }
      await prisma.company.update({ where: { id: books.companyId }, data: { paymentSector: 'transport' } })
      try {
        // 5°: 30 days after the invoice, 09/02/2026
        const within = await invoices.createInvoice(books.companyId, { ...base, dueDate: '2026-02-09' })
        expect(within.dueDateWarning).toBeNull()
        await invoices.deleteInvoice(books.companyId, within.id)
        const late = await invoices.createInvoice(books.companyId, { ...base, number: 'S2', dueDate: '2026-02-10' })
        expect(late.dueDateWarning).toBe(
          'L’échéance du 10/02/2026 dépasse le délai maximal du secteur\u00a0: 30 jours après la date de la facture pour le transport routier de marchandises, la location de véhicules et les intermédiaires de transport, soit le 09/02/2026 au plus tard (Code de commerce, art. L441-11, II).'
        )
        await invoices.deleteInvoice(books.companyId, late.id)
        // Beyond the general rule too: both warnings
        const both = await invoices.createInvoice(books.companyId, { ...base, number: 'S3', dueDate: '2026-04-10' })
        expect(both.dueDateWarning).toMatch(/L441-10.*L441-11, II/)
        await invoices.deleteInvoice(books.companyId, both.id)
        // The company's sector does not apply to its purchases; the supplier's does
        const purchase = { ...base, direction: 'PURCHASE' as const, tiersId: books.supplierId, number: 'P1', dueDate: '2026-02-05' }
        const free = await invoices.createInvoice(books.companyId, purchase)
        expect(free.dueDateWarning).toBeNull()
        await invoices.deleteInvoice(books.companyId, free.id)
        await tiersSvc.updateTiers(books.companyId, books.supplierId, { paymentSector: 'livestockAndFreshMeat' })
        const meat = await invoices.createInvoice(books.companyId, { ...purchase, number: 'P2' })
        expect(meat.dueDateWarning).toMatch(/^L’échéance du 05\/02\/2026 dépasse le délai maximal du secteur\u00a0: 20 jours après la livraison pour le bétail sur pied.*soit le 30\/01\/2026 au plus tard.*comme si la livraison avait lieu le jour de la facture/)
        await invoices.deleteInvoice(books.companyId, meat.id)
        // A customer carries no sector: the sales one is the company's
        await expect(tiersSvc.updateTiers(books.companyId, books.customerId, { paymentSector: 'spirits' })).rejects.toThrow(/fournisseur/)
        await expect(prisma.tiers.update({ where: { id: books.customerId }, data: { paymentSector: 'spirits' } })).rejects.toThrow()
      } finally {
        await prisma.company.update({ where: { id: books.companyId }, data: { paymentSector: null } })
        await prisma.tiers.update({ where: { id: books.supplierId }, data: { paymentSector: null } })
      }
    })

    it('refuses VAT on the sales of a company under the VAT franchise on the invoice date, whatever the exemption flag (CGI art. 293 B, II, LEGIARTI000052488142)', async () => {
      // Created as onboarding does: vatRegime franchise, isVatExempt false
      await prisma.company.update({ where: { id: books.companyId }, data: { vatRegime: 'franchise', isVatExempt: false } })
      const sale = (number: string, issueDate: string) =>
        invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number, issueDate, typeCode: '380', lines: [line('A', '1', 1000, 2000)] })
      await expect(sale('V9', '2026-01-10')).rejects.toThrow(/293 B/)
      expect(await vat.getVatSettings(books.companyId)).toMatchObject({ franchise: true, isVatExempt: false })
      // The franchise ends on the day the current-year ceiling is exceeded: from that day the regime history says
      // réel normal, an invoice dated after it carries VAT, one dated before still cannot.
      await prisma.taxRegimeHistory.createMany({
        data: [
          { companyId: books.companyId, regimeType: 'vat', regime: 'franchise', startDate: new Date('2020-01-01T00:00:00Z'), endDate: new Date('2026-09-14T00:00:00Z') },
          { companyId: books.companyId, regimeType: 'vat', regime: 'normal', startDate: new Date('2026-09-15T00:00:00Z') },
        ],
      })
      await expect(sale('V10', '2026-09-14')).rejects.toThrow(/franchise en base/)
      expect(await sale('V11', '2026-09-15')).toMatchObject({ totalVatCents: 200 })
      await prisma.taxRegimeHistory.deleteMany({ where: { companyId: books.companyId } })
      await prisma.company.update({ where: { id: books.companyId }, data: { vatRegime: 'normal' } })
    })

    it('lets an exempt company that is not under the franchise charge VAT on a taxable sale (CGI art. 261: exemptions are per operation)', async () => {
      await prisma.company.update({ where: { id: books.companyId }, data: { vatRegime: 'normal', isVatExempt: true } })
      const invoice = await invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number: 'V12', issueDate: '2026-02-10', typeCode: '380', lines: [line('A', '1', 1000, 2000)] })
      expect(invoice).toMatchObject({ totalVatCents: 200 })
      expect(await vat.getVatSettings(books.companyId)).toMatchObject({ franchise: false, isVatExempt: true })
      await prisma.company.update({ where: { id: books.companyId }, data: { isVatExempt: false } })
    })

    it('finds the same supplier invoice whatever the tiers it was recorded under (#136)', async () => {
      const { findSamePurchaseInvoice } = await import('../duplicate-purchase')
      const recorded = await invoices.createInvoice(books.companyId, { direction: 'PURCHASE', tiersId: books.supplierId, number: 'FA-136', issueDate: '2026-04-05', typeCode: '380', lines: [line('Papier', '1', 10000, 2000, { nature: 'GOODS' })] })
      const doc = { number: 'fa-136 ', sellerSiren: null, issueDate: new Date('2026-04-05T00:00:00Z'), totalInclTaxCents: 12000 }
      expect(await findSamePurchaseInvoice(prisma, books.companyId, doc)).toMatchObject({ id: recorded.id })
      // Another total on another day, without SIREN: another invoice of the same number (another supplier)
      expect(await findSamePurchaseInvoice(prisma, books.companyId, { ...doc, totalInclTaxCents: 99900, issueDate: new Date('2026-05-01T00:00:00Z') })).toBeNull()
    })

    it('warns on a sale at a rate of another French territory than the seat, and refuses a rate of none (GAPS 23)', async () => {
      const sale = { direction: 'SALE' as const, tiersId: books.customerId, issueDate: '2026-04-06', typeCode: '380' as const }
      // No seat recorded: the territory is unknown, nothing to say
      const unknown = await invoices.createInvoice(books.companyId, { ...sale, number: 'V-G23-0', lines: [line('Travaux', '1', 10000, 850)] })
      expect(unknown.vatRateWarning).toBeNull()
      const address = await prisma.address.create({ data: { companyId: books.companyId, street: '1 rue de la Paix', postalCode: '75002', city: 'Paris' } })
      await prisma.company.update({ where: { id: books.companyId }, data: { headquartersAddressId: address.id } })
      try {
        const overseas = await invoices.createInvoice(books.companyId, { ...sale, number: 'V-G23-1', lines: [line('Travaux à La Réunion', '1', 10000, 850)] })
        expect(overseas.vatRateWarning).toMatch(/8,5\u202f% n’est pas un taux applicable en France métropolitaine/)
        const mainland = await invoices.createInvoice(books.companyId, { ...sale, number: 'V-G23-2', lines: [line('Conseil', '1', 10000, 2000)] })
        expect(mainland.vatRateWarning).toBeNull()
        // A purchase is billed at the supplier's rates: never a warning
        const purchase = await invoices.createInvoice(books.companyId, { direction: 'PURCHASE', tiersId: books.supplierId, number: 'FA-G23', issueDate: '2026-04-06', typeCode: '380', lines: [line('Hôtel à Ajaccio', '1', 10000, 1000)] })
        expect(purchase.vatRateWarning).toBeNull()
        await expect(invoices.createInvoice(books.companyId, { ...sale, number: 'V-G23-3', lines: [line('Conseil', '1', 10000, 1960)] })).rejects.toThrow(/n’est pas un taux de TVA français/)
      } finally {
        await prisma.company.update({ where: { id: books.companyId }, data: { headquartersAddressId: null } })
      }
    })

    it('posts the VAT of a purchase on a class 2 account to 44562 even without the fixed asset flag (#137)', async () => {
      const invoice = await invoices.createInvoice(books.companyId, {
        direction: 'PURCHASE',
        tiersId: books.supplierId,
        number: 'D-137',
        issueDate: '2026-04-04',
        typeCode: '380',
        lines: [line('Écran', '1', 30000, 2000, { accountCode: '2183', nature: 'GOODS' })],
      })
      const lines = await entryLines((await posting.postInvoice(books.companyId, invoice.id)).entryId)
      expect(lines.find((l) => l.code === '445620')).toMatchObject({ debit: '60' })
      expect(lines.find((l) => l.code === '445660')).toBeUndefined()
    })

    it('deducts no VAT on the purchases of a franchise company created as onboarding does (vatRegime franchise, isVatExempt false), and deducts again once the franchise ended (CGI art. 293 B; CIBS art. L233-21 and L221-4, 1°)', async () => {
      await prisma.company.update({ where: { id: books.companyId }, data: { vatRegime: 'franchise', isVatExempt: false, partialVatDeduction: false } })
      const { vatDeductionOn } = await import('@/lib/vat-deduction/coefficient')
      expect(await vatDeductionOn(books.companyId, '2026-04-05')).toEqual({ franchise: true, share: 0, percent: 0 })
      const purchase = (number: string, issueDate: string) =>
        invoices.createInvoice(books.companyId, { direction: 'PURCHASE', tiersId: books.supplierId, number, issueDate, typeCode: '380', lines: [line('Papier', '1', 10000, 2000, { nature: 'GOODS' })] })
      const before = await entryLines((await posting.postInvoice(books.companyId, (await purchase('F-1', '2026-04-05')).id)).entryId)
      expect(before.find((l) => l.code === '445660')).toBeUndefined()
      expect(before.find((l) => l.code === '6064')).toMatchObject({ debit: '120' })
      // The franchise ends on 15 September (regime history): a purchase after it deducts its VAT
      await prisma.taxRegimeHistory.createMany({
        data: [
          { companyId: books.companyId, regimeType: 'vat', regime: 'franchise', startDate: new Date('2020-01-01T00:00:00Z'), endDate: new Date('2026-09-14T00:00:00Z') },
          { companyId: books.companyId, regimeType: 'vat', regime: 'normal', startDate: new Date('2026-09-15T00:00:00Z') },
        ],
      })
      const after = await entryLines((await posting.postInvoice(books.companyId, (await purchase('F-2', '2026-09-20')).id)).entryId)
      expect(after.find((l) => l.code === '445660')).toMatchObject({ debit: '20' })
    })

    it('posts a purchase with several rates and a fixed asset as a draft AC entry of the fiscal year containing its date', async () => {
      const invoice = await invoices.createInvoice(books.companyId, {
        direction: 'PURCHASE',
        tiersId: books.supplierId,
        number: 'D-2',
        issueDate: '2026-04-03',
        typeCode: '380',
        lines: [
          line('Ordinateur', '1', 100000, 2000, { accountCode: '2183', fixedAsset: true, nature: 'GOODS' }),
          line('Papier', '2', 4999, 2000, { nature: 'GOODS' }),
          line('Port', '1', 1000, 1000, { accountCode: '6241' }),
        ],
      })
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      expect(posted.fiscalYear).toBe(2026)
      const entry = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: posted.entryId }, select: { status: true, journalId: true, fiscalYearId: true, date: true, reference: true } })
      expect(entry).toMatchObject({ status: 'draft', journalId: books.journals.AC, fiscalYearId: books.fiscalYearId, reference: 'D-2' })
      expect(entry.date.toISOString().slice(0, 10)).toBe('2026-04-03')
      const lines = await entryLines(posted.entryId)
      expect(lines.every((l) => l.fy === books.fiscalYearId)).toBe(true)
      const by = (code: string) => lines.filter((l) => l.code === code)
      expect(by('401000')).toEqual([expect.objectContaining({ credit: '1330.98', aux: 'F00001' })])
      expect(by('2183')[0].debit).toBe('1000')
      expect(by('6064')[0].debit).toBe('99.98')
      expect(by('6241')[0].debit).toBe('10')
      // 20 %: (1 000 + 99,98) x 20 % = 219,996 -> 220,00, split by base: 200,01 to 44562, 19,99 to 44566;
      // 10 %: 1,00 on the transport, a service, waiting for the payment in 44588 (CGI art. 271, I-2)
      expect(by('445620').map((l) => l.debit)).toEqual(['200.01'])
      expect(by('445660').map((l) => l.debit)).toEqual(['19.99'])
      expect(by('44588').map((l) => l.debit)).toEqual(['1'])
      expect((await invoices.getInvoice(books.companyId, invoice.id)).status).toBe('posted')
      await expect(posting.postInvoice(books.companyId, invoice.id)).rejects.toBeInstanceOf(errors.ConflictError)
    })

    it('refuses to post when no fiscal year contains the date, or when it is closed, and never uses another year', async () => {
      const noYear = await invoices.createInvoice(books.companyId, { direction: 'PURCHASE', tiersId: books.supplierId, number: 'D-3', issueDate: '2024-06-01', typeCode: '380', lines: [line('A', '1', 1000, 2000)] })
      await expect(posting.postInvoice(books.companyId, noYear.id)).rejects.toThrow(/Aucun exercice ne contient le 01\/06\/2024/)
      const closed = await invoices.createInvoice(books.companyId, { direction: 'PURCHASE', tiersId: books.supplierId, number: 'D-4', issueDate: '2025-06-01', typeCode: '380', lines: [line('A', '1', 1000, 2000)] })
      await expect(posting.postInvoice(books.companyId, closed.id)).rejects.toBeInstanceOf(errors.ConflictError)
      expect(await prisma.accountingEntry.count({ where: { companyId: books.companyId } })).toBe(0)
      expect((await prisma.invoice.findUniqueOrThrow({ where: { id: closed.id } })).entryId).toBeNull()
    })

    it('resolves accounts in this company only: a code that exists only in another company is refused', async () => {
      const other = await seedBooks(prisma, svc, { siren: '900000103', slug: 'factures-gamma' })
      await prisma.account.create({ data: { companyId: other.companyId, fiscalYearId: other.fiscalYearId, code: '6068', label: 'Autres matières' } })
      const invoice = await invoices.createInvoice(books.companyId, {
        direction: 'PURCHASE',
        tiersId: books.supplierId,
        number: 'D-5',
        issueDate: '2026-04-03',
        typeCode: '380',
        lines: [line('A', '1', 1000, 2000, { accountCode: '6068' })],
      })
      await expect(posting.postInvoice(books.companyId, invoice.id)).rejects.toThrow(/6068 n’existe pas dans le plan de comptes de l’exercice 2026/)
    })

    it('never reaches an invoice, a tiers or a payment line of another company (IDOR)', async () => {
      const other = await seedBooks(prisma, svc, { siren: '900000104', slug: 'factures-delta' })
      const theirs = await invoices.createInvoice(other.companyId, { direction: 'SALE', tiersId: other.customerId, number: 'B1', numbering: 'recorded', issueDate: '2026-03-01', typeCode: '380', lines: [line('A', '1', 1000, 2000)] })
      await expect(invoices.getInvoice(books.companyId, theirs.id)).rejects.toBeInstanceOf(errors.NotFoundError)
      await expect(invoices.deleteInvoice(books.companyId, theirs.id)).rejects.toBeInstanceOf(errors.NotFoundError)
      await expect(posting.postInvoice(books.companyId, theirs.id)).rejects.toBeInstanceOf(errors.NotFoundError)
      await expect(
        invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: other.customerId, number: 'X', issueDate: '2026-03-01', typeCode: '380', lines: [line('A', '1', 1000, 2000)] }),
      ).rejects.toBeInstanceOf(errors.NotFoundError)
      const mine = await invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number: 'V2', issueDate: '2026-03-01', typeCode: '380', lines: [line('A', '1', 1000, 2000, { nature: 'GOODS' })] })
      await posting.postInvoice(books.companyId, mine.id)
      const theirPayment = await other.payment('customer', '2026-03-10', '12.00')
      await expect(payments.recordInvoicePayment(books.companyId, mine.id, theirPayment)).rejects.toBeInstanceOf(errors.NotFoundError)
      await expect(payments.listPaymentCandidates(books.companyId, theirs.id)).rejects.toBeInstanceOf(errors.NotFoundError)
      expect((await invoices.listInvoices(books.companyId, { direction: 'SALE', status: 'all', limit: 50 })).items.map((i) => i.id)).toEqual([mine.id])
    })

    it('unposts a draft entry, and the deleted draft brings the invoice back to brouillon', async () => {
      const invoice = await invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number: 'V3', issueDate: '2026-03-01', typeCode: '380', lines: [line('A', '1', 1000, 2000, { nature: 'GOODS' })] })
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      await expect(invoices.updateInvoice(books.companyId, invoice.id, { tiersId: books.customerId, number: 'V3', issueDate: '2026-03-01', typeCode: '380', lines: [line('A', '1', 2000, 2000)] })).rejects.toBeInstanceOf(
        errors.ConflictError,
      )
      await posting.unpostInvoice(books.companyId, invoice.id)
      expect(await prisma.accountingEntry.count({ where: { id: posted.entryId } })).toBe(0)
      expect((await invoices.getInvoice(books.companyId, invoice.id)).status).toBe('draft')

      const again = await posting.postInvoice(books.companyId, invoice.id)
      await svc.deleteDraftEntry(books.companyId, again.entryId)
      expect((await invoices.getInvoice(books.companyId, invoice.id)).status).toBe('draft')
    })

    it('posts one entry when two people post the same invoice at the same time', async () => {
      const invoice = await invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number: 'V4', issueDate: '2026-03-01', typeCode: '380', lines: [line('A', '1', 1000, 2000, { nature: 'GOODS' })] })
      const results = await Promise.allSettled([posting.postInvoice(books.companyId, invoice.id), posting.postInvoice(books.companyId, invoice.id)])
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
      expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1)
      expect(await prisma.accountingEntry.count({ where: { companyId: books.companyId } })).toBe(1)
    })
  })

  describe('payments', () => {
    async function postedSale(number: string, cents: number, nature: 'GOODS' | 'SERVICES' = 'GOODS') {
      const invoice = await invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number, issueDate: '2026-03-01', typeCode: '380', lines: [line('Vente', '1', cents, 2000, { nature })] })
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      return { invoice, posted }
    }

    it('records a full bank payment and letters the invoice with it (status paid)', async () => {
      const { invoice, posted } = await postedSale('V10', 10000)
      await svc.validateEntries(books.companyId, [posted.entryId])
      const paymentLine = await books.payment('customer', '2026-04-02', '120.00')
      const { candidates, remainingCents } = await payments.listPaymentCandidates(books.companyId, invoice.id)
      expect(remainingCents).toBe(12000)
      expect(candidates).toEqual([expect.objectContaining({ entryLineId: paymentLine, amountCents: 12000, exact: true })])
      const result = await payments.recordInvoicePayment(books.companyId, invoice.id, paymentLine, { now: NOW })
      expect(result).toMatchObject({ paidCents: 12000, remainingCents: 0, lettered: true, letteringCode: 'AA', letteringPending: null })
      const detail = await invoices.getInvoice(books.companyId, invoice.id)
      expect(detail).toMatchObject({ status: 'paid', letteringCode: 'AA', remainingCents: 0 })
      expect((await prisma.entryLine.findUniqueOrThrow({ where: { id: paymentLine } })).letteringCode).toBe('AA')
      await expect(payments.removeInvoicePayment(books.companyId, invoice.id, detail.payments[0].id)).rejects.toBeInstanceOf(errors.ConflictError)
    })

    it('leaves a part payment unlettered (status payée partiellement), then letters every line on the last payment', async () => {
      const { invoice, posted } = await postedSale('V11', 10000)
      const first = await books.payment('customer', '2026-04-02', '50.00')
      const partial = await payments.recordInvoicePayment(books.companyId, invoice.id, first)
      expect(partial).toMatchObject({ paidCents: 5000, remainingCents: 7000, lettered: false, letteringPending: null })
      expect((await invoices.getInvoice(books.companyId, invoice.id)).status).toBe('partially_paid')
      expect((await prisma.entryLine.findUniqueOrThrow({ where: { id: first } })).letteringCode).toBeNull()

      const second = await books.payment('customer', '2026-04-20', '70.00', { aux: 'C00001' })
      const full = await payments.recordInvoicePayment(books.companyId, invoice.id, second)
      // The invoice entry is still a draft: paid, lettering waits for its validation
      expect(full).toMatchObject({ paidCents: 12000, lettered: false })
      expect(full.letteringPending).toMatch(/Validez l’écriture/)
      expect((await invoices.getInvoice(books.companyId, invoice.id)).status).toBe('paid')

      await svc.validateEntries(books.companyId, [posted.entryId])
      const settled = await payments.settleInvoice(books.companyId, invoice.id, { now: NOW })
      expect(settled).toMatchObject({ lettered: true, letteringCode: 'AA' })
      const codes = await prisma.entryLine.findMany({ where: { id: { in: [first, second] } }, select: { letteringCode: true } })
      expect(codes.map((c) => c.letteringCode)).toEqual(['AA', 'AA'])
    })

    it('refuses a draft payment, a line not reconciled with the bank, another tiers, and more than what is due', async () => {
      const { invoice } = await postedSale('V12', 10000)
      await expect(payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-04-02', '10.00', { status: 'draft' }))).rejects.toBeInstanceOf(
        errors.ConflictError,
      )
      await expect(payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-04-02', '10.00', { reconciled: false }))).rejects.toThrow(
        /rapproché/,
      )
      await expect(payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-04-02', '10.00', { aux: 'C99999' }))).rejects.toThrow(
        /autre tiers/,
      )
      await expect(payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-04-02', '130.00'))).rejects.toThrow(/dépasse le reste/)
      // A supplier payment (401 debit) is on another account
      await expect(payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('supplier', '2026-04-02', '10.00'))).rejects.toThrow(/compte 401000/)
      expect(await prisma.invoicePayment.count()).toBe(0)
    })

    it('records a line once only', async () => {
      const a = await postedSale('V13', 10000)
      const b = await postedSale('V14', 10000)
      const paymentLine = await books.payment('customer', '2026-04-02', '50.00')
      await payments.recordInvoicePayment(books.companyId, a.invoice.id, paymentLine)
      await expect(payments.recordInvoicePayment(books.companyId, b.invoice.id, paymentLine)).rejects.toBeInstanceOf(errors.ConflictError)
      expect((await payments.listPaymentCandidates(books.companyId, b.invoice.id)).candidates).toEqual([])
    })

    it('moves the VAT of services from 44574 to 44571 with each payment (CGI art. 269, 2, c), the rest on the last one', async () => {
      const { invoice, posted } = await postedSale('V20', 10000, 'SERVICES')
      const lines = await entryLines(posted.entryId)
      expect(lines.find((l) => l.code === '445740')).toMatchObject({ credit: '20' })
      expect(lines.find((l) => l.code === '445710')).toBeUndefined()

      const first = await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-04-02', '40.00'))
      expect(first.vatTransferEntryId).not.toBeNull()
      const firstMove = await entryLines(first.vatTransferEntryId!)
      // 20,00 x 40 / 120 = 6,666 -> 6,67
      expect(firstMove).toEqual(expect.arrayContaining([expect.objectContaining({ code: '445740', debit: '6.67' }), expect.objectContaining({ code: '445710', credit: '6.67' })]))
      const transfer = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: first.vatTransferEntryId! }, select: { status: true, journalId: true, date: true } })
      expect(transfer).toMatchObject({ status: 'draft', journalId: books.journals.OD })
      expect(transfer.date.toISOString().slice(0, 10)).toBe('2026-04-02')

      const second = await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-04-30', '80.00'))
      const secondMove = await entryLines(second.vatTransferEntryId!)
      expect(secondMove.find((l) => l.code === '445740')?.debit).toBe('13.33')

      // Removing the last payment deletes its draft VAT move
      const detail = await invoices.getInvoice(books.companyId, invoice.id)
      await payments.removeInvoicePayment(books.companyId, invoice.id, detail.payments[1].id)
      expect(await prisma.accountingEntry.count({ where: { id: second.vatTransferEntryId! } })).toBe(0)
      expect((await invoices.getInvoice(books.companyId, invoice.id)).status).toBe('partially_paid')
      await expect(posting.unpostInvoice(books.companyId, invoice.id)).rejects.toThrow(/règlements/)
    })

    it('moves the VAT of services still in 44574 when the invoice is lettered in Lettrage (#121)', async () => {
      const { invoice, posted } = await postedSale('V22', 10000, 'SERVICES')
      await svc.validateEntries(books.companyId, [posted.entryId])
      const tiersLine = await prisma.entryLine.findFirstOrThrow({ where: { accountingEntryId: posted.entryId, account: { code: '411000' } } })
      // Part paid through the invoice, the rest lettered by hand with a payment never recorded on it
      const first = await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-04-02', '40.00'))
      const second = await books.payment('customer', '2026-05-12', '80.00')
      const firstLine = (await prisma.invoicePayment.findFirstOrThrow({ where: { invoiceId: invoice.id } })).entryLineId
      await lettering.letterLines(books.companyId, { accountId: tiersLine.accountId, lineIds: [tiersLine.id, firstLine, second] }, { now: NOW })

      const detail = await invoices.getInvoice(books.companyId, invoice.id)
      expect(detail).toMatchObject({ status: 'paid', remainingCents: 0 })
      const last = await prisma.invoicePayment.findFirstOrThrow({ where: { invoiceId: invoice.id, entryLineId: second } })
      expect(last.amount.toString()).toBe('80')
      const move = await entryLines(last.vatTransferEntryId!)
      // 20,00 - 6,67 already moved with the first payment
      expect(move).toEqual(expect.arrayContaining([expect.objectContaining({ code: '445740', debit: '13.33' }), expect.objectContaining({ code: '445710', credit: '13.33' })]))
      const transfer = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: last.vatTransferEntryId! } })
      expect(transfer.date.toISOString().slice(0, 10)).toBe('2026-05-12')
      expect(first.vatTransferEntryId).not.toBe(last.vatTransferEntryId)
    })

    it('deducts the VAT of purchased services once paid: 44588 on the invoice, 44566 with the payment (CGI art. 271, I-2; #120)', async () => {
      const invoice = await invoices.createInvoice(books.companyId, {
        direction: 'PURCHASE',
        tiersId: books.supplierId,
        number: 'FA-120',
        issueDate: '2026-03-15',
        typeCode: '380',
        lines: [line('Honoraires', '1', 10000, 2000)],
      })
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      const lines = await entryLines(posted.entryId)
      // 44588 is not in the chart: created in the fiscal year
      expect(lines.find((l) => l.code === '44588')).toMatchObject({ debit: '20' })
      expect(lines.find((l) => l.code === '445660')).toBeUndefined()
      await svc.validateEntries(books.companyId, [posted.entryId])

      const paid = await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('supplier', '2026-05-10', '120.00'), { now: NOW })
      expect(paid).toMatchObject({ lettered: true })
      const move = await entryLines(paid.vatTransferEntryId!)
      expect(move).toEqual(expect.arrayContaining([expect.objectContaining({ code: '445660', debit: '20' }), expect.objectContaining({ code: '44588', credit: '20' })]))
      const transfer = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: paid.vatTransferEntryId! } })
      expect(transfer.date.toISOString().slice(0, 10)).toBe('2026-05-10')

      // A supplier that opted for debits is deducted on the invoice
      await tiersSvc.updateTiers(books.companyId, books.supplierId, { vatOnDebits: true })
      const debits = await invoices.createInvoice(books.companyId, { direction: 'PURCHASE', tiersId: books.supplierId, number: 'FA-121', issueDate: '2026-03-16', typeCode: '380', lines: [line('Honoraires', '1', 10000, 2000)] })
      const debitLines = await entryLines((await posting.postInvoice(books.companyId, debits.id)).entryId)
      expect(debitLines.find((l) => l.code === '445660')).toMatchObject({ debit: '20' })
      expect(debitLines.find((l) => l.code === '44588')).toBeUndefined()
      await tiersSvc.updateTiers(books.companyId, books.supplierId, { vatOnDebits: false })
    })

    it('deducts the VAT of a fixed asset that is a service once paid: 44588 on the invoice, 44562 with the payments (CGI art. 271, I, 2 with 269, 2, c; GAPS 33)', async () => {
      const invoice = await invoices.createInvoice(books.companyId, {
        direction: 'PURCHASE',
        tiersId: books.supplierId,
        number: 'FA-G33',
        issueDate: '2026-03-17',
        typeCode: '380',
        lines: [line('Logiciel sur mesure', '1', 100000, 2000, { accountCode: '2183' }), line('Formation', '1', 50000, 2000), line('Écran', '1', 30000, 2000, { accountCode: '2183', nature: 'GOODS' })],
      })
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      const lines = await entryLines(posted.entryId)
      // The good: 60,00 on 44562 at once; the services wait: 200,00 (fixed asset) and 100,00
      expect(lines.filter((l) => l.code === '445620').map((l) => l.debit)).toEqual(['60'])
      expect(lines.filter((l) => l.code === '44588').map((l) => l.debit).sort()).toEqual(['100', '200'])
      await svc.validateEntries(books.companyId, [posted.entryId])

      // 2 160,00 in all: a first payment of a third, then the rest
      const first = await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('supplier', '2026-04-10', '720.00'), { now: NOW })
      const firstMove = await entryLines(first.vatTransferEntryId!)
      expect(firstMove).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: '445620', debit: '66.67' }),
          expect.objectContaining({ code: '445660', debit: '33.33' }),
          expect.objectContaining({ code: '44588', credit: '100' }),
        ]),
      )
      const last = await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('supplier', '2026-05-11', '1440.00'), { now: NOW })
      const lastMove = await entryLines(last.vatTransferEntryId!)
      expect(lastMove).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: '445620', debit: '133.33' }),
          expect.objectContaining({ code: '445660', debit: '66.67' }),
          expect.objectContaining({ code: '44588', credit: '200' }),
        ]),
      )
    })

    it('books the VAT the company owes on a reverse charged purchase: 44572 due (a supplier not shown in the Union, PCG art. 1214-44), 44566 deducted, nothing waiting (CGI art. 283, 2 and 2 bis; GAPS 45)', async () => {
      const invoice = await invoices.createInvoice(books.companyId, {
        direction: 'PURCHASE',
        tiersId: books.supplierId,
        number: 'FA-G45',
        issueDate: '2026-03-18',
        typeCode: '380',
        lines: [line('Abonnement logiciel', '1', 100000, 0)],
        reverseCharge: 'FOREIGN_SERVICES',
      })
      // The standard rate when none is given
      expect(invoice.reverseCharge).toMatchObject({ kind: 'FOREIGN_SERVICES', rateBp: 2000, vatCents: 20000 })
      expect(invoice.reverseCharge!.note).toContain('CGI art. 283, 2')
      expect(invoice.totalInclTaxCents).toBe(100000)
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      const lines = await entryLines(posted.entryId)
      expect(lines.filter((l) => l.code.startsWith('4452')).map((l) => l.credit)).toEqual([])
      expect(lines.filter((l) => l.code.startsWith('44572')).map((l) => l.credit)).toEqual(['200'])
      expect(lines.filter((l) => l.code.startsWith('44566')).map((l) => l.debit)).toEqual(['200'])
      expect(lines.some((l) => l.code === '44588')).toBe(false)
      // The supplier is owed the price without VAT
      expect(lines.filter((l) => l.code.startsWith('401')).map((l) => l.credit)).toEqual(['1000'])
    })

    it('books goods located in France bought from a taxable person not established in France on 44576 and declares them on CA3 line B4 (CGI art. 283, 1, second paragraph)', async () => {
      const address = { street: '1 Hauptstraße', postalCode: '10115', city: 'Berlin', country: 'DE' }
      const seller = await tiersSvc.createTiers(books.companyId, { kind: 'SUPPLIER', name: 'Lager GmbH', address, vatNumber: 'DE123456789' })
      const invoice = await invoices.createInvoice(books.companyId, {
        direction: 'PURCHASE',
        tiersId: seller.id,
        number: 'LG-1',
        issueDate: '2026-03-18',
        typeCode: '380',
        lines: [line('Marchandises stockées à Lyon', '1', 3_000_000_000, 0, { nature: 'GOODS', accountCode: '6064' })],
        reverseCharge: 'NON_ESTABLISHED_SUPPLIER',
      })
      // vatLiablePerson (goods, supplier not established): the buyer owes it, CGI art. 283, 1
      expect(invoice.reverseCharge).toMatchObject({ kind: 'NON_ESTABLISHED_SUPPLIER', rateBp: 2000, vatCents: 600_000_000 })
      expect(invoice.reverseCharge!.note).toContain('CGI art. 283, 1')
      expect(invoice.reverseCharge!.note).toContain('ligne B4')
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      const lines = await entryLines(posted.entryId)
      expect(lines.filter((l) => l.code.startsWith('44576')).map((l) => l.credit)).toEqual(['6000000'])
      expect(lines.filter((l) => l.code.startsWith('4452')).length).toBe(0)
      expect(lines.filter((l) => l.code.startsWith('44566')).map((l) => l.debit)).toEqual(['6000000'])
      expect(lines.filter((l) => l.code.startsWith('401')).map((l) => l.credit)).toEqual(['30000000'])
      await svc.validateEntries(books.companyId, [posted.entryId])

      // The CA3 of March: base on B4 (ca3OperationLine), the VAT on line 08 with the sales, deducted on line 20
      await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SAS', vatRegime: 'normal', deadlineSettings: { vatFilingDay: 21, vatCa3Frequency: 'monthly' } } })
      const { buildVatReturn } = await import('@/lib/vat-returns/load-vat-return.service')
      const { view } = await buildVatReturn(books.companyId, '2026-03', NOW)
      const lineOf = (code: string) => view.computation?.lines.find((l) => l.code === code)
      expect(lineOf('B4')).toMatchObject({ base: 30_000_000 })
      expect(lineOf('17')?.amount ?? 0).toBe(0)
      expect(lineOf('08')).toMatchObject({ base: 30_000_000, amount: 6_000_000 })
      expect(lineOf('20')?.amount).toBe(6_000_000)
    })

    it('books the VAT of another member state on a purchase to 4671, to claim back from that state (CGI art. 289 D), and lists the claim', async () => {
      const address = { street: '5 Messeplatz', postalCode: '60327', city: 'Frankfurt', country: 'DE' }
      const fair = await tiersSvc.createTiers(books.companyId, { kind: 'SUPPLIER', name: 'Messe GmbH', address, vatNumber: 'DE987654321' })
      // A French rate is refused without the state; 19 % of Germany with it
      await expect(
        invoices.createInvoice(books.companyId, { direction: 'PURCHASE', tiersId: fair.id, number: 'MG-0', issueDate: '2026-05-12', typeCode: '380', lines: [line('Stand', '1', 1_000_000, 1900, { accountCode: '6064' })] }),
      ).rejects.toThrow(/pas un taux de TVA français/)
      await expect(
        invoices.createInvoice(books.companyId, { direction: 'PURCHASE', tiersId: fair.id, number: 'MG-0', issueDate: '2026-05-12', typeCode: '380', foreignVatCountry: 'DE', reverseCharge: 'FOREIGN_SERVICES', lines: [line('Stand', '1', 1_000_000, 0, { accountCode: '6064' })] }),
      ).rejects.toThrow(/autoliquidation/)
      // A stand of 3 000 000 000,00 € excluding tax at 19 %: past 2^31 cents
      const invoice = await invoices.createInvoice(books.companyId, {
        direction: 'PURCHASE',
        tiersId: fair.id,
        number: 'MG-1',
        issueDate: '2026-05-12',
        typeCode: '380',
        foreignVatCountry: 'DE',
        lines: [line('Stand au salon', '1', 300_000_000_000, 1900, { accountCode: '6064' })],
      })
      expect(invoice.totalInclTaxCents).toBe(357_000_000_000)
      const shown = await invoices.getInvoice(books.companyId, invoice.id)
      expect(shown.foreignVat?.country).toBe('DE')
      expect(shown.foreignVat?.note).toMatch(/au compte 4671/)
      expect(shown.foreignVat?.note).toMatch(/30\/09\/2027/)
      expect(shown.foreignVat?.note).toMatch(/Joignez la copie/)
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      const lines = await entryLines(posted.entryId)
      expect(lines.filter((l) => l.code === '4671').map((l) => l.debit)).toEqual(['570000000'])
      expect(lines.some((l) => l.code.startsWith('4456'))).toBe(false)
      expect(lines.filter((l) => l.code.startsWith('6064')).map((l) => l.debit)).toEqual(['3000000000'])
      expect(lines.filter((l) => l.code.startsWith('401')).map((l) => l.credit)).toEqual(['3570000000'])

      // The claim of 2026, by state of refund (euVatRefundClaim), and the deadline's amount
      const { loadEuVatRefund } = await import('@/lib/vat-returns/eu-vat-refund.service')
      const view = await loadEuVatRefund(books.companyId, { year: 2026 })
      expect(view.hasForeignVat).toBe(true)
      expect(view.claim).toMatchObject({ canClaim: true, lastDay: '2027-09-30', vatCents: 57_000_000_000 })
      expect(view.claim!.countries).toMatchObject([{ country: 'DE', vatCents: 57_000_000_000, minimumReached: true, invoices: [{ number: 'MG-1', copyRequired: true }] }])
      const { loadForeignVatByYear } = await import('@/lib/vat-returns/eu-statements.service')
      expect(await loadForeignVatByYear(books.companyId, '2026-01-01')).toEqual([{ year: 2026, vatCents: 57_000_000_000 }])
    })

    it('warns of the withholding at source on a supplier established abroad, and books it on 4425 when its record says so (CGI art. 182 B, 1671 A)', async () => {
      const address = { street: '1 Main Street', postalCode: '94105', city: 'San Francisco', country: 'US' }
      const foreign = await tiersSvc.createTiers(books.companyId, { kind: 'SUPPLIER', name: 'Licences Inc.', address })
      await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code: '6511', label: 'Redevances pour solutions informatiques' } })
      const purchase = { direction: 'PURCHASE' as const, tiersId: foreign.id, typeCode: '380' as const, reverseCharge: 'FOREIGN_SERVICES' as const }
      // Nothing said on the record: a warning, nothing booked
      const warned = await invoices.createInvoice(books.companyId, { ...purchase, number: 'RS-1', issueDate: '2026-04-10', lines: [line('Licence logicielle', '1', 1_000_000, 0, { accountCode: '6511' })] })
      const shown = await invoices.getInvoice(books.companyId, warned.id)
      expect(shown.nonResidentWithholding).toMatchObject({ booked: false, dueCents: 250_000, dueDate: '2026-07-15' })
      expect(shown.nonResidentWithholding!.note).toMatch(/25 % de 10 000,00 € de redevances/)
      expect(shown.nonResidentWithholding!.note).toMatch(/2494-SD au plus tard le 15\/07\/2026/)
      expect(shown.nonResidentWithholding!.note).toMatch(/Convention fiscale/)
      const plain = await entryLines((await posting.postInvoice(books.companyId, warned.id)).entryId)
      expect(plain.filter((l) => l.code.startsWith('401')).map((l) => l.credit)).toEqual(['10000'])
      expect(plain.some((l) => l.code.startsWith('4425'))).toBe(false)

      // The record says to withhold: the supplier is owed the net, 4425 the withholding
      await tiersSvc.updateTiers(books.companyId, foreign.id, { nonResidentWithholding: 'withhold' })
      const booked = await invoices.createInvoice(books.companyId, { ...purchase, number: 'RS-2', issueDate: '2026-04-20', lines: [line('Licence logicielle', '1', 1_000_000, 0, { accountCode: '6511' })] })
      expect((await invoices.getInvoice(books.companyId, booked.id)).nonResidentWithholding).toMatchObject({ booked: true, dueCents: 250_000 })
      const posted = await posting.postInvoice(books.companyId, booked.id)
      const lines = await entryLines(posted.entryId)
      expect(lines.filter((l) => l.code.startsWith('6511')).map((l) => l.debit)).toEqual(['10000'])
      expect(lines.filter((l) => l.code.startsWith('401')).map((l) => l.credit)).toEqual(['7500'])
      expect(lines.filter((l) => l.code === '4425').map((l) => l.credit)).toEqual(['2500'])
      // What is left to pay the supplier is the net
      expect((await payments.listPaymentCandidates(books.companyId, booked.id)).remainingCents).toBe(750_000)
      // 5 € alone does not exceed the monthly threshold of 1671 A; with the other invoices of April it does
      const { invoiceWithholding, WITHHOLDING_INVOICE_SELECT } = await import('../non-resident-withholding.service')
      const small = await invoices.createInvoice(books.companyId, { ...purchase, number: 'RS-3', issueDate: '2026-04-25', lines: [line('Licence', '1', 2_000, 0, { accountCode: '6511' })] })
      const smallRow = await prisma.invoice.findUniqueOrThrow({ where: { id: small.id }, select: WITHHOLDING_INVOICE_SELECT })
      expect(await invoiceWithholding(prisma, books.companyId, smallRow)).toMatchObject({ withholdingCents: 500, withheld: true, dueCents: 500 })
      await prisma.invoice.update({ where: { id: small.id }, data: { issueDate: new Date('2026-05-04T00:00:00Z') } })
      expect(await invoiceWithholding(prisma, books.companyId, { ...smallRow, issueDate: new Date('2026-05-04T00:00:00Z') })).toMatchObject({ withheld: false, dueCents: 0 })

      // A treaty sets it aside: no warning
      await tiersSvc.updateTiers(books.companyId, foreign.id, { nonResidentWithholding: 'treaty' })
      expect((await invoices.getInvoice(books.companyId, booked.id)).nonResidentWithholding).toBeNull()
      // A French customer cannot carry it
      await expect(tiersSvc.updateTiers(books.companyId, books.customerId, { nonResidentWithholding: 'withhold' })).rejects.toThrow(/fournisseur/)
      await expect(tiersSvc.updateTiers(books.companyId, books.customerId, { nonCooperativeState: true })).rejects.toThrow(/fournisseur/)
    })

    it('books the withholding of one purchase the user says bears it, none on one set aside, and 75 % from a supplier in a non-cooperative State', async () => {
      const address = { street: '1 Main Street', postalCode: '94105', city: 'San Francisco', country: 'US' }
      const foreign = await tiersSvc.createTiers(books.companyId, { kind: 'SUPPLIER', name: 'Consulting LLC', address, nonResidentWithholding: 'treaty' })
      const purchase = { direction: 'PURCHASE' as const, tiersId: foreign.id, typeCode: '380' as const, reverseCharge: 'FOREIGN_SERVICES' as const }
      const invoice = await invoices.createInvoice(books.companyId, { ...purchase, number: 'CL-1', issueDate: '2026-06-10', lines: [line('Transport', '1', 1_000_000, 0, { accountCode: '6241' })] })
      // The record says a treaty sets it aside: nothing shown, but the choice is offered on this purchase from abroad
      const shown = await invoices.getInvoice(books.companyId, invoice.id)
      expect(shown.nonResidentWithholding).toBeNull()
      expect(shown.nonResidentWithholdingChoice).toEqual({ choice: null })
      // This purchase bears it (no treaty for this payment): posting books it
      const forced = await invoices.updateInvoiceLineAccounts(books.companyId, invoice.id, { lines: [], nonResidentWithholding: 'withhold' })
      expect(forced.nonResidentWithholdingChoice).toEqual({ choice: 'withhold' })
      expect(forced.nonResidentWithholding).toMatchObject({ booked: true, dueCents: 250_000 })
      // The supplier is in a non-cooperative State: 75 %, final
      await tiersSvc.updateTiers(books.companyId, foreign.id, { nonCooperativeState: true })
      const etnc = await invoices.getInvoice(books.companyId, invoice.id)
      expect(etnc.nonResidentWithholding).toMatchObject({ booked: true, dueCents: 750_000 })
      expect(etnc.nonResidentWithholding!.note).toMatch(/libératoire/)
      const lines = await entryLines((await posting.postInvoice(books.companyId, invoice.id)).entryId)
      expect(lines.filter((l) => l.code === '4425').map((l) => l.credit)).toEqual(['7500'])
      expect(lines.filter((l) => l.code.startsWith('401')).map((l) => l.credit)).toEqual(['2500'])
      // Another purchase set aside (a service used outside France): nothing shown, nothing booked
      const outside = await invoices.createInvoice(books.companyId, { ...purchase, number: 'CL-2', issueDate: '2026-06-12', lines: [line('Transport hors de France', '1', 1_000_000, 0, { accountCode: '6241' })] })
      await tiersSvc.updateTiers(books.companyId, foreign.id, { nonResidentWithholding: 'withhold' })
      expect((await invoices.getInvoice(books.companyId, outside.id)).nonResidentWithholding).toMatchObject({ booked: true })
      const aside = await invoices.updateInvoiceLineAccounts(books.companyId, outside.id, { lines: [], nonResidentWithholding: 'none' })
      expect(aside.nonResidentWithholding).toBeNull()
      const plain = await entryLines((await posting.postInvoice(books.companyId, outside.id)).entryId)
      expect(plain.some((l) => l.code.startsWith('4425'))).toBe(false)
    })

    it('refuses a reverse charge on an invoice that bears VAT, on a sale, or at a rate that is not French (GAPS 45)', async () => {
      const purchase = { direction: 'PURCHASE' as const, tiersId: books.supplierId, issueDate: '2026-03-18', typeCode: '380' as const }
      await expect(invoices.createInvoice(books.companyId, { ...purchase, number: 'FA-G45-B', lines: [line('Marchandises', '1', 100000, 2000)], reverseCharge: 'INTRA_EU_ACQUISITION' })).rejects.toThrow(/ne porte pas de TVA/)
      await expect(
        invoices.createInvoice(books.companyId, { ...purchase, number: 'FA-G45-C', lines: [line('Marchandises', '1', 100000, 0)], reverseCharge: 'INTRA_EU_ACQUISITION', reverseChargeRateBp: 1900 }),
      ).rejects.toThrow(/n’est pas un taux de TVA français/)
      await expect(
        invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number: 'FV-G45', numbering: 'recorded', issueDate: '2026-03-18', typeCode: '380', lines: [line('Vente', '1', 100000, 0)], reverseCharge: 'DOMESTIC' }),
      ).rejects.toThrow(/facture d’achat/)
    })

    it('moves the VAT of a purchase paid before its invoice on the day of the invoice from 2027 only (CIBS art. L224-2; GAPS 39)', async () => {
      const { transferDayOf } = await import('../vat-transfer')
      const at = (day: string, fiscalYearId: string) => ({ date: new Date(`${day}T00:00:00Z`), fiscalYearId })
      // 2027: the buyer does not hold the invoice on the day of the advance payment
      expect(transferDayOf('PURCHASE', at('2027-01-20', 'fy27'), at('2027-02-10', 'fy27'))).toEqual(at('2027-02-10', 'fy27'))
      // A payment of December 2026 for an invoice of January 2027: deductible in the invoice's year
      expect(transferDayOf('PURCHASE', at('2026-12-20', 'fy26'), at('2027-01-05', 'fy27'))).toEqual(at('2027-01-05', 'fy27'))
      // Paid on or after the invoice: the payment day
      expect(transferDayOf('PURCHASE', at('2027-03-01', 'fy27'), at('2027-02-10', 'fy27'))).toEqual(at('2027-03-01', 'fy27'))
      expect(transferDayOf('PURCHASE', at('2027-02-10', 'fy27'), at('2027-02-10', 'fy27'))).toEqual(at('2027-02-10', 'fy27'))
      // Until 2026-12-31 the invoice is not a condition of the date (CGI art. 271, II): the payment day
      expect(transferDayOf('PURCHASE', at('2026-03-05', 'fy26'), at('2026-03-20', 'fy26'))).toEqual(at('2026-03-05', 'fy26'))
      // A sale is due on receipt, whatever the invoice (CGI art. 269, 2, c)
      expect(transferDayOf('SALE', at('2027-01-20', 'fy27'), at('2027-02-10', 'fy27'))).toEqual(at('2027-01-20', 'fy27'))

      // In the books, 2026: an advance payment of 5 March on an invoice of 20 March moves the VAT on 5 March
      const invoice = await invoices.createInvoice(books.companyId, { direction: 'PURCHASE', tiersId: books.supplierId, number: 'FA-G39', issueDate: '2026-03-20', typeCode: '380', lines: [line('Honoraires', '1', 10000, 2000)] })
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      await svc.validateEntries(books.companyId, [posted.entryId])
      const paid = await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('supplier', '2026-03-05', '120.00'), { now: NOW })
      const transfer = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: paid.vatTransferEntryId! } })
      expect(transfer.date.toISOString().slice(0, 10)).toBe('2026-03-05')
    })

    it('warns that an advance payment on goods made their VAT due when received, since 2023 (CGI art. 269, 2, a; CIBS art. L214-2; GAPS 34)', async () => {
      const Cgi269 = await import('@kledg/law/Cgi_269')
      const CibsL2142 = await import('@kledg/law/Cibs_l214_2')
      const { date, UNIT } = await import('@kledg/law/valeurs')
      // The law: no VAT on a deposit for goods until 2022, due on receipt from 2023 (CGI art. 269, 2, a), and under CIBS art. L214-2 from 2027
      const goods = (day: string) => Cgi269.exigibilite({ dateAppreciationIn: date(day), operationIn: Cgi269.Operation.LivraisonDeBiens(UNIT), optionDebitsIn: false })
      expect(goods('2022-12-31')).toMatchObject({ moment: { tag: 'FaitGenerateur' }, acompteExigible: false })
      expect(goods('2023-01-01')).toMatchObject({ moment: { tag: 'FaitGenerateur' }, acompteExigible: true })
      expect(CibsL2142.texteApplicable({ dateAppreciationIn: date('2027-01-01') }).texte.tag).not.toBe('AucunTexte')
      expect(CibsL2142.exigibiliteLivraison({ dateAppreciationIn: date('2027-01-01') }).exigibleALaPerceptionAnticipee).toBe(true)
      const base = { vatOnDeliveryCents: 20_000, totalInclTaxCents: 120_000, paymentCents: 36_000 }
      expect(payments.advancePaymentVat({ ...base, paymentDay: '2026-03-10', invoiceDay: '2026-04-02' })).toEqual({ dueCents: 6_000, source: 'CGI art. 269, 2, a' })
      expect(payments.advancePaymentVat({ ...base, paymentDay: '2027-03-10', invoiceDay: '2027-04-02' })).toEqual({ dueCents: 6_000, source: 'CIBS art. L214-2, 1°' })
      expect(payments.advancePaymentVat({ ...base, paymentDay: '2022-12-10', invoiceDay: '2023-01-05' })).toBeNull()
      expect(payments.advancePaymentVat({ ...base, paymentDay: '2026-04-02', invoiceDay: '2026-04-02' })).toBeNull()
      expect(payments.advancePaymentVat({ ...base, vatOnDeliveryCents: 0, paymentDay: '2026-03-10', invoiceDay: '2026-04-02' })).toBeNull()
      // Above 2^31 cents: a third of 600 000 000,00 of VAT
      expect(payments.advancePaymentVat({ vatOnDeliveryCents: 60_000_000_000, totalInclTaxCents: 360_000_000_000, paymentCents: 120_000_000_000, paymentDay: '2026-03-10', invoiceDay: '2026-04-02' })?.dueCents).toBe(20_000_000_000)
      // Same month: the same period at the earliest, nothing to say
      expect(payments.advancePaymentWarning({ ...base, paymentDay: '2026-04-01', invoiceDay: '2026-04-02' })).toBeNull()

      const { invoice, posted } = await postedSale('V-G34', 100000, 'GOODS')
      await svc.validateEntries(books.companyId, [posted.entryId])
      // The sale is dated 2026-03-01 (postedSale): a deposit of 360,00 received on 10 February
      const day = (await prisma.accountingEntry.findUniqueOrThrow({ where: { id: posted.entryId } })).date.toISOString().slice(0, 10)
      expect(day).toBe('2026-03-01')
      const deposit = await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-02-10', '360.00'), { now: NOW })
      expect(deposit.advancePaymentWarning).toMatch(/acompte sur une livraison de biens/)
      expect(deposit.advancePaymentWarning).toMatch(/60,00 € de TVA/)
      expect(deposit.advancePaymentWarning).toContain('CGI art. 269, 2, a')
      // The balance, paid after the invoice: no warning
      const balance = await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-03-20', '840.00'), { now: NOW })
      expect(balance.advancePaymentWarning).toBeNull()

      // Services: their VAT waits for each payment anyway (44574), no warning
      const services = await postedSale('V-G34-S', 100000, 'SERVICES')
      await svc.validateEntries(books.companyId, [services.posted.entryId])
      const paid = await payments.recordInvoicePayment(books.companyId, services.invoice.id, await books.payment('customer', '2026-02-11', '360.00'), { now: NOW })
      expect(paid.advancePaymentWarning).toBeNull()
    })

    it('posts the VAT of services to 44571 at once with the option for debits', async () => {
      await vat.updateVatSettings(books.companyId, { servicesVatOnDebits: true })
      const { posted } = await postedSale('V21', 10000, 'SERVICES')
      const lines = await entryLines(posted.entryId)
      expect(lines.find((l) => l.code === '445710')).toMatchObject({ credit: '20' })
      expect(lines.find((l) => l.code === '445740')).toBeUndefined()
    })
  })

  describe('third-party reports', () => {
    it('shows the tiers name and applies its own payment terms in the aged balance', async () => {
      await prisma.tiers.update({ where: { id: books.customerId }, data: { name: 'Martin et associés', paymentTermsDays: 0, paymentTermsEndOfMonth: false } })
      const invoice = await invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number: 'V30', issueDate: '2026-05-01', typeCode: '380', lines: [line('A', '1', 10000, 2000, { nature: 'GOODS' })] })
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      await svc.validateEntries(books.companyId, [posted.entryId])
      const report = await reports.getAgedBalance(books.companyId, { fiscalYearId: books.fiscalYearId, asOf: '2026-05-20' }, NOW)
      const tiers = report.customers.tiers.find((t) => t.code === 'C00001')!
      expect(tiers.label).toBe('Martin et associés')
      // Terms of the tiers (0 days), not the company's 30 days: due 1 May, 19 days late on 20 May
      expect(tiers.oldestDueDate).toBe('2026-05-01')
      expect(tiers.buckets.days0to30).toBe(12000)
    })
  })

  describe('changes for a sync', () => {
    // Rows are aged to a fixed past instant, then compared with SINCE: the
    // triggers write the database clock, Prisma the server's, and the test
    // must not depend on the two agreeing to the millisecond.
    const OLD = new Date('2020-01-01T00:00:00Z')
    const SINCE = new Date('2021-01-01T00:00:00Z')

    const age = (...ids: string[]) => prisma.invoice.updateMany({ where: { id: { in: ids } }, data: { updatedAt: OLD } })
    const changed = async (direction: 'SALE' | 'PURCHASE' = 'SALE') =>
      (await invoices.listInvoices(books.companyId, { direction, status: 'all', limit: 50, updatedSince: SINCE })).items

    async function postedSale(number: string, cents: number) {
      const invoice = await invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number, issueDate: '2026-03-01', typeCode: '380', lines: [line('Vente', '1', cents, 2000, { nature: 'GOODS' })] })
      const posted = await posting.postInvoice(books.companyId, invoice.id)
      return { invoice, posted }
    }

    it('counts the validation of its entry, a payment recorded or removed, and lettering as changes of the invoice', async () => {
      const { invoice, posted } = await postedSale('V40', 10000)
      await age(invoice.id)
      expect(await changed()).toEqual([])

      await svc.validateEntries(books.companyId, [posted.entryId])
      expect((await changed()).map((i) => i.id)).toEqual([invoice.id])

      await age(invoice.id)
      await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-04-02', '40.00'))
      expect(await changed()).toEqual([expect.objectContaining({ id: invoice.id, status: 'partially_paid', paidCents: 4000, lastPaymentDate: '2026-04-02' })])

      await age(invoice.id)
      const detail = await invoices.getInvoice(books.companyId, invoice.id)
      await payments.removeInvoicePayment(books.companyId, invoice.id, detail.payments[0].id)
      expect(await changed()).toEqual([expect.objectContaining({ id: invoice.id, status: 'posted', paidCents: 0, lastPaymentDate: null })])

      await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-04-03', '50.00'))
      const full = await payments.recordInvoicePayment(books.companyId, invoice.id, await books.payment('customer', '2026-04-30', '70.00'), { now: NOW })
      expect(full).toMatchObject({ lettered: true, letteringCode: 'AA' })
      expect(await changed()).toEqual([expect.objectContaining({ id: invoice.id, status: 'paid', remainingCents: 0, lastPaymentDate: '2026-04-30' })])

      // Lettering alone, without any payment recorded or removed
      await age(invoice.id)
      await lettering.unletterCode(books.companyId, { accountId: books.accounts['411000'], code: 'AA' })
      expect((await changed()).map((i) => i.id)).toEqual([invoice.id])
      await age(invoice.id)
      await payments.settleInvoice(books.companyId, invoice.id, { now: NOW })
      expect(await changed()).toEqual([expect.objectContaining({ id: invoice.id, letteringCode: 'AA' })])
    })

    it('counts the deletion of its draft entry from the entries (the database clears the link) as a change', async () => {
      const { invoice, posted } = await postedSale('V41', 10000)
      const other = await postedSale('V42', 5000)
      await age(invoice.id, other.invoice.id)
      await svc.deleteDraftEntry(books.companyId, posted.entryId)
      expect(await changed()).toEqual([expect.objectContaining({ id: invoice.id, status: 'draft', entry: null })])
    })

    it('reads the changes oldest first, ties by id, page by page with a cursor a change between pages does not break', async () => {
      const created = []
      for (const number of ['D-50', 'D-51', 'D-52']) {
        created.push(await invoices.createInvoice(books.companyId, { direction: 'PURCHASE', tiersId: books.supplierId, number, issueDate: '2026-02-01', typeCode: '380', lines: [line('Papier', '1', 1000, 2000)] }))
      }
      await invoices.createInvoice(books.companyId, { direction: 'SALE', tiersId: books.customerId, number: 'V50', issueDate: '2026-02-01', typeCode: '380', lines: [line('A', '1', 1000, 2000)] })
      const other = await seedBooks(prisma, svc, { siren: '900000102', slug: 'factures-beta' })
      await invoices.createInvoice(other.companyId, { direction: 'PURCHASE', tiersId: other.supplierId, number: 'D-50', issueDate: '2026-02-01', typeCode: '380', lines: [line('Papier', '1', 1000, 2000)] })
      const [first, ...tied] = created
      await prisma.invoice.update({ where: { id: first.id }, data: { updatedAt: new Date('2026-05-01T10:00:00Z') } })
      await prisma.invoice.updateMany({ where: { id: { in: tied.map((t) => t.id) } }, data: { updatedAt: new Date('2026-05-02T10:00:00Z') } })
      const [second, third] = tied.map((t) => t.id).sort()

      const query = { direction: 'PURCHASE' as const, status: 'all' as const, limit: 2, updatedSince: new Date('2026-05-01T10:00:00Z') }
      const page1 = await invoices.listInvoices(books.companyId, query)
      expect(page1.items.map((i) => i.id)).toEqual([first.id, second])
      expect(page1.items[0]).toMatchObject({ updatedAt: '2026-05-01T10:00:00.000Z', currency: 'EUR', tiers: { id: books.supplierId } })
      expect(page1.nextCursor).not.toBeNull()

      // Changed between two pages: read again at the end, nothing skipped
      await prisma.invoice.update({ where: { id: first.id }, data: { label: 'Corrigée' } })
      const page2 = await invoices.listInvoices(books.companyId, { ...query, cursor: page1.nextCursor! })
      expect(page2.items.map((i) => i.id)).toEqual([third, first.id])
      expect(page2.nextCursor).toBeNull()

      expect((await invoices.listInvoices(books.companyId, { ...query, updatedSince: new Date('2026-05-02T10:00:00Z'), limit: 50 })).items.map((i) => i.id)).toEqual([second, third, first.id])
      await expect(invoices.listInvoices(books.companyId, { ...query, cursor: first.id })).rejects.toThrow('Curseur invalide')
    })
  })
})
