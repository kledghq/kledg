/**
 * The payment terms dialog of the company (payment-terms-dialog.tsx):
 * without a sector it names the sectors whose shorter cap the terms can
 * exceed (Code de commerce art. L441-11, II); with the sector of the
 * company's sales chosen it checks the terms against that cap and sends
 * the sector. GAPS 62.
 */

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

import { PaymentTermsDialog } from '../payment-terms-dialog'

const fetchMock = vi.fn()
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('PaymentTermsDialog', () => {
  it('names the shorter sector caps without a sector, and checks the cap of the sector chosen', async () => {
    const user = userEvent.setup()
    render(<PaymentTermsDialog companyId="c1" open onOpenChange={vi.fn()} terms={{ days: 45, endOfMonth: false, sector: null }} onSaved={vi.fn()} />)
    expect(screen.getByText(/Délais plus courts imposés à certains secteurs/)).toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: /Secteur à délai réduit/ }))
    await user.click(await screen.findByRole('option', { name: /Transport routier/ }))
    expect(await screen.findByText(/Ce délai dépasse le délai maximal du secteur.{1,2}: 30 jours après la date de la facture pour le transport/)).toBeInTheDocument()
    expect(screen.queryByText(/Délais plus courts imposés à certains secteurs/)).not.toBeInTheDocument()
  })

  it('sends the sector with the terms', async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn()
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ days: 30, endOfMonth: false, sector: 'spirits' }), { status: 200 }))
    render(<PaymentTermsDialog companyId="c1" open onOpenChange={vi.fn()} terms={{ days: 30, endOfMonth: false }} onSaved={onSaved} />)
    await user.click(screen.getByRole('combobox', { name: /Secteur à délai réduit/ }))
    await user.click(await screen.findByRole('option', { name: /Alcools/ }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer le délai' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ days: 30, endOfMonth: false, sector: 'spirits' }))
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/companies/c1/payment-terms')
    expect(JSON.parse(init.body as string)).toEqual({ days: 30, endOfMonth: false, sector: 'spirits' })
  })

  it('clears the sector with "Aucun"', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ days: 30, endOfMonth: false, sector: null }), { status: 200 }))
    render(<PaymentTermsDialog companyId="c1" open onOpenChange={vi.fn()} terms={{ days: 30, endOfMonth: false, sector: 'transport' }} onSaved={vi.fn()} />)
    await user.click(screen.getByRole('combobox', { name: /Secteur à délai réduit/ }))
    await user.click(await screen.findByRole('option', { name: 'Aucun (règle générale)' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer le délai' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)).toEqual({ days: 30, endOfMonth: false, sector: null })
  })
})
