/**
 * Stripe payments without invoice booked with the tax Stripe computed (#190
 * part 2), against PostgreSQL, Stripe's API mocked (no network): the charge
 * gives its payment intent, whose Checkout Session gives the tax by rate;
 * French VAT to 44571, another member state's to 44579 (opened when
 * missing) and on the OSS return; a payment without session left to the
 * rules; a session Kledg does not take reported; Stripe read once per
 * payment; a key without the Checkout Sessions right stops the run; a
 * refund takes back its payment's tax, another refund stays with the rules;
 * in payout mode, each payment a line sums is read and the taxed ones are
 * booked with their tax in the line's entry, the rest through the rule.
 * Fictitious data.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('stripe_tax_payments')
  process.env.ENCRYPTION_KEY ??= 'a'.repeat(64)
})

vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from './helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let importer: typeof import('../import-stripe-invoices.service')
let taxPayments: typeof import('../stripe-tax-payments.service')
let oss: typeof import('@/lib/vat-returns/oss-return.service')

const KEY = 'rk_test_0123456789abcdef'

const taxRate = (percentage: number, country: string) => ({ id: `txr_${country}${percentage}`, object: 'tax_rate', percentage, country, tax_type: 'vat', inclusive: false })
const checkout = (id: string, country: string, base: number, vat: number, percentage: number) => ({
  id,
  object: 'checkout.session',
  mode: 'payment',
  payment_status: 'paid',
  currency: 'eur',
  amount_total: base + vat,
  invoice: null,
  payment_link: 'plink_1',
  automatic_tax: { enabled: true, status: 'complete' },
  customer_details: { address: { country } },
  total_details: { amount_tax: vat, amount_discount: 0, breakdown: { taxes: [{ amount: vat, taxable_amount: base, taxability_reason: 'standard_rated', rate: taxRate(percentage, country) }] } },
})

/** Checkout Session of each payment intent; a payment intent missing here was paid without Checkout. */
const SESSIONS: Record<string, unknown> = {
  pi_fr: checkout('cs_fr', 'FR', 10000, 2000, 20),
  pi_de: checkout('cs_de', 'DE', 10000, 1900, 19),
  pi_gb: checkout('cs_gb', 'GB', 10000, 2000, 20),
}

const calls: string[] = []
let checkoutForbidden = false

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function stripeMock(url: string): Response {
  calls.push(url)
  const parsed = new URL(url)
  const refund = /^\/v1\/refunds\/re_(\w+)$/.exec(parsed.pathname)
  if (refund) return json({ id: `re_${refund[1]}`, object: 'refund', amount: 0, currency: 'eur', status: 'succeeded', charge: `ch_${refund[1]}` })
  const charge = /^\/v1\/charges\/(ch_\w+)$/.exec(parsed.pathname)
  if (charge) return json({ id: charge[1], object: 'charge', status: 'succeeded', paid: true, payment_intent: `pi_${charge[1].slice(3)}` })
  if (parsed.pathname === '/v1/checkout/sessions') {
    if (checkoutForbidden) return json({ error: { type: 'invalid_request_error', message: 'The provided key does not have the required permissions (rak_checkout_session_read).' } }, 403)
    expect(parsed.searchParams.getAll('expand[]')).toEqual(['data.total_details.breakdown'])
    const session = SESSIONS[parsed.searchParams.get('payment_intent') ?? '']
    return json({ object: 'list', data: session ? [session] : [], has_more: false })
  }
  return json({ error: { message: 'not found' } }, 404)
}

