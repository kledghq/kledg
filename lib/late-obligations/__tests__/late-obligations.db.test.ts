/**
 * Late obligations against PostgreSQL (session mocked, roles from member
 * rows; skipped without the server). A SAS at the réel normal of VAT, VAT
 * day 19, calendar years, on 5 October 2026 (clock faked):
 * - the CA3 of August, due on 21 September (the 19th is a Saturday), filed
 *   on 25 September in the VAT module (paid with
 *   the return, CGI art. 1692) is filed and paid late;
 * - the CA3 of July, never filed, is open: recording a mise en demeure
 *   received (PUT .../declarations/status, formalNoticeReceivedOn) moves
 *   its next step to the taxation d'office; a notice dated before the
 *   deadline or in the future is refused, and a row holding only the notice
 *   is kept;
 * - the CA3 figures come from @kledg/law: the 10 % of CGI 1728 and the
 *   interest of CGI 1727 on 30 000 000 € (above 2^31 cents);
 * - the DSN of August 2026, computed in Kledg (one payslip) and never
 *   exported, is late: the URSSAF surcharge on the contributions of the
 *   payslip (CSS R243-16) and the DSN penalty for one employee (R243-12);
 * - the déclaration d'existence is not filed (a notice, no amount), and no
 *   deadline before the foundation or the first fiscal year is listed;
 * - the CFE 2025 of a company formed in 2024, unpaid, with its avis entered
 *   on the Impôts locaux page (roll put into collection on 20 November
 *   2025): the 5 % of CGI 1731 B counted from that roll, not estimated;
 * - the Échéances view counts them; another company's records never show;
 * - readers by role (viewer 200, non-member 404, anonymous 401).
 * Fictitious data.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = await vi.hoisted(async () => {
  const { useTestDatabase } = await import('@/lib/__tests__/helpers/test-db')
  useTestDatabase('late_obligations')
  return { user: null as null | { id: string; email: string; name: string; role: string | null } }
})

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => state.user }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn(async () => {}) }))

import { prepareTestDatabase, testDatabaseAvailable } from '@/lib/__tests__/helpers/test-db'
import { seedMembership } from '@/lib/__tests__/helpers/membership'
import type { LateObligationsView } from '../load-late-obligations.service'

const available = await testDatabaseAvailable()

type Handler = (request: Request, context?: { params: Promise<Record<string, string>> }) => Promise<Response>
type Prisma = typeof import('@/lib/prisma').prisma

let prisma: Prisma
let loader: typeof import('../load-late-obligations.service')
let deadlinesSvc: typeof import('@/lib/deadlines/load-deadlines.service')
let routes: { late: Record<'GET', Handler>; status: Record<'PUT', Handler> }

const USERS = {
  owner: { id: 'u-late-owner', email: 'owner@late.test', name: 'Présidente', role: 'user' },
  viewer: { id: 'u-late-viewer', email: 'viewer@late.test', name: 'Associé', role: 'user' },
  outsider: { id: 'u-late-outsider', email: 'other@late.test', name: 'Autre', role: 'user' },
} as const
type Who = keyof typeof USERS | 'anonymous'

const NOW = new Date('2026-10-05T09:00:00Z')
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const ids = {} as Record<string, string>

function call(who: Who, handler: Handler, method: string, path: string, body?: unknown) {
  state.user = who === 'anonymous' ? null : { ...USERS[who] }
  return handler(
    new NextRequest(`http://localhost${path}`, {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    }),
    { params: Promise.resolve({ id: ids.company }) },
  )
}

const latePath = () => `/api/companies/${ids.company}/late-obligations`
const mark = (who: Who, body: Record<string, unknown>) => call(who, routes.status.PUT, 'PUT', `/api/companies/${ids.company}/declarations/status`, body)

async function view(who: Who = 'viewer'): Promise<LateObligationsView> {
  const response = await call(who, routes.late.GET, 'GET', latePath())
  expect(response.status).toBe(200)
  return (await response.json()) as LateObligationsView
}

describe.skipIf(!available)('late obligations (PostgreSQL)', () => {
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    await prepareTestDatabase('late_obligations')
    ;({ prisma } = await import('@/lib/prisma'))
    loader = await import('../load-late-obligations.service')
    deadlinesSvc = await import('@/lib/deadlines/load-deadlines.service')
    routes = {
      late: (await import('@/app/api/companies/[id]/late-obligations/route')) as unknown as typeof routes.late,
      status: (await import('@/app/api/companies/[id]/declarations/status/route')) as unknown as typeof routes.status,
    }

    const company = await prisma.company.create({
      data: {
        name: 'Atelier Retard',
        slug: 'atelier-retard',
        siren: '970000201',
        legalType: 'SAS',
        vatRegime: 'normal',
        corporateTaxRegime: 'simplified',
        foundationDate: day('2026-01-05'),
        deadlineSettings: { vatFilingDay: 19 },
      },
    })
    const other = await prisma.company.create({ data: { name: 'Bureau Zeta', slug: 'bureau-zeta', siren: '970000202' } })
    const fy2026 = await prisma.fiscalYear.create({ data: { companyId: company.id, year: 2026, startDate: day('2026-01-05'), endDate: day('2026-12-31') } })
    Object.assign(ids, { company: company.id, other: other.id, fy2026: fy2026.id })
    for (const [who, role] of [['owner', 'companyAdmin'], ['viewer', 'viewer']] as const) {
      await prisma.user.create({ data: { ...USERS[who] } })
      await seedMembership(prisma, USERS[who].id, company.id, role)
    }
    await prisma.user.create({ data: { ...USERS.outsider } })
    await seedMembership(prisma, USERS.outsider.id, other.id, 'companyAdmin')

    // The CA3 of August filed four days after its day (the 19th, a Saturday, postponed to Monday 21), with 30 000 000 € due (above 2^31 cents).
    await prisma.vatReturnFiling.create({
      data: { companyId: company.id, form: 'CA3', periodKey: '2026-08', periodStart: day('2026-08-01'), periodEnd: day('2026-08-31'), filedOn: day('2026-09-25'), amountDue: 30_000_000, creditAmount: 0 },
    })
    // Payroll of August 2026 computed in Kledg, its DSN never exported: 600 € to the URSSAF (employee and employer parts), 120 € to the retirement fund.
    const employee = await prisma.employee.create({ data: { companyId: company.id, firstName: 'Lou', lastName: 'Martin' } })
    const contract = await prisma.employmentContract.create({ data: { companyId: company.id, employeeId: employee.id, startDate: day('2026-08-01'), monthlyGross: 3_000 } })
    const period = await prisma.payrollPeriod.create({ data: { companyId: company.id, month: day('2026-08-01'), headcount: 1, source: 'kledg', status: 'open', accidentRateBp: 100 } })
    const line = (collector: string, employeeCents: number, employerCents: number) => ({ key: collector, label: collector, baseCents: 300_000, employeeRateBp: null, employerRateBp: null, employeeCents, employerCents, collector, chargeAccount: '6451', version: 'v', sources: [] })
    await prisma.payslip.create({
      data: {
        companyId: company.id,
        payrollPeriodId: period.id,
        employeeId: employee.id,
        contractId: contract.id,
        gross: 3_000,
        employeeContributions: 250,
        employerContributions: 470,
        taxable: 2_750,
        withholding: 0,
        netPay: 2_750,
        employerCost: 3_470,
        detail: { lines: [line('urssaf', 20_000, 40_000), line('retraite', 5_000, 7_000)] },
      },
    })
    // Another company's record of the same deadline never shows.
    await prisma.declarationStatus.create({ data: { companyId: other.id, deadlineId: 'tva-ca3:2026-07', formalNoticeReceivedOn: day('2026-09-02') } })
  }, 120_000)

  afterAll(async () => {
    vi.useRealTimers()
    await prisma?.$disconnect()
  })

  it('reads by role: viewers read, other companies 404, anonymous 401', async () => {
    expect((await call('outsider', routes.late.GET, 'GET', latePath())).status).toBe(404)
    expect((await call('anonymous', routes.late.GET, 'GET', latePath())).status).toBe(401)
    expect((await call('viewer', routes.late.GET, 'GET', latePath())).status).toBe(200)
  })

  it('lists the CA3 filed late from the VAT records, the CA3 never filed and the déclaration d’existence', async () => {
    const result = await view()
    expect(result.today).toBe('2026-10-05')
    expect(result.company).toEqual({ name: 'Atelier Retard', siren: '970000201', address: null })
    const byId = new Map(result.items.map((i) => [i.deadlineId, i]))

    expect(byId.get('tva-ca3:2026-08')).toMatchObject({ states: ['filed-late', 'paid-late'], filedOn: '2026-09-25', amountCents: 3_000_000_000, open: false, daysLate: 4, dueDate: '2026-09-21', regime: 'tax-return', projection: [] })

    const july = byId.get('tva-ca3:2026-07')
    expect(july).toMatchObject({ states: ['not-filed', 'not-paid'], open: true, formalNoticeReceivedOn: null, canRecordNotice: true })
    expect(july?.nextStep?.code).toBe('formal-notice')
    // Not filed, so nothing to pay is known: the lines ask for the amount.
    expect(july?.risk.lines.map((l) => [l.kind, l.law.rule, l.law.available, l.needsAmount])).toEqual([
      ['filing-surcharge', 'lateFilingSurcharge', true, true],
      ['interest', 'lateInterest', true, true],
    ])
    // The CA3 of August, filed and paid four days late with 30 000 000 € due: 10 % (CGI 1728); paid within the due month, no month of interest yet (CGI 1727, IV).
    expect(byId.get('tva-ca3:2026-08')?.risk.lines.map((l) => [l.kind, l.amountCents])).toEqual([
      ['filing-surcharge', 300_000_000],
      ['interest', 0],
    ])

    // The DSN of August, due on 15 September: the payroll gives the contributions and the employee.
    const dsn = byId.get('dsn:2026-08')
    expect(dsn).toMatchObject({ states: ['not-filed'], regime: 'social', open: true })
    expect(dsn?.risk.lines.map((l) => [l.kind, l.amountCents, l.minimum ?? false])).toEqual([
      ['social-surcharge', 3_120, false],
      ['dsn-penalty', 6_008, false],
    ])
    expect(dsn?.risk.lines[0].detail).toContain('bulletins du mois calculés dans Kledg')
    expect(dsn?.risk.lines[1].detail).toContain('1 salarié déclaré')
    expect(july?.letters.map((l) => l.kind)).toEqual(['payment-plan', 'remission'])
    expect(july?.letters[0].body).toContain('Atelier Retard\nSIREN 970000201')

    // The déclaration d'existence, whose sanction Kledg does not compute yet: a notice, no amount.
    expect(byId.get('tva-existence:2026-01-05')).toMatchObject({ states: ['not-filed'], regime: 'other', open: true })
    expect(byId.get('tva-existence:2026-01-05')?.risk.lines[0]).toMatchObject({ amountCents: null, law: { reason: 'unmapped' } })
    // Nothing before the company was founded (5 January 2026) and its first fiscal year in Kledg.
    expect(result.items.filter((i) => i.dueDate < '2026-01-05')).toEqual([])
    // The open ones come first.
    expect(result.items.findIndex((i) => !i.open)).toBeGreaterThan(result.items.findLastIndex((i) => i.open))
    expect(result.summary.open).toBe(result.items.filter((i) => i.open).length)
    expect(result.summary.notComputed).toEqual([])
  })

  it('records a mise en demeure received, which moves the next step to the taxation d’office', async () => {
    expect((await mark('viewer', { deadlineId: 'tva-ca3:2026-07', formalNoticeReceivedOn: '2026-09-15' })).status).toBe(403)
    const early = await mark('owner', { deadlineId: 'tva-ca3:2026-07', formalNoticeReceivedOn: '2026-08-10' })
    expect(early.status).toBe(400)
    expect((await early.json()).error).toContain('après la date limite')
    expect((await mark('owner', { deadlineId: 'tva-ca3:2026-07', formalNoticeReceivedOn: '2026-10-20' })).status).toBe(400)

    expect((await mark('owner', { deadlineId: 'tva-ca3:2026-07', formalNoticeReceivedOn: '2026-09-15' })).status).toBe(200)
    // A row holding only the notice says something (declaration_statuses_content_check).
    const row = await prisma.declarationStatus.findUnique({ where: { companyId_deadlineId: { companyId: ids.company, deadlineId: 'tva-ca3:2026-07' } } })
    expect(row).toMatchObject({ filedOn: null, paidOn: null, formalNoticeReceivedOn: day('2026-09-15') })

    const july = (await view()).items.find((i) => i.deadlineId === 'tva-ca3:2026-07')
    expect(july?.formalNoticeReceivedOn).toBe('2026-09-15')
    expect(july?.steps[0]).toMatchObject({ code: 'formal-notice', done: true, date: '2026-09-15' })
    expect(july?.nextStep?.code).toBe('official-assessment')

    // Clearing the notice leaves nothing recorded: the row is deleted.
    expect((await mark('owner', { deadlineId: 'tva-ca3:2026-07', formalNoticeReceivedOn: null })).status).toBe(200)
    expect(await prisma.declarationStatus.count({ where: { companyId: ids.company, deadlineId: 'tva-ca3:2026-07' } })).toBe(0)
  })

  it('an exported DSN is not a filed one: late until its filing is recorded, then filed late', async () => {
    const august = { companyId: ids.company, month: day('2026-08-01') }
    await prisma.payrollPeriod.updateMany({ where: august, data: { dsnExportedAt: new Date('2026-09-10T08:00:00Z') } })
    // Exported on 10 September, before its due day (15 September), but never filed: still late, still open.
    const exported = (await view()).items.find((i) => i.deadlineId === 'dsn:2026-08')
    expect(exported).toMatchObject({ states: ['not-filed'], open: true, dueDate: '2026-09-15' })
    expect(exported?.risk.lines.map((l) => l.kind)).toEqual(['social-surcharge', 'dsn-penalty'])

    // The filing recorded on 18 September (three days late) settles it: filed late, closed.
    expect((await mark('owner', { deadlineId: 'dsn:2026-08', filedOn: '2026-09-18' })).status).toBe(200)
    const filed = (await view()).items.find((i) => i.deadlineId === 'dsn:2026-08')
    expect(filed).toMatchObject({ states: ['filed-late'], open: false, filedOn: '2026-09-18', daysLate: 3 })

    // A filing recorded on time leaves nothing late.
    expect((await mark('owner', { deadlineId: 'dsn:2026-08', filedOn: '2026-09-14' })).status).toBe(200)
    expect((await view()).items.find((i) => i.deadlineId === 'dsn:2026-08')).toBeUndefined()

    expect((await mark('owner', { deadlineId: 'dsn:2026-08', filedOn: null })).status).toBe(200)
    await prisma.payrollPeriod.updateMany({ where: august, data: { dsnExportedAt: null } })
  })

  it('counts the CFE late payment from the roll date of the avis entered (CGI 1731 B)', async () => {
    const older = await prisma.company.create({ data: { name: 'Forge Ancienne', slug: 'forge-ancienne', siren: '970000203', legalType: 'SAS', foundationDate: day('2024-03-01') } })
    await prisma.fiscalYear.create({ data: { companyId: older.id, year: 2025, startDate: day('2025-01-01'), endDate: day('2025-12-31') } })
    await prisma.localTaxYear.create({ data: { companyId: older.id, year: 2025, cfeTotal: 1_200, cfeNoticeOn: day('2025-11-20') } })
    const view = await loader.loadLateObligations(older.id, NOW)
    const cfe = view.items.find((i) => i.deadlineId === 'cfe:2025')
    expect(cfe?.states).toContain('not-paid')
    expect(cfe?.risk.lines.find((l) => l.kind === 'payment-surcharge')).toMatchObject({
      amountCents: 6_000,
      detail: 'Sans majoration jusqu’au 04/01/2026, d’après la mise en recouvrement du rôle le 20/11/2025.',
      law: { available: true, rule: 'latePaymentSurcharge' },
    })
    expect(view.summary.notComputed.some((n) => n.rule === 'latePaymentSurcharge' || n.rule === 'claimDeadline')).toBe(false)
  })

  it('reckons the fine of a late IFU on the dividends paid in the year, read in Kledg (CGI 1736, I; GAPS 264)', async () => {
    const payer = await prisma.company.create({ data: { name: 'Studio Dividende', slug: 'studio-dividende', siren: '970000204', legalType: 'SASU', corporateTaxRegime: 'simplified', foundationDate: day('2024-01-01') } })
    const fy2024 = await prisma.fiscalYear.create({ data: { companyId: payer.id, year: 2024, startDate: day('2024-01-01'), endDate: day('2024-12-31'), isClosed: true } })
    await prisma.fiscalYear.create({ data: { companyId: payer.id, year: 2025, startDate: day('2025-01-01'), endDate: day('2025-12-31') } })
    const beneficiary = { id: 'claire', shareholderId: null, name: 'Claire Durand', kind: 'natural', resident: true, withholdingExempt: false, referenceIncomeCents: null, jointTaxation: false, exemptionRequestedOn: null, nonCooperativeState: false, rateOverrideBp: null, treatyFormsHeld: false, grossCents: 1_000_000 }
    const distribution = await prisma.dividendDistribution.create({ data: { companyId: payer.id, fiscalYearId: fy2024.id, decidedOn: day('2025-05-20'), beneficiaries: [beneficiary], totalAmount: 10_000 } })
    // 10 000 € paid on 15 June 2025, PFU withheld: the IFU of 2025 was due on 15 February 2026 and is not filed.
    await prisma.dividendPayment.create({
      data: { companyId: payer.id, distributionId: distribution.id, beneficiaryId: 'claire', paidOn: day('2025-06-15'), regime: 'pfnl', incomeTaxRateBp: 1_280, gross: 10_000, incomeTax: 1_280, csg: 920, crds: 50, solidarity: 0, net: 7_750, reference: 'DIV-2025-1' },
    })
    const view = await loader.loadLateObligations(payer.id, NOW)
    const ifu = view.items.find((i) => i.deadlineId === 'dividendes-ifu:2025')
    expect(ifu?.states).toEqual(['not-filed'])
    expect(ifu?.amountCents).toBe(1_000_000)
    const fine = ifu?.risk.lines.find((l) => l.kind === 'fine')
    expect(fine?.needsAmount).toBe(false)
    expect(fine?.amountCents).toBeGreaterThan(0)
    expect(fine?.detail).toContain('Sommes lues dans Kledg\u00a0: dividendes versés dans l’année, page Dividendes versés.')
  })

  it('counts the same late deadlines on the Échéances view, and the loader matches the route', async () => {
    const direct = await loader.loadLateObligations(ids.company, NOW)
    const calendar = await deadlinesSvc.loadDeadlinesView(ids.company, { fiscalYearId: ids.fy2026 }, NOW)
    expect(calendar.late).toEqual({ count: direct.summary.count, open: direct.summary.open })
    expect(direct.summary.count).toBeGreaterThanOrEqual(3)
  })
})
