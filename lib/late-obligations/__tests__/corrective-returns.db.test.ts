/**
 * Corrective returns against PostgreSQL (session mocked, roles from member
 * rows; skipped without the server). A SAS at the réel normal of VAT, on
 * 19 December 2026 (clock faked):
 * - the CA3 of September 2026 recorded as filed on 15 October with
 *   25 000 000 € due (above 2^31 cents), then a sale of the period validated
 *   on 20 November: Kledg proposes a correction (the worksheet cannot
 *   recompute it with drafts and unreconciled lines, so the amount stays to
 *   type);
 * - the president drafts it with 25 001 000 € after correction: the
 *   interest of CGI 1727 halved by 1727 V, no surcharge in good faith, the
 *   limit of LPF L176; set aside, a proposal stays aside;
 * - a return not filed cannot be corrected; another company's drafts never
 *   show; rights by role (viewer reads, cannot write; non-member 404).
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('corrective_returns')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import type { CorrectiveReturnsView } from '../corrective-returns.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: Record<'GET' | 'PUT' | 'DELETE', Handler>

const USERS = {
  owner: { id: 'u-corr-owner', email: 'owner@corr.test', name: 'Présidente', role: 'user' },
  viewer: { id: 'u-corr-viewer', email: 'viewer@corr.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-corr-outsider', email: 'other@corr.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS

const NOW = new Date('2026-12-19T09:00:00Z')
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const ids = {} as Record<string, string>

function call(who: Who, method: 'GET' | 'PUT' | 'DELETE', query = '', body?: unknown) {
  state.user = { ...USERS[who] }
  return routes[method](
    new NextRequest(`http://localhost/api/companies/${ids.company}/corrective-returns${query}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    }),
    { params: Promise.resolve({ id: ids.company }) },
  )
}

async function view(): Promise<CorrectiveReturnsView> {
  const response = await call('viewer', 'GET')
  expect(response.status).toBe(200)
  return (await response.json()) as CorrectiveReturnsView
}

describe.skipIf(!available)('corrective returns (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('corrective_returns')
    ;({ prisma } = await import('@/lib/prisma'))
    routes = (await import('@/app/api/companies/[id]/corrective-returns/route')) as unknown as typeof routes

    const company = await prisma.company.create({
      data: { name: 'Atelier Rectif', slug: 'atelier-rectif', siren: '970000301', legalType: 'SAS', vatRegime: 'normal', corporateTaxRegime: 'simplified', foundationDate: day('2026-01-05'), deadlineSettings: { vatFilingDay: 19 } },
    })
    const other = await prisma.company.create({ data: { name: 'Bureau Theta', slug: 'bureau-theta', siren: '970000302' } })
    const fy = await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2026, startDate: day('2026-01-05'), endDate: day('2026-12-31') } })
    Object.assign(ids, { company: company.id, other: other.id })
    for (const [who, role] of [['owner', 'companyAdmin'], ['viewer', 'viewer']] as const) {
      await prisma.user.create({ data: { ...USERS[who] } })
      await seedMembership(prisma, USERS[who].id, company.id, role)
    }
    await prisma.user.create({ data: { ...USERS.outsider } })
    await seedMembership(prisma, USERS.outsider.id, other.id, 'companyAdmin')

    await prisma.vatReturnFiling.create({
      data: { companyId: company.id, form: 'CA3', periodKey: '2026-09', periodStart: day('2026-09-01'), periodEnd: day('2026-09-30'), filedOn: day('2026-10-15'), amountDue: 25_000_000, creditAmount: 0 },
    })
    // A sale of September validated after the filing
    const journal = await prisma.journal.create({ data: { companyId: company.id, code: 'VE', label: 'Ventes' } })
    const account = async (code: string, label: string) => (await prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy.id, code, label } })).id
    const [client, sales, vat] = [await account('411000', 'Clients'), await account('706000', 'Prestations'), await account('445710', 'TVA collectée')]
    const entry = await prisma.accountingEntry.create({ data: { companyId: company.id, fiscalYearId: fy.id, journalId: journal.id, entryNumber: '1', date: day('2026-09-28'), description: 'Facture oubliée', status: 'draft' } })
    await prisma.entryLine.createMany({
      data: [
        { accountingEntryId: entry.id, accountId: client, accountFiscalYearId: fy.id, accountingEntryNumber: '1', debit: 6000, credit: 0 },
        { accountingEntryId: entry.id, accountId: sales, accountFiscalYearId: fy.id, accountingEntryNumber: '1', debit: 0, credit: 5000 },
        { accountingEntryId: entry.id, accountId: vat, accountFiscalYearId: fy.id, accountingEntryNumber: '1', debit: 0, credit: 1000 },
      ],
    })
    await prisma.accountingEntry.update({ where: { id: entry.id }, data: { status: 'validated', validatedAt: new Date('2026-11-20T10:00:00Z') } })
    // Another company's draft never shows
    await prisma.correctiveReturn.create({ data: { companyId: other.id, deadlineId: 'tva-ca3:2026-09', correctedAmount: 1 } })
  }, 120_000)

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('reads by role: viewers read, other companies 404; writing needs entries:create', async () => {
    expect((await call('outsider', 'GET')).status).toBe(404)
    expect((await call('viewer', 'PUT', '', { deadlineId: 'tva-ca3:2026-09' })).status).toBe(403)
  })

  it('proposes the CA3 of September: an entry of the period validated after the filing', async () => {
    const result = await view()
    expect(result.today).toBe('2026-12-19')
    const item = result.items.find((i) => i.deadlineId === 'tva-ca3:2026-09')
    expect(item).toMatchObject({ state: 'proposed', origin: 'books', changedEntries: 1, filedOn: '2026-10-15', filedCents: 2_500_000_000 })
    expect(result.items.every((i) => i.deadlineId !== 'tva-ca3:2026-10')).toBe(true)
  })

  it('drafts the correction with the duties typed: interest halved (CGI 1727 V), droit à l’erreur, limit of LPF L176', async () => {
    const response = await call('owner', 'PUT', '', { deadlineId: 'tva-ca3:2026-09', correctedCents: 2_500_100_000, reason: 'Facture du 28 septembre oubliée' })
    expect(response.status).toBe(200)
    const { item } = (await response.json()) as { item: CorrectiveReturnsView['items'][number] }
    expect(item).toMatchObject({ state: 'draft', origin: 'books', correction: { correctedCents: 2_500_100_000, conduct: 'good-faith', reason: 'Facture du 28 septembre oubliée' } })
    expect(item.assessment).toMatchObject({ direction: 'more-duties', differenceCents: 100_000, correctBy: { date: '2029-12-31' } })
    // Due in October, counted from 1 November to December: 2 months at 0,20 % on 1 000 €, halved
    expect(item.assessment.lines.map((l) => [l.code, l.amountCents])).toEqual([
      ['duties', 100_000],
      ['interest', 200],
      ['surcharge', 0],
    ])
    const stored = await prisma.correctiveReturn.findUnique({ where: { companyId_deadlineId: { companyId: ids.company, deadlineId: 'tva-ca3:2026-09' } } })
    expect(stored?.filedAmount?.toString()).toBe('25000000')
  })

  it('refuses a return not filed and a filing day in the future', async () => {
    expect((await call('owner', 'PUT', '', { deadlineId: 'tva-ca3:2026-10' })).status).toBe(400)
    expect((await call('owner', 'PUT', '', { deadlineId: 'tva-ca3:2026-09', correctionFiledOn: '2027-01-10' })).status).toBe(400)
  })

  it('a proposal set aside stays aside while the books give the same amount; the draft can be removed', async () => {
    expect((await call('owner', 'DELETE', '?deadlineId=tva-ca3:2026-09')).status).toBe(200)
    expect((await view()).items.find((i) => i.deadlineId === 'tva-ca3:2026-09')?.state).toBe('proposed')
    expect((await call('owner', 'PUT', '', { deadlineId: 'tva-ca3:2026-09', status: 'dismissed' })).status).toBe(200)
    const after = await view()
    expect(after.items.find((i) => i.deadlineId === 'tva-ca3:2026-09')).toBeUndefined()
    expect(after.filed.map((f) => f.deadlineId)).toContain('tva-ca3:2026-09')
  })
})
