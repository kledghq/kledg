/**
 * Lines to tag against PostgreSQL (#197, docs/analytique.md; skipped
 * without the server): the class 6 and 7 lines of the fiscal year by their
 * tags on an axis (closing entries left out, filters by account and text,
 * total of the filters), and tagLines giving a tag or a key to lines of many
 * entries, each entry audited, a refused entry listed without stopping the
 * others, lines and tags of another company refused (IDOR).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('lines_to_tag')
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let manage: typeof import('../manage-analytics.service')
let keys: typeof import('../manage-keys.service')
let tagging: typeof import('../set-entry-analytics.service')
let lines: typeof import('../lines-to-tag.service')

describe.skipIf(!available)('lines to tag (PostgreSQL)', () => {
  let books: Books
  let other: Books

  beforeAll(async () => {
    await prepareTestDatabase('lines_to_tag')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    manage = await import('../manage-analytics.service')
    keys = await import('../manage-keys.service')
    tagging = await import('../set-entry-analytics.service')
    lines = await import('../lines-to-tag.service')
  })

  beforeEach(async () => {
    await prepareTestDatabase('lines_to_tag')
    books = await seedBooks(prisma, svc, { siren: '940000301', slug: 'lines-a' })
    other = await seedBooks(prisma, svc, { siren: '940000302', slug: 'lines-b' })
    await prisma.journal.create({ data: { companyId: books.companyId, code: 'CL', label: 'Clôture' } })
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  async function entry(b: Books, date: string, debit: string, credit: string, amount: string, options: { description?: string; closing?: boolean } = {}) {
    const journalId = options.closing ? (await prisma.journal.findFirstOrThrow({ where: { companyId: b.companyId, code: 'CL' } })).id : b.journals.OD
    return svc.createEntry({
      companyId: b.companyId,
      journalId,
      date,
      description: options.description ?? `Écriture ${date}`,
      reference: null,
      status: 'validated',
      closingEntry: options.closing,
      lines: [
        { accountId: b.accounts[debit], debit: amount, credit: '0' },
        { accountId: b.accounts[credit], debit: '0', credit: amount },
      ],
    })
  }

  async function projectAxis(b: Books = books) {
    const axis = await manage.createAnalyticAxis(b.companyId, { name: 'Projet' })
    const north = await manage.createAnalyticTag(b.companyId, axis.id, { name: 'Nord' })
    const south = await manage.createAnalyticTag(b.companyId, axis.id, { name: 'Sud' })
    return { axis, north, south }
  }

  const query = (axisId: string, extra: Record<string, unknown> = {}) => lines.LinesToTagQuerySchema.parse({ axisId, fiscalYearId: books.fiscalYearId, ...extra })
  const lineOf = (e: { lines: Array<{ id: string; account: { code: string } }> }, code: string) => e.lines.find((l) => l.account.code === code)!.id

  it('lists the untagged charge and produit lines, without the closing entries, with their total', async () => {
    const { axis, north } = await projectAxis()
    const rent = await entry(books, '2026-03-02', '6064', '401000', '100.00', { description: 'Papeterie Durand' })
    await entry(books, '2026-04-10', '411000', '706000', '250.00', { description: 'Facture client' })
    const tagged = await entry(books, '2026-05-01', '6241', '401000', '40.00')
    await entry(books, '2026-12-31', '706000', '6064', '10.00', { closing: true })
    await tagging.setEntryAnalytics(books.companyId, tagged.id, { lines: [{ lineId: lineOf(tagged, '6241'), axes: [{ axisId: axis.id, shares: [{ tagId: north.id, percent: 100 }] }] }] })

    const untagged = await lines.listLinesToTag(books.companyId, query(axis.id))
    expect(untagged.lines.map((l) => [l.accountCode, l.amountCents])).toEqual([
      ['706000', -25_000],
      ['6064', 10_000],
    ])
    expect(untagged.total).toBe(2)
    expect(untagged.totalCents).toBe(-15_000)
    expect(untagged.lines[1]).toMatchObject({ entryId: rent.id, label: 'Papeterie Durand', tags: [] })

    const done = await lines.listLinesToTag(books.companyId, query(axis.id, { show: 'tagged' }))
    expect(done.lines.map((l) => [l.accountCode, l.tags])).toEqual([['6241', [{ tagId: north.id, tagName: 'Nord', amountCents: 4_000 }]]])
    expect((await lines.listLinesToTag(books.companyId, query(axis.id, { show: 'all' }))).total).toBe(3)
  })

  it('filters by account, text and period', async () => {
    const { axis } = await projectAxis()
    await entry(books, '2026-03-02', '6064', '401000', '100.00', { description: 'Papeterie Durand' })
    await entry(books, '2026-04-10', '6241', '401000', '30.00', { description: 'Transport Lyon' })
    expect((await lines.listLinesToTag(books.companyId, query(axis.id, { account: '62' }))).lines.map((l) => l.accountCode)).toEqual(['6241'])
    expect((await lines.listLinesToTag(books.companyId, query(axis.id, { search: 'durand' }))).lines.map((l) => l.accountCode)).toEqual(['6064'])
    expect((await lines.listLinesToTag(books.companyId, query(axis.id, { startDate: '2026-04-01' }))).lines.map((l) => l.accountCode)).toEqual(['6241'])
    expect(lines.LinesToTagQuerySchema.safeParse({ axisId: axis.id, account: '401' }).success).toBe(false)
  })

  it('tags lines of several entries with a tag or a key, one audit row per entry', async () => {
    const { axis, north, south } = await projectAxis()
    const a = await entry(books, '2026-03-02', '6064', '401000', '100.00')
    const b = await entry(books, '2026-03-05', '411000', '706000', '300.00')
    const result = await lines.tagLines(books.companyId, { axisId: axis.id, lineIds: [lineOf(a, '6064'), lineOf(b, '706000')], tagId: north.id })
    expect(result).toEqual({ tagged: 2, entries: 2, failed: [] })
    expect(await prisma.auditLog.count({ where: { companyId: books.companyId, action: tagging.ANALYTIC_CHANGE_ACTION } })).toBe(2)

    const key = await keys.createAnalyticKey(books.companyId, axis.id, { name: 'Moitié', shares: [{ tagId: north.id, percent: 50 }, { tagId: south.id, percent: 50 }] })
    await lines.tagLines(books.companyId, { axisId: axis.id, lineIds: [lineOf(b, '706000')], keyId: key.id })
    const allocations = await prisma.entryLineAllocation.findMany({ where: { entryLineId: lineOf(b, '706000') }, select: { tagId: true, amount: true }, orderBy: { tagId: 'asc' } })
    expect(allocations.map((x) => Number(x.amount)).sort()).toEqual([-150, -150])
  })

  it('lists a refused entry with its reason and tags the others', async () => {
    const { axis, north } = await projectAxis()
    const a = await entry(books, '2026-03-02', '6064', '401000', '100.00')
    const b = await entry(books, '2026-03-05', '6241', '401000', '30.00')
    // A supplier line is not a charge: its entry is refused, the other one is tagged
    const result = await lines.tagLines(books.companyId, { axisId: axis.id, lineIds: [lineOf(a, '401000'), lineOf(b, '6241')], tagId: north.id })
    expect(result.tagged).toBe(1)
    expect(result.failed).toEqual([{ entryId: a.id, entryNumber: a.entryNumber, lines: 1, error: expect.stringContaining('classe 6') }])
  })

  it('refuses lines and tags of another company without telling them apart', async () => {
    const { axis, north } = await projectAxis()
    const mine = await entry(books, '2026-03-02', '6064', '401000', '100.00')
    const theirs = await entry(other, '2026-03-02', '6064', '401000', '100.00')
    await expect(lines.tagLines(books.companyId, { axisId: axis.id, lineIds: [lineOf(mine, '6064'), lineOf(theirs, '6064')], tagId: north.id })).rejects.toThrow(
      'Une des lignes est introuvable',
    )
    const foreign = await projectAxis(other)
    await expect(lines.tagLines(books.companyId, { axisId: foreign.axis.id, lineIds: [lineOf(mine, '6064')], tagId: foreign.north.id })).rejects.toThrow('introuvable')
    await expect(lines.listLinesToTag(books.companyId, query(foreign.axis.id))).rejects.toThrow('introuvable')
    expect(await prisma.entryLineAllocation.count()).toBe(0)
  })

  it('caps a request at MAX_LINES_TO_TAG lines', () => {
    const lineIds = Array.from({ length: lines.MAX_LINES_TO_TAG + 1 }, (_, i) => `l${i}`)
    expect(lines.TagLinesBodySchema.safeParse({ axisId: 'a', lineIds, tagId: 't' }).success).toBe(false)
    expect(lines.TagLinesBodySchema.safeParse({ axisId: 'a', lineIds: ['l1'] }).success).toBe(false)
  })
})
