/**
 * Import of Stripe invoices against PostgreSQL, with Stripe's HTTP API
 * mocked (no network): only the read endpoints of the invoices are called,
 * with the pinned API version; invoices and customers are mapped and
 * idempotent by Stripe id; a number already in the sales register is
 * refused; the Stripe payment of a posted invoice is booked against the
 * customer account and, once validated, letters the invoice; a payment
 * already booked another way is reported, never booked twice; a sale taxed
 * in another member state (one-stop shop, #190) is imported with that state,
 * posts its VAT to 44579 and shows on the OSS return of its quarter; a
 * credit note is imported as a 381 of the credited invoice's customer,
 * posted on the opposite sides, and its refund booked and recorded on it;
 * in payout mode, a monthly line holding an invoice's charge books that
 * share on the customer account and the rest through the line's rule; an
 * invoice paid less a credit note applied before payment is lettered with
 * that credit note and its payment.
 * Fictitious data.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const session = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('stripe_invoices')
  process.env.ENCRYPTION_KEY ??= 'a'.repeat(64)
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => session.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from './helpers/books'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { NextRequest } from 'next/server'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let importer: typeof import('../import-stripe-invoices.service')
let payments: typeof import('../stripe-payments.service')
let posting: typeof import('../post-invoice.service')

const KEY = 'rk_test_0123456789abcdef'
const MARCH_2 = Date.UTC(2026, 2, 2, 9) / 1000

const line = (id: string, amount: number, tax: number) => ({
  id,
  amount,
  currency: 'eur',
  description: 'Abonnement Pro',
  quantity: 1,
  quantity_decimal: '1',
  taxes: [{ amount: tax, taxable_amount: amount, tax_behavior: 'exclusive', taxability_reason: 'standard_rated', type: 'tax_rate_details', tax_rate_details: { tax_rate: 'txr_fr20' } }],
  discount_amounts: [],
})

const stripeInvoice = (id: string, number: string, over: Record<string, unknown> = {}) => ({
  id,
  object: 'invoice',
  number,
  status: 'paid',
  currency: 'eur',
  created: MARCH_2,
  effective_at: MARCH_2,
  due_date: null,
  customer: 'cus_1',
  customer_name: 'Durand Conseil',
  customer_email: 'compta@durand.example',
  customer_address: { line1: '3 rue Haute', postal_code: '69001', city: 'Lyon', country: 'FR' },
  customer_tax_ids: [],
  total: 12000,
  amount_paid: 12000,
  lines: { object: 'list', data: [line(`il_${id}`, 10000, 2000)], has_more: false },
  ...over,
})

let invoices: unknown[] = []
let creditNotes: unknown[] = []
let creditNotesForbidden = false

const stripeCreditNote = (id: string, number: string, invoice: string, over: Record<string, unknown> = {}) => ({
  id,
  object: 'credit_note',
  number,
  status: 'issued',
  type: 'post_payment',
  currency: 'eur',
  created: Date.UTC(2026, 2, 10, 9) / 1000,
  effective_at: Date.UTC(2026, 2, 10, 9) / 1000,
  invoice,
  total: 6000,
  refunds: [{ refund: `re_${id}`, amount_refunded: 6000, type: 'refund' }],
  lines: { object: 'list', data: [{ ...line(`cnli_${id}`, 5000, 1000), type: 'invoice_line_item', description: 'Remise commerciale' }], has_more: false },
  ...over,
})
const calls: Array<{ url: string; init: RequestInit }> = []

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function stripeMock(url: string, init: RequestInit): Response {
  calls.push({ url, init })
  const parsed = new URL(url)
  const list = (data: unknown[]) => json({ object: 'list', data, has_more: false })
  if (parsed.pathname === '/v1/invoices') return list(invoices)
  if (parsed.pathname === '/v1/credit_notes') return creditNotesForbidden ? json({ error: { message: 'forbidden' } }, 403) : list(creditNotes)
  if (parsed.pathname === '/v1/tax_rates/txr_fr20') return json({ id: 'txr_fr20', object: 'tax_rate', percentage: 20, country: 'FR', tax_type: 'vat', inclusive: false })
  if (parsed.pathname === '/v1/tax_rates/txr_at20') return json({ id: 'txr_at20', object: 'tax_rate', percentage: 20, country: 'AT', tax_type: 'vat', inclusive: false })
  if (parsed.pathname === '/v1/tax_rates/txr_gb20') return json({ id: 'txr_gb20', object: 'tax_rate', percentage: 20, country: 'GB', tax_type: 'vat', inclusive: false })
  if (parsed.pathname === '/v1/invoice_payments') {
    const invoice = parsed.searchParams.get('invoice')
    return list([{ id: `inpay_${invoice}`, invoice, status: 'paid', payment: { type: 'payment_intent', payment_intent: `pi_${invoice}` } }])
  }
  if (parsed.pathname === '/v1/charges') {
    const intent = parsed.searchParams.get('payment_intent')!
    return list([{ id: `ch_${intent.slice(3)}`, status: 'succeeded', paid: true, payment_intent: intent }])
  }
  return json({ error: { message: 'not found' } }, 404)
}

describe.skipIf(!available)('Stripe invoices import (PostgreSQL, mocked Stripe API)', () => {
  let books: Books
  let stripeAccountId: string

  beforeAll(async () => {
    await prepareTestDatabase('stripe_invoices')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    importer = await import('../import-stripe-invoices.service')
    payments = await import('../stripe-payments.service')
    posting = await import('../post-invoice.service')
  })

  beforeEach(async () => {
    process.env.RATE_LIMIT_DISABLED = 'true'
    calls.length = 0
    invoices = [stripeInvoice('in_1', 'DUR-0001'), stripeInvoice('in_draft', 'DUR-0002', { status: 'draft' })]
    creditNotes = []
    creditNotesForbidden = false
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => stripeMock(url, init)))
    await prepareTestDatabase('stripe_invoices')
    books = await seedBooks(prisma, svc, { siren: '900000301', slug: 'stripe-alpha' })
    await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code: '517100', label: 'Stripe' } })
    const { sealCredentials } = await import('@/lib/banking/credentials')
    const integration = await prisma.integration.create({
      data: {
        companyId: books.companyId,
        provider: 'STRIPE',
        type: 'BANKING',
        name: 'Stripe',
        status: 'active',
        credentials: sealCredentials('STRIPE', { secretKey: KEY }, process.env.ENCRYPTION_KEY!, books.companyId) as object,
        credentialsEncrypted: true,
        config: { balanceAccount: '517', granularity: 'payment' },
      },
    })
    const connection = await prisma.bankConnection.create({ data: { companyId: books.companyId, provider: 'STRIPE', integrationId: integration.id } })
    stripeAccountId = (
      await prisma.bankAccount.create({ data: { bankConnectionId: connection.id, externalAccountId: 'EUR', name: 'Stripe EUR', currency: 'EUR', ledgerAccountCode: '517100' } })
    ).id
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.RATE_LIMIT_DISABLED
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  const charge = (id: string, amount: string, date = '2026-03-02') =>
    prisma.bankTransaction.create({
      data: { bankAccountId: stripeAccountId, externalTransactionId: `txn_${id}`, amount, date: new Date(`${date}T00:00:00Z`), side: 'credit', reference: id, operationType: 'stripe.charge', label: 'Paiement' },
    })

  /** 44571 over the company's entries (VAT transfers are drafts): [credit, debit], the VAT due and the VAT given back. */
  const dueVat = async () => {
    const sum = await prisma.entryLine.aggregate({ where: { account: { code: { startsWith: '44571' } }, accountingEntry: { companyId: books.companyId } }, _sum: { debit: true, credit: true } })
    return [Number(sum._sum.credit ?? 0), Number(sum._sum.debit ?? 0)]
  }

  it('reads only the invoice endpoints, with the restricted key and the pinned version', async () => {
    await importer.importStripeInvoices(books.companyId)
    expect([...new Set(calls.map((c) => new URL(c.url).pathname))].sort()).toEqual(['/v1/charges', '/v1/credit_notes', '/v1/invoice_payments', '/v1/invoices', '/v1/tax_rates/txr_fr20'])
    for (const { init } of calls) {
      expect(init.method ?? 'GET').toBe('GET')
      const headers = init.headers as Record<string, string>
      expect(headers.Authorization).toBe(`Bearer ${KEY}`)
      expect(headers['Stripe-Version']).toBe('2026-11-18.endive')
    }
  })

  it('imports finalized invoices and their customer, once', async () => {
    const result = await importer.importStripeInvoices(books.companyId)
    expect(result).toMatchObject({ tiers: { created: 1, updated: 0 }, invoices: { created: 1, updated: 0, unchanged: 0 }, ignored: 1, refused: [] })
    const invoice = await prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, externalId: 'in_1' }, include: { lines: true, vatBreakdown: true, tiers: true } })
    expect(invoice).toMatchObject({ source: 'STRIPE', origin: 'STRIPE', direction: 'SALE', number: 'DUR-0001', externalStatus: 'paid', externalPaymentRefs: ['ch_in_1'] })
    expect(invoice.totalInclTax.toString()).toBe('120')
    expect(invoice.lines.map((l) => [l.label, l.vatRateBp, l.totalExclTax.toString()])).toEqual([['Abonnement Pro', 2000, '100']])
    expect(invoice.tiers).toMatchObject({ kind: 'CUSTOMER', name: 'Durand Conseil', stripeId: 'cus_1', email: 'compta@durand.example' })

    const again = await importer.importStripeInvoices(books.companyId)
    expect(again).toMatchObject({ tiers: { created: 0, updated: 0 }, invoices: { created: 0 } })
    expect(await prisma.invoice.count({ where: { companyId: books.companyId } })).toBe(1)
  })

  it('reads each tax rate once, imports a sale taxed in another member state for the one-stop shop, refuses one outside the Union', async () => {
    const taxedIn = (id: string, number: string, rate: string, country: string) => {
      const doc = stripeInvoice(id, number, { customer: `cus_${id}`, customer_address: { line1: 'Ring 1', postal_code: '1010', city: 'Wien', country } })
      ;(doc.lines.data[0].taxes[0].tax_rate_details as { tax_rate: string }).tax_rate = rate
      return doc
    }
    invoices = [stripeInvoice('in_1', 'DUR-0001'), stripeInvoice('in_2', 'DUR-0002'), taxedIn('in_at', 'DUR-0003', 'txr_at20', 'AT'), taxedIn('in_gb', 'DUR-0004', 'txr_gb20', 'GB')]
    const result = await importer.importStripeInvoices(books.companyId)
    expect(result.invoices.created).toBe(3)
    expect(result.refused).toEqual([{ reference: 'DUR-0004', reason: expect.stringContaining('hors de l’Union') }])
    expect(calls.filter((c) => new URL(c.url).pathname === '/v1/tax_rates/txr_fr20')).toHaveLength(1)

    const austrian = await prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, externalId: 'in_at' } })
    const french = await prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, externalId: 'in_1' } })
    expect([austrian.vatCountry, french.vatCountry]).toEqual(['AT', null])

    // Posted at the invoice date to 44579, opened in the fiscal year (the chart has none)
    const { entryId } = await posting.postInvoice(books.companyId, austrian.id)
    const entry = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: entryId }, include: { lines: { include: { account: true } } } })
    expect(entry.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString()])).toEqual([
      ['411000', '120', '0'],
      ['706000', '0', '100'],
      ['44579', '0', '20'],
    ])
    expect(entry.lines[2].description).toContain('TVA AT 20')
    expect(entry.lines[2].description).toContain('(guichet unique)')

    // The OSS return of the first quarter: waiting while the entry is a draft, counted once validated
    const ossRoute = await import('@/app/api/companies/[id]/vat-returns/oss/route')
    const owner = { id: 'u-stripe-owner', email: 'owner@stripe.test', name: 'Gérante', role: 'user' }
    await seedMembership(prisma, owner.id, books.companyId, 'owner')
    session.user = owner
    const read = async () => {
      const response = await ossRoute.GET(new NextRequest(`http://localhost/api/companies/${books.companyId}/vat-returns/oss?quarter=2026-T1`), { params: Promise.resolve({ id: books.companyId }) })
      expect(response.status).toBe(200)
      return response.json()
    }
    expect(await read()).toMatchObject({ invoices: 0, waiting: [{ number: 'DUR-0003', country: 'AT', reason: 'draft' }], hasOssSales: true })
    await svc.validateEntries(books.companyId, [entryId])
    expect(await read()).toMatchObject({
      dueDate: '2026-04-30',
      rows: [{ country: 'AT', rateBp: 2000, nature: 'SERVICES', baseCents: 10_000, vatCents: 2_000 }],
      totalVatCents: 2_000,
      ledgerVatCents: 2_000,
      waiting: [],
    })
    session.user = null
    const anonymous = await ossRoute.GET(new NextRequest(`http://localhost/api/companies/${books.companyId}/vat-returns/oss`), { params: Promise.resolve({ id: books.companyId }) })
    expect(anonymous.status).toBe(401)
  })

  it('refuses an invoice whose number is already in the sales register', async () => {
    await prisma.invoice.create({
      data: {
        companyId: books.companyId,
        direction: 'SALE',
        tiersId: books.customerId,
        number: 'DUR-0001',
        issueDate: new Date('2026-02-01T00:00:00Z'),
        dueDate: new Date('2026-03-01T00:00:00Z'),
        totalExclTax: '10',
        totalVat: '2',
        totalInclTax: '12',
      },
    })
    const result = await importer.importStripeInvoices(books.companyId)
    expect(result.invoices.created).toBe(0)
    expect(result.refused).toEqual([{ reference: 'DUR-0001', reason: 'une facture de même numéro est déjà enregistrée dans Kledg' }])
  })

  it('books the Stripe payment of a posted invoice on the customer account, and letters it once validated', async () => {
    const tx = await charge('ch_in_1', '120')
    await importer.importStripeInvoices(books.companyId)
    const invoice = await prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, externalId: 'in_1' }, include: { tiers: true } })
    // Not posted yet: nothing is booked.
    expect((await prisma.bankTransaction.findUniqueOrThrow({ where: { id: tx.id } })).reconciled).toBe(false)

    await posting.postInvoice(books.companyId, invoice.id)
    // Lettering needs both entries validated: the invoice's first.
    const posted = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })
    await svc.validateEntries(books.companyId, [posted.entryId!])
    const booked = await payments.bookStripeInvoicePayments(books.companyId)
    expect(booked).toEqual({ booked: 1, alreadyBooked: [], failed: [] })
    const reconciled = await prisma.bankTransaction.findUniqueOrThrow({ where: { id: tx.id } })
    expect(reconciled.reconciled).toBe(true)
    const entry = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: reconciled.reconciledWith! }, include: { lines: { include: { account: true } } } })
    expect(entry.status).toBe('draft')
    expect(entry.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString(), l.auxiliaryAccountNumber])).toEqual([
      ['517100', '120', '0', null],
      ['411000', '0', '120', invoice.tiers.auxiliaryAccountNumber],
    ])

    // Idempotent: a second run books nothing more.
    expect(await payments.bookStripeInvoicePayments(books.companyId)).toEqual({ booked: 0, alreadyBooked: [], failed: [] })

    await svc.validateEntries(books.companyId, [entry.id])
    const paid = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id }, include: { payments: true, entry: { include: { lines: true } } } })
    expect(paid.payments).toHaveLength(1)
    expect(paid.payments[0].amount.toString()).toBe('120')
    const customerLine = paid.entry!.lines.find((l) => l.auxiliaryAccountNumber === invoice.tiers.auxiliaryAccountNumber)
    expect(customerLine?.letteringCode).toBeTruthy()
  })

  it('reports a payment already booked another way instead of booking it twice', async () => {
    const tx = await charge('ch_in_1', '120')
    const sale = await svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.BQ,
      date: '2026-03-02',
      description: 'Vente Stripe',
      lines: [
        { accountId: books.accounts['512000'], debit: '120', credit: '0' },
        { accountId: books.accounts['706000'], debit: '0', credit: '120' },
      ],
    })
    await prisma.bankTransaction.update({ where: { id: tx.id }, data: { reconciled: true, reconciledWith: sale.id } })
    await importer.importStripeInvoices(books.companyId)
    const invoice = await prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, externalId: 'in_1' } })
    await posting.postInvoice(books.companyId, invoice.id)
    expect(await payments.bookStripeInvoicePayments(books.companyId)).toEqual({ booked: 0, alreadyBooked: [{ invoiceNumber: 'DUR-0001', chargeId: 'ch_in_1' }], failed: [] })
  })

  it('imports a credit note of an imported invoice as a 381, posts it on the opposite sides, and books its refund', async () => {
    creditNotes = [
      stripeCreditNote('cn_1', 'DUR-0001-CN-01', 'in_1'),
      stripeCreditNote('cn_void', 'DUR-0001-CN-02', 'in_1', { status: 'void' }),
      stripeCreditNote('cn_orphan', 'XYZ-CN-01', 'in_unknown'),
    ]
    const refundTx = await prisma.bankTransaction.create({
      data: { bankAccountId: stripeAccountId, externalTransactionId: 'txn_re_cn_1', amount: '60', date: new Date('2026-03-11T00:00:00Z'), side: 'debit', reference: 're_cn_1', operationType: 'stripe.refund', label: 'Remboursement' },
    })
    const result = await importer.importStripeInvoices(books.companyId)
    expect(result).toMatchObject({ invoices: { created: 1 }, creditNotes: { created: 1, updated: 0, unchanged: 0 }, ignored: 2 })
    expect(result.refused).toEqual([{ reference: 'XYZ-CN-01', reason: expect.stringContaining('importez-la d’abord') }])

    const invoice = await prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, externalId: 'in_1' } })
    const note = await prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, externalId: 'cn_1' }, include: { tiers: true } })
    expect(note).toMatchObject({ typeCode: '381', number: 'DUR-0001-CN-01', tiersId: invoice.tiersId, label: 'Avoir sur la facture n° DUR-0001', externalPaymentRefs: ['re_cn_1'] })
    expect([note.totalExclTax.toString(), note.totalVat.toString(), note.totalInclTax.toString()]).toEqual(['50', '10', '60'])
    // Not posted: a new import refreshes it, never duplicates it
    expect((await importer.importStripeInvoices(books.companyId)).creditNotes).toEqual({ created: 0, updated: 1, unchanged: 0 })
    expect(await prisma.invoice.count({ where: { companyId: books.companyId, typeCode: '381' } })).toBe(1)

    const { entryId } = await posting.postInvoice(books.companyId, note.id)
    const entry = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: entryId }, include: { lines: { include: { account: true } } } })
    expect(entry.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString()])).toEqual([
      ['411000', '0', '60'],
      ['706000', '50', '0'],
      // Services: VAT due on payment (44574), like the invoice's
      ['445740', '10', '0'],
    ])
    await svc.validateEntries(books.companyId, [entryId])

    const booked = await payments.bookStripeInvoicePayments(books.companyId)
    expect(booked).toEqual({ booked: 1, alreadyBooked: [], failed: [] })
    const reconciled = await prisma.bankTransaction.findUniqueOrThrow({ where: { id: refundTx.id } })
    const refund = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: reconciled.reconciledWith! }, include: { lines: { include: { account: true } } } })
    expect(refund.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString(), l.auxiliaryAccountNumber])).toEqual([
      ['517100', '0', '60', null],
      ['411000', '60', '0', note.tiers.auxiliaryAccountNumber],
    ])
    await svc.validateEntries(books.companyId, [refund.id])
    const refunded = await prisma.invoice.findUniqueOrThrow({ where: { id: note.id }, include: { payments: true } })
    expect(refunded.payments.map((p) => p.amount.toString())).toEqual(['60'])
  })

  it('splits a payout line between the invoice it pays and the rule, and records the invoice share once validated', async () => {
    await prisma.transactionRule.create({
      data: {
        companyId: books.companyId,
        name: 'Paiements reçus sur Stripe',
        conditions: { create: [{ conditionType: 'operationType', operator: 'regex', value: '^stripe\\.(charge|payment)$' }] },
        entryLines: { create: [{ accountCode: '706000', lineType: 'credit', amountType: 'full', order: 0, vatType: 'collectible', vatRateSource: 'fixed', vatRate: 20, vatAccountCode: '445710' }] },
      },
    })
    const payoutLine = await prisma.bankTransaction.create({
      data: {
        bankAccountId: stripeAccountId,
        externalTransactionId: 'txn_po_1:2026-03:charge',
        amount: '170',
        date: new Date('2026-03-31T00:00:00Z'),
        side: 'credit',
        reference: 'po_1',
        operationType: 'stripe.charge',
        label: 'Paiement : virement po_1, 2 opérations',
        providerData: {
          payout: 'po_1',
          month: '2026-03',
          currency: 'eur',
          transactions: [
            { id: 'txn_a', amount: 12000, day: '2026-03-02', source: 'ch_in_1' },
            { id: 'txn_b', amount: 5000, day: '2026-03-05', source: 'ch_plain' },
          ],
        },
      },
    })
    await importer.importStripeInvoices(books.companyId)
    const invoice = await prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, externalId: 'in_1' }, include: { tiers: true } })
    // Not posted yet: the line waits, the rules do not take it here
    expect((await prisma.bankTransaction.findUniqueOrThrow({ where: { id: payoutLine.id } })).reconciled).toBe(false)

    const { entryId } = await posting.postInvoice(books.companyId, invoice.id)
    await svc.validateEntries(books.companyId, [entryId])
    expect(await payments.bookStripeInvoicePayments(books.companyId)).toEqual({ booked: 1, alreadyBooked: [], failed: [] })
    const line = await prisma.bankTransaction.findUniqueOrThrow({ where: { id: payoutLine.id } })
    const entry = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: line.reconciledWith! }, include: { lines: { include: { account: true } } } })
    expect(entry.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString(), l.auxiliaryAccountNumber])).toEqual([
      ['517100', '170', '0', null],
      ['411000', '0', '120', invoice.tiers.auxiliaryAccountNumber],
      ['706000', '0', '41.67', null],
      ['445710', '0', '8.33', null],
    ])
    // Idempotent
    expect((await payments.bookStripeInvoicePayments(books.companyId)).booked).toBe(0)

    await svc.validateEntries(books.companyId, [entry.id])
    const paid = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id }, include: { payments: true } })
    expect(paid.payments.map((p) => p.amount.toString())).toEqual(['120'])
  })

  it('letters an invoice with the credit note applied before payment and the payment of the rest', async () => {
    invoices = [stripeInvoice('in_1', 'DUR-0001', { amount_paid: 6000 })]
    creditNotes = [stripeCreditNote('cn_pre', 'DUR-0001-CN-01', 'in_1', { type: 'pre_payment', refunds: [] })]
    const tx = await charge('ch_in_1', '60')
    await importer.importStripeInvoices(books.companyId)
    const invoice = await prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, externalId: 'in_1' } })
    const note = await prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, externalId: 'cn_pre' } })
    expect(note.creditedInvoiceId).toBe(invoice.id)

    const posted = [(await posting.postInvoice(books.companyId, invoice.id)).entryId, (await posting.postInvoice(books.companyId, note.id)).entryId]
    await svc.validateEntries(books.companyId, posted)
    expect((await payments.bookStripeInvoicePayments(books.companyId)).booked).toBe(1)
    const payment = (await prisma.bankTransaction.findUniqueOrThrow({ where: { id: tx.id } })).reconciledWith!
    await svc.validateEntries(books.companyId, [payment])

    const codes = await prisma.entryLine.findMany({
      where: { accountingEntryId: { in: [...posted, payment] }, account: { code: { startsWith: '411' } } },
      select: { letteringCode: true },
    })
    expect(codes).toHaveLength(3)
    expect(new Set(codes.map((c) => c.letteringCode)).size).toBe(1)
    expect(codes[0].letteringCode).toBeTruthy()
    // Settled by offset: all the invoice's VAT is due, the credit note's given back (CGI art. 269, 2, c and 272, 1)
    expect(await dueVat()).toEqual([20, 10])
    // Idempotent
    expect(await payments.letterStripeCreditNotes(books.companyId)).toBe(0)
  })

  it('letters an invoice paid from the customer balance with the credit note credited to it and its payment', async () => {
    const MARCH_20 = Date.UTC(2026, 2, 20, 9) / 1000
    invoices = [
      stripeInvoice('in_1', 'DUR-0001'),
      stripeInvoice('in_2', 'DUR-0003', { created: MARCH_20, effective_at: MARCH_20, starting_balance: -6000, ending_balance: 0, amount_paid: 6000 }),
    ]
    creditNotes = [stripeCreditNote('cn_bal', 'DUR-0001-CN-01', 'in_1', { refunds: [], post_payment_amount: 6000, customer_balance_transaction: 'cbtxn_1' })]
    const charges = [await charge('ch_in_1', '120'), await charge('ch_in_2', '60', '2026-03-20')]
    await importer.importStripeInvoices(books.companyId)
    const byId = async (externalId: string) => prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, externalId } })
    const [first, second, note] = [await byId('in_1'), await byId('in_2'), await byId('cn_bal')]
    expect([first.customerBalanceCents, second.customerBalanceCents, note.customerBalanceCents]).toEqual([0, 6000, 6000])

    const posted = [first, second, note].map((doc) => doc.id)
    const entries: string[] = []
    for (const id of posted) entries.push((await posting.postInvoice(books.companyId, id)).entryId)
    await svc.validateEntries(books.companyId, entries)
    expect((await payments.bookStripeInvoicePayments(books.companyId)).booked).toBe(2)
    const paymentEntries = await Promise.all(charges.map(async (tx) => (await prisma.bankTransaction.findUniqueOrThrow({ where: { id: tx.id } })).reconciledWith!))
    await svc.validateEntries(books.companyId, paymentEntries)

    const codeOf = async (entryId: string, side: 'debit' | 'credit') =>
      (await prisma.entryLine.findFirstOrThrow({ where: { accountingEntryId: entryId, account: { code: { startsWith: '411' } }, [side]: { gt: 0 } } })).letteringCode
    const secondCode = await codeOf(entries[1], 'debit')
    expect(secondCode).toBeTruthy()
    expect(await codeOf(entries[2], 'credit')).toBe(secondCode)
    expect(await codeOf(paymentEntries[1], 'credit')).toBe(secondCode)
    expect(await codeOf(entries[0], 'debit')).not.toBe(secondCode)
    // The VAT of both invoices is due, the part paid from the balance included, and the credit note's given back
    expect(await dueVat()).toEqual([40, 10])
    // Idempotent
    expect(await payments.letterStripeCustomerBalance(books.companyId)).toBe(0)
  })

  it('leaves to the user an invoice paid from a balance that no imported credit note funded', async () => {
    invoices = [stripeInvoice('in_1', 'DUR-0001', { starting_balance: -6000, ending_balance: 0, amount_paid: 6000 })]
    await charge('ch_in_1', '60')
    await importer.importStripeInvoices(books.companyId)
    const invoice = await prisma.invoice.findFirstOrThrow({ where: { companyId: books.companyId, externalId: 'in_1' } })
    const { entryId } = await posting.postInvoice(books.companyId, invoice.id)
    await svc.validateEntries(books.companyId, [entryId])
    await payments.bookStripeInvoicePayments(books.companyId)
    expect(await payments.letterStripeCustomerBalance(books.companyId)).toBe(0)
    expect((await prisma.entryLine.findFirstOrThrow({ where: { accountingEntryId: entryId, account: { code: { startsWith: '411' } } } })).letteringCode).toBeNull()
  })

  it('makes a credit note of an earlier quarter\'s OSS sale a correction of that quarter', async () => {
    const APRIL_8 = Date.UTC(2026, 3, 8, 9) / 1000
    const austrian = stripeInvoice('in_at', 'DUR-0003', { customer: 'cus_at', customer_address: { line1: 'Ring 1', postal_code: '1010', city: 'Wien', country: 'AT' } })
    ;(austrian.lines.data[0].taxes[0].tax_rate_details as { tax_rate: string }).tax_rate = 'txr_at20'
    invoices = [austrian]
    const note = stripeCreditNote('cn_at', 'DUR-0003-CN-01', 'in_at', { created: APRIL_8, effective_at: APRIL_8 })
    ;(note.lines.data[0].taxes[0].tax_rate_details as { tax_rate: string }).tax_rate = 'txr_at20'
    creditNotes = [note]
    await importer.importStripeInvoices(books.companyId)
    const docs = await prisma.invoice.findMany({ where: { companyId: books.companyId, externalId: { in: ['in_at', 'cn_at'] } }, orderBy: { issueDate: 'asc' } })
    expect(docs.map((d) => d.vatCountry)).toEqual(['AT', 'AT'])
    const entries: string[] = []
    for (const doc of docs) entries.push((await posting.postInvoice(books.companyId, doc.id)).entryId)
    await svc.validateEntries(books.companyId, entries)

    const { loadOssReturn } = await import('@/lib/vat-returns/oss-return.service')
    expect(await loadOssReturn(books.companyId, { quarter: '2026-T1' })).toMatchObject({ rows: [{ country: 'AT', baseCents: 10_000, vatCents: 2_000 }], corrections: [] })
    expect(await loadOssReturn(books.companyId, { quarter: '2026-T2' })).toMatchObject({
      rows: [],
      corrections: [{ country: 'AT', period: '2026-T1', baseCents: -5_000, vatCents: -1_000 }],
      amountDueCents: 0,
      refundedCents: 1_000,
      ledgerVatCents: -1_000,
    })

    // The return of 2026-T1 filed on 2026-04-20, after the credit note of 2026-04-08: that return takes it (Reg. 282/2011 art. 61, 1)
    await prisma.declarationStatus.create({ data: { companyId: books.companyId, deadlineId: 'tva-oss:2026-T1', filedOn: new Date(Date.UTC(2026, 3, 20)) } })
    expect(await loadOssReturn(books.companyId, { quarter: '2026-T1' })).toMatchObject({ rows: [{ country: 'AT', baseCents: 5_000, vatCents: 1_000 }], corrections: [], ledgerVatCents: 2_000, elsewhereVatCents: 1_000 })
    expect(await loadOssReturn(books.companyId, { quarter: '2026-T2' })).toMatchObject({ rows: [], corrections: [], amountDueCents: 0, ledgerVatCents: -1_000, elsewhereVatCents: -1_000 })
  })

  it('imports the invoices all the same when the key cannot read credit notes', async () => {
    creditNotesForbidden = true
    const result = await importer.importStripeInvoices(books.companyId)
    expect(result.invoices.created).toBe(1)
    expect(result.creditNotesSkipped).toContain('Credit Notes')
  })

  it('answers in French when Stripe is not connected or the key cannot read invoices', async () => {
    await prisma.integration.updateMany({ where: { companyId: books.companyId }, data: { status: 'disconnected' } })
    await expect(importer.importStripeInvoices(books.companyId)).rejects.toThrow(/Stripe n'est pas connecté/)
    await prisma.integration.updateMany({ where: { companyId: books.companyId }, data: { status: 'active' } })
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: { message: 'The provided key does not have the required permissions' } }, 403)))
    await expect(importer.importStripeInvoices(books.companyId)).rejects.toThrow(/lire les factures/)
  })
})
