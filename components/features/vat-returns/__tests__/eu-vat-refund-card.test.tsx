/**
 * The refund claim of the VAT paid in other member states (CGI art. 289 D):
 * one claim per state, its last day, the minimum and the copies the law
 * asks (Cgi_289_d.demande, Cgian2_242_0_r.demande, Cgian2_242_0_t.periode of @kledg/law, through
 * lib/vat-returns/eu-vat-refund.service.ts). fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { euVatRefundYear } from '@/lib/invoices/foreign-vat'
import { EuVatRefundCard } from '../eu-vat-refund-card'

const respond = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const claim = euVatRefundYear(2026, [
  { id: 'a', number: 'MG-1', supplier: 'Messe GmbH', day: '2026-05-12', country: 'DE', baseCents: 300_000_000_000, vatCents: 57_000_000_000, creditNote: false },
  { id: 'b', number: 'H-2', supplier: 'Albergo', day: '2026-06-01', country: 'IT', baseCents: 10_000, vatCents: 2_200, creditNote: false },
])
const VIEW = { hasForeignVat: true, year: 2026, claim, account: { number: '4671', label: 'TVA payée dans un autre État membre à rembourser' } }

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn(async () => respond(VIEW))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('EuVatRefundCard', () => {
  it('lists the claim of each state with its last day, minimum and copies', async () => {
    render(<EuVatRefundCard companyId="c1" />)
    expect(await screen.findByRole('heading', { name: /Remboursement de la TVA payée dans d’autres États membres, 2026/ })).toBeInTheDocument()
    expect(screen.getByText(/au compte 4671/)).toBeInTheDocument()
    expect(screen.getByText(/À déposer au plus tard le 30\/09\/2027/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /^DE : 570.000.000,00.€ de TVA/ })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/Sous le minimum/)
    expect(screen.getByText('MG-1')).toBeInTheDocument()
    expect(screen.getAllByText('Oui')).toHaveLength(1)
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/companies/c1/vat-returns/eu-vat-refund')
    await userEvent.click(screen.getByRole('button', { name: /Année précédente/ }))
    await waitFor(() => expect(String(fetchMock.mock.calls.at(-1)?.[0])).toBe('/api/companies/c1/vat-returns/eu-vat-refund?year=2025'))
  })

  it('shows nothing to a company without foreign VAT', async () => {
    fetchMock.mockImplementation(async () => respond({ ...VIEW, hasForeignVat: false }))
    const { container } = render(<EuVatRefundCard companyId="c1" />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })
})
