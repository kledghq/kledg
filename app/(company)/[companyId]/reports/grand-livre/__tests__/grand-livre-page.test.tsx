/**
 * Grand livre page (Code de commerce art. R123-173: the general ledger holds
 * the entries of the journal by account): the period it asks for, the
 * selected fiscal year or a custom date range, and the period it states.
 * A link opens it on a period and an analytic tag (drill-down of the
 * Résultat analytique). fetch is mocked; the table is a stub (it has its
 * own tests).
 */

import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const search = vi.hoisted(() => ({ params: new URLSearchParams() }))
vi.mock('next/navigation', () => ({
  useParams: () => ({ companyId: 'c1' }),
  useSearchParams: () => search.params,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/c1/reports/grand-livre',
}))
vi.mock('@/components/features/accounting/fiscal-year-selector', () => ({
  FiscalYearSelector: ({ onValueChange }: { onValueChange: (id: string) => void }) => {
    useEffect(() => onValueChange('fy-2026'), [onValueChange])
    return null
  },
}))
vi.mock('@/components/features/reports/grand-livre-table', () => ({
  GrandLivreTable: ({ data }: { data: { accounts: Array<{ code: string }> } }) => <p>{data.accounts.length} comptes</p>,
}))

import GrandLivrePage from '../page'

let fetchMock: ReturnType<typeof vi.fn>
const respond = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-04T10:00:00Z'))
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/companies/c1/fiscal-years') return respond([{ id: 'fy-2026', year: 2026 }])
    if (url.pathname === '/api/reports/grand-livre') {
      return respond({
        fiscalYear: { id: 'fy-2026', year: 2026 },
        period: { startDate: url.searchParams.get('startDate') ?? '2026-01-01', endDate: url.searchParams.get('endDate') ?? '2026-12-31' },
        accounts: [{ code: '512000' }, { code: '706000' }],
        ...(url.searchParams.get('includeDrafts') === '1' && { provisional: true }),
      })
    }
    return new Response('{}', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  search.params = new URLSearchParams()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const queries = () =>
  fetchMock.mock.calls
    .map(([input]) => new URL(String(input), 'http://localhost'))
    .filter((url) => url.pathname === '/api/reports/grand-livre')
    .map((url) => Object.fromEntries(url.searchParams))

describe('grand livre page', () => {
  it('asks for the selected fiscal year and states its period', async () => {
    render(<GrandLivrePage />)
    expect(await screen.findByText('2 comptes')).toBeInTheDocument()
    expect(queries()).toContainEqual({ companyId: 'c1', fiscalYearId: 'fy-2026' })
    expect(screen.getByText(/Exercice 2026, du 01\/01\/2026 au 31\/12\/2026/)).toBeInTheDocument()
  })

  it('asks for a custom range, the calendar year by default', async () => {
    const user = userEvent.setup()
    render(<GrandLivrePage />)
    await screen.findByText('2 comptes')
    await user.click(screen.getByLabelText('Période personnalisée'))
    expect(screen.getByLabelText('Date de début')).toHaveValue('2026-01-01')
    await waitFor(() => expect(queries()).toContainEqual({ companyId: 'c1', startDate: '2026-01-01', endDate: '2026-12-31' }))
    const end = screen.getByLabelText('Date de fin')
    await user.clear(end)
    await user.type(end, '2026-06-30')
    await waitFor(() => expect(queries()).toContainEqual({ companyId: 'c1', startDate: '2026-01-01', endDate: '2026-06-30' }))
    expect(await screen.findByText(/du 01\/01\/2026 au 30\/06\/2026/)).toBeInTheDocument()
  })

  it('opens on the period and the tag of a link, the lines without tag of an axis included', async () => {
    search.params = new URLSearchParams({ startDate: '2026-03-01', endDate: '2026-03-31', axisId: 'ax1', tagId: 'none' })
    render(<GrandLivrePage />)
    expect(await screen.findByText(/du 01\/03\/2026 au 31\/03\/2026/)).toBeInTheDocument()
    expect(new Set(queries().map((q) => JSON.stringify(q)))).toEqual(new Set([JSON.stringify({ companyId: 'c1', startDate: '2026-03-01', endDate: '2026-03-31', axisId: 'ax1', tagId: 'none' })]))
    expect(screen.getByLabelText('Période personnalisée')).toBeChecked()
  })

  it('opens on the fiscal year of a link', async () => {
    search.params = new URLSearchParams({ fiscalYearId: 'fy-2026', axisId: 'ax1', tagId: 't1' })
    render(<GrandLivrePage />)
    await screen.findByText('2 comptes')
    expect(queries()).toContainEqual({ companyId: 'c1', fiscalYearId: 'fy-2026', axisId: 'ax1', tagId: 't1' })
  })

  it('opens with the draft entries when the link asks for them (#269), and shows « État provisoire »', async () => {
    search.params = new URLSearchParams('fiscalYearId=fy-2026&includeDrafts=1')
    render(<GrandLivrePage />)
    expect(await screen.findByText('État provisoire')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Inclure les écritures en brouillon' })).toBeChecked()
    const asked = fetchMock.mock.calls.map(([input]) => new URL(String(input), 'http://localhost')).filter((u) => u.pathname === '/api/reports/grand-livre')
    expect(asked.at(-1)?.searchParams.get('includeDrafts')).toBe('1')
  })
})
