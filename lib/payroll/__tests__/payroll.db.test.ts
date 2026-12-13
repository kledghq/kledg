/**
 * Payroll draft against PostgreSQL (session mocked, roles from member rows;
 * skipped without the server). A company with two employees in March 2026:
 * a non-cadre at 2 500 € and a cadre at 6 000 € (the payslips themselves are
 * checked by hand in compute-payslip.test.ts); a third hired on 15 March is
 * skipped (no prorated month in the draft).
 * - employees created and listed, scoped by company, refused to a viewer;
 * - the month computed, stored, computed again without duplicates;
 * - the payroll entry as an idempotent draft that balances, refused before
 *   the month is computed and outside an existing fiscal year.
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('payroll')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { EmployeeView } from '../manage-employees.service'
import type { PayPeriodView } from '../pay-period.service'
import type { PayrollEntryResult } from '../prepare-payroll-entry.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: { employees: Record<'GET' | 'POST', Handler>; periods: Record<'GET' | 'PUT', Handler>; entries: Record<'POST', Handler> }

const USERS = {
  accountant: { id: 'u-paie-accountant', email: 'compta@paie.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-paie-viewer', email: 'viewer@paie.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-paie-outsider', email: 'other@paie.test', name: 'Autre', role: 'user' },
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

const base = (companyId = books.companyId) => `/api/companies/${companyId}/payroll`
const SETTINGS = { hourlySmicCents: 1_202, headcount: 3, elevenOrMore: false, accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null }

const employee = (firstName: string, lastName: string, contract: Record<string, unknown>) => ({ firstName, lastName, jobTitle: null, contract: { kind: 'permanent', executive: false, startDate: '2025-09-01', ...contract } })

describe.skipIf(!available)('payroll draft (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('payroll')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      employees: (await import('@/app/api/companies/[id]/payroll/employees/route')) as unknown as typeof routes.employees,
      periods: (await import('@/app/api/companies/[id]/payroll/periods/route')) as unknown as typeof routes.periods,
      entries: (await import('@/app/api/companies/[id]/payroll/entries/route')) as unknown as typeof routes.entries,
    }
    books = await seedBooks(prisma, svc, { siren: '980000201', slug: 'paie-a' })
    other = await seedBooks(prisma, svc, { siren: '980000202', slug: 'paie-b' })
    await seedMembership(prisma, USERS.accountant.id, books.companyId, 'accountant')
    await seedMembership(prisma, USERS.viewer.id, books.companyId, 'viewer')
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')
  }, 120_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('creates employees with their contract, for an accountant only', async () => {
    const created = await call('accountant', routes.employees.POST, 'POST', `${base()}/employees`, employee('Alice', 'Martin', { monthlyGrossCents: 250_000 }))
    expect(created.status).toBe(201)
    const alice = (await created.json()) as EmployeeView
    expect(alice.contracts).toEqual([expect.objectContaining({ kind: 'permanent', executive: false, startDate: '2025-09-01', endDate: null, monthlyGrossCents: 250_000, workingTimeShare: 1, withholdingRateBp: null })])
    expect((await call('accountant', routes.employees.POST, 'POST', `${base()}/employees`, employee('Bruno', 'Durand', { executive: true, monthlyGrossCents: 600_000, withholdingRateBp: 1_000 }))).status).toBe(201)
    expect((await call('accountant', routes.employees.POST, 'POST', `${base()}/employees`, employee('Chloé', 'Petit', { kind: 'fixed_term', startDate: '2026-03-15', endDate: '2026-09-14', monthlyGrossCents: 200_000 }))).status).toBe(201)

    expect((await call('viewer', routes.employees.POST, 'POST', `${base()}/employees`, employee('Denis', 'Roux', { monthlyGrossCents: 1 }))).status).toBe(403)
    expect((await call('viewer', routes.employees.GET, 'GET', `${base()}/employees`)).status).toBe(403)
    expect((await call('outsider', routes.employees.GET, 'GET', `${base()}/employees`)).status).toBe(404)

    const invalid = await call('accountant', routes.employees.POST, 'POST', `${base()}/employees`, employee('Eve', 'Blanc', { monthlyGrossCents: 100, endDate: '2026-01-01' }))
    expect(invalid.status).toBe(400)
    expect(((await invalid.json()) as { error: string }).error).toMatch(/Un CDI n’a pas de date de fin/)

    const list = (await (await call('accountant', routes.employees.GET, 'GET', `${base()}/employees`)).json()) as { employees: EmployeeView[] }
    expect(list.employees.map((e) => e.lastName)).toEqual(['Durand', 'Martin', 'Petit'])
  })

  it('refuses the payroll entry of a month never computed', async () => {
    const response = await call('accountant', routes.entries.POST, 'POST', `${base()}/entries`, { month: '2026-03' })
    expect(response.status).toBe(409)
    expect(((await response.json()) as { error: string }).error).toMatch(/n’a pas été calculée/)
  })

  it('computes the month, skips a contract that starts within it, and computes again without duplicates', async () => {
    const response = await call('accountant', routes.periods.PUT, 'PUT', `${base()}/periods`, { month: '2026-03', settings: SETTINGS })
    expect(response.status).toBe(200)
    const view = (await response.json()) as PayPeriodView
    expect(view.payslips.map((p) => [p.employeeName, p.grossCents])).toEqual([
      ['Bruno Durand', 600_000],
      ['Alice Martin', 250_000],
    ])
    expect(view.skipped).toEqual([expect.objectContaining({ employeeName: 'Chloé Petit' })])
    const alice = view.payslips[1]
    expect(alice.employeeContributionsCents).toBe(52_101)
    expect(alice.employerCostCents).toBe(310_775)
    expect(alice.lines.find((l) => l.key === 'maladie')?.sources[0].label).toBe('CSS, art. D242-3')

    await call('accountant', routes.periods.PUT, 'PUT', `${base()}/periods`, { month: '2026-03', settings: { ...SETTINGS, accidentRateBp: 100 } })
    expect(await prisma.payslip.count({ where: { companyId: books.companyId } })).toBe(2)
    const reloaded = (await (await call('accountant', routes.periods.GET, 'GET', `${base()}/periods?month=2026-03`)).json()) as PayPeriodView
    expect(reloaded.settings).toEqual({ ...SETTINGS, accidentRateBp: 100 })
    expect(reloaded.payslips[1].lines.find((l) => l.key === 'atmp')?.employerCents).toBe(2_500)

    expect((await call('viewer', routes.periods.GET, 'GET', `${base()}/periods?month=2026-03`)).status).toBe(403)
    const before = await call('accountant', routes.periods.PUT, 'PUT', `${base()}/periods`, { month: '2025-12', settings: SETTINGS })
    expect(before.status).toBe(400)
  })

  it('prepares the payroll entry as an idempotent draft that balances', async () => {
    const first = await call('accountant', routes.entries.POST, 'POST', `${base()}/entries`, { month: '2026-03' })
    expect(first.status).toBe(201)
    const result = (await first.json()) as PayrollEntryResult
    expect(result.status).toBe('created')
    expect(result.reference).toBe('PAIE-2026-03')

    const entry = await prisma.accountingEntry.findFirstOrThrow({ where: { companyId: books.companyId, reference: 'PAIE-2026-03' }, select: { status: true, date: true, lines: { select: { debit: true, credit: true, account: { select: { code: true } } } } } })
    expect(entry.status).toBe('draft')
    expect(entry.date.toISOString().slice(0, 10)).toBe('2026-03-31')
    const sum = (k: 'debit' | 'credit') => entry.lines.reduce((s, l) => s + Math.round(Number(l[k]) * 100), 0)
    expect(sum('debit')).toBe(sum('credit'))
    const codes = entry.lines.map((l) => l.account.code)
    for (const root of ['6411', '6451', '6453', '421', '431', '437', '4421']) expect(codes.some((c) => c.startsWith(root)), root).toBe(true)

    const again = (await (await call('accountant', routes.entries.POST, 'POST', `${base()}/entries`, { month: '2026-03' })).json()) as PayrollEntryResult
    expect(again.status).toBe('unchanged')
    expect(await prisma.accountingEntry.count({ where: { companyId: books.companyId, reference: 'PAIE-2026-03' } })).toBe(1)

    const view = (await (await call('accountant', routes.periods.GET, 'GET', `${base()}/periods?month=2026-03`)).json()) as PayPeriodView
    expect(view.draft).toEqual(expect.objectContaining({ reference: 'PAIE-2026-03', status: 'draft' }))
  })

  it('needs a fiscal year containing the end of the month', async () => {
    await call('accountant', routes.periods.PUT, 'PUT', `${base()}/periods`, { month: '2027-01', settings: SETTINGS })
    const response = await call('accountant', routes.entries.POST, 'POST', `${base()}/entries`, { month: '2027-01' })
    expect(response.status).toBe(404)
    expect(((await response.json()) as { error: string }).error).toMatch(/Aucun exercice ne contient le 31\/01\/2027/)
  })
})
