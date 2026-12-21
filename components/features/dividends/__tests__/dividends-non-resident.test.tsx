/**
 * A non-resident associé in the distribution form of the dividends page
 * (dividends-page.tsx): the rate of CGI art. 187 shown from @kledg/law
 * (nonResidentWithholdingRate), 75 % once the user ticks a payment in a
 * non-cooperative State (CGI art. 187, 2; Kledg holds no list of them), the
 * treaty rate left to the user, « sauf convention ».
 */

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useParams: () => ({}), usePathname: () => '/' }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

import { DividendsPage } from '../dividends-page'

const VIEW = {
  today: '2026-06-15',
  corporateTax: true,
  fiscalYears: [{ id: 'fy25', year: 2025, startDate: '2025-01-01', endDate: '2025-12-31', isClosed: true }],
  shareholders: [{ id: 'sh1', name: 'Holding Offshore', kind: 'legal', sharePercent: 100 }],
  distributions: [],
  forms2777: [],
  ifus: [],
  deadlines: [],
  law: { flatTaxRateBp: 1280, socialBp: null, dispense: null },
  accounts: { payable: '457', incomeTax: '4422', socialLevies: '4423', bank: '512' },
  sources: [],
}

const fetchMock = vi.fn()
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === 'POST' ? { id: 'd1' } : VIEW), { status: 200 }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('DividendsPage, a non-resident associé', () => {
  it('shows the rate of CGI art. 187 from @kledg/law and 75 % in a non-cooperative State', async () => {
    const user = userEvent.setup()
    render(<DividendsPage companyId="c1" />)
    await user.click(await screen.findByRole('button', { name: /Nouvelle distribution/ }))
    await user.type(screen.getByLabelText(/Date de la décision/), '15/06/2026')
    await user.click(screen.getByRole('checkbox', { name: /Domicilié en France/ }))
    // A legal person abroad: the normal rate of art. 219 on the day
    expect(screen.getByText(/sauf convention. Vide.: le taux de l’article 187 du CGI \(25 % au 15 juin 2026\)/)).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /État ou territoire non coopératif/ }))
    expect(screen.getByText(/\(75 % au 15 juin 2026\)/)).toBeInTheDocument()
  })

  it('asks for the forms 5000 and 5001 once a treaty rate is typed', async () => {
    const user = userEvent.setup()
    render(<DividendsPage companyId="c1" />)
    await user.click(await screen.findByRole('button', { name: /Nouvelle distribution/ }))
    await user.click(screen.getByRole('checkbox', { name: /Domicilié en France/ }))
    await user.type(screen.getByLabelText(/Taux de la convention fiscale/), '15')
    expect(screen.getByText(/Sans ces formulaires, Kledg applique le taux de l’article 187/)).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /formulaires 5000 et 5001/ }))
    expect(screen.queryByText(/Sans ces formulaires/)).not.toBeInTheDocument()
  })

  it('offers the retenue of a resident paid in a non-cooperative State', async () => {
    const user = userEvent.setup()
    render(<DividendsPage companyId="c1" />)
    await user.click(await screen.findByRole('button', { name: /Nouvelle distribution/ }))
    expect(screen.getByRole('checkbox', { name: /Payé hors de France dans un État ou territoire non coopératif/ })).toBeInTheDocument()
  })
})
