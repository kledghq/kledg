/**
 * MCP tools of the page Modifications de la société
 * (lib/mcp/company-change-tools.ts, lib/mcp/drafts/company-changes.ts,
 * cancel_company_change in lib/mcp/full-control/records.ts):
 * get_company_changes checks reports:read and returns euros; the draft
 * tools exist only with kledg:write, check settings:update and send cents
 * to the services; the cancellation exists only with kledg:admin. Services
 * are mocked (the PostgreSQL test
 * lib/company-changes/__tests__/company-changes.db.test.ts runs them).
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
vi.mock('@/lib/company-changes/load-company-changes.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/company-changes/load-company-changes.service')>()),
  loadCompanyChanges: vi.fn(),
  loadCapitalPayUp: vi.fn(),
}))
vi.mock('@/lib/company-changes/record-company-change.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/company-changes/record-company-change.service')>()),
  recordCompanyChange: vi.fn(),
  applyCompanyChange: vi.fn(),
  recordChangeFormalities: vi.fn(),
}))
vi.mock('@/lib/company-changes/capital-payup.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/company-changes/capital-payup.service')>()),
  declareIncorporationSubscription: vi.fn(),
  recordCapitalCall: vi.fn(),
  recordCallPayment: vi.fn(),
}))
vi.mock('@/lib/company-changes/prepare-capital-entry.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/company-changes/prepare-capital-entry.service')>()),
  prepareCapitalEntry: vi.fn(),
}))

import { registerKledgTools } from '@/lib/mcp/tools'
import { loadCapitalPayUp, loadCompanyChanges, type CapitalPayUpView, type CompanyChangesView } from '@/lib/company-changes/load-company-changes.service'
import { applyCompanyChange, recordChangeFormalities, recordCompanyChange } from '@/lib/company-changes/record-company-change.service'
import { declareIncorporationSubscription, recordCallPayment, recordCapitalCall } from '@/lib/company-changes/capital-payup.service'
import { prepareCapitalEntry } from '@/lib/company-changes/prepare-capital-entry.service'
import type { ToolResult } from '@/lib/mcp/tool-result'

type Handler = (args: Record<string, unknown>) => Promise<ToolResult>

function tools(canWrite: boolean, canAdmin = false) {
  const handlers = new Map<string, Handler>()
  registerKledgTools(
    { registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler) } as never,
    { user: { id: 'u1', email: 'a@b.c', name: 'Camille', role: 'user' }, canWrite, canAdmin, caller: { kind: 'apiKey', apiKeyId: 'k1' }, executionMode: 'validation' },
  )
  return handlers
}

const parse = (result: ToolResult) => {
  expect(result.isError, result.content[0].text).toBeFalsy()
  return JSON.parse(result.content[0].text)
}

const WRITE = { settings: ['update'] }

beforeEach(() => vi.clearAllMocks())

describe('get_company_changes', () => {
  it('reads the changes and the unpaid capital in euros with reports:read', async () => {
    vi.mocked(loadCompanyChanges).mockResolvedValue({ today: '2026-10-05', changes: [{ id: 'chg1', kind: 'name', filingDeadline: '2026-10-15' }], nominalCents: 100 } as unknown as CompanyChangesView)
    vi.mocked(loadCapitalPayUp).mockResolvedValue({ today: '2026-10-05', subscriptions: [], uncalledCents: 50_000, calledUnpaidCents: 0, books: null, warnings: [], president: 'Claire Martin' } as unknown as CapitalPayUpView)
    const data = parse(await tools(false).get('get_company_changes')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(data.changes[0].filingDeadline).toBe('2026-10-15')
    expect(data.nominal).toBe(1)
    expect(data.capital.uncalled).toBe(500)
    expect(data.reviewUrl).toMatch(/modifications$/)
  })
})

describe('cancel_company_change', () => {
  it('is a full control tool, registered only with kledg:admin', () => {
    expect(tools(true, true).has('cancel_company_change')).toBe(true)
    expect(tools(true).has('cancel_company_change')).toBe(false)
  })
})

describe('draft tools', () => {
  const NAMES = ['record_company_change', 'apply_company_change', 'record_company_change_formalities', 'record_unpaid_capital', 'record_capital_call', 'record_capital_call_payment', 'prepare_capital_entry']

  it('exist only with kledg:write', () => {
    for (const name of NAMES) {
      expect(tools(false).has(name), name).toBe(false)
      expect(tools(true).has(name), name).toBe(true)
    }
  })

  it('record_company_change sends cents under settings:update', async () => {
    vi.mocked(recordCompanyChange).mockResolvedValue({ id: 'chg1', decisionId: 'd1', decisionNumber: 3, applied: true, warnings: [] })
    const data = parse(await tools(true).get('record_company_change')!({ companyId: 'c1', change: { kind: 'capital-increase', decidedOn: '2026-09-15', newShares: 500, premium: 0.2, paidPerShare: 0.25 } }))
    expect(guard.require).toHaveBeenCalledWith('c1', WRITE)
    expect(recordCompanyChange).toHaveBeenCalledWith('c1', expect.objectContaining({ kind: 'capital-increase', newShares: 500, premiumCents: 20, paidPerShareCents: 25 }), { userId: 'u1' })
    expect(data.message).toContain('Décision n° 3 inscrite')
  })

  it('apply, formalities and the capital tools reach their services', async () => {
    vi.mocked(applyCompanyChange).mockResolvedValue({ id: 'chg1', warnings: [] })
    vi.mocked(recordChangeFormalities).mockResolvedValue({ id: 'chg1' })
    vi.mocked(declareIncorporationSubscription).mockResolvedValue({ id: 's1' })
    vi.mocked(recordCapitalCall).mockResolvedValue({ id: 'call1', decisionId: 'd2', decisionNumber: 4, warnings: [] })
    vi.mocked(recordCallPayment).mockResolvedValue({ id: 'call1' })
    vi.mocked(prepareCapitalEntry).mockResolvedValue({ status: 'created', reference: 'APPEL-call1', entryId: 'e1', entryNumber: 'BR-1', lines: [], message: 'Écriture préparée en brouillon.' })
    const t = tools(true)
    parse(await t.get('apply_company_change')!({ companyId: 'c1', changeId: 'chg1' }))
    expect(applyCompanyChange).toHaveBeenCalledWith('c1', 'chg1', { userId: 'u1' })
    parse(await t.get('record_company_change_formalities')!({ companyId: 'c1', changeId: 'chg1', noticePublishedOn: '2026-10-02', noticeMedium: 'Le Progrès', filedOn: '2026-10-03' }))
    expect(recordChangeFormalities).toHaveBeenCalledWith('c1', 'chg1', { noticePublishedOn: '2026-10-02', noticeMedium: 'Le Progrès', filedOn: '2026-10-03' })
    parse(await t.get('record_unpaid_capital')!({ companyId: 'c1', startsOn: '2024-03-01', nominal: 1000, paidAtSubscription: 500 }))
    expect(declareIncorporationSubscription).toHaveBeenCalledWith('c1', expect.objectContaining({ nominalCents: 100_000, paidAtSubscriptionCents: 50_000 }), { userId: 'u1' })
    parse(await t.get('record_capital_call')!({ companyId: 'c1', subscriptionId: 's1', decidedOn: '2026-09-10', amount: 500, payBy: '2026-10-01' }))
    expect(recordCapitalCall).toHaveBeenCalledWith('c1', expect.objectContaining({ subscriptionId: 's1', amountCents: 50_000 }), { userId: 'u1' })
    parse(await t.get('record_capital_call_payment')!({ companyId: 'c1', callId: 'call1', paidOn: '2026-09-30' }))
    expect(recordCallPayment).toHaveBeenCalledWith('c1', 'call1', { paidOn: '2026-09-30' })
    const entry = parse(await t.get('prepare_capital_entry')!({ companyId: 'c1', entry: { kind: 'call', callId: 'call1' } }))
    expect(prepareCapitalEntry).toHaveBeenCalledWith('c1', { kind: 'call', callId: 'call1' }, { source: 'mcp' })
    expect(entry.message).toContain('brouillon')
    for (const call of guard.require.mock.calls) expect(call).toEqual(['c1', WRITE])
  })
})
