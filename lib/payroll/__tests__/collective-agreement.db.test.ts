/**
 * The collective agreement against PostgreSQL (session mocked, skipped without the server), through the routes of the
 * payroll page (PAY-COLLECTIVE-AGREEMENT): the IDCC of the main activity in the settings, the default of a new
 * contract; the classification of a contract; the minimum wage of IDCC 1486 checked on the payslip computed and kept
 * in its detail; the payslip PDF naming the agreement; the conventional notice of the end of a contract. Fictitious
 * data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('collective_agreement')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { EmployeeView } from '../manage-employees.service'
import type { PayPeriodView } from '../pay-period.service'
import type { PayrollSettingsView } from '../payroll-settings.service'
import type { EndOfContractView } from '../end-of-contract-documents.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: {
  employees: Record<'GET' | 'POST' | 'PATCH', Handler>
  periods: Record<'GET' | 'PUT', Handler>
  settings: Record<'GET' | 'PUT', Handler>
  endOfContract: Record<'GET', Handler>
}

const USER = { id: 'u-collective-agreement', email: 'compta@ccn.test', name: 'Comptable', role: 'user' }
let books: Books

function call(handler: Handler, method: string, path: string, body?: unknown) {
  state.user = { ...USER }
  return handler(
    new NextRequest(`http://localhost${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
    { params: Promise.resolve({ id: books.companyId }) },
  )
}

const base = () => `/api/companies/${books.companyId}/payroll`
const SETTINGS = { headcount: 3, accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null, paymentDate: null }

describe.skipIf(!available)('collective agreement (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('collective_agreement')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      employees: (await import('@/app/api/companies/[id]/payroll/employees/route')) as unknown as typeof routes.employees,
      periods: (await import('@/app/api/companies/[id]/payroll/periods/route')) as unknown as typeof routes.periods,
      settings: (await import('@/app/api/companies/[id]/payroll/settings/route')) as unknown as typeof routes.settings,
      endOfContract: (await import('@/app/api/companies/[id]/payroll/end-of-contract/route')) as unknown as typeof routes.endOfContract,
    }
    books = await seedBooks(prisma, svc, { siren: '980000241', slug: 'paie-ccn' })
    await seedMembership(prisma, USER.id, books.companyId, 'accountant')
  }, 120_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('checks the minimum wage of the agreement of the main activity on the payslip', async () => {
    const saved = await call(routes.settings.PUT, 'PUT', `${base()}/settings`, { idcc: '1486' })
    expect(saved.status).toBe(200)
    expect(((await saved.json()) as PayrollSettingsView).idcc).toBe('1486')
    expect((await call(routes.settings.PUT, 'PUT', `${base()}/settings`, { idcc: '14860' })).status).toBe(400)

    // A contract created without IDCC takes the company's; its classification is set on the contract.
    const created = await call(routes.employees.POST, 'POST', `${base()}/employees`, { firstName: 'Alice', lastName: 'Martin', jobTitle: 'Consultante', contract: { kind: 'permanent', executive: true, startDate: '2014-01-01', monthlyGrossCents: 200_000, agreementCategory: 'ic', agreementCoefficient: 130 } })
    expect(created.status, await created.clone().text()).toBe(201)
    const alice = (await created.json()) as EmployeeView
    expect(alice.contracts[0]).toMatchObject({ idcc: '1486', agreementCategory: 'ic', agreementCoefficient: 130, agreementLevel: null, workingTimeArrangement: null })
    expect((await call(routes.employees.PATCH, 'PATCH', `${base()}/employees`, { employeeId: alice.id, contract: { contractId: alice.contracts[0].id, agreementCategory: 'x' } })).status).toBe(400)

    const response = await call(routes.periods.PUT, 'PUT', `${base()}/periods`, { month: '2026-01', settings: SETTINGS })
    expect(response.status, await response.clone().text()).toBe(200)
    const payslip = ((await response.json()) as PayPeriodView).payslips[0]
    expect(payslip.agreement).toMatchObject({ idcc: '1486', held: true, classification: 'Ingénieurs et cadres, coefficient 130', minimum: { minimumCents: 285_000, payCents: 200_000, shortfallCents: 85_000 } })
    expect(payslip.notes.join(' ')).toMatch(/il manque 850\s€ par mois/)
    // Kept in the detail of the payslip.
    const reloaded = (await (await call(routes.periods.GET, 'GET', `${base()}/periods?month=2026-01`)).json()) as PayPeriodView
    expect(reloaded.payslips[0].agreement?.minimum?.shortfallCents).toBe(85_000)
  })

  it('gives the conventional notice and names the agreement at the end of the contract', async () => {
    const list = (await (await call(routes.employees.GET, 'GET', `${base()}/employees`)).json()) as { employees: EmployeeView[] }
    const alice = list.employees[0]
    const ended = await call(routes.employees.PATCH, 'PATCH', `${base()}/employees`, { employeeId: alice.id, contract: { contractId: alice.contracts[0].id, endDate: '2026-04-30', endReason: '020', endNotifiedOn: '2026-01-30', noticeStartDate: '2026-02-01' } })
    expect(ended.status, await ended.clone().text()).toBe(200)
    const view = (await (await call(routes.endOfContract.GET, 'GET', `${base()}/end-of-contract?contractId=${alice.contracts[0].id}`)).json()) as EndOfContractView
    expect(view.agreement).toMatchObject({ idcc: '1486', held: true, url: 'https://www.legifrance.gouv.fr/conv_coll/id/KALICONT000005635173', classification: 'Ingénieurs et cadres, coefficient 130' })
    // Ingénieurs et cadres: 3 months (CCN art. 4.2), from 1 February to 30 April.
    expect(view.agreementNotice).toMatchObject({ computed: true, noticeDue: true, months: 3, endsOn: '2026-04-30' })
  })
})
