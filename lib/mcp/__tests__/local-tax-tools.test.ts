/**
 * MCP tools of the local taxes and of the declarations tracker
 * (lib/mcp/local-tax-tools.ts, lib/mcp/full-control/filings.ts):
 * get_local_taxes and list_declarations_status read with reports:read at
 * every level, amounts in euros; mark_declaration exists only with
 * kledg:write, checks entries:create, waits for the user's approval in
 * Kledg on a draft-level connection (dry run with the deadline's status,
 * nothing recorded), and with full control in automatic mode sends the
 * amount in cents to the service and is audited. Services are mocked (the
 * PostgreSQL tests of lib/declarations and lib/local-taxes run them, and
 * lib/__tests__/security/mcp-approvals.db.test.ts the approval). Kledg never
 * files nor pays.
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
vi.mock('@/lib/local-taxes/load-local-taxes.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/local-taxes/load-local-taxes.service')>()),
  loadLocalTaxes: vi.fn(),
}))
vi.mock('@/lib/deadlines/load-deadlines.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/deadlines/load-deadlines.service')>()),
  loadDeadlinesView: vi.fn(),
}))
vi.mock('@/lib/declarations/mark-declaration.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/declarations/mark-declaration.service')>()),
  markDeclaration: vi.fn(),
  clearDeclaration: vi.fn(),
  getTrackedDeadline: vi.fn(),
}))
vi.mock('@/lib/mcp/full-control/pending-actions', () => ({
  createPendingAction: vi.fn(async () => ({ id: 'act_1', approvalUrl: 'http://localhost:3000/ai-actions?action=act_1', expiresAt: new Date('2026-10-05T10:30:00.000Z') })),
  claimApprovedAction: vi.fn(),
  finishAction: vi.fn(),
  releaseAction: vi.fn(),
}))

import { registerKledgTools } from '@/lib/mcp/tools'
import { loadLocalTaxes, type LocalTaxesView } from '@/lib/local-taxes/load-local-taxes.service'
import { loadDeadlinesView, type DeadlinesView } from '@/lib/deadlines/load-deadlines.service'
import { clearDeclaration, getTrackedDeadline, markDeclaration } from '@/lib/declarations/mark-declaration.service'
import { createPendingAction } from '@/lib/mcp/full-control/pending-actions'
import { deriveStatus, type TrackedDeadline } from '@/lib/declarations/status'
import type { Deadline } from '@/lib/deadlines/types'
import { writeAuditLog } from '@/lib/audit'
import type { ToolResult } from '@/lib/mcp/tool-result'

type Handler = (args: Record<string, unknown>) => Promise<ToolResult>

function tools(canWrite: boolean, fullControl = false) {
  const handlers = new Map<string, Handler>()
  registerKledgTools(
    { registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler) } as never,
    {
      user: { id: 'u1', email: 'a@b.c', name: 'Camille', role: 'user' },
      canWrite,
      canAdmin: fullControl,
      caller: { kind: 'apiKey', apiKeyId: 'k1' },
      executionMode: fullControl ? 'automatic' : 'validation',
    },
  )
  return handlers
}

const parse = (result: ToolResult) => {
  expect(result.isError, result.content[0].text).toBeFalsy()
  return JSON.parse(result.content[0].text)
}

const TODAY = '2026-10-05'
const tracked = (d: Partial<Deadline>, paidOn: string | null = null): TrackedDeadline => {
  const deadline: Deadline = { id: 'cfe:2026', date: '2026-12-15', legalDate: '2026-12-15', label: 'Paiement de la CFE 2026', form: 'CFE', category: 'cfe', ruleId: 'cfe', estimated: false, projected: false, ...d }
  const record = paidOn
    ? { filedOn: null, paidOn, amountCents: 175_000, notDue: false, attachmentId: null, attachmentName: null, attachmentReference: 'Télépaiement 4321', note: null, updatedAt: null }
    : null
  return { ...deadline, status: deriveStatus(deadline, null, record, TODAY) }
}

const ACOMPTE = tracked({ id: 'cfe-acompte:2026', ruleId: 'cfe-acompte', date: '2026-06-15', label: 'Acompte de CFE 2026' }, '2026-06-12')
const CFE = tracked({})
const LATE = tracked({ id: 'is-solde:2025-12-31', ruleId: 'is-solde', category: 'is', date: '2026-05-15', label: 'Solde de l’IS', form: '2572' })

const VIEW = {
  today: TODAY,
  year: 2026,
  years: [2027, 2026, 2025],
  foundationYear: 2020,
  settings: { cfeAcompte: false, cfeChanges: false, cvae: true, cvaeDue: true, cvaeAcomptes: false },
  cfe: {
    situation: 'normal',
    avis: { totalCents: 400_000, acompteCents: null, baseCents: 1_000_000, noticeOn: '2026-09-20', note: null },
    previous: { year: 2025, totalCents: 350_000 },
    schedule: { acompteCents: 175_000, acompteFrom: 'previous-year', balanceCents: 225_000 },
    expected: { year: 2026, cents: 400_000, source: 'avis', account: { code: '63511', label: 'Contribution économique territoriale' }, months: [{ month: '2026-06', cents: 175_000 }, { month: '2026-12', cents: 225_000 }] },
    minimum: { referenceYear: 2024, turnoverCents: null, turnoverTwelveMonthsCents: null, exempt: null, band: null, baseFloorCents: null, baseCeilingCents: null, cotisationCents: 390_000 },
    drafts: { acompte: { reference: 'CFE-2026-AC', status: 'none', entryId: null, entryNumber: null }, solde: { reference: 'CFE-2026-SOLDE', status: 'none', entryId: null, entryNumber: null } },
    establishments: [{ commune: '69002 lyon', label: '69002 Lyon', minimumBaseOnly: false, premises: [{ id: 'p1', label: 'Bureau de Lyon', occupancy: 'lease', occupancyLabel: 'Bail', surfaceM2: 80, localId: '6912345678', startOn: '2020-01-01', endOn: null }] }],
    premisesRecorded: true,
    check: { basis: 'rental-value', baseRange: { floorCents: 25_000, ceilingCents: 250_900 }, previousRatePercent: null, amountRange: null, ratePercent: 40, checks: [{ level: 'info', message: 'Base au-delà du plafond : valeur locative.' }] },
    declarations: [{ form: 'M', year: 2025, kind: 'premises-taken', key: '2025', dueOn: '2026-05-05', premisesId: 'p2', establishment: '69002 Lyon', reason: 'Local ajouté.' }],
    payment: { instalment: { legalDate: '2026-06-15', dueOn: '2026-06-15' }, balance: { legalDate: '2026-12-15', dueOn: '2026-12-15', payableFrom: '2026-12-01' }, sources: [] },
  },
  cvae: {
    year: 2026,
    status: 'in-force',
    maxRate: '0,28 %',
    period: { fiscalYears: [], months: 12, days: 365, estimate: true },
    books: { turnoverCents: 270_000_000, sigValueAddedCents: 120_000_000, subsidiesCents: 0, otherProductsCents: 0, chargeTransfersCents: 0, otherChargesCents: 0, valueAddedCents: 120_000_000 },
    adjustments: [{ id: 'cb', label: 'Loyers de crédit-bail', amountCents: 30_000_000 }],
    adjustmentsCents: 30_000_000,
    boxes: { additionalTaxExempt: false, noValueAddedCap: false, exemptionsCents: 5_000, reductionCents: null, acompteExemptionsCents: null, acompteReductionCents: null },
    turnoverAnnualCents: 270_000_000,
    annualizedByDays: false,
    computation: {
      year: 2026,
      status: 'in-force',
      declarationRequired: true,
      taxable: true,
      valueAdded: { beforeCapCents: 150_000_000, capCents: 216_000_000, capped: false, cents: 150_000_000 },
      ratePercent: 0.08,
      rateLabel: '0,08 %',
      grossCents: 120_000,
      degrevementCents: 0,
      exemptionsCents: 0,
      reductionCents: 0,
      cvaeCents: 120_000,
      franchise: false,
      minimumApplied: false,
      additionalTaxExempt: false,
      complementaryCents: 0,
      additionalTaxCents: 11_100,
      additionalTaxRateLabel: '9,23 %',
      totalWithAdditionalTaxCents: 131_100,
      totalCents: 120_000,
      settlement: {
        cvae: { dueCents: 120_000, paidCents: 0, balanceCents: 120_000, excessCents: 0 },
        additionalTax: { dueCents: 11_100, paidCents: 0, balanceCents: 11_100, excessCents: 0 },
        complementary: { dueCents: 0, paidCents: 0, balanceCents: 0, excessCents: 0 },
        instalmentsPaidCents: 0,
        totalBalanceCents: 131_100,
        totalExcessCents: 0,
        toPayCents: 131_100,
        refundCents: 0,
        fromForm: false,
      },
    },
    previous: { year: 2025, cvaeCents: 0 },
    acomptes: { due: false, eachCents: null, additionalTaxCents: null, totalCents: null, dispensed: false, dispenseNotChecked: false, complementaryCents: null, complementaryDueOn: null, form1329Ac: null, second: null },
    instalmentReferences: { june: 2025, september: 2025, currentDeclarationDueOn: null },
    hints: [],
    obligation: { declaration: 'required', cvaeDue: true, text: 'Déclaration 1330-CVAE due.' },
  },
  plafonnement: { rate: 1531, ceilingCents: 2_296_500, excessCents: 0, minimumCfeCents: 390_000 },
  deadlines: [ACOMPTE, CFE],
  sources: [{ label: 'CGI, art. 1586 quater', url: 'https://www.legifrance.gouv.fr/' }],
} as unknown as LocalTaxesView

const CALENDAR = {
  today: TODAY,
  fiscalYear: { id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false },
  deadlines: [LATE, ACOMPTE, CFE],
  rules: [],
  settings: {},
  missingRegimes: false,
} as unknown as DeadlinesView

beforeEach(() => vi.clearAllMocks())

describe('get_local_taxes', () => {
  it('reads the CFE and the CVAE of a year in euros, with reports:read, at every access level', async () => {
    vi.mocked(loadLocalTaxes).mockResolvedValue(VIEW)
    const data = parse(await tools(false).get('get_local_taxes')!({ companyId: 'c1', year: 2026 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(loadLocalTaxes).toHaveBeenCalledWith('c1', { year: 2026 })
    expect(data.cfe).toMatchObject({ acompte: 1_750, balance: 2_250, acompteFrom: 'previous-year', expectedCharge: { amount: 4_000, account: '63511', months: [{ month: '2026-06', amount: 1_750 }, { month: '2026-12', amount: 2_250 }] } })
    expect(data.cvae).toMatchObject({ status: 'in-force', maxRate: '0,28 %', rate: '0,08 %', cvae: 1_200, valueAdded: { retained: 1_500_000, adjustments: [{ label: 'Loyers de crédit-bail', amount: 300_000 }] } })
    expect(data.cvae.summary).toMatch(/0,08 %/)
    // Taxe additionnelle of CGI art. 1600, III: 1 200 x 9,23 % = 110,76 €, 111 €
    expect(data.cvae).toMatchObject({ additionalTax: 111, additionalTaxRate: '9,23 %', totalWithAdditionalTax: 1_311, acomptes: { due: false, each: null, additionalTax: null, total: null, dispensed: false, dispenseNotChecked: false, complementaryInstalment: null, second: null, references: { june: 2025, september: 2025 } } })
    // The liquidation: nothing paid, the whole 1329-DEF to pay (line 27)
    expect(data.cvae.settlement).toMatchObject({ instalmentsPaid: 0, toPay: 1_311, refund: 0, fromForm: false })
    // What the user entered: the boxes of the forms and the cotisation minimum of the commune, floor of the plafonnement
    expect(data.cvae).toMatchObject({ minimumApplied: false, boxes: { additionalTaxExempt: false, noValueAddedCap: false, exemptions: 50, reduction: null, acompteExemptions: null, acompteReduction: null } })
    expect(data.cfe.cotisationMinimum.cotisation).toBe(3_900)
    expect(data.plafonnement).toMatchObject({ rate: '1,531 %', ceiling: 22_965, possibleRelief: 0, minimumCfe: 3_900, floorIgnored: false })
    expect(data.deadlines[0]).toMatchObject({ deadlineId: 'cfe-acompte:2026', status: 'paid', paidOn: '2026-06-12', amount: 1_750, attachmentReference: 'Télépaiement 4321' })
    expect(data.reviewUrl).toMatch(/impots-locaux\?annee=2026$/)
    // The base of the avis checked against the band, the establishments from the premises, the 1447-M, the payment days, the 1330
    expect(data.cfe.avis).toMatchObject({ total: 4_000, base: 10_000 })
    expect(data.cfe.establishments).toEqual([{ commune: '69002 Lyon', minimumBaseOnly: false, premises: [expect.objectContaining({ id: 'p1', occupancy: 'lease', surfaceM2: 80, localId: '6912345678' })] }])
    expect(data.cfe.expectation).toMatchObject({ basis: 'rental-value', baseRange: { floor: 250, ceiling: 2_509 }, ratePercent: 40, checks: [{ level: 'info' }] })
    expect(data.cfe.declarations).toEqual([{ form: '1447-M-SD', year: 2025, kind: 'premises-taken', dueOn: '2026-05-05', establishment: '69002 Lyon', reason: 'Local ajouté.' }])
    expect(data.cfe.payment.balance).toEqual({ legalDate: '2026-12-15', dueOn: '2026-12-15', payableFrom: '2026-12-01' })
    expect(data.cvae.obligation).toMatchObject({ declaration: 'required', cvaeDue: true })
  })

  it('refuses a company outside the connection’s grant', async () => {
    guard.require.mockRejectedValueOnce(Object.assign(new Error('Société introuvable'), { name: 'NotFoundError' }))
    const result = await tools(false).get('get_local_taxes')!({ companyId: 'other' })
    expect(result.isError).toBe(true)
    expect(loadLocalTaxes).not.toHaveBeenCalled()
  })
})

describe('list_declarations_status', () => {
  it('lists the deadlines with their status, filtered, with the counts', async () => {
    vi.mocked(loadDeadlinesView).mockResolvedValue(CALENDAR)
    const all = parse(await tools(false).get('list_declarations_status')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(all.counts).toEqual({ todo: 1, filed: 0, paid: 1, overdue: 1, 'not-due': 0 })
    expect(all.deadlines.map((d: { deadlineId: string }) => d.deadlineId)).toEqual(['is-solde:2025-12-31', 'cfe-acompte:2026', 'cfe:2026'])
    const late = parse(await tools(false).get('list_declarations_status')!({ companyId: 'c1', status: 'overdue' }))
    expect(late.deadlines).toEqual([expect.objectContaining({ deadlineId: 'is-solde:2025-12-31', statusLabel: 'En retard', kind: 'pay', settled: false })])
    const open = parse(await tools(false).get('list_declarations_status')!({ companyId: 'c1', category: 'cfe', unsettledOnly: true }))
    expect(open.deadlines.map((d: { deadlineId: string }) => d.deadlineId)).toEqual(['cfe:2026'])
  })
})

describe('mark_declaration', () => {
  it('exists only with kledg:write', () => {
    expect(tools(false).has('mark_declaration')).toBe(false)
    expect(tools(true).has('mark_declaration')).toBe(true)
  })

  it('waits for the approval in Kledg on a draft-level connection: a dry run with the deadline, nothing recorded', async () => {
    vi.mocked(getTrackedDeadline).mockResolvedValue(CFE)
    const data = parse(await tools(true).get('mark_declaration')!({ companyId: 'c1', deadlineId: 'cfe:2026', paidOn: '2026-06-12', amount: 1750 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(data).toMatchObject({ dryRun: true, actionId: 'act_1', preview: { deadline: { deadlineId: 'cfe:2026', status: 'todo' }, change: { paidOn: '2026-06-12', amount: 1750 } } })
    expect(createPendingAction).toHaveBeenCalled()
    expect(markDeclaration).not.toHaveBeenCalled()
  })

  it('with full control in automatic mode, records a payment, the amount in cents, and audits the call', async () => {
    vi.mocked(markDeclaration).mockResolvedValue(ACOMPTE)
    const data = parse(await tools(true, true).get('mark_declaration')!({ companyId: 'c1', deadlineId: 'cfe-acompte:2026', paidOn: '2026-06-12', amount: 1750, attachmentReference: ' Télépaiement 4321 ' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(markDeclaration).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({ deadlineId: 'cfe-acompte:2026', paidOn: '2026-06-12', amountCents: 175_000, attachmentReference: 'Télépaiement 4321' }),
      { userId: 'u1', source: 'mcp' },
    )
    expect(data.executed).toBe(true)
    expect(data.result).toMatchObject({ changes: { deadlineId: 'cfe-acompte:2026', status: 'paid' }, deadline: { status: 'paid' } })
    expect(data.result.message).toMatch(/Payée/)
    expect(writeAuditLog).toHaveBeenCalledWith('info', expect.stringContaining('mark_declaration'), expect.objectContaining({ action: 'MCP_FULL_CONTROL', companyId: 'c1' }))
  })

  it('records how the tax was paid, and lists the duty of télérèglement with the surcharge of CGI 1738', async () => {
    const byCheque = { ...ACOMPTE, status: { ...ACOMPTE.status, record: { ...ACOMPTE.status.record!, paymentMethod: 'other' as const } } }
    vi.mocked(markDeclaration).mockResolvedValue(byCheque)
    const data = parse(await tools(true, true).get('mark_declaration')!({ companyId: 'c1', deadlineId: 'cfe-acompte:2026', paymentMethod: 'other' }))
    expect(markDeclaration).toHaveBeenCalledWith('c1', expect.objectContaining({ deadlineId: 'cfe-acompte:2026', paymentMethod: 'other' }), { userId: 'u1', source: 'mcp' })
    expect(data.result.deadline).toMatchObject({ paymentMethod: 'other', electronicMeans: { onlinePayment: true, surcharge: 60 } })
    expect(data.result.deadline.electronicMeans.message).toContain('télérèglement')
    const refused = await tools(true, true).get('mark_declaration')!({ companyId: 'c1', deadlineId: 'cfe-acompte:2026', paymentMethod: 'cash' })
    expect(refused.isError).toBe(true)
  })

  it('clears a record, and asks for something to record', async () => {
    vi.mocked(clearDeclaration).mockResolvedValue(CFE)
    const cleared = parse(await tools(true, true).get('mark_declaration')!({ companyId: 'c1', deadlineId: 'cfe:2026', clear: true }))
    expect(clearDeclaration).toHaveBeenCalledWith('c1', 'cfe:2026', { source: 'mcp' })
    expect(cleared.result.changes).toMatchObject({ cleared: true, status: 'todo' })
    const empty = await tools(true, true).get('mark_declaration')!({ companyId: 'c1', deadlineId: 'cfe:2026' })
    expect(empty.isError).toBe(true)
    expect(markDeclaration).not.toHaveBeenCalled()
  })
})
