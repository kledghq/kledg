/**
 * get_sme_statements (lib/mcp/register-tools.ts) checks reports:read and
 * returns euros; export_report with sme_statement needs reports:export and
 * every condition answered. The service is mocked for the read tool (the
 * PostgreSQL test of lib/registers runs it).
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
vi.mock('@/lib/registers/sme-statements.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/registers/sme-statements.service')>()),
  loadSmeStatements: vi.fn(),
  exportSmeStatement: vi.fn(),
}))

import { registerKledgTools } from '@/lib/mcp/tools'
import { exportSmeStatement, loadSmeStatements, type SmeStatementsView } from '@/lib/registers/sme-statements.service'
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

beforeEach(() => vi.clearAllMocks())

describe('get_sme_statements', () => {
  it('lists the subscriptions and their état IR-PME with reports:read, amounts in euros', async () => {
    vi.mocked(loadSmeStatements).mockResolvedValue({
      today: '2026-10-05',
      company: { name: 'Atelier Nova' },
      statements: [{ movementId: 'm1', amountCents: 100_000, payments: [{ date: '2024-03-01', amountCents: 50_000 }], unpaidCents: 0, deliverBy: '2025-04-15', conditions: [{ id: 'A1a', met: true }] }],
      sources: [],
    } as unknown as SmeStatementsView)
    const result = await tools().get('get_sme_statements')!({ companyId: 'c1' })
    expect(result.isError, result.content[0].text).toBeFalsy()
    const data = JSON.parse(result.content[0].text)
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(data.statements[0]).toMatchObject({ movementId: 'm1', amount: 1000, deliverBy: '2025-04-15' })
    expect(data.statements[0].payments[0]).toMatchObject({ amount: 500 })
    expect(data.reviewUrl).toMatch(/registres$/)
  })
})

describe('export_report sme_statement', () => {
  it('passes the movement and the answers to the service with reports:export', async () => {
    vi.mocked(exportSmeStatement).mockResolvedValue({ content: Buffer.from('%PDF'), fileName: 'Etat.pdf', contentType: 'application/pdf' })
    const result = await tools().get('export_report')!({ companyId: 'c1', report: 'sme_statement', movementId: 'm1', yes: 'A1a,C7', no: 'A1b' })
    expect(result.isError, result.content[0]?.text).toBeFalsy()
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['export'] })
    expect(exportSmeStatement).toHaveBeenCalledWith('c1', 'm1', expect.objectContaining({ yes: ['A1a', 'C7'], no: ['A1b'] }))
  })
})
