/**
 * get_ledger_archives (lib/mcp/tax-audit-tools.ts): checks reports:read,
 * returns the archives, the closed periods left to archive, the obligation
 * of the company's own cash system (CGI art. 286, I, 3° bis), and verifies an archive on request. The service is mocked (the
 * PostgreSQL test lib/accounting/integrity/__tests__/ledger-archive.db.test.ts
 * runs it).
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
vi.mock('@/lib/accounting/integrity/ledger-archive.service', () => ({ listLedgerArchives: vi.fn(), verifyLedgerArchive: vi.fn() }))

import { registerKledgTools } from '@/lib/mcp/tools'
import { listLedgerArchives, verifyLedgerArchive } from '@/lib/accounting/integrity/ledger-archive.service'
import type { ToolResult } from '@/lib/mcp/tool-result'
import { cashRegisterStatus } from '@/lib/accounting/integrity/cash-register'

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

const ARCHIVE = {
  id: 'arc-1',
  fiscalYearId: 'fy-1',
  fiscalYear: 2026,
  reason: 'period_lock' as const,
  periodStart: '2026-01-01',
  periodEnd: '2026-01-31',
  entryCount: 2,
  fileName: '123456789_archive_20260101_20260131.zip',
  sha256: 'a'.repeat(64),
  sizeBytes: 1200,
  keepUntil: '2036-12-31',
  createdAt: '2026-02-01T09:00:00.000Z',
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(listLedgerArchives).mockResolvedValue({ archives: [ARCHIVE], archivable: [{ fiscalYearId: 'fy-1', fiscalYear: 2026, reason: 'period_lock', periodStart: '2026-02-01', periodEnd: '2026-02-28' }], cashRegister: cashRegisterStatus({ asOf: '2026-12-19', franchise: false }) })
  vi.mocked(verifyLedgerArchive).mockResolvedValue({ archiveId: 'arc-1', fileIntact: true, entriesMatch: true, ledgerProblems: [], ok: true })
})

describe('get_ledger_archives', () => {
  it('lists the archives and the obligation of the cash system of the company, under reports:read', async () => {
    const body = parse(await tools().get('get_ledger_archives')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(body.archives).toEqual([ARCHIVE])
    expect(body.archivable[0].periodStart).toBe('2026-02-01')
    expect(body.cashRegister.conditions.map((c: { id: string }) => c.id)).toEqual(['inalterability', 'security', 'conservation', 'archiving'])
    expect(body.cashRegister.attestationCheck).toMatchObject({ validOnlyWithPart2: true, falseAttestationPenalty: { prisonYears: 3, fine: 45000 } })
    expect(body.publisherTodo).toBeUndefined()
    expect(body.conditions).toBeUndefined()
    expect(body.cashRegister).toMatchObject({ applicable: true, exempt: false, fine: { perSoftware: 7500, complyWithinDays: 60 }, upcoming: { asOf: '2027-01-01', publisherAttestationAccepted: false } })
    expect(body.verification).toBeUndefined()
    expect(verifyLedgerArchive).not.toHaveBeenCalled()
  })

  it('verifies an archive on request', async () => {
    const body = parse(await tools().get('get_ledger_archives')!({ companyId: 'c1', verifyArchiveId: 'arc-1' }))
    expect(verifyLedgerArchive).toHaveBeenCalledWith('c1', 'arc-1')
    expect(body.verification).toMatchObject({ ok: true })
  })
})
