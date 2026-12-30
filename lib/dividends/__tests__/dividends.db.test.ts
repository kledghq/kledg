/**
 * Dividends against PostgreSQL (session mocked, roles from member rows;
 * skipped without the server). A SASU at the IS on 5 October 2026 (clock
 * faked), exercice 2025 closed on 31 December 2025:
 * - the associés vote on 20 May 2026 10 000 € to Claire Martin (natural
 *   person, France) and 2 000 € to Bob Smith (natural person, not
 *   resident); the allocation of the result (AFF-2025) credited 12 000 € to
 *   457;
 * - Claire is paid 6 000 € on 15 June and 4 000 € on 2 July: 12,8 % (CGI
 *   art. 117 quater) and 18,6 % of prélèvements sociaux in 2026 withheld,
 *   draft entries 457 / 4422, 4423, 512; Bob 2 000 € on 20 June, 12,8 %
 *   withheld at source (CGI art. 187);
 * - the 2777 of June (2 140 €, due 15 July) and of July (1 256 €, due
 *   15 August), the draft of its payment, idempotent;
 * - the IFU 2026 (boxes 2DC, 2CK, 2BH for Claire), due 15 February 2027;
 * - the payment deadline of 30 September 2026 (C. com. L232-13) paid on
 *   the last payment;
 * - routes for every role, exports (text of the PDFs), deletions, the
 *   database constraints.
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('dividends')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import { pdfTextLines } from '@/lib/receipts/read/pdf-text'
import type { DividendsView } from '../load-dividends.service'
import type { Form2777EntryResult } from '../prepare-2777-entry.service'
import type { RecordedPaymentResult } from '../record-dividend-payment.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let routes: {
  list: Record<'GET' | 'POST', Handler>
  one: Record<'PUT' | 'DELETE', Handler>
  payments: Record<'POST', Handler>
  payment: Record<'DELETE', Handler>
  entry2777: Record<'POST', Handler>
  exportFile: Record<'GET', Handler>
}

const USERS = {
  owner: { id: 'u-div-owner', email: 'owner@div.test', name: 'Présidente', role: 'user' },
  accountant: { id: 'u-div-accountant', email: 'compta@div.test', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-div-viewer', email: 'viewer@div.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-div-outsider', email: 'other@div.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2026-10-05T09:00:00Z')

let books: Books
let other: Books
let shareholderId: string
let distributionId: string

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown, params: Record<string, string> = {}, companyId = books.companyId) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    }),
    { params: Promise.resolve({ id: companyId, ...params }) },
  )
}

const base = (companyId = books.companyId) => `/api/companies/${companyId}/dividends`

async function view(who: Who = 'viewer'): Promise<DividendsView> {
  const response = await call(who, routes.list.GET, 'GET', base())
  expect(response.status).toBe(200)
  return (await response.json()) as DividendsView
}

async function pdfText(response: Response): Promise<string> {
  const lines = await pdfTextLines(new Uint8Array(await response.arrayBuffer()))
  return (lines ?? []).join(' ').replace(/\s+/g, ' ')
}

const distribution = () => ({
  fiscalYearId: books.closedFiscalYearId,
  decidedOn: '2026-05-20',
  beneficiaries: [
    { id: 'claire', shareholderId, name: 'Claire Martin', kind: 'natural', resident: true, grossCents: 1_000_000 },
    { id: 'bob', name: 'Bob Smith', kind: 'natural', resident: false, grossCents: 200_000 },
  ],
})

async function pay(beneficiaryId: string, paidOn: string, grossCents: number, who: Who = 'accountant') {
  const response = await call(who, routes.payments.POST, 'POST', `${base()}/payments`, { distributionId, beneficiaryId, paidOn, grossCents })
  return { status: response.status, result: (await response.json()) as RecordedPaymentResult & { error?: string } }
}

describe.skipIf(!available)('dividends (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('dividends')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    routes = {
      list: (await import('@/app/api/companies/[id]/dividends/route')) as unknown as typeof routes.list,
      one: (await import('@/app/api/companies/[id]/dividends/[distributionId]/route')) as unknown as typeof routes.one,
      payments: (await import('@/app/api/companies/[id]/dividends/payments/route')) as unknown as typeof routes.payments,
      payment: (await import('@/app/api/companies/[id]/dividends/payments/[paymentId]/route')) as unknown as typeof routes.payment,
      entry2777: (await import('@/app/api/companies/[id]/dividends/2777-entry/route')) as unknown as typeof routes.entry2777,
      exportFile: (await import('@/app/api/companies/[id]/dividends/export/route')) as unknown as typeof routes.exportFile,
    }
    books = await seedBooks(prisma, svc, { siren: '980000201', slug: 'div-a' })
    other = await seedBooks(prisma, svc, { siren: '980000202', slug: 'div-b' })
    await prisma.company.update({ where: { id: books.companyId }, data: { legalType: 'SASU', corporateTaxRegime: 'simplified', defaultBankAccountCode: '512000' } })
    for (const [who, role] of [['owner', 'companyAdmin'], ['accountant', 'accountant'], ['viewer', 'viewer']] as const) {
      await seedMembership(prisma, USERS[who].id, books.companyId, role)
    }
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')
    const person = await prisma.person.create({ data: { companyId: books.companyId, firstName: 'Claire', name: 'Martin', birthDate: new Date('1980-04-02T00:00:00Z'), birthCity: 'Lyon' } })
    shareholderId = (await prisma.shareholder.create({ data: { companyId: books.companyId, type: 'PHYSICAL', personId: person.id, sharePercentage: 100 } })).id
    // The allocation of the result 2025, booked in 2026: 12 000 € to 457
    const result = await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code: '120000', label: 'Résultat de l’exercice (bénéfice)' } })
    const payable = await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code: '457000', label: 'Associés - Dividendes à payer' } })
    await svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.OD,
      date: '2026-05-20',
      description: 'Affectation du résultat 2025',
      reference: 'AFF-2025',
      status: 'validated',
      lines: [
        { accountId: result.id, debit: '12000.00', credit: '0' },
        { accountId: payable.id, debit: '0', credit: '12000.00' },
      ],
    })
  })

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('records a distribution for the company administrator and the accountant, never for a viewer or another company', async () => {
    expect((await call('anonymous', routes.list.POST, 'POST', base(), distribution())).status).toBe(401)
    expect((await call('viewer', routes.list.POST, 'POST', base(), distribution())).status).toBe(403)
    expect((await call('outsider', routes.list.POST, 'POST', base(), distribution())).status).toBe(404)
    // A decision before the closing of the exercice is refused
    const early = await call('accountant', routes.list.POST, 'POST', base(), { ...distribution(), decidedOn: '2025-12-15' })
    expect(early.status).toBe(400)
    // Above what the allocation of the result credited to 457 (C. com. L232-11): refused
    const above = distribution()
    above.beneficiaries[1].grossCents = 200_001
    const refused = await call('accountant', routes.list.POST, 'POST', base(), above)
    expect(refused.status).toBe(400)
    expect(JSON.stringify(await refused.json())).toContain('affectation du résultat')
    const created = await call('accountant', routes.list.POST, 'POST', base(), distribution())
    expect(created.status).toBe(201)
    distributionId = ((await created.json()) as { id: string }).id
    const v = await view()
    expect(v.corporateTax).toBe(true)
    expect(v.shareholders).toEqual([{ id: shareholderId, name: 'Claire Martin', kind: 'natural', sharePercent: 100 }])
    expect(v.distributions[0]).toMatchObject({ id: distributionId, totalCents: 1_200_000, paidCents: 0, paymentDeadline: '2026-09-30', allocatedCents: 1_200_000 })
    expect(v.forms2777).toEqual([])
  })

  it('records the payments with what is withheld on their day and a draft entry 457 / 4422, 4423, 512', async () => {
    expect((await pay('claire', '2026-06-15', 600_000, 'viewer')).status).toBe(403)
    const first = await pay('claire', '2026-06-15', 600_000)
    expect(first.status).toBe(201)
    expect(first.result.withholding).toMatchObject({ regime: 'pfnl', incomeTaxCents: 76_800, csgCents: 63_600, crdsCents: 3_000, solidarityCents: 45_000, netCents: 411_600 })
    const entry = await prisma.accountingEntry.findUniqueOrThrow({
      where: { id: first.result.entryId },
      select: { status: true, date: true, reference: true, journal: { select: { code: true } }, lines: { select: { debit: true, credit: true, account: { select: { code: true } } } } },
    })
    expect(entry).toMatchObject({ status: 'draft', reference: first.result.reference, journal: { code: 'BQ' } })
    expect(entry.date.toISOString().slice(0, 10)).toBe('2026-06-15')
    expect(entry.lines.map((l) => [l.account.code, Number(l.debit), Number(l.credit)]).sort()).toEqual([
      ['4422', 0, 768],
      ['4423', 0, 1116],
      ['457000', 6000, 0],
      ['512000', 0, 4116],
    ])
    // More than what is left: refused
    const over = await pay('claire', '2026-06-20', 500_000)
    expect(over.status).toBe(400)
    expect(over.result.error).toMatch(/Il reste 4\s000,00/)
    // Before the decision: refused
    expect((await pay('claire', '2026-05-01', 100_000)).status).toBe(400)
    expect((await pay('bob', '2026-06-20', 200_000)).result.withholding).toMatchObject({ regime: 'non-resident', incomeTaxCents: 25_600, csgCents: 0, netCents: 174_400 })
    expect((await pay('claire', '2026-07-02', 400_000)).status).toBe(201)
  })

  it('gives the 2777 of each month, the IFU of the year and the deadlines with their status', async () => {
    const v = await view()
    expect(v.distributions[0]).toMatchObject({ paidCents: 1_200_000, remainingCents: 0 })
    expect(v.forms2777.map((f) => [f.month, f.totalCents, f.dueDate, f.deadline?.status.status])).toEqual([
      ['2026-07', 125_600, '2026-08-15', 'overdue'],
      ['2026-06', 214_000, '2026-07-15', 'overdue'],
    ])
    // Rcm2777_2026_declaration.declaration of @kledg/law in whole euros, the retenue of the non-resident (natural person) on line HE of cadre 7
    expect(v.forms2777[1].lines.map((l) => [l.code, l.amountCents])).toEqual([
      ['EA', 76_800],
      ['QI', 63_600],
      ['QH', 45_000],
      ['AAC', 3_000],
      ['HE', 25_600],
    ])
    const [ifu] = v.ifus
    expect(ifu).toMatchObject({ year: 2026, dueDate: '2027-02-15' })
    expect(ifu.beneficiaries.map((b) => [b.name, b.grossCents, b.incomeTaxCents, b.socialCents, b.nonResidentCents])).toEqual([
      ['Bob Smith', 200_000, 0, 0, 25_600],
      ['Claire Martin', 1_000_000, 128_000, 186_000, 0],
    ])
    expect(ifu.beneficiaries[1].boxes.map((b) => [b.zone, b.box, b.amountCents])).toEqual([
      ['AY', '2DC', 1_000_000],
      ['AD', '2CK', 128_000],
      ['DQ', '2BH', 1_000_000],
    ])
    const payment = v.deadlines.find((d) => d.ruleId === 'dividendes-paiement')
    expect(payment).toMatchObject({ id: `dividendes-paiement:${distributionId}`, date: '2026-09-30', status: { status: 'paid', paidOn: '2026-07-02', paidFrom: 'dividends' } })
  })

  it('prepares the payment of the 2777 as an idempotent draft on its due day', async () => {
    const prepare = async (month: string, who: Who = 'accountant') => {
      const response = await call(who, routes.entry2777.POST, 'POST', `${base()}/2777-entry`, { month })
      return { status: response.status, result: (await response.json()) as Form2777EntryResult }
    }
    expect((await prepare('2026-06', 'viewer')).status).toBe(403)
    const created = await prepare('2026-06')
    expect(created.status).toBe(201)
    expect(created.result).toMatchObject({ status: 'created', reference: '2777-2026-06' })
    expect(created.result.lines.map((l) => [l.code, l.debitCents, l.creditCents])).toEqual([
      ['4422', 76_800, 0],
      ['4423', 137_200, 0],
      ['512000', 0, 214_000],
    ])
    const again = await prepare('2026-06')
    expect([again.status, again.result.status]).toEqual([200, 'unchanged'])
    expect((await prepare('2026-05')).result.status).toBe('nothing')
  })

  it('exports the 2777 and the IFU as PDF worksheets', async () => {
    expect((await call('viewer', routes.exportFile.GET, 'GET', `${base()}/export?document=2777&month=2026-06`)).status).toBe(403)
    const form = await call('accountant', routes.exportFile.GET, 'GET', `${base()}/export?document=2777&month=2026-06`)
    expect(form.status).toBe(200)
    expect(form.headers.get('content-type')).toContain('application/pdf')
    const formText = await pdfText(form)
    expect(formText).toContain('2777-SD')
    expect(formText).toMatch(/2\s?140,00/)
    expect(formText).toContain('15/07/2026')
    const ifu = await call('accountant', routes.exportFile.GET, 'GET', `${base()}/export?document=ifu&year=2026`)
    expect(ifu.status).toBe(200)
    const ifuText = await pdfText(ifu)
    expect(ifuText).toContain('Claire Martin')
    expect(ifuText).toContain('2DC')
    expect(ifuText).toContain('Lyon')
    const copy = await call('accountant', routes.exportFile.GET, 'GET', `${base()}/export?document=ifu&year=2026&beneficiaryId=${shareholderId}`)
    expect(copy.status).toBe(200)
    expect(await pdfText(copy)).not.toContain('Bob Smith')
    expect((await call('accountant', routes.exportFile.GET, 'GET', `${base()}/export?document=ifu&year=2025`)).status).toBe(404)
  })

  it('refuses to shrink a share below what was paid, to delete a distribution with payments, and a payment whose entry is validated', async () => {
    const shrink = { ...distribution(), beneficiaries: distribution().beneficiaries.map((b) => (b.id === 'claire' ? { ...b, grossCents: 500_000 } : b)) }
    expect((await call('accountant', routes.one.PUT, 'PUT', `${base()}/${distributionId}`, shrink, { distributionId })).status).toBe(400)
    expect((await call('accountant', routes.one.DELETE, 'DELETE', `${base()}/${distributionId}`, undefined, { distributionId })).status).toBe(409)
    const v = await view()
    const [july] = v.distributions[0].payments.filter((p) => p.paidOn === '2026-07-02')
    const [june] = v.distributions[0].payments.filter((p) => p.paidOn === '2026-06-15')
    await svc.validateEntries(books.companyId, [june.entry!.id])
    const refused = await call('accountant', routes.payment.DELETE, 'DELETE', `${base()}/payments/${june.id}`, undefined, { paymentId: june.id })
    expect(refused.status).toBe(409)
    expect((await call('viewer', routes.payment.DELETE, 'DELETE', `${base()}/payments/${july.id}`, undefined, { paymentId: july.id })).status).toBe(403)
    expect((await call('accountant', routes.payment.DELETE, 'DELETE', `${base()}/payments/${july.id}`, undefined, { paymentId: july.id })).status).toBe(200)
    expect(await prisma.accountingEntry.count({ where: { id: july.entry!.id } })).toBe(0)
    expect((await view()).distributions[0]).toMatchObject({ paidCents: 800_000, remainingCents: 400_000 })
  })

  it('keeps the amounts of a payment consistent in the database', async () => {
    await expect(
      prisma.dividendPayment.create({
        data: { companyId: books.companyId, distributionId, beneficiaryId: 'claire', paidOn: new Date('2026-08-01T00:00:00Z'), regime: 'pfnl', incomeTaxRateBp: 1_280, gross: 100, incomeTax: 12.8, csg: 0, crds: 0, solidarity: 0, net: 80, reference: 'DIV-BAD' },
      }),
    ).rejects.toThrow()
    await expect(
      prisma.dividendDistribution.create({ data: { companyId: books.companyId, fiscalYearId: books.closedFiscalYearId, decidedOn: new Date('2026-05-20T00:00:00Z'), beneficiaries: {}, totalAmount: 0 } }),
    ).rejects.toThrow()
  })
})
