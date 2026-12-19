/**
 * The customer or supplier of an entry line through MCP (#268):
 * create_draft_entry (kledg:write) and update_draft_entry (full control)
 * take per line `tiers`, the auxiliary account number of a tiers of the
 * company, saved on the line with the tiers name; a tiers of the wrong kind
 * for the account, or unknown, is refused. The company guard is mocked (it
 * has its own tests); skipped without the database server.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const guard = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('mcp_entry_tiers')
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

describe.skipIf(!available)('tiers of the MCP entry tools (PostgreSQL)', () => {
  let books: Books

  beforeAll(async () => {
    await prepareTestDatabase('mcp_entry_tiers')
    ;({ prisma } = await import('@/lib/prisma'))
    svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    ;({ registerKledgTools } = await import('@/lib/mcp/tools'))
  })

  beforeEach(async () => {
    vi.clearAllMocks()
    await prepareTestDatabase('mcp_entry_tiers')
    books = await seedBooks(prisma, svc, { siren: '940000682', slug: 'mcp-entry-tiers' })
  })

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  async function auxiliaryOf(entryId: string) {
    const lines = await prisma.entryLine.findMany({
      where: { accountingEntryId: entryId },
      select: { auxiliaryAccountNumber: true, auxiliaryAccountLabel: true, account: { select: { code: true } } },
      orderBy: { createdAt: 'asc' },
    })
    return lines.map((l) => [l.account.code, l.auxiliaryAccountNumber, l.auxiliaryAccountLabel])
  }

  it('create_draft_entry puts the customer on its 411 line', async () => {
    const result = await tools().get('create_draft_entry')!({
      companyId: books.companyId,
      journalCode: 'VE',
      date: '2026-04-03',
      description: 'Facture 42',
      lines: [
        { accountCode: '411000', debit: 120, credit: 0, tiers: 'c00001' },
        { accountCode: '706000', debit: 0, credit: 120 },
      ],
    })
    expect(result.isError).toBeFalsy()
    expect(await auxiliaryOf(parse(result).entryId)).toEqual([
      ['411000', 'C00001', 'Martin SA'],
      ['706000', null, null],
    ])
  })

  it('create_draft_entry refuses a supplier on a 411 line and an unknown tiers, writing nothing', async () => {
    const handlers = tools()
    const wrongKind = await handlers.get('create_draft_entry')!({
      companyId: books.companyId,
      journalCode: 'VE',
      date: '2026-04-03',
      description: 'Facture 42',
      lines: [
        { accountCode: '411000', debit: 120, credit: 0, tiers: 'F00001' },
        { accountCode: '706000', debit: 0, credit: 120 },
      ],
    })
    expect(wrongKind.isError).toBe(true)
    expect(wrongKind.content[0].text).toMatch(/Papeterie Durand est un fournisseur.*compte de fournisseurs \(40, ex\. 401\), pas au compte 411000/)

    const unknown = await handlers.get('create_draft_entry')!({
      companyId: books.companyId,
      journalCode: 'VE',
      date: '2026-04-03',
      description: 'Facture 42',
      lines: [
        { accountCode: '411000', debit: 120, credit: 0, tiers: 'C09999' },
        { accountCode: '706000', debit: 0, credit: 120 },
      ],
    })
    expect(unknown.isError).toBe(true)
    expect(unknown.content[0].text).toMatch(/aucun tiers n'a le compte auxiliaire C09999/)
    expect(await prisma.accountingEntry.count({ where: { companyId: books.companyId } })).toBe(0)
  })

  it('update_draft_entry sets the supplier of a 401 line and answers it in the summary', async () => {
    const draft = await svc.createEntry({
      companyId: books.companyId,
      journalId: books.journals.AC,
      date: '2026-04-03',
      description: 'Facture papeterie',
      lines: [
        { accountId: books.accounts['6064'], debit: '90', credit: '0' },
        { accountId: books.accounts['401000'], debit: '0', credit: '90' },
      ],
    })
    const result = await tools().get('update_draft_entry')!({
      companyId: books.companyId,
      entryId: draft.id,
      lines: [
        { accountCode: '6064', debit: 90, credit: 0 },
        { accountCode: '401000', debit: 0, credit: 90, tiers: 'F00001' },
      ],
    })
    expect(result.isError).toBeFalsy()
    expect(guard.requireFullControl).toHaveBeenCalledWith(books.companyId, { entries: ['update'] })
    expect(await auxiliaryOf(draft.id)).toEqual([
      ['6064', null, null],
      ['401000', 'F00001', 'Papeterie Durand'],
    ])
    expect(JSON.stringify(parse(result))).toContain('"tiers":"F00001","tiersName":"Papeterie Durand"')
  })
})
