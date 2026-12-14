/**
 * Payroll is a beta module, off by default (lib/payroll/feature.ts): the
 * route resolver answers 404 before any other check, the menu leaves the page
 * out and the MCP payroll tools are not listed. The rest of the suite runs
 * with KLEDG_PAYROLL=beta (vitest.config.ts).
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', async () => (await import('@/lib/__tests__/helpers/prisma-mock')).prismaModuleMock())

import { navGroups } from '@/components/layout/nav-config'
import { PAYROLL_BETA_TOOL } from '../beta-notice'
import { registerKledgTools } from '@/lib/mcp/tools'
import { NotFoundError } from '@/lib/accounting/errors'
import { payrollCompany, payrollEnabled, PAYROLL_FLAG } from '../feature'

const descriptions = new Map<string, string>()
const listed = () => {
  const names: string[] = []
  registerKledgTools(
    {
      registerTool: (name: string, config: { description?: string }) => {
        names.push(name)
        descriptions.set(name, config.description ?? '')
      },
    } as never,
    { user: { id: 'u1', email: 'a@b.c', name: 'Camille', role: 'user' }, canWrite: true, canAdmin: true, caller: { kind: 'apiKey', apiKeyId: 'k1' }, executionMode: 'automatic' },
  )
  return names
}

const PAYROLL_TOOLS = ['get_payroll', 'export_payroll_file', 'create_employee', 'compute_pay_period', 'close_pay_period', 'import_dsn']

describe('payroll feature flag (KLEDG_PAYROLL)', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('is on only with the value beta', () => {
    expect(payrollEnabled({})).toBe(false)
    expect(payrollEnabled({ [PAYROLL_FLAG]: '' })).toBe(false)
    expect(payrollEnabled({ [PAYROLL_FLAG]: 'on' })).toBe(false)
    expect(payrollEnabled({ [PAYROLL_FLAG]: ' Beta ' })).toBe(true)
  })

  it('answers 404 on the payroll routes before resolving the company when off', async () => {
    vi.stubEnv(PAYROLL_FLAG, '')
    await expect(payrollCompany()({ params: { id: 'c1' } } as never)).rejects.toBeInstanceOf(NotFoundError)
  })

  it('lists the MCP payroll tools only when on, each opening with the beta notice', () => {
    expect(listed()).toEqual(expect.arrayContaining(PAYROLL_TOOLS))
    for (const tool of PAYROLL_TOOLS) expect(descriptions.get(tool)).toMatch(new RegExp(`^${PAYROLL_BETA_TOOL.slice(0, 40)}`))
    vi.stubEnv(PAYROLL_FLAG, '')
    const off = listed()
    for (const tool of PAYROLL_TOOLS) expect(off).not.toContain(tool)
  })

  it('gives the Paie menu entry the payroll feature (listed where nav-features.ts lists the company) and a beta badge', () => {
    expect(navGroups.flatMap((g) => g.items).find((i) => i.url === '/paie')).toMatchObject({ title: 'Paie', feature: 'payroll', beta: true })
  })
})
