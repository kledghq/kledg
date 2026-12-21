/**
 * MCP tools of the 2062, the DECLOYER and the vigilance of suppliers
 * (lib/mcp/small-returns-tools.ts, lib/mcp/drafts/small-returns.ts): the
 * read tools check reports:read and return euros; the draft tools exist
 * only with kledg:write, check entries:create and send cents to the
 * services; a vigilance document comes in base64. Services are mocked (the
 * PostgreSQL tests of lib/loans, lib/premises and lib/vigilance run them).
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
vi.mock('@/lib/loans/load-loans.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/loans/load-loans.service')>()), loadLoans: vi.fn() }))
vi.mock('@/lib/loans/manage-loans.service', () => ({ createLoan: vi.fn(async () => ({ id: 'l1' })), updateLoan: vi.fn(async () => ({ id: 'l1' })), deleteLoan: vi.fn() }))
vi.mock('@/lib/premises/load-premises.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/premises/load-premises.service')>()), loadPremises: vi.fn() }))
vi.mock('@/lib/premises/manage-premises.service', () => ({ createPremises: vi.fn(async () => ({ id: 'p1' })), updatePremises: vi.fn(), deletePremises: vi.fn() }))
vi.mock('@/lib/other-taxes/load-other-taxes.service', () => ({ loadOtherTaxes: vi.fn(), saveOtherTaxFacts: vi.fn(async () => ({ facts: { crypto: [{}], insurers: [], fleetVehicles: [], fleetVans: [] }, items: [] })), loadOtherTaxDeadlines: vi.fn(async () => []) }))
vi.mock('@/lib/vigilance/load-vigilance.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/vigilance/load-vigilance.service')>()), loadVigilance: vi.fn() }))
vi.mock('@/lib/vigilance/manage-vigilance.service', () => ({
  saveSupplierVigilance: vi.fn(async () => ({ tiersId: 't1', notConcerned: true, registrationNotRequired: false, note: null })),
  addVigilanceDocument: vi.fn(async () => ({ id: 'd1', tiersId: 't1', kind: 'urssaf', issuedOn: '2026-10-01', fileName: 'a.pdf' })),
  deleteVigilanceDocument: vi.fn(),
  readVigilanceDocumentFile: vi.fn(),
}))

import { registerKledgTools } from '@/lib/mcp/tools'
import { loadLoans, type LoansView } from '@/lib/loans/load-loans.service'
import { createLoan, deleteLoan } from '@/lib/loans/manage-loans.service'
import { loadPremises, type PremisesView } from '@/lib/premises/load-premises.service'
import { createPremises } from '@/lib/premises/manage-premises.service'
import { loadOtherTaxes, saveOtherTaxFacts, type OtherTaxesView } from '@/lib/other-taxes/load-other-taxes.service'
import { loadVigilance, type VigilanceView } from '@/lib/vigilance/load-vigilance.service'
import { addVigilanceDocument, saveSupplierVigilance } from '@/lib/vigilance/manage-vigilance.service'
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

describe('read tools', () => {
  it('get_loans reads the register in euros', async () => {
    vi.mocked(loadLoans).mockResolvedValue({ year: 2026, status: 'required', thresholdCents: 500_000, totalCents: 2_000_000, loans: [], movements: [], warnings: [], sources: [] } as unknown as LoansView)
    const data = parse(await tools(false).get('get_loans')!({ companyId: 'c1', year: 2026 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(loadLoans).toHaveBeenCalledWith('c1', { year: 2026 })
    expect(data).toMatchObject({ status: 'required', threshold: 5000, total: 20000 })
    expect(data.reviewUrl).toMatch(/emprunts$/)
  })

  it('get_premises reads the DECLOYER in euros', async () => {
    vi.mocked(loadPremises).mockResolvedValue({ year: 2027, status: 'required', booksRent: { account: '6132', label: 'Locations', amountCents: 1_200_000, year: 2026 }, premises: [], declared: [], warnings: [], sources: [] } as unknown as PremisesView)
    const data = parse(await tools(false).get('get_premises')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(data.booksRent).toMatchObject({ amount: 12000 })
    expect(data.reviewUrl).toMatch(/locaux$/)
  })

  it('get_other_taxes reads the other taxes in euros', async () => {
    vi.mocked(loadOtherTaxes).mockResolvedValue({ year: 2027, items: [{ id: 'c3s:2027', kind: 'c3s', amountCents: 960_000 }], deadlines: [], cryptoQuestions: [], foreignInsurers: [], notices: [], sources: [], facts: { crypto: [], insurers: [] } } as unknown as OtherTaxesView)
    const data = parse(await tools(false).get('get_other_taxes')!({ companyId: 'c1', year: 2027 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(loadOtherTaxes).toHaveBeenCalledWith('c1', { year: 2027 })
    expect(data.items[0]).toMatchObject({ id: 'c3s:2027', amount: 9600 })
    expect(data.reviewUrl).toMatch(/taxes-diverses$/)
  })

  it('get_vigilance reads the suppliers in euros', async () => {
    vi.mocked(loadVigilance).mockResolvedValue({ thresholdCents: 500_000, suppliers: [{ name: 'Durand', billedCents: 700_000 }], warnings: [], sources: [] } as unknown as VigilanceView)
    const data = parse(await tools(false).get('get_vigilance')!({ companyId: 'c1' }))
    expect(data).toMatchObject({ threshold: 5000, suppliers: [{ name: 'Durand', billed: 7000 }] })
    expect(data.reviewUrl).toMatch(/vigilance$/)
  })
})

describe('draft tools', () => {
  it('exist only with kledg:write', () => {
    const readOnly = tools(false)
    for (const name of ['save_loan', 'delete_loan', 'save_premises', 'delete_premises', 'save_supplier_vigilance', 'save_vigilance_document', 'delete_vigilance_document', 'save_other_tax_facts']) {
      expect(readOnly.has(name), name).toBe(false)
      expect(tools(true).has(name), name).toBe(true)
    }
  })

  it('save_loan sends the principal in cents and delete_loan the id', async () => {
    parse(await tools(true).get('save_loan')!({ companyId: 'c1', kind: 'associate-current-account', lenderName: 'Camille Martin', concludedOn: '2026-03-01', principal: 20000, repayment: 'on-demand' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(createLoan).toHaveBeenCalledWith('c1', expect.objectContaining({ principalCents: 2_000_000, kind: 'associate-current-account' }), { userId: 'u1' })
    parse(await tools(true).get('delete_loan')!({ companyId: 'c1', loanId: 'l1' }))
    expect(deleteLoan).toHaveBeenCalledWith('c1', 'l1')
  })

  it('save_premises sends the rent in cents', async () => {
    parse(await tools(true).get('save_premises')!({ companyId: 'c1', label: 'Bureau', street: '1 rue de la Paix', postalCode: '75002', city: 'Paris', occupancy: 'lease', startOn: '2025-01-01', annualRent: 9000 }))
    expect(createPremises).toHaveBeenCalledWith('c1', expect.objectContaining({ annualRentCents: 900_000 }))
  })

  it('save_other_tax_facts sends the highest value of the crypto-asset accounts in cents', async () => {
    parse(await tools(true).get('save_other_tax_facts')!({ companyId: 'c1', year: 2027, crypto: [{ exerciceEnd: '2026-12-31', foreignAccounts: 2, declared: false, highestValue: 60000 }] }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(saveOtherTaxFacts).toHaveBeenCalledWith('c1', { crypto: [expect.objectContaining({ exerciceEnd: '2026-12-31', foreignAccounts: 2, highestValueCents: 6_000_000 })] }, { year: 2027 })
  })

  it('saves a supplier and a document sent in base64', async () => {
    parse(await tools(true).get('save_supplier_vigilance')!({ companyId: 'c1', tiersId: 't1', notConcerned: true }))
    expect(saveSupplierVigilance).toHaveBeenCalledWith('c1', 't1', expect.objectContaining({ notConcerned: true }))
    const bytes = Buffer.from('%PDF-1.4\n%%EOF\n')
    parse(await tools(true).get('save_vigilance_document')!({ companyId: 'c1', tiersId: 't1', kind: 'urssaf', issuedOn: '2026-10-01', fileName: 'a.pdf', contentBase64: bytes.toString('base64') }))
    expect(addVigilanceDocument).toHaveBeenCalledWith('c1', expect.objectContaining({ tiersId: 't1', kind: 'urssaf', issuedOn: '2026-10-01' }), { bytes: new Uint8Array(bytes), name: 'a.pdf' }, { userId: 'u1' })
    const bad = await tools(true).get('save_vigilance_document')!({ companyId: 'c1', tiersId: 't1', kind: 'urssaf', issuedOn: '2026-10-01', fileName: 'a.pdf', contentBase64: '***' })
    expect(bad.isError).toBe(true)
  })
})
