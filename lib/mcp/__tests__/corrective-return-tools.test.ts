/**
 * MCP tools of the corrective returns (lib/mcp/late-obligation-tools.ts,
 * lib/mcp/drafts/corrective-returns.ts): list_corrective_returns checks
 * reports:read and answers in euros with the assessment of @kledg/law;
 * prepare_corrective_return exists only with kledg:write, checks
 * entries:create and sends cents to the service (a VAT credit negative),
 * sets a proposal aside or removes the draft. The service is mocked
 * (lib/late-obligations/__tests__/corrective-returns.db.test.ts runs it).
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
vi.mock('@/lib/late-obligations/corrective-returns.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/late-obligations/corrective-returns.service')>()),
  loadCorrectiveReturns: vi.fn(),
  saveCorrectiveReturn: vi.fn(),
  deleteCorrectiveReturn: vi.fn(async () => 1),
}))

import { registerKledgTools } from '@/lib/mcp/tools'
import { deleteCorrectiveReturn, loadCorrectiveReturns, saveCorrectiveReturn, type CorrectiveReturnsView } from '@/lib/late-obligations/corrective-returns.service'
import { assessCorrection, type CorrectionFacts } from '@/lib/late-obligations/corrective-return'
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

const TODAY = '2026-12-19'
const FACTS: CorrectionFacts = {
  deadlineId: 'tva-ca3:2026-03',
  ruleId: 'tva-ca3',
  label: 'TVA de mars 2026',
  filingDueDate: '2026-04-21',
  dueDate: '2026-04-21',
  filedOn: '2026-04-20',
  paidOn: '2026-04-20',
  filedCents: 2_500_000_000,
  correctedCents: 2_600_000_000,
  periodEnd: '2026-03-31',
  conduct: 'good-faith',
  firstOffence: true,
  omissions: 0,
  correctionFiledOn: null,
}
const ITEM: CorrectiveReturnsView['items'][number] = {
  deadlineId: FACTS.deadlineId,
  ruleId: FACTS.ruleId,
  label: FACTS.label,
  form: 'CA3',
  filedOn: FACTS.filedOn,
  state: 'draft',
  origin: 'user',
  changedEntries: 0,
  filedCents: FACTS.filedCents,
  computedCents: null,
  correction: { correctedCents: FACTS.correctedCents, conduct: 'good-faith', firstOffence: true, omissions: 0, reason: null, correctionFiledOn: null },
  assessment: assessCorrection(FACTS, TODAY),
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(loadCorrectiveReturns).mockResolvedValue({ today: TODAY, items: [ITEM], filed: [] })
  vi.mocked(saveCorrectiveReturn).mockResolvedValue(ITEM)
})

describe('list_corrective_returns', () => {
  it('reads with reports:read and answers in euros: the interest halved by CGI 1727 V, the 30 % of LPF L62 for comparison', async () => {
    const data = parse(await tools(false).get('list_corrective_returns')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(data.reviewUrl).toMatch(/\/c1\/obligations-en-retard$/)
    const [item] = data.items
    expect(item).toMatchObject({ deadlineId: 'tva-ca3:2026-03', filed: 25_000_000, assessment: { difference: 1_000_000, direction: 'more-duties', total: 1_008_000 } })
    expect(item.assessment.lines.map((l: { code: string; amount: number }) => [l.code, l.amount])).toEqual([
      ['duties', 1_000_000],
      ['interest', 8_000],
      ['surcharge', 0],
    ])
    expect(item.assessment.audit).toMatchObject({ interest: 11_200, reductionPercent: 30 })
  })
})

describe('prepare_corrective_return', () => {
  it('exists only with kledg:write', () => {
    expect(tools(false).has('prepare_corrective_return')).toBe(false)
    expect(tools(true).has('prepare_corrective_return')).toBe(true)
  })

  it('drafts with entries:create, the corrected duties in cents; a VAT credit negative', async () => {
    const data = parse(await tools(true).get('prepare_corrective_return')!({ companyId: 'c1', deadlineId: 'tva-ca3:2026-03', corrected: 26_000_000, conduct: 'good-faith', firstOffence: true }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(saveCorrectiveReturn).toHaveBeenCalledWith('c1', expect.objectContaining({ deadlineId: 'tva-ca3:2026-03', correctedCents: 2_600_000_000, conduct: 'good-faith' }), { userId: 'u1', source: 'mcp' })
    expect(data.reviewUrl).toMatch(/obligations-en-retard/)
    parse(await tools(true).get('prepare_corrective_return')!({ companyId: 'c1', deadlineId: 'tva-ca3:2026-03', corrected: -1_500.5 }))
    expect(saveCorrectiveReturn).toHaveBeenLastCalledWith('c1', expect.objectContaining({ correctedCents: -150_050 }), expect.anything())
  })

  it('sets a proposal aside, removes a draft', async () => {
    parse(await tools(true).get('prepare_corrective_return')!({ companyId: 'c1', deadlineId: 'tva-ca3:2026-03', status: 'dismissed' }))
    expect(saveCorrectiveReturn).toHaveBeenLastCalledWith('c1', expect.objectContaining({ status: 'dismissed' }), expect.anything())
    parse(await tools(true).get('prepare_corrective_return')!({ companyId: 'c1', deadlineId: 'tva-ca3:2026-03', remove: true }))
    expect(deleteCorrectiveReturn).toHaveBeenCalledWith('c1', 'tva-ca3:2026-03')
  })
})
