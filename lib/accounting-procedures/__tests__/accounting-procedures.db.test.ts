/**
 * The description of the accounting procedures against PostgreSQL (session
 * mocked, roles from member rows; skipped without the server). A SASU with
 * a closed 2025 and an open 2026 (seedBooks), monthly automatic closing,
 * a manual bank connection and validated entries:
 * - GET /api/accounting-procedures (reports:export) answers the document
 *   from the company's settings and books, with the retention schedule;
 * - GET /api/accounting-procedures/export writes it as PDF or Markdown;
 * - a viewer (reports:read only) gets 403, another company's member 404.
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('accounting_procedures')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { RetentionSchedule } from '../retention'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: { view: Record<'GET', Handler>; exported: Record<'GET', Handler> }

const USERS = {
  admin: { id: 'u-proc-admin', email: 'admin@proc.test', name: 'Camille Martin', role: 'user' },
  accountant: { id: 'u-proc-acc', email: 'acc@proc.test', name: 'Cabinet Durand', role: 'user' },
  viewer: { id: 'u-proc-viewer', email: 'viewer@proc.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-proc-out', email: 'out@proc.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

let books: Books
let other: Books

function call(who: Who, handler: Handler, path: string) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(new NextRequest(`http://localhost${path}`, { method: 'GET' }), { params: Promise.resolve({}) })
}

describe.skipIf(!available)('accounting procedures (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('accounting_procedures')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      view: (await import('@/app/api/accounting-procedures/route')) as unknown as typeof routes.view,
      exported: (await import('@/app/api/accounting-procedures/export/route')) as unknown as typeof routes.exported,
    }
    books = await seedBooks(prisma, svc, { siren: '930000120', slug: 'proc-sasu' })
    other = await seedBooks(prisma, svc, { siren: '930000104', slug: 'proc-other' })
    await prisma.company.update({
      where: { id: books.companyId },
      data: { name: 'Atelier Martin', legalType: 'SASU', deadlineSettings: { periodAutoLock: 'monthly', periodAutoLockDelayDays: 20 } },
    })
    await seedMembership(prisma, USERS.admin.id, books.companyId, 'companyAdmin')
    await seedMembership(prisma, USERS.accountant.id, books.companyId, 'accountant')
    await seedMembership(prisma, USERS.viewer.id, books.companyId, 'viewer')
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')
    await prisma.user.update({ where: { id: USERS.admin.id }, data: { name: USERS.admin.name } })
    await books.payment('supplier', '2026-03-10', '120.00')
    await books.payment('customer', '2026-03-12', '600.00')
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('writes the description from the settings and books of the company (C. com. R123-172)', async () => {
    const response = await call('accountant', routes.view.GET, `/api/accounting-procedures?companyId=${books.companyId}`)
    expect(response.status).toBe(200)
    const body = (await response.json()) as { required: boolean; retention: RetentionSchedule; title: string; markdown: string }
    expect(body.required).toBe(true)
    expect(body.title).toBe('Description des procédures et de l’organisation comptables')
    expect(body.retention.years.map((y) => [y.year, y.books?.years])).toEqual([
      [2025, 10],
      [2026, 10],
    ])
    expect(body.markdown).toContain('Camille Martin')
    expect(body.markdown).toContain('Kledg clôture chaque mois 20 jours après sa fin')
    expect(body.markdown).toContain('relevés importés (1 compte)')
    expect(body.markdown).toMatch(/\| BQ \| Banque \| 2 \|/)
    expect(body.markdown).toContain('930000120FECAAAAMMJJ')
    expect(body.markdown).not.toContain('proc-other')
  })

  it('exports it as PDF and Markdown', async () => {
    const pdf = await call('admin', routes.exported.GET, `/api/accounting-procedures/export?companyId=${books.companyId}`)
    expect(pdf.status).toBe(200)
    expect(pdf.headers.get('content-type')).toBe('application/pdf')
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-')
    const md = await call('admin', routes.exported.GET, `/api/accounting-procedures/export?companyId=${books.companyId}&format=md`)
    expect(md.status).toBe(200)
    expect(md.headers.get('content-disposition')).toContain('Procedures_comptables_Atelier_Martin_')
    expect(await md.text()).toContain('# Description des procédures')
  })

  it('refuses a viewer, another company and an anonymous caller', async () => {
    expect((await call('viewer', routes.view.GET, `/api/accounting-procedures?companyId=${books.companyId}`)).status).toBe(403)
    expect((await call('outsider', routes.exported.GET, `/api/accounting-procedures/export?companyId=${books.companyId}`)).status).toBe(404)
    expect((await call('anonymous', routes.view.GET, `/api/accounting-procedures?companyId=${books.companyId}`)).status).toBe(401)
    expect((await call('admin', routes.exported.GET, `/api/accounting-procedures/export?companyId=${books.companyId}&format=docx`)).status).toBe(400)
  })
})
