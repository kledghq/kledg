/**
 * get_form_2494 (lib/mcp/form-2494-tools.ts): the 2494-SD of a quarter
 * with the payroll right (entries:create: it names the employees domiciled
 * abroad), amounts in euros, the page of Kledg to review it. The view is
 * built by form2494Quarter with real law results; the service is mocked
 * (form-2494.db.test.ts runs it on PostgreSQL).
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
vi.mock('@/lib/mcp/company-access', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/mcp/company-access')>()), companyGuard: () => guard }))
vi.mock('@/lib/invoices/form-2494.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/invoices/form-2494.service')>()), loadForm2494: vi.fn() }))

import { registerKledgTools } from '@/lib/mcp/tools'
import { loadForm2494 } from '@/lib/invoices/form-2494.service'
import { form2494Quarter } from '@/lib/invoices/form-2494'
import { purchaseWithholdingOf } from '@/lib/invoices/non-resident-withholding'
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

describe('get_form_2494', () => {
  it('reads the 2494-SD of a quarter in euros with the payroll right', async () => {
    const w = purchaseWithholdingOf({ day: '2026-10-10', direction: 'PURCHASE', typeCode: '380', supplier: { country: 'US', choice: 'withhold' }, lines: [{ totalExclTaxCents: 100_000, accountCode: '6226', nature: 'SERVICES' }] })
    if (w?.status !== 'due') throw new Error('expected a withholding')
    vi.mocked(loadForm2494).mockResolvedValue({ ...form2494Quarter({ year: 2026, quarter: 4, purchases: [{ invoiceId: 'i1', number: 'F-1', day: '2026-10-10', supplier: 'Acme Inc.', bookedCents: 25_000, withholding: w }], payslips: [] }), quarters: ['2026-T4'] })
    const result = await tools().get('get_form_2494')!({ companyId: 'c1', quarter: '2026-T4' })
    expect(result.isError, result.content[0].text).toBeFalsy()
    const data = JSON.parse(result.content[0].text)
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(loadForm2494).toHaveBeenCalledWith('c1', { quarter: '2026-T4' })
    expect(data.form).toMatchObject({ otherIncome: 250, total: 250, dueDate: '2027-01-15' })
    expect(data.rows[0]).toMatchObject({ beneficiary: 'Acme Inc.', withholding: 250, ratePercent: 25 })
    expect(data.reviewUrl).toMatch(/retenues-non-residents\?trimestre=2026-T4$/)
  })
})
