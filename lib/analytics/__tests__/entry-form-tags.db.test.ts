/**
 * Analytic tags given with the lines of an entry (#197, docs/analytique.md,
 * entry form, POST and PATCH /api/entries, MCP entry tools) against
 * PostgreSQL (skipped without the server): saved in the transaction that
 * writes the entry, with the audit row of setEntryAnalytics; a tag gives the
 * whole line, a key its split; archived axes, tags and keys, ids of another
 * company or of another axis and balance sheet lines are refused, and the
 * entry is then not written either; on a draft edit, the tags sent replace
 * those of their axis, an axis sent without tag removes them, and the
 * splits of the other axes are kept.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('entry_form_tags')
})

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'

const available = await testDatabaseAvailable()

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let manage: typeof import('../manage-analytics.service')
let keys: typeof import('../manage-keys.service')
let tagging: typeof import('../set-entry-analytics.service')

type LineAnalytics = Array<{ axisId: string; tagId?: string | null; keyId?: string | null }>

describe.skipIf(!available)('analytic tags given with the entry (PostgreSQL)', () => {
  let books: Books
  let other: Books

  beforeAll(async () => {
    await prepareTestDatabase('entry_form_tags')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    manage = await import('../manage-analytics.service')
    keys = await import('../manage-keys.service')
    tagging = await import('../set-entry-analytics.service')
  })

  beforeEach(async () => {
    await prepareTestDatabase('entry_form_tags')
    books = await seedBooks(prisma, svc, { siren: '940000401', slug: 'form-tags-a' })
    other = await seedBooks(prisma, svc, { siren: '940000402', slug: 'form-tags-b' })
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  async function axes() {
    const project = await manage.createAnalyticAxis(books.companyId, { name: 'Projet' })
    const north = await manage.createAnalyticTag(books.companyId, project.id, { name: 'Nord' })
    const south = await manage.createAnalyticTag(books.companyId, project.id, { name: 'Sud' })
    const site = await manage.createAnalyticAxis(books.companyId, { name: 'Site' })
    const lyon = await manage.createAnalyticTag(books.companyId, site.id, { name: 'Lyon' })
    const paris = await manage.createAnalyticTag(books.companyId, site.id, { name: 'Paris' })
    const half = await keys.createAnalyticKey(books.companyId, site.id, { name: 'Moitié', shares: [{ tagId: lyon.id, percent: 50 }, { tagId: paris.id, percent: 50 }] })
    return { project, north, south, site, lyon, paris, half }
  }

  /** A purchase: 6064 and 6241 debited, the bank credited; analytics on the expense lines. */
  function purchase(analytics: { first?: LineAnalytics; second?: LineAnalytics; bank?: LineAnalytics } = {}, status: 'draft' | 'validated' = 'draft') {
    return svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.AC,
      date: '2026-03-02',
      description: 'Fournitures et transport',
      status,
      lines: [
        { accountId: books.accounts['6064'], debit: '100.01', credit: '0', analytics: analytics.first },
        { accountId: books.accounts['6241'], debit: '40.00', credit: '0', analytics: analytics.second },
        { accountId: books.accounts['512000'], debit: '0', credit: '140.01', analytics: analytics.bank },
      ],
    })
  }

  const lineOf = (e: { lines: Array<{ id: string; account: { code: string } }> }, code: string) => e.lines.find((l) => l.account.code === code)!.id

  async function sharesOf(lineId: string) {
    const rows = await prisma.entryLineAllocation.findMany({ where: { entryLineId: lineId }, include: { tag: { select: { name: true, axis: { select: { name: true } } } } } })
    return rows.map((r) => [r.tag.axis.name, r.tag.name, r.amount.toString()]).sort((a, b) => a.join().localeCompare(b.join()))
  }

  const auditRows = () => prisma.auditLog.findMany({ where: { companyId: books.companyId, action: 'ANALYTIC_ALLOCATIONS_UPDATE' }, orderBy: { createdAt: 'asc' } })

  it('tags each line with its tag or key in the transaction that creates the entry, logged like a change made by hand', async () => {
    const { project, north, south, site, half } = await axes()
    const e = await purchase({ first: [{ axisId: project.id, tagId: north.id }, { axisId: site.id, keyId: half.id }], second: [{ axisId: project.id, tagId: south.id }] })

    expect(await sharesOf(lineOf(e, '6064'))).toEqual([
      ['Projet', 'Nord', '100.01'],
      ['Site', 'Lyon', '50'],
      ['Site', 'Paris', '50.01'],
    ])
    expect(await sharesOf(lineOf(e, '6241'))).toEqual([['Projet', 'Sud', '40']])
    expect(await sharesOf(lineOf(e, '512000'))).toEqual([])

    // One row, in the format of setEntryAnalytics: per line and axis the shares before and after, the key named
    const [row, ...rest] = await auditRows()
    expect(rest).toHaveLength(0)
    expect(row.metadata).toMatchObject({
      entryId: e.id,
      status: 'draft',
      changes: [
        { lineId: lineOf(e, '6064'), accountCode: '6064', axisName: 'Projet', before: [], after: [{ tagName: 'Nord', amountCents: 10_001 }] },
        { lineId: lineOf(e, '6064'), accountCode: '6064', axisName: 'Site', keyName: 'Moitié', before: [], after: [{ tagName: 'Lyon', amountCents: 5_000 }, { tagName: 'Paris', amountCents: 5_001 }] },
        { lineId: lineOf(e, '6241'), accountCode: '6241', axisName: 'Projet', before: [], after: [{ tagName: 'Sud', amountCents: 4_000 }] },
      ],
    })
    expect((await tagging.getEntryAnalytics(books.companyId, e.id)).history).toHaveLength(1)
  })

  it('logs the definitive number of an entry created validated', async () => {
    const { project, north } = await axes()
    const e = await purchase({ first: [{ axisId: project.id, tagId: north.id }] }, 'validated')
    expect(e.status).toBe('validated')
    const [row] = await auditRows()
    expect(row.metadata).toMatchObject({ entryNumber: e.entryNumber, status: 'validated' })
    expect(await sharesOf(lineOf(e, '6064'))).toEqual([['Projet', 'Nord', '100.01']])
  })

  it('refuses a balance sheet line, archived axes, tags and keys, another axis or company, and writes nothing then', async () => {
    const { project, north, site, lyon, half } = await axes()
    const foreignAxis = await manage.createAnalyticAxis(other.companyId, { name: 'Projet' })
    const foreignTag = await manage.createAnalyticTag(other.companyId, foreignAxis.id, { name: 'Nord' })
    const refused = async (analytics: Parameters<typeof purchase>[0], status: number, message?: RegExp) => {
      const error = await purchase(analytics).catch((e: unknown) => e)
      expect(error, JSON.stringify(analytics)).toMatchObject({ statusCode: status })
      if (message) expect((error as Error).message).toMatch(message)
    }

    await refused({ bank: [{ axisId: project.id, tagId: north.id }] }, 400, /seules les lignes de charges \(classe 6\) et de produits \(classe 7\)/)
    await refused({ first: [{ axisId: site.id, tagId: north.id }] }, 400, /l'étiquette « Nord » n'est pas de l'axe « Site »/)
    await refused({ first: [{ axisId: project.id, keyId: half.id }] }, 400, /la clé « Moitié » n'est pas de l'axe « Projet »/)
    await refused({ first: [{ axisId: foreignAxis.id, tagId: foreignTag.id }] }, 404)
    await refused({ first: [{ axisId: project.id, tagId: foreignTag.id }] }, 404)
    await refused({ first: [{ axisId: project.id, tagId: north.id }, { axisId: project.id, tagId: north.id }] }, 400, /apparaît deux fois/)

    await manage.updateAnalyticTag(books.companyId, north.id, { archived: true })
    await refused({ first: [{ axisId: project.id, tagId: north.id }] }, 409, /archivée/)
    await keys.updateAnalyticKey(books.companyId, half.id, { archived: true })
    await refused({ first: [{ axisId: site.id, keyId: half.id }] }, 409, /archivée/)
    await manage.updateAnalyticAxis(books.companyId, site.id, { archived: true })
    await refused({ first: [{ axisId: site.id, tagId: lyon.id }] }, 409, /archivée/)

    // The entry and its lines went with the refused tags
    expect(await prisma.accountingEntry.count({ where: { companyId: books.companyId } })).toBe(0)
    expect(await prisma.entryLineAllocation.count()).toBe(0)
    expect(await auditRows()).toHaveLength(0)
  })

  it('on a draft edit, replaces the tags sent, removes an axis sent without tag and keeps the splits of the other axes', async () => {
    const { project, north, south, site, lyon, paris } = await axes()
    const e = await purchase({ first: [{ axisId: project.id, tagId: north.id }], second: [{ axisId: project.id, tagId: north.id }] })
    // A split between two tags, made on the entry page
    await tagging.setEntryAnalytics(books.companyId, e.id, {
      lines: [{ lineId: lineOf(e, '6064'), axes: [{ axisId: site.id, shares: [{ tagId: lyon.id, percent: 60 }, { tagId: paris.id, percent: 40 }] }] }],
    })

    const edited = await svc.updateDraftEntry(
      e.id,
      {
        description: 'Fournitures, transport',
        lines: [
          // Same line: Projet changes to Sud, Site (the split) is not sent and kept
          { accountId: books.accounts['6064'], debit: '100.01', credit: '0', analytics: [{ axisId: project.id, tagId: south.id }] },
          // Its amount changed, its tag on Projet sent again; then removed by an axis sent without tag on a third line
          { accountId: books.accounts['6241'], debit: '30.00', credit: '0', analytics: [{ axisId: project.id, tagId: north.id }] },
          { accountId: books.accounts['6241'], debit: '10.00', credit: '0', analytics: [{ axisId: project.id }] },
          { accountId: books.accounts['512000'], debit: '0', credit: '140.01' },
        ],
      },
      books.companyId,
    )

    const first = lineOf(edited, '6064')
    expect(await sharesOf(first)).toEqual([
      ['Projet', 'Sud', '100.01'],
      ['Site', 'Lyon', '60'],
      ['Site', 'Paris', '40.01'],
    ])
    const transports = edited.lines.filter((l) => l.account.code === '6241')
    const byAmount = new Map(await Promise.all(transports.map(async (l) => [l.debit.toString(), await sharesOf(l.id)] as const)))
    expect(byAmount.get('30')).toEqual([['Projet', 'Nord', '30']])
    expect(byAmount.get('10')).toEqual([])

    const rows = await auditRows()
    expect(rows).toHaveLength(3)
    // The edit is one row: the carried tag of the first line replaced, the line whose amount changed tagged anew
    expect(rows[2].metadata).toMatchObject({
      changes: [
        { lineId: first, axisName: 'Projet', before: [{ tagName: 'Nord', amountCents: 10_001 }], after: [{ tagName: 'Sud', amountCents: 10_001 }] },
        { axisName: 'Projet', before: [], after: [{ tagName: 'Nord', amountCents: 3_000 }] },
      ],
    })
  })

  it('removes the tag of a line when its axis comes without tag', async () => {
    const { project, north } = await axes()
    const e = await purchase({ first: [{ axisId: project.id, tagId: north.id }] })
    const edited = await svc.updateDraftEntry(
      e.id,
      {
        lines: [
          { accountId: books.accounts['6064'], debit: '100.01', credit: '0', analytics: [{ axisId: project.id, tagId: null }] },
          { accountId: books.accounts['6241'], debit: '40.00', credit: '0' },
          { accountId: books.accounts['512000'], debit: '0', credit: '140.01' },
        ],
      },
      books.companyId,
    )
    expect(await sharesOf(lineOf(edited, '6064'))).toEqual([])
    expect((await auditRows()).at(-1)!.metadata).toMatchObject({ changes: [{ axisName: 'Projet', before: [{ tagName: 'Nord' }], after: [] }] })
  })

  it('reads the tags of a line from the body schema, and refuses a tag and a key on one axis', () => {
    expect(tagging.entryLinesAnalyticsInput(['l1', 'l2', 'l3'], [{ analytics: [{ axisId: 'a', tagId: 't' }, { axisId: 'b', keyId: 'k' }] }, {}, { analytics: [{ axisId: 'a' }] }])).toEqual({
      lines: [
        { lineId: 'l1', axes: [{ axisId: 'a', shares: [{ tagId: 't', percent: 100 }] }, { axisId: 'b', keyId: 'k' }] },
        { lineId: 'l3', axes: [{ axisId: 'a', shares: [] }] },
      ],
    })
    expect(tagging.entryLinesAnalyticsInput(['l1'], [{ analytics: [] }])).toBeNull()
    const both = tagging.EntryLineAnalyticSchema.safeParse({ axisId: 'a', tagId: 't', keyId: 'k' })
    expect(both.error?.issues[0].message).toBe('Pour chaque axe, donnez une étiquette ou une clé de répartition, pas les deux.')
  })
})
