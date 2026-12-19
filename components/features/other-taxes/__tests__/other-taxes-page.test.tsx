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
  facts: { crypto: [], insurers: [] },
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

  it('says nothing is due when no condition is met', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(view({ items: [], cryptoQuestions: [], foreignInsurers: [], sources: [] })), { status: 200 })))
    render(<OtherTaxesPage companyId="acme" />)
    expect(await screen.findByText(/Aucune taxe diverse n’est due/)).toBeInTheDocument()
    expect(screen.queryByText('Assureurs établis à l’étranger')).not.toBeInTheDocument()
  })
})
