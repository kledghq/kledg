/**
 * The page of the late payments: the penalty rate of the day, the check of
 * a typed rate against the floor of C. com. L441-10, II
 * (Ccom_l441_10.tauxPenalitesRetard of @kledg/law, run in the browser), the customer
 * invoices with their penalties and reminder links, the supplier invoices.
 * API mocked, fictitious data.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/components/features/companies/company-access', () => ({
  useCompanyAccess: () => ({ can: () => true, denied: () => '' }),
}))

import { LatePaymentsPage } from '../late-payments-page'

const late = { daysLate: 40, paidOn: null, outstandingCents: 120_000, periods: [], penaltyCents: 1_606, complete: true, indemnityCents: 4_000 }

const VIEW = {
  asOf: '2026-07-10',
  agreedRateBp: 500,
  rateToday: { rateBp: 1240, basis: 'default', floorBp: 825, legalInterestRateBp: 275, agreedRateValid: false, sources: [{ label: 'Code de commerce, art. L441-10, II', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000038414392' }] },
  customers: [{ invoiceId: 'inv1', number: 'F2026-0012', tiers: { id: 't1', name: 'Client Exemple SARL', email: null }, issueDate: '2026-05-01', dueDate: '2026-05-31', totalInclTaxCents: 120_000, professional: true, late }],
  customerTotals: { penaltyCents: 1_606, indemnityCents: 4_000, outstandingCents: 120_000 },
  suppliers: [],
  supplierTotals: { lateCount: 0, beyondCapCount: 0, outstandingCents: 0 },
  report: null,
  maxFineCents: 200_000_000,
}

afterEach(() => vi.unstubAllGlobals())

describe('LatePaymentsPage', () => {
  it('shows the rate of the day, says an agreed rate below the floor does not hold, and links the reminder', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.startsWith('/api/companies/acme/late-payments') ? new Response(JSON.stringify(VIEW), { status: 200 }) : new Response('{}', { status: 500 }))))
    render(<LatePaymentsPage companyId="acme" />)
    expect(await screen.findByText('Client Exemple SARL')).toBeInTheDocument()
    expect(screen.getByText(/12,40 % l’an, taux par défaut/)).toBeInTheDocument()
    expect(screen.getByText(/Taux convenu inférieur au minimum légal/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'PDF' })).toHaveAttribute('href', '/api/companies/acme/late-payments/inv1/reminder?format=pdf')
    // Typed in the browser and checked by @kledg/law: 2026-H2 floor 3 x 2,75 % = 8,25 %
    const input = screen.getByLabelText(/Taux de vos conditions de vente/)
    expect(screen.getByText(/Inférieur à 8,25 % : non valable, le taux par défaut \(12,40 %\)/)).toBeInTheDocument()
    await userEvent.clear(input)
    await userEvent.type(input, '10')
    expect(screen.getByText(/Valable : au moins 8,25 % ce semestre/)).toBeInTheDocument()
  })
})
