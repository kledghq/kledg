/**
 * MCP tool of the Mentions légales page (lib/mcp/legal-mentions-tools.ts):
 * get_legal_mentions checks settings:read and returns the view of the
 * service with the page link. The service is mocked (the PostgreSQL test
 * lib/legal-mentions/__tests__/legal-mentions.db.test.ts runs it).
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
vi.mock('@/lib/legal-mentions/load-legal-mentions.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/legal-mentions/load-legal-mentions.service')>()), loadLegalMentions: vi.fn() }))

import { registerKledgTools } from '@/lib/mcp/tools'
import { loadLegalMentions, type LegalMentionsView } from '@/lib/legal-mentions/load-legal-mentions.service'
import { legalMentions } from '@/lib/legal-mentions/mentions'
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

describe('get_legal_mentions', () => {
  it('reads the mentions with settings:read, with what is missing and the page link', async () => {
    const view: LegalMentionsView = {
      ...legalMentions({ name: 'Atelier Martin', legalType: 'SASU', shareCapitalCents: 100_000, siren: '930000120', rcsCity: null, seat: null, vatNumber: 'FR42930000120', franchise: false }),
      qontoInvoicing: true,
      liquidationStartedOn: null,
    }
    vi.mocked(loadLegalMentions).mockResolvedValue(view)
    const result = await tools().get('get_legal_mentions')!({ companyId: 'c1' })
    expect(result.isError, result.content[0].text).toBeFalsy()
    const data = JSON.parse(result.content[0].text)
    expect(guard.require).toHaveBeenCalledWith('c1', { settings: ['read'] })
    expect(data.missing.map((m: { field: string }) => m.field)).toEqual(['rcsCity', 'seat'])
    expect(data.qontoInvoicing).toBe(true)
    expect(data.reviewUrl).toMatch(/mentions-legales$/)
  })

  it('refuses a missing company id', async () => {
    const result = await tools().get('get_legal_mentions')!({})
    expect(result.isError).toBe(true)
    expect(loadLegalMentions).not.toHaveBeenCalled()
  })
})
