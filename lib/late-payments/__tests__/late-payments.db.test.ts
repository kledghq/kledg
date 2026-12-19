/**
 * Late payments between businesses against PostgreSQL (session mocked,
 * roles from member rows; skipped without the server), on 10 July 2026
 * (clock faked). Atelier Nova, SASU:
 * - a sales invoice of 1 200 € to a business, due 31 May 2026 and unpaid:
 *   40 days late, 16,06 € of penalties (12,15 % in June, 12,40 % in July)
 *   and the 40 € indemnity (C. com. L441-10, II; D441-5); its reminder as
 *   PDF and Markdown;
 * - an overdue sale to a consumer and a sale paid on time: left out;
 * - a supplier invoice paid ten days late, and one whose due date goes
 *   beyond the general cap of 60 days (L441-10, I);
 * - the rate of the conditions of sale, applied from three times the legal
 *   interest rate; below it, not valid: the default rate (ECB + 10 points).
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('late_payments')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { pdfTextLines } from '@/lib/receipts/read/pdf-text'
import type { LatePaymentsView } from '../load-late-payments.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let routes: { list: Record<'GET', Handler>; reminder: Record<'GET', Handler>; terms: Record<'PUT', Handler> }

const USERS = {
  owner: { id: 'u-lpy-owner', email: 'owner@lpy.test', name: 'Présidente', role: 'user' },
  viewer: { id: 'u-lpy-viewer', email: 'viewer@lpy.test', name: 'Lecteur', role: 'user' },
  outsider: { id: 'u-lpy-outsider', email: 'other@lpy.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2026-07-10T09:00:00Z')
const ids = {} as Record<string, string>
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown, params: Record<string, string> = {}) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin: 'http://localhost' } } : {}),
    }),
    { params: Promise.resolve({ id: ids.company, ...params }) },
  )
}

const base = () => `/api/companies/${ids.company}`

async function view(who: Who = 'viewer'): Promise<LatePaymentsView> {
  const response = await call(who, routes.list.GET, 'GET', `${base()}/late-payments`)
  expect(response.status).toBe(200)
  return (await response.json()) as LatePaymentsView
}

let n = 0
async function invoice(input: { direction: 'SALE' | 'PURCHASE'; tiersId: string; issue: string; due: string; ttc: number; paidOn?: string }) {
  n++
  const journal = input.direction === 'SALE' ? ids.ve : ids.ac
  const entry = await prisma.accountingEntry.create({ data: { companyId: ids.company, fiscalYearId: ids.fy, journalId: journal, entryNumber: `E-${n}`, date: day(input.issue), description: `Facture ${n}`, status: 'draft' } })
  const row = await prisma.invoice.create({
    data: { companyId: ids.company, direction: input.direction, tiersId: input.tiersId, number: `F-${n}`, issueDate: day(input.issue), dueDate: day(input.due), totalExclTax: input.ttc / 1.2, totalVat: input.ttc - input.ttc / 1.2, totalInclTax: input.ttc, entryId: entry.id },
  })
  if (input.paidOn) {
    const pay = await prisma.accountingEntry.create({ data: { companyId: ids.company, fiscalYearId: ids.fy, journalId: ids.bq, entryNumber: `BQ-${n}`, date: day(input.paidOn), description: 'Règlement', status: 'draft' } })
    const tiersAccount = input.direction === 'SALE' ? ids.a411 : ids.a401
    await prisma.entryLine.createMany({
      data: [
        { accountingEntryId: pay.id, accountingEntryNumber: pay.entryNumber, accountId: input.direction === 'SALE' ? ids.a512 : tiersAccount, accountFiscalYearId: ids.fy, debit: input.ttc, credit: 0 },
        { accountingEntryId: pay.id, accountingEntryNumber: pay.entryNumber, accountId: input.direction === 'SALE' ? tiersAccount : ids.a512, accountFiscalYearId: ids.fy, debit: 0, credit: input.ttc },
      ],
    })
    const line = await prisma.entryLine.findFirstOrThrow({ where: { accountingEntryId: pay.id, accountId: tiersAccount } })
    await prisma.invoicePayment.create({ data: { invoiceId: row.id, entryLineId: line.id, amount: input.ttc } })
  }
  return row.id
}

async function seed() {
  for (const user of Object.values(USERS)) await prisma.user.create({ data: { id: user.id, email: user.email, name: user.name, role: user.role } })
  const company = await prisma.company.create({ data: { name: 'Atelier Nova', slug: 'atelier-nova-lpy', siren: '980000501', legalType: 'SASU', shareCapital: 1000, rcsCity: 'Lyon' } })
  const other = await prisma.company.create({ data: { name: 'Autre', slug: 'autre-lpy', siren: '980000502', legalType: 'SAS' } })
  await prisma.organization.create({ data: { id: 'org-lpy-a', name: 'A', slug: 'org-lpy-a', createdAt: new Date(), companyId: company.id } })
  await prisma.organization.create({ data: { id: 'org-lpy-b', name: 'B', slug: 'org-lpy-b', createdAt: new Date(), companyId: other.id } })
  const members: Array<[string, string, string]> = [
    [USERS.owner.id, 'org-lpy-a', 'companyAdmin'],
    [USERS.viewer.id, 'org-lpy-a', 'viewer'],
    [USERS.outsider.id, 'org-lpy-b', 'companyAdmin'],
  ]
  for (const [userId, organizationId, role] of members) await prisma.member.create({ data: { id: `m-${userId}`, userId, organizationId, role, createdAt: new Date() } })
  const fy = await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2026, startDate: day('2026-01-01'), endDate: day('2026-12-31') } })
  Object.assign(ids, { company: company.id, fy: fy.id })
  const journal = (code: string) => prisma.journal.create({ data: { companyId: company.id, code, label: code } })
  const account = (code: string) => prisma.account.create({ data: { companyId: company.id, fiscalYearId: fy.id, code, label: code } })
  Object.assign(ids, { ve: (await journal('VE')).id, ac: (await journal('AC')).id, bq: (await journal('BQ')).id })
  Object.assign(ids, { a411: (await account('411000')).id, a401: (await account('401000')).id, a512: (await account('512000')).id })
  const tiers = (kind: 'CUSTOMER' | 'SUPPLIER', name: string, siren: string | null, aux: string) => prisma.tiers.create({ data: { companyId: company.id, kind, name, siren, auxiliaryAccountNumber: aux } })
  const pro = await tiers('CUSTOMER', 'Client Pro SARL', '552100554', 'C001')
  const consumer = await tiers('CUSTOMER', 'Jean Particulier', null, 'C002')
  const supplier = await tiers('SUPPLIER', 'Fournisseur SAS', '542065479', 'F001')
  ids.late = await invoice({ direction: 'SALE', tiersId: pro.id, issue: '2026-05-01', due: '2026-05-31', ttc: 1200 })
  ids.consumer = await invoice({ direction: 'SALE', tiersId: consumer.id, issue: '2026-05-01', due: '2026-05-31', ttc: 300 })
  ids.onTime = await invoice({ direction: 'SALE', tiersId: pro.id, issue: '2026-05-01', due: '2026-05-31', ttc: 600, paidOn: '2026-05-30' })
  ids.purchaseLate = await invoice({ direction: 'PURCHASE', tiersId: supplier.id, issue: '2026-05-15', due: '2026-06-15', ttc: 480, paidOn: '2026-06-25' })
  ids.purchaseBeyond = await invoice({ direction: 'PURCHASE', tiersId: supplier.id, issue: '2026-07-01', due: '2026-10-15', ttc: 240 })
}

describe.skipIf(!available)('late payments between businesses (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('late_payments')
    ;({ prisma } = await import('@/lib/prisma'))
    routes = {
      list: (await import('@/app/api/companies/[id]/late-payments/route')) as unknown as typeof routes.list,
      reminder: (await import('@/app/api/companies/[id]/late-payments/[invoiceId]/reminder/route')) as unknown as typeof routes.reminder,
      terms: (await import('@/app/api/companies/[id]/payment-terms/route')) as unknown as typeof routes.terms,
    }
    await seed()
  }, 60_000)

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('reads for every member of the company only', async () => {
    expect((await call('anonymous', routes.list.GET, 'GET', `${base()}/late-payments`)).status).toBe(401)
    expect((await call('outsider', routes.list.GET, 'GET', `${base()}/late-payments`)).status).toBe(404)
  })

  it('computes the penalties and the indemnity a business customer owes', async () => {
    const v = await view()
    expect(v.asOf).toBe('2026-07-10')
    expect(v.agreedRateBp).toBeNull()
    expect(v.rateToday).toMatchObject({ rateBp: 1240, basis: 'default', floorBp: 825, legalInterestRateBp: 275, agreedRateValid: null })
    expect(v.customers.map((c) => c.invoiceId)).toEqual([ids.late])
    expect(v.customers[0].late).toMatchObject({ daysLate: 40, outstandingCents: 120_000, penaltyCents: 1606, indemnityCents: 4_000, complete: true })
    expect(v.customerTotals).toEqual({ penaltyCents: 1606, indemnityCents: 4_000, outstandingCents: 120_000 })
  })

  it('flags the supplier invoices paid late and the due dates beyond the cap', async () => {
    const v = await view()
    const late = v.suppliers.find((s) => s.invoiceId === ids.purchaseLate)
    expect(late?.late).toMatchObject({ daysLate: 10, paidOn: '2026-06-25', outstandingCents: 0 })
    expect(late?.beyondCap).toBeNull()
    const beyond = v.suppliers.find((s) => s.invoiceId === ids.purchaseBeyond)
    expect(beyond?.beyondCap).toBe('2026-09-14')
    expect(v.supplierTotals).toMatchObject({ lateCount: 1, beyondCapCount: 1 })
    // No statutory auditor: the payment delays are not in a management report (L441-14)
    expect(v.report).toMatchObject({ required: false, certifiedAccounts: false })
    expect(v.maxFineCents).toBe(200_000_000)
  })

  it('reads the invoices unpaid at a closing for the tables of the management report (C. com. D441-6, I)', async () => {
    const { loadDelayInvoices } = await import('../load-payment-delays.service')
    const { paymentDelaysTables } = await import('../payment-delays')
    const { paymentDelaysReport } = await import('@kledg/law')
    // Closing on 20 June 2026: the purchase paid on 25 June is still unpaid, the one of 1 July not issued yet
    const read = await loadDelayInvoices(ids.company, '2026-06-20')
    expect(read.truncated).toBe(false)
    expect(read.invoices).toHaveLength(4)
    const law = paymentDelaysReport({ asOf: '2026-06-20', certifiedAccounts: true })
    if (!law.applicable) throw new Error('no version')
    const tables = paymentDelaysTables({ startDate: '2026-01-01', closingDate: '2026-06-20', invoices: read.invoices, law })
    // Issued: 1 200 € and 300 € due 31 May, 20 days late; the 600 € paid on 30 May
    expect(tables.issued.cells.find((c) => c.band === 'd1')).toMatchObject({ count: 2, amountCents: 150_000 })
    expect(tables.issued.yearTotalCents).toBe(210_000)
    expect(tables.received.cells.find((c) => c.band === 'd1')).toMatchObject({ count: 1, amountCents: 48_000, shareBp: 10_000 })
    // Another company's invoices: none
    const other = await prisma.company.findFirstOrThrow({ where: { slug: 'autre-lpy' } })
    expect((await loadDelayInvoices(other.id, '2026-06-20')).invoices).toEqual([])
  })

  it('drafts the reminder of a late invoice, never of another', async () => {
    const path = (id: string, format = 'pdf') => `${base()}/late-payments/${id}/reminder?format=${format}`
    expect((await call('outsider', routes.reminder.GET, 'GET', path(ids.late), undefined, { invoiceId: ids.late })).status).toBe(404)
    expect((await call('owner', routes.reminder.GET, 'GET', path(ids.consumer), undefined, { invoiceId: ids.consumer })).status).toBe(400)
    expect((await call('owner', routes.reminder.GET, 'GET', path(ids.onTime), undefined, { invoiceId: ids.onTime })).status).toBe(400)
    expect((await call('owner', routes.reminder.GET, 'GET', path('missing'), undefined, { invoiceId: 'missing' })).status).toBe(404)
    const pdf = await call('owner', routes.reminder.GET, 'GET', path(ids.late), undefined, { invoiceId: ids.late })
    expect(pdf.status).toBe(200)
    expect(pdf.headers.get('content-type')).toContain('application/pdf')
    const text = ((await pdfTextLines(new Uint8Array(await pdf.arrayBuffer()))) ?? []).join(' ').replace(/\s/g, ' ')
    expect(text).toMatch(/relance de facture impayée/i)
    expect(text).toContain('Client Pro SARL')
    const md = await call('owner', routes.reminder.GET, 'GET', path(ids.late, 'md'), undefined, { invoiceId: ids.late })
    expect(md.status).toBe(200)
    expect((await md.text()).replace(/\s/g, ' ')).toContain('Total à régler')
  })

  it('applies the rate of the conditions of sale from three times the legal interest rate, the default rate below', async () => {
    const put = (body: unknown, who: Who = 'owner') => call(who, routes.terms.PUT, 'PUT', `${base()}/payment-terms`, body)
    expect((await put({ days: 30, endOfMonth: false, latePenaltyRateBp: 1500 }, 'viewer')).status).toBe(403)
    const saved = await put({ days: 30, endOfMonth: false, latePenaltyRateBp: 500 })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ latePenaltyRateBp: 500 })
    const v = await view()
    // 5 % is below 3 x 2,62 % in June and 3 x 2,75 % in July: not valid, the ECB rate + 10 points applies (latePaymentPenaltyRate)
    expect(v.customers[0].late.periods.map((p) => [p.rateBp, p.basis])).toEqual([
      [1215, 'default'],
      [1240, 'default'],
    ])
    expect(v.rateToday).toMatchObject({ agreedRateValid: false, basis: 'default' })
    await put({ days: 30, endOfMonth: false, latePenaltyRateBp: 1000 })
    expect((await view()).customers[0].late.periods.map((p) => [p.rateBp, p.basis])).toEqual([
      [1000, 'agreed'],
      [1000, 'agreed'],
    ])
    await put({ days: 30, endOfMonth: false, latePenaltyRateBp: null })
    expect((await view()).agreedRateBp).toBeNull()
  })
})
