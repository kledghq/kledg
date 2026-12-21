/**
 * MCP tool of the liasse fiscale (lib/mcp/liasse-tools.ts): get_liasse_fiscale
 * reads with reports:read, returns every table of the regime with where it
 * is prepared, and the tables prepared here box by box, amounts in euros,
 * boxes to fill by hand flagged with their reason. The service is mocked
 * (liasse-routes.db.test.ts covers it on PostgreSQL); the view is built by
 * the real pure modules.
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
vi.mock('@/lib/liasse/get-liasse.service', () => ({ getLiasse: vi.fn() }))
vi.mock('@/lib/liasse/liasse-answers.service', () => ({ getLiasseAnswers: vi.fn(), saveLiasseAnswers: vi.fn(), loadLiasseAnswers: vi.fn() }))

import { registerKledgTools } from '@/lib/mcp/tools'
import { getLiasse } from '@/lib/liasse/get-liasse.service'
import { getLiasseAnswers, saveLiasseAnswers } from '@/lib/liasse/liasse-answers.service'
import { assembleLiasse } from '@/lib/liasse/build-liasse'
import { buildForm2033D } from '@/lib/liasse/form-2033d'
import { vatTotals } from '@/lib/liasse/vat'
import { ForbiddenError } from '@/lib/accounting/errors'
import type { ToolResult } from '@/lib/mcp/tool-result'

type Handler = (args: Record<string, unknown>) => Promise<ToolResult>

function tools(canWrite = false) {
  const handlers = new Map<string, Handler>()
  registerKledgTools(
    { registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler) } as never,
    { user: { id: 'u1', email: 'a@b.c', name: 'Camille', role: 'user' }, canWrite, canAdmin: false, caller: { kind: 'apiKey', apiKeyId: 'k1' }, executionMode: 'validation' },
  )
  return handlers
}

const VIEW = assembleLiasse({
  status: 'ready',
  regime: 'simplified',
  company: { name: 'Atelier Lumen', siren: '111111111' },
  fiscalYear: { id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: true },
  forms: [
    buildForm2033D({
      provisions: {
        movements: [{ code: '151100', openingCents: 100_000, increaseCents: 50_000, decreaseCents: 0, closingCents: 150_000 }],
        register: [],
        balanceSheet: { regulated: { box: '140', cents: 0 }, riskCharges: { box: '154', cents: 150_000 } },
        incomeStatement: null,
      },
      deficits: { known: true, openingCents: 0, imputedCents: 0, createdCents: 0 },
      deficitsWhy: '',
      vat: vatTotals([]),
    }, 2026),
  ],
  warnings: [],
})

describe('get_liasse_fiscale', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getLiasse).mockResolvedValue(VIEW)
    vi.mocked(getLiasseAnswers).mockResolvedValue({ fiscalYear: { id: 'fy', year: 2026 }, answers: { derogatory2055: { land: { c1: 300_000_000_050 } } }, updatedAt: null })
  })

  it('returns the tables of the regime and the boxes in euros, those to fill by hand flagged', async () => {
    const result = await tools().get('get_liasse_fiscale')!({ companyId: 'c1', fiscalYearId: 'fy' })
    expect(result.isError, result.content[0].text).toBeFalsy()
    const data = JSON.parse(result.content[0].text)
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(getLiasse).toHaveBeenCalledWith('c1', 'fy', expect.objectContaining({ userId: 'u1' }))
    expect(data.regime).toBe('simplified')
    expect(data.tables.find((t: { form: string }) => t.form === '2033-C-SD')).toMatchObject({ where: 'page', page: '/reports/fixed-asset-movements' })
    const cells = data.forms[0].sections.flatMap((s: { rows: Array<{ cells: unknown[] }> }) => s.rows.flatMap((r) => r.cells))
    expect(cells.find((c: { box: string }) => c.box === '626')).toMatchObject({ value: 1500, unit: 'amount', source: 'books', toFillByHand: false, accounts: ['151100'] })
    expect(cells.find((c: { box: string }) => c.box === '982 bis')).toMatchObject({ value: null, toFillByHand: true, source: 'manual' })
    expect(data.filing).toContain('partenaire EDI')
    // What the user typed, in euros
    expect(getLiasseAnswers).toHaveBeenCalledWith('c1', 'fy')
    expect(data.typedAnswers).toEqual({ derogatory2055: { land: { c1: 3_000_000_000.5 } } })
  })

  it('refuses without reports:read', async () => {
    guard.require.mockRejectedValueOnce(new ForbiddenError('Action non autorisée'))
    const result = await tools().get('get_liasse_fiscale')!({ companyId: 'c1', fiscalYearId: 'fy' })
    expect(result.isError).toBe(true)
    expect(getLiasse).not.toHaveBeenCalled()
  })
})

describe('update_liasse_answers', () => {
  beforeEach(() => vi.clearAllMocks())

  it('is absent from a read-only connection', () => {
    expect(tools(false).has('update_liasse_answers')).toBe(false)
  })

  it('saves the grids given in cents with closing:execute and returns them in euros', async () => {
    vi.mocked(saveLiasseAnswers).mockResolvedValue({ fiscalYear: { id: 'fy', year: 2026 }, answers: { derogatory2055: { land: { c1: 300_000_000_050 } }, contributionGains2059B: { b1: { origin: 'Fusion', netGain: 100_050 } } }, updatedAt: '2027-03-01T10:00:00.000Z' })
    const result = await tools(true).get('update_liasse_answers')!({
      companyId: 'c1',
      fiscalYearId: 'fy',
      answers: { derogatory2055: { land: { c1: 3_000_000_000.5 } }, contributionGains2059B: { b1: { origin: 'Fusion', netGain: 1000.5 } } },
    })
    expect(result.isError, result.content[0].text).toBeFalsy()
    expect(guard.require).toHaveBeenCalledWith('c1', { closing: ['execute'] })
    expect(saveLiasseAnswers).toHaveBeenCalledWith('c1', 'fy', { derogatory2055: { land: { c1: 300_000_000_050 } }, contributionGains2059B: { b1: { origin: 'Fusion', netGain: 100_050 } } }, 'u1')
    const data = JSON.parse(result.content[0].text)
    expect(data.answers.derogatory2055.land.c1).toBe(3_000_000_000.5)
  })

  it('refuses a row or a column the form does not print, before saving', async () => {
    const result = await tools(true).get('update_liasse_answers')!({ companyId: 'c1', fiscalYearId: 'fy', answers: { derogatory2055: { acquisitionCosts: { c2: 10 } } } })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('Colonne inconnue')
    expect(saveLiasseAnswers).not.toHaveBeenCalled()
  })
})
