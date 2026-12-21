/**
 * The VAT instalments of the réel simplifié against PostgreSQL (session
 * mocked, roles from member rows; skipped without the server): a company at
 * the réel simplifié, calendar exercices.
 * - line 57 typed for 2026 through the route (entries:create only), with
 *   the credit of line 52 and a reduced December instalment: the 3514 of
 *   each, the deadline calendar (amount, no condition), the amount of the
 *   instalment deadline (line 03);
 * - the CA12 of 2025 recorded as filed keeps its line 57 (here 0 €): with
 *   nothing typed, no instalment in 2026 (CGI art. 287, 3: under 1 000 €);
 *   a typed amount wins;
 * - the VAT estimated for the year: line 04 of the December 3514 compares
 *   it with the July instalment booked on 44581 (suspension, notice point
 *   D);
 * - a year without instalments (2027) refused.
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('vat_instalments')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { VatInstalmentsView } from '../instalments.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let service: typeof import('../instalments.service')
let filing: typeof import('../record-vat-filing.service')
let forDeadline: typeof import('../vat-return-for-deadline.service')
let deadlines: typeof import('@/lib/deadlines/load-deadlines.service')
let engine: typeof import('@/lib/deadlines/engine')
let route: Record<'GET' | 'PUT', Handler>

const USERS = {
  owner: { id: 'u-inst-owner', email: 'owner@inst.test', name: 'Président', role: 'user' },
  viewer: { id: 'u-inst-viewer', email: 'viewer@inst.test', name: 'Associé', role: 'user' },
} as const

/** 15 June 2026: the CA12 of 2025 is filed, the July instalment is next. */
const NOW = new Date('2026-06-15T09:00:00Z')

let books: Books

