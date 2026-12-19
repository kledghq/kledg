/**
 * Deadline routes against PostgreSQL (session mocked, roles from member rows):
 * - GET /api/deadlines lists the deadlines dated within the selected fiscal
 *   year (the current one by default), each with its rule and sources, from
 *   the company's regimes, regime history and settings;
 * - GET and PUT /api/companies/[id]/deadline-settings: read by every
 *   member, written by company administrators only (settings:update),
 *   validated (French message), and taken into account by the calendar;
 * - the dashboard source: the next 60 days and the deadlines missed in the
 *   last 15, from an injected day;
 * - a non-member gets 404, an anonymous request 401.
 *
 * Skipped when the test database server is unreachable.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('deadlines')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => state.user,
}))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import type { DeadlinesView } from '../load-deadlines.service'
import type { DeadlineSettingsView } from '../deadline-settings.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let deadlinesRoute: Record<'GET', Handler>
let settingsRoute: Record<'GET' | 'PUT', Handler>

const USERS = {
  owner: { id: 'u-owner', email: 'owner@test.local', name: 'Gérante', role: 'user' },
  accountant: { id: 'u-accountant', email: 'compta@test.local', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-viewer', email: 'viewer@test.local', name: 'Associé', role: 'user' },
  outsider: { id: 'u-outsider', email: 'b@test.local', name: 'Autre société', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const ids = {} as Record<string, string>
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

const SETTINGS = {
  vatFilingDay: 21,
  vatCa3Frequency: 'auto',
  vatSimplifiedAcomptes: true,
  isAcomptes: false,
  cfeAcompte: false,
  das2: false,
  cvae: false,
  accountsFiledOnline: true,
}

function call(who: Who, handler: Handler, method: string, path: string, params: Record<string, string> = {}, body?: unknown) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    }),
    { params: Promise.resolve(params) },
  )
}

async function seed() {
  for (const user of Object.values(USERS)) {
    await prisma.user.create({ data: { id: user.id, email: user.email, name: user.name, role: user.role } })
  }
  const company = await prisma.company.create({
    data: {
      name: 'Atelier Lumen',
      slug: 'atelier-lumen',
      siren: '111111111',
      legalType: 'SAS',
      vatRegime: 'normal',
      corporateTaxRegime: 'simplified',
      foundationDate: day('2020-01-06'),
    },
  })
  const other = await prisma.company.create({ data: { name: 'Bureau Beta', slug: 'bureau-beta', siren: '222222222' } })
  await prisma.organization.create({ data: { id: 'org-a', name: 'A', slug: 'org-a', createdAt: new Date(), companyId: company.id } })
  await prisma.organization.create({ data: { id: 'org-b', name: 'B', slug: 'org-b', createdAt: new Date(), companyId: other.id } })
  const members: Array<[string, string, string]> = [
    ['u-owner', 'org-a', 'companyAdmin'],
    ['u-accountant', 'org-a', 'accountant'],
    ['u-viewer', 'org-a', 'viewer'],
    ['u-outsider', 'org-b', 'companyAdmin'],
  ]
  for (const [userId, organizationId, role] of members) {
    await prisma.member.create({ data: { id: `m-${userId}`, userId, organizationId, role, createdAt: new Date() } })
  }
  const fy2025 = await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2025, startDate: day('2025-01-01'), endDate: day('2025-12-31') } })
  const fy2026 = await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2026, startDate: day('2026-01-01'), endDate: day('2026-12-31') } })
  const otherFy = await prisma.fiscalYear.create({ data: { companyId: other.id, year: 2026, startDate: day('2026-01-01'), endDate: day('2026-12-31') } })
  // The company was at the réel simplifié of VAT until May 2026: the history wins over Company.vatRegime.
  await prisma.taxRegimeHistory.create({ data: { companyId: company.id, regimeType: 'vat', regime: 'simplified', startDate: day('2020-01-06'), endDate: day('2026-05-31') } })
  await prisma.taxRegimeHistory.create({ data: { companyId: company.id, regimeType: 'vat', regime: 'normal', startDate: day('2026-06-01') } })
  Object.assign(ids, { company: company.id, other: other.id, fy2025: fy2025.id, fy2026: fy2026.id, otherFy: otherFy.id })
}

describe.skipIf(!available)('deadline routes', () => {
  beforeAll(async () => {
    await prepareTestDatabase('deadlines')
    ;({ prisma } = await import('@/lib/prisma'))
    deadlinesRoute = (await import('@/app/api/deadlines/route')) as unknown as typeof deadlinesRoute
    settingsRoute = (await import('@/app/api/companies/[id]/deadline-settings/route')) as unknown as typeof settingsRoute
    await seed()
  }, 60_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  const view = async (who: Who, query: string) => {
    const response = await call(who, deadlinesRoute.GET, 'GET', `/api/deadlines?companyId=${ids.company}${query}`)
    expect(response.status).toBe(200)
    return (await response.json()) as DeadlinesView
  }

  it('lists the deadlines of a fiscal year with their rules and official sources', async () => {
    const data = await view('viewer', `&fiscalYearId=${ids.fy2026}`)
    expect(data.fiscalYear).toMatchObject({ id: ids.fy2026, year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' })
    expect(data.deadlines.every((d) => d.date >= '2026-01-01' && d.date <= '2026-12-31')).toBe(true)
    const byId = new Map(data.deadlines.map((d) => [d.id, d]))
    expect(byId.get('liasse:2025-12-31')).toMatchObject({ date: '2026-05-05', form: '2065 et 2033' })
    expect(byId.get('is-solde:2025-12-31')?.date).toBe('2026-05-15')
    expect(byId.get('is-acompte:2026-12-31:1')?.date).toBe('2026-03-16')
    // Réel simplifié until May (CA12 of 2025), réel normal from June: CA3 of June on 19 July (a Sunday), indicative.
    expect(byId.get('tva-ca12:2025')?.date).toBe('2026-05-05')
    expect(byId.get('tva-ca3:2026-06')).toMatchObject({ legalDate: '2026-07-19', date: '2026-07-20', estimated: true })
    expect(byId.has('tva-ca3:2026-05')).toBe(false)
    expect(byId.get('approbation:2025-12-31')?.date).toBe('2026-06-30')
    expect(new Set(data.rules.map((r) => r.id))).toEqual(new Set(data.deadlines.map((d) => d.ruleId)))
    expect(data.rules.every((r) => r.sources.length > 0)).toBe(true)
    expect(data.missingRegimes).toBe(false)
  })

  it('falls back to the current fiscal year for a fiscal year of another company', async () => {
    const data = await view('owner', `&fiscalYearId=${ids.otherFy}`)
    expect(data.fiscalYear?.id).not.toBe(ids.otherFy)
    expect([ids.fy2025, ids.fy2026]).toContain(data.fiscalYear?.id)
  })

  it('reads the settings with the defaults, for every member', async () => {
    for (const who of ['owner', 'accountant', 'viewer'] as const) {
      const response = await call(who, settingsRoute.GET, 'GET', `/api/companies/${ids.company}/deadline-settings`, { id: ids.company })
      expect(response.status, who).toBe(200)
      const body = (await response.json()) as DeadlineSettingsView
      expect(body.isDefault).toBe(true)
      expect(body.settings.vatFilingDay).toBeNull()
    }
  })

  it('lets only administrators save the settings, validated, and the calendar follows them', async () => {
    const path = `/api/companies/${ids.company}/deadline-settings`
    expect((await call('viewer', settingsRoute.PUT, 'PUT', path, { id: ids.company }, SETTINGS)).status).toBe(403)
    expect((await call('accountant', settingsRoute.PUT, 'PUT', path, { id: ids.company }, SETTINGS)).status).toBe(403)

    const invalid = await call('owner', settingsRoute.PUT, 'PUT', path, { id: ids.company }, { ...SETTINGS, vatFilingDay: 30 })
    expect(invalid.status).toBe(400)
    expect(((await invalid.json()) as { error: string }).error).toMatch(/compris entre le 15 et le 24/)

    const saved = await call('owner', settingsRoute.PUT, 'PUT', path, { id: ids.company }, SETTINGS)
    expect(saved.status).toBe(200)
    expect(((await saved.json()) as DeadlineSettingsView)).toEqual({ settings: { ...SETTINGS, cfe: true, cvaeDue: false, cvaeAcomptes: false, cfeChanges: false, partnersAllLimitedCompanies: false, periodAutoLock: 'off', periodAutoLockDelayDays: 20, vatFranchiseActivity: 'general', importVatAuthorisationOn: null, importVatAuthorisationConditions: null }, isDefault: false, legalVatFilingDay: null })

    const data = await view('viewer', `&fiscalYearId=${ids.fy2026}`)
    const byId = new Map(data.deadlines.map((d) => [d.id, d]))
    expect(byId.get('tva-ca3:2026-06')).toMatchObject({ date: '2026-07-21', estimated: false })
    expect(data.deadlines.filter((d) => d.ruleId === 'is-acompte')).toEqual([])
    expect(byId.get('depot-comptes:2025-12-31')?.date).toBe('2026-08-30')
    expect(data.settings).toEqual({ ...SETTINGS, cfe: true, cvaeDue: false, cvaeAcomptes: false, cfeChanges: false, partnersAllLimitedCompanies: false, periodAutoLock: 'off', periodAutoLockDelayDays: 20, vatFranchiseActivity: 'general', importVatAuthorisationOn: null, importVatAuthorisationConditions: null })
  })

  it('serves the dashboard source: the next 60 days and the deadlines missed in the last 15', async () => {
    const { loadDeadlinesWidget } = await import('../load-deadlines.service')
    const data = await loadDeadlinesWidget(ids.company, new Date('2026-05-10T09:00:00Z'))
    expect(data).toMatchObject({ today: '2026-05-10', horizonDays: 60, overdueDays: 15, missingRegimes: false })
    // The closing of each open period (PCG art. 1031-4): March 2026 at the latest on 30 April, missed ten days ago
    expect(data.deadlines.filter((d) => d.ruleId === 'cloture-periode').map((d) => [d.id, d.date])[0]).toEqual([expect.stringMatching(/:2026-03$/), '2026-04-30'])
    // Missed five days ago, VAT before liasse on the same day.
    expect(data.deadlines.filter((d) => d.ruleId !== 'cloture-periode').slice(0, 2).map((d) => [d.id, d.date])).toEqual([
      ['tva-ca12:2025', '2026-05-05'],
      ['liasse:2025-12-31', '2026-05-05'],
    ])
    expect(data.deadlines.every((d) => d.date >= '2026-04-25' && d.date <= '2026-07-09')).toBe(true)
    expect(data.deadlines.map((d) => d.id)).toContain('approbation:2025-12-31')
  })

  it.each(['Pacific/Kiritimati', 'America/Los_Angeles', 'UTC'])('counts today as the day in France with TZ=%s (KLEDG-R3-QUAL-16)', async (zone) => {
    const original = process.env.TZ
    process.env.TZ = zone
    try {
      const { loadDeadlinesWidget, loadDeadlinesView } = await import('../load-deadlines.service')
      // 22:30 UTC on 15 May is 00:30 on 16 May in Paris
      const now = new Date('2026-05-15T22:30:00Z')
      expect((await loadDeadlinesWidget(ids.company, now)).today).toBe('2026-05-16')
      expect((await loadDeadlinesView(ids.company, {}, now)).today).toBe('2026-05-16')
    } finally {
      if (original === undefined) delete process.env.TZ
      else process.env.TZ = original
    }
  })

  it('reads the turnover of each calendar year from the validated entries (quarterly CA3 threshold from 2027)', async () => {
    const { loadDeadlineContext } = await import('../load-deadlines.service')
    const journal = await prisma.journal.create({ data: { companyId: ids.other, code: 'VE', label: 'Ventes' } })
    const sales = await prisma.account.create({ data: { companyId: ids.other, fiscalYearId: ids.otherFy, code: '706000', label: 'Prestations' } })
    const bank = await prisma.account.create({ data: { companyId: ids.other, fiscalYearId: ids.otherFy, code: '512000', label: 'Banque' } })
    for (const [n, status, amount] of [['1', 'validated', 700_000], ['2', 'validated', 400_000.5], ['3', 'draft', 999]] as const) {
      const entry = await prisma.accountingEntry.create({
        data: {
          companyId: ids.other, journalId: journal.id, fiscalYearId: ids.otherFy, entryNumber: `BR-${n}`, date: day('2026-03-31'),
          lines: { create: [{ accountId: bank.id, accountFiscalYearId: ids.otherFy, debit: amount }, { accountId: sales.id, accountFiscalYearId: ids.otherFy, credit: amount }] },
        },
      })
      if (status === 'validated') await prisma.accountingEntry.update({ where: { id: entry.id }, data: { status, entryNumber: n } })
    }
    let context = await loadDeadlineContext(ids.other)
    expect(context.company.turnoverCentsByYear).toEqual({ 2026: 110_000_050 })

    // R3 QUAL-24: "le chiffre d'affaires majoré des acquisitions taxables" (loi n° 2025-127, art. 38, 5° a;
    // CGI art. 287, 3 from 2027) adds the operations of art. 283, 2 to 2 decies: the services self-assessed under
    // art. 283, 2 and the intra-Community acquisitions of goods of art. 283, 2 bis; not a purchase of art. 283, 1 (44528)
    const account = (code: string, label: string) => prisma.account.create({ data: { companyId: ids.other, fiscalYearId: ids.otherFy, code, label } })
    const [software, deductible, due, due2831, goods, machine] = await Promise.all([
      account('651100', 'Logiciels'),
      account('445660', 'TVA déductible'),
      account('445200', 'TVA due intracommunautaire'),
      account('445280', 'TVA due, article 283-1'),
      account('607000', 'Marchandises'),
      account('215400', 'Matériel industriel'),
    ])
    const selfAssessed = async (n: string, charge: string, vatDue: string, base: number) => {
      const entry = await prisma.accountingEntry.create({
        data: {
          companyId: ids.other, journalId: journal.id, fiscalYearId: ids.otherFy, entryNumber: `BR-SA-${n}`, date: day('2026-05-31'),
          lines: {
            create: [
              { accountId: charge, accountFiscalYearId: ids.otherFy, debit: base },
              { accountId: deductible.id, accountFiscalYearId: ids.otherFy, debit: base / 5 },
              { accountId: vatDue, accountFiscalYearId: ids.otherFy, credit: base / 5 },
              { accountId: bank.id, accountFiscalYearId: ids.otherFy, credit: base },
            ],
          },
        },
      })
      await prisma.accountingEntry.update({ where: { id: entry.id }, data: { status: 'validated', entryNumber: `SA-${n}` } })
    }
    await selfAssessed('1', software.id, due.id, 1_000)
    await selfAssessed('2', goods.id, due2831.id, 5_000)
    context = await loadDeadlineContext(ids.other)
    expect(context.company.turnoverCentsByYear).toEqual({ 2026: 110_100_050 })
    // R3 residual: intra-Community acquisitions of goods (CGI art. 283, 2 bis), merchandise and a fixed asset, count too
    await selfAssessed('3', goods.id, due.id, 2_000)
    await selfAssessed('4', machine.id, due.id, 3_000)
    context = await loadDeadlineContext(ids.other)
    expect(context.company.turnoverCentsByYear).toEqual({ 2026: 110_600_050 })

    // CIBS art. A161-30: the months holding import VAT (44527), whose return is due on the 24th; none so far
    expect(context.company.importVatMonths).toEqual([])
    expect(context.company.siren).toMatch(/^\d{9}$/)
    const importDue = await account('445270', 'TVA due à l\u2019importation')
    await selfAssessed('5', goods.id, importDue.id, 4_000)
    context = await loadDeadlineContext(ids.other)
    expect(context.company.importVatMonths).toEqual(['2026-05'])
  })

  it('flags an approved year whose equity is below half the capital, and dates the decision and the restoration (C. com. L225-248)', async () => {
    const { loadDeadlineContext } = await import('../load-deadlines.service')
    const { computeDeadlines } = await import('../engine')
    await prisma.company.update({ where: { id: ids.company }, data: { shareCapital: 10_000 } })
    const journal = await prisma.journal.create({ data: { companyId: ids.company, code: 'OD', label: 'Opérations diverses' } })
    const account = (code: string, label: string) => prisma.account.create({ data: { companyId: ids.company, fiscalYearId: ids.fy2025, code, label } })
    const [capital, bank, rent] = await Promise.all([account('101300', 'Capital souscrit appelé versé'), account('512000', 'Banque'), account('613200', 'Locations immobilières')])
    // Capital of 10 000 €, a loss of 8 000 €: equity of 2 000 €, below half the capital (5 000 €)
    for (const [n, debit, credit, amount] of [['1', bank.id, capital.id, 10_000], ['2', rent.id, bank.id, 8_000]] as const) {
      const entry = await prisma.accountingEntry.create({
        data: {
          companyId: ids.company, journalId: journal.id, fiscalYearId: ids.fy2025, entryNumber: `BR-EQ-${n}`, date: day('2025-06-30'),
          lines: { create: [{ accountId: debit, accountFiscalYearId: ids.fy2025, debit: amount }, { accountId: credit, accountFiscalYearId: ids.fy2025, credit: amount }] },
        },
      })
      await prisma.accountingEntry.update({ where: { id: entry.id }, data: { status: 'validated', entryNumber: `EQ-${n}` } })
    }
    await prisma.accountsApproval.create({ data: { companyId: ids.company, fiscalYearId: ids.fy2025, details: {}, approvedOn: day('2026-06-20') } })
    const context = await loadDeadlineContext(ids.company)
    expect(context.approvals[ids.fy2025]).toMatchObject({ approvedOn: '2026-06-20', equityBelowHalfCapital: true })
    expect(context.approvals[ids.fy2026]).toBeUndefined()
    const deadlines = computeDeadlines({ ...context, from: '2026-01-01', to: '2028-12-31' })
    expect(deadlines.find((d) => d.id === 'capitaux-propres-decision:2025-12-31')?.legalDate).toBe('2026-10-20')
    expect(deadlines.find((d) => d.id === 'capitaux-propres-reconstitution:2025-12-31')?.legalDate).toBe('2028-12-31')
    // Approved after 11 March 2023: the capital reduction of al. 4, two exercices after the restoration deadline
    expect(context.approvals[ids.fy2025].capitalReductionBy).toBe('2030-12-31')

    // Restored above half the capital by a contribution booked in the same year: no alert
    const reserve = await account('106800', 'Autres réserves')
    const entry = await prisma.accountingEntry.create({
      data: {
        companyId: ids.company, journalId: journal.id, fiscalYearId: ids.fy2025, entryNumber: 'BR-EQ-3', date: day('2025-07-31'),
        lines: { create: [{ accountId: bank.id, accountFiscalYearId: ids.fy2025, debit: 3_000 }, { accountId: reserve.id, accountFiscalYearId: ids.fy2025, credit: 3_000 }] },
      },
    })
    await prisma.accountingEntry.update({ where: { id: entry.id }, data: { status: 'validated', entryNumber: 'EQ-3' } })
    expect((await loadDeadlineContext(ids.company)).approvals[ids.fy2025].equityBelowHalfCapital).toBe(false)
  })

  it('gives a company founded in July 2026 no deadline of a period before it, on the page, the dashboard and the late count (gap 207)', async () => {
    const young = await prisma.company.create({ data: { name: 'Jeune Pousse', slug: 'jeune-pousse', siren: '333333333', legalType: 'SAS', vatRegime: 'normal', corporateTaxRegime: 'simplified', foundationDate: day('2026-07-01') } })
    const first = await prisma.fiscalYear.create({ data: { companyId: young.id, year: 2027, startDate: day('2026-07-01'), endDate: day('2027-06-30') } })
    const { loadDeadlinesView, loadDeadlinesWidget } = await import('../load-deadlines.service')
    // Échéances page and the MCP deadlines tool (lib/mcp/deadline-tools.ts reads loadDeadlinesView)
    const page = await loadDeadlinesView(young.id, { fiscalYearId: first.id }, new Date('2026-07-25T09:00:00Z'))
    expect(page.deadlines.length).toBeGreaterThan(0)
    expect(page.deadlines.filter((d) => d.date < '2026-07-01')).toEqual([])
    expect(page.deadlines.find((d) => d.ruleId === 'tva-ca3')?.id).toBe('tva-ca3:2026-07')
    // Late: only the déclaration d'existence, due on 16 July (CGI art. 286, I, 1°), not a return of a month before the company
    expect(page.deadlines.filter((d) => d.date <= '2026-07-25').map((d) => d.id)).toEqual(['tva-existence:2026-07-01'])
    expect(page.late).toEqual({ count: 1, open: 1 })
    // Dashboard: from 15 days back, the CA3 of June 2026 (due in July) would show without the rule
    const widget = await loadDeadlinesWidget(young.id, new Date('2026-07-25T09:00:00Z'))
    expect(widget.deadlines.map((d) => d.id)).not.toContain('tva-ca3:2026-06')
    expect(widget.deadlines.filter((d) => d.date < '2026-07-01')).toEqual([])
  })

  it('answers 404 to a member of another company and 401 to an anonymous request', async () => {
    expect((await call('outsider', deadlinesRoute.GET, 'GET', `/api/deadlines?companyId=${ids.company}`)).status).toBe(404)
    expect((await call('outsider', settingsRoute.PUT, 'PUT', `/api/companies/${ids.company}/deadline-settings`, { id: ids.company }, SETTINGS)).status).toBe(404)
    expect((await call('anonymous', deadlinesRoute.GET, 'GET', `/api/deadlines?companyId=${ids.company}`)).status).toBe(401)
  })
})
