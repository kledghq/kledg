/**
 * Résultat analytique (AnalyticReportPage, #197): each row opens the grand
 * livre of its lines (the "Sans étiquette" row with tagId none), and the
 * view switch asks the API for the months, the previous fiscal year or the
 * matrix of a second axis. fetch is mocked; the fiscal year selector is a
 * stub picking 2026.
 */

import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('@/components/features/accounting/fiscal-year-selector', () => ({
  FiscalYearSelector: ({ onValueChange }: { onValueChange: (id: string) => void }) => {
    useEffect(() => onValueChange('fy-2026'), [onValueChange])
    return null
  },
}))

import { AnalyticReportPage } from '../analytic-report-page'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'

const fetchMock = vi.fn()
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const axis = (id: string, name: string) => ({ id, name, archived: false, tags: [], keys: [] })
const row = (tagId: string | null, name: string, resultatCents: number) => ({
  tagId,
  name,
  archived: false,
  produitsCents: Math.max(resultatCents, 0),
  chargesCents: Math.max(-resultatCents, 0),
  resultatCents,
  accounts: [{ code: resultatCents > 0 ? '706000' : '606400', label: 'Compte', side: resultatCents > 0 ? 'produits' : 'charges', amountCents: Math.abs(resultatCents) }],
})

function reportFor(params: URLSearchParams) {
  const base = {
    axis: { id: 'ax1', name: 'Projet', archived: false },
    fiscalYear: { id: 'fy-2026', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false },
    period: { startDate: params.get('startDate') ?? '2026-01-01', endDate: params.get('endDate') ?? '2026-12-31' },
    view: params.get('view') ?? 'total',
    rows: [row('t1', 'Chantier A', 100_000), row(null, 'Sans étiquette (Projet)', -20_000)],
    totals: { produitsCents: 100_000, chargesCents: 20_000, resultatCents: 80_000 },
  }
  if (params.get('view') === 'monthly') {
    return {
      ...base,
      monthly: {
        months: ['2026-01', '2026-02'],
        rows: [
          { tagId: 't1', name: 'Chantier A', archived: false, monthsCents: [60_000, 40_000], resultatCents: 100_000 },
          { tagId: null, name: 'Sans étiquette (Projet)', archived: false, monthsCents: [0, -20_000], resultatCents: -20_000 },
        ],
        totals: { monthsCents: [60_000, 20_000], resultatCents: 80_000 },
      },
    }
  }
  if (params.get('crossAxisId')) {
    return {
      ...base,
      cross: {
        axis: { id: params.get('crossAxisId'), name: 'Établissement', archived: false },
        columns: [
          { tagId: 'lyon', name: 'Lyon', archived: false },
          { tagId: null, name: 'Sans étiquette (Établissement)', archived: false },
        ],
        rows: [
          { tagId: 't1', name: 'Chantier A', archived: false, cellsCents: [70_000, 30_000], resultatCents: 100_000 },
          { tagId: null, name: 'Sans étiquette (Projet)', archived: false, cellsCents: [0, -20_000], resultatCents: -20_000 },
        ],
        totals: { cellsCents: [70_000, 10_000], resultatCents: 80_000 },
      },
    }
  }
  return base
}

function serve(axes: Array<ReturnType<typeof axis>>) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/analytics/axes') return Response.json(axes)
    if (url.pathname === '/api/reports/analytic') return Response.json(reportFor(url.searchParams))
    return new Response('{}', { status: 404 })
  })
}

const reportQueries = () =>
  fetchMock.mock.calls
    .map(([input]) => new URL(String(input), 'http://localhost'))
    .filter((url) => url.pathname === '/api/reports/analytic')
    .map((url) => Object.fromEntries(url.searchParams))

function renderPage() {
  return render(
    <CompanyAccessProvider value={{ granted: grantedPermissions(['viewer'], false), roleLabel: 'Lecture seule' }}>
      <AnalyticReportPage companyId="c1" />
    </CompanyAccessProvider>,
  )
}

describe('AnalyticReportPage', () => {
  it('links each row to the grand livre of its lines, the row without tag included', async () => {
    serve([axis('ax1', 'Projet')])
    renderPage()
    const tagged = await screen.findByRole('link', { name: 'Voir les lignes de Chantier A dans le grand livre' })
    expect(tagged).toHaveAttribute('href', '/c1/reports/grand-livre?fiscalYearId=fy-2026&axisId=ax1&tagId=t1')
    expect(screen.getByRole('link', { name: 'Voir les lignes de Sans étiquette (Projet) dans le grand livre' })).toHaveAttribute(
      'href',
      '/c1/reports/grand-livre?fiscalYearId=fy-2026&axisId=ax1&tagId=none',
    )
    expect(reportQueries()[0]).toEqual({ companyId: 'c1', axisId: 'ax1', fiscalYearId: 'fy-2026' })
  })

  it('asks for the months and shows the result per month', async () => {
    const user = userEvent.setup()
    serve([axis('ax1', 'Projet')])
    renderPage()
    await screen.findByText('Par étiquette, axe Projet')
    await user.click(screen.getByRole('radio', { name: 'Par mois' }))
    expect(await screen.findByText('Par mois, axe Projet')).toBeInTheDocument()
    expect(reportQueries()).toContainEqual({ companyId: 'c1', axisId: 'ax1', fiscalYearId: 'fy-2026', view: 'monthly' })
    expect(screen.getByRole('columnheader', { name: 'janv. 2026' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'févr. 2026' })).toBeInTheDocument()
  })

  it('crosses with the other axis and shows the matrix', async () => {
    const user = userEvent.setup()
    serve([axis('ax1', 'Projet'), axis('ax2', 'Établissement')])
    renderPage()
    await screen.findByText('Par étiquette, axe Projet')
    await user.click(screen.getByRole('radio', { name: 'Croisé avec un axe' }))
    expect(await screen.findByText(/Axe Projet croisé avec l'axe Établissement/)).toBeInTheDocument()
    await waitFor(() => expect(reportQueries()).toContainEqual({ companyId: 'c1', axisId: 'ax1', fiscalYearId: 'fy-2026', crossAxisId: 'ax2' }))
    const table = screen.getByRole('table')
    expect(within(table).getByRole('columnheader', { name: 'Lyon' })).toBeInTheDocument()
    expect(within(table).getByRole('columnheader', { name: 'Projet / Établissement' })).toBeInTheDocument()
  })

  it('asks for a second axis when the company has only one', async () => {
    const user = userEvent.setup()
    serve([axis('ax1', 'Projet')])
    renderPage()
    await screen.findByText('Par étiquette, axe Projet')
    await user.click(screen.getByRole('radio', { name: 'Croisé avec un axe' }))
    expect(await screen.findByText('Un seul axe analytique')).toBeInTheDocument()
    expect(reportQueries().some((q) => 'crossAxisId' in q)).toBe(false)
  })
})
