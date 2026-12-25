/**
 * Payroll against PostgreSQL (session mocked, roles from member rows;
 * skipped without the server). A company with two employees from January
 * 2026: a non-cadre at 2 500 € and a cadre at 6 000 € (the payslips
 * themselves are checked by hand in compute-payslip.test.ts); a third hired
 * on 15 March is paid for 17 days.
 * - employees created, listed and changed, scoped by company, refused to a
 *   viewer;
 * - months computed in order, with the year to date carried over, computed
 *   again without duplicates, closed, and refused once closed;
 * - pay elements saved and used;
 * - the payroll entry as an idempotent draft that balances, refused before
 *   the month is computed;
 * - the DSN of a month exported, and past DSN imported as closed months.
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
import type { DsnImportResult } from '../dsn/dsn.service'
import * as Travail_l6241_1_1 from '@kledg/law/Travail_l6241_1_1'
import * as Travail_l6241_2 from '@kledg/law/Travail_l6241_2'
import { cents, date, money } from '@kledg/law/valeurs'
import { computePayslip, type YearToDate } from '../compute-payslip'
import { writeDsn, type DsnInput } from '../dsn/write-dsn'
import { formatEuros } from '@/lib/utils/law-format'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: {
  endOfContract: Record<'GET', Handler>
  employees: Record<'GET' | 'POST' | 'PATCH', Handler>
  periods: Record<'GET' | 'PUT' | 'DELETE', Handler>
  close: Record<'POST', Handler>
  elements: Record<'PUT', Handler>
  entries: Record<'POST', Handler>
  dsn: Record<'GET' | 'POST', Handler>
  settings: Record<'GET' | 'PUT', Handler>
  payslips: Record<'GET', Handler>
  months: Record<'GET', Handler>
  reopen: Record<'POST', Handler>
  stoppages: Record<'GET' | 'POST' | 'PATCH' | 'DELETE', Handler>
  signals: Record<'GET', Handler>
}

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
const SETTINGS: { headcount: number; accidentRateBp: number; mobilityRateBp: number; mobilityPopulation: number | null; paymentDate: string | null; paymentMethod: 'transfer' | 'cheque' | 'cash' } = { headcount: 3, accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null, paymentDate: null, paymentMethod: 'transfer' }
const compute = (month: string, settings = SETTINGS) => call('accountant', routes.periods.PUT, 'PUT', `${base()}/periods`, { month, settings })

const employee = (firstName: string, lastName: string, contract: Record<string, unknown>, identity: Record<string, unknown> = {}) => ({ firstName, lastName, jobTitle: null, ...identity, contract: { kind: 'permanent', executive: false, startDate: '2025-09-01', ...contract } })

describe.skipIf(!available)('payroll (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('payroll')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      employees: (await import('@/app/api/companies/[id]/payroll/employees/route')) as unknown as typeof routes.employees,
      periods: (await import('@/app/api/companies/[id]/payroll/periods/route')) as unknown as typeof routes.periods,
      entries: (await import('@/app/api/companies/[id]/payroll/entries/route')) as unknown as typeof routes.entries,
      close: (await import('@/app/api/companies/[id]/payroll/periods/close/route')) as unknown as typeof routes.close,
      elements: (await import('@/app/api/companies/[id]/payroll/elements/route')) as unknown as typeof routes.elements,
      dsn: (await import('@/app/api/companies/[id]/payroll/dsn/route')) as unknown as typeof routes.dsn,
      settings: (await import('@/app/api/companies/[id]/payroll/settings/route')) as unknown as typeof routes.settings,
      payslips: (await import('@/app/api/companies/[id]/payroll/payslips/route')) as unknown as typeof routes.payslips,
      months: (await import('@/app/api/companies/[id]/payroll/months/route')) as unknown as typeof routes.months,
      reopen: (await import('@/app/api/companies/[id]/payroll/periods/reopen/route')) as unknown as typeof routes.reopen,
      stoppages: (await import('@/app/api/companies/[id]/payroll/stoppages/route')) as unknown as typeof routes.stoppages,
      signals: (await import('@/app/api/companies/[id]/payroll/dsn/signals/route')) as unknown as typeof routes.signals,
      endOfContract: (await import('@/app/api/companies/[id]/payroll/end-of-contract/route')) as unknown as typeof routes.endOfContract,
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
    const created = await call('accountant', routes.employees.POST, 'POST', `${base()}/employees`, employee('Alice', 'Martin', { monthlyGrossCents: 250_000 }, { nir: '2 85 03 75 112 345', birthDate: '1985-03-02' }))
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
    expect(((await invalid.json()) as { error: string }).error).toMatch(/Un CDI ou un mandat n’a de date de fin qu’à sa rupture/)
    const sameNir = await call('accountant', routes.employees.POST, 'POST', `${base()}/employees`, employee('Eve', 'Blanc', { monthlyGrossCents: 100 }, { nir: '2850375112345' }))
    expect(sameNir.status).toBe(409)
    expect(alice.nir).toBe('2850375112345')

    const list = (await (await call('accountant', routes.employees.GET, 'GET', `${base()}/employees`)).json()) as { employees: EmployeeView[] }
    expect(list.employees.map((e) => e.lastName)).toEqual(['Durand', 'Martin', 'Petit'])
  })

  it('refuses the payroll entry of a month never computed', async () => {
    const response = await call('accountant', routes.entries.POST, 'POST', `${base()}/entries`, { month: '2026-03' })
    expect(response.status).toBe(409)
    expect(((await response.json()) as { error: string }).error).toMatch(/n’a pas été calculée/)
  })

  it('computes the months in order and carries the year to date', async () => {
    const march = await compute('2026-03')
    expect(march.status).toBe(409)
    expect(((await march.json()) as { error: string }).error).toMatch(/Calculez ou importez d’abord la paie de 2026-02/)
    expect((await compute('2025-12')).status).toBe(400)

    expect((await compute('2026-01')).status).toBe(200)
    expect((await compute('2026-02')).status).toBe(200)
    const response = await compute('2026-03')
    expect(response.status).toBe(200)
    const view = (await response.json()) as PayPeriodView
    expect(view.status).toBe('open')
    expect(view.dsnDeadline).toMatchObject({ dueDate: '2026-04-15', deadline: '2026-04-15' })
    expect(view.payslips.map((p) => [p.employeeName, p.grossCents])).toEqual([
      ['Bruno Durand', 600_000],
      ['Alice Martin', 250_000],
      ['Chloé Petit', 109_677], // 2 000 x 17 / 31
    ])
    const alice = view.payslips[1]
    expect(alice.employeeContributionsCents).toBe(52_101)
    expect(alice.employerCostCents).toBe(310_715) // dialogue social included, taxe d’apprentissage at its part principale
    expect(alice.socialNetCents).toBe(197_899)
    expect(alice.paymentDate).toBe('2026-03-31') // no payment date: the last day of the month
    expect(alice.yearToDate.grossCents).toBe(750_000)
    expect(alice.lines.find((l) => l.key === 'maladie')?.sources[0].label).toBe('CSS, art. D242-3')
    expect(view.payslips[2].daysEmployed).toBe(17)

    await compute('2026-03', { ...SETTINGS, accidentRateBp: 100, paymentDate: '2026-04-02' })
    expect(await prisma.payslip.count({ where: { companyId: books.companyId, payrollPeriod: { month: new Date('2026-03-01T00:00:00Z') } } })).toBe(3)
    const reloaded = (await (await call('accountant', routes.periods.GET, 'GET', `${base()}/periods?month=2026-03`)).json()) as PayPeriodView
    expect(reloaded.settings).toEqual({ ...SETTINGS, accidentRateBp: 100, paymentDate: '2026-04-02' })
    expect(reloaded.payslips[1].paymentDate).toBe('2026-04-02')
    expect((await compute('2026-03', { ...SETTINGS, paymentDate: '2026-05-02' })).status).toBe(400) // paid in its month or the next
    expect(reloaded.payslips[1].lines.find((l) => l.key === 'atmp')?.employerCents).toBe(2_500)

    expect((await call('viewer', routes.periods.GET, 'GET', `${base()}/periods?month=2026-03`)).status).toBe(403)
    // February is followed by March: it no longer changes
    expect((await compute('2026-02')).status).toBe(409)
  })

  it('uses the pay elements of the month', async () => {
    const view = (await (await call('accountant', routes.periods.GET, 'GET', `${base()}/periods?month=2026-03`)).json()) as PayPeriodView
    const contractId = view.contracts.find((c) => c.employeeName === 'Alice Martin')!.contractId
    const saved = await call('accountant', routes.elements.PUT, 'PUT', `${base()}/elements`, { month: '2026-03', contractId, elements: { bonusCents: 20_000, advanceCents: 30_000 } })
    expect(saved.status).toBe(200)
    const after = (await (await compute('2026-03')).json()) as PayPeriodView
    const alice = after.payslips.find((p) => p.employeeName === 'Alice Martin')!
    expect(alice.grossCents).toBe(270_000)
    expect(alice.advanceCents).toBe(30_000)
    expect(after.contracts.find((c) => c.contractId === contractId)?.elements.bonusCents).toBe(20_000)
    expect((await call('accountant', routes.elements.PUT, 'PUT', `${base()}/elements`, { month: '2026-03', contractId: 'nope', elements: {} })).status).toBe(404)
  })

  it('records the requests of an employee on the payment of its salary and checks the month against them (L3241-1, L3242-1)', async () => {
    const list = (await (await call('accountant', routes.employees.GET, 'GET', `${base()}/employees`)).json()) as { employees: EmployeeView[] }
    const alice = list.employees.find((e) => e.lastName === 'Martin')!
    expect(alice).toMatchObject({ cashPaymentRequested: false, fortnightAdvanceRequested: false })
    const changed = await call('accountant', routes.employees.PATCH, 'PATCH', `${base()}/employees`, { employeeId: alice.id, fortnightAdvanceRequested: true })
    expect(((await changed.json()) as EmployeeView).fortnightAdvanceRequested).toBe(true)
    const view = (await (await call('accountant', routes.periods.GET, 'GET', `${base()}/periods?month=2026-03`)).json()) as PayPeriodView
    const payslip = view.payslips.find((p) => p.employeeName === 'Alice Martin')!
    const half = Math.round((payslip.netPayCents + payslip.advanceCents) / 2)
    const advance = view.paymentChecks.find((c) => c.kind === 'fortnight_advance')!
    // Half the pay of the month (Travail_l3242_1.paiementMensuel), more than the 300 € advance paid: a fault to fix
    expect(advance.message).toBe(`Alice Martin\u00a0: acompte de quinzaine demandé, ${formatEuros(half)}, la moitié de la rémunération mensuelle (C. trav., art. L3242-1, alinéa 3)\u00a0; acompte versé ${formatEuros(30_000)} ce mois.`)
    expect(advance.level).toBeUndefined()
    await call('accountant', routes.employees.PATCH, 'PATCH', `${base()}/employees`, { employeeId: alice.id, fortnightAdvanceRequested: false })
  })

  it('changes an employee and ends a contract', async () => {
    const list = (await (await call('accountant', routes.employees.GET, 'GET', `${base()}/employees`)).json()) as { employees: EmployeeView[] }
    const chloe = list.employees.find((e) => e.lastName === 'Petit')!
    const early = await call('accountant', routes.employees.PATCH, 'PATCH', `${base()}/employees`, { employeeId: chloe.id, contract: { contractId: chloe.contracts[0].id, endDate: '2026-03-01' } })
    expect(early.status).toBe(400)
    const changed = await call('accountant', routes.employees.PATCH, 'PATCH', `${base()}/employees`, { employeeId: chloe.id, jobTitle: 'Assistante', contract: { contractId: chloe.contracts[0].id, endDate: '2026-08-31', endReason: '031' } })
    expect(changed.status).toBe(200)
    const view = (await changed.json()) as EmployeeView
    expect(view.jobTitle).toBe('Assistante')
    expect(view.contracts[0]).toEqual(expect.objectContaining({ endDate: '2026-08-31', endReason: '031' }))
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

  it('closes the months in order, then refuses to change them', async () => {
    const early = await call('accountant', routes.close.POST, 'POST', `${base()}/periods/close`, { month: '2026-03' })
    expect(early.status).toBe(409)
    expect(((await early.json()) as { error: string }).error).toMatch(/Clôturez d’abord la paie de 2026-01/)
    // A month computed in Kledg closes once its DSN is exported (CSS art. L133-5-3); the export itself, which needs a
    // complete employer, is tested below: here the three months are marked as exported.
    const noDsn = await call('accountant', routes.close.POST, 'POST', `${base()}/periods/close`, { month: '2026-01' })
    expect(noDsn.status).toBe(409)
    expect(((await noDsn.json()) as { error: string }).error).toMatch(/Exportez la DSN de 2026-01 avant de clôturer le mois/)
    await prisma.payrollPeriod.updateMany({ where: { companyId: books.companyId }, data: { dsnExportedAt: new Date('2026-04-02T08:00:00Z') } })
    for (const month of ['2026-01', '2026-02', '2026-03']) expect((await call('accountant', routes.close.POST, 'POST', `${base()}/periods/close`, { month })).status).toBe(200)
    expect((await compute('2026-03')).status).toBe(409)
    expect((await call('accountant', routes.periods.DELETE, 'DELETE', `${base()}/periods?month=2026-03`)).status).toBe(409)
    const view = (await (await call('accountant', routes.periods.GET, 'GET', `${base()}/periods?month=2026-03`)).json()) as PayPeriodView
    expect(view.status).toBe('closed')
    expect(view.dsnExportedAt).toBe('2026-04-02T08:00:00.000Z')

    // The month to work on is the one after the last closed; the list runs from the first month, most recent first.
    const months = (await (await call('accountant', routes.months.GET, 'GET', `${base()}/months`)).json()) as { current: string; months: Array<{ month: string; status: string; payslips: number }> }
    expect(months.current).toBe('2026-04')
    expect(months.months.find((m) => m.month === '2026-03')).toMatchObject({ status: 'closed', payslips: 3 })
    expect(months.months.at(-1)?.month).toBe('2026-01')
    expect((await call('viewer', routes.months.GET, 'GET', `${base()}/months`)).status).toBe(403)
  })

  it('deletes the payslips of the last open month', async () => {
    expect((await compute('2026-04')).status).toBe(200)
    expect((await call('accountant', routes.periods.DELETE, 'DELETE', `${base()}/periods?month=2026-04`)).status).toBe(200)
    expect(await prisma.payrollPeriod.count({ where: { companyId: books.companyId, month: new Date('2026-04-01T00:00:00Z') } })).toBe(0)
  })

  it('lists the months whose DSN is still to send, for the deadlines calendar', async () => {
    const { loadDsnMonths } = await import('../dsn/deadline-facts.service')
    // January to March are exported: they stay listed with their export day (an export is not a filing); April to June run contracts and are not computed yet (headcount of March)
    const exported = (await loadDsnMonths(books.companyId, '2026-06-10')).filter((m) => m.computed)
    expect(exported.length).toBeGreaterThan(0)
    expect(exported.every((m) => m.exportedOn === '2026-04-02')).toBe(true)
    expect((await loadDsnMonths(books.companyId, '2026-06-10')).filter((m) => !m.computed)).toEqual([
      { month: '2026-04', headcount: 3, paymentDate: null, computed: false, exportedOn: null },
      { month: '2026-05', headcount: 3, paymentDate: null, computed: false, exportedOn: null },
      { month: '2026-06', headcount: 3, paymentDate: null, computed: false, exportedOn: null },
    ])
    expect((await compute('2026-04', { ...SETTINGS, paymentDate: '2026-04-30' })).status).toBe(200)
    expect((await loadDsnMonths(books.companyId, '2026-05-02')).filter((m) => m.month >= '2026-04')).toEqual([
      { month: '2026-04', headcount: 3, paymentDate: '2026-04-30', computed: true, exportedOn: null },
      { month: '2026-05', headcount: 3, paymentDate: null, computed: false, exportedOn: null },
    ])
    const { loadDeadlinesView } = await import('@/lib/deadlines/load-deadlines.service')
    const view = await loadDeadlinesView(books.companyId, {}, new Date('2026-05-02T10:00:00Z'))
    // 15 May 2026 is a Friday
    expect(view.deadlines.find((d) => d.id === 'dsn:2026-04')).toMatchObject({ date: '2026-05-15', category: 'paie', estimated: false })
    // March, exported on 2 April and never marked filed, stays in the calendar and says the filing is a step of its own.
    expect(view.deadlines.find((d) => d.id === 'dsn:2026-03')?.note).toMatch(/L’export n’est pas le dépôt/)
    const march = async () => (await (await call('accountant', routes.periods.GET, 'GET', `${base()}/periods?month=2026-03`)).json()) as PayPeriodView
    expect((await march()).dsnFiledOn).toBeNull()
    await prisma.declarationStatus.create({ data: { companyId: books.companyId, deadlineId: 'dsn:2026-03', filedOn: new Date('2026-04-06T00:00:00Z') } })
    expect((await march()).dsnFiledOn).toBe('2026-04-06')
    await prisma.declarationStatus.deleteMany({ where: { companyId: books.companyId, deadlineId: 'dsn:2026-03' } })
    expect((await call('accountant', routes.periods.DELETE, 'DELETE', `${base()}/periods?month=2026-04`)).status).toBe(200)
  })

  it('exports the DSN of a computed month once the employer and employees are complete', async () => {
    expect((await compute('2026-04')).status).toBe(200)
    const incomplete = await call('accountant', routes.dsn.GET, 'GET', `${base()}/dsn?month=2026-04`)
    expect(incomplete.status).toBe(400)
    expect(((await incomplete.json()) as { error: string }).error).toMatch(/À renseigner\s:\sl’établissement employeur/)

    const companyId = books.companyId
    const establishment = await prisma.establishment.create({ data: { companyId, siret: '98000020100015', activityCode: '6201Z', isMain: true }, select: { id: true } })
    await prisma.company.update({ where: { id: companyId }, data: { activityCode: '62.01Z' } })
    const settings = { establishmentId: establishment.id, contactName: 'Jeanne Dupont', contactEmail: 'paie@paie.test', contactPhone: '0472000000', urssafId: '78861779300013', pensionId: null, paymentIban: null, accidentRiskCode: '722ze', previousHeadcounts: [3, 2] }
    expect((await call('viewer', routes.settings.PUT, 'PUT', `${base()}/settings`, settings)).status).toBe(403)
    expect((await call('accountant', routes.settings.PUT, 'PUT', `${base()}/settings`, { ...settings, urssafId: '123' })).status).toBe(400)
    expect((await call('accountant', routes.settings.PUT, 'PUT', `${base()}/settings`, { ...settings, accidentRiskCode: '722ZE' })).status).toBe(200)
    const saved = (await (await call('accountant', routes.settings.GET, 'GET', `${base()}/settings`)).json()) as { urssafId: string; accidentRiskCode: string; previousHeadcounts: number[]; establishments: Array<{ id: string }> }
    expect(saved).toMatchObject({ urssafId: '78861779300013', accidentRiskCode: '722ZE', previousHeadcounts: [3, 2] })
    expect(saved.establishments.map((e) => e.id)).toContain(establishment.id)
    const nirs: Record<string, string> = { Martin: '2850375112345', Durand: '1790169123456', Petit: '2960213123456' }
    for (const e of await prisma.employee.findMany({ where: { companyId }, select: { id: true, lastName: true } })) {
      await prisma.employee.update({ where: { id: e.id }, data: { nir: nirs[e.lastName], birthDate: new Date('1985-03-02T00:00:00Z'), birthDepartment: '75', birthCountry: 'FR', jobTitle: 'Employé' } })
    }
    await prisma.employmentContract.updateMany({ where: { companyId }, data: { pcsEse: '543a' } })
    await prisma.employmentContract.updateMany({ where: { companyId, kind: 'fixed_term' }, data: { fixedTermReason: '02' } })

    // A cadre's death cover needs its contract and insurer; a rate sent by the DGFiP needs its identifier (CCH-11 of S21.G00.50.008).
    const lacking = await call('accountant', routes.dsn.GET, 'GET', `${base()}/dsn?month=2026-04&test=true`)
    expect(lacking.status).toBe(400)
    expect(((await lacking.json()) as { error: string }).error).toMatch(/contrat de prévoyance des cadres.*Bruno Durand\s:\sidentifiant du taux de prélèvement/)
    const cover = { deathCoverContractRef: 'PREV-01', deathCoverInsurerCode: 'p0942', establishmentInseeCode: '69123' }
    expect((await call('accountant', routes.settings.PUT, 'PUT', `${base()}/settings`, { ...settings, ...cover, establishmentInseeCode: '69001 ' })).status).toBe(200)
    expect((await call('accountant', routes.settings.PUT, 'PUT', `${base()}/settings`, { ...settings, ...cover, establishmentInseeCode: '6912' })).status).toBe(400)
    expect((await call('accountant', routes.settings.PUT, 'PUT', `${base()}/settings`, { ...settings, ...cover, deathCoverInsurerCode: 'X1' })).status).toBe(400)
    expect((await call('accountant', routes.settings.PUT, 'PUT', `${base()}/settings`, { ...settings, ...cover })).status).toBe(200)
    expect(await (await call('accountant', routes.settings.GET, 'GET', `${base()}/settings`)).json()).toMatchObject({ deathCoverContractRef: 'PREV-01', deathCoverInsurerCode: 'P0942', establishmentInseeCode: '69123' })
    const durand = await prisma.employee.findFirstOrThrow({ where: { companyId, lastName: 'Durand' }, select: { id: true, contracts: { select: { id: true } } } })
    const rateId = (withholdingRateId: string) => call('accountant', routes.employees.PATCH, 'PATCH', `${base()}/employees`, { employeeId: durand.id, contract: { contractId: durand.contracts[0].id, withholdingRateId } })
    expect((await rateId('0')).status).toBe(400)
    expect((await rateId('300000123456')).status).toBe(200)

    expect((await call('viewer', routes.dsn.GET, 'GET', `${base()}/dsn?month=2026-04`)).status).toBe(403)
    const response = await call('accountant', routes.dsn.GET, 'GET', `${base()}/dsn?month=2026-04&test=true`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toMatch(/ISO-8859-1/)
    const warnings = JSON.parse(decodeURIComponent(response.headers.get('x-dsn-warnings') ?? '[]')) as string[]
    expect(warnings.some((w) => w.includes('IBAN'))).toBe(true)
    const content = new TextDecoder('iso-8859-1').decode(await response.arrayBuffer())
    expect(content).toContain("S10.G00.00.006,'P26V01'")
    expect(content).toContain("S20.G00.05.004,'1'")
    expect(content.match(/S21\.G00\.30\.001/g)).toHaveLength(3)
    expect(content).toContain("S21.G00.15.001,'PREV-01'")
    expect(content).toContain("S21.G00.15.002,'P0942'")
    expect(content).toContain("S21.G00.50.008,'300000123456'")
    // No pay of 2025 in Kledg: the solde of the taxe d'apprentissage of 2025 is not declared, with a warning.
    expect(warnings.some((w) => w.includes('aucun bulletin de 2025'))).toBe(true)
    expect(content).not.toContain('S21.G00.82')
    expect(await prisma.dsnFile.count({ where: { companyId, direction: 'export' } })).toBe(1)
    const exportedAt = async () => (await prisma.payrollPeriod.findFirstOrThrow({ where: { companyId, month: new Date('2026-04-01T00:00:00Z') }, select: { dsnExportedAt: true } })).dsnExportedAt
    // A test file does not let the month close; a real one does, until the month is computed again.
    expect(await exportedAt()).toBeNull()
    expect((await call('accountant', routes.dsn.GET, 'GET', `${base()}/dsn?month=2026-04&test=false`)).status).toBe(200)
    expect(await exportedAt()).toBeInstanceOf(Date)
    expect((await compute('2026-04')).status).toBe(200)
    expect(await exportedAt()).toBeNull()

    // A month imported from a DSN is not declared again; a month never computed is a conflict.
    expect((await call('accountant', routes.dsn.GET, 'GET', `${base()}/dsn?month=2026-05`)).status).toBe(409)

    // The DSN of April 2027 would carry the solde of 2026: the taxe d'apprentissage on the pay of the months of 2026 in Kledg.
    const { apprenticeshipBalanceOf } = await import('../dsn/dsn.service')
    const pay = await prisma.payslip.aggregate({ where: { companyId, payrollPeriod: { month: { gte: new Date('2026-01-01T00:00:00Z'), lte: new Date('2026-12-01T00:00:00Z') } } }, _sum: { gross: true } })
    const payCents = Math.round(Number(pay._sum.gross) * 100)
    // 3 employees, under the eleven of L6241-1-1: apprentices' pay left out (none here); the solde of L6241-2, II
    const tax = Travail_l6241_1_1.taxe({ dateAppreciationIn: date('2026-12-31'), revenuActiviteIn: money(payCents), remunerationsApprentisIn: money(0), moinsDeOnzeSalariesIn: SETTINGS.headcount < 11, mutuelleIn: false, alsaceMoselleIn: false })
    const parts = Travail_l6241_2.parts({ dateAppreciationIn: date('2026-12-31'), assietteIn: tax.assiette, taxeIn: tax.montant })
    expect(cents(parts.soldeDeclare)).toBeGreaterThan(0)
    expect(await apprenticeshipBalanceOf(companyId, '2027-04')).toEqual({ year: 2026, baseCents: cents(tax.assietteDeclaree), amountCents: cents(parts.soldeDeclare) })
    expect(await apprenticeshipBalanceOf(companyId, '2027-03')).toBeNull()
  })

  it('replaces the DSN of a month already sent until the day before its due date, keeping every file (CT §1.4.3.3)', async () => {
    const companyId = books.companyId
    const april = new Date('2026-04-01T00:00:00Z')
    const { exportDsn } = await import('../dsn/dsn.service')
    const decode = (bytes: Uint8Array | string) => typeof bytes === 'string' ? bytes : new TextDecoder('iso-8859-1').decode(bytes)
    const first = await prisma.dsnFile.findFirstOrThrow({ where: { companyId, month: april, direction: 'export', test: false }, select: { id: true, orderNumber: true, createdOn: true, declarationType: true } })
    expect(first.declarationType).toBe('01')
    // Pay of April, fewer than 50 employees, paid in the month: due on 15 May, replaceable until 14 May.
    const view = (await (await call('accountant', routes.periods.GET, 'GET', `${base()}/periods?month=2026-04`)).json()) as PayPeriodView
    expect(view.replaceableUntil).toBe('2026-05-14')
    const replacing = await exportDsn(companyId, { month: '2026-04' }, { now: new Date('2026-05-10T09:00:00Z') })
    const content = decode(replacing.file.content)
    const day = first.createdOn?.toISOString().slice(0, 10) as string
    expect(content).toContain("S20.G00.05.002,'03'")
    expect(content).toContain(`S20.G00.05.006,'${day.slice(8, 10)}${day.slice(5, 7)}${day.slice(0, 4)}${first.orderNumber}'`)
    expect(replacing.file.fileName).toMatch(/_remplace_\d+\.dsn$/)
    expect(replacing.warnings[0]).toMatch(/Annule et remplace intégral/)
    const files = await prisma.dsnFile.findMany({ where: { companyId, month: april, direction: 'export', test: false }, orderBy: { createdAt: 'asc' }, select: { id: true, declarationType: true, replacesId: true, orderNumber: true } })
    expect(files).toHaveLength(2)
    expect(files[1]).toMatchObject({ declarationType: '03', replacesId: first.id, orderNumber: (first.orderNumber ?? 0) + 1 })
    // A test file replaces nothing on the platform and is not refused late.
    expect((await call('accountant', routes.dsn.GET, 'GET', `${base()}/dsn?month=2026-04&test=true`)).status).toBe(200)
    // After the window, the correction goes into a later month.
    const late = await call('accountant', routes.dsn.GET, 'GET', `${base()}/dsn?month=2026-04&test=false`)
    expect(late.status).toBe(409)
    expect(((await late.json()) as { error: string }).error).toMatch(/ne se remplace plus après le 14\/05\/2026/)
  })

  it('reopens the last month closed by its DSN while it can be replaced, to compute it again', async () => {
    const { reopenPayPeriod } = await import('../pay-period.service')
    const companyId = books.companyId
    expect((await call('accountant', routes.reopen.POST, 'POST', `${base()}/periods/reopen`, { month: '2026-04' })).status).toBe(409)
    expect((await call('accountant', routes.close.POST, 'POST', `${base()}/periods/close`, { month: '2026-04' })).status).toBe(200)
    expect((await call('viewer', routes.reopen.POST, 'POST', `${base()}/periods/reopen`, { month: '2026-04' })).status).toBe(403)
    // March is followed by April; April, after 14 May, is corrected in a later month.
    const followed = await call('accountant', routes.reopen.POST, 'POST', `${base()}/periods/reopen`, { month: '2026-03' })
    expect(followed.status).toBe(409)
    expect(((await followed.json()) as { error: string }).error).toMatch(/2026-04 existe déjà/)
    const late = await call('accountant', routes.reopen.POST, 'POST', `${base()}/periods/reopen`, { month: '2026-04' })
    expect(late.status).toBe(409)
    expect(((await late.json()) as { error: string }).error).toMatch(/ne se remplace plus/)
    const reopened = await reopenPayPeriod(companyId, { month: '2026-04' }, { now: new Date('2026-05-12T09:00:00Z') })
    expect(reopened.status).toBe('open')
    expect((await compute('2026-04')).status).toBe(200)
    expect(reopened.dsnExportedAt).not.toBeNull()
    expect(await prisma.dsnFile.count({ where: { companyId, month: new Date('2026-04-01T00:00:00Z'), direction: 'export', test: false } })).toBe(2)
  })

  it('records a work stoppage and exports its signalement and that of an early return, replaced but never cancelled', async () => {
    const companyId = books.companyId
    const martin = await prisma.employee.findFirstOrThrow({ where: { companyId, lastName: 'Martin' }, select: { contracts: { select: { id: true } } } })
    const contractId = martin.contracts[0].id
    const stoppage = { contractId, reason: '01', lastWorkedDay: '2026-04-08', expectedEndDate: '2026-04-20', knownOn: '2026-04-09' }
    expect((await call('viewer', routes.stoppages.POST, 'POST', `${base()}/stoppages`, stoppage)).status).toBe(403)
    expect((await call('accountant', routes.stoppages.POST, 'POST', `${base()}/stoppages`, { ...stoppage, expectedEndDate: '2026-04-01' })).status).toBe(400)
    expect((await call('outsider', routes.stoppages.POST, 'POST', `${base(other.companyId)}/stoppages`, stoppage, other.companyId)).status).toBe(404)
    const created = await call('accountant', routes.stoppages.POST, 'POST', `${base()}/stoppages`, stoppage)
    expect(created.status).toBe(201)
    const { id, stoppageDeadline } = (await created.json()) as { id: string; stoppageDeadline: { deadline: string; shortDeadline: boolean } | null }
    // Known on Thursday 9 April, not subrogated: 5 jours ouvrés from the next day (CSS art. R133-14, II).
    expect(stoppageDeadline).toMatchObject({ deadline: '2026-04-16', shortDeadline: true })

    const exportSignal = (kind: string, query = '') => call('accountant', routes.signals.GET, 'GET', `${base()}/dsn/signals?kind=${kind}&id=${id}${query}`)
    const first = await exportSignal('work_stoppage')
    expect(first.status).toBe(200)
    const content = new TextDecoder('iso-8859-1').decode(await first.arrayBuffer())
    expect(content).toContain("S20.G00.05.001,'04'")
    expect(content).toContain("S21.G00.60.002,'08042026'")
    expect(content).not.toContain('S21.G00.50')
    const again = new TextDecoder('iso-8859-1').decode(await (await exportSignal('work_stoppage')).arrayBuffer())
    expect(again).toContain("S20.G00.05.002,'03'")
    expect((await exportSignal('work_stoppage', '&cancel=true')).status).toBe(400)
    expect((await call('accountant', routes.stoppages.DELETE, 'DELETE', `${base()}/stoppages?stoppageId=${id}`)).status).toBe(409)

    expect((await exportSignal('work_return')).status).toBe(400)
    expect((await call('accountant', routes.stoppages.PATCH, 'PATCH', `${base()}/stoppages`, { stoppageId: id, returnDate: '2026-04-15', returnReason: '01' })).status).toBe(200)
    const back = new TextDecoder('iso-8859-1').decode(await (await exportSignal('work_return')).arrayBuffer())
    expect(back).toContain("S20.G00.05.001,'05'")
    expect(back).toContain("S21.G00.60.010,'15042026'")

    const listed = (await (await call('accountant', routes.stoppages.GET, 'GET', `${base()}/stoppages`)).json()) as { stoppages: Array<{ id: string; earlyReturn: boolean; stoppageSignal: { type: string } | null; returnSignal: { type: string } | null }> }
    // Back on Wednesday 15 April, before the expected end: 5 jours ouvrés to report it.
    expect(listed.stoppages.find((s) => s.id === id)).toMatchObject({ earlyReturn: true, stoppageSignal: { type: 'replace' }, returnSignal: { type: 'normal' }, returnDeadline: { deadline: '2026-04-22', shortDeadline: true } })
    const files = await prisma.dsnFile.findMany({ where: { companyId, workStoppageId: id }, select: { kind: true, declarationType: true, contractId: true } })
    expect(files).toHaveLength(3)
    // Exported is not filed: both signalements stay in the calendar with their export day (GAPS 218)
    const { loadDsnEventDeadlines } = await import('../dsn/deadline-facts.service')
    const events = await loadDsnEventDeadlines(companyId)
    expect(events.find((e) => e.key === `stoppage:${id}`)).toMatchObject({ deadline: '2026-04-16', exportedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
    expect(events.find((e) => e.key === `return:${id}`)).toMatchObject({ deadline: '2026-04-22', exportedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
    expect(files.every((f) => f.contractId === contractId)).toBe(true)
  })

  it('exports the signalement of the end of a contract from the pay of its last month, then cancels it', async () => {
    const companyId = books.companyId
    const petit = await prisma.employee.findFirstOrThrow({ where: { companyId, lastName: 'Petit' }, select: { id: true, contracts: { select: { id: true } } } })
    const contractId = petit.contracts[0].id
    const signal = (query = '') => call('accountant', routes.signals.GET, 'GET', `${base()}/dsn/signals?kind=end_of_contract&id=${contractId}${query}`)
    // Ends in September: its pay is not computed.
    expect((await signal('&test=true')).status).toBe(409)
    const end = { contractId, endDate: '2026-04-30', endReason: '031', noticeType: '90', endNotifiedOn: '2026-04-10', lastPaidDay: '2026-04-30' }
    expect((await call('accountant', routes.employees.PATCH, 'PATCH', `${base()}/employees`, { employeeId: petit.id, contract: { ...end, noticeType: 'x' } })).status).toBe(400)
    expect((await call('accountant', routes.employees.PATCH, 'PATCH', `${base()}/employees`, { employeeId: petit.id, contract: end })).status).toBe(200)
    expect((await compute('2026-04')).status).toBe(200)
    const response = await signal()
    expect(response.status).toBe(200)
    const content = new TextDecoder('iso-8859-1').decode(await response.arrayBuffer())
    expect(content).toContain("S20.G00.05.001,'07'")
    expect(content.match(/S21\.G00\.30\.001/g)).toHaveLength(1)
    expect(content).toContain("S21.G00.62.001,'30042026'")
    expect(content).toContain("S21.G00.62.020,'01042026'")
    expect(content).toContain("S21.G00.63.001,'90'")
    expect(content).not.toContain('S20.G00.08')
    expect(content).not.toContain('S21.G00.20')
    const cancelled = new TextDecoder('iso-8859-1').decode(await (await signal('&cancel=true')).arrayBuffer())
    expect(cancelled).toContain("S20.G00.05.002,'04'")
    const listed = (await (await call('accountant', routes.stoppages.GET, 'GET', `${base()}/stoppages`)).json()) as { contractEnds: Array<{ contractId: string; payComputed: boolean; signal: { type: string } | null }> }
    // Ends on Thursday 30 April: 5 jours ouvrés, 1 and 8 May being public holidays (CSS art. R133-14, II).
    expect(listed.contractEnds.find((c) => c.contractId === contractId)).toMatchObject({ payComputed: true, signal: { type: 'cancel' }, deadline: { deadline: '2026-05-11', shortDeadline: true } })
    // After a cancel, a new signalement is a normal one again.
    expect(new TextDecoder('iso-8859-1').decode(await (await signal()).arrayBuffer())).toContain("S20.G00.05.002,'01'")
  })

  it('renders the PDF of a payslip computed in Kledg, in the company only', async () => {
    const payslip = await prisma.payslip.findFirstOrThrow({ where: { companyId: books.companyId, payrollPeriod: { month: new Date('2026-04-01T00:00:00Z') } }, select: { id: true } })
    const response = await call('accountant', routes.payslips.GET, 'GET', `${base()}/payslips?payslipId=${payslip.id}`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(new TextDecoder().decode((await response.arrayBuffer()).slice(0, 5))).toBe('%PDF-')
    // The same payslip as JSON, for its page.
    const json = (await (await call('accountant', routes.payslips.GET, 'GET', `${base()}/payslips?payslipId=${payslip.id}&format=json`)).json()) as { id: string; month: string; lines: unknown[] }
    expect(json).toMatchObject({ id: payslip.id, month: '2026-04' })
    expect(json.lines.length).toBeGreaterThan(0)
    expect((await call('viewer', routes.payslips.GET, 'GET', `${base()}/payslips?payslipId=${payslip.id}`)).status).toBe(403)
    expect((await call('outsider', routes.payslips.GET, 'GET', `${base(other.companyId)}/payslips?payslipId=${payslip.id}`, undefined, other.companyId)).status).toBe(404)
  })

  it('drafts the documents of the end of a contract from its last payslip, in the company only', async () => {
    const petit = await prisma.employee.findFirstOrThrow({ where: { companyId: books.companyId, lastName: 'Petit' }, select: { contracts: { select: { id: true } } } })
    const contractId = petit.contracts[0].id
    const url = (query: string, companyId = books.companyId) => `${base(companyId)}/end-of-contract?contractId=${contractId}${query}`
    const view = (await (await call('accountant', routes.endOfContract.GET, 'GET', url(''))).json()) as { endDate: string; endReason: string; endReasonLabel: string; jobTitle: string; lastPayslip: { month: string; netPayCents: number; items: unknown[] } | null; months: unknown[]; missing: string[] }
    expect(view).toMatchObject({ endDate: '2026-04-30', endReason: '031', endReasonLabel: 'fin de contrat à durée déterminée', jobTitle: 'Employé', missing: [] })
    expect(view.lastPayslip?.month).toBe('2026-04')
    expect(view.lastPayslip?.items.length).toBeGreaterThan(0)
    expect(view.months.length).toBeGreaterThan(0)
    for (const document of ['certificate', 'receipt', 'france-travail']) {
      const response = await call('accountant', routes.endOfContract.GET, 'GET', url(`&document=${document}&format=pdf`))
      expect(response.status, document).toBe(200)
      expect(response.headers.get('content-type')).toBe('application/pdf')
      expect(new TextDecoder().decode((await response.arrayBuffer()).slice(0, 5))).toBe('%PDF-')
    }
    expect((await call('viewer', routes.endOfContract.GET, 'GET', url(''))).status).toBe(403)
    expect((await call('outsider', routes.endOfContract.GET, 'GET', url('', other.companyId), undefined, other.companyId)).status).toBe(404)
  })

  it('reads the employer headcount and the bases of the taxe sur les salaires from the payroll', async () => {
    const { loadEmployerHeadcount } = await import('../headcount.service')
    const { payslipBasesOf } = await import('@/lib/payroll-tax/payslip-bases.service')
    const { loadPayrollTax } = await import('@/lib/payroll-tax/load-payroll-tax.service')
    // Alice and Bruno from September 2025: two employees in each month of 2025 with an employee (CSS art. R130-1)
    const employer = await loadEmployerHeadcount(books.companyId, 2026, { today: '2026-06-30' })
    expect(employer).toMatchObject({ year: 2026, headcount: 2, from: 'payroll', payslipHeadcount: 2 })
    expect(employer.thresholds.find((t) => t.measure === 'mobility_payment')).toMatchObject({ threshold: 11, reachedThisYear: false, applies: false })
    const bases = await payslipBasesOf(books.companyId, 2026)
    const alice = bases.find((b) => b.label === 'Alice Martin')!
    // The base kept on each payslip: the CSG base before the abatement (CGI art. 231, 1), at least the gross
    expect(alice.months['2026-03']).toBeGreaterThanOrEqual(250_000)
    expect(alice.grossMonths).toEqual([])
    expect(alice.totalCents).toBe(Object.values(alice.months).reduce((s, v) => s + v, 0))
    expect(await payslipBasesOf(other.companyId, 2026)).toEqual([])
    const tax = await loadPayrollTax(books.companyId, { year: 2026 })
    expect(tax.employeeBases.find((b) => b.employeeId === alice.employeeId)).toMatchObject({ payslipsCents: alice.totalCents, enteredCents: 0 })
    // The data of the 2502 and of the relevés, as a CSV and a PDF, in the company only.
    const exportRoute = (await import('@/app/api/companies/[id]/payroll-tax/export/route')) as unknown as Record<'GET', Handler>
    const csv = await call('accountant', exportRoute.GET, 'GET', `/api/companies/${books.companyId}/payroll-tax/export?year=2026&format=csv`)
    expect(csv.status).toBe(200)
    const text = await csv.text()
    expect(text).toContain('Alice Martin')
    expect(text).toContain(String(Math.round(alice.totalCents / 100)))
    const pdf = await call('accountant', exportRoute.GET, 'GET', `/api/companies/${books.companyId}/payroll-tax/export?year=2026&format=pdf`)
    expect(pdf.headers.get('content-type')).toBe('application/pdf')
    expect((await call('outsider', exportRoute.GET, 'GET', `/api/companies/${books.companyId}/payroll-tax/export?year=2026&format=csv`, undefined, books.companyId)).status).toBe(404)
  })

  it('warns when an employment contract is made for the président who is the sole associé', async () => {
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    const solo = await seedBooks(prisma, svc, { siren: '980000204', slug: 'paie-d' })
    await seedMembership(prisma, USERS.accountant.id, solo.companyId, 'accountant')
    await prisma.company.update({ where: { id: solo.companyId }, data: { legalType: 'SAS' } })
    const person = await prisma.person.create({ data: { firstName: 'Hélène', name: 'Dupré', companyId: solo.companyId }, select: { id: true } })
    await prisma.shareholder.create({ data: { companyId: solo.companyId, type: 'PHYSICAL', personId: person.id, sharePercentage: 100 } })
    const post = (body: unknown) => call('accountant', routes.employees.POST, 'POST', `${base(solo.companyId)}/employees`, body, solo.companyId)
    const contract = (await (await post(employee('Helene', 'DUPRE', { monthlyGrossCents: 300_000 }))).json()) as { warnings: string[] }
    expect(contract.warnings).toEqual([expect.stringMatching(/associé unique.*lien de subordination/)])
    const other = (await (await post(employee('Marc', 'Petit', { monthlyGrossCents: 200_000 }))).json()) as { warnings: string[] }
    expect(other.warnings).toEqual([])
  })

  describe('président of a SASU (mandat social)', () => {
    let sasu: Books
    const sasuBase = () => base(sasu.companyId)
    const as = (handler: Handler, method: string, path: string, body?: unknown) => call('accountant', handler, method, path, body, sasu.companyId)
    const president = employee('Paul', 'Bernard', { kind: 'corporate_officer', startDate: '2026-01-01', monthlyGrossCents: 300_000 }, { nir: '1800175123456', birthDate: '1980-01-15', birthDepartment: '75', birthCountry: 'FR', jobTitle: 'Président' })

    beforeAll(async () => {
      const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
      sasu = await seedBooks(prisma, svc, { siren: '980000203', slug: 'paie-c' })
      await seedMembership(prisma, USERS.accountant.id, sasu.companyId, 'accountant')
    })

    it('adds the président only in a company whose officers are assimilés salariés (CSS art. L311-3)', async () => {
      await prisma.company.update({ where: { id: sasu.companyId }, data: { legalType: 'SARL' } })
      const refused = await as(routes.employees.POST, 'POST', `${sasuBase()}/employees`, president)
      expect(refused.status).toBe(400)
      expect(((await refused.json()) as { error: string }).error).toMatch(/président d’une SAS, SASU ou SELAS/)

      await prisma.company.update({ where: { id: sasu.companyId }, data: { legalType: 'SASU' } })
      // Without a paid mandate, the président has no DSN, no contributions and no social protection from it.
      const before = (await (await as(routes.employees.GET, 'GET', `${sasuBase()}/employees`)).json()) as { notices: Array<{ id: string; message: string }> }
      expect(before.notices).toEqual([expect.objectContaining({ id: 'unpaid_officer', message: expect.stringMatching(/dividendes d’une SAS ne supportent pas de cotisations sociales/) })])
      const created = await as(routes.employees.POST, 'POST', `${sasuBase()}/employees`, president)
      expect(created.status).toBe(201)
      const after = (await (await as(routes.employees.GET, 'GET', `${sasuBase()}/employees`)).json()) as { notices: Array<{ id: string }> }
      expect(after.notices.map((n) => n.id)).not.toContain('unpaid_officer')
      expect(((await created.json()) as EmployeeView).contracts[0]).toMatchObject({ kind: 'corporate_officer', executive: true, workingTimeShare: 1 })
    })

    it('computes the mandate without unemployment insurance nor réduction générale, and refuses overtime', async () => {
      const [contract] = await prisma.employmentContract.findMany({ where: { companyId: sasu.companyId }, select: { id: true } })
      const overtime = await as(routes.elements.PUT, 'PUT', `${sasuBase()}/elements`, { month: '2026-01', contractId: contract.id, elements: { absenceHours: 0, absenceDays: 0, weeklyOvertimeHours: [3], bonusCents: 0, benefitInKindCents: 0, advanceCents: 0, leaveDaysTaken: 0, endIndemnityOwed: true } })
      expect(overtime.status).toBe(200)
      const refused = await as(routes.periods.PUT, 'PUT', `${sasuBase()}/periods`, { month: '2026-01', settings: { ...SETTINGS, headcount: 0 } })
      expect(refused.status).toBe(400)
      expect(((await refused.json()) as { error: string }).error).toMatch(/mandataire social/)
      await as(routes.elements.PUT, 'PUT', `${sasuBase()}/elements`, { month: '2026-01', contractId: contract.id, elements: { absenceHours: 0, absenceDays: 0, weeklyOvertimeHours: [], bonusCents: 0, benefitInKindCents: 0, advanceCents: 0, leaveDaysTaken: 0, endIndemnityOwed: true } })

      const computed = await as(routes.periods.PUT, 'PUT', `${sasuBase()}/periods`, { month: '2026-01', settings: { ...SETTINGS, headcount: 0 } })
      expect(computed.status).toBe(200)
      const view = (await computed.json()) as PayPeriodView
      expect(view.contracts[0].kind).toBe('corporate_officer')
      const keys = view.payslips[0].lines.map((l) => l.key)
      expect(keys).toEqual(expect.arrayContaining(['maladie', 'vieillesse-plafonnee', 'agirc-arrco-t1', 'apec', 'csg-deductible']))
      // The death cover of cadres is a choice for a mandat social, off unless the contract says so.
      expect(keys).not.toContain('prevoyance-cadres')
      expect(keys.some((k) => k === 'chomage' || k === 'ags' || k.startsWith('reduction-generale'))).toBe(false)
    })

    it('exports the DSN of the mandate (nature 80) and the payslip PDF', async () => {
      const companyId = sasu.companyId
      const establishment = await prisma.establishment.create({ data: { companyId, siret: '98000020300011', activityCode: '7022Z', isMain: true }, select: { id: true } })
      await prisma.company.update({ where: { id: companyId }, data: { activityCode: '70.22Z' } })
      expect((await as(routes.settings.PUT, 'PUT', `${sasuBase()}/settings`, { establishmentId: establishment.id, contactName: 'Paul Bernard', contactEmail: 'paul@sasu.test', contactPhone: '0600000000', urssafId: '78861779300013', pensionId: null, paymentIban: null, accidentRiskCode: '741GA', previousHeadcounts: [] })).status).toBe(200)
      await prisma.employmentContract.updateMany({ where: { companyId }, data: { pcsEse: '231a' } })

      const response = await as(routes.dsn.GET, 'GET', `${sasuBase()}/dsn?month=2026-01&test=true`)
      expect(response.status).toBe(200)
      const content = new TextDecoder('iso-8859-1').decode(await response.arrayBuffer())
      expect(content).toContain("S21.G00.40.007,'80'")
      expect(content).toContain("S21.G00.40.011,'99'")
      expect(content).not.toContain("S21.G00.23.001,'772'")

      const payslip = await prisma.payslip.findFirstOrThrow({ where: { companyId }, select: { id: true } })
      const pdf = await as(routes.payslips.GET, 'GET', `${sasuBase()}/payslips?payslipId=${payslip.id}`)
      expect(pdf.status).toBe(200)
    })

    it('records the compte AT/MP and the rate it notified, proposed for the months it applies to (CSS art. L242-5, D242-6-2)', async () => {
      const notices = async () => ((await (await as(routes.employees.GET, 'GET', `${sasuBase()}/employees`)).json()) as { notices: Array<{ id: string }> }).notices.map((n) => n.id)
      expect(await notices()).toEqual(expect.arrayContaining(['accident_account', 'accident_rate']))
      const settings = (await (await as(routes.settings.GET, 'GET', `${sasuBase()}/settings`)).json()) as Record<string, unknown>
      const { establishments: _, ...body } = settings
      expect((await as(routes.settings.PUT, 'PUT', `${sasuBase()}/settings`, { ...body, notifiedAccidentRateBp: 110 })).status).toBe(400)
      const year = new Date().getFullYear()
      const saved = await as(routes.settings.PUT, 'PUT', `${sasuBase()}/settings`, { ...body, accidentAccountOpenedOn: '2026-01-10', notifiedAccidentRateBp: 110, notifiedAccidentRateFrom: `${year}-01-01` })
      expect(saved.status).toBe(200)
      expect(await saved.json()).toMatchObject({ accidentAccountOpenedOn: '2026-01-10', notifiedAccidentRateBp: 110, notifiedAccidentRateFrom: `${year}-01-01` })
      expect(await notices()).toEqual([])

      // The next month proposes the notified rate, not the one of the month before; a month before it applies keeps the old one.
      const next = (await (await as(routes.periods.GET, 'GET', `${sasuBase()}/periods?month=${year}-02`)).json()) as PayPeriodView
      expect(next.notifiedAccidentRate).toEqual({ rateBp: 110, from: `${year}-01-01` })
      expect(next.defaults?.accidentRateBp).toBe(110)
      const before = (await (await as(routes.periods.GET, 'GET', `${sasuBase()}/periods?month=${year - 1}-12`)).json()) as PayPeriodView
      expect(before.notifiedAccidentRate).toBeNull()
    })

    it('values the vehicle of the contract and the meals of the month on the payslip (arrêté du 25 février 2025)', async () => {
      const [person] = ((await (await as(routes.employees.GET, 'GET', `${sasuBase()}/employees`)).json()) as { employees: EmployeeView[] }).employees
      const vehicle = { providedOn: '2026-01-01', method: 'flat', leased: false, purchaseCostCents: 3_000_000 }
      const patched = await as(routes.employees.PATCH, 'PATCH', `${sasuBase()}/employees`, { employeeId: person.id, contract: { contractId: person.contracts[0].id, benefits: { vehicle, housing: null } } })
      expect(patched.status).toBe(200)
      expect(((await patched.json()) as EmployeeView).contracts[0].benefits).toEqual({ vehicle: { ...vehicle, olderThanFiveYears: false, fuelPaidByEmployer: false } })
      const elements = { absenceHours: 0, absenceDays: 0, weeklyOvertimeHours: [], bonusCents: 0, benefitInKindCents: 0, advanceCents: 0, leaveDaysTaken: 0, endIndemnityOwed: true, meals: { count: 20 } }
      expect((await as(routes.elements.PUT, 'PUT', `${sasuBase()}/elements`, { month: '2026-02', contractId: person.contracts[0].id, elements })).status).toBe(200)

      // 2026 needs the revaluation rate of the year (art. 8): refused until the settings give it.
      const refused = await as(routes.periods.PUT, 'PUT', `${sasuBase()}/periods`, { month: '2026-02', settings: { ...SETTINGS, headcount: 0 } })
      expect(refused.status).toBe(400)
      expect(((await refused.json()) as { error: string }).error).toMatch(/taux de revalorisation des avantages en nature/)
      const { establishments: _, ...settings } = (await (await as(routes.settings.GET, 'GET', `${sasuBase()}/settings`)).json()) as Record<string, unknown>
      expect((await as(routes.settings.PUT, 'PUT', `${sasuBase()}/settings`, { ...settings, benefitRevaluationRatesBp: [130] })).status).toBe(200)

      const computed = await as(routes.periods.PUT, 'PUT', `${sasuBase()}/periods`, { month: '2026-02', settings: { ...SETTINGS, headcount: 0 } })
      expect(computed.status).toBe(200)
      const view = (await computed.json()) as PayPeriodView
      expect(view.contracts[0].elements.meals).toEqual({ count: 20, contributionPerMealCents: 0, canteen: false })
      const items = view.payslips[0].items
      expect(items.find((i) => i.key === 'avantage-repas')).toMatchObject({ amountCents: 11_000 })
      expect(items.find((i) => i.key === 'avantage-vehicule')).toMatchObject({ amountCents: 37_500 })
      expect(view.payslips[0].benefitsInKindCents).toBe(48_500)
    })

    it('warns on an employment contract of the sole associé, never on the mandate', async () => {
      const { contractWarnings, payrollNotices, SOLE_ASSOCIATE_CONTRACT } = await import('../officer-notices.service')
      const person = await prisma.person.create({ data: { companyId: sasu.companyId, firstName: 'Paul', name: 'Bernard' } })
      await prisma.shareholder.create({ data: { companyId: sasu.companyId, type: 'PHYSICAL', personId: person.id, sharePercentage: 100 } })
      expect(await contractWarnings(sasu.companyId, { firstName: 'Paul', lastName: 'BERNARD' }, 'permanent')).toEqual([SOLE_ASSOCIATE_CONTRACT])
      expect(await contractWarnings(sasu.companyId, { firstName: 'Paul', lastName: 'Bernard' }, 'corporate_officer')).toEqual([])
      expect(await contractWarnings(sasu.companyId, { firstName: 'Léa', lastName: 'Petit' }, 'permanent')).toEqual([])
      // The mandate is paid and the compte AT/MP and its rate of the year are recorded: nothing to remind.
      expect(await payrollNotices(sasu.companyId, new Date(`${new Date().getFullYear()}-06-15T12:00:00Z`))).toEqual([])
    })
  })

  describe('import of past DSN', () => {
    const otherBase = () => base(other.companyId)
    const CONTRACT = { kind: 'permanent' as const, executive: false, startDate: '2025-06-01', endDate: null, monthlyGrossCents: 300_000, workingTimeShare: 1, withholdingRateBp: 450 }
    const EMPLOYER = { headcount: 2, previousHeadcounts: [], accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null }
    /** The payslip of a month of 2026 as the former software computed it, the months before chained. */
    function payslipOf(month: string) {
      let ytd: YearToDate | undefined
      let p = computePayslip({ month: '2026-01', contract: CONTRACT, employer: EMPLOYER })
      for (let m = 2; m <= Number(month.slice(5, 7)); m++) {
        ytd = p.yearToDate
        p = computePayslip({ month: `2026-0${m}`, contract: CONTRACT, employer: EMPLOYER, yearToDate: ytd })
      }
      return p
    }

    function file(month: string, siren = '980000202'): string {
      const p = payslipOf(month)
      const address = { street: '1 rue de la Paix', postalCode: '75002', city: 'Paris' }
      const input: DsnInput = {
        month,
        test: false,
        orderNumber: Number(month.slice(5, 7)),
        createdOn: `${month}-28`,
        employer: { siren, name: 'Ancien logiciel', activityCode: '6201Z', headOffice: address, establishment: { siret: `${siren}00011`, activityCode: '6201Z', address }, contact: { name: 'Paie', email: 'paie@ancien.test', phone: '0100000000' }, urssafId: '78861779300013', pensionId: null, paymentIban: null, accidentRiskCode: '722ZE', accidentRateBp: 75 },
        payslips: [
          {
            employee: { firstName: 'Gaëlle', lastName: 'Lefèvre', usageName: null, jobTitle: 'Comptable', employeeNumber: 'A12', nir: '2880692123456', birthDate: '1988-06-14', birthPlace: 'Nanterre', birthDepartment: '92', birthCountry: 'FR', addressLine: null, postalCode: null, city: null },
            contract: { id: 'old-1', kind: 'permanent', executive: false, startDate: '2025-06-01', endDate: null, workingTimeShare: 1, contractNumber: 'C2025-01', conventionalStatus: '06', pcsEse: '543a', idcc: '1486', endReason: null, fixedTermReason: null, withholdingRateId: '300000654321' },
            payslip: { ...p, source: 'kledg', id: 'x', employeeId: 'x', contractId: 'old-1', employeeName: 'x', paymentDate: '2025-12-31' },
          },
        ],
      }
      return writeDsn(input).content
    }
    const importFile = (content: string, fileName = 'dsn.txt') => call('outsider', routes.dsn.POST, 'POST', `${otherBase()}/dsn`, { fileName, content }, other.companyId)

    it('refuses the DSN of another company', async () => {
      const response = await importFile(file('2026-01', '980000999'))
      expect(response.status).toBe(400)
      expect(((await response.json()) as { error: string }).error).toMatch(/SIREN 980000999/)
    })

    it('imports past months as closed months, creating the employee and the contract once', async () => {
      const january = await importFile(file('2026-01'))
      expect(january.status).toBe(201)
      expect((await january.json()) as DsnImportResult).toMatchObject({ month: '2026-01', employeesCreated: 1, contractsCreated: 1, payslips: 1 })
      expect((await importFile(file('2026-02'))).status).toBe(201)

      const employees = await prisma.employee.findMany({ where: { companyId: other.companyId }, select: { firstName: true, lastName: true, nir: true, contracts: { select: { contractNumber: true, monthlyGross: true, withholdingRateBp: true, withholdingRateId: true, idcc: true } } } })
      // Names travel in upper case without diacritics (cahier technique DSN).
      expect(employees).toEqual([{ firstName: 'Gaelle', lastName: 'Lefevre', nir: '2880692123456', contracts: [expect.objectContaining({ contractNumber: 'C2025-01', withholdingRateBp: 450, withholdingRateId: '300000654321', idcc: '1486' })] }])
      expect(Number(employees[0].contracts[0].monthlyGross)).toBe(3_000)

      const view = (await (await call('outsider', routes.periods.GET, 'GET', `${otherBase()}/periods?month=2026-02`, undefined, other.companyId)).json()) as PayPeriodView
      expect(view).toMatchObject({ status: 'closed', source: 'dsn' })
      expect(view.payslips[0].grossCents).toBe(300_000)
      expect(view.payslips[0].yearToDate.grossCents).toBe(600_000)
      expect(view.payslips[0].yearToDate).toEqual(payslipOf('2026-02').yearToDate)
      expect(await prisma.dsnFile.count({ where: { companyId: other.companyId, direction: 'import' } })).toBe(2)
    })

    it('refuses a month already there or out of order, and a recomputation', async () => {
      expect((await importFile(file('2026-02'))).status).toBe(409)
      expect((await importFile(file('2026-01'))).status).toBe(409)
      const recompute = await call('outsider', routes.periods.PUT, 'PUT', `${otherBase()}/periods`, { month: '2026-02', settings: SETTINGS }, other.companyId)
      expect(recompute.status).toBe(409)
      expect((await call('outsider', routes.entries.POST, 'POST', `${otherBase()}/entries`, { month: '2026-02' }, other.companyId)).status).toBe(409)
    })

    it('computes the next month in Kledg from the imported year to date', async () => {
      const response = await call('outsider', routes.periods.PUT, 'PUT', `${otherBase()}/periods`, { month: '2026-03', settings: { ...SETTINGS, headcount: 2 } }, other.companyId)
      expect(response.status).toBe(200)
      const march = ((await response.json()) as PayPeriodView).payslips[0]
      const expected = payslipOf('2026-03')
      expect(march.grossCents).toBe(300_000)
      expect(march.yearToDate).toEqual(expected.yearToDate)
      expect(march.employerContributionsCents).toBe(expected.employerContributionsCents)
    })
  })
})
