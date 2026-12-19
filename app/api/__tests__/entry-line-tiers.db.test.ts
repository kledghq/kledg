/**
 * The customer or supplier of a manual entry line (#268) against
 * PostgreSQL, with only the session mocked: POST /api/entries and PATCH
 * /api/entries/[id] keep the auxiliary account of a 411 or 401 line (named
 * after the tiers when no label is sent), GET answers it again, the draft
 * keeps it when validated, and the validated line counts for its tiers in
 * the auxiliary balance, like a line of a posted invoice.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('entry_line_tiers')
  return { user: null as { id: string; email: string; name: string; role: string } | null }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/rate-limit', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/rate-limit')>()), enforceRateLimit: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let reports: typeof import('@/lib/reports/third-parties/get-third-party-reports.service')
let entries: Record<string, Handler>
let entry: Record<string, Handler>

const ACCOUNTANT = { id: 'u-acc', email: 'acc@test.local', name: 'Comptable', role: 'user' }

async function call(handler: Handler, method: string, path: string, body?: unknown, params: Record<string, string> = {}) {
  state.user = ACCOUNTANT
  const request = new NextRequest(`http://localhost${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  })
  return handler(request, { params: Promise.resolve(params) })
}

describe.skipIf(!available)('tiers of manual entry lines (PostgreSQL)', () => {
  let books: Books

  beforeAll(async () => {
    await prepareTestDatabase('entry_line_tiers')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    reports = await import('@/lib/reports/third-parties/get-third-party-reports.service')
    entries = (await import('@/app/api/entries/route')) as unknown as Record<string, Handler>
    entry = (await import('@/app/api/entries/[id]/route')) as unknown as Record<string, Handler>
  })

  beforeEach(async () => {
    await prepareTestDatabase('entry_line_tiers')
    books = await seedBooks(prisma, svc, { siren: '940000681', slug: 'entry-line-tiers' })
    await seedMembership(prisma, ACCOUNTANT.id, books.companyId, 'accountant')
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  const saleBody = (line: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    companyId: books.companyId,
    fiscalYearId: books.fiscalYearId,
    journalId: books.journals.VE,
    date: '2026-03-02',
    description: 'Facture 42',
    lines: [
      { accountId: books.accounts['411000'], debit: 1200, credit: 0, description: 'Facture 42', ...line },
      { accountId: books.accounts['706000'], debit: 0, credit: 1200, description: 'Prestation' },
    ],
    ...extra,
  })

  async function auxiliaryOf(entryId: string) {
    const lines = await prisma.entryLine.findMany({
      where: { accountingEntryId: entryId },
      select: { auxiliaryAccountNumber: true, auxiliaryAccountLabel: true, account: { select: { code: true } } },
      orderBy: { createdAt: 'asc' },
    })
    return lines.map((l) => [l.account.code, l.auxiliaryAccountNumber, l.auxiliaryAccountLabel])
  }

  it('saves the customer of a 411 draft line, names it after the tiers and answers it again', async () => {
    const created = await call(entries.POST, 'POST', '/api/entries', saleBody({ auxiliaryAccountNumber: 'C00001' }))
    expect(created.status).toBe(201)
    const { id } = await created.json()
    expect(await auxiliaryOf(id)).toEqual([
      ['411000', 'C00001', 'Martin SA'],
      ['706000', null, null],
    ])

    const read = await call(entry.GET, 'GET', `/api/entries/${id}`, undefined, { id })
    const body = await read.json()
    expect(body.lines.find((l: { account: { code: string } }) => l.account.code === '411000')).toMatchObject({
      auxiliaryAccountNumber: 'C00001',
      auxiliaryAccountLabel: 'Martin SA',
    })
    // Still a draft: the auxiliary balance counts validated lines only
    const balance = await reports.getAuxiliaryBalance(books.companyId, { fiscalYearId: books.fiscalYearId })
    expect(balance.customers.tiers).toEqual([])
  })

  it('keeps the customer when the draft is edited and validated, and the line counts in the auxiliary balance', async () => {
    const created = await call(entries.POST, 'POST', '/api/entries', saleBody({ auxiliaryAccountNumber: 'C00001', auxiliaryAccountLabel: 'Martin SA' }))
    const { id } = await created.json()

    const patched = await call(
      entry.PATCH,
      'PATCH',
      `/api/entries/${id}`,
      saleBody({ auxiliaryAccountNumber: 'C00001', auxiliaryAccountLabel: 'Martin SA' }, { description: 'Facture 42 corrigée', status: 'validated' }),
      { id },
    )
    expect(patched.status).toBe(200)
    expect((await patched.json()).status).toBe('validated')
    expect(await auxiliaryOf(id)).toEqual([
      ['411000', 'C00001', 'Martin SA'],
      ['706000', null, null],
    ])

    const balance = await reports.getAuxiliaryBalance(books.companyId, { fiscalYearId: books.fiscalYearId })
    expect(balance.customers.tiers).toEqual([expect.objectContaining({ code: 'C00001', label: 'Martin SA', debitCents: 120000, closingCents: 120000 })])
  })

  it('saves the supplier of a 401 line created validated', async () => {
    const created = await call(entries.POST, 'POST', '/api/entries', {
      companyId: books.companyId,
      fiscalYearId: books.fiscalYearId,
      journalId: books.journals.AC,
      date: '2026-03-03',
      description: 'Facture papeterie',
      status: 'validated',
      lines: [
        { accountId: books.accounts['6064'], debit: 90, credit: 0 },
        { accountId: books.accounts['401000'], debit: 0, credit: 90, auxiliaryAccountNumber: 'F00001' },
      ],
    })
    expect(created.status).toBe(201)
    const balance = await reports.getAuxiliaryBalance(books.companyId, { fiscalYearId: books.fiscalYearId })
    expect(balance.suppliers.tiers).toEqual([expect.objectContaining({ code: 'F00001', label: 'Papeterie Durand', creditCents: 9000 })])
  })

  it('drops the customer when the draft lines are sent again without it, and keeps an unknown auxiliary account as sent', async () => {
    const created = await svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.VE,
      date: '2026-03-02',
      description: 'Import',
      lines: [
        { accountId: books.accounts['411000'], debit: '50', credit: '0', auxiliaryAccountNumber: 'CLI099' },
        { accountId: books.accounts['706000'], debit: '0', credit: '50' },
      ],
    })
    // A number that is no tiers of the company (FEC import): kept, without a label
    expect(await auxiliaryOf(created.id)).toEqual([
      ['411000', 'CLI099', null],
      ['706000', null, null],
    ])
    await svc.updateDraftEntry(created.id, {
      lines: [
        { accountId: books.accounts['411000'], debit: '50', credit: '0' },
        { accountId: books.accounts['706000'], debit: '0', credit: '50' },
      ],
    })
    expect(await auxiliaryOf(created.id)).toEqual([
      ['411000', null, null],
      ['706000', null, null],
    ])
  })
})
