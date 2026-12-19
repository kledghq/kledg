/**
 * The états récapitulatifs and the checks of the trade with other member
 * states against PostgreSQL (eu-statements.service.ts; session mocked,
 * skipped without the server): a SAS selling goods and services at 0 % to
 * customers of Germany and Belgium, buying from a German supplier without
 * self-assessment and paying German VAT on a hotel. Fictitious data.
 * Sources: CGI art. 289 B, 289 D, 1788 A; CGI ann. III art. 96 K and 96 N.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('eu_statements')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

type Prisma = typeof import('@/lib/prisma').prisma
type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>

const OWNER = { id: 'u-eu-owner', email: 'owner@eu.test', name: 'Gérante', role: 'user' }
const OUTSIDER = { id: 'u-eu-outsider', email: 'other@eu.test', name: 'Autre', role: 'user' }
const BIG = 300_000_000_000 // 3 000 000 000,00 €, above 2^31 cents

describe.skipIf(!available)('trade with other member states (PostgreSQL)', () => {
  let prisma: Prisma
  let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
  let eu: typeof import('../eu-statements.service')
  let route: Record<'GET', Handler>
  let books: Books
  let other: Books

  /** An invoice with a validated (or draft) entry of its own, as posting leaves it. */
  async function invoice(input: { direction: 'SALE' | 'PURCHASE'; tiersId: string; number: string; issueDate: string; deliveryDate?: string; nature: 'GOODS' | 'SERVICES'; baseCents: number; vatCents?: number; status?: 'validated' | 'draft' | null }) {
    const amount = (input.baseCents / 100).toFixed(2)
    const vat = ((input.vatCents ?? 0) / 100).toFixed(2)
    const total = ((input.baseCents + (input.vatCents ?? 0)) / 100).toFixed(2)
    const entryId =
      input.status === null
        ? null
        : (
            await svc.createEntry({
              companyId: books.companyId,
              journalId: books.journals[input.direction === 'SALE' ? 'VE' : 'AC'],
              date: input.issueDate,
              description: input.number,
              status: input.status ?? 'validated',
              lines:
                input.direction === 'SALE'
                  ? [
                      { accountId: books.accounts['411000'], debit: total, credit: '0.00' },
                      { accountId: books.accounts[input.nature === 'GOODS' ? '707000' : '706000'], debit: '0.00', credit: amount },
                    ]
                  : [
                      { accountId: books.accounts['6064'], debit: total, credit: '0.00' },
                      { accountId: books.accounts['401000'], debit: '0.00', credit: total },
                    ],
            })
          ).id
    return prisma.invoice.create({
      data: {
        companyId: books.companyId,
        direction: input.direction,
        tiersId: input.tiersId,
        number: input.number,
        issueDate: new Date(`${input.issueDate}T00:00:00Z`),
        dueDate: new Date(`${input.issueDate}T00:00:00Z`),
        deliveryDate: input.deliveryDate ? new Date(`${input.deliveryDate}T00:00:00Z`) : null,
        totalExclTax: amount,
        totalVat: vat,
        totalInclTax: total,
        entryId,
        lines: { create: [{ position: 1, label: input.number, quantity: '1', unitPrice: amount, totalExclTax: amount, vatRateBp: input.vatCents ? 1900 : 0, nature: input.nature }] },
      },
    })
  }

  beforeAll(async () => {
    await prepareTestDatabase('eu_statements')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    eu = await import('../eu-statements.service')
    route = await import('@/app/api/companies/[id]/vat-returns/eu-statements/route')
    books = await seedBooks(prisma, svc, { siren: '950000300', slug: 'eu-statements' })
    other = await seedBooks(prisma, svc, { siren: '950000318', slug: 'eu-statements-other' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SAS', vatRegime: 'normal', vatNumber: 'FR32950000300' } })
    await seedMembership(prisma, OWNER.id, books.companyId, 'companyAdmin')
    await seedMembership(prisma, OUTSIDER.id, other.companyId, 'companyAdmin')

    const address = (country: string) => prisma.address.create({ data: { companyId: books.companyId, street: '1 Hauptstraße', postalCode: '10115', city: 'Berlin', country } })
    const tiers = async (kind: 'CUSTOMER' | 'SUPPLIER', name: string, aux: string, vatNumber: string | null, country: string) =>
      (await prisma.tiers.create({ data: { companyId: books.companyId, kind, name, auxiliaryAccountNumber: aux, vatNumber, addressId: (await address(country)).id } })).id
    const mueller = await tiers('CUSTOMER', 'Müller GmbH', 'C00101', 'DE123456789', 'DE')
    const janssens = await tiers('CUSTOMER', 'Janssens BV', 'C00102', 'BE0123456789', 'BE')
    const garcia = await tiers('CUSTOMER', 'García', 'C00103', null, 'ES')
    const software = await tiers('SUPPLIER', 'Software GmbH', 'F00101', 'DE987654321', 'DE')
    const hotel = await tiers('SUPPLIER', 'Hotel Adlon', 'F00102', 'DE111222333', 'DE')

    await invoice({ direction: 'SALE', tiersId: mueller, number: 'V-1', issueDate: '2026-03-05', deliveryDate: '2026-02-20', nature: 'GOODS', baseCents: BIG })
    await invoice({ direction: 'SALE', tiersId: janssens, number: 'V-2', issueDate: '2026-03-20', nature: 'SERVICES', baseCents: 250_000 })
    await invoice({ direction: 'SALE', tiersId: garcia, number: 'V-3', issueDate: '2026-03-21', nature: 'GOODS', baseCents: 10_000 })
    await invoice({ direction: 'SALE', tiersId: mueller, number: 'V-4', issueDate: '2026-03-25', nature: 'GOODS', baseCents: 5_000, status: 'draft' })
    await invoice({ direction: 'SALE', tiersId: books.customerId, number: 'V-5', issueDate: '2026-03-26', nature: 'GOODS', baseCents: 7_000 })
    await invoice({ direction: 'PURCHASE', tiersId: software, number: 'A-1', issueDate: '2026-03-10', nature: 'SERVICES', baseCents: 100_000 })
    await invoice({ direction: 'PURCHASE', tiersId: hotel, number: 'H-1', issueDate: '2026-03-12', nature: 'SERVICES', baseCents: 50_000, vatCents: 9_500 })
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('lists the statements of a month per customer and VAT number, with the invoices to check or still waiting', async () => {
    const view = await eu.loadEuStatements(books.companyId, { month: '2026-03' })
    expect(view.hasEuSales).toBe(true)
    expect(view.statements.map((s) => [s.statement, s.dueDate, s.totalCents])).toEqual([
      ['goods', '2026-04-13', BIG],
      ['services', '2026-04-13', 250_000],
    ])
    expect(view.statements[0].customers).toEqual([{ vatNumber: 'DE123456789', name: 'Müller GmbH', amountCents: BIG, invoices: ['V-1'] }])
    expect(view.issues).toEqual([expect.objectContaining({ number: 'V-3', reason: 'goods-without-vat-number' })])
    expect(view.waiting).toEqual([expect.objectContaining({ number: 'V-4', reason: 'draft' })])
    expect(view.fines).toMatchObject({ lateCents: 75_000, perOmissionCents: 1_500 })
    expect((await eu.loadEuStatements(books.companyId, { month: '2026-02' })).statements).toEqual([])
  })

  it('gives the calendar its months and the years whose purchases bear another member state VAT', async () => {
    expect(await eu.loadEuStatementMonths(books.companyId, '2026-01-01', '2026-12-31')).toEqual([
      { statement: 'goods', month: '2026-03', dueDate: '2026-04-13', customers: 1 },
      { statement: 'services', month: '2026-03', dueDate: '2026-04-13', customers: 1 },
    ])
    expect(await eu.loadForeignVatByYear(books.companyId, '2025-01-01')).toEqual([{ year: 2026, vatCents: 9_500 }])
  })

  it('gives the checks of a VAT period their facts', async () => {
    const facts = await eu.loadEuPeriodFacts(books.companyId, '2026-03-01', '2026-03-31')
    expect(facts.notSelfAssessed).toEqual([{ number: 'A-1', supplier: 'Software GmbH', day: '2026-03-10', baseCents: 100_000 }])
    expect(facts.foreignVat).toEqual([{ number: 'H-1', supplier: 'Hotel Adlon', vatCents: 9_500, country: null }])
    expect(facts.statements.map((s) => s.statement)).toEqual(['goods', 'services'])
    expect(facts.goodsTrade).toBe(true)
  })

  it('answers the route to a member, 404 to another company', async () => {
    const call = async (user: typeof OWNER) => {
      state.user = { ...user }
      return route.GET(new NextRequest(`http://localhost/api/companies/${books.companyId}/vat-returns/eu-statements?month=2026-03`), { params: Promise.resolve({ id: books.companyId }) })
    }
    const ok = await call(OWNER)
    expect(ok.status).toBe(200)
    expect((await ok.json()).statements).toHaveLength(2)
    expect((await call(OUTSIDER)).status).toBe(404)
  })

  it('lists the refund claim of the purchases flagged with another member state VAT, by state of refund (CGI art. 289 D)', async () => {
    const refund = await import('@/app/api/companies/[id]/vat-returns/eu-vat-refund/route')
    const call = async (user: typeof OWNER, query = '?year=2026') => {
      state.user = { ...user }
      return refund.GET(new NextRequest(`http://localhost/api/companies/${books.companyId}/vat-returns/eu-vat-refund${query}`), { params: Promise.resolve({ id: books.companyId }) })
    }
    // Not flagged yet: no claim to show, the check asks for the state
    expect((await (await call(OWNER)).json()).hasForeignVat).toBe(false)
    await prisma.invoice.updateMany({ where: { companyId: books.companyId, number: 'H-1' }, data: { vatCountry: 'DE' } })
    const view = await (await call(OWNER)).json()
    expect(view).toMatchObject({ hasForeignVat: true, year: 2026, account: { number: '4671' }, claim: { lastDay: '2027-09-30', vatCents: 9_500, countries: [{ country: 'DE', vatCents: 9_500, minimumReached: true }] } })
    expect((await eu.loadEuPeriodFacts(books.companyId, '2026-03-01', '2026-03-31')).foreignVat).toEqual([{ number: 'H-1', supplier: 'Hotel Adlon', vatCents: 9_500, country: 'DE' }])
    expect((await call(OWNER, '?year=abc')).status).toBe(400)
    expect((await call(OUTSIDER)).status).toBe(404)
    await prisma.invoice.updateMany({ where: { companyId: books.companyId, number: 'H-1' }, data: { vatCountry: null } })
  })

  it('keeps the register of goods moved with another member state without a sale (CGI art. 286 quater; CIBS art. L216-42)', async () => {
    const register = await import('@/app/api/companies/[id]/vat-returns/eu-goods-register/route')
    const one = await import('@/app/api/companies/[id]/vat-returns/eu-goods-register/[movementId]/route')
    const VIEWER = { id: 'u-eu-viewer', email: 'viewer@eu.test', name: 'Lecteur', role: 'user' }
    await seedMembership(prisma, VIEWER.id, books.companyId, 'viewer')
    const url = `http://localhost/api/companies/${books.companyId}/vat-returns/eu-goods-register`
    const params = (extra: Record<string, string> = {}) => ({ params: Promise.resolve({ id: books.companyId, ...extra }) })
    const post = async (user: typeof OWNER, body: unknown) => {
      state.user = { ...user }
      return register.POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), params())
    }
    const movement = { situation: 'callOffStockSent', memberState: 'DE', movedOn: '2026-03-15', description: 'Pièces détachées', quantity: '3 palettes', valueCents: BIG, counterparty: 'Müller GmbH, DE123456789' }

    const created = await post(OWNER, movement)
    expect(created.status).toBe(201)
    const view = await created.json()
    expect(view.entries).toEqual([expect.objectContaining({ situation: 'callOffStockSent', memberState: 'DE', movedOn: '2026-03-15', valueCents: BIG, closedOn: null, required: true })])
    expect(view.entries[0].sources.map((s: { label: string }) => s.label).join(' ')).toMatch(/286 quater/)
    expect(view.fines).toMatchObject({ notKeptCents: 75_000, perOmissionCents: 1_500 })
    // From 2027 the CIBS holds the rule (art. L216-42)
    const later = await (await post(OWNER, { ...movement, movedOn: '2027-02-01', valueCents: null })).json()
    expect(later.entries[0].sources.map((s: { label: string }) => s.label).join(' ')).toMatch(/L216-42/)

    expect((await post(OWNER, { ...movement, memberState: 'FR' })).status).toBe(400)
    expect((await post(OWNER, { ...movement, closedOn: '2026-03-01' })).status).toBe(400)
    expect((await post(VIEWER, movement)).status).toBe(403)
    expect((await post(OUTSIDER, movement)).status).toBe(404)

    // The check of the period counts the movements
    expect((await eu.loadEuPeriodFacts(books.companyId, '2026-03-01', '2026-03-31')).registerMovements).toBe(1)

    state.user = { ...VIEWER }
    const read = await register.GET(new NextRequest(url), params())
    expect((await read.json()).entries).toHaveLength(2)
    state.user = { ...OWNER }
    for (const entry of later.entries) {
      const removed = await one.DELETE(new NextRequest(`${url}/${entry.id}`, { method: 'DELETE' }), params({ movementId: entry.id }))
      expect(removed.status).toBe(200)
    }
    expect((await one.DELETE(new NextRequest(`${url}/missing`, { method: 'DELETE' }), params({ movementId: 'missing' }))).status).toBe(404)
    expect(await prisma.euGoodsMovement.count({ where: { companyId: books.companyId } })).toBe(0)
  })
})
