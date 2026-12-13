/**
 * The sector of a supplier in the tiers form (tiers-form.tsx): offered for
 * a supplier only, checked against its own terms (Code de commerce art.
 * L441-11, II) and sent with the tiers; a customer sends none (the sector
 * of the sales is the company's). GAPS 62.
 */

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

import { TiersForm } from '../tiers-form'

const fetchMock = vi.fn()
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: 't1' }), { status: 201 }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const sentBody = () => JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string) as Record<string, unknown>

describe('TiersForm, sector of a supplier', () => {
  it('checks the own terms of a supplier against its sector and sends the sector', async () => {
    const user = userEvent.setup()
    render(<TiersForm companyId="c1" canWrite />)
    await user.type(screen.getByLabelText(/^Nom/), 'Transports Rapides')
    await user.click(screen.getByRole('combobox', { name: /Secteur à délai réduit/ }))
    await user.click(await screen.findByRole('option', { name: /Transport routier/ }))
    await user.click(screen.getByRole('checkbox', { name: /Délai de paiement propre à ce tiers/ }))
    const days = screen.getByLabelText(/Délai en jours/)
    await user.clear(days)
    await user.type(days, '45')
    expect(await screen.findByText(/Ce délai dépasse le délai maximal du secteur.{1,2}: 30 jours après la date de la facture pour le transport/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Créer le tiers' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(sentBody()).toMatchObject({ kind: 'SUPPLIER', paymentSector: 'transport', paymentTerms: { days: 45, endOfMonth: false } })
  })

  it('sends null for a supplier without a sector, and no sector for a customer', async () => {
    const user = userEvent.setup()
    render(<TiersForm companyId="c1" canWrite />)
    await user.type(screen.getByLabelText(/^Nom/), 'Épicerie')
    await user.click(screen.getByRole('button', { name: 'Créer le tiers' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(sentBody().paymentSector).toBeNull()
    fetchMock.mockClear()

    await user.click(screen.getByRole('radio', { name: 'Client' }))
    expect(screen.queryByRole('combobox', { name: /Secteur à délai réduit/ })).not.toBeInTheDocument()
  })
})
