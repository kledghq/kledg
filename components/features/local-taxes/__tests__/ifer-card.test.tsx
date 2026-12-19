/**
 * The IFER card of the local taxes page (lib/local-taxes/ifer.ts): a single
 * line when the company holds no installation, the installations declared
 * with PUT, the tariff and amount of each from @kledg/law, the 1447-M day and
 * the IFER part of the CFE avis. API mocked with a view the law computed,
 * fictitious data.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { iferYear, type IferInstallationRecord } from '@/lib/local-taxes/ifer'
import { IferCard } from '../ifer-card'

const WIND: IferInstallationRecord = { id: 'parc', label: 'Parc éolien du Causse', kind: 'wind', powerKw: 30_000_000 }
const view = (installations: IferInstallationRecord[], cfeAvisCents: number | null = null, previous: IferInstallationRecord[] = []) => ({
  ...iferYear({ year: 2026, installations, cfeAvisCents }),
  today: '2026-11-20',
  previousYear: previous.length > 0 ? { year: 2025, installations: previous } : null,
})

afterEach(() => vi.unstubAllGlobals())

describe('IferCard', () => {
  it('a single line when none is held, and the installation declared with PUT', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify(view([])), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<IferCard companyId="acme" year={2026} canWrite />)
    expect(await screen.findByTestId('ifer-none')).toHaveTextContent('aucune')
    expect(screen.queryByRole('heading', { name: /IFER/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Déclarer des installations' }))
    await userEvent.type(screen.getByLabelText(/Libellé/), 'Parc du Causse')
    await userEvent.type(screen.getByLabelText(/Puissance installée/), '3000')
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer les installations' }))
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(put?.[0]).toBe('/api/companies/acme/local-taxes/ifer')
    const body = JSON.parse(String(put?.[1]?.body))
    expect(body.year).toBe(2026)
    expect(body.installations).toEqual([{ id: expect.any(String), label: 'Parc du Causse', kind: 'wind', powerKw: 3000 }])
  })

  it('shows the amount of the law, the 1447-M day and the IFER part of the CFE avis', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(view([WIND], 26_000_000_000)), { status: 200 })))
    render(<IferCard companyId="acme" year={2026} canWrite={false} />)
    expect(await screen.findByRole('heading', { name: /IFER\) 2026/ })).toBeInTheDocument()
    expect(screen.getByText('Parc éolien du Causse')).toBeInTheDocument()
    expect(screen.getByText(/IFER 2026\s:\s258\s600\s000\s€/)).toBeInTheDocument()
    expect(screen.getByText(/5 mai 2026|05\/05\/2026/)).toBeInTheDocument()
    expect(screen.getByTestId('ifer-cfe-avis')).toHaveTextContent(/l’IFER représente 258\s600\s000\s€/)
    expect(screen.queryByRole('button', { name: 'Modifier les installations' })).not.toBeInTheDocument()
  })

  it('offers the installations of the year before', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify(view([], null, [WIND])), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<IferCard companyId="acme" year={2026} canWrite />)
    await userEvent.click(await screen.findByRole('button', { name: 'Reprendre celles de 2025' }))
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(JSON.parse(String(put?.[1]?.body)).installations).toEqual([WIND])
  })
})
