/**
 * The 2494-SD of a quarter against PostgreSQL (session mocked, roles from
 * member rows; skipped without the server): a royalty paid to a supplier in
 * the United States whose withholding is booked on 4425, one from a
 * supplier whose withholding is due and not booked, and a payslip of an
 * employee domiciled abroad paid in the quarter; the route for the payroll
 * rights only, the PDF and the CSV. Fictitious data. Sources: CGI art. 182
 * A, 182 B, 1671 A; 2494-SD (millésime 2026).
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('form_2494')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import { seedBooks, type Books } from './helpers/books'
import type { Form2494View } from '../form-2494.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
let prisma: typeof import('@/lib/prisma').prisma
let route: Record<'GET', Handler>
let exportRoute: Record<'GET', Handler>
let books: Books

const USERS = {
  owner: { id: 'u-2494-owner', email: 'owner@2494.test', name: 'Gérante', role: 'user' },
  viewer: { id: 'u-2494-viewer', email: 'viewer@2494.test', name: 'Associé', role: 'user' },
} as const
const day = (iso: string) => new Date(`${iso}T00:00:00Z`)
const line = (label: string, unitPriceCents: number, accountCode: string) => ({ label, quantity: '1', unitPriceCents, vatRateBp: 0, accountCode, nature: 'SERVICES' as const, fixedAsset: false })

function get(handler: Handler, who: keyof typeof USERS, url: string) {
  state.user = { ...USERS[who] }
  return handler(new NextRequest(`http://localhost${url}`), { params: Promise.resolve({ id: books.companyId }) })
}

describe.skipIf(!available)('2494-SD of a quarter (PostgreSQL)', () => {
  beforeAll(async () => {
    await prepareTestDatabase('form_2494')
    ;({ prisma } = await import('@/lib/prisma'))
    const svc = await import('@/lib/accounting/services/entry-lifecycle.service')
    const invoices = await import('../manage-invoices.service')
    const posting = await import('../post-invoice.service')
    const tiersSvc = await import('@/lib/tiers/manage-tiers.service')
    route = (await import('@/app/api/companies/[id]/non-resident-withholding/route')) as unknown as typeof route
    exportRoute = (await import('@/app/api/companies/[id]/non-resident-withholding/export/route')) as unknown as typeof exportRoute
    books = await seedBooks(prisma, svc, { siren: '950000401', slug: 'retenues-2494' })
    for (const [who, role] of [['owner', 'companyAdmin'], ['viewer', 'viewer']] as const) await seedMembership(prisma, USERS[who].id, books.companyId, role)

    for (const [code, label] of [['6511', 'Redevances pour solutions informatiques'], ['6226', 'Honoraires']]) await prisma.account.create({ data: { companyId: books.companyId, fiscalYearId: books.fiscalYearId, code, label } })
    const address = { street: '1 Main Street', postalCode: '94105', city: 'San Francisco', country: 'US' }
    const booked = await tiersSvc.createTiers(books.companyId, { kind: 'SUPPLIER', name: 'Software Inc.', address, nonResidentWithholding: 'withhold' })
    const warned = await tiersSvc.createTiers(books.companyId, { kind: 'SUPPLIER', name: 'Consulting LLC', address })
    const purchase = { direction: 'PURCHASE' as const, typeCode: '380' as const, reverseCharge: 'FOREIGN_SERVICES' as const }
    const licence = await invoices.createInvoice(books.companyId, { ...purchase, tiersId: booked.id, number: 'SW-1', issueDate: '2026-10-20', lines: [line('Licence logicielle', 1_000_000, '6511')] })
    await posting.postInvoice(books.companyId, licence.id)
    await invoices.createInvoice(books.companyId, { ...purchase, tiersId: warned.id, number: 'CL-1', issueDate: '2026-11-10', lines: [line('Conseil', 400_000, '6226')] })
    // Out of the quarter
    await invoices.createInvoice(books.companyId, { ...purchase, tiersId: booked.id, number: 'SW-0', issueDate: '2026-09-20', lines: [line('Licence', 100_000, '6511')] })

    const employee = await prisma.employee.create({ data: { companyId: books.companyId, firstName: 'Jane', lastName: 'Doe' } })
    const contract = await prisma.employmentContract.create({ data: { companyId: books.companyId, employeeId: employee.id, startDate: day('2026-01-01'), monthlyGross: 4_000 } })
    const period = await prisma.payrollPeriod.create({ data: { companyId: books.companyId, month: day('2026-10-01'), headcount: 1, source: 'kledg', status: 'open', accidentRateBp: 100, paymentDate: day('2026-10-31') } })
    await prisma.payslip.create({
      data: { companyId: books.companyId, payrollPeriodId: period.id, employeeId: employee.id, contractId: contract.id, gross: 4_000, employeeContributions: 1_000, employerContributions: 1_500, taxable: 3_000, withholding: 151.2, netPay: 2_848.8, employerCost: 5_500, detail: { withholdingKind: 'non-resident' } },
    })
  }, 120_000)

  afterAll(async () => {
    await prisma?.$disconnect()
  })

  it('is read with the payroll rights only', async () => {
    expect((await get(route.GET, 'viewer', `/api/companies/${books.companyId}/non-resident-withholding?quarter=2026-T4`)).status).toBe(403)
  })

  it('fills pages 3 and 4 from the booked withholding and the payslip, and lists the one not booked', async () => {
    const response = await get(route.GET, 'owner', `/api/companies/${books.companyId}/non-resident-withholding?quarter=2026-T4`)
    expect(response.status).toBe(200)
    const view = (await response.json()) as Form2494View
    expect(view.form).toMatchObject({ otherIncomeCents: 250_000, salariesCents: 15_100, totalCents: 265_100, dueDate: '2027-01-15' })
    expect(view.rows.map((r) => [r.page, r.beneficiary, r.withholdingCents])).toEqual([
      [4, 'Software Inc.', 250_000],
      [3, 'Jane Doe', 15_120],
    ])
    expect(view.warnings).toEqual([expect.stringContaining('CL-1 de Consulting LLC')])
    expect(view.quarters).toContain('2026-T4')
  })

  it('exports the PDF worksheet and the CSV of the lines', async () => {
    const csv = await get(exportRoute.GET, 'owner', `/api/companies/${books.companyId}/non-resident-withholding/export?quarter=2026-T4&format=csv`)
    expect(csv.status).toBe(200)
    const text = await csv.text()
    expect(text).toContain('Software Inc.')
    expect(text).toContain('2651,00')
    const pdf = await get(exportRoute.GET, 'owner', `/api/companies/${books.companyId}/non-resident-withholding/export?quarter=2026-T4&format=pdf`)
    expect(pdf.status).toBe(200)
    expect(pdf.headers.get('content-type')).toContain('pdf')
  })
})
