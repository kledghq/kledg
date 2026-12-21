/**
 * Requests of CGI art. 117 against PostgreSQL (skipped without the
 * server), for a simple SASU with calendar years and an associé unique:
 * recording a request starts the thirty days to answer (CGI 117), the
 * associé current account in debit at each closing gives the sums presumed
 * distributed (CGI 111, a) to the associé of the share register, the rest
 * of the excess stated stays to attribute, and the fine at stake is 100 %
 * of the sums (CGI 1759). The routes record, answer and delete by role and
 * the draft answer is a PDF. Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('distribution_inquiries')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))
vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => {}) }))

import { NextRequest } from 'next/server'
import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { enforceRateLimit } from '@/lib/rate-limit'
import { writeAuditLog } from '@/lib/audit'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let inquiries: typeof import('@/lib/tax-audit/manage-distribution-inquiries.service')
let companyId: string
const now = new Date('2026-10-15T09:00:00Z')

describe.skipIf(!available)('article 117 requests (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('distribution_inquiries')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    inquiries = await import('@/lib/tax-audit/manage-distribution-inquiries.service')
    const company = await prisma.company.create({ data: { name: 'Atelier Martin', slug: 'art-117', siren: '930000146', legalType: 'SASU' } })
    companyId = company.id
    const journal = await prisma.journal.create({ data: { companyId, code: 'BQ', label: 'Banque' } })
    const home = await prisma.address.create({ data: { companyId, street: '12 rue des Lilas', postalCode: '69003', city: 'Lyon', country: 'FR' } })
    const claire = await prisma.person.create({ data: { firstName: 'Claire', name: 'Martin', addressId: home.id } })
    await prisma.shareholder.create({ data: { companyId, type: 'PHYSICAL', personId: claire.id, sharePercentage: 100, numberOfShares: 100 } })
    // The current account of the associé: 2 500 € advanced in 2025, carried forward, 1 500 € more in 2026 (4 000 €)
    for (const [year, moves] of [
      [2025, [['2025-06-10', '2500']]],
      [2026, [['2026-01-01', '2500'], ['2026-05-04', '1500']]],
    ] as const) {
      const fy = await prisma.fiscalYear.create({ data: { companyId, year, startDate: new Date(`${year}-01-01T00:00:00Z`), endDate: new Date(`${year}-12-31T00:00:00Z`) } })
      const partner = await prisma.account.create({ data: { companyId, fiscalYearId: fy.id, code: '455100', label: 'Associé, compte courant' } })
      const bank = await prisma.account.create({ data: { companyId, fiscalYearId: fy.id, code: '512000', label: 'Banque' } })
      for (const [date, amount] of moves) {
        await svc.createEntry({
          companyId,
          journalId: journal.id,
          date,
          description: 'Avance à l’associé',
          status: 'draft',
          lines: [
            { accountId: partner.id, debit: amount, credit: '0' },
            { accountId: bank.id, debit: '0', credit: amount },
          ],
        } as never)
      }
    }
    for (const [id, role] of [['u-117-owner', 'companyAdmin'], ['u-117-viewer', 'viewer']] as const) await seedMembership(prisma, id, companyId, role)
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('records a request, finds the associé and the sums presumed distributed, and the thirty days to answer', async () => {
    const view = await inquiries.recordDistributionInquiry(companyId, { companyId: companyId, receivedOn: '2026-09-01', reference: 'DGFiP 2026-117', period: 'Exercices 2025 et 2026', amountCents: 600_000, note: null }, { now })
    expect(view).toMatchObject({ receivedOn: '2026-09-01', dueOn: '2026-10-01', status: 'late', reference: 'DGFiP 2026-117', amountCents: 600_000 })
    expect(view.beneficiaries[0]).toMatchObject({ name: 'Claire Martin', address: expect.stringContaining('12 rue des Lilas'), amountCents: 400_000 })
    expect(view.beneficiaries[0].details).toEqual([
      expect.objectContaining({ year: 2025, asOf: '2025-12-31', debitCents: 250_000 }),
      expect.objectContaining({ year: 2026, asOf: '2026-09-01', debitCents: 400_000 }),
    ])
    expect(view).toMatchObject({ attributedCents: 400_000, unattributedCents: 200_000, fineAtStakeCents: 600_000 })
    expect(vi.mocked(writeAuditLog)).toHaveBeenCalledWith('info', 'Article 117 request recorded', expect.objectContaining({ action: 'RECORD_DISTRIBUTION_INQUIRY', companyId: companyId }))

    const answered = await inquiries.updateDistributionInquiry(companyId, view.id, { answeredOn: '2026-09-25' }, { now })
    expect(answered).toMatchObject({ status: 'answered', answeredOn: '2026-09-25' })
    await expect(inquiries.updateDistributionInquiry(companyId, view.id, { answeredOn: '2026-08-01' }, { now })).rejects.toThrow('La réponse ne peut pas précéder')
    await expect(inquiries.recordDistributionInquiry(companyId, { companyId: companyId, receivedOn: '2026-11-01' }, { now })).rejects.toThrow('dans le futur')

    const list = await inquiries.loadDistributionInquiries(companyId, { now })
    expect(list).toMatchObject({ today: '2026-10-15', answerDays: 30 })
    expect(list.inquiries.map((i) => i.id)).toEqual([view.id])

    // Another company never reads, changes or deletes it
    const other = await prisma.company.create({ data: { name: 'Autre', slug: 'art-117-other', siren: '930000153' } })
    await expect(inquiries.loadDistributionInquiry(other.id, view.id, { now })).rejects.toThrow('Demande introuvable')
    await expect(inquiries.deleteDistributionInquiry(other.id, view.id)).rejects.toThrow('Demande introuvable')

    await inquiries.deleteDistributionInquiry(companyId, view.id)
    expect((await inquiries.loadDistributionInquiries(companyId, { now })).inquiries).toEqual([])
  })

  it('serves the requests, their answer and the draft letter through the routes, by role', async () => {
    type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
    const call = (who: 'owner' | 'viewer' | null, handler: Handler, method: string, path: string, body?: unknown, params?: Record<string, string>) => {
      state.user = who ? { id: `u-117-${who}`, email: `${who}@art117.test`, name: who, role: 'user' } : null
      return handler(new NextRequest(`http://localhost${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }), { params: Promise.resolve(params ?? {}) })
    }
    const list = await import('@/app/api/tax-audit/distribution-inquiries/route')
    const one = await import('@/app/api/tax-audit/distribution-inquiries/[id]/route')
    const answer = (await import('@/app/api/tax-audit/distribution-inquiries/[id]/answer/route')).GET as Handler
    const c = companyId
    const base = '/api/tax-audit/distribution-inquiries'

    expect((await call('viewer', list.POST as Handler, 'POST', base, { companyId: c, receivedOn: '2026-09-01' })).status).toBe(403)
    expect((await call('owner', list.POST as Handler, 'POST', base, { companyId: c, receivedOn: 'hier' })).status).toBe(400)
    const created = await call('owner', list.POST as Handler, 'POST', base, { companyId: c, receivedOn: '2026-09-01', amountCents: 400_000 })
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }

    const read = await call('viewer', list.GET as Handler, 'GET', `${base}?companyId=${c}`)
    expect(read.status).toBe(200)
    expect(((await read.json()) as { inquiries: Array<{ id: string; dueOn: string }> }).inquiries).toEqual([expect.objectContaining({ id, dueOn: '2026-10-01' })])
    expect((await call(null, list.GET as Handler, 'GET', `${base}?companyId=${c}`)).status).toBe(401)

    const pdf = await call('owner', answer, 'GET', `${base}/${id}/answer?companyId=${c}`, undefined, { id })
    expect(pdf.status).toBe(200)
    expect(pdf.headers.get('content-type')).toBe('application/pdf')
    expect(new TextDecoder().decode(new Uint8Array(await pdf.arrayBuffer()).subarray(0, 5))).toBe('%PDF-')
    expect(vi.mocked(enforceRateLimit)).toHaveBeenCalledWith('export', 'u-117-owner')
    expect((await call('viewer', answer, 'GET', `${base}/${id}/answer?companyId=${c}`, undefined, { id })).status).toBe(403)
    expect((await call('owner', answer, 'GET', `${base}/missing/answer?companyId=${c}`, undefined, { id: 'missing' })).status).toBe(404)

    expect((await call('viewer', one.PATCH as Handler, 'PATCH', `${base}/${id}?companyId=${c}`, { answeredOn: '2026-09-20' }, { id })).status).toBe(403)
    const patched = await call('owner', one.PATCH as Handler, 'PATCH', `${base}/${id}?companyId=${c}`, { answeredOn: '2026-09-20' }, { id })
    expect(patched.status).toBe(200)
    expect(await patched.json()).toMatchObject({ status: 'answered', answeredOn: '2026-09-20' })
    expect((await call('owner', one.DELETE as Handler, 'DELETE', `${base}/${id}?companyId=${c}`, undefined, { id })).status).toBe(204)
    expect((await call('owner', one.DELETE as Handler, 'DELETE', `${base}/${id}?companyId=${c}`, undefined, { id })).status).toBe(404)
  })
})
