/**
 * The loans register and the 2062 against PostgreSQL (session mocked, roles
 * from member rows; skipped without the server). A SASU at the IS on
 * 10 February 2027 (clock faked), books of 2026:
 * - 20 000 € lent by the president on her current account (455100) on
 *   1 March: more than 5 000 €, the 2062 is due (CGI ann. III art. 49 B);
 * - 50 000 € lent by a bank (164000) on 1 May: dispensed (ann. IV art. 23 L, 4°).
 * Routes for every role, the register, the PDF and the facts of the
 * deadlines. Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('loans')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import { pdfTextLines } from '@/lib/receipts/read/pdf-text'
import { liasseLegalDate } from '@/lib/deadlines/engine'
import type { LoansView } from '../load-loans.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let routes: { list: Record<'GET' | 'POST', Handler>; one: Record<'PUT' | 'DELETE', Handler>; exportFile: Record<'GET', Handler> }

const USERS = {
  owner: { id: 'u-2062-owner', email: 'owner@2062.test', name: 'Présidente', role: 'user' },
  accountant: { id: 'u-2062-accountant', email: 'compta@2062.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-2062-viewer', email: 'viewer@2062.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-2062-outsider', email: 'other@2062.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2027-02-10T09:00:00Z')
const CURRENT_ACCOUNT = { kind: 'associate-current-account', lenderName: 'Camille Martin', lenderAddress: '3 rue Neuve, 69002 Lyon', accountCode: '455100', concludedOn: '2026-03-01', principalCents: 2_000_000, rateBp: 0, repayment: 'on-demand' }

let books: Books
let other: Books

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown, params: Record<string, string> = {}, companyId = books.companyId) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) }),
    { params: Promise.resolve({ id: companyId, ...params }) },
  )
}

const base = () => `/api/companies/${books.companyId}/loans`

async function view(query = ''): Promise<LoansView> {
  const response = await call('viewer', routes.list.GET, 'GET', `${base()}${query}`)
  expect(response.status).toBe(200)
  return (await response.json()) as LoansView
}

describe.skipIf(!available)('loans register and 2062 (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('loans')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      list: (await import('@/app/api/companies/[id]/loans/route')) as unknown as typeof routes.list,
      one: (await import('@/app/api/companies/[id]/loans/[loanId]/route')) as unknown as typeof routes.one,
      exportFile: (await import('@/app/api/companies/[id]/loans/export/route')) as unknown as typeof routes.exportFile,
    }
    books = await seedBooks(prisma, svc, { siren: '980000501', slug: 'loans-a' })
    other = await seedBooks(prisma, svc, { siren: '980000502', slug: 'loans-b' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SASU', corporateTaxRegime: 'simplified' } })
    for (const [who, role] of [['owner', 'companyAdmin'], ['accountant', 'accountant'], ['viewer', 'viewer']] as const) await seedMembership(prisma, USERS[who].id, books.companyId, role)
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')
    const account = async (code: string, label: string) => (await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code, label } })).id
    const current = await account('455100', 'Associés, comptes courants')
    const bank = await account('164000', 'Emprunts auprès des établissements de crédit')
    const a = books.accounts
    const entry = (date: string, description: string, credit: string, amount: string) =>
      svc.createEntry({ companyId: books.companyId, journalId: books.journals.BQ, date, description, status: 'validated', lines: [{ accountId: a['512000'], debit: amount, credit: '0' }, { accountId: credit, debit: '0', credit: amount }] })
    await entry('2026-03-01', 'Apport en compte courant', current, '20000.00')
    await entry('2026-05-01', 'Emprunt bancaire', bank, '50000.00')
  })

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('reads the loans of the previous year and asks to check the sums the register does not cover', async () => {
    expect((await call('anonymous', routes.list.GET, 'GET', base())).status).toBe(401)
    expect((await call('outsider', routes.list.GET, 'GET', base())).status).toBe(404)
    const v = await view()
    expect(v.year).toBe(2026)
    expect(v.corporateTax).toBe(true)
    expect(v.status).toBe('to-check')
    expect(v.thresholdCents).toBe(500_000)
    expect(v.due).toEqual({ date: liasseLegalDate('2026-12-31'), exerciceEnd: '2026-12-31' })
    expect(v.movements.map((m) => [m.accountCode, m.kind, m.creditCents, m.coveredByLoanId])).toEqual([
      ['164000', 'bank', 5_000_000, null],
      ['455100', 'associate-current-account', 2_000_000, null],
    ])
    expect(v.warnings.join(' ')).toMatch(/455100/)
    expect(v.warnings.join(' ')).not.toMatch(/164000/)
  })

  it('records loans for the roles that write; the current account makes the 2062 due, the bank loan is dispensed', async () => {
    expect((await call('viewer', routes.list.POST, 'POST', base(), CURRENT_ACCOUNT)).status).toBe(403)
    expect((await call('accountant', routes.list.POST, 'POST', base(), { ...CURRENT_ACCOUNT, principalCents: 0 })).status).toBe(400)
    const created = await call('accountant', routes.list.POST, 'POST', base(), CURRENT_ACCOUNT)
    expect(created.status).toBe(201)
    const loan = (await created.json()) as { id: string }
    const bank = await call('owner', routes.list.POST, 'POST', base(), { kind: 'bank', lenderName: 'Banque Exemple', accountCode: '164000', concludedOn: '2026-05-01', principalCents: 5_000_000, rateBp: 350, durationMonths: 60, repayment: 'constant-instalments' })
    expect(bank.status).toBe(201)
    const v = await view()
    expect(v.status).toBe('required')
    expect(v.totalCents).toBe(2_000_000)
    expect(v.loans.map((l) => [l.lenderName, l.declaration])).toEqual([
      ['Banque Exemple', 'exempt'],
      ['Camille Martin', 'to-declare'],
    ])
    expect(v.loans[0].schedule.map((s) => s.year)).toEqual([2026, 2027, 2028, 2029, 2030, 2031])
    expect(v.loans[1].missing).toEqual([])
    expect(v.movements.every((m) => m.coveredByLoanId !== null)).toBe(true)
    // Changed, then a loan of another company is not found
    const path = `${base()}/${loan.id}`
    expect((await call('owner', routes.one.PUT, 'PUT', path, { ...CURRENT_ACCOUNT, principalCents: 400_000 }, { loanId: loan.id })).status).toBe(200)
    expect((await view()).loans.find((l) => l.id === loan.id)?.declaration).toBe('under-threshold')
    expect((await call('outsider', routes.one.PUT, 'PUT', path, CURRENT_ACCOUNT, { loanId: loan.id }, other.companyId)).status).toBe(404)
    expect((await call('owner', routes.one.PUT, 'PUT', path, CURRENT_ACCOUNT, { loanId: loan.id })).status).toBe(200)
    // CGI art. 212, I: who the lender is, and the market rate justified; an unknown link is refused
    expect((await call('owner', routes.one.PUT, 'PUT', path, { ...CURRENT_ACCOUNT, lenderLink: 'parent' }, { loanId: loan.id })).status).toBe(400)
    expect((await call('owner', routes.one.PUT, 'PUT', path, { ...CURRENT_ACCOUNT, lenderLink: 'related', marketRateBp: 520 }, { loanId: loan.id })).status).toBe(200)
    expect((await view()).loans.find((l) => l.id === loan.id)).toMatchObject({ lenderLink: 'related', marketRateBp: 520, lenderLinkLabel: expect.stringContaining('Entreprise liée') })
    expect((await view()).lenderLinks.map((l) => l.link)).toEqual(['related', 'associate', 'other'])
    expect((await call('owner', routes.one.PUT, 'PUT', path, CURRENT_ACCOUNT, { loanId: loan.id })).status).toBe(200)
    expect((await view()).loans.find((l) => l.id === loan.id)).toMatchObject({ lenderLink: null, marketRateBp: null })
  })

  it('exports the PDF worksheet, never for a viewer', async () => {
    const path = `${base()}/export?year=2026`
    expect((await call('viewer', routes.exportFile.GET, 'GET', path)).status).toBe(403)
    expect((await call('accountant', routes.exportFile.GET, 'GET', `${base()}/export`)).status).toBe(400)
    const pdf = await call('accountant', routes.exportFile.GET, 'GET', path)
    expect(pdf.status).toBe(200)
    expect(pdf.headers.get('content-type')).toBe('application/pdf')
    expect(pdf.headers.get('content-disposition')).toContain('2062_2026_')
    const text = ((await pdfTextLines(new Uint8Array(await pdf.arrayBuffer()))) ?? []).join(' ').replace(/\s+/g, ' ')
    expect(text).toContain('Camille Martin')
    expect(text).toContain('2062')
  })

  it('tells the deadlines the years whose 2062 is due', async () => {
    const { loadDeadlineContext } = await import('@/lib/deadlines/load-deadlines.service')
    const { computeDeadlines } = await import('@/lib/deadlines/engine')
    const context = await loadDeadlineContext(books.companyId)
    expect(context.loanReturnYears).toEqual({ 2026: 'required' })
    const due = computeDeadlines({ ...context, from: '2027-01-01', to: '2027-12-31' }).find((d) => d.id === '2062:2026')
    expect(due).toMatchObject({ form: '2062', date: liasseLegalDate('2026-12-31') })
    expect(due?.extendedDate ?? null).toBeNull()
  })

  it('deletes a loan of the company only', async () => {
    const loan = await prisma.loan.findFirstOrThrow({ where: { companyId: books.companyId, kind: 'bank' }, select: { id: true } })
    const path = `${base()}/${loan.id}`
    expect((await call('viewer', routes.one.DELETE, 'DELETE', path, undefined, { loanId: loan.id })).status).toBe(403)
    expect((await call('outsider', routes.one.DELETE, 'DELETE', path, undefined, { loanId: loan.id }, other.companyId)).status).toBe(404)
    expect((await call('owner', routes.one.DELETE, 'DELETE', path, undefined, { loanId: loan.id })).status).toBe(204)
    expect((await call('owner', routes.one.DELETE, 'DELETE', path, undefined, { loanId: loan.id })).status).toBe(404)
    expect(await prisma.loan.count({ where: { companyId: books.companyId } })).toBe(1)
  })
})
