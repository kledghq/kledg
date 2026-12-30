/**
 * MCP tools of the VAT returns (lib/mcp/vat-return-tools.ts,
 * lib/mcp/drafts/vat-returns.ts): get_vat_return reads the worksheet with
 * reports:read at every level, amounts of the books in euros and the form
 * amounts in whole euros; prepare_vat_settlement exists only with
 * kledg:write, checks entries:create and prepares a draft. Services are
 * mocked (lib/vat-returns/__tests__/vat-returns.db.test.ts runs them on
 * PostgreSQL). Kledg never files a return.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const guard = vi.hoisted(() => ({
  require: vi.fn(async () => {}),
  requireFullControl: vi.fn(async () => {}),
  companyWhere: vi.fn(async () => ({})),
}))

vi.mock('@/lib/prisma', async () => (await import('@/lib/__tests__/helpers/prisma-mock')).prismaModuleMock())
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn() }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn() }))
vi.mock('@/lib/mcp/company-access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mcp/company-access')>()),
  companyGuard: () => guard,
}))
vi.mock('@/lib/vat-returns/load-vat-return.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/vat-returns/load-vat-return.service')>()),
  loadVatReturn: vi.fn(),
}))
vi.mock('@/lib/vat-returns/oss-return.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/vat-returns/oss-return.service')>()),
  loadOssReturn: vi.fn(),
}))
vi.mock('@/lib/vat-returns/eu-statements.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/vat-returns/eu-statements.service')>()),
  loadEuStatements: vi.fn(),
}))
vi.mock('@/lib/vat-returns/eu-goods-register.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/vat-returns/eu-goods-register.service')>()),
  loadEuGoodsRegister: vi.fn(),
  addEuGoodsMovement: vi.fn(),
  deleteEuGoodsMovement: vi.fn(),
}))
vi.mock('@/lib/vat-returns/stock-regularisations.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/vat-returns/stock-regularisations.service')>()),
  loadStockRegularisations: vi.fn(),
  addStockRegularisation: vi.fn(),
  deleteStockRegularisation: vi.fn(),
  prepareStockRegularisationEntry: vi.fn(),
}))
vi.mock('@/lib/vat-returns/eu-vat-refund.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/vat-returns/eu-vat-refund.service')>()),
  loadEuVatRefund: vi.fn(),
}))
vi.mock('@/lib/vat-returns/instalments.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/vat-returns/instalments.service')>()),
  loadVatInstalments: vi.fn(),
  saveVatInstalments: vi.fn(),
}))
vi.mock('@/lib/vat-returns/prepare-vat-settlement.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/vat-returns/prepare-vat-settlement.service')>()),
  prepareVatSettlement: vi.fn(),
}))

import { registerKledgTools } from '@/lib/mcp/tools'
import { loadVatReturn, type VatReturnView } from '@/lib/vat-returns/load-vat-return.service'
import { prepareVatSettlement } from '@/lib/vat-returns/prepare-vat-settlement.service'
import { loadOssReturn, type OssReturn } from '@/lib/vat-returns/oss-return.service'
import { writeAuditLog } from '@/lib/audit'
import { loadEuStatements, type EuStatementsView } from '@/lib/vat-returns/eu-statements.service'
import { loadVatInstalments, saveVatInstalments, type VatInstalmentsView } from '@/lib/vat-returns/instalments.service'
import { vatInstalmentsOfYear } from '@/lib/vat-returns/instalments'
import type { ToolResult } from '@/lib/mcp/tool-result'
import { addEuGoodsMovement, deleteEuGoodsMovement, loadEuGoodsRegister } from '@/lib/vat-returns/eu-goods-register.service'
import { euGoodsRegisterEntries, euGoodsRegisterFines } from '@/lib/vat-returns/eu-goods-register'
import { loadEuVatRefund } from '@/lib/vat-returns/eu-vat-refund.service'
import { euVatRefundYear } from '@/lib/invoices/foreign-vat'
import { addStockRegularisation, loadStockRegularisations, prepareStockRegularisationEntry } from '@/lib/vat-returns/stock-regularisations.service'
import { stockRegularisationOf } from '@/lib/vat-returns/compute'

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

const VIEW = {
  today: '2026-10-05',
  status: 'ready',
  periods: [{ id: '2026-09', label: 'septembre 2026', form: 'CA3', start: '2026-09-01', end: '2026-09-30', filed: false }],
  period: { id: '2026-09', form: 'CA3', frequency: 'monthly', start: '2026-09-01', end: '2026-09-30', label: 'septembre 2026' },
  formTitle: 'Déclaration 3310-CA3-SD (régime réel normal)',
  deadline: { date: '2026-10-21', legalDate: '2026-10-21', estimated: false, label: 'Déclaration et paiement de la TVA de septembre 2026' },
  computation: {
    form: 'CA3',
    lines: [{ code: '08', box: '0207', label: 'Taux normal 20 %', columns: 'base-tax', baseCents: 100_040, amountCents: 20_008, base: 1_000, amount: 200, status: 'computed', hint: 'Base et TVA' }],
    result: { kind: 'due', dueEuros: 200, creditEuros: 0, booksNetCents: 20_008 },
    acomptes: null,
  },
  checks: [{ id: 'drafts', severity: 'ok', title: 'Aucune écriture en brouillon sur la période', detail: 'Toutes validées.' }],
  reliable: true,
  movements: { entries: 3, pendingCollectedCents: 0, unidentified: [], unhandled: [] },
  settlement: { reference: 'TVA-CA3-2026-09', status: 'none', entryId: null, entryNumber: null },
  filing: null,
  notFromTheBooks: ['Les opérations qui ne sont pas comptabilisées dans Kledg.'],
  sources: [{ label: 'Notice 3310-NOT-CA3-SD (n° 50449#29)', url: 'https://www.impots.gouv.fr' }],
} as unknown as VatReturnView

beforeEach(() => vi.clearAllMocks())

describe('get_vat_return', () => {
  it('checks reports:read and answers the form lines, the result and the checks, books amounts in euros', async () => {
    vi.mocked(loadVatReturn).mockResolvedValue(VIEW)
    const data = parse(await tools(false).get('get_vat_return')!({ companyId: 'c1', period: '2026-09' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(loadVatReturn).toHaveBeenCalledWith('c1', { period: '2026-09' })
    expect(data.result).toEqual({ kind: 'due', due: 200, credit: 0, booksNet: 200.08 })
    expect(data.lines[0]).toEqual({ code: '08', box: '0207', label: 'Taux normal 20 %', base: 1_000, amount: 200, booksBase: 1_000.4, booksAmount: 200.08, source: 'computed', hint: 'Base et TVA' })
    expect(data.reliable).toBe(true)
    expect(data.toFillByHand).toHaveLength(1)
    expect(data.reviewUrl).toMatch(/\/c1\/declarations-tva\?periode=2026-09$/)
  })

  it('refuses a malformed period in French', async () => {
    const result = await tools(false).get('get_vat_return')!({ companyId: 'c1', period: 'septembre' })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('Période invalide')
    expect(loadVatReturn).not.toHaveBeenCalled()
  })
})

describe('prepare_vat_settlement', () => {
  it('is absent from a read-only connection', () => {
    expect(tools(false).has('prepare_vat_settlement')).toBe(false)
  })

  it('checks entries:create, prepares a draft and links to it', async () => {
    vi.mocked(prepareVatSettlement).mockResolvedValue({
      status: 'created',
      reference: 'TVA-CA3-2026-09',
      entryId: 'e1',
      entryNumber: 'BR-12',
      lines: [
        { code: '445710', label: 'TVA collectée', debitCents: 20_008, creditCents: 0 },
        { code: '445510', label: 'TVA à décaisser', debitCents: 0, creditCents: 20_000 },
        { code: '758', label: 'Indemnités et autres produits', debitCents: 0, creditCents: 8 },
      ],
      message: 'Écriture de liquidation préparée en brouillon (BR-12).',
    })
    const data = parse(await tools(true).get('prepare_vat_settlement')!({ companyId: 'c1', period: '2026-09' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(prepareVatSettlement).toHaveBeenCalledWith('c1', '2026-09', { source: 'mcp' })
    expect(data.lines[0]).toEqual({ account: '445710', label: 'TVA collectée', debit: 200.08, credit: 0 })
    expect(data.changes).toEqual({ status: 'created', entryId: 'e1', entryNumber: 'BR-12', reference: 'TVA-CA3-2026-09' })
    expect(data.reviewUrl).toMatch(/\/c1\/entries\/e1$/)
    expect(writeAuditLog).toHaveBeenCalledWith('info', expect.stringContaining('prepare_vat_settlement'), expect.objectContaining({ action: 'MCP_WRITE' }))
  })

  it('writes no audit entry when nothing changed', async () => {
    vi.mocked(prepareVatSettlement).mockResolvedValue({ status: 'unchanged', reference: 'TVA-CA3-2026-09', entryId: 'e1', entryNumber: 'BR-12', lines: [], message: 'Déjà à jour.' })
    parse(await tools(true).get('prepare_vat_settlement')!({ companyId: 'c1', period: '2026-09' }))
    expect(writeAuditLog).not.toHaveBeenCalled()
  })
})

describe('get_oss_return', () => {
  it('checks reports:read and answers the rows of the quarter in euros, with the check against 44579', async () => {
    vi.mocked(loadOssReturn).mockResolvedValue({
      period: '2026-T3', year: 2026, quarter: 3, start: '2026-07-01', end: '2026-09-30', dueDate: '2026-10-31', paymentDueDate: '2026-10-31', scheme: 'union',
      rows: [{ country: 'DE', rateBp: 1900, nature: 'SERVICES', baseCents: 100_000, vatCents: 19_000 }],
      corrections: [{ country: 'DE', period: '2026-T2', baseCents: -10_000, vatCents: -1_900, lastDay: '2029-07-31', inTime: true, byAmendment: false }],
      countries: [{ country: 'DE', baseCents: 100_000, vatCents: 19_000, correctionVatCents: -1_900, balanceVatCents: 17_100 }],
      totalBaseCents: 100_000, totalVatCents: 19_000, totalCorrectionVatCents: -1_900, amountDueCents: 17_100, refundedCents: 0,
      invoices: 1, payments: 0, waiting: [], ledgerVatCents: 17_100, elsewhereVatCents: 0, hasOssSales: true,
    } satisfies OssReturn)
    const data = parse(await tools(false).get('get_oss_return')!({ companyId: 'c1', quarter: '2026-T3' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(loadOssReturn).toHaveBeenCalledWith('c1', { quarter: '2026-T3' })
    expect(data.rows).toEqual([{ country: 'DE', ratePercent: 19, nature: 'SERVICES', base: 1_000, vat: 190 }])
    expect(data.corrections).toEqual([{ country: 'DE', periodCorrected: '2026-T2', base: -100, vat: -19, correctableUntil: '2029-07-31', inTime: true, byAmendmentOfThatReturn: false }])
    expect(data).toMatchObject({ dueDate: '2026-10-31', paymentDueDate: '2026-10-31', totalVat: 190, totalCorrectionVat: -19, amountDue: 171, ledgerVat44579: 171, matchesLedger: true })
  })

  it('refuses a quarter that is not one', async () => {
    const result = await tools(false).get('get_oss_return')!({ companyId: 'c1', quarter: '2026-09' })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('Trimestre invalide')
  })
})

describe('get_eu_statements', () => {
  it('checks reports:read and answers the statements of the month per customer and VAT number, in euros', async () => {
    vi.mocked(loadEuStatements).mockResolvedValue({
      month: '2026-03',
      statements: [
        {
          statement: 'goods', month: '2026-03', dueDate: '2026-04-13', paperAllowed: false, keepDocumentsUntil: '2032-03-05',
          customers: [{ vatNumber: 'DE123456789', name: 'Müller GmbH', amountCents: 300_000_000_000, invoices: ['V-1'] }],
          totalCents: 300_000_000_000, sources: [{ label: 'CGI, art. 289 B', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048826837' }],
        },
      ],
      issues: [], waiting: [], hasEuSales: true,
      fines: { lateCents: 75_000, lateAfterNoticeCents: 150_000, perOmissionCents: 1_500, omissionsCapCents: 150_000, sources: [] },
    } satisfies EuStatementsView)
    const data = parse(await tools(false).get('get_eu_statements')!({ companyId: 'c1', month: '2026-03' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(loadEuStatements).toHaveBeenCalledWith('c1', { month: '2026-03' })
    expect(data.statements[0]).toMatchObject({ statement: 'goods', dueDate: '2026-04-13', total: 3_000_000_000, customers: [{ vatNumber: 'DE123456789', amount: 3_000_000_000, invoices: ['V-1'] }], sources: ['CGI, art. 289 B'] })
    expect(data.fines).toEqual({ late: 750, lateAfterFormalNotice: 1_500, perOmission: 15, omissionsCap: 1_500 })
  })

  it('refuses a month that is not one', async () => {
    const result = await tools(false).get('get_eu_statements')!({ companyId: 'c1', month: '2026-13' })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('Mois invalide')
  })
})

describe('get_vat_instalments and set_vat_instalments', () => {
  // The instalments of 2026 on 5 000 € of line 57, 3 000 € of credit of line 52 and December reduced to 1 500 € (CGI art. 287, 3)
  const entered = { previousVatCents: 500_000, creditCents: 300_000, julyCents: null, decemberCents: 150_000, estimatedYearVatCents: null }
  const VIEW_2026: VatInstalmentsView = {
    ...vatInstalmentsOfYear(2026, { previousVatCents: 500_000, source: 'entered', creditCents: 300_000, reducedCents: { 12: 150_000 } }),
    entered,
    filedPreviousVatEuros: null,
  }

  it('checks reports:read and answers the 3514 of each instalment in whole euros', async () => {
    vi.mocked(loadVatInstalments).mockResolvedValue(VIEW_2026)
    const data = parse(await tools(false).get('get_vat_instalments')!({ companyId: 'c1', year: 2026 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(loadVatInstalments).toHaveBeenCalledWith('c1', 2026)
    expect(data).toMatchObject({ year: 2026, previousVat: 5_000, source: 'entered', exempt: false, credit: 3_000, entered: { previousVat: 5_000, credit: 3_000, july: null, december: 1_500 } })
    expect(data.notices.map((n: { month: number; line03: number }) => [n.month, n.line03])).toEqual([
      [7, 0],
      [12, 1_250],
    ])
    expect(data.warnings).toHaveLength(1)
  })

  it('saves with entries:create on a write connection, amounts sent in euros', async () => {
    expect(tools(false).has('set_vat_instalments')).toBe(false)
    vi.mocked(saveVatInstalments).mockResolvedValue(VIEW_2026)
    const data = parse(await tools(true).get('set_vat_instalments')!({ companyId: 'c1', year: 2026, previousVat: 5_000, credit: 3_000, december: 1_500, estimatedYearVat: 3_500 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(saveVatInstalments).toHaveBeenCalledWith('c1', { year: 2026, previousVatCents: 500_000, creditCents: 300_000, julyCents: null, decemberCents: 150_000, estimatedYearVatCents: 350_000 }, { userId: 'u1', source: 'mcp' })
    expect(data).toMatchObject({ year: 2026, previousVat: 5_000, exempt: false })
    expect(data.reviewUrl).toMatch(/\/c1\/declarations-tva\?periode=2025$/)
  })
})

describe('get_eu_vat_refund', () => {
  it('checks reports:read and answers the claim of each state in euros (euVatRefundClaim)', async () => {
    const claim = euVatRefundYear(2026, [{ id: 'a', number: 'H-1', supplier: 'Hotel Adlon', day: '2026-03-12', country: 'DE', baseCents: 50_000, vatCents: 9_500, creditNote: false }])
    vi.mocked(loadEuVatRefund).mockResolvedValue({ hasForeignVat: true, year: 2026, claim, account: { number: '4671', label: 'TVA payée dans un autre État membre à rembourser' } })
    const data = parse(await tools(false).get('get_eu_vat_refund')!({ companyId: 'c1', year: 2026 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(loadEuVatRefund).toHaveBeenCalledWith('c1', { year: 2026 })
    expect(data).toMatchObject({ year: 2026, account: { number: '4671' }, claim: { lastDay: '2027-09-30', vat: 95, countries: [{ country: 'DE', vat: 95, minimumReached: true, invoices: [{ number: 'H-1', vat: 95 }] }] } })
  })
})

describe('get_eu_goods_register and manage_eu_goods_register', () => {
  const VIEW_REGISTER = {
    entries: euGoodsRegisterEntries([{ id: 'm1', situation: 'callOffStockSent', memberState: 'DE', movedOn: '2027-02-01', description: 'Pièces', quantity: null, valueCents: 1_250_000, counterparty: null, closedOn: null }]),
    fines: euGoodsRegisterFines('2027-02-01'),
  }

  it('checks reports:read and answers each movement with whether its register is due (euGoodsRegister)', async () => {
    vi.mocked(loadEuGoodsRegister).mockResolvedValue(VIEW_REGISTER)
    const data = parse(await tools(false).get('get_eu_goods_register')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(data.movements).toEqual([expect.objectContaining({ id: 'm1', value: 12_500, registerRequired: true, sources: ['CIBS, art. L216-42'] })])
    expect(data.fines).toEqual({ registerNotKept: 750, perOmission: 15, sources: ['CGI, art. 1788 A'] })
  })

  it('records and deletes with entries:create on a write connection, the value sent in euros', async () => {
    expect(tools(false).has('manage_eu_goods_register')).toBe(false)
    vi.mocked(addEuGoodsMovement).mockResolvedValue(VIEW_REGISTER)
    const data = parse(await tools(true).get('manage_eu_goods_register')!({ companyId: 'c1', action: 'add', situation: 'callOffStockSent', memberState: 'DE', movedOn: '2027-02-01', description: 'Pièces', value: 12_500 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(addEuGoodsMovement).toHaveBeenCalledWith('c1', expect.objectContaining({ situation: 'callOffStockSent', memberState: 'DE', movedOn: '2027-02-01', valueCents: 1_250_000 }), { userId: 'u1' })
    expect(data.changes.added).toMatchObject({ id: 'm1', registerRequired: true })
    vi.mocked(deleteEuGoodsMovement).mockResolvedValue({ entries: [], fines: null })
    parse(await tools(true).get('manage_eu_goods_register')!({ companyId: 'c1', action: 'delete', movementId: 'm1' }))
    expect(deleteEuGoodsMovement).toHaveBeenCalledWith('c1', 'm1')
    const refused = await tools(true).get('manage_eu_goods_register')!({ companyId: 'c1', action: 'add', situation: 'callOffStockSent', memberState: 'FR', movedOn: '2027-02-01', description: 'Pièces' })
    expect(refused.isError).toBe(true)
  })
})

describe('get_vat_stock_regularisations and manage_vat_stock_regularisations', () => {
  const stolen = stockRegularisationOf({ id: 's1', eventOn: '2026-09-12', kind: 'disappearance', cause: 'theft', proven: false, proof: null, usedOrSoldBefore: false, lossInTheBusiness: true, deductiblePercent: null, vatCents: 20_000, description: 'Marchandises' })

  it('reads with reports:read the VAT @kledg/law has an event pay back, in euros', async () => {
    vi.mocked(loadStockRegularisations).mockResolvedValue({ events: [stolen] })
    const data = parse(await tools(false).get('get_vat_stock_regularisations')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(data.events).toEqual([expect.objectContaining({ id: 's1', repayment: 200, deductedVat: 200, ca3Line: '15', ca12Line: '18', deadline: '2026-10-24', regime: 'cgi' })])
  })

  it('records with entries:create, the VAT sent in euros, and prepares the draft entry', async () => {
    expect(tools(false).has('manage_vat_stock_regularisations')).toBe(false)
    vi.mocked(addStockRegularisation).mockResolvedValue({ events: [stolen] })
    const data = parse(await tools(true).get('manage_vat_stock_regularisations')!({ companyId: 'c1', action: 'add', eventOn: '2026-09-12', kind: 'disappearance', cause: 'theft', deductedVat: 200, description: 'Marchandises' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(addStockRegularisation).toHaveBeenCalledWith('c1', expect.objectContaining({ kind: 'disappearance', cause: 'theft', vatCents: 20_000 }), { userId: 'u1' })
    expect(data.changes.added).toMatchObject({ id: 's1', repayment: 200, ca3Line: '15' })
    vi.mocked(prepareStockRegularisationEntry).mockResolvedValue({ status: 'created', reference: 'REGUL-STOCK-s1', entryId: 'e1', entryNumber: 'OD-1', lines: [{ code: '658000', label: 'Pénalités', debitCents: 20_000, creditCents: 0 }], message: 'ok' })
    const prepared = parse(await tools(true).get('manage_vat_stock_regularisations')!({ companyId: 'c1', action: 'prepare_entry', eventId: 's1' }))
    expect(prepareStockRegularisationEntry).toHaveBeenCalledWith('c1', 's1', { source: 'mcp' })
    expect(prepared.lines).toEqual([{ account: '658000', label: 'Pénalités', debit: 200, credit: 0 }])
  })
})
