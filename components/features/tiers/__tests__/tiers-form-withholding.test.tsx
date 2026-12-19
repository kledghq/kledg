/**
 * The withholding at source of a supplier with no establishment in France
 * in the tiers form (tiers-form.tsx): offered once the supplier's country is
 * not France, with the non-cooperative State or territory (CGI art. 238-0 A,
 * the 75 % of CGI art. 182 B, III and 182 A bis, VI) the user ticks, since
 * Kledg holds no list of them; a French supplier sends none.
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

describe('TiersForm, withholding at source of a supplier abroad', () => {
  it('sends the withholding and the non-cooperative State of a supplier abroad', async () => {
    const user = userEvent.setup()
    render(<TiersForm companyId="c1" canWrite />)
    await user.type(screen.getByLabelText(/^Nom/), 'Offshore Services Ltd')
    expect(screen.queryByRole('checkbox', { name: /État ou territoire non coopératif/ })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText(/^Rue/), '1 Harbour Road')
    await user.type(screen.getByLabelText(/^Code postal/), '0801')
    await user.type(screen.getByLabelText(/^Ville/), 'Panama')
    const country = screen.getByLabelText(/^Pays/)
    await user.clear(country)
    await user.type(country, 'PA')
    await user.click(screen.getByRole('combobox', { name: /Retenue à la source/ }))
    await user.click(await screen.findByRole('option', { name: /Retenue à la source \(CGI, art. 182 B\)/ }))
    await user.click(screen.getByRole('checkbox', { name: /État ou territoire non coopératif/ }))
    await user.click(screen.getByRole('button', { name: 'Créer le tiers' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(sentBody()).toMatchObject({ kind: 'SUPPLIER', nonResidentWithholding: 'withhold', nonCooperativeState: true })
  })

  it('sends no non-cooperative State for a supplier in France', async () => {
    const user = userEvent.setup()
    render(<TiersForm companyId="c1" canWrite />)
    await user.type(screen.getByLabelText(/^Nom/), 'Papeterie Durand')
    await user.click(screen.getByRole('button', { name: 'Créer le tiers' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(sentBody()).toMatchObject({ nonResidentWithholding: null, nonCooperativeState: false })
  })
})
