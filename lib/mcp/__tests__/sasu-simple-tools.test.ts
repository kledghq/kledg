/**
 * Read tools of the simple SASU obligations: get_statutes
 * (lib/mcp/company-change-tools.ts), get_late_payments
 * (lib/mcp/late-payment-tools.ts) and get_agreements_review
 * (lib/mcp/register-tools.ts) check reports:read and return euros. Services
 * are mocked (the PostgreSQL tests of lib/company-changes,
 * lib/late-payments and lib/registers run them).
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
vi.mock('@/lib/company-changes/statutes.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/company-changes/statutes.service')>()),
  loadStatutes: vi.fn(),
}))
vi.mock('@/lib/late-payments/load-late-payments.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/late-payments/load-late-payments.service')>()),
  loadLatePayments: vi.fn(),
}))
vi.mock('@/lib/registers/review-agreements.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/registers/review-agreements.service')>()),
  loadAgreementsReview: vi.fn(),
}))

import { registerKledgTools } from '@/lib/mcp/tools'
import { loadStatutes, type StatutesView } from '@/lib/company-changes/statutes.service'
import { loadLatePayments, type LatePaymentsView } from '@/lib/late-payments/load-late-payments.service'
import { loadAgreementsReview } from '@/lib/registers/review-agreements.service'
import type { ToolResult } from '@/lib/mcp/tool-result'

type Handler = (args: Record<string, unknown>) => Promise<ToolResult>

function tools() {
  const handlers = new Map<string, Handler>()
  registerKledgTools(
    { registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler) } as never,
    { user: { id: 'u1', email: 'a@b.c', name: 'Camille', role: 'user' }, canWrite: false, canAdmin: false, caller: { kind: 'apiKey', apiKeyId: 'k1' }, executionMode: 'validation' },
  )
  return handlers
}

const parse = (result: ToolResult) => {
  expect(result.isError, result.content[0].text).toBeFalsy()
  return JSON.parse(result.content[0].text)
}

const READ = { reports: ['read'] }

beforeEach(() => vi.clearAllMocks())

describe('get_statutes', () => {
  it('returns the updated statuts with reports:read, capital in euros', async () => {
    vi.mocked(loadStatutes).mockResolvedValue({
      today: '2026-10-05',
      statutes: { asOf: '2024-03-01', articles: [], updatedAt: '2026-10-05T00:00:00.000Z' },
      updated: { baseAsOf: '2024-03-01', asOf: '2026-10-01', articles: [], changes: [], gaps: [], after: { capitalCents: 150_000 } },
    } as unknown as StatutesView)
    const data = parse(await tools().get('get_statutes')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', READ)
    expect(loadStatutes).toHaveBeenCalledWith('c1')
    expect(data.updated.asOf).toBe('2026-10-01')
    expect(data.updated.after.capital).toBe(1500)
    expect(data.reviewUrl).toMatch(/modifications$/)
  })
})

describe('get_late_payments', () => {
  it('returns the late invoices with reports:read, penalties in euros', async () => {
    vi.mocked(loadLatePayments).mockResolvedValue({ asOf: '2026-07-10', customers: [{ invoiceId: 'i1', penaltyCents: 1606, indemnityCents: 4000 }], customerTotals: { penaltyCents: 1606 } } as unknown as LatePaymentsView)
    const data = parse(await tools().get('get_late_payments')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', READ)
    expect(data.customers[0]).toMatchObject({ invoiceId: 'i1', penalty: 16.06, indemnity: 40 })
  })
})

describe('get_agreements_review', () => {
  it('reviews the agreements of a fiscal year with reports:read', async () => {
    vi.mocked(loadAgreementsReview).mockResolvedValue({ mentionInRegister: true, candidates: [{ kind: 'current-account', amountCents: 500_000, coveredBy: null }], forbiddenLoan: null, notes: [], sources: [] } as never)
    const data = parse(await tools().get('get_agreements_review')!({ companyId: 'c1', fiscalYearId: 'fy1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', READ)
    expect(loadAgreementsReview).toHaveBeenCalledWith('c1', 'fy1')
    expect(data.candidates[0]).toMatchObject({ kind: 'current-account', amount: 5000 })
    expect(data.reviewUrl).toMatch(/registres$/)
  })
})
