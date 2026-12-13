/**
 * MCP arguments and tools of GAPS 34 to 37: create_draft_invoice passes the
 * delivery date and the deposit type (386; never with creditNote);
 * write_off_invoice (full control) previews the write-off in euros, then
 * books or cancels it through the service; accept_expense_suggestion passes
 * the day of a foreign service on as serviceDate. Services are mocked:
 * they have their own database tests.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const guard = vi.hoisted(() => ({
  require: vi.fn(async () => {}),
  requireFullControl: vi.fn(async () => {}),
  companyWhere: vi.fn(async () => ({})),
}))

vi.mock('@/lib/prisma', async () => (await import('@/lib/__tests__/helpers/prisma-mock')).prismaModuleMock())
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn() }))
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn() }))
vi.mock('@/lib/mcp/company-access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mcp/company-access')>()),
  companyGuard: () => guard,
}))
vi.mock('@/lib/invoices/post-invoice.service', () => ({ postInvoice: vi.fn() }))
vi.mock('@/lib/invoices/create-in-qonto.service', () => ({ issueInvoice: vi.fn(), qontoFirstActive: vi.fn(async () => false), resumeQontoInvoice: vi.fn() }))
vi.mock('@/lib/invoices/numbering/series', () => ({ loadNumberingSettings: vi.fn(async () => ({ mode: 'AUTO' })), peekNextNumber: vi.fn(async () => 'F2026-0007') }))
vi.mock('@/lib/invoices/write-off-invoice.service', () => ({ previewInvoiceWriteOff: vi.fn(), writeOffInvoice: vi.fn(), cancelInvoiceWriteOff: vi.fn() }))
vi.mock('@/lib/simple/confirm-expense.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/simple/confirm-expense.service')>()), confirmExpense: vi.fn() }))
vi.mock('@/lib/mcp/full-control/pending-actions', () => ({
  createPendingAction: vi.fn(async () => ({ id: 'action-1', approvalUrl: 'http://kledg.test/ai-actions/action-1', expiresAt: new Date('2026-10-05T00:00:00Z') })),
  claimApprovedAction: vi.fn(),
  finishAction: vi.fn(),
}))

import { registerKledgTools } from '@/lib/mcp/tools'
import { issueInvoice } from '@/lib/invoices/create-in-qonto.service'
import { cancelInvoiceWriteOff, previewInvoiceWriteOff, writeOffInvoice } from '@/lib/invoices/write-off-invoice.service'
import { confirmExpense } from '@/lib/simple/confirm-expense.service'
import { createPendingAction } from '@/lib/mcp/full-control/pending-actions'
import { prisma } from '@/lib/prisma'
import { asPrismaMock } from '@/lib/__tests__/helpers/prisma-mock'
import type { ToolResult } from '@/lib/mcp/tool-result'
import type { ExecutionMode } from '@/lib/ai-access/access'

type Handler = (args: Record<string, unknown>) => Promise<ToolResult>

function server(options: { canAdmin?: boolean; executionMode?: ExecutionMode } = {}) {
  const handlers = new Map<string, Handler>()
  registerKledgTools(
    { registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler) } as never,
    {
      user: { id: 'u1', email: 'a@b.c', name: null, role: 'user' },
      canWrite: true,
      canAdmin: options.canAdmin ?? false,
      caller: { kind: 'apiKey', apiKeyId: 'k1' },
      executionMode: options.executionMode ?? 'validation',
    },
  )
  return handlers
}

const parse = (result: ToolResult) => JSON.parse(result.content[0].text)
const db = asPrismaMock(prisma)

beforeEach(() => vi.clearAllMocks())

describe('create_draft_invoice: delivery date and deposit invoice', () => {
  const args = {
    companyId: 'c1',
    direction: 'PURCHASE',
    tiers: 'F00001',
    number: 'A-9',
    issueDate: '2026-03-02',
    lines: [{ label: 'Acompte sur commande', quantity: 1, unitPrice: 1000, vatRate: 20, nature: 'GOODS' }],
  }

  beforeEach(() => {
    db.tiers.findFirst.mockResolvedValue({ id: 't2', name: 'Durand', kind: 'SUPPLIER', auxiliaryAccountNumber: 'F00001' } as never)
    vi.mocked(issueInvoice).mockResolvedValue({ id: 'inv-9', number: 'A-9', origin: 'MANUAL', totalInclTaxCents: 120_000 } as never)
  })

  it('passes the delivery date and the deposit type 386 to the service', async () => {
    const result = await server({ canAdmin: true, executionMode: 'automatic' }).get('create_draft_invoice')!({ ...args, deliveryDate: '2026-02-20', deposit: true })
    expect(result.isError, result.content[0].text).toBeFalsy()
    expect(issueInvoice).toHaveBeenCalledWith('c1', expect.objectContaining({ typeCode: '386', deliveryDate: '2026-02-20' }), { source: 'mcp' })
  })

  it('sends a null delivery date and type 380 by default', async () => {
    await server({ canAdmin: true, executionMode: 'automatic' }).get('create_draft_invoice')!(args)
    expect(issueInvoice).toHaveBeenCalledWith('c1', expect.objectContaining({ typeCode: '380', deliveryDate: null }), { source: 'mcp' })
  })

  it('refuses a document both credit note and deposit invoice', async () => {
    const result = await server({ canAdmin: true, executionMode: 'automatic' }).get('create_draft_invoice')!({ ...args, deposit: true, creditNote: true })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('un avoir ou une facture d’acompte, pas les deux')
    expect(issueInvoice).not.toHaveBeenCalled()
  })

  it('refuses a delivery date that is not a calendar day', async () => {
    const result = await server({ canAdmin: true, executionMode: 'automatic' }).get('create_draft_invoice')!({ ...args, deliveryDate: '20/02/2026' })
    expect(result.isError).toBe(true)
    expect(issueInvoice).not.toHaveBeenCalled()
  })
})

const PLAN = {
  receivableCents: 120_000,
  lossCents: 100_000,
  lossAccountCode: '6544',
  collectedVatCents: 15_000,
  pendingVatCents: 5_000,
  mention: 'Facture demeurée impayée pour la somme de 1 000,00 € (prix net) et pour la somme de 200,00 € (TVA correspondante) qui ne peut faire l’objet d’une déduction (CGI, art. 272)',
  correctionRequired: true,
  refusal: null,
  source: 'CGI art. 272, 1',
}

const EUROS = {
  receivable: 1200,
  loss: 1000,
  lossAccount: '6544',
  collectedVatTakenBack: 150,
  pendingVatCancelled: 50,
  source: 'CGI art. 272, 1',
  correctionRequired: true,
  mention: PLAN.mention,
  refusal: null,
}

describe('write_off_invoice (full control)', () => {
  const args = { companyId: 'c1', invoiceId: 'inv-1', date: '2026-06-30', event: 'court_ordered_liquidation', invoiceCorrected: true }

  it('is absent without full control', () => {
    expect(server().has('write_off_invoice')).toBe(false)
  })

  it('in validation mode, previews the write-off in euros and writes nothing', async () => {
    vi.mocked(previewInvoiceWriteOff).mockResolvedValue(PLAN)
    const data = parse(await server({ canAdmin: true }).get('write_off_invoice')!(args))
    expect(guard.requireFullControl).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(previewInvoiceWriteOff).toHaveBeenCalledWith('c1', 'inv-1', { date: '2026-06-30', event: 'court_ordered_liquidation', invoiceCorrected: true, exceptional: false })
    expect(data).toMatchObject({ dryRun: true, actionId: 'action-1', preview: { action: 'write_off', invoiceId: 'inv-1', ...EUROS } })
    expect(createPendingAction).toHaveBeenCalled()
    expect(writeOffInvoice).not.toHaveBeenCalled()
  })

  it('in automatic mode, books the write-off as a draft entry through the service', async () => {
    vi.mocked(writeOffInvoice).mockResolvedValue({ ...PLAN, invoiceId: 'inv-1', entryId: 'e9', entryNumber: 'BR-4' })
    const data = parse(await server({ canAdmin: true, executionMode: 'automatic' }).get('write_off_invoice')!(args))
    expect(writeOffInvoice).toHaveBeenCalledWith('c1', 'inv-1', { date: '2026-06-30', event: 'court_ordered_liquidation', invoiceCorrected: true, exceptional: false }, { source: 'mcp' })
    expect(data).toMatchObject({ executed: true, result: { action: 'write_off', invoiceId: 'inv-1', entryId: 'e9', entryNumber: 'BR-4', ...EUROS } })
  })

  it('takes the irrecoverable event and an uncorrected invoice by default, and requires the date', async () => {
    vi.mocked(previewInvoiceWriteOff).mockResolvedValue(PLAN)
    await server({ canAdmin: true }).get('write_off_invoice')!({ companyId: 'c1', invoiceId: 'inv-1', date: '2026-06-30' })
    expect(previewInvoiceWriteOff).toHaveBeenCalledWith('c1', 'inv-1', { date: '2026-06-30', event: 'irrecoverable', invoiceCorrected: false, exceptional: false })
    const result = await server({ canAdmin: true, executionMode: 'automatic' }).get('write_off_invoice')!({ companyId: 'c1', invoiceId: 'inv-1' })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('date est requis')
    expect(writeOffInvoice).not.toHaveBeenCalled()
  })

  it('cancels a draft write-off with action cancel', async () => {
    vi.mocked(cancelInvoiceWriteOff).mockResolvedValue({ invoiceId: 'inv-1' })
    const data = parse(await server({ canAdmin: true, executionMode: 'automatic' }).get('write_off_invoice')!({ companyId: 'c1', invoiceId: 'inv-1', action: 'cancel' }))
    expect(guard.requireFullControl).toHaveBeenCalledWith('c1', { entries: ['delete'] })
    expect(cancelInvoiceWriteOff).toHaveBeenCalledWith('c1', 'inv-1')
    expect(writeOffInvoice).not.toHaveBeenCalled()
    expect(data).toMatchObject({ executed: true, result: { action: 'cancel', invoiceId: 'inv-1', entryId: null } })
  })
})

describe('accept_expense_suggestion: day of a foreign service', () => {
  const result = { entryId: 'e1', entryNumber: 'BR-1', status: 'draft', transactionId: 'tx1', categoryId: 'logiciels', ruleId: null, lines: [], vatNote: 'TVA autoliquidée', mealNote: null, invoice: null, needsReview: false }

  it('passes serviceDate on to confirmExpense, null without one', async () => {
    vi.mocked(confirmExpense).mockResolvedValue(result as never)
    const tool = server().get('accept_expense_suggestion')!
    const done = await tool({ companyId: 'c1', transactionId: 'tx1', categoryId: 'logiciels', answers: { 'supplier-vat': 'foreign' }, serviceDate: '2026-01-20' })
    expect(done.isError, done.content[0].text).toBeFalsy()
    expect(confirmExpense).toHaveBeenCalledWith(
      'c1',
      'tx1',
      expect.objectContaining({ categoryId: 'logiciels', answers: { 'supplier-vat': 'foreign' }, serviceDate: '2026-01-20', learn: false }),
      expect.objectContaining({ source: 'mcp', canValidate: false }),
    )
    await tool({ companyId: 'c1', transactionId: 'tx1', categoryId: 'logiciels' })
    expect(vi.mocked(confirmExpense).mock.calls[1][2]).toMatchObject({ serviceDate: null })
  })

  it('refuses a serviceDate that is not a calendar day', async () => {
    const done = await server().get('accept_expense_suggestion')!({ companyId: 'c1', transactionId: 'tx1', categoryId: 'logiciels', serviceDate: '2026-1-20' })
    expect(done.isError).toBe(true)
    expect(confirmExpense).not.toHaveBeenCalled()
  })
})
