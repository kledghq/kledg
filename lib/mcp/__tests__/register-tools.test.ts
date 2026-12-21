/**
 * MCP tools of the registers page (lib/mcp/register-tools.ts,
 * lib/mcp/drafts/registers.ts, cancel_register_entry in
 * lib/mcp/full-control/records.ts): get_registers checks reports:read and
 * returns euros and percents; the draft tools exist only with kledg:write,
 * check settings:update and send cents and basis points to the services;
 * the cancellation exists only with kledg:admin. Services are mocked (the
 * PostgreSQL test lib/registers/__tests__/registers.db.test.ts runs them).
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
vi.mock('@/lib/registers/load-registers.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/registers/load-registers.service')>()), loadRegisters: vi.fn() }))
vi.mock('@/lib/registers/record-share-movement.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/registers/record-share-movement.service')>()),
  recordShareMovement: vi.fn(),
  openShareRegister: vi.fn(),
}))
vi.mock('@/lib/registers/update-transfer-registration.service', () => ({ updateTransferRegistration: vi.fn() }))
vi.mock('@/lib/registers/record-decision.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/registers/record-decision.service')>()), recordDecision: vi.fn() }))
vi.mock('@/lib/registers/save-beneficial-owners.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/registers/save-beneficial-owners.service')>()),
  saveBeneficialOwnerControls: vi.fn(),
  recordBeneficialOwnerDeclaration: vi.fn(),
}))

import { registerKledgTools } from '@/lib/mcp/tools'
import { loadRegisters, type RegistersView } from '@/lib/registers/load-registers.service'
import { openShareRegister, recordShareMovement } from '@/lib/registers/record-share-movement.service'
import { recordDecision } from '@/lib/registers/record-decision.service'
import { updateTransferRegistration } from '@/lib/registers/update-transfer-registration.service'
import { recordBeneficialOwnerDeclaration, saveBeneficialOwnerControls } from '@/lib/registers/save-beneficial-owners.service'
import type { ToolResult } from '@/lib/mcp/tool-result'

type Handler = (args: Record<string, unknown>) => Promise<ToolResult>

function tools(canWrite: boolean, canAdmin = false) {
  const handlers = new Map<string, Handler>()
  registerKledgTools(
    { registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler) } as never,
    { user: { id: 'u1', email: 'a@b.c', name: 'Camille', role: 'user' }, canWrite, canAdmin, caller: { kind: 'apiKey', apiKeyId: 'k1' }, executionMode: 'validation' },
  )
  return handlers
}

const parse = (result: ToolResult) => {
  expect(result.isError, result.content[0].text).toBeFalsy()
  return JSON.parse(result.content[0].text)
}

const WRITE = { settings: ['update'] }

beforeEach(() => vi.clearAllMocks())

describe('get_registers', () => {
  it('reads the registers in euros and percents with reports:read', async () => {
    vi.mocked(loadRegisters).mockResolvedValue({
      movements: [{ id: 'm1', number: 2, date: '2026-04-10', kind: 'transfer', shares: 300, amountCents: 900_000 }],
      beneficialOwners: { thresholdBp: 2500, delayDays: 30, current: null, history: [], controls: [], contents: { company: [], owner: [] } },
    } as unknown as RegistersView)
    const data = parse(await tools(false).get('get_registers')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(data.movements[0].amount).toBe(9000)
    expect(data.beneficialOwners.threshold).toBe(25)
    expect(data.reviewUrl).toMatch(/registres$/)
  })
})

describe('cancel_register_entry', () => {
  it('is a full control tool, registered only with kledg:admin', () => {
    expect(tools(true, true).has('cancel_register_entry')).toBe(true)
    expect(tools(true).has('cancel_register_entry')).toBe(false)
  })
})

describe('draft tools', () => {
  const NAMES = ['record_share_movement', 'update_share_transfer_registration', 'open_share_register', 'record_company_decision', 'save_beneficial_owner_controls', 'record_beneficial_owner_declaration']

  it('exist only with kledg:write', () => {
    for (const name of NAMES) {
      expect(tools(false).has(name), name).toBe(false)
      expect(tools(true).has(name), name).toBe(true)
    }
  })

  it('record_share_movement and open_share_register send cents to their services under settings:update', async () => {
    vi.mocked(recordShareMovement).mockResolvedValue({ id: 'm2', number: 2, warnings: [] } as never)
    vi.mocked(openShareRegister).mockResolvedValue({ created: 1, totalShares: 1000 } as never)
    parse(await tools(true).get('record_share_movement')!({ companyId: 'c1', kind: 'transfer', date: '2026-04-10', fromShareholderId: 'a', toShareholderId: 'b', shares: 300, amount: 9000 }))
    expect(guard.require).toHaveBeenCalledWith('c1', WRITE)
    expect(recordShareMovement).toHaveBeenCalledWith('c1', expect.objectContaining({ kind: 'transfer', shares: 300, amountCents: 900_000 }), { userId: 'u1' })
    // Without a price: none sent
    parse(await tools(true).get('record_share_movement')!({ companyId: 'c1', kind: 'pledge', date: '2026-05-02', fromShareholderId: 'a', shares: 200, pledgee: 'Banque' }))
    expect(recordShareMovement).toHaveBeenLastCalledWith('c1', expect.objectContaining({ kind: 'pledge', amountCents: null }), { userId: 'u1' })
    parse(await tools(true).get('open_share_register')!({ companyId: 'c1', date: '2024-03-01' }))
    expect(openShareRegister).toHaveBeenCalledWith('c1', expect.objectContaining({ date: '2024-03-01' }), { userId: 'u1' })
  })

  it('update_share_transfer_registration sends the facts of the transfer under settings:update (GAPS 234)', async () => {
    vi.mocked(updateTransferRegistration).mockResolvedValue({ id: 'm2', number: 2, warnings: ['Droit'] })
    const data = parse(await tools(true).get('update_share_transfer_registration')!({ companyId: 'c1', movementId: 'm2', registration: { case: 'same-group' } }))
    expect(guard.require).toHaveBeenCalledWith('c1', WRITE)
    expect(updateTransferRegistration).toHaveBeenCalledWith('c1', 'm2', { registration: { case: 'same-group', realEstateCompany: false } })
    expect(data.message).toMatch(/mouvement n° 2/)
    parse(await tools(true).get('update_share_transfer_registration')!({ companyId: 'c1', movementId: 'm2', registration: null }))
    expect(updateTransferRegistration).toHaveBeenLastCalledWith('c1', 'm2', { registration: null })
  })

  it('record_company_decision sends the nominal value in cents', async () => {
    vi.mocked(recordDecision).mockResolvedValue({ id: 'd1', number: 2 } as never)
    parse(await tools(true).get('record_company_decision')!({ companyId: 'c1', decision: { kind: 'capital-increase', decidedOn: '2026-09-01', newShares: 500, nominal: 1 } }))
    expect(recordDecision).toHaveBeenCalledWith('c1', expect.objectContaining({ kind: 'capital-increase', newShares: 500, nominalCents: 100, premiumCents: 0 }), { userId: 'u1' })
  })

  it('the beneficial owner tools send basis points and the day filed', async () => {
    vi.mocked(saveBeneficialOwnerControls).mockResolvedValue({ count: 1 } as never)
    vi.mocked(recordBeneficialOwnerDeclaration).mockResolvedValue({ effectiveOn: '2026-04-10', declaredOn: '2026-05-06' } as never)
    parse(await tools(true).get('save_beneficial_owner_controls')!({ companyId: 'c1', controls: [{ name: 'Dan Petit', criterion: 'indirect-capital', percent: 40, startedOn: '2026-06-01' }] }))
    expect(saveBeneficialOwnerControls).toHaveBeenCalledWith('c1', { controls: [expect.objectContaining({ criterion: 'indirect-capital', percentBp: 4000 })] }, { userId: 'u1' })
    parse(await tools(true).get('record_beneficial_owner_declaration')!({ companyId: 'c1', effectiveOn: '2026-04-10', declaredOn: '2026-05-06' }))
    expect(recordBeneficialOwnerDeclaration).toHaveBeenCalledWith('c1', expect.objectContaining({ effectiveOn: '2026-04-10', declaredOn: '2026-05-06' }), { userId: 'u1' })
  })
})
