/**
 * The agreements of a SASU with its président and associé unique found in
 * the books (review-agreements.service.ts through GET .../registers/agreements;
 * C. com. L227-10 al. 4, L227-12), and the restoration of the equity at the
 * close of its deadline (lib/approval/equity-restoration.service.ts; L225-248
 * by L227-1), against PostgreSQL (session mocked; skipped without the
 * server). Atelier Brume, SASU of 10 000 € held by Claire Martin, président:
 * - 2025: a loss of 8 000 € leaves 2 000 € of equity, approved in 2026, so
 *   the equity is due back to half the capital at the close of 2028;
 * - 2026: Claire lends 5 000 € on her current account (455) and gets 50 €
 *   of interest (6615), until a decision of the register mentions it.
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('agreements')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import type { AgreementsReview } from '../agreements'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: { agreements: Record<'GET', Handler>; decisions: Record<'POST', Handler> }

const USERS = {
  owner: { id: 'u-agr-owner', email: 'owner@agr.test', name: 'Présidente', role: 'user' },
  viewer: { id: 'u-agr-viewer', email: 'viewer@agr.test', name: 'Lecteur', role: 'user' },
  outsider: { id: 'u-agr-outsider', email: 'other@agr.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2026-12-14T09:00:00Z')
const ids = {} as Record<string, string>
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin: 'http://localhost' } } : {}),
    }),
    { params: Promise.resolve({ id: ids.company }) },
  )
}

const base = () => `/api/companies/${ids.company}`

let n = 0
/** A validated entry of the fiscal year: [account code, debit €, credit €]. */
async function entry(fyId: string, date: string, lines: Array<[string, number, number]>) {
  n++
  const row = await prisma.accountingEntry.create({ data: { companyId: ids.company, fiscalYearId: fyId, journalId: ids.od, entryNumber: `OD-${n}`, date: day(date), description: `Écriture ${n}`, status: 'draft' } })
  for (const [code, debit, credit] of lines) {
    const account =
      (await prisma.account.findFirst({ where: { companyId: ids.company, fiscalYearId: fyId, code } })) ?? (await prisma.account.create({ data: { companyId: ids.company, fiscalYearId: fyId, code, label: code } }))
    await prisma.entryLine.create({ data: { accountingEntryId: row.id, accountingEntryNumber: row.entryNumber, accountId: account.id, accountFiscalYearId: fyId, debit, credit } })
  }
  await prisma.accountingEntry.update({ where: { id: row.id }, data: { status: 'validated', validatedAt: new Date() } })
}

async function seed() {
  for (const user of Object.values(USERS)) await prisma.user.create({ data: { id: user.id, email: user.email, name: user.name, role: user.role } })
  const company = await prisma.company.create({ data: { name: 'Atelier Brume', slug: 'atelier-brume-agr', siren: '980000501', legalType: 'SASU', corporateTaxRegime: 'simplified', shareCapital: 10_000, totalShares: 1000, shareNominalValue: 10 } })
  const other = await prisma.company.create({ data: { name: 'Autre', slug: 'autre-agr', siren: '980000502', legalType: 'SAS' } })
  await prisma.organization.create({ data: { id: 'org-agr-a', name: 'A', slug: 'org-agr-a', createdAt: new Date(), companyId: company.id } })
  await prisma.organization.create({ data: { id: 'org-agr-b', name: 'B', slug: 'org-agr-b', createdAt: new Date(), companyId: other.id } })
  const members: Array<[string, string, string]> = [
    [USERS.owner.id, 'org-agr-a', 'companyAdmin'],
    [USERS.viewer.id, 'org-agr-a', 'viewer'],
    [USERS.outsider.id, 'org-agr-b', 'companyAdmin'],
  ]
  for (const [userId, organizationId, role] of members) await prisma.member.create({ data: { id: `m-${userId}`, userId, organizationId, role, createdAt: new Date() } })
  const claire = await prisma.person.create({ data: { companyId: company.id, firstName: 'Claire', name: 'Martin' } })
  await prisma.shareholder.create({ data: { companyId: company.id, type: 'PHYSICAL', personId: claire.id, sharePercentage: 100, numberOfShares: 1000 } })
  Object.assign(ids, { company: company.id, claire: claire.id })
  ids.od = (await prisma.journal.create({ data: { companyId: company.id, code: 'OD', label: 'Opérations diverses' } })).id
  for (const year of [2024, 2025, 2026, 2027, 2028]) {
    ids[`fy${year}`] = (await prisma.fiscalYear.create({ data: { companyId: company.id, year, startDate: day(`${year}-01-01`), endDate: day(`${year}-12-31`) } })).id
  }
  // 2024, approved: a year before the balance sheet model Kledg holds, skipped rather than failing the approval of 2027
  await entry(ids.fy2024, '2024-12-31', [['604000', 100, 0], ['512000', 0, 100]])
  await prisma.accountsApproval.create({ data: { companyId: company.id, fiscalYearId: ids.fy2024, approvedOn: day('2025-06-15'), details: {} } })
  // 2025: capital paid in, then a loss of 8 000 €; approved on 15 June 2026
  await entry(ids.fy2025, '2025-01-02', [['512000', 10_000, 0], ['101300', 0, 10_000]])
  await entry(ids.fy2025, '2025-12-31', [['604000', 8_000, 0], ['512000', 0, 8_000]])
  await prisma.accountsApproval.create({ data: { companyId: company.id, fiscalYearId: ids.fy2025, approvedOn: day('2026-06-15'), details: {} } })
  // 2026: Claire's current account and its interest
  await entry(ids.fy2026, '2026-03-01', [['512000', 5_000, 0], ['455000', 0, 5_000]])
  await entry(ids.fy2026, '2026-12-31', [['661500', 50, 0], ['455000', 0, 50]])
}

