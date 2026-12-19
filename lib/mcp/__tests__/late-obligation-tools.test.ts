/**
 * MCP read tool list_late_obligations (lib/mcp/late-obligation-tools.ts):
 * reports:read through the company guard, the same view as the page
 * (lib/late-obligations, loader mocked with the pure assessment), amounts
 * in euros (the figures of @kledg/law, cases without a rule listed without
 * an amount),
 * open only on request, the letter texts only on request.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const guard = vi.hoisted(() => ({
  require: vi.fn(async () => {}),
  requireFullControl: vi.fn(async () => {}),
  companyWhere: vi.fn(async () => ({})),
}))

vi.mock('@/lib/prisma', async () => (await import('@/lib/__tests__/helpers/prisma-mock')).prismaModuleMock())
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn() }))
vi.mock('@/lib/mcp/company-access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mcp/company-access')>()),
  companyGuard: () => guard,
}))
vi.mock('@/lib/late-obligations/load-late-obligations.service', () => ({ loadLateObligations: vi.fn() }))

import { registerKledgTools } from '@/lib/mcp/tools'
import { loadLateObligations } from '@/lib/late-obligations/load-late-obligations.service'
import { assessLateObligations } from '@/lib/late-obligations/assess'
import { deriveStatus, type TrackerRecord } from '@/lib/declarations/status'
import type { Deadline } from '@/lib/deadlines/types'
import type { ToolResult } from '@/lib/mcp/tool-result'

type Handler = (args: Record<string, unknown>) => Promise<ToolResult>

function tool(name: string) {
  const handlers = new Map<string, Handler>()
  registerKledgTools(
    { registerTool: (n: string, _config: unknown, handler: Handler) => handlers.set(n, handler) } as never,
    { user: { id: 'u1', email: 'a@b.c', name: 'Camille', role: 'user' }, canWrite: false, canAdmin: false, caller: { kind: 'apiKey', apiKeyId: 'k1' }, executionMode: 'validation' },
  )
  return handlers.get(name)!
}

const parse = (result: ToolResult) => {
  expect(result.isError, result.content[0].text).toBeFalsy()
  return JSON.parse(result.content[0].text)
}

const TODAY = '2026-12-19'
const COMPANY = { name: 'Atelier Lumen', siren: '123456789', address: null }
const record = (over: Partial<TrackerRecord>): TrackerRecord => ({ filedOn: null, paidOn: null, amountCents: null, notDue: false, attachmentId: null, attachmentName: null, attachmentReference: null, note: null, updatedAt: null, ...over })
const deadline = (over: Partial<Deadline>): Deadline => ({ id: 'tva-ca3:2026-10', date: '2026-11-19', legalDate: '2026-11-19', label: 'TVA d’octobre 2026', form: 'CA3', category: 'tva', ruleId: 'tva-ca3', estimated: false, projected: false, ...over })

beforeEach(() => {
  vi.clearAllMocks()
  const rows: Array<[Deadline, TrackerRecord | null]> = [
    [deadline({}), record({ amountCents: 3_000_000_000 })],
    [deadline({ id: 'decloyer:2026', ruleId: 'decloyer', form: 'DECLOYER', label: 'DECLOYER 2026', category: 'liasse', date: '2026-05-20', legalDate: '2026-05-20' }), record({ filedOn: '2026-06-02' })],
  ]
  const tracked = rows.map(([d, r]) => ({ ...d, status: deriveStatus(d, null, r, TODAY) }))
  vi.mocked(loadLateObligations).mockResolvedValue({ today: TODAY, company: COMPANY, ...assessLateObligations(tracked, TODAY, COMPANY) })
})

describe('list_late_obligations', () => {
  it('reads with reports:read and answers in euros, the figures from @kledg/law', async () => {
    const data = parse(await tool('list_late_obligations')({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(loadLateObligations).toHaveBeenCalledWith('c1')
    expect(data.reviewUrl).toContain('/c1/obligations-en-retard')
    const [vat, decloyer] = data.items
    expect(vat).toMatchObject({ deadlineId: 'tva-ca3:2026-10', states: ['not-filed', 'not-paid'], amount: 30_000_000, open: true })
    expect(vat.amountCents).toBeUndefined()
    // 10 % of 30 000 000 € (CGI 1728), the next interest month on 1 January (CGI 1727).
    expect(vat.risk.lines[0]).toMatchObject({ kind: 'filing-surcharge', amount: 3_000_000, law: { available: true, rule: 'lateFilingSurcharge' } })
    expect(vat.risk.lines[1]).toMatchObject({ kind: 'interest', amount: 60_000, nextIncrease: { date: '2027-01-01', amount: 120_000 } })
    expect(vat.exposure.map((e: { code: string }) => e.code)).toEqual(['director-liability', 'tax-fraud'])
    expect(vat.exposure[1].maxFine).toBe(500_000)
    // 1729 B: 150 €, from @kledg/law.
    expect(decloyer).toMatchObject({ states: ['filed-late'], open: false, risk: { known: 150, complete: true } })
    expect(data.summary.notComputed).toEqual([])
    // Letter texts only on request.
    expect(vat.letters).toEqual([
      { kind: 'payment-plan', title: 'Demande de délai de paiement', fileName: 'demande-delai-paiement-tva-ca3-2026-10.txt' },
      { kind: 'remission', title: 'Demande de remise gracieuse des pénalités', fileName: 'demande-remise-gracieuse-tva-ca3-2026-10.txt' },
    ])
  })

  it('keeps the open ones only, and gives the letter texts when asked', async () => {
    const data = parse(await tool('list_late_obligations')({ companyId: 'c1', openOnly: true, includeLetters: true }))
    expect(data.items.map((i: { deadlineId: string }) => i.deadlineId)).toEqual(['tva-ca3:2026-10'])
    expect(data.items[0].letters[0].body).toContain('demande de délai de paiement')
  })
})
