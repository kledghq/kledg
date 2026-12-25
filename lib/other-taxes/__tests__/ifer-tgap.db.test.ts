/**
 * The IFER and the TGAP against PostgreSQL (session mocked, roles from
 * member rows; skipped without the server). A SASU at the réel normal of
 * VAT on 20 November 2026 (clock faked):
 * - IFER: a wind farm of 30 000 MW held on 1 January 2026 (CGI art. 1519 D,
 *   @kledg/law Cgi_1519_d), recorded on local_taxes, the CFE avis of 2026 holding
 *   it, the 1447-M of 5 May 2026 on the calendar;
 * - TGAP: storage of waste and extraction materials in 2025 (C. douanes art.
 *   266 nonies, tgap), the indexed rate typed, the return with the CA3 of
 *   April 2026 (tgapCalendar), on the calendar.
 * Routes for every role, the facts saved, the other company sees nothing.
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('ifer_tgap')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { tgapCalendar } from '@kledg/law'
import * as Cgi1519d from '@kledg/law/Cgi_1519_d'
import { cents, date, decimal, isoDate } from '@kledg/law/valeurs'
import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { IferView } from '@/lib/local-taxes/ifer.service'
import type { TgapView } from '../tgap.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let iferRoute: Record<'GET' | 'PUT', Handler>
let tgapRoute: Record<'GET' | 'PUT', Handler>
let localRoute: Record<'PUT', Handler>
let deadlines: typeof import('@/lib/deadlines/load-deadlines.service')

const USERS = {
  owner: { id: 'u-ifer-owner', email: 'owner@ifertgap.test', name: 'Présidente', role: 'user' },
  viewer: { id: 'u-ifer-viewer', email: 'viewer@ifertgap.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-ifer-outsider', email: 'other@ifertgap.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2026-11-20T09:00:00Z')
let books: Books
let other: Books

function call(route: Record<string, Handler>, path: string, who: Who, method: 'GET' | 'PUT', query = '', body?: unknown, companyId = books.companyId) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return route[method](
    new NextRequest(`http://localhost/api/companies/${companyId}/${path}${query}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
    { params: Promise.resolve({ id: companyId }) },
  )
}

const WIND = { id: 'parc', label: 'Parc éolien du Causse', kind: 'wind', powerKw: 30_000_000 }
const TGAP_2025 = {
  year: 2025,
  components: [{ component: 'waste-reception' }, { component: 'extraction-materials' }],
  lines: [
    { id: 'storage', operation: 'storage-other', quantity: 1_000, on: '2025-06-30' },
    { id: 'gravel', operation: 'extraction-materials', quantity: 200_000_000 },
  ],
  waste: [],
}

describe.skipIf(!available)('IFER and TGAP (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('ifer_tgap')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    iferRoute = (await import('@/app/api/companies/[id]/local-taxes/ifer/route')) as unknown as typeof iferRoute
    tgapRoute = (await import('@/app/api/companies/[id]/other-taxes/tgap/route')) as unknown as typeof tgapRoute
    localRoute = (await import('@/app/api/companies/[id]/local-taxes/route')) as unknown as typeof localRoute
    deadlines = await import('@/lib/deadlines/load-deadlines.service')
    books = await seedBooks(prisma, svc, { siren: '980000801', slug: 'ifertgap-a' })
    other = await seedBooks(prisma, svc, { siren: '980000802', slug: 'ifertgap-b' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SASU', vatRegime: 'normal' } })
    for (const [who, role] of [['owner', 'companyAdmin'], ['viewer', 'viewer']] as const) await seedMembership(prisma, USERS[who].id, books.companyId, role)
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')
  })

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('reads and writes by role only', async () => {
    expect((await call(iferRoute, 'local-taxes/ifer', 'anonymous', 'GET')).status).toBe(401)
    expect((await call(iferRoute, 'local-taxes/ifer', 'outsider', 'GET')).status).toBe(404)
    expect((await call(iferRoute, 'local-taxes/ifer', 'viewer', 'PUT', '', { year: 2026, installations: [] })).status).toBe(403)
    expect((await call(tgapRoute, 'other-taxes/tgap', 'anonymous', 'GET')).status).toBe(401)
    expect((await call(tgapRoute, 'other-taxes/tgap', 'outsider', 'GET')).status).toBe(404)
    expect((await call(tgapRoute, 'other-taxes/tgap', 'viewer', 'PUT', '', TGAP_2025)).status).toBe(403)
  })

  it('nothing before the company records an installation or an activity', async () => {
    const i = (await (await call(iferRoute, 'local-taxes/ifer', 'viewer', 'GET', '?year=2026')).json()) as IferView
    expect(i).toMatchObject({ year: 2026, installations: [], computed: null, cfeAvis: null })
    const t = (await (await call(tgapRoute, 'other-taxes/tgap', 'viewer', 'GET', '?year=2025')).json()) as TgapView
    expect(t).toMatchObject({ year: 2025, active: false, calendar: null })
    const view = await deadlines.loadDeadlinesView(books.companyId, {})
    expect(view.deadlines.some((d) => d.ruleId === 'ifer-1447m' || d.ruleId.startsWith('tgap'))).toBe(false)
  })

  it('IFER: the installations saved, the amount of the law beyond 2^31 cents, the part of the CFE avis, the 1447-M on the calendar', async () => {
    expect((await call(iferRoute, 'local-taxes/ifer', 'owner', 'PUT', '', { year: 2026, installations: [{ ...WIND, powerKw: -5 }] })).status).toBe(400)
    const saved = await call(iferRoute, 'local-taxes/ifer', 'owner', 'PUT', '', { year: 2026, installations: [WIND] })
    expect(saved.status).toBe(200)
    const wind = Cgi1519d.impositionEolienne({ dateAppreciationIn: date('2026-12-31'), puissanceKwIn: decimal(30_000_000) })
    const law = { totalCents: cents(wind.montant), declarationDueOn: isoDate(wind.dateLimiteDeclaration) }
    const v = (await saved.json()) as IferView
    expect(v.computed).toMatchObject({ totalCents: law.totalCents, declarationDueOn: law.declarationDueOn, subject: true })
    expect(law.totalCents).toBeGreaterThan(2 ** 31)
    // The CFE avis entered on the same row keeps the installations; its IFER part is shown
    expect((await call(localRoute, 'local-taxes', 'owner', 'PUT', '', { year: 2026, cfe: { totalCents: 26_000_000_000 } })).status).toBe(200)
    const withAvis = (await (await call(iferRoute, 'local-taxes/ifer', 'viewer', 'GET', '?year=2026')).json()) as IferView
    expect(withAvis.installations).toHaveLength(1)
    expect(withAvis.cfeAvis).toEqual({ totalCents: 26_000_000_000, iferCents: law.totalCents, otherCents: 26_000_000_000 - law.totalCents })
    // Removing the avis does not delete the row that holds the installations
    expect((await call(localRoute, 'local-taxes', 'owner', 'PUT', '', { year: 2026, cfe: null })).status).toBe(200)
    const row = await prisma.localTaxYear.findUnique({ where: { companyId_year: { companyId: books.companyId, year: 2026 } }, select: { iferInstallations: true } })
    expect(row?.iferInstallations).toHaveLength(1)
    // The next year offers the installations of 2026
    const next = (await (await call(iferRoute, 'local-taxes/ifer', 'viewer', 'GET', '?year=2027')).json()) as IferView
    expect(next.previousYear?.installations).toHaveLength(1)
    const view = await deadlines.loadDeadlinesView(books.companyId, {})
    expect(view.deadlines.find((d) => d.ruleId === 'ifer-1447m')).toMatchObject({ id: 'ifer-1447m:ifer-2026', legalDate: law.declarationDueOn, form: '1447-M-SD', category: 'cfe' })
    expect(view.rules.some((r) => r.id === 'ifer-1447m')).toBe(true)
  })

  it('TGAP: the activity of 2025 saved, the indexed rate typed, the return with the CA3 of April 2026 on the calendar', async () => {
    expect((await call(tgapRoute, 'other-taxes/tgap', 'owner', 'PUT', '', { ...TGAP_2025, lines: [{ id: 'x', operation: 'storage-other', quantity: 1, on: '2024-12-31' }] })).status).toBe(400)
    const saved = await call(tgapRoute, 'other-taxes/tgap', 'owner', 'PUT', '', TGAP_2025)
    expect(saved.status).toBe(200)
    const v = (await saved.json()) as TgapView
    expect(v.active).toBe(true)
    expect(v.lines.find((l) => l.id === 'gravel')).toMatchObject({ rateGiven: false, amountCents: null })
    expect(v.complete).toBe(false)
    const cal = tgapCalendar({ asOf: '2025-12-31', vatRegime: 'normal', waste: true })
    if (!cal.applicable) throw new Error('not held')
    expect(v.calendar?.return).toBe(cal.return)
    expect(v.calendar?.dueOn?.startsWith('2026-04-')).toBe(true)
    const typed = await call(tgapRoute, 'other-taxes/tgap', 'owner', 'PUT', '', { ...TGAP_2025, lines: TGAP_2025.lines.map((l) => (l.id === 'gravel' ? { ...l, indexedRateCents: 21 } : l)) })
    const t = (await typed.json()) as TgapView
    expect(t.lines.find((l) => l.id === 'gravel')).toMatchObject({ amountCents: 4_200_000_000, amountFrom: 'indexed' })
    expect(t.totalCents).toBe(6_500_000 + 4_200_000_000)
    expect(t.complete).toBe(true)
    expect(t.recordedYears).toEqual([2025])
    const view = await deadlines.loadDeadlinesView(books.companyId, {})
    expect(view.deadlines.find((d) => d.ruleId === 'tgap')).toMatchObject({ id: 'tgap:tgap-2025', legalDate: v.calendar?.dueOn, category: 'taxes' })
    // Empty lists remove the year
    expect((await call(tgapRoute, 'other-taxes/tgap', 'owner', 'PUT', '', { year: 2025, components: [], lines: [], waste: [] })).status).toBe(200)
    expect((await prisma.company.findUnique({ where: { id: books.companyId }, select: { tgapFacts: true } }))?.tgapFacts).toEqual({ years: [] })
  })

  it('the other company sees none of it', async () => {
    const i = (await (await call(iferRoute, 'local-taxes/ifer', 'outsider', 'GET', '?year=2026', undefined, other.companyId)).json()) as IferView
    expect(i.installations).toEqual([])
    const t = (await (await call(tgapRoute, 'other-taxes/tgap', 'outsider', 'GET', '?year=2025', undefined, other.companyId)).json()) as TgapView
    expect(t.active).toBe(false)
  })
})
