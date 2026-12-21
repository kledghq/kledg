/**
 * Mentions légales (LegalMentionsPage): the missing mentions with their
 * article, the texts to copy, the city of the greffe saved with the company
 * by an administrator only, the Qonto reminder. fetch is mocked; the view
 * comes from legalMentions itself.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

import { LegalMentionsPage } from '../legal-mentions-page'
import { CompanyAccessProvider } from '@/components/features/companies/company-access'
import { grantedPermissions } from '@/lib/rbac/granted-permissions'
import { legalMentions } from '@/lib/legal-mentions/mentions'

const fetchMock = vi.fn()
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const view = (rcsCity: string | null, liquidationStartedOn: string | null = null) => ({
  ...legalMentions({ name: 'Atelier Martin', legalType: 'SASU', shareCapitalCents: 100_000, siren: '930000120', rcsCity, seat: { street: '1 rue de la Paix', street2: null, postalCode: '75002', city: 'Paris', country: 'FR' }, vatNumber: 'FR42930000120', franchise: false, liquidationStartedOn, asOf: '2026-12-14' }),
  qontoInvoicing: true,
  liquidationStartedOn,
})

function renderAs(role: 'companyAdmin' | 'viewer') {
  return render(
    <CompanyAccessProvider value={{ granted: grantedPermissions([role], false), roleLabel: role }}>
      <LegalMentionsPage companyId="c1" />
    </CompanyAccessProvider>,
  )
}

describe('LegalMentionsPage', () => {
  it('lists the missing city of the greffe with its article and saves it with the company', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => (init?.method === 'PATCH' ? Response.json({ id: 'c1' }) : Response.json(view(null))))
    renderAs('companyAdmin')
    expect(await screen.findByText(/Renseignez la ville du greffe d’immatriculation \(RCS\)/)).toHaveTextContent('C. com., art. R123-237')
    expect(screen.getAllByText(/930 000 120 \[RCS et ville du greffe\]/).length).toBeGreaterThan(0)
    expect(screen.getByText(/réglages de facturation de Qonto/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Ville du greffe (RCS)'), { target: { value: 'Paris' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Enregistrer' })[0])
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/companies/c1', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ rcsCity: 'Paris' }) })))
  })

  it('shows the liquidation mention (R123-237, 4°) and lets an admin remove the date', async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => (init?.method === 'PATCH' ? Response.json({ id: 'c1' }) : Response.json(view('Paris', '2026-11-02'))))
    renderAs('companyAdmin')
    expect((await screen.findAllByText(/société en liquidation/i)).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Retirer' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/companies/c1', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ liquidationStartedOn: null }) })))
  })

  it('shows complete mentions to a viewer without the form', async () => {
    fetchMock.mockImplementation(async () => Response.json(view('Paris')))
    renderAs('viewer')
    // Documents, website, publisher notice (LCEN art. 1-1) and the "Où Kledg les reporte" note
    expect(await screen.findAllByText(/930 000 120 RCS Paris/)).toHaveLength(4)
    expect(screen.getByText(/Directeur de la publication/)).toHaveTextContent('[nom du directeur de la publication]')
    expect(screen.queryByText('Mentions incomplètes')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Ville du greffe (RCS)')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/En liquidation depuis le/)).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Copier/ })).toHaveLength(4)
  })
})
