/**
 * Routes of analytic accounting (#197) against PostgreSQL, with only the
 * session mocked (roles come from the members of the database): an
 * accountant creates axes and tags and tags a validated entry, a read-only
 * member reads the tags and the report but changes nothing, another
 * company's axis, tag or entry answers as missing, French messages for bad
 * input, the Excel export, allocation keys (#197 phase 2), the tags of
 * invoices and expense reports and the tag filter of the reports (phase 3). The
 * authorization matrix covers every role on every route.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('analytic_routes')
  return { user: null as { id: string; email: string; name: string; role: string } | null }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/rate-limit', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/rate-limit')>()), enforceRateLimit: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Module = Record<string, Handler>

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
const routes = {} as Record<string, Module>

const USERS = {
  accountant: { id: 'u-acc', email: 'acc@test.local', name: 'Comptable', role: 'user' },
  viewer: { id: 'u-view', email: 'view@test.local', name: 'Lecture', role: 'user' },
  outsider: { id: 'u-out', email: 'out@test.local', name: 'Autre société', role: 'user' },
}

async function call(as: keyof typeof USERS, route: string, method: string, path: string, body?: unknown, params: Record<string, string> = {}) {
  state.user = USERS[as]
  const request = new NextRequest(`http://localhost${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  })
  return routes[route][method](request, { params: Promise.resolve(params) })
}

describe.skipIf(!available)('analytic routes (PostgreSQL)', () => {
  let books: Books
  let other: Books

  beforeAll(async () => {
    await prepareTestDatabase('analytic_routes')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    Object.assign(routes, {
      axes: await import('@/app/api/analytics/axes/route'),
      axis: await import('@/app/api/analytics/axes/[id]/route'),
      axisTags: await import('@/app/api/analytics/axes/[id]/tags/route'),
      tag: await import('@/app/api/analytics/tags/[id]/route'),
      axisKeys: await import('@/app/api/analytics/axes/[id]/keys/route'),
      key: await import('@/app/api/analytics/keys/[id]/route'),
      entry: await import('@/app/api/entries/[id]/analytics/route'),
      entries: await import('@/app/api/entries/route'),
      entryItem: await import('@/app/api/entries/[id]/route'),
      report: await import('@/app/api/reports/analytic/route'),
      excel: await import('@/app/api/reports/analytic/export-excel/route'),
      invoice: await import('@/app/api/invoices/[id]/analytics/route'),
      expenseReport: await import('@/app/api/expense-reports/[id]/analytics/route'),
      trialBalance: await import('@/app/api/reports/trial-balance/route'),
      grandLivre: await import('@/app/api/reports/grand-livre/route'),
      lines: await import('@/app/api/analytics/lines/route'),
      linesTag: await import('@/app/api/analytics/lines/tag/route'),
      ruleApply: await import('@/app/api/transaction-rules/[id]/apply-analytics/route'),
      importFile: await import('@/app/api/analytics/import/route'),
    })
  })

  beforeEach(async () => {
    await prepareTestDatabase('analytic_routes')
    books = await seedBooks(prisma, svc, { siren: '940000301', slug: 'routes-analytic' })
    other = await seedBooks(prisma, svc, { siren: '940000302', slug: 'routes-analytic-b' })
    await seedMembership(prisma, USERS.accountant.id, books.companyId, 'accountant')
    await seedMembership(prisma, USERS.viewer.id, books.companyId, 'viewer')
    await seedMembership(prisma, USERS.outsider.id, other.companyId, 'companyAdmin')
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  async function sale() {
    return svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.VE,
      date: '2026-01-20',
      description: 'Facture janvier',
      status: 'validated',
      lines: [
        { accountId: books.accounts['411000'], debit: '1500.00', credit: '0' },
        { accountId: books.accounts['706000'], debit: '0', credit: '1500.00' },
      ],
    })
  }

  it('lets an accountant tag a validated entry and a read-only member follow the result', async () => {
    const created = await call('accountant', 'axes', 'POST', '/api/analytics/axes', { companyId: books.companyId, name: 'Projet', tags: ['Nord'] })
    expect(created.status).toBe(201)
    const axis = await created.json()
    const north = axis.tags[0]
    const added = await call('accountant', 'axisTags', 'POST', `/api/analytics/axes/${axis.id}/tags`, { name: 'Sud' }, { id: axis.id })
    expect(added.status).toBe(201)
    const south = await added.json()

    const entry = await sale()
    const lineId = entry.lines.find((l) => l.account.code === '706000')!.id
    const tagged = await call('accountant', 'entry', 'PUT', `/api/entries/${entry.id}/analytics`, {
      lines: [{ lineId, axes: [{ axisId: axis.id, shares: [{ tagId: north.id, percent: 80 }, { tagId: south.id, percent: 20 }] }] }],
    }, { id: entry.id })
    expect(tagged.status).toBe(200)
    expect((await tagged.json()).lines.find((l: { id: string }) => l.id === lineId).allocations).toHaveLength(2)

    const read = await call('viewer', 'entry', 'GET', `/api/entries/${entry.id}/analytics`, undefined, { id: entry.id })
    expect(read.status).toBe(200)
    expect((await read.json()).history).toHaveLength(1)
    const listed = await call('viewer', 'axes', 'GET', `/api/analytics/axes?companyId=${books.companyId}`)
    expect((await listed.json())[0].tags.map((t: { name: string; lineCount: number }) => [t.name, t.lineCount])).toEqual([
      ['Nord', 1],
      ['Sud', 1],
    ])

    const report = await call('viewer', 'report', 'GET', `/api/reports/analytic?companyId=${books.companyId}&axisId=${axis.id}`)
    expect(report.status).toBe(200)
    expect((await report.json()).rows.map((r: { name: string; produitsCents: number }) => [r.name, r.produitsCents])).toEqual([
      ['Nord', 120_000],
      ['Sud', 30_000],
    ])

    const excel = await call('accountant', 'excel', 'GET', `/api/reports/analytic/export-excel?companyId=${books.companyId}&axisId=${axis.id}`)
    expect(excel.status).toBe(200)
    expect(excel.headers.get('content-type')).toMatch(/spreadsheetml/)

    // A read-only member changes nothing
    expect((await call('viewer', 'entry', 'PUT', `/api/entries/${entry.id}/analytics`, { lines: [{ lineId, axes: [{ axisId: axis.id, shares: [] }] }] }, { id: entry.id })).status).toBe(403)
    expect((await call('viewer', 'axes', 'POST', '/api/analytics/axes', { companyId: books.companyId, name: 'Activité' })).status).toBe(403)
    expect((await call('viewer', 'axis', 'PATCH', `/api/analytics/axes/${axis.id}`, { name: 'X' }, { id: axis.id })).status).toBe(403)
    expect((await call('viewer', 'tag', 'DELETE', `/api/analytics/tags/${south.id}`, undefined, { id: south.id })).status).toBe(403)

    // A tag in use stays; archived, it keeps its lines
    expect((await call('accountant', 'tag', 'DELETE', `/api/analytics/tags/${south.id}`, undefined, { id: south.id })).status).toBe(409)
    const archived = await call('accountant', 'tag', 'PATCH', `/api/analytics/tags/${south.id}`, { archived: true }, { id: south.id })
    expect((await archived.json()).archived).toBe(true)
    expect((await call('accountant', 'axis', 'DELETE', `/api/analytics/axes/${axis.id}`, undefined, { id: axis.id })).status).toBe(409)
  })

  it('lists the lines to tag and tags several at once, for members with the right', async () => {
    const axis = await (await call('accountant', 'axes', 'POST', '/api/analytics/axes', { companyId: books.companyId, name: 'Projet', tags: ['Nord'] })).json()
    const entry = await sale()
    const lineId = entry.lines.find((l) => l.account.code === '706000')!.id
    const path = `/api/analytics/lines?companyId=${books.companyId}&axisId=${axis.id}&fiscalYearId=${books.fiscalYearId}`

    const listed = await call('viewer', 'lines', 'GET', path)
    expect(listed.status).toBe(200)
    expect((await listed.json()).lines.map((l: { lineId: string }) => l.lineId)).toEqual([lineId])

    const body = { companyId: books.companyId, axisId: axis.id, lineIds: [lineId], tagId: axis.tags[0].id }
    expect((await call('viewer', 'linesTag', 'POST', '/api/analytics/lines/tag', body)).status).toBe(403)
    expect((await call('outsider', 'linesTag', 'POST', '/api/analytics/lines/tag', { ...body, companyId: other.companyId })).status).toBe(404)
    const tagged = await call('accountant', 'linesTag', 'POST', '/api/analytics/lines/tag', body)
    expect(tagged.status).toBe(200)
    expect(await tagged.json()).toMatchObject({ tagged: 1, entries: 1, failed: [] })
    expect((await (await call('viewer', 'lines', 'GET', path)).json()).lines).toEqual([])
  })

  it("applies a rule's tags to past entries for members who may change tags, never to another company's rule", async () => {
    const axis = await (await call('accountant', 'axes', 'POST', '/api/analytics/axes', { companyId: books.companyId, name: 'Projet', tags: ['Nord'] })).json()
    const { createRule } = await import('@/lib/transactions/manage-rules.service')
    const rule = await createRule(books.companyId, {
      name: 'Loyer',
      journalCode: 'BQ',
      conditions: [{ conditionType: 'label', operator: 'contains', value: 'LOYER' }],
      entryLines: [{ accountCode: '6064', lineType: 'auto', amountType: 'full', order: 0 }],
      analytics: [{ axisId: axis.id, tagId: axis.tags[0].id }],
    })
    const path = `/api/transaction-rules/${rule.id}/apply-analytics`
    expect((await call('viewer', 'ruleApply', 'POST', path, { dryRun: true }, { id: rule.id })).status).toBe(403)
    expect((await call('outsider', 'ruleApply', 'POST', path, { dryRun: true }, { id: rule.id })).status).toBe(404)
    const preview = await call('accountant', 'ruleApply', 'POST', path, { dryRun: true }, { id: rule.id })
    expect(preview.status).toBe(200)
    expect(await preview.json()).toEqual({ entries: 0, lines: 0, remaining: 0, dryRun: true })
  })

  it('answers 404 for the axis, tag or entry of another company', async () => {
    const axis = await (await call('accountant', 'axes', 'POST', '/api/analytics/axes', { companyId: books.companyId, name: 'Projet', tags: ['Nord'] })).json()
    const entry = await sale()
    expect((await call('outsider', 'axis', 'PATCH', `/api/analytics/axes/${axis.id}`, { name: 'X' }, { id: axis.id })).status).toBe(404)
    expect((await call('outsider', 'axisTags', 'POST', `/api/analytics/axes/${axis.id}/tags`, { name: 'X' }, { id: axis.id })).status).toBe(404)
    expect((await call('outsider', 'tag', 'DELETE', `/api/analytics/tags/${axis.tags[0].id}`, undefined, { id: axis.tags[0].id })).status).toBe(404)
    expect((await call('outsider', 'entry', 'GET', `/api/entries/${entry.id}/analytics`, undefined, { id: entry.id })).status).toBe(404)
    expect((await call('outsider', 'report', 'GET', `/api/reports/analytic?companyId=${other.companyId}&axisId=${axis.id}`)).status).toBe(404)
  })

  it('manages allocation keys and splits a line by one', async () => {
    const axis = await (await call('accountant', 'axes', 'POST', '/api/analytics/axes', { companyId: books.companyId, name: 'Établissement', tags: ['Lyon', 'Paris'] })).json()
    const [lyon, paris] = axis.tags
    const shares = [
      { tagId: lyon.id, percent: 60 },
      { tagId: paris.id, percent: 40 },
    ]
    const created = await call('accountant', 'axisKeys', 'POST', `/api/analytics/axes/${axis.id}/keys`, { name: 'Loyer', shares }, { id: axis.id })
    expect(created.status).toBe(201)
    const key = await created.json()
    expect(key.shares.map((s: { tagName: string; percent: number }) => [s.tagName, s.percent])).toEqual([
      ['Lyon', 60],
      ['Paris', 40],
    ])

    const short = await call('accountant', 'axisKeys', 'POST', `/api/analytics/axes/${axis.id}/keys`, { name: 'Eau', shares: [{ tagId: lyon.id, percent: 60 }] }, { id: axis.id })
    expect(short.status).toBe(400)
    expect((await short.json()).error).toMatch(/et non 100/)

    const entry = await sale()
    const lineId = entry.lines.find((l) => l.account.code === '706000')!.id
    const tagged = await call('accountant', 'entry', 'PUT', `/api/entries/${entry.id}/analytics`, { lines: [{ lineId, axes: [{ axisId: axis.id, keyId: key.id }] }] }, { id: entry.id })
    expect(tagged.status).toBe(200)
    expect((await tagged.json()).lines.find((l: { id: string }) => l.id === lineId).allocations.map((a: { amountCents: number }) => a.amountCents)).toEqual([-90_000, -60_000])

    expect((await call('viewer', 'key', 'PATCH', `/api/analytics/keys/${key.id}`, { name: 'X' }, { id: key.id })).status).toBe(403)
    expect((await call('outsider', 'key', 'PATCH', `/api/analytics/keys/${key.id}`, { name: 'X' }, { id: key.id })).status).toBe(404)
    const archived = await call('accountant', 'key', 'PATCH', `/api/analytics/keys/${key.id}`, { archived: true }, { id: key.id })
    expect((await archived.json()).archived).toBe(true)
    expect((await call('accountant', 'key', 'DELETE', `/api/analytics/keys/${key.id}`, undefined, { id: key.id })).status).toBe(204)
    // The line keeps the split of the deleted key
    const read = await call('viewer', 'entry', 'GET', `/api/entries/${entry.id}/analytics`, undefined, { id: entry.id })
    expect((await read.json()).lines.find((l: { id: string }) => l.id === lineId).allocations).toHaveLength(2)
  })

  it('tags the lines given with an entry on creation and on a draft edit, in the same request', async () => {
    const axis = await (await call('accountant', 'axes', 'POST', '/api/analytics/axes', { companyId: books.companyId, name: 'Projet', tags: ['Nord', 'Sud'] })).json()
    const [north, south] = axis.tags
    const body = (tagId: string, debit = '120.00') => ({
      companyId: books.companyId,
      journalId: books.journals.AC,
      date: '2026-02-10',
      description: 'Fournitures',
      lines: [
        { accountId: books.accounts['6064'], debit, credit: '0', analytics: [{ axisId: axis.id, tagId }] },
        { accountId: books.accounts['512000'], debit: '0', credit: debit },
      ],
    })
    const created = await call('accountant', 'entries', 'POST', '/api/entries', body(north.id))
    expect(created.status).toBe(201)
    const entry = await created.json()
    const tagsOf = async () => {
      const read = await call('viewer', 'entry', 'GET', `/api/entries/${entry.id}/analytics`, undefined, { id: entry.id })
      return (await read.json()).lines.flatMap((l: { allocations: Array<{ tagName: string; amountCents: number }> }) => l.allocations.map((a) => [a.tagName, a.amountCents]))
    }
    expect(await tagsOf()).toEqual([['Nord', 12_000]])

    const edited = await call('accountant', 'entryItem', 'PATCH', `/api/entries/${entry.id}`, body(south.id, '80.00'), { id: entry.id })
    expect(edited.status).toBe(200)
    expect(await tagsOf()).toEqual([['Sud', 8_000]])

    // A tag and a key on one axis: 400 with the French message, nothing written
    const both = await call('accountant', 'entries', 'POST', '/api/entries', {
      ...body(north.id),
      lines: [{ ...body(north.id).lines[0], analytics: [{ axisId: axis.id, tagId: north.id, keyId: 'k' }] }, body(north.id).lines[1]],
    })
    expect(both.status).toBe(400)
    expect((await both.json()).error).toMatch(/une étiquette ou une clé de répartition, pas les deux/)
    // A tag of another company: 404, the entry is not created either
    const foreign = await (await call('outsider', 'axes', 'POST', '/api/analytics/axes', { companyId: other.companyId, name: 'Projet', tags: ['Nord'] })).json()
    const refused = await call('accountant', 'entries', 'POST', '/api/entries', body(foreign.tags[0].id))
    expect(refused.status).toBe(404)
    expect(await prisma.accountingEntry.count({ where: { companyId: books.companyId } })).toBe(1)
    // A read-only member creates nothing, tags or not
    expect((await call('viewer', 'entries', 'POST', '/api/entries', body(north.id))).status).toBe(403)
  })

  it('validates the input with French messages', async () => {
    const missing = await call('viewer', 'report', 'GET', `/api/reports/analytic?companyId=${books.companyId}`)
    expect(missing.status).toBe(400)
    expect((await missing.json()).error).toMatch(/axe est requis/)

    const axis = await (await call('accountant', 'axes', 'POST', '/api/analytics/axes', { companyId: books.companyId, name: 'Projet', tags: ['Nord'] })).json()
    expect((await call('accountant', 'axes', 'POST', '/api/analytics/axes', { companyId: books.companyId, name: 'projet' })).status).toBe(409)

    const entry = await sale()
    const bank = entry.lines.find((l) => l.account.code === '411000')!.id
    const refused = await call('accountant', 'entry', 'PUT', `/api/entries/${entry.id}/analytics`, {
      lines: [{ lineId: bank, axes: [{ axisId: axis.id, shares: [{ tagId: axis.tags[0].id, percent: 100 }] }] }],
    }, { id: entry.id })
    expect(refused.status).toBe(400)
    expect((await refused.json()).error).toMatch(/classe 6/)
  })

  it('tags an invoice and an expense report before posting, and filters the reports on a tag', async () => {
    const axis = await (await call('accountant', 'axes', 'POST', '/api/analytics/axes', { companyId: books.companyId, name: 'Projet', tags: ['Nord'] })).json()
    const north = axis.tags[0]
    const invoice = await prisma.invoice.create({
      data: {
        companyId: books.companyId,
        direction: 'SALE',
        tiersId: books.customerId,
        number: 'V1',
        issueDate: new Date('2026-03-01T00:00:00Z'),
        dueDate: new Date('2026-03-31T00:00:00Z'),
        typeCode: '380',
        totalExclTax: '100.00',
        totalVat: '20.00',
        totalInclTax: '120.00',
      },
    })
    const path = `/api/invoices/${invoice.id}/analytics`
    const saved = await call('accountant', 'invoice', 'PUT', path, { analytics: [{ axisId: axis.id, tagId: north.id }] }, { id: invoice.id })
    expect(saved.status).toBe(200)
    expect((await saved.json()).analytics.map((a: { name: string }) => a.name)).toEqual(['Nord'])
    const read = await call('viewer', 'invoice', 'GET', path, undefined, { id: invoice.id })
    expect(await read.json()).toMatchObject({ editable: true, entryId: null })
    expect((await call('viewer', 'invoice', 'PUT', path, { analytics: [] }, { id: invoice.id })).status).toBe(403)
    expect((await call('outsider', 'invoice', 'GET', path, undefined, { id: invoice.id })).status).toBe(404)
    const bad = await call('accountant', 'invoice', 'PUT', path, { analytics: 'Nord' }, { id: invoice.id })
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toMatch(/Étiquettes invalides/)

    const claimant = await prisma.expenseClaimant.create({ data: { companyId: books.companyId, kind: 'EMPLOYEE', name: 'Camille Martin', auxiliaryAccountNumber: 'S00001' } })
    const report = await prisma.expenseReport.create({
      data: { companyId: books.companyId, claimantId: claimant.id, number: 'NDF-0001', periodStart: new Date('2026-03-01T00:00:00Z'), periodEnd: new Date('2026-03-31T00:00:00Z'), totalInclTax: '0', recoverableVat: '0', totalExpense: '0' },
    })
    const reportPath = `/api/expense-reports/${report.id}/analytics`
    expect((await call('accountant', 'expenseReport', 'PUT', reportPath, { analytics: [{ axisId: axis.id, tagId: north.id }] }, { id: report.id })).status).toBe(200)
    expect((await (await call('viewer', 'expenseReport', 'GET', reportPath, undefined, { id: report.id })).json()).analytics).toHaveLength(1)
    expect((await call('outsider', 'expenseReport', 'PUT', reportPath, { analytics: [] }, { id: report.id })).status).toBe(404)

    // The trial balance and the general ledger on the tag: its share only
    const entry = await sale()
    const lineId = entry.lines.find((l) => l.account.code === '706000')!.id
    const tagged = await call('accountant', 'entry', 'PUT', `/api/entries/${entry.id}/analytics`, { lines: [{ lineId, axes: [{ axisId: axis.id, shares: [{ tagId: north.id, percent: 100 }] }] }] }, { id: entry.id })
    expect(tagged.status).toBe(200)
    const period = `companyId=${books.companyId}&startDate=2026-01-01&endDate=2026-12-31`
    const balance = await call('viewer', 'trialBalance', 'GET', `/api/reports/trial-balance?${period}&axisId=${axis.id}&tagId=${north.id}`)
    expect(balance.status).toBe(200)
    const body = await balance.json()
    expect(body.analyticTag).toMatchObject({ axisName: 'Projet', tagName: 'Nord' })
    expect(body.balances.map((b: { code: string; movementCredit: number }) => [b.code, b.movementCredit])).toEqual([['706000', 1500]])
    const ledger = await call('viewer', 'grandLivre', 'GET', `/api/reports/grand-livre?${period}&axisId=${axis.id}&tagId=${north.id}`)
    expect(ledger.status).toBe(200)
    const half = await call('viewer', 'trialBalance', 'GET', `/api/reports/trial-balance?${period}&axisId=${axis.id}`)
    expect(half.status).toBe(400)
  })

  it('answers the views of the report, the cross matrix and its sheets, and the grand livre of the lines without tag', async () => {
    const projet = await (await call('accountant', 'axes', 'POST', '/api/analytics/axes', { companyId: books.companyId, name: 'Projet', tags: ['Nord', 'Sud'] })).json()
    const site = await (await call('accountant', 'axes', 'POST', '/api/analytics/axes', { companyId: books.companyId, name: 'Site', tags: ['Lyon'] })).json()
    const entry = await sale()
    const lineId = entry.lines.find((l) => l.account.code === '706000')!.id
    const tagged = await call('accountant', 'entry', 'PUT', `/api/entries/${entry.id}/analytics`, {
      lines: [{ lineId, axes: [{ axisId: projet.id, shares: [{ tagId: projet.tags[0].id, percent: 80 }, { tagId: projet.tags[1].id, percent: 20 }] }] }],
    }, { id: entry.id })
    expect(tagged.status).toBe(200)
    const base = `/api/reports/analytic?companyId=${books.companyId}&axisId=${projet.id}`

    const monthly = await call('viewer', 'report', 'GET', `${base}&view=monthly`)
    expect(monthly.status).toBe(200)
    const monthlyBody = await monthly.json()
    expect(monthlyBody.view).toBe('monthly')
    expect(monthlyBody.monthly.rows.map((r: { name: string; monthsCents: number[] }) => [r.name, r.monthsCents[0]])).toEqual([
      ['Nord', 120_000],
      ['Sud', 30_000],
    ])

    const compared = await call('viewer', 'report', 'GET', `${base}&view=compare`)
    expect((await compared.json()).comparison.previousFiscalYear).toMatchObject({ year: 2025 })

    const crossed = await call('viewer', 'report', 'GET', `${base}&crossAxisId=${site.id}`)
    expect(crossed.status).toBe(200)
    const cross = (await crossed.json()).cross
    expect(cross.columns.map((c: { name: string }) => c.name)).toEqual(['Lyon', 'Sans étiquette (Site)'])
    expect(cross.rows.map((r: { name: string; cellsCents: number[] }) => [r.name, r.cellsCents])).toEqual([
      ['Nord', [0, 120_000]],
      ['Sud', [0, 30_000]],
      ['Sans étiquette (Projet)', [0, 0]],
    ])

    const wrongView = await call('viewer', 'report', 'GET', `${base}&view=weekly`)
    expect(wrongView.status).toBe(400)
    expect((await wrongView.json()).error).toMatch(/Vue inconnue/)
    const sameAxis = await call('viewer', 'report', 'GET', `${base}&crossAxisId=${projet.id}`)
    expect(sameAxis.status).toBe(400)
    expect((await call('outsider', 'report', 'GET', `/api/reports/analytic?companyId=${other.companyId}&axisId=${projet.id}&crossAxisId=${site.id}`)).status).toBe(404)

    const excel = await call('accountant', 'excel', 'GET', `/api/reports/analytic/export-excel?companyId=${books.companyId}&axisId=${projet.id}&view=compare&crossAxisId=${site.id}`)
    expect(excel.status).toBe(200)
    expect((await call('viewer', 'excel', 'GET', `/api/reports/analytic/export-excel?companyId=${books.companyId}&axisId=${projet.id}&view=monthly`)).status).toBe(403)

    // Drill-down of the "Sans étiquette (Site)" row: the 706000 line, whole
    const untagged = await call('viewer', 'grandLivre', 'GET', `/api/reports/grand-livre?companyId=${books.companyId}&fiscalYearId=${books.fiscalYearId}&axisId=${site.id}&tagId=none`)
    expect(untagged.status).toBe(200)
    const ledger = await untagged.json()
    expect(ledger.analyticTag).toMatchObject({ axisName: 'Site', tagId: 'none', tagName: 'Sans étiquette' })
    expect(ledger.accounts.map((a: { account: { code: string }; totals: { credit: number } }) => [a.account.code, a.totals.credit])).toEqual([['706000', 1500]])
    const onProjet = await (await call('viewer', 'grandLivre', 'GET', `/api/reports/grand-livre?companyId=${books.companyId}&fiscalYearId=${books.fiscalYearId}&axisId=${projet.id}&tagId=none`)).json()
    expect(onProjet.accounts).toEqual([])
    expect((await call('outsider', 'grandLivre', 'GET', `/api/reports/grand-livre?companyId=${other.companyId}&axisId=${site.id}&tagId=none`)).status).toBe(404)
  })

  it('imports tags from a CSV file: preview, then import, for the books of the company only', async () => {
    const created = await call('accountant', 'axes', 'POST', '/api/analytics/axes', { companyId: books.companyId, name: 'Projet', tags: ['Nord'] })
    const axis = await created.json()
    const entry = await sale()
    const upload = async (as: keyof typeof USERS, fields: Record<string, string>) => {
      state.user = USERS[as]
      const form = new FormData()
      for (const [name, value] of Object.entries(fields)) form.set(name, value)
      form.set('file', new File([`\uFEFFÉcriture;Compte;Axe;Étiquette;Pourcentage\n${entry.entryNumber};706000;Projet;Nord;100\n`], 'tags.csv', { type: 'text/csv' }))
      return routes.importFile.POST(new NextRequest('http://localhost/api/analytics/import', { method: 'POST', body: form }), { params: Promise.resolve({}) })
    }
    const fields = { companyId: books.companyId, fiscalYearId: books.fiscalYearId }

    const preview = await upload('accountant', fields)
    expect(preview.status).toBe(200)
    expect((await preview.json()).totals).toMatchObject({ rows: 1, refused: 0, linesTagged: 1 })
    expect(await prisma.entryLineAllocation.count()).toBe(0)

    expect((await upload('viewer', { ...fields, mode: 'import' })).status).toBe(403)
    expect((await upload('outsider', { ...fields, mode: 'import' })).status).toBe(404)
    // A member of another company cannot reach this company's fiscal year from its own
    expect((await upload('outsider', { companyId: other.companyId, fiscalYearId: books.fiscalYearId })).status).toBe(404)

    const imported = await upload('accountant', { ...fields, mode: 'import' })
    expect(imported.status).toBe(200)
    expect(await prisma.entryLineAllocation.findMany({ select: { tagId: true } })).toEqual([{ tagId: axis.tags[0].id }])
  })
})
