/**
 * KLEDG-R3-QUAL-23: saving the taxe sur les salaires inputs computes from
 * the body first, then writes the inputs and their computation in one
 * statement: a concurrent save or a failure never leaves inputs with the
 * computation of other inputs, or without one.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', async () => (await import('@/lib/__tests__/helpers/prisma-mock')).prismaModuleMock())
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn() }))
vi.mock('../load-payroll-tax.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../load-payroll-tax.service')>()),
  buildPayrollTax: vi.fn(),
}))

import { prisma } from '@/lib/prisma'
import { asPrismaMock } from '@/lib/__tests__/helpers/prisma-mock'
import { buildPayrollTax } from '../load-payroll-tax.service'
import { savePayrollTax } from '../save-payroll-tax.service'

const db = asPrismaMock(prisma)
const body = { year: 2026, data: { employees: [{ id: 'e1', label: 'Formatrice', baseCents: 3_000_000 }], association: false } }

describe('savePayrollTax', () => {
  beforeEach(() => vi.clearAllMocks())

  it('computes from the body, then writes inputs and computation together, once', async () => {
    vi.mocked(buildPayrollTax).mockResolvedValue({
      view: { frequency: 'annual' },
      core: { liability: 'liable', computation: { dueCents: 12_345, afterRatioCents: 13_000 } },
    } as never)
    db.payrollTaxYear.upsert.mockResolvedValue({} as never)

    const saved = await savePayrollTax('c1', body, { userId: 'u1' })

    expect(saved.computed).toEqual({ liable: true, frequency: 'annual', dueCents: 12_345, known: true, annualTaxCents: 13_000, association: false, event: null })
    expect(vi.mocked(buildPayrollTax).mock.calls[0][2]).toMatchObject({ data: { employees: body.data.employees } })
    expect(db.payrollTaxYear.upsert).toHaveBeenCalledTimes(1)
    const write = db.payrollTaxYear.upsert.mock.calls[0][0] as unknown as { create: { data: { computed: unknown } }; update: { data: { computed: unknown } } }
    expect(write.create.data.computed).toEqual(saved.computed)
    expect(write.update.data.computed).toEqual(saved.computed)
    expect(db.payrollTaxYear.update).not.toHaveBeenCalled()
  })

  // GAPS 102: the calendar reads the event of the year to date the 2502 (CGI ann. III art. 369, 4).
  it('writes the transfer, end of business or death of the year with the computation, not one of another year', async () => {
    vi.mocked(buildPayrollTax).mockResolvedValue({ view: { frequency: 'annual' }, core: { liability: 'liable', computation: { dueCents: 12_345 } } } as never)
    db.payrollTaxYear.upsert.mockResolvedValue({} as never)
    const event = { kind: 'transfer_or_end' as const, date: '2026-03-10' }
    expect((await savePayrollTax('c1', { year: 2026, data: { ...body.data, event } }, { userId: 'u1' })).computed.event).toEqual(event)
    expect((await savePayrollTax('c1', { year: 2026, data: { ...body.data, event: { kind: 'death', date: '2025-03-10' } } }, { userId: 'u1' })).computed.event).toBeNull()
    await expect(savePayrollTax('c1', { year: 2026, data: { ...body.data, event: { kind: 'death', date: '2026-02-30' } } }, { userId: 'u1' })).rejects.toThrow()
    await expect(savePayrollTax('c1', { year: 2026, data: { ...body.data, territory: 'corse' as never } }, { userId: 'u1' })).rejects.toThrow()
  })

  it('refuses an employee of an unknown sector, a sector without receipts, and an exemption month of another year (PAY-119)', async () => {
    vi.mocked(buildPayrollTax).mockResolvedValue({ view: { frequency: 'annual' }, core: { liability: 'liable', computation: { dueCents: 0 } } } as never)
    db.payrollTaxYear.upsert.mockResolvedValue({} as never)
    const sectors = [{ id: 's1', label: 'Financier', totalReceiptsCents: 3_000_000_000, nonDeductibleReceiptsCents: 3_000_000_000 }]
    await expect(savePayrollTax('c1', { year: 2026, data: { ...body.data, sectors, employees: [{ ...body.data.employees[0], sectorId: 's2' }] } })).rejects.toThrow('Formatrice\u00a0: secteur inconnu.')
    await expect(savePayrollTax('c1', { year: 2026, data: { ...body.data, sectors: [{ ...sectors[0], totalReceiptsCents: 0, nonDeductibleReceiptsCents: 0 }] } })).rejects.toThrow()
    await expect(savePayrollTax('c1', { year: 2026, data: { ...body.data, sectors: [{ ...sectors[0], nonDeductibleReceiptsCents: 3_000_000_001 }] } })).rejects.toThrow()
    await expect(savePayrollTax('c1', { year: 2026, data: { ...body.data, employees: [{ ...body.data.employees[0], exemptions: [{ kind: 'cfa_teacher', payCents: 100, month: '2025-12' }] }] } })).rejects.toThrow('pas dans l’année 2026')
    await savePayrollTax('c1', { year: 2026, data: { ...body.data, sectors, employees: [{ ...body.data.employees[0], sectorId: 's1' }] } })
    expect(vi.mocked(buildPayrollTax).mock.calls.at(-1)![2]).toMatchObject({ data: { sectors, employees: [{ sectorId: 's1' }] } })
  })

  it('writes nothing when the computation fails', async () => {
    vi.mocked(buildPayrollTax).mockRejectedValue(new Error('connection reset'))
    await expect(savePayrollTax('c1', body)).rejects.toThrow('connection reset')
    expect(db.payrollTaxYear.upsert).not.toHaveBeenCalled()
    expect(db.payrollTaxYear.update).not.toHaveBeenCalled()
  })
})