describe.skipIf(!available)('agreements and equity restoration of a SASU (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('agreements')
    ;({ prisma } = await import('@/lib/prisma'))
    routes = {
      agreements: (await import('@/app/api/companies/[id]/registers/agreements/route')) as unknown as typeof routes.agreements,
      decisions: (await import('@/app/api/companies/[id]/registers/decisions/route')) as unknown as typeof routes.decisions,
    }
    await seed()
  }, 60_000)

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('finds the current account and its interest until the register mentions them', async () => {
    const path = `${base()}/registers/agreements?fiscalYearId=${ids.fy2026}`
    expect((await call('anonymous', routes.agreements.GET, 'GET', path)).status).toBe(401)
    expect((await call('outsider', routes.agreements.GET, 'GET', path)).status).toBe(404)
    expect((await call('viewer', routes.agreements.GET, 'GET', `${base()}/registers/agreements?fiscalYearId=unknown`)).status).toBe(404)
    const president = await call('owner', routes.decisions.POST, 'POST', `${base()}/registers/decisions`, { kind: 'president-appointment', decidedOn: '2024-01-02', personId: ids.claire, name: 'Claire Martin', startsOn: '2024-01-02' })
    expect(president.status).toBe(201)

    const before = (await (await call('viewer', routes.agreements.GET, 'GET', path)).json()) as AgreementsReview
    expect(before.mentionInRegister).toBe(true)
    expect(before.forbiddenLoan).toBeNull()
    const kinds = before.candidates.map((c) => [c.kind, c.amountCents, c.coveredBy])
    expect(kinds).toContainEqual(['current-account', 505_000, null])
    expect(kinds).toContainEqual(['current-account-interest', 5_000, null])
    expect(before.candidates[0].draft).toMatchObject({ kind: 'regulated-agreement', counterparty: 'Claire Martin' })

    const mention = await call('owner', routes.decisions.POST, 'POST', `${base()}/registers/decisions`, {
      kind: 'regulated-agreement',
      decidedOn: '2026-12-01',
      counterparty: 'Claire Martin',
      description: 'Avance en compte courant d’associé de 5 000 €, rémunérée au taux de 1 %.',
    })
    expect(mention.status).toBe(201)
    const after = (await (await call('viewer', routes.agreements.GET, 'GET', path)).json()) as AgreementsReview
    expect(after.candidates.every((c) => c.coveredBy !== null)).toBe(true)
  })

  it('at the close of 2028, says the equity is not restored and by how much to reduce the capital', async () => {
    const { loadEquityRestoration } = await import('@/lib/approval/equity-restoration.service')
    const fy2028 = { id: ids.fy2028, startDate: '2028-01-01', endDate: '2028-12-31' }
    const short = await loadEquityRestoration(ids.company, fy2028, { equityCents: 300_000, capitalCents: 1_000_000 })
    expect(short).toMatchObject({ notedYear: 2025, restoreBy: '2028-12-31', restored: false, halfCapitalCents: 500_000, minimumReductionCents: 400_000 })
    expect(short?.message).toMatch(/réduction du capital motivée par des pertes/)
    expect(await loadEquityRestoration(ids.company, fy2028, { equityCents: 600_000, capitalCents: 1_000_000 })).toMatchObject({ restored: true })
    // 2027 is not the close of the deadline of 2025, and 2024 is not read
    expect(await loadEquityRestoration(ids.company, { id: ids.fy2027, startDate: '2027-01-01', endDate: '2027-12-31' }, { equityCents: 300_000, capitalCents: 1_000_000 })).toBeNull()
  })
})
