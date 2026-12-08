/**
 * MCP read tools of analytic accounting (#197): list_analytic_axes,
 * get_entry_analytics and get_analytic_report. The company guard with the
 * permission of the web UI, amounts in euros, shares in percent of the
 * line, the account detail of the report on request. The services are
 * mocked (they have their own database tests, lib/analytics/__tests__);
 * the report they return is computed by the real pure module.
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
vi.mock('@/lib/analytics/manage-analytics.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/manage-analytics.service')>()),
  listAnalyticAxes: vi.fn(),
}))
vi.mock('@/lib/analytics/set-entry-analytics.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/set-entry-analytics.service')>()),
  getEntryAnalytics: vi.fn(),
}))
vi.mock('@/lib/analytics/lines-to-tag.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/lines-to-tag.service')>()),
  listLinesToTag: vi.fn(),
}))
vi.mock('@/lib/analytics/get-analytic-report.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/get-analytic-report.service')>()),
  getAnalyticReport: vi.fn(),
}))

import { registerKledgTools } from '@/lib/mcp/tools'
import { listAnalyticAxes } from '@/lib/analytics/manage-analytics.service'
import { getEntryAnalytics } from '@/lib/analytics/set-entry-analytics.service'
import { getAnalyticReport } from '@/lib/analytics/get-analytic-report.service'
import { listLinesToTag } from '@/lib/analytics/lines-to-tag.service'
import { buildAnalyticResult } from '@/lib/analytics/report'
import { NotFoundError } from '@/lib/accounting/errors'
import type { ToolResult } from '@/lib/mcp/tool-result'

type Handler = (args: Record<string, unknown>) => Promise<ToolResult>

function tool(name: string) {
  const handlers = new Map<string, Handler>()
  registerKledgTools(
    { registerTool: (toolName: string, _config: unknown, handler: Handler) => handlers.set(toolName, handler) } as never,
    { user: { id: 'u1', email: 'a@b.c', name: 'Camille', role: 'user' }, canWrite: false, canAdmin: false, caller: { kind: 'apiKey', apiKeyId: 'k1' }, executionMode: 'validation' },
  )
  return handlers.get(name)!
}

const parse = (result: ToolResult) => JSON.parse(result.content[0].text)

const axes = [{ id: 'ax1', name: 'Projet', archived: false, tags: [{ id: 't1', name: 'Nord', archived: false, lineCount: 1 }] }]

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(listAnalyticAxes).mockResolvedValue(axes as never)
})

describe('list_analytic_axes', () => {
  it('checks entries:read and lists the axes with archived ones on request', async () => {
    const data = parse(await tool('list_analytic_axes')({ companyId: 'c1', includeArchived: true }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['read'] })
    expect(listAnalyticAxes).toHaveBeenCalledWith('c1', { includeArchived: true })
    expect(data.axes).toEqual(axes)
  })

  it('answers without data for a company outside the grant', async () => {
    guard.require.mockRejectedValueOnce(new NotFoundError('Société introuvable'))
    expect((await tool('list_analytic_axes')({ companyId: 'x', includeArchived: false })).isError).toBe(true)
    expect(listAnalyticAxes).not.toHaveBeenCalled()
  })
})

describe('get_entry_analytics', () => {
  it('gives each line its tags in euros and percent', async () => {
    vi.mocked(getEntryAnalytics).mockResolvedValue({
      entryId: 'e1',
      entryNumber: 'OD-1',
      status: 'validated',
      editable: true,
      axes,
      lines: [
        { id: 'l1', accountCode: '706000', accountLabel: 'Prestations', description: 'Vente', amountCents: -10_000, eligible: true, allocations: [{ axisId: 'ax1', tagId: 't1', tagName: 'Nord', amountCents: -2_500 }] },
        { id: 'l2', accountCode: '512000', accountLabel: 'Banque', description: null, amountCents: 10_000, eligible: false, allocations: [] },
      ],
      history: [],
    } as never)
    const data = parse(await tool('get_entry_analytics')({ companyId: 'c1', entryId: 'e1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['read'] })
    expect(getEntryAnalytics).toHaveBeenCalledWith('c1', 'e1')
    expect(data.lines[0]).toEqual({
      lineId: 'l1',
      account: '706000',
      accountLabel: 'Prestations',
      label: 'Vente',
      amount: -100,
      taggable: true,
      tags: [{ axisId: 'ax1', axis: 'Projet', tagId: 't1', tag: 'Nord', amount: -25, percent: 25 }],
    })
    expect(data.lines[1].taggable).toBe(false)
  })
})

describe('get_analytic_report', () => {
  const report = {
    axis: { id: 'ax1', name: 'Projet', archived: false },
    fiscalYear: { id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false },
    period: { startDate: '2026-01-01', endDate: '2026-12-31' },
    view: 'total' as const,
    ...buildAnalyticResult({
      accounts: [
        { accountId: 'a7', code: '706000', label: 'Prestations', totalCents: -100_000 },
        { accountId: 'a6', code: '606400', label: 'Fournitures', totalCents: 20_000 },
      ],
      allocations: [{ tagId: 't1', accountId: 'a7', cents: -100_000 }],
      tags: [{ id: 't1', name: 'Nord', archived: false }],
      unallocatedLabel: 'Sans étiquette (Projet)',
    }),
  }

  it('checks reports:read and answers the rows in euros, the detail on request', async () => {
    vi.mocked(getAnalyticReport).mockResolvedValue(report)
    const data = parse(await tool('get_analytic_report')({ companyId: 'c1', axisId: 'ax1', startDate: '2026-01-01', detail: true }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(vi.mocked(getAnalyticReport).mock.calls[0][1]).toMatchObject({ axisId: 'ax1', startDate: new Date('2026-01-01T00:00:00Z') })
    expect(data.rows).toEqual([
      { tagId: 't1', tag: 'Nord', archived: false, produits: 1000, charges: 0, resultat: 1000, accounts: [{ account: '706000', label: 'Prestations', side: 'produits', amount: 1000 }] },
      { tagId: null, tag: 'Sans étiquette (Projet)', archived: false, produits: 0, charges: 200, resultat: -200, accounts: [{ account: '606400', label: 'Fournitures', side: 'charges', amount: 200 }] },
    ])
    expect(data.totals).toEqual({ produits: 1000, charges: 200, resultat: 800 })

    const brief = parse(await tool('get_analytic_report')({ companyId: 'c1', axisId: 'ax1', detail: false }))
    expect(brief.rows[0].accounts).toBeUndefined()
  })

  it('passes the view and the second axis, and answers the month, N-1 and cross figures in euros', async () => {
    vi.mocked(getAnalyticReport).mockResolvedValue({
      ...report,
      view: 'compare',
      monthly: { months: ['2026-01'], rows: [{ tagId: 't1', name: 'Nord', archived: false, monthsCents: [100_000], resultatCents: 100_000 }], totals: { monthsCents: [100_000], resultatCents: 100_000 } },
      comparison: {
        previousFiscalYear: { id: 'fy25', year: 2025, startDate: '2025-01-01', endDate: '2025-12-31', isClosed: true },
        previousPeriod: { startDate: '2025-01-01', endDate: '2025-12-31' },
        rows: [{ tagId: 't1', name: 'Nord', archived: false, current: { produitsCents: 100_000, chargesCents: 0, resultatCents: 100_000 }, previous: { produitsCents: 0, chargesCents: 5_000, resultatCents: -5_000 }, variationCents: 105_000 }],
        totals: { current: { produitsCents: 100_000, chargesCents: 0, resultatCents: 100_000 }, previous: { produitsCents: 0, chargesCents: 5_000, resultatCents: -5_000 }, variationCents: 105_000 },
      },
      cross: {
        axis: { id: 'ax2', name: 'Site', archived: false },
        columns: [{ tagId: null, name: 'Sans étiquette (Site)', archived: false }],
        rows: [{ tagId: 't1', name: 'Nord', archived: false, cellsCents: [100_000], resultatCents: 100_000 }],
        totals: { cellsCents: [100_000], resultatCents: 100_000 },
      },
    })
    const data = parse(await tool('get_analytic_report')({ companyId: 'c1', axisId: 'ax1', view: 'compare', crossAxisId: 'ax2' }))
    expect(vi.mocked(getAnalyticReport).mock.calls[0][1]).toMatchObject({ axisId: 'ax1', view: 'compare', crossAxisId: 'ax2' })
    expect(data.monthly).toEqual({ months: ['2026-01'], rows: [{ tagId: 't1', tag: 'Nord', archived: false, resultatByMonth: [1000], resultat: 1000 }], totals: { resultatByMonth: [1000], resultat: 1000 } })
    expect(data.comparison.rows[0]).toEqual({ tagId: 't1', tag: 'Nord', archived: false, current: { produits: 1000, charges: 0, resultat: 1000 }, previous: { produits: 0, charges: 50, resultat: -50 }, variation: 1050 })
    expect(data.comparison.totals.variation).toBe(1050)
    expect(data.cross.rows).toEqual([{ tagId: 't1', tag: 'Nord', archived: false, resultatByColumn: [1000], resultat: 1000 }])
    expect(data.cross.columns).toEqual([{ tagId: null, tag: 'Sans étiquette (Site)', archived: false }])
  })

  it('refuses an unknown view', async () => {
    const result = await tool('get_analytic_report')({ companyId: 'c1', axisId: 'ax1', view: 'weekly' })
    expect(result.isError).toBe(true)
  })
})

describe('list_lines_to_tag', () => {
  it('lists the lines to tag in euros, with the right to read entries', async () => {
    vi.mocked(listLinesToTag).mockResolvedValue({
      axis: { id: 'ax1', name: 'Projet', archived: false },
      fiscalYear: { id: 'fy1', year: 2026, isClosed: false },
      lines: [
        { lineId: 'l1', entryId: 'e1', entryNumber: 'OD-1', date: '2026-03-02', status: 'validated', journalCode: 'OD', accountCode: '6064', accountLabel: 'Fournitures', label: 'Papier', thirdParty: null, amountCents: 12_345, tags: [] },
      ],
      total: 51,
      totalCents: 99_999,
      page: 1,
      pageSize: 50,
    })
    const data = parse(await tool('list_lines_to_tag')({ companyId: 'c1', axisId: 'ax1', account: '60', show: 'untagged', page: 1 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['read'] })
    expect(vi.mocked(listLinesToTag).mock.calls[0]).toEqual(['c1', expect.objectContaining({ axisId: 'ax1', account: '60', show: 'untagged', page: 1 })])
    expect(data).toMatchObject({ total: 51, totalAmount: 999.99, pages: 2, lines: [{ lineId: 'l1', amount: 123.45, tags: [] }] })
  })
})