function call(method: 'GET' | 'PUT', who: keyof typeof USERS, companyId: string, body?: unknown, query = '') {
  state.user = { ...USERS[who] }
  const url = `http://localhost/api/companies/${companyId}/vat-returns/instalments${query}`
  const request = body === undefined ? new NextRequest(url) : new NextRequest(url, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
  return route[method](request, { params: Promise.resolve({ id: companyId }) })
}

async function instalmentDeadlines(companyId: string) {
  const context = await deadlines.loadDeadlineContext(companyId)
  return engine.computeDeadlines({ ...context, from: '2026-01-01', to: '2026-12-31' }).filter((d) => d.ruleId === 'tva-acompte')
}

describe.skipIf(!available)('VAT instalments of the réel simplifié (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('vat_instalments')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    service = await import('../instalments.service')
    filing = await import('../record-vat-filing.service')
    forDeadline = await import('../vat-return-for-deadline.service')
    deadlines = await import('@/lib/deadlines/load-deadlines.service')
    engine = await import('@/lib/deadlines/engine')
    route = (await import('@/app/api/companies/[id]/vat-returns/instalments/route')) as unknown as typeof route
    books = await seedBooks(prisma, svc, { siren: '950000301', slug: 'inst-a' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SASU', vatRegime: 'simplified' } })
    await seedMembership(prisma, USERS.owner.id, books.companyId, 'companyAdmin')
    await seedMembership(prisma, USERS.viewer.id, books.companyId, 'viewer')
  }, 120_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('keeps the instalments under their written condition while line 57 is unknown', async () => {
    const view = await service.loadVatInstalments(books.companyId, 2026)
    expect(view).toMatchObject({ provided: true, previousVatEuros: null, notices: [], filedPreviousVatEuros: null })
    const due = await instalmentDeadlines(books.companyId)
    expect(due.map((d) => d.id)).toEqual(['tva-acompte:2026-07', 'tva-acompte:2026-12'])
    expect(due[0].condition).toMatch(/inférieure à 1.000/)
  })

  it('saves line 57, the credit of line 52 and a reduction for entries:create only, and the calendar follows', async () => {
    const body = { year: 2026, previousVatCents: 500_000, creditCents: 300_000, decemberCents: 150_000 }
    expect((await call('PUT', 'viewer', books.companyId, body)).status).toBe(403)
    const response = await call('PUT', 'owner', books.companyId, body)
    expect(response.status).toBe(200)
    const saved = (await response.json()) as VatInstalmentsView
    expect(saved).toMatchObject({ year: 2026, previousVatEuros: 5_000, source: 'entered', exempt: false, creditEuros: 3_000 })
    expect(saved.notices.map((n) => [n.month, n.line01, n.line02, n.line03])).toEqual([
      [7, 2_750, 3_000, 0],
      [12, 1_500, 250, 1_250],
    ])
    expect(saved.warnings).toHaveLength(1)
    // Read back by a viewer
    const read = await call('GET', 'viewer', books.companyId, undefined, '?year=2026')
    expect(read.status).toBe(200)
    expect(((await read.json()) as VatInstalmentsView).entered).toEqual({ previousVatCents: 500_000, creditCents: 300_000, julyCents: null, decemberCents: 150_000, estimatedYearVatCents: null })

    const due = await instalmentDeadlines(books.companyId)
    expect(due.map((d) => d.id)).toEqual(['tva-acompte:2026-07', 'tva-acompte:2026-12'])
    expect(due[0].condition).toBeUndefined()
    expect(due[1].note).toContain('Acompte réduit à 1 500 € au lieu de 2 000 €')
    // The amount of the deadline: line 03 of the 3514
    expect(await forDeadline.vatReturnForDeadline(books.companyId, { id: 'tva-acompte:2026-07', ruleId: 'tva-acompte' }, NOW)).toMatchObject({ amountCents: 0 })
    expect(await forDeadline.vatReturnForDeadline(books.companyId, { id: 'tva-acompte:2026-12', ruleId: 'tva-acompte' }, NOW)).toMatchObject({ amountCents: 125_000 })
  })

  it('fills line 04 of the 3514 from the estimate of the year and the instalment booked on 44581 before the notice', async () => {
    const account = await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code: '445810', label: 'Acomptes - régime simplifié d’imposition' } })
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    await svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.BQ,
      date: '2026-07-20',
      description: 'Acompte de TVA de juillet',
      status: 'validated',
      lines: [
        { accountId: account.id, debit: '2000.00', credit: '0' },
        { accountId: books.accounts['512000'], debit: '0', credit: '2000.00' },
      ],
    })
    const response = await call('PUT', 'owner', books.companyId, { year: 2026, previousVatCents: 500_000, decemberCents: 150_000, estimatedYearVatCents: 350_000 })
    expect(response.status).toBe(200)
    const saved = (await response.json()) as VatInstalmentsView
    expect(saved.entered.estimatedYearVatCents).toBe(350_000)
    // July: nothing paid before it; December: the 2 000 € booked in July, 1 500 € left, which the reduced instalment settles
    expect(saved.notices.map((n) => [n.month, n.suspension])).toEqual([
      [7, { estimatedYearVatEuros: 3_500, instalmentsPaidEuros: 0, paidFrom: 'books', remainingVatEuros: 3_500, line04: false }],
      [12, { estimatedYearVatEuros: 3_500, instalmentsPaidEuros: 2_000, paidFrom: 'books', remainingVatEuros: 1_500, line04: true }],
    ])
    expect(await service.instalmentsPaidBefore(books.companyId, 2026)).toEqual({ 7: 0, 12: 200_000 })
    expect((await service.loadVatInstalmentFacts(books.companyId))[2026]).toMatchObject({ estimatedYearVatCents: 350_000 })
    // Back to the amounts of the test before
    expect((await call('PUT', 'owner', books.companyId, { year: 2026, previousVatCents: 500_000, creditCents: 300_000, decemberCents: 150_000 })).status).toBe(200)
  })

  it('keeps line 57 with the CA12 recorded as filed: nothing typed, the filed one decides (0 €: no instalment)', async () => {
    await filing.recordVatFiling(books.companyId, { period: '2025', filedOn: '2026-05-04', amountDueCents: 0, creditCents: 0 }, { userId: USERS.owner.id, now: NOW })
    const row = await prisma.vatReturnFiling.findUniqueOrThrow({ where: { companyId_periodKey: { companyId: books.companyId, periodKey: '2025' } } })
    expect(row.instalmentBase?.toFixed(2)).toBe('0.00')
    // The typed amount still wins
    expect((await service.loadVatInstalmentFacts(books.companyId))[2026]).toMatchObject({ previousVatCents: 500_000, source: 'entered' })
    // Cleared: the line 57 of the filed CA12
    const cleared = await call('PUT', 'owner', books.companyId, { year: 2026 })
    expect(cleared.status).toBe(200)
    expect(await prisma.vatInstalmentBasis.count({ where: { companyId: books.companyId } })).toBe(0)
    expect(((await cleared.json()) as VatInstalmentsView)).toMatchObject({ previousVatEuros: 0, source: 'filed', exempt: true, notices: [], filedPreviousVatEuros: 0 })
    expect(await instalmentDeadlines(books.companyId)).toEqual([])
  })

  it('refuses a year without instalments and a negative amount', async () => {
    expect((await call('PUT', 'owner', books.companyId, { year: 2027, previousVatCents: 500_000 })).status).toBe(400)
    expect((await call('PUT', 'owner', books.companyId, { year: 2026, creditCents: -1 })).status).toBe(400)
  })
})
