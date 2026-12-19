/**
 * Late obligations against PostgreSQL (session mocked, roles from member
 * rows; skipped without the server). A SAS at the réel normal of VAT, VAT
 * day 19, calendar years, on 5 October 2026 (clock faked):
 * - the CA3 of August, due on 21 September (the 19th is a Saturday), filed
 *   on 25 September in the VAT module (paid with
 *   the return, CGI art. 1692) is filed and paid late;
 * - the CA3 of July, never filed, is open: recording a mise en demeure
 *   received (PUT .../declarations/status, formalNoticeReceivedOn) moves
 *   its next step to the taxation d'office; a notice dated before the
 *   deadline or in the future is refused, and a row holding only the notice
 *   is kept;
 * - the déclaration d'existence is not filed (a notice, no amount), and no
 *   deadline before the foundation or the first fiscal year is listed;
 * - the Échéances view counts them; another company's records never show;
 * - readers by role (viewer 200, non-member 404, anonymous 401).
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('late_obligations')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import type { LateObligationsView } from '../load-late-obligations.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let loader: typeof import('../load-late-obligations.service')
let deadlinesSvc: typeof import('@/lib/deadlines/load-deadlines.service')
let routes: { late: Record<'GET', Handler>; status: Record<'PUT', Handler> }

const USERS = {
  owner: { id: 'u-late-owner', email: 'owner@late.test', name: 'Présidente', role: 'user' },
  viewer: { id: 'u-late-viewer', email: 'viewer@late.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-late-outsider', email: 'other@late.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2026-10-05T09:00:00Z')
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const ids = {} as Record<string, string>

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    }),
    { params: Promise.resolve({ id: ids.company }) },
  )
}

const latePath = () => `/api/companies/${ids.company}/late-obligations`
const mark = (who: Who, body: Record<string, unknown>) => call(who, routes.status.PUT, 'PUT', `/api/companies/${ids.company}/declarations/status`, body)

async function view(who: Who = 'viewer'): Promise<LateObligationsView> {
  const response = await call(who, routes.late.GET, 'GET', latePath())
  expect(response.status).toBe(200)
  return (await response.json()) as LateObligationsView
}

describe.skipIf(!available)('late obligations (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('late_obligations')
    ;({ prisma } = await import('@/lib/prisma'))
    loader = await import('../load-late-obligations.service')
    deadlinesSvc = await import('@/lib/deadlines/load-deadlines.service')
    routes = {
      late: (await import('@/app/api/companies/[id]/late-obligations/route')) as unknown as typeof routes.late,
      status: (await import('@/app/api/companies/[id]/declarations/status/route')) as unknown as typeof routes.status,
    }

    const company = await prisma.company.create({
      data: {
        name: 'Atelier Retard',
        slug: 'atelier-retard',
        siren: '970000201',
        legalType: 'SAS',
        vatRegime: 'normal',
        corporateTaxRegime: 'simplified',
        foundationDate: day('2026-01-05'),
        deadlineSettings: { vatFilingDay: 19 },
      },
    })
    const other = await prisma.company.create({ data: { name: 'Bureau Zeta', slug: 'bureau-zeta', siren: '970000202' } })
    const fy2026 = await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2026, startDate: day('2026-01-05'), endDate: day('2026-12-31') } })
    Object.assign(ids, { company: company.id, other: other.id, fy2026: fy2026.id })
    for (const [who, role] of [['owner', 'companyAdmin'], ['viewer', 'viewer']] as const) {
      await prisma.user.create({ data: { ...USERS[who] } })
      await seedMembership(prisma, USERS[who].id, company.id, role)
    }
    await prisma.user.create({ data: { ...USERS.outsider } })
    await seedMembership(prisma, USERS.outsider.id, other.id, 'companyAdmin')

    // The CA3 of August filed four days after its day (the 19th, a Saturday, postponed to Monday 21), with 30 000 000 € due (above 2^31 cents).
    await prisma.vatReturnFiling.create({
      data: { companyId: company.id, form: 'CA3', periodKey: '2026-08', periodStart: day('2026-08-01'), periodEnd: day('2026-08-31'), filedOn: day('2026-09-25'), amountDue: 30_000_000, creditAmount: 0 },
    })
    // Another company's record of the same deadline never shows.
    await prisma.declarationStatus.create({ data: { companyId: other.id, deadlineId: 'tva-ca3:2026-07', formalNoticeReceivedOn: day('2026-09-02') } })
  }, 120_000)

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('reads by role: viewers read, other companies 404, anonymous 401', async () => {
    expect((await call('outsider', routes.late.GET, 'GET', latePath())).status).toBe(404)
    expect((await call('anonymous', routes.late.GET, 'GET', latePath())).status).toBe(401)
    expect((await call('viewer', routes.late.GET, 'GET', latePath())).status).toBe(200)
  })

  it('lists the CA3 filed late from the VAT records, the CA3 never filed and the déclaration d’existence', async () => {
    const result = await view()
    expect(result.today).toBe('2026-10-05')
    expect(result.company).toEqual({ name: 'Atelier Retard', siren: '970000201', address: null })
    const byId = new Map(result.items.map((i) => [i.deadlineId, i]))

    expect(byId.get('tva-ca3:2026-08')).toMatchObject({ states: ['filed-late', 'paid-late'], filedOn: '2026-09-25', amountCents: 3_000_000_000, open: false, daysLate: 4, dueDate: '2026-09-21', regime: 'tax-return', projection: [] })

    const july = byId.get('tva-ca3:2026-07')
    expect(july).toMatchObject({ states: ['not-filed', 'not-paid'], open: true, formalNoticeReceivedOn: null, canRecordNotice: true })
    expect(july?.nextStep?.code).toBe('formal-notice')
    expect(july?.risk.lines.map((l) => [l.kind, l.law.rule, l.law.available])).toEqual([
      ['filing-surcharge', 'lateFilingSurcharge', false],
      ['interest', 'lateInterest', false],
    ])
    expect(july?.letters.map((l) => l.kind)).toEqual(['payment-plan', 'remission'])
    expect(july?.letters[0].body).toContain('Atelier Retard\nSIREN 970000201')

    // The déclaration d'existence, whose sanction Kledg does not compute yet: a notice, no amount.
    expect(byId.get('tva-existence:2026-01-05')).toMatchObject({ states: ['not-filed'], regime: 'other', open: true })
    expect(byId.get('tva-existence:2026-01-05')?.risk.lines[0]).toMatchObject({ amountCents: null, law: { reason: 'unmapped' } })
    // Nothing before the company was founded (5 January 2026) and its first fiscal year in Kledg.
    expect(result.items.filter((i) => i.dueDate < '2026-01-05')).toEqual([])
    // The open ones come first.
    expect(result.items.findIndex((i) => !i.open)).toBeGreaterThan(result.items.findLastIndex((i) => i.open))
    expect(result.summary.open).toBe(result.items.filter((i) => i.open).length)
    expect(result.summary.missingRules.map((r) => r.rule)).toEqual(expect.arrayContaining(['lateFilingSurcharge', 'lateInterest']))
  })

  it('records a mise en demeure received, which moves the next step to the taxation d’office', async () => {
    expect((await mark('viewer', { deadlineId: 'tva-ca3:2026-07', formalNoticeReceivedOn: '2026-09-15' })).status).toBe(403)
    const early = await mark('owner', { deadlineId: 'tva-ca3:2026-07', formalNoticeReceivedOn: '2026-08-10' })
    expect(early.status).toBe(400)
    expect((await early.json()).error).toContain('après la date limite')
    expect((await mark('owner', { deadlineId: 'tva-ca3:2026-07', formalNoticeReceivedOn: '2026-10-20' })).status).toBe(400)

    expect((await mark('owner', { deadlineId: 'tva-ca3:2026-07', formalNoticeReceivedOn: '2026-09-15' })).status).toBe(200)
    // A row holding only the notice says something (declaration_statuses_content_check).
    const row = await prisma.declarationStatus.findUnique({ where: { companyId_deadlineId: { companyId: ids.company, deadlineId: 'tva-ca3:2026-07' } } })
    expect(row).toMatchObject({ filedOn: null, paidOn: null, formalNoticeReceivedOn: day('2026-09-15') })

    const july = (await view()).items.find((i) => i.deadlineId === 'tva-ca3:2026-07')
    expect(july?.formalNoticeReceivedOn).toBe('2026-09-15')
    expect(july?.steps[0]).toMatchObject({ code: 'formal-notice', done: true, date: '2026-09-15' })
    expect(july?.nextStep?.code).toBe('official-assessment')

    // Clearing the notice leaves nothing recorded: the row is deleted.
    expect((await mark('owner', { deadlineId: 'tva-ca3:2026-07', formalNoticeReceivedOn: null })).status).toBe(200)
    expect(await prisma.declarationStatus.count({ where: { companyId: ids.company, deadlineId: 'tva-ca3:2026-07' } })).toBe(0)
  })

  it('counts the same late deadlines on the Échéances view, and the loader matches the route', async () => {
    const direct = await loader.loadLateObligations(ids.company, NOW)
    const calendar = await deadlinesSvc.loadDeadlinesView(ids.company, { fiscalYearId: ids.fy2026 }, NOW)
    expect(calendar.late).toEqual({ count: direct.summary.count, open: direct.summary.open })
    expect(direct.summary.count).toBeGreaterThanOrEqual(3)
  })
})
