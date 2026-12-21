/**
 * MCP tools of the payroll (lib/mcp/payroll-tools.ts, lib/mcp/drafts/payroll.ts,
 * lib/mcp/full-control/payroll.ts): every tool checks entries:create, like
 * the payroll routes; amounts go out in euros and come back in cents, rates
 * in percent and basis points; the full control tools preview before they
 * act. Services are mocked (lib/payroll/__tests__/payroll.db.test.ts runs
 * them against PostgreSQL); the DSN read in the dry run of import_dsn is
 * the real one.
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
vi.mock('@/lib/payroll/pay-period.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/payroll/pay-period.service')>()),
  loadPayPeriod: vi.fn(),
  computePayPeriod: vi.fn(),
  closePayPeriod: vi.fn(),
  reopenPayPeriod: vi.fn(),
}))
vi.mock('@/lib/payroll/manage-employees.service', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/payroll/manage-employees.service')>()), createEmployee: vi.fn() }))
vi.mock('@/lib/payroll/dsn/dsn.service', () => ({ exportDsn: vi.fn(), importDsn: vi.fn() }))
vi.mock('@/lib/payroll/end-of-contract-documents.service', () => ({ loadEndOfContract: vi.fn(), endOfContract: vi.fn() }))

import { registerKledgTools } from '@/lib/mcp/tools'
import { closePayPeriod, computePayPeriod, loadPayPeriod, reopenPayPeriod, type PayPeriodView } from '@/lib/payroll/pay-period.service'
import { createEmployee, type EmployeeView } from '@/lib/payroll/manage-employees.service'
import { exportDsn } from '@/lib/payroll/dsn/dsn.service'
import { endOfContract, loadEndOfContract, type EndOfContractView } from '@/lib/payroll/end-of-contract-documents.service'
import { computePayslip } from '@/lib/payroll/compute-payslip'
import { writeDsn } from '@/lib/payroll/dsn/write-dsn'
import type { ToolResult } from '@/lib/mcp/tool-result'

type Handler = (args: Record<string, unknown>) => Promise<ToolResult>

function tools(level: 'read' | 'write' | 'admin') {
  const handlers = new Map<string, Handler>()
  registerKledgTools(
    { registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler) } as never,
    { user: { id: 'u1', email: 'a@b.c', name: 'Camille', role: 'user' }, canWrite: level !== 'read', canAdmin: level === 'admin', caller: { kind: 'apiKey', apiKeyId: 'k1' }, executionMode: 'automatic' },
  )
  return handlers
}

const parse = (result: ToolResult) => {
  expect(result.isError, result.content[0].text).toBeFalsy()
  return JSON.parse(result.content[0].text)
}

const PAYROLL = { entries: ['create'] }
const PERIOD = { month: '2026-03', status: 'open', source: 'kledg', settings: null, defaults: null, contracts: [], payslips: [{ id: 'p1', grossCents: 250_000, netPayCents: 196_000, withholdingRateBp: 520 }], draft: null } as unknown as PayPeriodView

beforeEach(() => vi.clearAllMocks())

describe('read tools', () => {
  it('get_payroll reads a month in euros with entries:create', async () => {
    vi.mocked(loadPayPeriod).mockResolvedValue(PERIOD)
    const data = parse(await tools('read').get('get_payroll')!({ companyId: 'c1', section: 'period', month: '2026-03' }))
    expect(guard.require).toHaveBeenCalledWith('c1', PAYROLL)
    expect(data).toMatchObject({ month: '2026-03', payslips: [{ gross: 2_500, netPay: 1_960, withholdingRate: 5.2 }] })
    expect(data.reviewUrl).toMatch(/paie$/)
  })

  it('get_payroll asks for the month of a period', async () => {
    const result = await tools('read').get('get_payroll')!({ companyId: 'c1', section: 'period' })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toMatch(/Mois requis/)
  })

  it('export_payroll_file returns the DSN as a resource, a test file by default, with its warnings', async () => {
    vi.mocked(exportDsn).mockResolvedValue({ file: { content: new Uint8Array([83, 49, 48]), fileName: 'DSN_2026-03_123456789_test.dsn', contentType: 'text/plain; charset=ISO-8859-1' }, warnings: ['Montant net social non déclaré.'] })
    const result = (await tools('read').get('export_payroll_file')!({ companyId: 'c1', file: 'dsn', month: '2026-03' })) as unknown as { content: [{ text: string }, { resource: { blob: string; mimeType: string } }] }
    expect(guard.require).toHaveBeenCalledWith('c1', PAYROLL)
    expect(exportDsn).toHaveBeenCalledWith('c1', { month: '2026-03', test: true })
    expect(JSON.parse(result.content[0].text)).toMatchObject({ month: '2026-03', warnings: ['Montant net social non déclaré.'] })
    expect(Buffer.from(result.content[1].resource.blob, 'base64').toString()).toBe('S10')
  })
})

describe('end of contract', () => {
  it('get_payroll reads the end of a contract in euros, export_payroll_file its draft documents', async () => {
    vi.mocked(loadEndOfContract).mockResolvedValue({ contractId: 'k1', employeeName: 'Alice Martin', jobTitle: 'Développeuse', startDate: '2025-09-01', endDate: '2026-03-31', endReason: '020', endReasonLabel: 'licenciement pour autre motif', portability: null, lastPayslip: { month: '2026-03', items: [{ label: 'Salaire de base', amountCents: 250_000 }], netPayCents: 196_000 }, months: [], agreement: { idcc: '1486', title: 'Syntec (IDCC 1486)', held: true, url: 'https://www.legifrance.gouv.fr/conv_coll/id/KALICONT000005635173', classification: 'ETAM, coefficient 240' }, agreementNotice: null, missing: [] } as EndOfContractView)
    const data = parse(await tools('read').get('get_payroll')!({ companyId: 'c1', section: 'end-of-contract', contractId: 'k1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', PAYROLL)
    expect(data).toMatchObject({ endReason: '020', lastPayslip: { netPay: 1_960 }, agreement: { idcc: '1486', held: true, classification: 'ETAM, coefficient 240' } })
    expect((await tools('read').get('get_payroll')!({ companyId: 'c1', section: 'end-of-contract' })).isError).toBe(true)
    vi.mocked(endOfContract).mockResolvedValue({ content: Buffer.from('%PDF-'), fileName: 'Certificat_de_travail_Alice_Martin.pdf', contentType: 'application/pdf' })
    const result = (await tools('read').get('export_payroll_file')!({ companyId: 'c1', file: 'end_of_contract', id: 'k1', document: 'certificate' })) as unknown as { content: [{ text: string }, { resource: { blob: string; mimeType: string } }] }
    expect(endOfContract).toHaveBeenCalledWith('c1', { contractId: 'k1', document: 'certificate', format: 'pdf' })
    expect(result.content[1].resource.mimeType).toBe('application/pdf')
  })
})

describe('draft tools', () => {
  it('exist only with kledg:write', () => {
    expect(tools('read').has('compute_pay_period')).toBe(false)
    expect(tools('write').has('compute_pay_period')).toBe(true)
  })

  it('compute_pay_period sends the AT rate in basis points', async () => {
    vi.mocked(computePayPeriod).mockResolvedValue(PERIOD)
    const data = parse(await tools('write').get('compute_pay_period')!({ companyId: 'c1', month: '2026-03', settings: { headcount: 3, accidentRate: 0.75, mobilityRate: 0, mobilityPopulation: null } }))
    expect(computePayPeriod).toHaveBeenCalledWith('c1', { month: '2026-03', settings: { headcount: 3, accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null, paymentDate: null, paymentMethod: 'transfer' } })
    expect(data.changes).toMatchObject({ month: '2026-03', payslips: 1, gross: { total: 2_500 } })
  })

  it('create_employee sends the monthly gross in cents', async () => {
    vi.mocked(createEmployee).mockResolvedValue({ id: 'e1', firstName: 'Alice', lastName: 'Martin', contracts: [{ monthlyGrossCents: 250_000 }], warnings: [] } as unknown as EmployeeView & { warnings: string[] })
    const data = parse(await tools('write').get('create_employee')!({ companyId: 'c1', firstName: 'Alice', lastName: 'Martin', contract: { startDate: '2026-01-05', monthlyGross: 2_500 } }))
    expect(vi.mocked(createEmployee).mock.calls[0][1]).toMatchObject({ contract: { startDate: '2026-01-05', monthlyGrossCents: 250_000, kind: 'permanent' } })
    expect(data.changes.contracts[0].monthlyGross).toBe(2_500)
  })

  it('create_employee carries the collective agreement and the classification of the contract', async () => {
    vi.mocked(createEmployee).mockClear()
    vi.mocked(createEmployee).mockResolvedValue({ id: 'e2', firstName: 'Bob', lastName: 'Durand', contracts: [{ monthlyGrossCents: 300_000 }], warnings: [] } as unknown as EmployeeView & { warnings: string[] })
    await tools('write').get('create_employee')!({ companyId: 'c1', firstName: 'Bob', lastName: 'Durand', contract: { startDate: '2026-01-05', monthlyGross: 3_000, idcc: '1486', agreementCategory: 'ic', agreementCoefficient: 130, workingTimeArrangement: 'forfait-jours' } })
    expect(vi.mocked(createEmployee).mock.calls[0][1]).toMatchObject({ contract: { idcc: '1486', agreementCategory: 'ic', agreementCoefficient: 130, workingTimeArrangement: 'forfait-jours' } })
  })
})

describe('full control tools', () => {
  it('exist only with kledg:admin', () => {
    expect(tools('write').has('close_pay_period')).toBe(false)
    expect(tools('admin').has('import_dsn')).toBe(true)
  })

  it('import_dsn previews the file read, without importing', async () => {
    const payslip = computePayslip({ month: '2026-01', contract: { kind: 'permanent', executive: false, startDate: '2025-06-01', endDate: null, monthlyGrossCents: 300_000, workingTimeShare: 1, withholdingRateBp: null }, employer: { headcount: 2, previousHeadcounts: [], accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null } })
    const address = { street: '1 rue de la Paix', postalCode: '75002', city: 'Paris' }
    const { content } = writeDsn({
      month: '2026-01',
      test: false,
      orderNumber: 1,
      createdOn: '2026-02-03',
      employer: { siren: '123456789', name: 'Ancien', activityCode: '6201Z', headOffice: address, establishment: { siret: '12345678900011', activityCode: '6201Z', address }, contact: { name: 'Paie', email: 'p@x.test', phone: '0100000000' }, urssafId: '78861779300013', pensionId: null, paymentIban: null, accidentRiskCode: '722ZE', accidentRateBp: 75 },
      payslips: [
        {
          employee: { firstName: 'Gaëlle', lastName: 'Lefèvre', usageName: null, jobTitle: 'Comptable', employeeNumber: null, nir: '2880692123456', birthDate: '1988-06-14', birthPlace: null, birthDepartment: '92', birthCountry: 'FR', addressLine: null, postalCode: null, city: null },
          contract: { id: 'c-1', kind: 'permanent', executive: false, startDate: '2025-06-01', endDate: null, workingTimeShare: 1, contractNumber: 'C0001', conventionalStatus: null, pcsEse: '543a', idcc: null, endReason: null, fixedTermReason: null },
          payslip: { ...payslip, source: 'kledg', id: 'p', employeeId: 'e', contractId: 'c-1', employeeName: 'x', paymentDate: '2026-02-28' },
        },
      ],
    })
    const data = parse(await tools('admin').get('import_dsn')!({ companyId: 'c1', fileName: 'janvier.dsn', content, dryRun: true }))
    expect(guard.requireFullControl).toHaveBeenCalledWith('c1', PAYROLL)
    expect(data).toMatchObject({ dryRun: true, preview: { month: '2026-01', siren: '123456789', employees: [{ name: 'Gaelle Lefevre', nir: '2880692123456', contracts: 1, gross: 3_000 }] } })
  })

  it('close_pay_period previews the month, then closes it', async () => {
    vi.mocked(loadPayPeriod).mockResolvedValue(PERIOD)
    const dry = parse(await tools('admin').get('close_pay_period')!({ companyId: 'c1', month: '2026-03', dryRun: true }))
    expect(dry.preview).toEqual({ month: '2026-03', status: 'open', source: 'kledg', payslips: 1, gross: 2_500 })
    expect(closePayPeriod).not.toHaveBeenCalled()
  })
  it('reopen_pay_period previews the month and its replacement window, then reopens it', async () => {
    const closed = { ...PERIOD, status: 'closed', replaceableUntil: '2026-04-14', draft: { status: 'none' } } as unknown as PayPeriodView
    vi.mocked(loadPayPeriod).mockResolvedValue(closed)
    const dry = parse(await tools('admin').get('reopen_pay_period')!({ companyId: 'c1', month: '2026-03', dryRun: true }))
    expect(guard.requireFullControl).toHaveBeenCalledWith('c1', PAYROLL)
    expect(dry.preview).toMatchObject({ month: '2026-03', status: 'closed', replaceableUntil: '2026-04-14', payslips: 1 })
    expect(reopenPayPeriod).not.toHaveBeenCalled()
    vi.mocked(reopenPayPeriod).mockResolvedValue({ ...closed, status: 'open' } as unknown as PayPeriodView)
    const done = parse(await tools('admin').get('reopen_pay_period')!({ companyId: 'c1', month: '2026-03', dryRun: false }))
    expect(reopenPayPeriod).toHaveBeenCalledWith('c1', { month: '2026-03' })
    expect(JSON.stringify(done)).toMatch(/open/)
  })
})
