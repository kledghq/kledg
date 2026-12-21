/**
 * The page of the other taxes (lib/other-taxes): a checklist item for each
 * tax due with its deadline, amount and article, nothing when none is due,
 * the question of the crypto-asset accounts abroad saved with PUT, and the
 * insurers established abroad. API mocked, fictitious data.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/components/features/companies/company-access', () => ({
  useCompanyAccess: () => ({ can: () => true, denied: () => '' }),
}))

import { OtherTaxesPage } from '../other-taxes-page'

const C3S = {
  id: 'c3s:2027',
  kind: 'c3s',
  title: 'Contribution sociale de solidarité des sociétés (C3S) 2027',
  form: 'C3S',
  dueDate: '2027-05-15',
  dueLabel: 'Déclaration et paiement en ligne (net-entreprises.fr) au plus tard le 15/05/2027.',
  amountCents: 960_000,
  amountLabel: '0,16 % de 6 000 000,00 €',
  detail: 'Chiffre d’affaires 2026 des comptes 70.',
  toConfirm: null,
  sources: [{ label: 'CSS, art. L137-30', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000037054263' }],
}

const view = (over: Record<string, unknown> = {}) => ({
  year: 2027,
  years: [2027, 2026],
  today: '2026-11-20',
  items: [C3S],
  deadlines: [],
  cryptoQuestions: [{ exerciceEnd: '2026-12-31', returnDueDate: '2027-05-05', answer: null }],
  foreignInsurers: [{ tiersId: 't1', name: 'Assurances du Grand-Duché', country: 'LU', premiumsCents: 100_000, recorded: null }],
  notices: [],
  sources: C3S.sources,
  fleet: { year: 2026, vehicles: [] },
  facts: { crypto: [], insurers: [], fleetVehicles: [], fleetVans: [] },
  ...over,
})

afterEach(() => vi.unstubAllGlobals())

describe('OtherTaxesPage', () => {
  it('lists the C3S with its deadline, amount and article, and saves the answer on the crypto-asset accounts', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify(view()), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<OtherTaxesPage companyId="acme" />)
    expect(await screen.findByText(C3S.title)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /CSS, art. L137-30/ }).length).toBeGreaterThan(0)
    expect(screen.getByText(/^9.600/)).toBeInTheDocument()
    expect(screen.getByText('Assurances du Grand-Duché')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Aucun compte à l’étranger' }))
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(put?.[0]).toBe('/api/companies/acme/other-taxes')
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({ crypto: [{ exerciceEnd: '2026-12-31', foreignAccounts: 0, declared: false, highestValueCents: null, omissions: 0 }] })
  })

  it('records the risk and that an insurer without a known country is established abroad', async () => {
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify(view({ foreignInsurers: [{ tiersId: 't2', name: 'Syndicate 2001', country: null, premiumsCents: 50_000, recorded: null }] })), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<OtherTaxesPage companyId="acme" />)
    expect(await screen.findByText(/pays inconnu/)).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText(/Cet assureur est établi hors de France/))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({ insurers: [{ tiersId: 't2', category: 'other', insurerPays: false, intermediaryPays: false, riskLocation: 'france', establishedAbroad: true }] })
  })

  it('records the fleet facts the register does not hold and adds a van', async () => {
    const fleet = { year: 2026, vehicles: [{ id: 'v1', category: 'tourist', registration: 'AB-123-CD', usedFrom: '2025-01-01', usedTo: null, qualification: 'low-emission', shortLease: false, readFromRegister: true }] }
    const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify(view({ foreignInsurers: [], fleet })), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<OtherTaxesPage companyId="acme" initialYear={2027} />)
    expect(await screen.findByText('Flotte de véhicules légers en 2026')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/companies/acme/other-taxes?year=2027')
    expect(screen.getByText(/Faibles émissions \(lu au registre\)/)).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Faible empreinte carbone'))
    await userEvent.click(screen.getByLabelText(/Polluants dans la limite de l’article L224-6-2/))
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer les véhicules' }))
    const puts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT').map(([, init]) => JSON.parse(String(init?.body)))
    expect(puts()[0]).toEqual({ fleetVehicles: [{ vehicleId: 'v1', lowCarbon: true, shortLease: false, pollutantsWithin80Percent: true }] })
    await userEvent.type(screen.getByLabelText('Immatriculation'), 'VU-001-AA')
    await userEvent.type(screen.getByLabelText('Utilisée du'), '2026-02-01')
    await userEvent.click(screen.getByLabelText('Louée moins d’un an'))
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter la camionnette' }))
    expect(puts()[1]).toEqual({ fleetVans: [{ registration: 'VU-001-AA', usedFrom: '2026-02-01', usedTo: null, qualification: 'other', shortLease: true }] })
  })

  it('shows the tax on printed advertising with the return that carries it and its due date', async () => {
    const printed = { ...C3S, id: 'printed-advertising:2026', kind: 'printed-advertising', title: 'Taxe sur les imprimés publicitaires, dépenses 2026', form: '3310-A ligne 47', dueDate: '2027-04-19', dueLabel: 'Sur l’annexe 3310-A de la déclaration de TVA de mars 2027 (ligne 47, code 4213, base 40 000 000,00 €), au plus tard le 19/04/2027.', amountCents: 40_000_000, sources: [{ label: 'CIBS, art. D454-9', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000049804472' }] }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(view({ items: [printed] })), { status: 200 })))
    render(<OtherTaxesPage companyId="acme" />)
    expect(await screen.findByText(printed.title)).toBeInTheDocument()
    expect(screen.getByText(/ligne 47, code 4213/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /CIBS, art. D454-9/ })).toBeInTheDocument()
  })

  it('says nothing is due when no condition is met', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(view({ items: [], cryptoQuestions: [], foreignInsurers: [], sources: [] })), { status: 200 })))
    render(<OtherTaxesPage companyId="acme" />)
    expect(await screen.findByText(/Aucune taxe diverse n’est due/)).toBeInTheDocument()
    expect(screen.queryByText('Assureurs établis à l’étranger')).not.toBeInTheDocument()
  })
})
