/**
 * The relevé des frais généraux (2067-SD) against PostgreSQL (session
 * mocked, roles from member rows; skipped without the server). A SASU at
 * the IS on 10 February 2027 (clock faked), exercices 2025 (closed) and
 * 2026:
 * - payroll of January and February 2026: Claire Martin, présidente,
 *   29 500 € of direct pay and 500 € of benefits in kind each month
 *   (60 000 € for the exercice, more than the 50 000 € of CGI ann. IV
 *   art. 4 J for one person); Bob Durand 3 000 € each month; payroll of
 *   June 2025: Claire 20 000 € (the previous exercice, CGI ann. II art. 36);
 * - books 2026: gifts 3 500 € (6234, more than 3 000 €), reception 1 000 €
 *   (6257);
 * - the user enters 31 000 € of vehicles (more than 30 000 €) and replaces
 *   the gifts by 1 000 €;
 * - routes for every role, the PDF worksheet, the deadline 2067 with the
 *   2065, the facts of the deadlines.
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('general_expenses')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import { pdfTextLines } from '@/lib/receipts/read/pdf-text'
import { liasseLegalDate } from '@/lib/deadlines/engine'
import type { GeneralExpensesView } from '../load-general-expenses.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let routes: { statement: Record<'GET' | 'PUT', Handler>; exportFile: Record<'GET', Handler> }

const USERS = {
  owner: { id: 'u-ge-owner', email: 'owner@ge.test', name: 'Présidente', role: 'user' },
  accountant: { id: 'u-ge-accountant', email: 'compta@ge.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-ge-viewer', email: 'viewer@ge.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-ge-outsider', email: 'other@ge.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2027-02-10T09:00:00Z')

let books: Books
let other: Books

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown, companyId = books.companyId) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    }),
    { params: Promise.resolve({ id: companyId }) },
  )
}

const base = (companyId = books.companyId) => `/api/companies/${companyId}/general-expenses`

async function view(who: Who = 'accountant'): Promise<GeneralExpensesView> {
  const response = await call(who, routes.statement.GET, 'GET', `${base()}?fiscalYearId=${books.fiscalYearId}`)
  expect(response.status).toBe(200)
  return (await response.json()) as GeneralExpensesView
}

async function payslips(month: string, rows: Array<{ employeeId: string; contractId: string; gross: number; benefitsInKind?: number }>) {
  const period = await prisma.payrollPeriod.create({ data: { companyId: books.companyId, month: new Date(`${month}-01T00:00:00Z`), headcount: 2, source: 'dsn', status: 'closed', closedAt: new Date(`${month}-28T00:00:00Z`) } })
  for (const r of rows) {
    await prisma.payslip.create({
      data: { companyId: books.companyId, payrollPeriodId: period.id, employeeId: r.employeeId, contractId: r.contractId, gross: r.gross, benefitsInKind: r.benefitsInKind ?? 0, employeeContributions: 0, employerContributions: 0, taxable: r.gross, withholding: 0, netPay: r.gross - (r.benefitsInKind ?? 0), employerCost: r.gross },
    })
  }
}

describe.skipIf(!available)('relevé des frais généraux (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('general_expenses')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      statement: (await import('@/app/api/companies/[id]/general-expenses/route')) as unknown as typeof routes.statement,
      exportFile: (await import('@/app/api/companies/[id]/general-expenses/export/route')) as unknown as typeof routes.exportFile,
    }
    books = await seedBooks(prisma, svc, { siren: '980000301', slug: 'ge-a' })
    other = await seedBooks(prisma, svc, { siren: '980000302', slug: 'ge-b' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SASU', corporateTaxRegime: 'simplified' } })
    for (const [who, role] of [['owner', 'companyAdmin'], ['accountant', 'accountant'], ['viewer', 'viewer']] as const) {
      await seedMembership(prisma, USERS[who].id, books.companyId, role)
    }
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')

    const claire = await prisma.employee.create({ data: { companyId: books.companyId, firstName: 'Claire', lastName: 'Martin', jobTitle: 'Présidente' } })
    const bob = await prisma.employee.create({ data: { companyId: books.companyId, firstName: 'Bob', lastName: 'Durand' } })
    const claireContract = await prisma.employmentContract.create({ data: { companyId: books.companyId, employeeId: claire.id, startDate: new Date('2025-01-01T00:00:00Z'), monthlyGross: 30_000 } })
    const bobContract = await prisma.employmentContract.create({ data: { companyId: books.companyId, employeeId: bob.id, startDate: new Date('2025-01-01T00:00:00Z'), monthlyGross: 3_000 } })
    await payslips('2025-06', [{ employeeId: claire.id, contractId: claireContract.id, gross: 20_000 }])
    for (const month of ['2026-01', '2026-02']) {
      await payslips(month, [
        { employeeId: claire.id, contractId: claireContract.id, gross: 30_000, benefitsInKind: 500 },
        { employeeId: bob.id, contractId: bobContract.id, gross: 3_000 },
      ])
    }
    for (const [code, label, amount] of [['623400', 'Cadeaux', '3500.00'], ['625700', 'Réceptions', '1000.00']] as const) {
      const account = await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code, label } })
      await svc.createEntry({
        companyId: books.companyId,
        journalId: books.journals.OD,
        date: '2026-06-15',
        description: label,
        status: 'validated',
        lines: [
          { accountId: account.id, debit: amount, credit: '0' },
          { accountId: books.accounts['512000'], debit: '0', credit: amount },
        ],
      })
    }
  })

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('shows the relevé to the payroll roles only: names and pay', async () => {
    const path = `${base()}?fiscalYearId=${books.fiscalYearId}`
    expect((await call('anonymous', routes.statement.GET, 'GET', path)).status).toBe(401)
    expect((await call('viewer', routes.statement.GET, 'GET', path)).status).toBe(403)
    expect((await call('outsider', routes.statement.GET, 'GET', path)).status).toBe(404)
    // A fiscal year of another company
    expect((await call('accountant', routes.statement.GET, 'GET', `${base()}?fiscalYearId=${other.fiscalYearId}`)).status).toBe(404)
    expect((await call('owner', routes.statement.GET, 'GET', path)).status).toBe(200)
  })

  it('is due: one person paid more than 50 000 €, gifts above 3 000 €', async () => {
    const v = await view()
    expect(v.corporateTax).toBe(true)
    expect(v.current.status).toBe('required')
    expect(v.current.employees).toBe(2)
    expect(v.current.thresholds).toMatchObject({ persons: 5, totalPayCents: 27_000_000, individualPayCents: 5_000_000 })
    expect(v.current.bestPaid.map((p) => [p.rank, p.name, p.jobTitle, p.directPayCents, p.benefitsInKindCents, p.totalCents])).toEqual([
      [1, 'Claire Martin', 'Présidente', 5_900_000, 100_000, 6_000_000],
      [2, 'Bob Durand', null, 600_000, 0, 600_000],
    ])
    expect(Object.fromEntries(v.current.categories.map((c) => [c.category, [c.amountCents, c.origin, c.exceeded]]))).toEqual({
      pay: [6_600_000, 'payslips', true],
      travel: [0, 'books', false],
      vehiclesAndProperty: [0, 'not-entered', false],
      gifts: [350_000, 'books', true],
      reception: [100_000, 'books', false],
    })
    expect(v.current.reasons).toHaveLength(2)
    // The previous exercice, on the same relevé (CGI ann. II art. 36)
    expect(v.previous?.fiscalYear.year).toBe(2025)
    expect(v.previous?.bestPaid.map((p) => [p.name, p.totalCents])).toEqual([['Claire Martin', 2_000_000]])
    expect(v.previous?.status).toBe('not-required')
    // With the 2065
    expect(v.due).toEqual({ date: liasseLegalDate('2026-12-31'), extendedDate: expect.any(String) })
    expect(v.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CGI, art. 54 quater', 'CGI, annexe II, art. 36']))
  })

  it('fills the 2067-SD of 2026 for the closing of 31 December 2026, whose 2067-SD of 2027 is not published yet, and says so', async () => {
    // Regression: @kledg/law 0.25.0 holds the 2067-SD of 2026 only, and the closing files the form of 2027: the card disappeared
    const v = await view()
    expect(v.current.fiscalYear.endDate).toBe('2026-12-31')
    expect(v.current.form).toMatchObject({ millesime: 2026, requestedMillesime: 2027 })
    expect(v.current.form?.lines.map((l) => [l.name, l.columns[4]])).toEqual([
      ['Claire Martin', 60_000],
      ['Bob Durand', 6_000],
    ])
    expect(v.current.form?.gifts).toBe(3_500)
    expect(v.warnings).toContain('Formulaire 2067-SD du millésime 2026, celui de 2027 n’est pas encore publié\u00a0: vérifiez les cases sur le formulaire de l’année.')
  })

  it('saves what the books do not say, for the payroll roles, and reads it back', async () => {
    const body = { fiscalYearId: books.fiscalYearId, vehiclesAndPropertyCents: 3_100_000, giftsCents: 100_000, travelCents: null, receptionCents: null, note: 'Véhicule de la présidente' }
    expect((await call('viewer', routes.statement.PUT, 'PUT', base(), body)).status).toBe(403)
    expect((await call('outsider', routes.statement.PUT, 'PUT', base(other.companyId), body, other.companyId)).status).toBe(404)
    expect((await call('accountant', routes.statement.PUT, 'PUT', base(), { ...body, giftsCents: -1 })).status).toBe(400)
    expect((await call('accountant', routes.statement.PUT, 'PUT', base(), { ...body, fiscalYearId: other.fiscalYearId })).status).toBe(404)
    for (let i = 0; i < 2; i++) expect((await call('accountant', routes.statement.PUT, 'PUT', base(), body)).status).toBe(200)
    expect(await prisma.generalExpensesStatement.count({ where: { companyId: books.companyId } })).toBe(1)
    const v = await view()
    expect(v.current.inputs).toMatchObject({ vehiclesAndPropertyCents: 3_100_000, giftsCents: 100_000, note: 'Véhicule de la présidente' })
    expect(v.current.categories.find((c) => c.category === 'gifts')).toMatchObject({ amountCents: 100_000, origin: 'entered', exceeded: false })
    expect(v.current.categories.find((c) => c.category === 'vehiclesAndProperty')).toMatchObject({ amountCents: 3_100_000, origin: 'entered', exceeded: true })
  })

  it('exports the PDF worksheet for the payroll roles with the export right', async () => {
    const path = `${base()}/export?fiscalYearId=${books.fiscalYearId}`
    expect((await call('viewer', routes.exportFile.GET, 'GET', path)).status).toBe(403)
    const response = await call('owner', routes.exportFile.GET, 'GET', path)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(response.headers.get('content-disposition')).toContain('2067_2026_')
    const text = (await pdfTextLines(new Uint8Array(await response.arrayBuffer())) ?? []).join(' ').replace(/\s+/g, ' ')
    expect(text).toContain('Relevé détaillé des frais généraux (2067-SD)')
    expect(text).toContain('Claire Martin, Présidente')
    expect(text).toContain('Relevé dû')
    // The form of the nearest millésime held, named with the one of the closing
    expect(text).toContain('Formulaire 2067-SD (millésime 2026, celui de 2027 n’est pas encore publié)')
  })

  it('gives the deadlines the status of each exercice and lists the 2067 with the 2065', async () => {
    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const { computeDeadlines } = await import('@/lib/deadlines/engine')
    const facts = await import('../deadline-facts.service')
    const fiscalYears = await prisma.fiscalYear.findMany({ where: { companyId: books.companyId }, select: { id: true, startDate: true, endDate: true } })
    expect(await facts.loadGeneralExpensesStatuses(books.companyId, fiscalYears, '2027-02-10')).toEqual({ [books.closedFiscalYearId]: 'not-required', [books.fiscalYearId]: 'required' })
    const context = await loadDeadlineContext(books.companyId)
    expect(context.generalExpenses).toEqual({ [books.closedFiscalYearId]: 'not-required', [books.fiscalYearId]: 'required' })
    const deadlines = computeDeadlines({ ...context, from: '2027-01-01', to: '2027-12-31' })
    const relevé = deadlines.find((d) => d.id === '2067:2026-12-31')
    const liasse = deadlines.find((d) => d.id === 'liasse:2026-12-31')
    expect(relevé).toMatchObject({ form: '2067-SD', category: 'liasse', date: liasse?.date })
  })
})
