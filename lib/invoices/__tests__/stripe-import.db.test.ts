/**
 * Import of Stripe invoices against PostgreSQL, with Stripe's HTTP API
 * mocked (no network): only the read endpoints of the invoices are called,
 * with the pinned API version; invoices and customers are mapped and
 * idempotent by Stripe id; a number already in the sales register is
 * refused; the Stripe payment of a posted invoice is booked against the
 * customer account and, once validated, letters the invoice; a payment
 * already booked another way is reported, never booked twice.
 * Fictitious data.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('stripe_invoices')
  process.env.ENCRYPTION_KEY ??= 'a'.repeat(64)
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from './helpers/books'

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
const calls: Array<{ url: string; init: RequestInit }> = []

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function stripeMock(url: string, init: RequestInit): Response {
  calls.push({ url, init })
  const parsed = new URL(url)
  const list = (data: unknown[]) => json({ object: 'list', data, has_more: false })
  if (parsed.pathname === '/v1/invoices') return list(invoices)
  if (parsed.pathname === '/v1/tax_rates/txr_fr20') return json({ id: 'txr_fr20', object: 'tax_rate', percentage: 20, country: 'FR', tax_type: 'vat', inclusive: false })
  if (parsed.pathname === '/v1/tax_rates/txr_at20') return json({ id: 'txr_at20', object: 'tax_rate', percentage: 20, country: 'AT', tax_type: 'vat', inclusive: false })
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

  it('reads only the invoice endpoints, with the restricted key and the pinned version', async () => {
    await importer.importStripeInvoices(books.companyId)
    expect([...new Set(calls.map((c) => new URL(c.url).pathname))].sort()).toEqual(['/v1/charges', '/v1/invoice_payments', '/v1/invoices', '/v1/tax_rates/txr_fr20'])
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

  it('reads each tax rate once, and refuses a sale taxed at another country’s 20 %', async () => {
    const austrian = stripeInvoice('in_at', 'DUR-0003', { customer: 'cus_2', customer_address: { line1: 'Ring 1', postal_code: '1010', city: 'Wien', country: 'AT' } })
    ;(austrian.lines.data[0].taxes[0].tax_rate_details as { tax_rate: string }).tax_rate = 'txr_at20'
    invoices = [stripeInvoice('in_1', 'DUR-0001'), stripeInvoice('in_2', 'DUR-0002'), austrian]
    const result = await importer.importStripeInvoices(books.companyId)
    expect(result.invoices.created).toBe(2)
    expect(result.refused).toEqual([{ reference: 'DUR-0003', reason: expect.stringContaining('TVA de AT à 20') }])
    expect(calls.filter((c) => new URL(c.url).pathname === '/v1/tax_rates/txr_fr20')).toHaveLength(1)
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

  it('answers in French when Stripe is not connected or the key cannot read invoices', async () => {
    await prisma.integration.updateMany({ where: { companyId: books.companyId }, data: { status: 'disconnected' } })
    await expect(importer.importStripeInvoices(books.companyId)).rejects.toThrow(/Stripe n'est pas connecté/)
    await prisma.integration.updateMany({ where: { companyId: books.companyId }, data: { status: 'active' } })
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: { message: 'The provided key does not have the required permissions' } }, 403)))
    await expect(importer.importStripeInvoices(books.companyId)).rejects.toThrow(/lire les factures/)
  })
})
