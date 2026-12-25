/**
 * The register of goods moved with another member state without a sale
 * (CGI art. 286 quater; CIBS art. L216-42 and L216-43): the movements with
 * what Cgi_286_quater.registre, Cibs_l216_42.registre, Cibs_l216_43.registre of @kledg/law says of each, the fines, adding and
 * deleting a movement. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { euGoodsRegisterEntries, euGoodsRegisterFines } from '@/lib/vat-returns/eu-goods-register'
import { EuGoodsRegisterCard } from '../eu-goods-register-card'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const VIEW = {
  entries: euGoodsRegisterEntries([
    { id: 'm1', situation: 'callOffStockSent', memberState: 'DE', movedOn: '2027-02-01', description: 'Pièces détachées', quantity: '3 palettes', valueCents: 1_250_000, counterparty: 'Müller GmbH', closedOn: null },
  ]),
  fines: euGoodsRegisterFines('2027-02-01'),
}
const EMPTY = { entries: [], fines: VIEW.fines }

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async () => respond(VIEW))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('EuGoodsRegisterCard', () => {
  it('lists each movement with what the law says of its register, and the fines', async () => {
    render(<EuGoodsRegisterCard companyId="c1" canWrite={false} suggested={false} />)
    expect(await screen.findByRole('heading', { name: 'Registre des biens déplacés entre États membres' })).toBeInTheDocument()
    expect(screen.getByText(/coûte 750,00.€, chaque omission ou inexactitude 15,00.€ \(CGI, art. 1788 A\)/)).toBeInTheDocument()
    expect(screen.getByText('Biens expédiés sous contrat d’appel de stocks')).toBeInTheDocument()
    expect(screen.getByText('Obligatoire (CIBS, art. L216-42)')).toBeInTheDocument()
    expect(screen.getByText('En cours')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ajouter un mouvement/ })).not.toBeInTheDocument()
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/companies/c1/vat-returns/eu-goods-register')
  })

  it('shows nothing without movements unless the period trades goods with other member states', async () => {
    fetchMock.mockImplementation(async () => respond(EMPTY))
    const { container, rerender } = render(<EuGoodsRegisterCard companyId="c1" canWrite suggested={false} />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
    rerender(<EuGoodsRegisterCard companyId="c1" canWrite suggested />)
    expect(await screen.findByText('Aucun mouvement enregistré.')).toBeInTheDocument()
  })

  it('records a movement and deletes one', async () => {
    render(<EuGoodsRegisterCard companyId="c1" canWrite suggested />)
    await userEvent.click(await screen.findByRole('button', { name: /Ajouter un mouvement/ }))
    const save = screen.getByRole('button', { name: 'Enregistrer le mouvement' })
    expect(save).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Date d’envoi ou de réception'), '15/03/2027')
    await userEvent.type(screen.getByLabelText('Biens'), 'Moules d’injection')
    await userEvent.click(save)
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'POST')).toBe(true))
    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'POST')!
    expect(JSON.parse(String((post[1] as RequestInit).body))).toMatchObject({ situation: 'sentForTemporaryUseOrWorks', memberState: 'DE', movedOn: '2027-03-15', description: 'Moules d’injection', quantity: null, valueCents: null, closedOn: null })

    await userEvent.click(screen.getByRole('button', { name: 'Supprimer le mouvement du 01/02/2027' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url, init]) => String(url).endsWith('/eu-goods-register/m1') && (init as RequestInit | undefined)?.method === 'DELETE')).toBe(true))
  })
})
