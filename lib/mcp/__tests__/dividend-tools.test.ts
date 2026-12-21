/**
 * MCP tools of the dividends page (lib/mcp/dividend-tools.ts,
 * lib/mcp/drafts/dividends.ts): get_dividends checks reports:read and
 * returns euros; the draft tools exist only with kledg:write, check
 * entries:create and send cents to the services. Services are mocked (the
 * PostgreSQL test lib/dividends/__tests__/dividends.db.test.ts runs them).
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
vi.mock('@/lib/dividends/load-dividends.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/dividends/load-dividends.service')>()), loadDividends: vi.fn() }))
vi.mock('@/lib/dividends/save-distribution.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/dividends/save-distribution.service')>()),
  createDistribution: vi.fn(),
  updateDistribution: vi.fn(),
}))
vi.mock('@/lib/dividends/record-dividend-payment.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/dividends/record-dividend-payment.service')>()), recordDividendPayment: vi.fn() }))
vi.mock('@/lib/dividends/prepare-2777-entry.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/dividends/prepare-2777-entry.service')>()), prepare2777Entry: vi.fn() }))

import { registerKledgTools } from '@/lib/mcp/tools'
import { loadDividends, type DividendsView } from '@/lib/dividends/load-dividends.service'
import { createDistribution, updateDistribution } from '@/lib/dividends/save-distribution.service'
import { recordDividendPayment, type RecordedPaymentResult } from '@/lib/dividends/record-dividend-payment.service'
import { prepare2777Entry } from '@/lib/dividends/prepare-2777-entry.service'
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

beforeEach(() => vi.clearAllMocks())

describe('get_dividends', () => {
  it('reads the view in euros with reports:read', async () => {
    vi.mocked(loadDividends).mockResolvedValue({
      today: '2026-10-05',
      corporateTax: true,
      fiscalYears: [],
      shareholders: [],
      distributions: [],
      forms2777: [{ month: '2026-06', dueDate: '2026-07-15', millesime: 2026, notice: null, lines: [], totalCents: 214_000, withheld: { incomeTaxCents: 76_800, socialCents: 111_600, nonResidentCents: 25_600 }, paymentIds: [], sources: [], deadline: null }],
      ifus: [],
      deadlines: [],
      law: { flatTaxRateBp: 1_280, socialBp: { csg: 1_060, crds: 50, solidarity: 750 }, dispense: { paymentYear: 2027, singleCents: 5_000_000, jointCents: 7_500_000, referenceYear: 2025, requestBy: '2026-11-30' } },
      accounts: { payable: '457', incomeTax: '4422', socialLevies: '4423', bank: '512' },
      sources: [],
    } as DividendsView)
    const data = parse(await tools(false).get('get_dividends')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(data.forms2777[0].total).toBe(2140)
    expect(data.law.flatTaxRate).toBe(12.8)
    expect(data.reviewUrl).toMatch(/dividendes$/)
  })
})

describe('delete_dividend_items', () => {
  it('is a full control tool, registered only with kledg:admin', () => {
    const handlers = new Map<string, Handler>()
    registerKledgTools(
      { registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler) } as never,
      { user: { id: 'u1', email: 'a@b.c', name: 'Camille', role: 'user' }, canWrite: true, canAdmin: true, caller: { kind: 'apiKey', apiKeyId: 'k1' }, executionMode: 'validation' },
    )
    expect(handlers.has('delete_dividend_items')).toBe(true)
    expect(tools(true).has('delete_dividend_items')).toBe(false)
  })
})

describe('draft tools', () => {
  it('exist only with kledg:write', () => {
    for (const name of ['record_dividend_distribution', 'record_dividend_payment', 'prepare_2777_entry']) {
      expect(tools(false).has(name), name).toBe(false)
      expect(tools(true).has(name), name).toBe(true)
    }
  })

  it('record_dividend_distribution sends the gross shares in cents, create or update', async () => {
    vi.mocked(createDistribution).mockResolvedValue({ id: 'd1' })
    vi.mocked(updateDistribution).mockResolvedValue({ id: 'd1' })
    const body = { fiscalYearId: 'fy25', decidedOn: '2026-05-20', beneficiaries: [{ id: 'a', name: 'Claire Martin', kind: 'natural', resident: true, gross: 10000 }] }
    parse(await tools(true).get('record_dividend_distribution')!({ companyId: 'c1', action: 'create', ...body }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(createDistribution).toHaveBeenCalledWith('c1', expect.objectContaining({ beneficiaries: [expect.objectContaining({ id: 'a', grossCents: 1_000_000 })] }), { userId: 'u1' })
    const missing = await tools(true).get('record_dividend_distribution')!({ companyId: 'c1', action: 'update', ...body })
    expect(missing.isError).toBe(true)
    parse(await tools(true).get('record_dividend_distribution')!({ companyId: 'c1', action: 'update', distributionId: 'd1', ...body }))
    expect(updateDistribution).toHaveBeenCalledWith('c1', 'd1', expect.objectContaining({ decidedOn: '2026-05-20' }))
  })

  it('record_dividend_payment and prepare_2777_entry call their services', async () => {
    vi.mocked(recordDividendPayment).mockResolvedValue({ id: 'p1', reference: 'DIV-1', entryId: 'e1', entryNumber: 'BQ-1', lines: [], message: 'Paiement enregistré' } as unknown as RecordedPaymentResult)
    vi.mocked(prepare2777Entry).mockResolvedValue({ status: 'created', reference: '2777-2026-06', entryId: 'e2', entryNumber: 'BQ-2', lines: [], message: 'Écriture préparée' })
    parse(await tools(true).get('record_dividend_payment')!({ companyId: 'c1', distributionId: 'd1', beneficiaryId: 'a', paidOn: '2026-06-15', gross: 6000 }))
    expect(recordDividendPayment).toHaveBeenCalledWith('c1', { distributionId: 'd1', beneficiaryId: 'a', paidOn: '2026-06-15', grossCents: 600_000 }, { userId: 'u1' })
    parse(await tools(true).get('prepare_2777_entry')!({ companyId: 'c1', month: '2026-06' }))
    expect(prepare2777Entry).toHaveBeenCalledWith('c1', { month: '2026-06' }, { source: 'mcp' })
  })
})
