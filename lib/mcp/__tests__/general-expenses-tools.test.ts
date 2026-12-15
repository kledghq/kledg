/**
 * MCP tools of the relevé des frais généraux and of the DAS2
 * (lib/mcp/general-expenses-tools.ts, lib/mcp/drafts/general-expenses.ts):
 * get_general_expenses_statement checks the payroll right (entries:create:
 * it names persons and their pay), get_fees_return reports:read, both
 * return euros; the draft tools exist only with kledg:write, check
 * entries:create and send cents to the services. Services are mocked (the
 * PostgreSQL tests of lib/general-expenses and lib/fees-return run them).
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
vi.mock('@/lib/general-expenses/load-general-expenses.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/general-expenses/load-general-expenses.service')>()), loadGeneralExpenses: vi.fn() }))
vi.mock('@/lib/general-expenses/save-general-expenses.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/general-expenses/save-general-expenses.service')>()), saveGeneralExpensesInputs: vi.fn() }))
vi.mock('@/lib/fees-return/load-fees-return.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/fees-return/load-fees-return.service')>()), loadFeesReturn: vi.fn() }))
vi.mock('@/lib/fees-return/save-fees-beneficiary.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/fees-return/save-fees-beneficiary.service')>()), saveFeesBeneficiary: vi.fn() }))

import { registerKledgTools } from '@/lib/mcp/tools'
import { loadGeneralExpenses, type GeneralExpensesView } from '@/lib/general-expenses/load-general-expenses.service'
import { saveGeneralExpensesInputs } from '@/lib/general-expenses/save-general-expenses.service'
import { EMPTY_INPUTS } from '@/lib/general-expenses/rules'
import { loadFeesReturn, type FeesReturnView } from '@/lib/fees-return/load-fees-return.service'
import { saveFeesBeneficiary } from '@/lib/fees-return/save-fees-beneficiary.service'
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

describe('get_general_expenses_statement', () => {
  it('reads the statement in euros with the payroll right', async () => {
    vi.mocked(loadGeneralExpenses).mockResolvedValue({
      corporateTax: true,
      current: { status: 'required', thresholds: null, bestPaid: [], form: null, unattributedPayCents: 0, categories: [{ category: 'gifts', frame: 'IV', title: 'Cadeaux', amountCents: 350_000, thresholdCents: 300_000, individual: null, exceeded: true, upperBound: false, origin: 'books' }], reasons: [], returnStatements: null, fiscalYear: { id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false }, employees: 2, paidPersons: 2, inputs: EMPTY_INPUTS, books: { payCents: 0, travelCents: 0, giftsCents: 350_000, receptionCents: 0 } },
      previous: null,
      due: { date: '2027-05-04', extendedDate: '2027-05-19' },
      accounts: [],
      warnings: [],
      sources: [],
    } as GeneralExpensesView)
    const data = parse(await tools(false).get('get_general_expenses_statement')!({ companyId: 'c1', fiscalYearId: 'fy' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(loadGeneralExpenses).toHaveBeenCalledWith('c1', 'fy')
    expect(data.current.categories[0]).toMatchObject({ amount: 3500, threshold: 3000 })
    expect(data.reviewUrl).toMatch(/frais-generaux$/)
  })
})

describe('get_fees_return', () => {
  it('reads the DAS2 of a year in euros with reports:read', async () => {
    vi.mocked(loadFeesReturn).mockResolvedValue({ year: 2026, totals: { fees: 300_000, all: 300_000 }, beneficiaries: [{ auxiliary: 'F1', totalCents: 300_000, amounts: { fees: 300_000 } }], unidentified: [], threshold: { amountCents: 240_000, sources: [] } } as unknown as FeesReturnView)
    const data = parse(await tools(false).get('get_fees_return')!({ companyId: 'c1', year: 2026 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(loadFeesReturn).toHaveBeenCalledWith('c1', { year: 2026 })
    expect(data.totals).toEqual({ fees: 3000, all: 3000 })
    expect(data.beneficiaries[0]).toMatchObject({ auxiliary: 'F1', total: 3000, amounts: { fees: 3000 } })
    expect(data.threshold.amount).toBe(2400)
    expect(data.reviewUrl).toMatch(/honoraires-das2$/)
  })
})

describe('draft tools', () => {
  it('exist only with kledg:write', () => {
    for (const name of ['save_general_expenses_inputs', 'save_fees_return_beneficiary']) {
      expect(tools(false).has(name), name).toBe(false)
      expect(tools(true).has(name), name).toBe(true)
    }
  })

  it('save_general_expenses_inputs sends cents, null leaving the accounts', async () => {
    vi.mocked(saveGeneralExpensesInputs).mockResolvedValue({ fiscalYearId: 'fy', inputs: EMPTY_INPUTS })
    const data = parse(await tools(true).get('save_general_expenses_inputs')!({ companyId: 'c1', fiscalYearId: 'fy', vehiclesAndProperty: 31000, gifts: null }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(saveGeneralExpensesInputs).toHaveBeenCalledWith('c1', expect.objectContaining({ fiscalYearId: 'fy', vehiclesAndPropertyCents: 3_100_000, giftsCents: null, travelCents: null }), { userId: 'u1' })
    expect(data.reviewUrl).toMatch(/frais-generaux$/)
  })

  it('save_fees_return_beneficiary saves the profession of a tiers', async () => {
    vi.mocked(saveFeesBeneficiary).mockResolvedValue({ tiersId: 't1', profession: 'Avocat', excluded: false, note: null })
    const data = parse(await tools(true).get('save_fees_return_beneficiary')!({ companyId: 'c1', tiersId: 't1', profession: 'Avocat' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(saveFeesBeneficiary).toHaveBeenCalledWith('c1', 't1', { profession: 'Avocat' })
    expect(data.changes).toMatchObject({ profession: 'Avocat' })
  })
})
