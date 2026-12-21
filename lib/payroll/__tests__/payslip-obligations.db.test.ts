/**
 * The obligations of the payslip against PostgreSQL (session mocked, skipped
 * without the server), through the routes of the payroll page:
 * - the collective health cover of the settings (CSS art. L911-7) on the
 *   payslip, and the waiver of an employee with its proof (R242-1-6, D911-2);
 * - a work stoppage certified within 48 hours and the employer's sick pay
 *   (C. trav. art. L1226-1, D1226-1 to D1226-5) on the stoppage and the pay;
 * - transport passes refunded at half (R3261-1) and intéressement with its
 *   forfait social (CSS art. L137-15), outside the gross;
 * - the indemnity of a rupture conventionnelle and its employer contribution
 *   (L242-1, II, 7°; L137-12) at the end of a contract;
 * - the employer contribution on free shares (L137-13) and the employee
 *   contribution on the gain (L137-14).
 * Amounts are those @kledg/law returns. Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('payslip_obligations')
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
import type { WorkStoppageView } from '../dsn/dsn-events.service'
import type { EquityGainView } from '../equity-gains.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: {
  employees: Record<'GET' | 'POST' | 'PATCH', Handler>
  periods: Record<'GET' | 'PUT', Handler>
  elements: Record<'PUT', Handler>
  settings: Record<'GET' | 'PUT', Handler>
  stoppages: Record<'GET' | 'POST' | 'PATCH', Handler>
  equity: Record<'GET' | 'POST', Handler>
}

const USER = { id: 'u-payslip-obligations', email: 'compta@obligations.test', name: 'Comptable', role: 'user' }
let books: Books

function call(handler: Handler, method: string, path: string, body?: unknown) {
  state.user = { ...USER }
  return handler(
    new NextRequest(`http://localhost${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
    { params: Promise.resolve({ id: books.companyId }) },
  )
}

const base = () => `/api/companies/${books.companyId}/payroll`
const SETTINGS = { headcount: 15, accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null, paymentDate: null }
const compute = async (month: string) => {
  const response = await call(routes.periods.PUT, 'PUT', `${base()}/periods`, { month, settings: SETTINGS })
  expect(response.status, await response.clone().text()).toBe(200)
  return (await response.json()) as PayPeriodView
}
const employee = (firstName: string, lastName: string, contract: Record<string, unknown>, identity: Record<string, unknown> = {}) => ({ firstName, lastName, jobTitle: null, ...identity, contract: { kind: 'permanent', executive: false, ...contract } })

describe.skipIf(!available)('payslip obligations (PostgreSQL)', () => {
  let aliceContract = ''
  let brunoContract = ''

  beforeAll(async () => {
    await prepareTestDatabase('payslip_obligations')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      employees: (await import('@/app/api/companies/[id]/payroll/employees/route')) as unknown as typeof routes.employees,
      periods: (await import('@/app/api/companies/[id]/payroll/periods/route')) as unknown as typeof routes.periods,
      elements: (await import('@/app/api/companies/[id]/payroll/elements/route')) as unknown as typeof routes.elements,
      settings: (await import('@/app/api/companies/[id]/payroll/settings/route')) as unknown as typeof routes.settings,
      stoppages: (await import('@/app/api/companies/[id]/payroll/stoppages/route')) as unknown as typeof routes.stoppages,
      equity: (await import('@/app/api/companies/[id]/payroll/equity-gains/route')) as unknown as typeof routes.equity,
    }
    books = await seedBooks(prisma, svc, { siren: '980000231', slug: 'paie-obligations' })
    await seedMembership(prisma, USER.id, books.companyId, 'accountant')
  }, 120_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('records the health cover of the company and an employee’s waiver with its proof', async () => {
    const saved = await call(routes.settings.PUT, 'PUT', `${base()}/settings`, { previousHeadcounts: [15, 14], healthCoverMonthlyCents: 6_000, healthCoverEmployerCents: 3_000, healthCoverAct: 'unilateral' })
    expect(saved.status).toBe(200)
    expect((await saved.json()) as PayrollSettingsView).toMatchObject({ healthCoverMonthlyCents: 6_000, healthCoverEmployerCents: 3_000, healthCoverAct: 'unilateral' })
    // Saved again without the health cover (an older client): it stays.
    const again = (await (await call(routes.settings.PUT, 'PUT', `${base()}/settings`, { previousHeadcounts: [15, 14] })).json()) as PayrollSettingsView
    expect(again.healthCoverMonthlyCents).toBe(6_000)
    expect((await call(routes.settings.PUT, 'PUT', `${base()}/settings`, { healthCoverMonthlyCents: 6_000, healthCoverEmployerCents: 7_000 })).status).toBe(400)

    const alice = (await (await call(routes.employees.POST, 'POST', `${base()}/employees`, employee('Alice', 'Martin', { startDate: '2020-01-01', monthlyGrossCents: 300_000 }))).json()) as EmployeeView
    aliceContract = alice.contracts[0].id
    const created = await call(
      routes.employees.POST,
      'POST',
      `${base()}/employees`,
      employee('Bruno', 'Durand', { startDate: '2026-01-01', monthlyGrossCents: 250_000 }, { healthCoverWaiver: 'other_collective_cover', healthCoverWaiverProof: true, healthCoverWaiverUntil: null }),
    )
    expect(created.status).toBe(201)
    const bruno = (await created.json()) as EmployeeView
    brunoContract = bruno.contracts[0].id
    expect(bruno.healthCoverWaiver).toEqual({ kind: 'other_collective_cover', proofGiven: true, providedByAct: false, until: null })

    const list = (await (await call(routes.employees.GET, 'GET', `${base()}/employees`)).json()) as { employees: EmployeeView[] }
    const listed = list.employees.find((e) => e.lastName === 'Durand')!
    expect(listed.healthCoverWaiverCheck).toMatchObject({ allowed: true, rule: 'D911-2' })
    expect(list.employees.find((e) => e.lastName === 'Martin')!.healthCoverWaiver).toBeNull()
  })

  it('puts the health cover on the payslip of a covered employee only', async () => {
    const january = await compute('2026-01')
    const alice = january.payslips.find((p) => p.employeeName === 'Alice Martin')!
    const mutuelle = alice.lines.find((l) => l.key === 'mutuelle')!
    expect(mutuelle).toMatchObject({ collector: 'sante', employeeCents: 3_000, employerCents: 3_000 })
    const bruno = january.payslips.find((p) => p.employeeName === 'Bruno Durand')!
    expect(bruno.lines.find((l) => l.key === 'mutuelle')).toBeUndefined()
    expect(bruno.notes.join(' ')).toMatch(/D911-2/)
    await compute('2026-02')
  })

  it('computes the sick pay of a stoppage certified within 48 hours, on the stoppage and on the pay', async () => {
    const created = await call(routes.stoppages.POST, 'POST', `${base()}/stoppages`, { contractId: aliceContract, reason: '01', lastWorkedDay: '2026-03-09', expectedEndDate: '2026-03-20', knownOn: '2026-03-10' })
    expect(created.status).toBe(201)
    const stoppage = (await created.json()) as WorkStoppageView
    expect(stoppage.certifiedWithin48Hours).toBe(true)
    expect(stoppage.sickPay).toMatchObject({ entitled: true, enoughService: true, waitingDays: 7, daysAt90: 4 }) // 11 days off from 10 March, 7 of waiting (D1226-3)

    // A late certificate: no sick pay (C. trav. art. L1226-1).
    const late = (await (await call(routes.stoppages.PATCH, 'PATCH', `${base()}/stoppages`, { stoppageId: stoppage.id, certifiedWithin48Hours: false })).json()) as WorkStoppageView
    expect(late.sickPay).toMatchObject({ entitled: false, guaranteeCents: 0 })
    await call(routes.stoppages.PATCH, 'PATCH', `${base()}/stoppages`, { stoppageId: stoppage.id, certifiedWithin48Hours: true })
    const listed = (await (await call(routes.stoppages.GET, 'GET', `${base()}/stoppages`)).json()) as { stoppages: WorkStoppageView[] }
    const guarantee = listed.stoppages[0].sickPay!.guaranteeCents
    expect(guarantee).toBeGreaterThan(0)

    // March: the daily allowances, the transport passes and an intéressement.
    const elements = await call(routes.elements.PUT, 'PUT', `${base()}/elements`, { month: '2026-03', contractId: aliceContract, elements: { absenceDays: 12, sickAllowancesCents: 15_000, transportPassCostCents: 8_640, incentiveBonusCents: 100_000 } })
    expect(elements.status).toBe(200)
    const march = await compute('2026-03')
    const alice = march.payslips.find((p) => p.employeeName === 'Alice Martin')!
    const topUp = alice.items.find((i) => i.key === 'maintien-salaire')!
    expect(topUp.amountCents).toBe(guarantee - 15_000)
    expect(alice.exemptItems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'remboursement-transport', amountCents: 4_320, account: '6414' }),
        expect.objectContaining({ key: 'interessement', amountCents: 100_000, account: '6414' }),
      ]),
    )
    // Under 50 employees, no forfait social on the intéressement (CSS art. L137-15).
    expect(alice.lines.find((l) => l.key === 'forfait-social-interessement')).toBeUndefined()
    expect(march.contracts.find((c) => c.contractId === aliceContract)?.elements).toMatchObject({ sickAllowancesCents: 15_000, transportPassCostCents: 8_640, incentiveBonusCents: 100_000 })
  })

  it('pays the indemnity of a rupture conventionnelle with its employer contribution at the end of the contract', async () => {
    const ended = await call(routes.employees.PATCH, 'PATCH', `${base()}/employees`, { employeeId: (await prisma.employmentContract.findUniqueOrThrow({ where: { id: brunoContract }, select: { employeeId: true } })).employeeId, contract: { contractId: brunoContract, endDate: '2026-04-30', endReason: '059' } })
    expect(ended.status, await ended.clone().text()).toBe(200)
    const saved = await call(routes.elements.PUT, 'PUT', `${base()}/elements`, {
      month: '2026-04',
      contractId: brunoContract,
      elements: { terminationIndemnityCents: 500_000, terminationConventionalCents: 500_000, terminationPensionEntitled: false, terminationKind: 'agreed_termination' },
    })
    expect(saved.status).toBe(200)
    expect(((await saved.json()) as { elements: unknown }).elements).toMatchObject({ terminationConventionalCents: 500_000, terminationPensionEntitled: false })
    const april = await compute('2026-04')
    const bruno = april.payslips.find((p) => p.employeeName === 'Bruno Durand')!
    expect(bruno.exemptItems).toEqual([expect.objectContaining({ key: 'indemnite-rupture-exoneree', amountCents: 500_000 })])
    expect(bruno.lines.find((l) => l.key === 'contribution-patronale-rupture')).toMatchObject({ employerCents: 200_000 })
    // CGI art. 80 duodecies and CSS art. L136-1-1, III, 5°, from @kledg/law: wholly not taxable, the conventional amount out of the CSG base.
    expect(bruno.notes.some((n) => /5\s000\s€ non imposables et 0\s€ imposables/.test(n))).toBe(true)
  })

  it('computes the employer contribution on free shares and the employee contribution on the gain', async () => {
    const created = await call(routes.equity.POST, 'POST', `${base()}/equity-gains`, {
      beneficiaryName: 'Alice Martin',
      plan: 'free_shares',
      grantedOn: '2024-06-01',
      acquiredOn: '2026-06-01',
      gainCents: 1_000_000,
      contributionValueCents: 1_000_000,
      gainTaxedAsSalary: true,
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const { gains } = (await (await call(routes.equity.GET, 'GET', `${base()}/equity-gains`)).json()) as { gains: EquityGainView[] }
    const gain = gains[0]
    expect(gain.obligations.employerContribution).toMatchObject({ eligibleCompany: false, exemptCents: 0, baseCents: 1_000_000, dueMonth: '2026-07-01' })
    expect(gain.obligations.employerContribution!.contributionCents).toBe(Math.round((1_000_000 * gain.obligations.employerContribution!.rateBp) / 10_000))
    expect(gain.obligations.employeeContribution).toMatchObject({ rateBp: 1_000, contributionCents: 100_000 })
    expect(gain.summary.join(' ')).toMatch(/Contribution patronale/)
  })
})
