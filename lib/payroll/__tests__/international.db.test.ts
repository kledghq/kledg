/**
 * The obligations of non-residents and of international operations against
 * PostgreSQL (session mocked, roles from member rows; skipped without the
 * server), with @kledg/law 0.33.0:
 * - an employee domiciled in Belgium: the 182 A withholding on the payslip
 *   instead of the PAS, and its 2494-SD in the deadlines (CGI art. 182 A,
 *   1671 A);
 * - stock options, free shares and BSPCE recorded, scoped by company and
 *   refused to a viewer, with their statement and 2494-BIS-SD (CGI art.
 *   182 A ter; CGI ann. III art. 38 septdecies);
 * - the international facts of the IS page saved, checked and dated (CGI
 *   art. 223 quinquies B, 242 sexies).
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('payroll_intl')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { EmployeeView } from '../manage-employees.service'
import type { PayPeriodView } from '../pay-period.service'
import type { EquityGainView } from '../equity-gains.service'
import type { CorporateTaxView } from '@/lib/corporate-tax/load-corporate-tax.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: {
  employees: Record<'GET' | 'POST' | 'PATCH', Handler>
  periods: Record<'PUT', Handler>
  gains: Record<'GET' | 'POST' | 'PATCH' | 'DELETE', Handler>
  isView: Record<'GET', Handler>
  isInputs: Record<'PUT', Handler>
}

const USERS = {
  accountant: { id: 'u-intl-accountant', email: 'compta@intl.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-intl-viewer', email: 'viewer@intl.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-intl-outsider', email: 'other@intl.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS

let books: Books
let other: Books

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown, companyId = books.companyId) {
  state.user = { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
    { params: Promise.resolve({ id: companyId }) },
  )
}

const base = (companyId = books.companyId) => `/api/companies/${companyId}`
const SETTINGS = { headcount: 1, accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null, paymentDate: null }

describe.skipIf(!available)('international obligations (PostgreSQL)', () => {
  let anaId = ''

  beforeAll(async () => {
    await prepareTestDatabase('payroll_intl')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      employees: (await import('@/app/api/companies/[id]/payroll/employees/route')) as unknown as typeof routes.employees,
      periods: (await import('@/app/api/companies/[id]/payroll/periods/route')) as unknown as typeof routes.periods,
      gains: (await import('@/app/api/companies/[id]/payroll/equity-gains/route')) as unknown as typeof routes.gains,
      isView: (await import('@/app/api/companies/[id]/corporate-tax/route')) as unknown as typeof routes.isView,
      isInputs: (await import('@/app/api/companies/[id]/corporate-tax/inputs/route')) as unknown as typeof routes.isInputs,
    }
    books = await seedBooks(prisma, svc, { siren: '980000301', slug: 'intl-a' })
    other = await seedBooks(prisma, svc, { siren: '980000302', slug: 'intl-b' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SAS', corporateTaxRegime: 'simplified', foundationDate: new Date('2020-01-06T00:00:00Z') } })
    await seedMembership(prisma, USERS.accountant.id, books.companyId, 'accountant')
    await seedMembership(prisma, USERS.viewer.id, books.companyId, 'viewer')
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')
  }, 120_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('saves the tax domicile abroad and refuses an invalid code', async () => {
    const created = await call('accountant', routes.employees.POST, 'POST', `${base()}/payroll/employees`, {
      firstName: 'Ana',
      lastName: 'Silva',
      jobTitle: null,
      taxCountry: 'BE',
      contract: { kind: 'permanent', executive: false, startDate: '2025-09-01', monthlyGrossCents: 500_000 },
    })
    expect(created.status).toBe(201)
    const ana = (await created.json()) as EmployeeView
    expect(ana.taxCountry).toBe('BE')
    anaId = ana.id
    const invalid = await call('accountant', routes.employees.POST, 'POST', `${base()}/payroll/employees`, { firstName: 'Eve', lastName: 'Blanc', jobTitle: null, taxCountry: 'Belgique', contract: { kind: 'permanent', executive: false, startDate: '2025-09-01', monthlyGrossCents: 100 } })
    expect(invalid.status).toBe(400)
  })

  it('withholds 182 A on the pay and dates its 2494-SD after the quarter', async () => {
    expect((await call('accountant', routes.periods.PUT, 'PUT', `${base()}/payroll/periods`, { month: '2026-01', settings: SETTINGS })).status).toBe(200)
    const response = await call('accountant', routes.periods.PUT, 'PUT', `${base()}/payroll/periods`, { month: '2026-02', settings: SETTINGS })
    expect(response.status).toBe(200)
    const view = (await response.json()) as PayPeriodView
    const slip = view.payslips[0]
    expect(slip.withholdingKind).toBe('non-resident')
    expect(slip.withholdingCents).toBeGreaterThan(0)
    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const context = await loadDeadlineContext(books.companyId)
    const ofAna = context.nonResidentWithholdings.filter((w) => w.beneficiaryId === `employee:${anaId}`).sort((a, b) => a.day.localeCompare(b.day))
    expect(ofAna.map((w) => w.day)).toEqual(['2026-01-31', '2026-02-28'])
    expect(ofAna[1].cents).toBe(slip.withholdingCents)
  })

  it('records equity gains, for an accountant of the company only', async () => {
    const body = { employeeId: anaId, beneficiaryName: 'Ana Silva', plan: 'bspce', acquiredOn: '2026-05-12', soldOn: '2026-05-20', gainCents: 3_000_000_000, nonResident: true }
    expect((await call('viewer', routes.gains.POST, 'POST', `${base()}/payroll/equity-gains`, body)).status).toBe(403)
    expect((await call('outsider', routes.gains.GET, 'GET', `${base()}/payroll/equity-gains`)).status).toBe(404)
    const foreign = await call('outsider', routes.gains.POST, 'POST', `${base(other.companyId)}/payroll/equity-gains`, body, other.companyId)
    expect(foreign.status).toBe(400)
    expect((await call('accountant', routes.gains.POST, 'POST', `${base()}/payroll/equity-gains`, { ...body, plan: 'free_shares' })).status).toBe(400) // no grant date
    const created = await call('accountant', routes.gains.POST, 'POST', `${base()}/payroll/equity-gains`, body)
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }

    const list = (await (await call('accountant', routes.gains.GET, 'GET', `${base()}/payroll/equity-gains`)).json()) as { gains: EquityGainView[] }
    expect(list.gains).toHaveLength(1)
    expect(list.gains[0]).toMatchObject({ id, gainCents: 3_000_000_000, plan: 'bspce' })
    expect(list.gains[0].obligations.withholding).toMatchObject({ withholdingCents: 384_000_000, dueDate: '2026-07-15' })
    expect(list.gains[0].obligations.statement?.dueDate).toBe('2027-03-01')

    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const context = await loadDeadlineContext(books.companyId)
    expect(context.lawDated.map((d) => [d.ruleId, d.legalDate])).toEqual(
      expect.arrayContaining([
        ['etats-gains-actions', '2027-03-01'],
        ['retenue-2494-bis', '2026-07-15'],
      ]),
    )

    const updated = await call('accountant', routes.gains.PATCH, 'PATCH', `${base()}/payroll/equity-gains`, { ...body, equityGainId: id, accountKeptElsewhere: true })
    expect(updated.status).toBe(200)
    const after = await loadDeadlineContext(books.companyId)
    expect(after.lawDated.some((d) => d.ruleId === 'retenue-2494-bis')).toBe(false)
    expect((await call('accountant', routes.gains.DELETE, 'DELETE', `${base()}/payroll/equity-gains?equityGainId=${id}`)).status).toBe(200)
    expect((await call('accountant', routes.gains.DELETE, 'DELETE', `${base()}/payroll/equity-gains?equityGainId=${id}`)).status).toBe(404)
  })

  it('saves the international facts of the IS page, checks them and dates their returns', async () => {
    const international = { heldByLargeEntity: true, overseasInvestments: [{ label: 'Navire', scheme: '217 undecies', leased: true }] }
    expect((await call('viewer', routes.isInputs.PUT, 'PUT', `${base()}/corporate-tax/inputs`, { fiscalYearId: books.fiscalYearId, international })).status).toBe(403)
    const invalid = await call('accountant', routes.isInputs.PUT, 'PUT', `${base()}/corporate-tax/inputs`, { fiscalYearId: books.fiscalYearId, international: { overseasInvestments: [{ label: 'X', scheme: '999' }] } })
    expect(invalid.status).toBe(400)
    expect((await call('accountant', routes.isInputs.PUT, 'PUT', `${base()}/corporate-tax/inputs`, { fiscalYearId: books.fiscalYearId, international })).status).toBe(200)

    const view = (await (await call('accountant', routes.isView.GET, 'GET', `${base()}/corporate-tax?fiscalYearId=${books.fiscalYearId}`)).json()) as CorporateTaxView
    expect(view.international).toEqual(international)
    expect(view.checks.map((c) => c.id)).toEqual(expect.arrayContaining(['transfer-pricing-return', 'overseas-investment']))

    const { loadInternationalDeadlines } = await import('@/lib/corporate-tax/international-deadlines.service')
    expect((await loadInternationalDeadlines(books.companyId)).map((d) => d.form)).toEqual(['2257-SD', '2083-SD'])
    expect(await loadInternationalDeadlines(other.companyId)).toEqual([])
    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const context = await loadDeadlineContext(books.companyId)
    expect(context.lawDated.filter((d) => d.ruleId === 'prix-transfert-2257' || d.ruleId === 'investissement-outre-mer').map((d) => [d.ruleId, d.legalDate])).toEqual([
      ['prix-transfert-2257', '2027-11-04'],
      ['investissement-outre-mer', '2027-05-04'],
    ])
  })
})
