/**
 * The obligation of vigilance against PostgreSQL (session mocked, roles
 * from member rows; skipped without the server). On 14 December 2026
 * (clock faked):
 * - Papeterie Durand (F00001) billed 7 000 € HT on 1 September 2026: at
 *   least 5 000 € HT (C. trav. R8222-1), its documents are asked;
 * - Nettoyage Pro (F00002) billed 3 000 € HT: under the threshold.
 * Documents uploaded as files, the six months of D8222-5, a supplier not
 * required to be registered, the file read back and deleted, the facts of
 * the deadlines. Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('vigilance')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))
vi.mock('@/lib/rate-limit', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/rate-limit')>()), enforceRateLimit: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { VigilanceView } from '../load-vigilance.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let routes: { view: Record<'GET', Handler>; supplier: Record<'PUT', Handler>; documents: Record<'POST', Handler>; document: Record<'DELETE', Handler>; file: Record<'GET', Handler> }

const USERS = {
  owner: { id: 'u-vig-owner', email: 'owner@vigilance.test', name: 'Présidente', role: 'user' },
  viewer: { id: 'u-vig-viewer', email: 'viewer@vigilance.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-vig-outsider', email: 'other@vigilance.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2026-12-14T09:00:00Z')
const PDF = new TextEncoder().encode('%PDF-1.4\n% attestation de vigilance de test\n%%EOF\n')

let books: Books
let other: Books

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown, params: Record<string, string> = {}, companyId = books.companyId) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  const init = body instanceof FormData ? { body } : body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}
  return handler(new NextRequest(`http://localhost${path}`, { method, ...init }), { params: Promise.resolve({ id: companyId, ...params }) })
}

const base = () => `/api/companies/${books.companyId}/vigilance`

function upload(fields: Record<string, string>, bytes: Uint8Array | null = PDF) {
  const form = new FormData()
  if (bytes) form.set('file', new File([new Uint8Array(bytes)], 'attestation.pdf', { type: 'application/pdf' }))
  for (const [k, v] of Object.entries(fields)) form.set(k, v)
  return form
}

async function view(): Promise<VigilanceView> {
  const response = await call('viewer', routes.view.GET, 'GET', base())
  expect(response.status).toBe(200)
  return (await response.json()) as VigilanceView
}

describe.skipIf(!available)('obligation of vigilance (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('vigilance')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      view: (await import('@/app/api/companies/[id]/vigilance/route')) as unknown as typeof routes.view,
      supplier: (await import('@/app/api/companies/[id]/vigilance/suppliers/[tiersId]/route')) as unknown as typeof routes.supplier,
      documents: (await import('@/app/api/companies/[id]/vigilance/documents/route')) as unknown as typeof routes.documents,
      document: (await import('@/app/api/companies/[id]/vigilance/documents/[documentId]/route')) as unknown as typeof routes.document,
      file: (await import('@/app/api/companies/[id]/vigilance/documents/[documentId]/file/route')) as unknown as typeof routes.file,
    }
    books = await seedBooks(prisma, svc, { siren: '980000701', slug: 'vigilance-a' })
    other = await seedBooks(prisma, svc, { siren: '980000702', slug: 'vigilance-b' })
    for (const [who, role] of [['owner', 'companyAdmin'], ['viewer', 'viewer']] as const) await seedMembership(prisma, USERS[who].id, books.companyId, role)
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')
    await prisma.tiers.create({ data: { companyId: books.companyId, kind: 'SUPPLIER', name: 'Nettoyage Pro', auxiliaryAccountNumber: 'F00002' } })
    const a = books.accounts
    const invoice = (date: string, aux: string, ht: string, vat: string, ttc: string) =>
      svc.createEntry({ companyId: books.companyId, journalId: books.journals.AC, date, description: `Facture ${aux}`, status: 'validated', lines: [{ accountId: a['6064'], debit: ht, credit: '0' }, { accountId: a['445660'], debit: vat, credit: '0' }, { accountId: a['401000'], debit: '0', credit: ttc, auxiliaryAccountNumber: aux }] })
    await invoice('2026-09-01', 'F00001', '7000.00', '1400.00', '8400.00')
    await invoice('2026-10-01', 'F00002', '3000.00', '600.00', '3600.00')
  })

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('flags the supplier billed at least 5 000 € HT over twelve months', async () => {
    expect((await call('anonymous', routes.view.GET, 'GET', base())).status).toBe(401)
    expect((await call('outsider', routes.view.GET, 'GET', base())).status).toBe(404)
    const v = await view()
    expect(v.thresholdCents).toBe(500_000)
    expect(v.window).toEqual({ from: '2025-12-15', to: '2026-12-14' })
    expect(v.suppliers.map((s) => [s.auxiliary, s.name, s.billedCents, s.state, s.dueOn])).toEqual([['F00001', 'Papeterie Durand', 700_000, 'missing', '2026-09-01']])
    expect(v.toActCount).toBe(1)
  })

  it('stores the documents as files, for the roles that write', async () => {
    const supplierId = books.supplierId
    expect((await call('viewer', routes.documents.POST, 'POST', `${base()}/documents`, upload({ tiersId: supplierId, kind: 'urssaf', issuedOn: '2026-10-01' }))).status).toBe(403)
    expect((await call('owner', routes.documents.POST, 'POST', `${base()}/documents`, upload({ tiersId: supplierId, kind: 'urssaf', issuedOn: '2026-10-01' }, null))).status).toBe(400)
    expect((await call('owner', routes.documents.POST, 'POST', `${base()}/documents`, upload({ tiersId: supplierId, kind: 'urssaf', issuedOn: '2026-10-01' }, new TextEncoder().encode('not a pdf')))).status).toBe(400)
    const foreign = await prisma.tiers.findFirstOrThrow({ where: { companyId: other.companyId }, select: { id: true } })
    expect((await call('owner', routes.documents.POST, 'POST', `${base()}/documents`, upload({ tiersId: foreign.id, kind: 'urssaf', issuedOn: '2026-10-01' }))).status).toBe(404)
    const created = await call('owner', routes.documents.POST, 'POST', `${base()}/documents`, upload({ tiersId: supplierId, kind: 'urssaf', issuedOn: '2026-10-01' }))
    expect(created.status).toBe(201)
    const doc = (await created.json()) as { id: string; fileName: string }
    expect(doc.fileName).toBe('attestation.pdf')
    let supplier = (await view()).suppliers[0]
    // The Kbis is still missing
    expect(supplier).toMatchObject({ state: 'missing', history: [expect.objectContaining({ id: doc.id, kind: 'urssaf', issuedOn: '2026-10-01', hasFile: true })] })
    // Not required to be registered: ok until six months after the attestation
    expect((await call('viewer', routes.supplier.PUT, 'PUT', `${base()}/suppliers/${supplierId}`, { registrationNotRequired: true }, { tiersId: supplierId })).status).toBe(403)
    expect((await call('owner', routes.supplier.PUT, 'PUT', `${base()}/suppliers/${foreign.id}`, { registrationNotRequired: true }, { tiersId: foreign.id })).status).toBe(404)
    expect((await call('owner', routes.supplier.PUT, 'PUT', `${base()}/suppliers/${supplierId}`, { registrationNotRequired: true }, { tiersId: supplierId })).status).toBe(200)
    supplier = (await view()).suppliers[0]
    expect(supplier).toMatchObject({ state: 'ok', dueOn: '2027-04-01', registrationNotRequired: true })
    // The file, read back by a viewer of the company only
    const file = await call('viewer', routes.file.GET, 'GET', `${base()}/documents/${doc.id}/file`, undefined, { documentId: doc.id })
    expect(file.status).toBe(200)
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF)
    expect((await call('outsider', routes.file.GET, 'GET', `${base()}/documents/${doc.id}/file`, undefined, { documentId: doc.id }, other.companyId)).status).toBe(404)
  })

  it('tells the deadlines the next document due', async () => {
    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const { computeDeadlines } = await import('@/lib/deadlines/engine')
    const context = await loadDeadlineContext(books.companyId)
    expect(context.vigilance).toEqual([{ tiersId: books.supplierId, name: 'Papeterie Durand', dueOn: '2027-04-01', missing: [] }])
    const due = computeDeadlines({ ...context, from: '2027-01-01', to: '2027-12-31' }).find((d) => d.id.startsWith('vigilance:'))
    expect(due).toMatchObject({ date: '2027-04-01', form: 'Attestations de vigilance' })
  })

  it('deletes a document and its file, and marks a supplier not concerned', async () => {
    const doc = await prisma.vigilanceDocument.findFirstOrThrow({ where: { companyId: books.companyId }, select: { id: true, fileId: true } })
    const path = `${base()}/documents/${doc.id}`
    expect((await call('viewer', routes.document.DELETE, 'DELETE', path, undefined, { documentId: doc.id })).status).toBe(403)
    expect((await call('outsider', routes.document.DELETE, 'DELETE', path, undefined, { documentId: doc.id }, other.companyId)).status).toBe(404)
    expect((await call('owner', routes.document.DELETE, 'DELETE', path, undefined, { documentId: doc.id })).status).toBe(204)
    expect(await prisma.receiptFile.count({ where: { id: doc.fileId! } })).toBe(0)
    expect((await view()).suppliers[0].state).toBe('missing')
    expect((await call('owner', routes.supplier.PUT, 'PUT', `${base()}/suppliers/${books.supplierId}`, { notConcerned: true, note: 'Fournitures seules' }, { tiersId: books.supplierId })).status).toBe(200)
    const v = await view()
    expect(v.suppliers[0]).toMatchObject({ state: 'not-concerned', note: 'Fournitures seules', dueOn: null })
    expect(v.toActCount).toBe(0)
  })
})
