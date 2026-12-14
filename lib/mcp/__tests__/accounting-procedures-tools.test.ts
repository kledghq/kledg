/**
 * MCP tool of the description of the accounting procedures
 * (lib/mcp/accounting-procedures-tools.ts): get_accounting_procedures
 * checks reports:export and returns the retention schedule with the
 * document as Markdown; export_report writes the file. The service is
 * mocked (the PostgreSQL test lib/accounting-procedures/__tests__/
 * accounting-procedures.db.test.ts runs it).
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
vi.mock('@/lib/accounting-procedures/get-accounting-procedures.service', () => ({ getAccountingProcedures: vi.fn() }))

import { registerKledgTools } from '@/lib/mcp/tools'
import { getAccountingProcedures } from '@/lib/accounting-procedures/get-accounting-procedures.service'
import { buildProcedures, type ProceduresData } from '@/lib/accounting-procedures/build-procedures'
import { retentionSchedule } from '@/lib/accounting-procedures/retention'
import { enforceRateLimit } from '@/lib/rate-limit'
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

const retention = retentionSchedule([{ id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' }], '2026-12-14')
const data: ProceduresData = {
  generatedOn: '2026-12-14',
  company: { name: 'Atelier Martin', siren: '930000120', legalType: 'SASU' },
  members: [{ name: 'Camille Martin', roles: ['companyAdmin'] }],
  journals: [{ code: 'BQ', label: 'Banque', validatedEntries: 3 }],
  fiscalYears: [{ id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false, lockedThrough: null, seals: 0 }],
  autoLock: { mode: 'off', delayDays: 0 },
  origins: { bank: 3, invoices: 0, expenseReports: 0, other: 0 },
  bankConnections: [],
  invoiceSeries: [],
  receipts: { files: 0, electronicInvoices: 0, drivers: [] },
  retention,
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getAccountingProcedures).mockResolvedValue({ required: true, data, document: buildProcedures(data), retention })
})

describe('get_accounting_procedures', () => {
  it('reads the description with reports:export, with the retention schedule', async () => {
    const result = await tools().get('get_accounting_procedures')!({ companyId: 'c1' })
    expect(result.isError, result.content[0].text).toBeFalsy()
    const body = JSON.parse(result.content[0].text)
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['export'] })
    expect(body.required).toBe(true)
    expect(body.retention.years[0].books.years).toBe(10)
    expect(body.markdown).toContain('Clôture manuelle')
  })

  it('refuses a missing company id', async () => {
    const result = await tools().get('get_accounting_procedures')!({})
    expect(result.isError).toBe(true)
    expect(getAccountingProcedures).not.toHaveBeenCalled()
  })
})

describe('export_report accounting_procedures', () => {
  it('writes the Markdown file with reports:export and the export rate limit', async () => {
    const result = await tools().get('export_report')!({ companyId: 'c1', report: 'accounting_procedures', format: 'md' })
    expect(result.isError, result.content[0]?.text).toBeFalsy()
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['export'] })
    expect(enforceRateLimit).toHaveBeenCalledWith('export', 'u1')
    expect(JSON.stringify(result)).toContain('Procedures_comptables_Atelier_Martin_2026-12-14.md')
  })
})
