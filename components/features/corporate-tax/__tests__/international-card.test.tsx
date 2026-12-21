/**
 * Opérations internationales on the IS page: the facts of the exercice (links of CGI art. 223 quinquies B,
 * transactions of LPF art. L13 AA, overseas investments of CGI art. 242 sexies) sent with the PUT of the inputs,
 * read-only without the right to write. fetch is mocked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

import { InternationalCard } from '../international-card'

let fetchMock: ReturnType<typeof vi.fn>
const onSaved = vi.fn()

beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ fiscalYearId: 'fy', saved: ['international'] }), { status: 200, headers: { 'content-type': 'application/json' } }))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('InternationalCard', () => {
  it('sends the links, the transactions and an overseas investment', async () => {
    const user = userEvent.setup()
    render(<InternationalCard companyId="c1" fiscalYearId="fy" facts={{}} turnoverCents={6_000_000_000} grossAssetsCents={0} canWrite onSaved={onSaved} />)
    expect(screen.getByText(/60\s000\s000,00\s€/)).toBeInTheDocument()
    await user.click(screen.getByLabelText(/Détenue à plus de la moitié/))
    await user.click(screen.getByLabelText(/Transactions avec des entreprises liées établies hors de France/))
    await user.type(screen.getByLabelText(/Montant des transactions/), '25 000 000')
    await user.click(screen.getByRole('button', { name: /Ajouter un investissement/ }))
    await user.type(screen.getByLabelText('Investissement'), 'Navire')
    await user.click(screen.getByLabelText(/donné en location/))
    await user.click(screen.getByRole('button', { name: 'Ajouter' }))
    expect(screen.getByText(/Navire \(art\. 217 undecies, donné en location\)/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enregistrer les opérations internationales' }))
    const call = fetchMock.mock.calls[0]
    expect(String(call[0])).toBe('/api/companies/c1/corporate-tax/inputs')
    expect(JSON.parse((call[1] as RequestInit).body as string)).toEqual({
      fiscalYearId: 'fy',
      international: { heldByLargeEntity: true, foreignRelatedTransactions: true, relatedTransactionsCents: 2_500_000_000, overseasInvestments: [{ label: 'Navire', scheme: '217 undecies', leased: true }] },
    })
    expect(onSaved).toHaveBeenCalled()
  })

  it('is read-only without the right to write', () => {
    render(<InternationalCard companyId="c1" fiscalYearId="fy" facts={{ taxGroupMember: true }} turnoverCents={0} grossAssetsCents={0} canWrite={false} onSaved={onSaved} />)
    expect(screen.getByLabelText('Membre d’un groupe fiscal intégré')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Enregistrer les opérations internationales' })).not.toBeInTheDocument()
  })
})
