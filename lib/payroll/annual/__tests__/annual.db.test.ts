/**
 * The yearly and headcount-threshold payroll obligations against PostgreSQL
 * (session mocked, roles from member rows; skipped without the server), with
 * @kledg/law 0.36.0: the headcount of 2026 computed from 25 contracts of the
 * payroll, those of 2021 to 2025 read from the payroll settings, the OETH
 * bound and its contribution, the facts of the year saved (beneficiaries,
 * apprenticeship contract) by an accountant only and scoped by company, the
 * DOETH and the OPCO filing in the deadline calendar. Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('payroll_annual')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { contribution as disabledEmploymentContribution } from '@kledg/law/Travail_d5212_20'
import { cents, date, decimal, money } from '@kledg/law/valeurs'
import { minimumWage } from '@/lib/payroll/minimum-wage'
import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { AnnualPayrollView } from '../annual.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let route: Record<'GET' | 'PUT', Handler>

const USERS = {
  accountant: { id: 'u-annual-accountant', email: 'compta@annual.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-annual-viewer', email: 'viewer@annual.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-annual-outsider', email: 'other@annual.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS

let books: Books
let other: Books

function call(who: Who, method: 'GET' | 'PUT', path: string, body?: unknown, companyId = books.companyId) {
  state.user = { ...USERS[who] }
  return route[method](
    new NextRequest(`http://localhost${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
    { params: Promise.resolve({ id: companyId }) },
  )
}

const url = (companyId = books.companyId) => `/api/companies/${companyId}/payroll/annual`
const of = (view: AnnualPayrollView, id: string) => view.obligations.find((o) => o.id === id)!

describe.skipIf(!available)('annual payroll obligations (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('payroll_annual')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    route = (await import('@/app/api/companies/[id]/payroll/annual/route')) as unknown as typeof route
    books = await seedBooks(prisma, svc, { siren: '980000401', slug: 'annual-a' })
    other = await seedBooks(prisma, svc, { siren: '980000402', slug: 'annual-b' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SAS', foundationDate: new Date('2015-03-02T00:00:00Z') } })
    // 25 full-time employees all of 2026, and the headcounts of 2025 back to 2021 entered in the settings
    for (let i = 0; i < 25; i++) {
      const employee = await prisma.employee.create({ data: { companyId: books.companyId, firstName: `Salarié${i}`, lastName: 'Test' } })
      await prisma.employmentContract.create({ data: { companyId: books.companyId, employeeId: employee.id, kind: 'permanent', startDate: new Date('2026-01-01T00:00:00Z'), monthlyGross: '2500.00' } })
    }
    await prisma.payrollSettings.create({ data: { companyId: books.companyId, previousHeadcounts: [24, 24, 23, 22, 21] } })
    await seedMembership(prisma, USERS.accountant.id, books.companyId, 'accountant')
    await seedMembership(prisma, USERS.viewer.id, books.companyId, 'viewer')
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')
  }, 120_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('computes the headcount from the contracts and binds the OETH after five years at 20', async () => {
    const response = await call('accountant', 'GET', `${url()}?year=2026`)
    expect(response.status).toBe(200)
    const view = (await response.json()) as AnnualPayrollView
    expect(view.headcounts.slice(0, 3)).toEqual([
      { year: 2026, value: 25, from: 'payroll' },
      { year: 2025, value: 24, from: 'settings' },
      { year: 2024, value: 24, from: 'settings' },
    ])
    const oeth = of(view, 'oeth')
    expect(oeth.applies).toBe(true)
    // No beneficiary and no deduction: the contribution of D5212-20 is due whole.
    const wage = minimumWage('2026-12-31')
    const expected = cents(
      disabledEmploymentContribution({
        dateAppreciationIn: date('2026-12-31'),
        effectifAssujettissementIn: decimal(25),
        beneficiairesEmployesIn: decimal(0),
        smicHoraireIn: money(wage?.hourlyCents ?? 0),
        aucunBeneficiaireEmployeTroisAnsIn: false,
        aucunAccordL5212_8TroisAnsIn: false,
        contratsQuatreAnsIn: money(0),
      }).contribution,
    )
    expect(expected).toBeGreaterThan(0)
    expect(oeth.amountCents).toBe(expected)
    expect(oeth.deadlines[0].label).toContain('DSN d’avril 2027')
    // 25 employees: under the thresholds of 50 and 250
    expect(of(view, 'peec').applies).toBe(false)
    expect(of(view, 'csa').applies).toBe(false)
    expect(of(view, 'participation').applies).toBe(false)
  })

  it('saves the facts of the year for an accountant of the company only', async () => {
    const body = { year: 2026, facts: { disabledBeneficiaries: 2, apprenticeContracts: [{ employeeName: 'Léa Morel', startDate: '2026-09-01' }] } }
    expect((await call('viewer', 'PUT', url(), body)).status).toBe(403)
    expect((await call('outsider', 'GET', url())).status).toBe(404)
    expect((await call('accountant', 'PUT', url(), { year: 2026, facts: { disabledBeneficiaries: -1 } })).status).toBe(400)
    const saved = await call('accountant', 'PUT', url(), body)
    expect(saved.status).toBe(200)
    const view = (await saved.json()) as AnnualPayrollView
    expect(view.facts.disabledBeneficiaries).toBe(2)
    expect(of(view, 'oeth').amountCents).toBe(0)
    expect(of(view, 'apprentice-contract').deadlines).toEqual([{ date: '2026-09-07', label: 'Transmission à l’OPCO du contrat d’apprentissage de Léa Morel' }])
    expect(await prisma.payrollAnnualFacts.count({ where: { companyId: other.companyId } })).toBe(0)
  })

  it('puts the DOETH and the OPCO filing in the deadline calendar', async () => {
    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const context = await loadDeadlineContext(books.companyId)
    const annual = context.lawDated.filter((d) => d.ruleId.startsWith('paie-')).map((d) => [d.ruleId, d.legalDate])
    expect(annual).toEqual(expect.arrayContaining([['paie-oeth', '2027-05-15'], ['paie-contrat-apprentissage', '2026-09-07']]))
    const empty = await loadDeadlineContext(other.companyId)
    expect(empty.lawDated.filter((d) => d.ruleId.startsWith('paie-'))).toEqual([])
  })

  it('applies nothing to a company without employees', async () => {
    state.user = { ...USERS.outsider }
    const view = (await (await call('outsider', 'GET', `${url(other.companyId)}?year=2026`, undefined, other.companyId)).json()) as AnnualPayrollView
    for (const o of view.obligations) expect(o.applies, o.id).not.toBe(true)
    expect(view.deadlines).toEqual([])
  })
})