describe.skipIf(!available)('Stripe payments booked with the tax Stripe computed (PostgreSQL, mocked Stripe API)', () => {
  let books: Books
  let stripeAccountId: string

  beforeAll(async () => {
    await prepareTestDatabase('stripe_tax_payments')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    importer = await import('../import-stripe-invoices.service')
    taxPayments = await import('../stripe-tax-payments.service')
    oss = await import('@/lib/vat-returns/oss-return.service')
  })

  beforeEach(async () => {
    process.env.RATE_LIMIT_DISABLED = 'true'
    calls.length = 0
    checkoutForbidden = false
    vi.stubGlobal('fetch', vi.fn(async (url: string) => stripeMock(url)))
    await prepareTestDatabase('stripe_tax_payments')
    books = await seedBooks(prisma, svc, { siren: '900000401', slug: 'stripe-tax' })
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

  const payment = (id: string, amount: string) =>
    prisma.bankTransaction.create({
      data: { bankAccountId: stripeAccountId, externalTransactionId: `txn_${id}`, amount, date: new Date('2026-02-10T00:00:00Z'), side: 'credit', reference: id, operationType: 'stripe.charge', label: 'Paiement' },
    })

  const linesOf = async (transactionId: string) => {
    const transaction = await prisma.bankTransaction.findUniqueOrThrow({ where: { id: transactionId } })
    if (!transaction.reconciledWith) return null
    const entry = await prisma.accountingEntry.findUniqueOrThrow({ where: { id: transaction.reconciledWith }, include: { lines: { include: { account: true }, orderBy: { id: 'asc' } } } })
    return { entry, lines: entry.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString()]) }
  }

  it('books each Checkout payment with its tax, reads Stripe once, and leaves the others to the rules', async () => {
    const fr = await payment('ch_fr', '120')
    const de = await payment('ch_de', '119')
    const gb = await payment('ch_gb', '120')
    const plain = await payment('ch_plain', '50')

    const stripe = await importer.stripeClientFor(books.companyId)
    const result = await taxPayments.bookStripeTaxPayments(books.companyId, stripe)
    expect(result).toMatchObject({ read: 4, booked: 2, failed: [], refused: [{ chargeId: 'ch_gb', reason: expect.stringContaining('hors de l’Union') }] })
    expect(result.stopped).toBeUndefined()

    // French VAT at 20 % on 44571, the sale on 706
    expect((await linesOf(fr.id))!.lines).toEqual([
      ['517100', '120', '0'],
      ['706000', '0', '100'],
      ['445710', '0', '20'],
    ])
    // German VAT on 44579, opened in the fiscal year
    const booked = (await linesOf(de.id))!
    expect(booked.lines).toEqual([
      ['517100', '119', '0'],
      ['706000', '0', '100'],
      ['44579', '0', '19'],
    ])
    expect(booked.entry.status).toBe('draft')
    expect(booked.entry.lines[2].description).toContain('TVA DE 19')

    // Left to the rules: no session, a tax Kledg does not take; what was read stays on the line
    expect(await linesOf(plain.id)).toBeNull()
    expect(await linesOf(gb.id)).toBeNull()
    expect((await prisma.bankTransaction.findUniqueOrThrow({ where: { id: plain.id } })).stripeTax).toEqual({ kind: 'none', session: null })

    // Idempotent, and Stripe is not asked again
    calls.length = 0
    const again = await taxPayments.bookStripeTaxPayments(books.companyId, stripe)
    expect(again).toMatchObject({ read: 0, booked: 0 })
    expect(calls).toEqual([])

    // The OSS return of the first quarter counts the German payment once validated
    expect(await oss.loadOssReturn(books.companyId, { quarter: '2026-T1' })).toMatchObject({ payments: 0, waiting: [{ number: 'ch_de', country: 'DE', reason: 'draft' }], hasOssSales: true })
    await svc.validateEntries(books.companyId, [booked.entry.id])
    expect(await oss.loadOssReturn(books.companyId, { quarter: '2026-T1' })).toMatchObject({
      payments: 1,
      invoices: 0,
      rows: [{ country: 'DE', rateBp: 1900, nature: 'SERVICES', baseCents: 10_000, vatCents: 1_900 }],
      totalVatCents: 1_900,
      ledgerVatCents: 1_900,
      waiting: [],
    })
  })

  it('takes back the payment’s tax on its refund, and leaves the refund of another payment to the rules', async () => {
    const de = await payment('ch_de', '119')
    await payment('ch_plain', '50')
    const refund = (id: string, amount: string) =>
      prisma.bankTransaction.create({
        data: { bankAccountId: stripeAccountId, externalTransactionId: `txn_${id}`, amount, date: new Date('2026-04-15T00:00:00Z'), side: 'debit', reference: id, operationType: 'stripe.refund', label: 'Remboursement' },
      })
    const full = await refund('re_de', '119')
    const other = await refund('re_plain', '50')

    const stripe = await importer.stripeClientFor(books.companyId)
    const result = await taxPayments.bookStripeTaxPayments(books.companyId, stripe)
    expect(result).toMatchObject({ booked: 1, refunds: 1, failed: [] })
    expect((await linesOf(full.id))!.lines).toEqual([
      ['517100', '0', '119'],
      ['706000', '100', '0'],
      ['44579', '19', '0'],
    ])
    expect(await linesOf(other.id)).toBeNull()
    expect((await prisma.bankTransaction.findUniqueOrThrow({ where: { id: other.id } })).stripeTax).toEqual({ kind: 'none', session: null })

    // The refund of a Q1 payment is a correction of Q1 in the Q2 return, dated by the payment's own line
    await svc.validateEntries(books.companyId, [(await linesOf(de.id))!.entry.id, (await linesOf(full.id))!.entry.id])
    expect(await oss.loadOssReturn(books.companyId, { quarter: '2026-T2' })).toMatchObject({
      rows: [],
      corrections: [{ country: 'DE', period: '2026-T1', baseCents: -10_000, vatCents: -1_900 }],
      countries: [{ country: 'DE', vatCents: 0, correctionVatCents: -1_900, balanceVatCents: -1_900 }],
      ledgerVatCents: -1_900,
    })
  })

  it('books the taxed payments of a payout line with their tax, the rest through the rule, and their refund', async () => {
    const payments = await import('../stripe-payments.service')
    await prisma.transactionRule.create({
      data: {
        companyId: books.companyId,
        name: 'Paiements reçus sur Stripe',
        conditions: { create: [{ conditionType: 'operationType', operator: 'regex', value: '^stripe\\.(charge|payment)$' }] },
        entryLines: { create: [{ accountCode: '706000', lineType: 'credit', amountType: 'full', order: 0, vatType: 'collectible', vatRateSource: 'fixed', vatRate: 20, vatAccountCode: '445710' }] },
      },
    })
    const payoutLine = (id: string, side: 'credit' | 'debit', amount: string, date: string, items: Array<[string, number]>) =>
      prisma.bankTransaction.create({
        data: {
          bankAccountId: stripeAccountId,
          externalTransactionId: `txn_${id}`,
          amount,
          date: new Date(`${date}T00:00:00Z`),
          side,
          reference: id,
          operationType: side === 'credit' ? 'stripe.charge' : 'stripe.refund',
          label: `Virement ${id}`,
          providerData: { payout: id, month: date.slice(0, 7), currency: 'eur', transactions: items.map(([source, amount], i) => ({ id: `txn_${id}_${i}`, amount, day: date, source })) },
        },
      })
    const charges = await payoutLine('po_1', 'credit', '169', '2026-03-31', [['ch_de', 11900], ['ch_plain', 5000]])
    const refunds = await payoutLine('po_2', 'debit', '119', '2026-04-30', [['re_de', 11900]])

    const stripe = await importer.stripeClientFor(books.companyId)
    expect(await taxPayments.bookStripeTaxPayments(books.companyId, stripe)).toMatchObject({ read: 3, booked: 0, failed: [] })
    expect((await prisma.bankTransaction.findUniqueOrThrow({ where: { id: charges.id } })).stripeTax).toMatchObject({
      kind: 'payout',
      complete: true,
      oss: true,
      items: { ch_de: { kind: 'ok', country: 'DE' }, ch_plain: { kind: 'none' } },
    })
    expect(await payments.bookStripeInvoicePayments(books.companyId)).toEqual({ booked: 2, alreadyBooked: [], failed: [] })
    expect((await linesOf(charges.id))!.lines).toEqual([
      ['517100', '169', '0'],
      ['706000', '0', '100'],
      ['44579', '0', '19'],
      ['706000', '0', '41.67'],
      ['445710', '0', '8.33'],
    ])
    expect((await linesOf(refunds.id))!.lines).toEqual([
      ['517100', '0', '119'],
      ['706000', '100', '0'],
      ['44579', '19', '0'],
    ])

    await svc.validateEntries(books.companyId, [(await linesOf(charges.id))!.entry.id, (await linesOf(refunds.id))!.entry.id])
    expect(await oss.loadOssReturn(books.companyId, { quarter: '2026-T1' })).toMatchObject({
      rows: [{ country: 'DE', rateBp: 1900, baseCents: 10_000, vatCents: 1_900 }],
      payments: 1,
      ledgerVatCents: 1_900,
    })
    // The refund of a Q1 payment is a correction of Q1 in the Q2 return, never negative Q2 sales
    expect(await oss.loadOssReturn(books.companyId, { quarter: '2026-T2' })).toMatchObject({
      rows: [],
      corrections: [{ country: 'DE', period: '2026-T1', baseCents: -10_000, vatCents: -1_900 }],
      amountDueCents: 0,
      refundedCents: 1_900,
      ledgerVatCents: -1_900,
    })
  })

  it('leaves a payout line to the rules when the key cannot read the Checkout Sessions', async () => {
    checkoutForbidden = true
    const line = await prisma.bankTransaction.create({
      data: {
        bankAccountId: stripeAccountId,
        externalTransactionId: 'txn_po_3',
        amount: '119',
        date: new Date('2026-03-31T00:00:00Z'),
        side: 'credit',
        reference: 'po_3',
        operationType: 'stripe.charge',
        label: 'Virement po_3',
        providerData: { payout: 'po_3', month: '2026-03', currency: 'eur', transactions: [{ id: 'txn_a', amount: 11900, day: '2026-03-02', source: 'ch_de' }] },
      },
    })
    const result = await taxPayments.bookStripeTaxPayments(books.companyId, await importer.stripeClientFor(books.companyId))
    expect(result.stopped).toContain('Checkout')
    expect((await prisma.bankTransaction.findUniqueOrThrow({ where: { id: line.id } })).stripeTax).toBeNull()
    const payments = await import('../stripe-payments.service')
    expect((await payments.bookStripeInvoicePayments(books.companyId)).booked).toBe(0)
    expect(await linesOf(line.id)).toBeNull()
  })

  it('stops with a French message when the key cannot read the Checkout Sessions, reading nothing', async () => {
    const fr = await payment('ch_fr', '120')
    checkoutForbidden = true
    const result = await taxPayments.bookStripeTaxPayments(books.companyId, await importer.stripeClientFor(books.companyId))
    expect(result).toMatchObject({ read: 0, booked: 0, stopped: expect.stringContaining('sessions Checkout') })
    expect((await prisma.bankTransaction.findUniqueOrThrow({ where: { id: fr.id } })).stripeTax).toBeNull()
  })
})
