/**
 * Stock-options, actions gratuites et BSPCE on the Salariés page: the recorded exercises with the statement and the
 * withholding each calls for (from the service, computed by @kledg/law), a new one sent with its dates and gain in
 * cents, nothing to add for a read-only role. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { EquityGainsCard } from '../payroll-equity-gains'

const GAIN = {
  id: 'g1',
  employeeId: 'e1',
  beneficiaryName: 'Ana Silva',
  plan: 'bspce',
  grantedOn: null,
  acquiredOn: '2026-05-12',
  soldOn: '2026-05-20',
  gainCents: 3_000_000_000,
  nonResident: true,
  threeYearsInCompany: true,
  inDsn: true,
  accountKeptElsewhere: false,
  obligations: { statement: null, withholding: null, notices: [] },
  summary: ['État individuel à remettre à Ana Silva au plus tard le 1er mars 2027.', 'Retenue à la source de 3 840 000,00 € au taux de 12,8 %, libératoire, à déclarer sur la 2494-BIS-SD.'],
}

let fetchMock: ReturnType<typeof vi.fn>
const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? respond(201, { id: 'g2' }) : respond(200, { gains: [GAIN] })))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('EquityGainsCard', () => {
  it('shows each exercise with what it calls for', async () => {
    render(<EquityGainsCard companyId="c1" canWrite />)
    expect(await screen.findByText(/1er mars 2027/)).toBeInTheDocument()
    expect(screen.getByText(/2494-BIS-SD/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Stock-options, actions gratuites et BSPCE' })).toBeInTheDocument()
  })

  it('sends a new exercise with its dates and gain in cents', async () => {
    const user = userEvent.setup()
    render(<EquityGainsCard companyId="c1" canWrite />)
    await user.click(await screen.findByRole('button', { name: /Ajouter une levée/ }))
    await user.type(screen.getByLabelText('Bénéficiaire'), 'Ben Ito')
    await user.type(screen.getByLabelText('Date d’attribution'), '10/01/2024')
    await user.type(screen.getByLabelText('Date d’acquisition définitive'), '15/02/2026')
    await user.type(document.getElementById('eq-gain') as HTMLElement, '1 234,56')
    await user.click(screen.getByLabelText(/hors de France/))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    const call = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'POST')
    expect(String(call?.[0])).toBe('/api/companies/c1/payroll/equity-gains')
    expect(JSON.parse((call?.[1] as RequestInit).body as string)).toMatchObject({ beneficiaryName: 'Ben Ito', plan: 'free_shares', grantedOn: '2024-01-10', acquiredOn: '2026-02-15', soldOn: null, gainCents: 123_456, nonResident: true })
  })

  it('offers nothing to add to a read-only role', async () => {
    render(<EquityGainsCard companyId="c1" canWrite={false} />)
    expect(await screen.findByText(/1er mars 2027/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ajouter/ })).not.toBeInTheDocument()
  })
})
