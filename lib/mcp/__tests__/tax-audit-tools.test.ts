/**
 * MCP tools of the tax audit page and of the standing checks
 * (lib/mcp/tax-audit-tools.ts): get_tax_audit checks reports:read and
 * returns the storage place, the integrity check and the retention
 * schedule; get_company_checks checks reports:read and links each check to
 * its page. The services are mocked (lib/tax-audit/__tests__/
 * tax-audit.db.test.ts runs them).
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
vi.mock('@/lib/tax-audit/get-tax-audit.service', () => ({ getTaxAudit: vi.fn() }))
vi.mock('@/lib/company-checks/load-company-checks.service', () => ({ loadCompanyChecks: vi.fn() }))

import { registerKledgTools } from '@/lib/mcp/tools'
import { getTaxAudit } from '@/lib/tax-audit/get-tax-audit.service'
import { loadCompanyChecks } from '@/lib/company-checks/load-company-checks.service'
import { companyChecks } from '@/lib/company-checks/rules'
import { invoiceStoragePlace } from '@/lib/tax-audit/storage-place'
import { auditRules } from '@/lib/tax-audit/audit-rules'
import { retentionSchedule } from '@/lib/accounting-procedures/retention'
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

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getTaxAudit).mockResolvedValue({
    today: '2026-12-14',
    storagePlace: invoiceStoragePlace('2026-12-14', { KLEDG_DATA_COUNTRY: 'FR' }),
    integrity: { verified: 12, altered: [], unsealed: 2, files: { verified: 3, altered: [], skipped: 0 }, ok: true, required: false, requiredFrom: '2027-01-01', compliant: null },
    retention: retentionSchedule([{ id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' }], '2026-12-14'),
    fiscalYears: [{ id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false }],
    communicationFineCents: 1_000_000,
    audit: auditRules('2026-12-14'),
  })
  vi.mocked(loadCompanyChecks).mockResolvedValue({
    checks: companyChecks({ asOf: '2026-12-14', bankAccounts: 0, bankLedgerAccountsUsed: 0, commercial: true, president: null, currentAccounts: [{ code: '455100', label: 'Associé', debitBalanceCents: 50_000 }], fiscalYear: { year: 2026 } }),
  })
})

describe('get_tax_audit', () => {
  it('reads the storage place, the integrity check and the retention with reports:read, the fine in euros', async () => {
    const result = await tools().get('get_tax_audit')!({ companyId: 'c1' })
    expect(result.isError, result.content[0].text).toBeFalsy()
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    const body = JSON.parse(result.content[0].text)
    expect(body.storagePlace).toMatchObject({ country: 'FR', status: 'france' })
    expect(body.integrity).toMatchObject({ verified: 12, unsealed: 2, ok: true, requiredFrom: '2027-01-01' })
    expect(body.communicationFine).toBe(10_000)
    expect(body.reviewUrl).toMatch(/\/c1\/controle-fiscal$/)
  })

  it('refuses a missing company id', async () => {
    expect((await tools().get('get_tax_audit')!({})).isError).toBe(true)
    expect(getTaxAudit).not.toHaveBeenCalled()
  })
})

describe('get_company_checks', () => {
  it('lists the checks with reports:read and the url of the page to act on', async () => {
    const result = await tools().get('get_company_checks')!({ companyId: 'c1' })
    expect(result.isError, result.content[0].text).toBeFalsy()
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    const body = JSON.parse(result.content[0].text)
    expect(body.checks.map((c: { id: string }) => c.id)).toEqual(['bank-account', 'partner-current-account-debit'])
    expect(body.checks[0].action.url).toMatch(/\/c1\/banking\/connect$/)
  })
})
