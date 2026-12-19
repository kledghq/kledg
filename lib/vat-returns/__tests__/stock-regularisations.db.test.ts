/**
 * Regularisations on stock and services against PostgreSQL (session
 * mocked, roles from member rows; skipped without the server): the routes
 * record and delete an event for entries:create, the draft entry books the
 * VAT to pay back (658 / 44566) or to deduct (44566 / 758, reference
 * REGUL-STOCK-), and once validated the return reads it on line 15 or 21
 * and stops warning. Fictitious data. Sources: CGI ann. II art. 207, IV, 2
 * and VI; notice 3310-NOT-CA3-SD.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('vat_stock_regul')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { StockRegularisationsView } from '../stock-regularisations.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let load: typeof import('../load-vat-return.service')
let regul: typeof import('../stock-regularisations.service')
let collection: Record<'GET' | 'POST', Handler>
let one: Record<'DELETE', Handler>
let entryRoute: Record<'POST', Handler>
let books: Books

const USERS = {
  owner: { id: 'u-sr-owner', email: 'owner@sr.test', name: 'Gérante', role: 'user' },
  viewer: { id: 'u-sr-viewer', email: 'viewer@sr.test', name: 'Associé', role: 'user' },
} as const

const NOW = new Date('2026-10-05T09:00:00Z')

function call(handler: Handler, who: keyof typeof USERS, url: string, params: Record<string, string>, init?: { method: string; body?: unknown }) {
  state.user = { ...USERS[who] }
  return handler(new NextRequest(`http://localhost${url}`, { method: init?.method ?? 'GET', body: init?.body === undefined ? undefined : JSON.stringify(init.body), headers: { 'content-type': 'application/json' } }), { params: Promise.resolve(params) })
}

describe.skipIf(!available)('VAT regularisations on stock and services (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('vat_stock_regul')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    load = await import('../load-vat-return.service')
    regul = await import('../stock-regularisations.service')
    collection = (await import('@/app/api/companies/[id]/vat-returns/stock-regularisations/route')) as unknown as typeof collection
    one = (await import('@/app/api/companies/[id]/vat-returns/stock-regularisations/[eventId]/route')) as unknown as typeof one
    entryRoute = (await import('@/app/api/companies/[id]/vat-returns/stock-regularisations/[eventId]/entry/route')) as unknown as typeof entryRoute
    books = await seedBooks(prisma, svc, { siren: '950000301', slug: 'stock-regul' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SAS', vatRegime: 'normal', deadlineSettings: { vatFilingDay: 21, vatCa3Frequency: 'monthly' } } })
    await seedMembership(prisma, USERS.owner.id, books.companyId, 'companyAdmin')
    await seedMembership(prisma, USERS.viewer.id, books.companyId, 'viewer')
    // September: 1 000,00 of goods bought, 200,00 of VAT deducted
    await svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.AC,
      date: '2026-09-02',
      description: 'Achat marchandises',
      status: 'validated',
      lines: [
        { accountId: books.accounts['6064'], debit: '1000.00', credit: '0.00' },
        { accountId: books.accounts['445660'], debit: '200.00', credit: '0.00' },
        { accountId: books.accounts['401000'], debit: '0.00', credit: '1200.00' },
      ],
    })
  }, 120_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  const base = () => `/api/companies/${books.companyId}/vat-returns/stock-regularisations`
  let stolen: string
  let taxable: string

  it('records events for entries:create only, with the VAT @kledg/law has them pay back or deduct', async () => {
    const body = { eventOn: '2026-09-12', kind: 'disappearance', cause: 'theft', vatCents: 20_000, description: 'Marchandises volées' }
    expect((await call(collection.POST, 'viewer', base(), { id: books.companyId }, { method: 'POST', body })).status).toBe(403)
    const created = await call(collection.POST, 'owner', base(), { id: books.companyId }, { method: 'POST', body })
    expect(created.status).toBe(201)
    const proven = await call(collection.POST, 'owner', base(), { id: books.companyId }, { method: 'POST', body: { ...body, proven: true } })
    expect(proven.status).toBe(400)
    await call(collection.POST, 'owner', base(), { id: books.companyId }, { method: 'POST', body: { eventOn: '2026-09-20', kind: 'taxableUse', vatCents: 5_000, description: 'Stock affecté aux ventes taxées' } })
    const view = (await (await call(collection.GET, 'viewer', base(), { id: books.companyId })).json()) as StockRegularisationsView
    expect(view.events.map((e) => [e.kind, e.repaymentCents, e.additionalDeductionCents, e.ca3Line, e.deadline])).toEqual([
      ['taxableUse', 0, 5_000, '21', null],
      ['disappearance', 20_000, 0, '15', '2026-10-24'],
    ])
    taxable = view.events[0].id
    stolen = view.events[1].id
  })

  it('warns on the return while the regularisations are not booked', async () => {
    const { view } = await load.buildVatReturn(books.companyId, '2026-09', NOW)
    expect(view.computation?.stockRegularisations).toHaveLength(2)
    expect(view.checks.find((c) => c.id === 'stock-regularisation')?.items).toHaveLength(2)
    expect(view.computation?.lines.find((l) => l.code === '15')?.amount).toBe(0)
  })

  it('prepares the draft entries, idempotent, and the validated ones enter lines 15 and 21', async () => {
    const response = await call(entryRoute.POST, 'owner', `${base()}/${stolen}/entry`, { id: books.companyId, eventId: stolen }, { method: 'POST' })
    expect(response.status).toBe(200)
    const first = await response.json()
    expect(first).toMatchObject({ status: 'created', reference: `REGUL-STOCK-${stolen}` })
    expect(first.lines.map((l: { code: string; debitCents: number; creditCents: number }) => [l.code.slice(0, 3), l.debitCents, l.creditCents])).toEqual([
      ['658', 20_000, 0],
      ['445', 0, 20_000],
    ])
    expect((await regul.prepareStockRegularisationEntry(books.companyId, stolen)).status).toBe('unchanged')
    const deduction = await regul.prepareStockRegularisationEntry(books.companyId, taxable)
    expect(deduction.lines.map((l) => [l.code.slice(0, 3), l.debitCents, l.creditCents])).toEqual([
      ['445', 5_000, 0],
      ['758', 0, 5_000],
    ])
    expect((await svc.validateEntries(books.companyId, [first.entryId, deduction.entryId as string])).errors).toEqual([])
    const { view } = await load.buildVatReturn(books.companyId, '2026-09', NOW)
    expect(view.computation?.lines.find((l) => l.code === '15')?.amount).toBe(200)
    expect(view.computation?.lines.find((l) => l.code === '21')?.amount).toBe(50)
    expect(view.checks.find((c) => c.id === 'stock-regularisation')).toBeUndefined()
  })

  it('refuses to delete an event whose entry is validated', async () => {
    expect((await call(one.DELETE, 'owner', `${base()}/${stolen}`, { id: books.companyId, eventId: stolen }, { method: 'DELETE' })).status).toBe(409)
  })
})
