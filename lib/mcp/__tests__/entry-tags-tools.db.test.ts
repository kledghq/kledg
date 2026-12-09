/**
 * Analytic tags given with the lines of an entry through MCP (#197):
 * create_draft_entry (kledg:write) and update_draft_entry (full control)
 * take per line `analytics` (a tag or a key per axis), saved with the entry
 * by the entry services against PostgreSQL. Tagging needs entries:update
 * besides entries:create, like POST /api/entries. The company guard is
 * mocked (it has its own tests) and records the rights asked; skipped
 * without the database server.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const guard = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('mcp_entry_tags')
  return {
    require: vi.fn<(companyId: string, permission: unknown) => Promise<void>>(async () => {}),
    requireFullControl: vi.fn<(companyId: string, permission: unknown) => Promise<void>>(async () => {}),
    requireInstanceAdministrator: vi.fn(),
    companyWhere: vi.fn(async () => ({})),
    companyIds: vi.fn(async () => null),
  }
})

vi.mock('@/lib/rate-limit', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/rate-limit')>()), enforceRateLimit: vi.fn(async () => {}) }))
vi.mock('@/lib/mcp/company-access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mcp/company-access')>()),
  companyGuard: () => guard,
}))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedBooks, type Books } from '@/lib/invoices/__tests__/helpers/books'
import type { ToolResult } from '@/lib/mcp/tool-result'

const available = await testDatabaseAvailable()

type Handler = (args: Record<string, unknown>) => Promise<ToolResult>

let prisma: typeof import('@/lib/prisma').prisma
let svc: typeof import('@/lib/accounting/services/entry-lifecycle.service')
let manage: typeof import('@/lib/analytics/manage-analytics.service')
let keys: typeof import('@/lib/analytics/manage-keys.service')
let registerKledgTools: typeof import('@/lib/mcp/tools').registerKledgTools

function tools(): Map<string, Handler> {
  const handlers = new Map<string, Handler>()
  registerKledgTools(
    { registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler) } as never,
    { user: { id: 'u1', email: 'a@b.c', name: 'Camille', role: 'user' }, canWrite: true, canAdmin: true, caller: { kind: 'apiKey', apiKeyId: 'k1' }, executionMode: 'validation' },
  )
  return handlers
}

const parse = (result: ToolResult) => JSON.parse(result.content[0].text)

describe.skipIf(!available)('analytic tags of the MCP entry tools (PostgreSQL)', () => {
  let books: Books

  beforeAll(async () => {
    await prepareTestDatabase('mcp_entry_tags')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    manage = await import('@/lib/analytics/manage-analytics.service')
    keys = await import('@/lib/analytics/manage-keys.service')
    ;({ registerKledgTools } = await import('@/lib/mcp/tools'))
  })

  beforeEach(async () => {
    vi.clearAllMocks()
    await prepareTestDatabase('mcp_entry_tags')
    books = await seedBooks(prisma, svc, { siren: '940000501', slug: 'mcp-tags' })
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  async function sharesOf(entryId: string) {
    const rows = await prisma.entryLineAllocation.findMany({
      where: { entryLine: { accountingEntryId: entryId } },
      include: { tag: { select: { name: true } }, entryLine: { select: { account: { select: { code: true } } } } },
    })
    return rows.map((r) => [r.entryLine.account.code, r.tag.name, r.amount.toString()]).sort((a, b) => a.join().localeCompare(b.join()))
  }

  it('create_draft_entry tags a line with a tag or a key, asking entries:update besides entries:create', async () => {
    const project = await manage.createAnalyticAxis(books.companyId, { name: 'Projet' })
    const north = await manage.createAnalyticTag(books.companyId, project.id, { name: 'Nord' })
    const site = await manage.createAnalyticAxis(books.companyId, { name: 'Site' })
    const lyon = await manage.createAnalyticTag(books.companyId, site.id, { name: 'Lyon' })
    const paris = await manage.createAnalyticTag(books.companyId, site.id, { name: 'Paris' })
    const half = await keys.createAnalyticKey(books.companyId, site.id, { name: 'Moitié', shares: [{ tagId: lyon.id, percent: 50 }, { tagId: paris.id, percent: 50 }] })

    const result = await tools().get('create_draft_entry')!({
      companyId: books.companyId,
      journalCode: 'AC',
      date: '2026-04-03',
      description: 'Fournitures',
      lines: [
        { accountCode: '6064', debit: 80, credit: 0, analytics: [{ axisId: project.id, tagId: north.id }, { axisId: site.id, keyId: half.id }] },
        { accountCode: '512000', debit: 0, credit: 80 },
      ],
    })
    expect(result.isError).toBeFalsy()
    const { entryId } = parse(result)
    expect(guard.require).toHaveBeenCalledWith(books.companyId, { entries: ['create'] })
    expect(guard.require).toHaveBeenCalledWith(books.companyId, { entries: ['update'] })
    expect(await sharesOf(entryId)).toEqual([
      ['6064', 'Lyon', '40'],
      ['6064', 'Nord', '80'],
      ['6064', 'Paris', '40'],
    ])
    expect(await prisma.auditLog.count({ where: { companyId: books.companyId, action: 'ANALYTIC_ALLOCATIONS_UPDATE' } })).toBe(1)
  })

  it('create_draft_entry without analytics asks only entries:create, and refuses a tag on a bank line', async () => {
    const project = await manage.createAnalyticAxis(books.companyId, { name: 'Projet' })
    const north = await manage.createAnalyticTag(books.companyId, project.id, { name: 'Nord' })
    const handlers = tools()
    const plain = await handlers.get('create_draft_entry')!({
      companyId: books.companyId,
      journalCode: 'AC',
      date: '2026-04-03',
      description: 'Fournitures',
      lines: [
        { accountCode: '6064', debit: 80, credit: 0 },
        { accountCode: '512000', debit: 0, credit: 80 },
      ],
    })
    expect(plain.isError).toBeFalsy()
    expect(guard.require.mock.calls.map(([, permission]) => permission)).toEqual([{ entries: ['create'] }])

    const refused = await handlers.get('create_draft_entry')!({
      companyId: books.companyId,
      journalCode: 'AC',
      date: '2026-04-03',
      description: 'Fournitures',
      lines: [
        { accountCode: '6064', debit: 80, credit: 0 },
        { accountCode: '512000', debit: 0, credit: 80, analytics: [{ axisId: project.id, tagId: north.id }] },
      ],
    })
    expect(refused.isError).toBe(true)
    expect(refused.content[0].text).toMatch(/seules les lignes de charges \(classe 6\) et de produits \(classe 7\)/)
    expect(await prisma.accountingEntry.count({ where: { companyId: books.companyId } })).toBe(1)
  })

  it('update_draft_entry replaces the tag of a line given with its lines', async () => {
    const project = await manage.createAnalyticAxis(books.companyId, { name: 'Projet' })
    const north = await manage.createAnalyticTag(books.companyId, project.id, { name: 'Nord' })
    const south = await manage.createAnalyticTag(books.companyId, project.id, { name: 'Sud' })
    const draft = await svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.AC,
      date: '2026-04-03',
      description: 'Fournitures',
      lines: [
        { accountId: books.accounts['6064'], debit: '80.00', credit: '0', analytics: [{ axisId: project.id, tagId: north.id }] },
        { accountId: books.accounts['512000'], debit: '0', credit: '80.00' },
      ],
    })
    const result = await tools().get('update_draft_entry')!({
      companyId: books.companyId,
      entryId: draft.id,
      lines: [
        { accountCode: '6064', debit: 80, credit: 0, analytics: [{ axisId: project.id, tagId: south.id }] },
        { accountCode: '512000', debit: 0, credit: 80 },
      ],
    })
    expect(result.isError).toBeFalsy()
    expect(guard.requireFullControl).toHaveBeenCalledWith(books.companyId, { entries: ['update'] })
    expect(await sharesOf(draft.id)).toEqual([['6064', 'Sud', '80']])
  })
})
