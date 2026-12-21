/**
 * MCP tools of the e-invoicing reform (lib/mcp/e-invoicing-tools.ts,
 * lib/mcp/drafts/e-invoicing.ts, export_report e_invoice and e_reporting):
 * the read tools check the route's right; the draft tools exist only with
 * kledg:write, check their right and send cents to the services. Services
 * are mocked (lib/e-invoicing/__tests__/e-invoicing.db.test.ts runs them).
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
vi.mock('@/lib/e-invoicing/load-e-invoicing.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/e-invoicing/load-e-invoicing.service')>()),
  loadEInvoicing: vi.fn(),
  saveEInvoicingSettings: vi.fn(),
}))
vi.mock('@/lib/e-invoicing/e-reporting.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/e-invoicing/e-reporting.service')>()), loadEReporting: vi.fn(), exportEReporting: vi.fn() }))
vi.mock('@/lib/e-invoicing/export-e-invoice.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/e-invoicing/export-e-invoice.service')>()), checkEInvoice: vi.fn(), exportEInvoice: vi.fn() }))
vi.mock('@/lib/e-invoicing/lifecycle.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/e-invoicing/lifecycle.service')>()),
  listInvoiceStatuses: vi.fn(),
  recordInvoiceStatus: vi.fn(),
  deleteInvoiceStatus: vi.fn(),
}))

import { registerKledgTools } from '@/lib/mcp/tools'
import { loadEInvoicing, saveEInvoicingSettings, type EInvoicingView } from '@/lib/e-invoicing/load-e-invoicing.service'
import { loadEReporting, exportEReporting } from '@/lib/e-invoicing/e-reporting.service'
import { checkEInvoice, exportEInvoice } from '@/lib/e-invoicing/export-e-invoice.service'
import { deleteInvoiceStatus, listInvoiceStatuses, recordInvoiceStatus } from '@/lib/e-invoicing/lifecycle.service'
import type { EReport } from '@/lib/e-invoicing/e-reporting'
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
  it('get_e_invoicing reads the readiness with reports:read, and the e-reporting data with from and to', async () => {
    vi.mocked(loadEInvoicing).mockResolvedValue({ category: 'micro', obligations: [], checks: [], platformConnected: false } as unknown as EInvoicingView)
    vi.mocked(loadEReporting).mockResolvedValue({ regime: 'simplified', transactionPeriods: [], paymentPeriods: [{ period: { start: '2027-09-01', end: '2027-09-30', dueOn: '2027-10-30' }, payments: [{ day: '2027-09-20', invoiceId: 'i', number: 'F-1', vatRateBp: 2000, amountCents: 12_000 }] }] } as unknown as EReport)
    const data = parse(await tools(false).get('get_e_invoicing')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(data.category).toBe('micro')
    expect(data.eReporting).toBeUndefined()
    expect(data.reviewUrl).toMatch(/facturation-electronique$/)
    const withData = parse(await tools(false).get('get_e_invoicing')!({ companyId: 'c1', from: '2027-09-01', to: '2027-09-30' }))
    expect(loadEReporting).toHaveBeenCalledWith('c1', { from: '2027-09-01', to: '2027-09-30' })
    expect(withData.eReporting.paymentPeriods[0].payments[0].amount).toBe(120)
  })

  it('get_e_invoice gives the statuses and the checks of an invoice with entries:read', async () => {
    vi.mocked(listInvoiceStatuses).mockResolvedValue({ invoiceId: 'i1', statuses: [{ id: null, status: 'encaissee', label: 'Encaissée', occurredOn: '2027-09-20', source: 'kledg', reason: null, amountCents: 5_000 }] })
    vi.mocked(checkEInvoice).mockResolvedValue({ document: {} as never, issues: [{ rule: 'FR-SIREN-CLIENT', severity: 'error', message: 'SIREN' }], ready: false })
    const data = parse(await tools(false).get('get_e_invoice')!({ companyId: 'c1', invoiceId: 'i1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['read'] })
    expect(data.statuses[0].amount).toBe(50)
    expect(data.checks).toEqual({ ready: false, issues: [{ rule: 'FR-SIREN-CLIENT', severity: 'error', message: 'SIREN' }] })
  })

  it('export_report gives the e-invoice and the e-reporting file with reports:export', async () => {
    vi.mocked(exportEInvoice).mockResolvedValue({ content: '<xml/>', fileName: 'facture-F_1-ubl.xml', contentType: 'application/xml' })
    vi.mocked(exportEReporting).mockResolvedValue({ content: '{}', fileName: 'e-reporting.json', contentType: 'application/json' })
    const exportTool = tools(false).get('export_report')!
    expect((await exportTool({ companyId: 'c1', report: 'e_invoice', invoiceId: 'i1', format: 'ubl' })).isError).toBeFalsy()
    expect(exportEInvoice).toHaveBeenCalledWith('c1', 'i1', 'ubl')
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['export'] })
    expect((await exportTool({ companyId: 'c1', report: 'e_invoice' })).isError).toBe(true)
    expect((await exportTool({ companyId: 'c1', report: 'e_reporting', startDate: '2027-09-01', endDate: '2027-09-30', format: 'csv' })).isError).toBeFalsy()
    expect(exportEReporting).toHaveBeenCalledWith('c1', { from: '2027-09-01', to: '2027-09-30', format: 'csv' })
  })
})

describe('draft tools', () => {
  it('exist only with kledg:write', () => {
    for (const name of ['save_e_invoicing_settings', 'record_e_invoice_status']) {
      expect(tools(false).has(name), name).toBe(false)
      expect(tools(true).has(name), name).toBe(true)
    }
  })

  it('save_e_invoicing_settings saves with settings:update', async () => {
    vi.mocked(saveEInvoicingSettings).mockResolvedValue({ headcount: 3, category: null, singleTaxableMember: false, platformName: null })
    parse(await tools(true).get('save_e_invoicing_settings')!({ companyId: 'c1', headcount: 3 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { settings: ['update'] })
    expect(saveEInvoicingSettings).toHaveBeenCalledWith('c1', { headcount: 3, category: null, singleTaxableMember: false, platformName: null })
  })

  it('record_e_invoice_status records in cents and deletes a status with entries:update', async () => {
    vi.mocked(recordInvoiceStatus).mockResolvedValue({ id: 'e1', status: 'encaissee', label: 'Encaissée', occurredOn: '2027-09-20', source: 'user', reason: null, amountCents: 12_000 })
    vi.mocked(deleteInvoiceStatus).mockResolvedValue({ id: 'e1' })
    const tool = tools(true).get('record_e_invoice_status')!
    parse(await tool({ companyId: 'c1', action: 'record', invoiceId: 'i1', status: 'encaissee', occurredOn: '2027-09-20', amount: 120 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['update'] })
    expect(recordInvoiceStatus).toHaveBeenCalledWith('c1', 'i1', expect.objectContaining({ status: 'encaissee', occurredOn: '2027-09-20', amountCents: 12_000 }), { userId: 'u1' })
    expect((await tool({ companyId: 'c1', action: 'delete', invoiceId: 'i1' })).isError).toBe(true)
    parse(await tool({ companyId: 'c1', action: 'delete', invoiceId: 'i1', eventId: 'e1' }))
    expect(deleteInvoiceStatus).toHaveBeenCalledWith('c1', 'i1', 'e1')
  })
})
