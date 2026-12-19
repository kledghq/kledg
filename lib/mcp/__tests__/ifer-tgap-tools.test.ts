/**
 * MCP tools of the IFER (lib/mcp/local-tax-tools.ts get_ifer,
 * lib/mcp/drafts/records.ts save_ifer_installations) and of the TGAP
 * (lib/mcp/small-returns-tools.ts get_tgap, lib/mcp/drafts/small-returns.ts
 * save_tgap_facts): the read tools check reports:read and return euros of
 * views the law computed; the draft tools exist only with kledg:write,
 * check entries:create and send cents to the services. Services mocked (the
 * PostgreSQL test of lib/other-taxes runs them).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const guard = vi.hoisted(() => ({
  require: vi.fn(async () => {}),
  requireFullControl: vi.fn(async () => {}),
  companyWhere: vi.fn(async () => ({})),
  companyIds: vi.fn(async () => null),
}))

vi.mock('@/lib/prisma', async () => (await import('@/lib/__tests__/helpers/prisma-mock')).prismaModuleMock())
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn() }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn() }))
vi.mock('@/lib/mcp/company-access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mcp/company-access')>()),
  companyGuard: () => guard,
}))
vi.mock('@/lib/local-taxes/ifer.service', () => ({ loadIfer: vi.fn(), saveIferInstallations: vi.fn(), loadIferDeadlines: vi.fn(async () => []) }))
vi.mock('@/lib/other-taxes/tgap.service', () => ({ loadTgap: vi.fn(), saveTgapFacts: vi.fn(), loadTgapDeadlines: vi.fn(async () => []) }))

import { registerKledgTools } from '@/lib/mcp/tools'
import { iferYear } from '@/lib/local-taxes/ifer'
import { loadIfer, saveIferInstallations, type IferView } from '@/lib/local-taxes/ifer.service'
import { tgapYear, type TgapYearFacts } from '@/lib/other-taxes/tgap'
import { loadTgap, saveTgapFacts, type TgapView } from '@/lib/other-taxes/tgap.service'
import type { ToolResult } from '@/lib/mcp/tool-result'

type Handler = (args: Record<string, unknown>) => Promise<ToolResult>

function tools(canWrite: boolean) {
  const handlers = new Map<string, Handler>()
  registerKledgTools(
    { registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler) } as never,
    { user: { id: 'u1', email: 'a@b.c', name: 'Camille', role: 'user' }, canWrite, canAdmin: false, caller: { kind: 'apiKey', apiKeyId: 'k1' }, executionMode: 'validation' },
  )
  return handlers
}

const parse = (result: ToolResult) => {
  expect(result.isError, result.content[0].text).toBeFalsy()
  return JSON.parse(result.content[0].text)
}

const ifer2026 = (): IferView => ({ ...iferYear({ year: 2026, installations: [{ id: 'parc', kind: 'wind', powerKw: 30_000_000 }], cfeAvisCents: 26_000_000_000 }), today: '2026-11-20', previousYear: null })
const TGAP: TgapYearFacts = { year: 2025, components: [{ component: 'extraction-materials' }], lines: [{ id: 'g', operation: 'extraction-materials', quantity: 200_000_000, indexedRateCents: 21 }], waste: [] }
const tgap2025 = (): TgapView => ({ ...tgapYear({ year: 2025, facts: TGAP, vatRegime: 'none', returnDue: () => null }), today: '2026-11-20', recordedYears: [2025] })

beforeEach(() => vi.clearAllMocks())

describe('read tools', () => {
  it('get_ifer reads the IFER of the law in euros, with the part of the CFE avis', async () => {
    vi.mocked(loadIfer).mockResolvedValue(ifer2026())
    const data = parse(await tools(false).get('get_ifer')!({ companyId: 'c1', year: 2026 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(loadIfer).toHaveBeenCalledWith('c1', { year: 2026 })
    expect(data.computed).toMatchObject({ total: 258_600_000, due: 258_600_000, declarationDueOn: '2026-05-05' })
    expect(data.computed.lines[0]).toMatchObject({ tariff: 8.62, amount: 258_600_000 })
    expect(data.cfeAvis).toEqual({ total: 260_000_000, ifer: 258_600_000, other: 1_400_000 })
    expect(data.reviewUrl).toMatch(/impots-locaux$/)
  })

  it('get_tgap reads the TGAP in euros, the indexed rate and the return at the collection office', async () => {
    vi.mocked(loadTgap).mockResolvedValue(tgap2025())
    const data = parse(await tools(false).get('get_tgap')!({ companyId: 'c1', year: 2025 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(data).toMatchObject({ active: true, total: 42_000_000, complete: true })
    expect(data.lines[0]).toMatchObject({ rateGiven: false, indexedRate: 0.21, amount: 42_000_000, amountFrom: 'indexed' })
    expect(data.calendar).toMatchObject({ return: 'collection-office', dueOn: '2026-04-25' })
    expect(data.reviewUrl).toMatch(/taxes-diverses$/)
  })
})

describe('draft tools', () => {
  it('exist only with kledg:write', () => {
    for (const name of ['save_ifer_installations', 'save_tgap_facts']) {
      expect(tools(false).has(name), name).toBe(false)
      expect(tools(true).has(name), name).toBe(true)
    }
  })

  it('save_ifer_installations sends the installations', async () => {
    vi.mocked(saveIferInstallations).mockResolvedValue(ifer2026())
    const data = parse(await tools(true).get('save_ifer_installations')!({ companyId: 'c1', year: 2026, installations: [{ id: 'parc', kind: 'wind', powerKw: 30_000_000 }] }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(saveIferInstallations).toHaveBeenCalledWith('c1', { year: 2026, installations: [{ id: 'parc', kind: 'wind', powerKw: 30_000_000 }] }, { userId: 'u1' })
    expect(data.changes.computed.total).toBe(258_600_000)
  })

  it('save_tgap_facts sends the indexed rate in cents', async () => {
    vi.mocked(saveTgapFacts).mockResolvedValue(tgap2025())
    const data = parse(await tools(true).get('save_tgap_facts')!({ companyId: 'c1', year: 2025, components: [{ component: 'extraction-materials' }], lines: [{ id: 'g', operation: 'extraction-materials', quantity: 200_000_000, indexedRate: 0.21 }], waste: [] }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(saveTgapFacts).toHaveBeenCalledWith('c1', TGAP)
    expect(data.changes).toMatchObject({ year: 2025, active: true, total: 42_000_000, complete: true })
  })
})
