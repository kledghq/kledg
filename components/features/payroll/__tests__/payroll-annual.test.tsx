/**
 * Obligations liées à l'effectif on the Paie du mois page: the obligations that apply with their reason, amount and
 * deadline, one line for those whose condition is not met, the facts of the year sent back with PUT, nothing to edit
 * for a read-only view. fetch is mocked; the obligations come from the service (computed by @kledg/law).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { AnnualObligationsCard } from '../payroll-annual'
import { EMPTY_ANNUAL_FACTS } from '@/lib/payroll/annual/facts'
import { employerHeadcountOf } from '@/lib/payroll/headcount'

const VIEW = {
  year: 2026,
  years: [2026, 2025],
  inProgress: true,
  facts: EMPTY_ANNUAL_FACTS,
  needs: { participationFinancials: false, valueSharingProfits: false, payrollTax: false },
  headcounts: [
    { year: 2026, value: 25.5, from: 'payroll' },
    { year: 2025, value: 24, from: 'settings' },
  ],
  deadlines: [],
  // Real results of headcountThresholds and employerThresholds: 24 in 2025 and 12 the five years before.
  employer: employerHeadcountOf(2026, { 2025: { value: 24, from: 'payroll' }, 2024: { value: 12, from: 'settings' }, 2023: { value: 12, from: 'settings' }, 2022: { value: 12, from: 'settings' }, 2021: { value: 12, from: 'settings' }, 2020: { value: 12, from: 'settings' } }),
  obligations: [
    {
      id: 'oeth',
      title: 'Obligation d’emploi des travailleurs handicapés (OETH)',
      applies: true,
      reason: 'Effectif de 25,5, au moins 20\u00a0salariés depuis cinq années civiles consécutives (CSS, art. L130-1, II).',
      lines: ['Taux d’emploi de 6\u202f%\u00a0: 1 bénéficiaire à employer.'],
      amountCents: 3_000_000_000,
      deadlines: [{ date: '2027-05-05', label: 'Déclaration annuelle de l’obligation d’emploi des travailleurs handicapés de 2026 (DSN d’avril 2027)' }],
      sources: [],
    },
    { id: 'csa', title: 'Contribution supplémentaire à l’apprentissage (CSA)', applies: false, reason: 'Effectif de 25,5, sous le seuil de 250\u00a0salariés.', lines: [], amountCents: null, deadlines: [], sources: [] },
  ],
}

let fetchMock: ReturnType<typeof vi.fn>
const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  fetchMock = vi.fn(async () => respond(200, VIEW))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('AnnualObligationsCard', () => {
  it('shows what applies with its reason, amount and deadline, and one line for the rest', async () => {
    render(<AnnualObligationsCard companyId="c1" canWrite />)
    expect(await screen.findByRole('heading', { level: 2, name: 'Obligations liées à l’effectif' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 3, name: 'Obligation d’emploi des travailleurs handicapés (OETH)' })).toBeInTheDocument()
    expect(screen.getByText(/au moins 20 salariés depuis cinq années/)).toBeInTheDocument()
    expect(screen.getByText(/DSN d’avril 2027/)).toBeInTheDocument()
    expect(screen.getByText(/30 000 000/)).toBeInTheDocument()
    expect(screen.getByText(/sous le seuil de 250/)).toBeInTheDocument()
    expect(screen.getByText(/25,5 \(paie\)/)).toBeInTheDocument()
  })

  it('shows the headcount of the year under L130-1 and the thresholds it crosses with the five-year rule', async () => {
    render(<AnnualObligationsCard companyId="c1" canWrite />)
    expect(await screen.findByText(/Effectif 2026 : 24, moyenne des mois de 2025 \(contrats de la paie\)/)).toBeInTheDocument()
    expect(screen.getByText(/Cinq années précédentes : 12 ; 12 ; 12 ; 12 ; 12/)).toBeInTheDocument()
    const mobility = screen.getByText(/Versement mobilité \(CGCT, art. L2333-64\), seuil de 11/).closest('li') as HTMLElement
    expect(mobility).toHaveTextContent('Seuil franchi, s’applique')
    const fnal = screen.getByText(/FNAL à 0,50/).closest('li') as HTMLElement
    expect(fnal).toHaveTextContent('Sous le seuil')
  })

  it('sends the facts of the year with PUT', async () => {
    const user = userEvent.setup()
    render(<AnnualObligationsCard companyId="c1" canWrite />)
    await user.click(await screen.findByRole('button', { name: 'Saisir les données de 2026' }))
    const field = screen.getByLabelText('Bénéficiaires de moins de 50 ans')
    await user.clear(field)
    await user.type(field, '2')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
    expect(put?.[0]).toBe('/api/companies/c1/payroll/annual')
    const body = JSON.parse((put?.[1] as RequestInit).body as string)
    expect(body.year).toBe(2026)
    expect(body.facts.disabledBeneficiaries).toBe(2)
  })

  it('sends the end of the contract of an exposed employee (C. trav. art. R4163-8)', async () => {
    const user = userEvent.setup()
    render(<AnnualObligationsCard companyId="c1" canWrite />)
    await user.click(await screen.findByRole('button', { name: 'Saisir les données de 2026' }))
    await user.click(screen.getByRole('button', { name: 'Ajouter une exposition' }))
    await user.type(screen.getByLabelText('Salarié', { selector: '#an-c2p-0' }), 'Bruno Petit')
    await user.type(screen.getByLabelText('Fin du contrat dans l’année'), '15/06/2026')
    await user.click(screen.getByLabelText('Moins d’un mois'))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    const put = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
    const body = JSON.parse((put?.[1] as RequestInit).body as string)
    expect(body.facts.riskExposures).toEqual([expect.objectContaining({ employeeName: 'Bruno Petit', contractEnd: '2026-06-15', shortContract: true })])
  })

  it('offers no editing to a read-only view', async () => {
    render(<AnnualObligationsCard companyId="c1" canWrite={false} />)
    await screen.findByRole('heading', { level: 2, name: 'Obligations liées à l’effectif' })
    expect(screen.queryByRole('button', { name: /Saisir les données/ })).toBeNull()
  })
})
