/**
 * The regularisations on stock and services (CGI ann. II art. 207, IV, 2
 * and VI): each event with what Cibs_l211_45.consommationFinale, Cibs_l221_17.disparition, Cibs_l224_8.complementOuMinoration of
 * @kledg/law says of it (through stockRegularisationOf), recording an event
 * and preparing its draft entry. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { stockRegularisationOf } from '@/lib/vat-returns/compute'
import { StockRegularisationsCard } from '../stock-regularisations-card'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const VIEW = {
  events: [stockRegularisationOf({ id: 's1', eventOn: '2026-09-12', kind: 'disappearance', cause: 'theft', proven: false, proof: null, usedOrSoldBefore: false, lossInTheBusiness: true, deductiblePercent: null, vatCents: 20_000, description: 'Marchandises volées' })],
}

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'POST' && String(_url).endsWith('/entry') ? respond({ message: 'Régularisation préparée en brouillon.' }) : respond(VIEW)))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('StockRegularisationsCard', () => {
  it('lists each event with the VAT to pay back, its line and its deadline', async () => {
    render(<StockRegularisationsCard companyId="c1" canWrite={false} />)
    expect(await screen.findByRole('heading', { name: 'Régularisations sur stocks et services' })).toBeInTheDocument()
    expect(screen.getByText('Marchandises volées')).toBeInTheDocument()
    expect(screen.getByText(/ligne 15 de la CA3, ligne 18 de la CA12\), au plus tard le 24\/10\/2026/)).toBeInTheDocument()
    expect(screen.getByText('À préparer')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ajouter une régularisation/ })).not.toBeInTheDocument()
  })

  it('records an event and prepares the draft entry of one', async () => {
    render(<StockRegularisationsCard companyId="c1" canWrite />)
    await userEvent.click(await screen.findByRole('button', { name: 'Préparer l’écriture de la régularisation du 12/09/2026' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url, init]) => String(url).endsWith('/stock-regularisations/s1/entry') && (init as RequestInit | undefined)?.method === 'POST')).toBe(true))

    await userEvent.click(screen.getByRole('button', { name: /Ajouter une régularisation/ }))
    const save = screen.getByRole('button', { name: 'Enregistrer la régularisation' })
    expect(save).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Date de l’événement'), '20/09/2026')
    await userEvent.type(screen.getByLabelText('Biens ou services'), 'Stock détruit')
    await userEvent.type(screen.getByLabelText('TVA déduite'), '50')
    await userEvent.click(save)
    await waitFor(() => expect(fetchMock.mock.calls.some(([url, init]) => String(url).endsWith('/stock-regularisations') && (init as RequestInit | undefined)?.method === 'POST')).toBe(true))
    const post = fetchMock.mock.calls.find(([url, init]) => String(url).endsWith('/stock-regularisations') && (init as RequestInit | undefined)?.method === 'POST')!
    expect(JSON.parse(String((post[1] as RequestInit).body))).toMatchObject({ eventOn: '2026-09-20', kind: 'disappearance', cause: 'unknown', vatCents: 5_000, description: 'Stock détruit' })
  })
})
